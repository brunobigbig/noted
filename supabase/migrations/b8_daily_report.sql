-- ============================================================
-- NOTED PORTAL — B8 "Relatório diário da IA" (migration b8_daily_report)
-- daily_reports: o relatório da manhã, 1 por perfil por dia.
-- Gerado pela edge function daily-report (disparada pelo cron do
-- Worker Cloudflare: 0 11 * * * = 08:00 BRT) a partir dos dados
-- JÁ guardados (NBI, menções, alertas, conteúdo, último report).
-- A coleta continua sob demanda (regra $0): o cron gera relatório,
-- não varredura.
-- Escrita: service role apenas (função) — sem policy de insert.
-- Leitura: dono ou admin (RLS).
-- Rodar via SQL editor do projeto yrpxhpnorjwzffnlhtqo.
-- Idempotente: pode rodar de novo sem efeito colateral.
-- ============================================================

create table if not exists public.daily_reports (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  owner_id    uuid not null references auth.users(id) on delete cascade,
  report_date date not null,
  text        text not null,
  provider    text,
  data_as_of  timestamptz,
  created_at  timestamptz not null default now(),
  unique (profile_id, report_date)
);
create index if not exists daily_reports_profile_date_idx on public.daily_reports (profile_id, report_date desc);
alter table public.daily_reports enable row level security;

drop policy if exists "daily_reports_owner_select" on public.daily_reports;
create policy "daily_reports_owner_select" on public.daily_reports
  for select using (owner_id = auth.uid());
drop policy if exists "daily_reports_admin_select" on public.daily_reports;
create policy "daily_reports_admin_select" on public.daily_reports
  for select using (public.is_admin());
