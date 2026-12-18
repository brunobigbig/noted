-- ============================================================
-- NOTED PORTAL — schema B1 (já prepara as tabelas do B2)
-- Rodar via MCP execute_sql / SQL editor do projeto `noted`
-- Toda leitura de usuário passa por Row Level Security.
-- Escrita de relatórios/mentions é feita com service role
-- (Edge Functions / seed), nunca pelo cliente.
-- ============================================================

-- perfis monitorados (empresa ou pessoa), 1 dono cada
create table if not exists public.profiles (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references auth.users(id) on delete cascade,
  name        text not null,
  kind        text not null default 'company' check (kind in ('company','person')),
  website     text,
  keywords    text[] not null default '{}',
  competitors text[] not null default '{}',
  handles     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- cada Answer Report rodado = 1 snapshot do score
create table if not exists public.reports (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  owner_id    uuid not null references auth.users(id) on delete cascade,
  label       text,
  score       int not null check (score between 0 and 100),
  questions   int not null default 30,
  engines     int not null default 4,
  created_at  timestamptz not null default now()
);
create index if not exists reports_profile_idx on public.reports (profile_id, created_at desc);

-- as 120 respostas verbatim de um report
create table if not exists public.report_answers (
  id             bigint generated always as identity primary key,
  report_id      uuid not null references public.reports(id) on delete cascade,
  question_order int not null default 0,
  question       text not null,
  engine         text not null,
  answer         text not null default '',
  mentioned      boolean not null default false,
  position       int,
  has_error      boolean not null default false,
  sentiment      text,
  screenshot     text
);
create index if not exists answers_report_idx on public.report_answers (report_id);

-- B2: menções coletadas (YouTube, notícias, web/IA)
create table if not exists public.mentions (
  id                     bigint generated always as identity primary key,
  profile_id             uuid not null references public.profiles(id) on delete cascade,
  owner_id               uuid not null references auth.users(id) on delete cascade,
  source                 text not null,
  source_type            text,
  title                  text not null,
  url                    text,
  excerpt                text,
  sentiment_score        numeric(4,2),
  sentiment_confidence   int,
  topics                 text[] not null default '{}',
  suggested_action       text,
  status                 text not null default 'unread' check (status in ('unread','read','accepted','ignored')),
  created_at             timestamptz not null default now()
);
create index if not exists mentions_profile_idx on public.mentions (profile_id, created_at desc);

-- B2: reparos sugeridos (rascunho + aceitar/ignorar)
create table if not exists public.repairs (
  id           bigint generated always as identity primary key,
  profile_id   uuid not null references public.profiles(id) on delete cascade,
  owner_id     uuid not null references auth.users(id) on delete cascade,
  title        text not null,
  draft        text,
  action_type  text,
  tone         text,
  risk         text not null default 'low' check (risk in ('low','medium','high')),
  status       text not null default 'pending' check (status in ('pending','accepted','ignored')),
  created_at   timestamptz not null default now()
);
create index if not exists repairs_profile_idx on public.repairs (profile_id, created_at desc);

-- ---------- Row Level Security ----------
alter table public.profiles        enable row level security;
alter table public.reports         enable row level security;
alter table public.report_answers  enable row level security;
alter table public.mentions        enable row level security;
alter table public.repairs         enable row level security;

-- dono: CRUD total nos próprios perfis
create policy "profiles_owner_all" on public.profiles
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- dono: lê os próprios reports (escrita só via service role)
create policy "reports_owner_select" on public.reports
  for select using (owner_id = auth.uid());

-- dono: lê as respostas dos próprios reports
create policy "answers_owner_select" on public.report_answers
  for select using (
    exists (select 1 from public.reports r where r.id = report_id and r.owner_id = auth.uid())
  );

-- dono: lê/atualiza (status) as próprias menções
create policy "mentions_owner_select" on public.mentions
  for select using (owner_id = auth.uid());
create policy "mentions_owner_update" on public.mentions
  for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- dono: lê/atualiza (status) os próprios reparos
create policy "repairs_owner_select" on public.repairs
  for select using (owner_id = auth.uid());
create policy "repairs_owner_update" on public.repairs
  for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- ---------- keepalive (evita pause do free tier por inatividade) ----------
create extension if not exists pg_cron;
select cron.schedule('noted-keepalive', '15 */12 * * *', 'select 1');

-- ============================================================
-- B3 — reputação (keyword_rankings) + conteúdo (redator)
-- Migration aplicada: b3_reputation_and_content
-- ============================================================

-- posições de keyword por perfil (escrita via service role / collector B2)
create table if not exists public.keyword_rankings (
  id           bigint generated always as identity primary key,
  profile_id   uuid not null references public.profiles(id) on delete cascade,
  owner_id     uuid not null references auth.users(id) on delete cascade,
  keyword      text not null,
  position     int check (position between 1 and 100),  -- null = não achada no top 100
  checked_at   timestamptz not null default now()
);
create index if not exists rankings_profile_idx on public.keyword_rankings (profile_id, keyword, checked_at desc);

-- conteúdo (pipeline redator): rascunho → ready → approved → published
create table if not exists public.contents (
  id           bigint generated always as identity primary key,
  profile_id   uuid not null references public.profiles(id) on delete cascade,
  owner_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  topic        text not null,
  keyword      text,  -- keyword alvo desta peça (default: 1ª keyword do perfil)
  title        text not null default '',
  slug         text not null default '',
  meta_desc    text not null default '',
  body_md      text not null default '',
  seo_score    int not null default 0 check (seo_score between 0 and 100),
  seo_checks   jsonb not null default '[]'::jsonb,
  status       text not null default 'draft' check (status in ('draft','ready','approved','published')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists contents_profile_idx on public.contents (profile_id, created_at desc);

alter table public.keyword_rankings enable row level security;
alter table public.contents enable row level security;

-- dono: lê os próprios rankings (escrita só via service role)
create policy "rankings_owner_select" on public.keyword_rankings
  for select using (owner_id = auth.uid());

-- dono: CRUD total nos próprios conteúdos
create policy "contents_owner_all" on public.contents
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- público: lê apenas peças publicadas (páginas /p/<slug> — key anon)
create policy "contents_published_public" on public.contents
  for select using (status = 'published');
