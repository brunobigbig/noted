-- ============================================================
-- NOTED PORTAL — B5 "Papéis: cliente × admin" (migration b5_roles_studio)
-- app_users (role client/admin por usuário) + is_admin() +
-- admin lê TUDO (todas as tabelas) + trigger p/ usuários novos.
-- Contas são criadas pelo estúdio (função create-account,
-- service role) — signup público continua OFF.
-- Rodar via SQL editor do projeto yrpxhpnorjwzffnlhtqo.
-- Idempotente: pode rodar de novo sem efeito colateral.
-- ============================================================

-- ---------- app_users: papel de cada usuário do portal ----------
create table if not exists public.app_users (
  id          uuid primary key references auth.users(id) on delete cascade,
  role        text not null default 'client' check (role in ('client','admin')),
  name        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists app_users_role_idx on public.app_users (role);
alter table public.app_users enable row level security;

-- usuario atual é admin (security definer: sem recursão de RLS)
create or replace function public.is_admin()
returns boolean
language sql stable security definer
as $$
  select exists (
    select 1 from public.app_users
    where id = auth.uid() and role = 'admin'
  );
$$;

-- seed: todos os usuários existentes entram como 'client'
insert into public.app_users (id, role, name)
select id,
       'client',
       coalesce(raw_user_meta_data ->> 'full_name', split_part(email, '@', 1))
from auth.users
on conflict (id) do nothing;

-- (o primeiro admin — dono do estúdio — é promovido manualmente:
--  update public.app_users set role='admin' where id='<uid do dono>';)

-- RLS: lê a si mesmo; admin lê todos (lista do Studio)
drop policy if exists "app_users_self_select" on public.app_users;
create policy "app_users_self_select" on public.app_users
  for select using (id = auth.uid() or public.is_admin());
drop policy if exists "app_users_self_update" on public.app_users;
create policy "app_users_self_update" on public.app_users
  for update using (id = auth.uid()) with check (id = auth.uid());

-- ---------- trigger: usuário novo (qualquer origem) vira 'client' ----------
create or replace function public.handle_new_portal_user()
returns trigger
language plpgsql security definer
as $$
begin
  insert into public.app_users (id, role, name)
  values (new.id,
          coalesce(new.raw_user_meta_data ->> 'role', 'client'),
          coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_portal_user();

-- ---------- admin lê tudo (todas as tabelas do portal) ----------
-- múltiplas policies de select somam (OR) — as existentes continuam valendo
drop policy if exists "profiles_admin_select" on public.profiles;
create policy "profiles_admin_select" on public.profiles
  for select using (public.is_admin());
drop policy if exists "reports_admin_select" on public.reports;
create policy "reports_admin_select" on public.reports
  for select using (public.is_admin());
drop policy if exists "answers_admin_select" on public.report_answers;
create policy "answers_admin_select" on public.report_answers
  for select using (public.is_admin());
drop policy if exists "mentions_admin_select" on public.mentions;
create policy "mentions_admin_select" on public.mentions
  for select using (public.is_admin());
drop policy if exists "repairs_admin_select" on public.repairs;
create policy "repairs_admin_select" on public.repairs
  for select using (public.is_admin());
drop policy if exists "rankings_admin_select" on public.keyword_rankings;
create policy "rankings_admin_select" on public.keyword_rankings
  for select using (public.is_admin());
drop policy if exists "contents_admin_select" on public.contents;
create policy "contents_admin_select" on public.contents
  for select using (public.is_admin());
drop policy if exists "members_admin_select" on public.members;
create policy "members_admin_select" on public.members
  for select using (public.is_admin());
drop policy if exists "scans_admin_select" on public.scan_runs;
create policy "scans_admin_select" on public.scan_runs
  for select using (public.is_admin());
drop policy if exists "news_admin_select" on public.mentions_news;
create policy "news_admin_select" on public.mentions_news
  for select using (public.is_admin());
drop policy if exists "nbi_admin_select" on public.nbi_snapshots;
create policy "nbi_admin_select" on public.nbi_snapshots
  for select using (public.is_admin());
drop policy if exists "alerts_admin_select" on public.alerts;
create policy "alerts_admin_select" on public.alerts
  for select using (public.is_admin());
drop policy if exists "sources_admin_select" on public.source_profiles;
create policy "sources_admin_select" on public.source_profiles
  for select using (public.is_admin());

-- admin também marca alertas como lido (vendo o perfil de um cliente)
drop policy if exists "alerts_admin_update" on public.alerts;
create policy "alerts_admin_update" on public.alerts
  for update using (public.is_admin()) with check (public.is_admin());
