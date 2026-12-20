-- ============================================================
-- NOTED PORTAL — B4 "Pulso Empresarial" (migration b4_pulse)
-- NBI (Índice de Presença Empresarial) + notícias on-demand
-- (GDELT primário / Google News fallback) + alertas + radar
-- de mídia + roles owner/viewer.
-- Rodar via SQL editor do projeto yrpxhpnorjwzffnlhtqo.
-- Idempotente: pode rodar de novo sem efeito colateral.
-- ============================================================

-- ---------- roles (owner/viewer por perfil) ----------
create table if not exists public.members (
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        text not null default 'viewer' check (role in ('owner','viewer')),
  created_at  timestamptz not null default now(),
  primary key (profile_id, user_id)
);

-- usuario atual e membro do perfil (security definer: sem recursao de RLS)
create or replace function public.is_member(pid uuid)
returns boolean
language sql stable security definer
as $$
  select exists (
    select 1 from public.members m
    where m.profile_id = pid and m.user_id = auth.uid()
  );
$$;

-- seed: dono atual de cada perfil vira membro 'owner'
insert into public.members (profile_id, user_id, role)
select id, owner_id, 'owner' from public.profiles
on conflict (profile_id, user_id) do nothing;

-- ---------- scan_runs: log de cada varredura on-demand ----------
create table if not exists public.scan_runs (
  id          bigint generated always as identity primary key,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  owner_id    uuid not null references auth.users(id) on delete cascade,
  entity      text not null,
  source      text not null default 'news',
  items       int not null default 0,
  inserted    int not null default 0,
  error       text,
  created_at  timestamptz not null default now()
);
create index if not exists scan_runs_profile_idx on public.scan_runs (profile_id, created_at desc);

-- ---------- mentions_news: varredura de noticias ----------
create table if not exists public.mentions_news (
  id           bigint generated always as identity primary key,
  profile_id   uuid not null references public.profiles(id) on delete cascade,
  owner_id     uuid not null references auth.users(id) on delete cascade,
  entity       text not null,
  source       text not null check (source in ('gdelt','gnews')),
  domain       text not null,
  title        text not null,
  url          text not null,
  excerpt      text,
  language     text,
  country      text,
  tone         numeric(6,2),
  sentiment    text check (sentiment in ('pos','neu','neg')),
  published_at timestamptz,
  created_at   timestamptz not null default now(),
  unique (profile_id, entity, url)
);
create index if not exists mentions_news_profile_idx on public.mentions_news (profile_id, published_at desc);
create index if not exists mentions_news_domain_idx on public.mentions_news (profile_id, domain);

-- ---------- nbi_snapshots: serie historica do NBI ----------
create table if not exists public.nbi_snapshots (
  id          bigint generated always as identity primary key,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  owner_id    uuid not null references auth.users(id) on delete cascade,
  nbi         numeric(5,2) not null,
  ai_vis      numeric(5,2) not null,
  web         numeric(5,2) not null,
  sentiment   numeric(5,2) not null,
  trend       numeric(5,2) not null,
  meta        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists nbi_snapshots_profile_idx on public.nbi_snapshots (profile_id, created_at desc);

-- ---------- alerts: diff entre varreduras ----------
create table if not exists public.alerts (
  id          bigint generated always as identity primary key,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  owner_id    uuid not null references auth.users(id) on delete cascade,
  kind        text not null check (kind in ('crisis','sentiment_shift','ai_shift','new_source')),
  severity    text not null default '24h' check (severity in ('imediata','1h','6h','24h')),
  title       text not null,
  detail      jsonb not null default '{}'::jsonb,
  status      text not null default 'unread' check (status in ('unread','read','accepted','ignored')),
  dedup_key   text not null,
  created_at  timestamptz not null default now(),
  unique (profile_id, dedup_key)
);
create index if not exists alerts_profile_idx on public.alerts (profile_id, created_at desc);

-- ---------- source_profiles: veiculos classificados (radar) ----------
create table if not exists public.source_profiles (
  id           bigint generated always as identity primary key,
  profile_id   uuid not null references public.profiles(id) on delete cascade,
  owner_id     uuid not null references auth.users(id) on delete cascade,
  domain       text not null,
  name         text,
  stance       text not null default 'unclassified' check (stance in ('favorable','neutral','unfavorable','unclassified')),
  relevance    int not null default 1 check (relevance between 1 and 5),
  articles_90  int not null default 0,
  tone_avg     numeric(6,2),
  last_checked timestamptz,
  note         text,
  unique (profile_id, domain)
);

-- ---------- RLS: novas tabelas ----------
alter table public.members         enable row level security;
alter table public.scan_runs       enable row level security;
alter table public.mentions_news   enable row level security;
alter table public.nbi_snapshots   enable row level security;
alter table public.alerts          enable row level security;
alter table public.source_profiles enable row level security;

drop policy if exists "members_owner_manage" on public.members;
create policy "members_owner_manage" on public.members
  for all using (exists (select 1 from public.profiles p where p.id = profile_id and p.owner_id = auth.uid()))
  with check (exists (select 1 from public.profiles p where p.id = profile_id and p.owner_id = auth.uid()));
drop policy if exists "members_self_read" on public.members;
create policy "members_self_read" on public.members
  for select using (user_id = auth.uid());

drop policy if exists "scans_member_select" on public.scan_runs;
create policy "scans_member_select" on public.scan_runs
  for select using (owner_id = auth.uid() or public.is_member(profile_id));
drop policy if exists "news_member_select" on public.mentions_news;
create policy "news_member_select" on public.mentions_news
  for select using (owner_id = auth.uid() or public.is_member(profile_id));
drop policy if exists "nbi_member_select" on public.nbi_snapshots;
create policy "nbi_member_select" on public.nbi_snapshots
  for select using (owner_id = auth.uid() or public.is_member(profile_id));
drop policy if exists "alerts_member_select" on public.alerts;
create policy "alerts_member_select" on public.alerts
  for select using (owner_id = auth.uid() or public.is_member(profile_id));
drop policy if exists "alerts_owner_update" on public.alerts;
create policy "alerts_owner_update" on public.alerts
  for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists "sources_member_select" on public.source_profiles;
create policy "sources_member_select" on public.source_profiles
  for select using (owner_id = auth.uid() or public.is_member(profile_id));

-- ---------- tabelas existentes: leitura estendida p/ membros (viewer) ----------
drop policy if exists "profiles_member_select" on public.profiles;
create policy "profiles_member_select" on public.profiles
  for select using (public.is_member(id));
drop policy if exists "reports_member_select" on public.reports;
create policy "reports_member_select" on public.reports
  for select using (public.is_member(profile_id));
drop policy if exists "answers_member_select" on public.report_answers;
create policy "answers_member_select" on public.report_answers
  for select using (exists (select 1 from public.reports r where r.id = report_id and public.is_member(r.profile_id)));
drop policy if exists "mentions_member_select" on public.mentions;
create policy "mentions_member_select" on public.mentions
  for select using (public.is_member(profile_id));
drop policy if exists "repairs_member_select" on public.repairs;
create policy "repairs_member_select" on public.repairs
  for select using (public.is_member(profile_id));
drop policy if exists "rankings_member_select" on public.keyword_rankings;
create policy "rankings_member_select" on public.keyword_rankings
  for select using (public.is_member(profile_id));
drop policy if exists "contents_member_select" on public.contents;
create policy "contents_member_select" on public.contents
  for select using (public.is_member(profile_id));
