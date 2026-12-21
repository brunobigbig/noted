-- ============================================================
-- NOTED PORTAL — B7 "Noted Assistant" (migration b7_assistant)
-- chat_messages: histórico do chat (função assist, modo chat)
-- feedback: sugestões do cliente estruturadas pela IA (modo feedback),
--           visíveis no Studio (admin).
-- RLS: dono do perfil lê/escreve o próprio; admin lê tudo (estúdio)
-- e atualiza status do feedback. Escrita de ambas via service role
-- (edge function assist) — RLS bloqueia escrita direta do portal.
-- Rodar via SQL editor do projeto yrpxhpnorjwzffnlhtqo.
-- Idempotente: pode rodar de novo sem efeito colateral.
-- ============================================================

-- ---------- chat: histórico do Noted Assistant ----------
create table if not exists public.chat_messages (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  owner_id    uuid not null,
  role        text not null check (role in ('user','assistant')),
  content     text not null,
  provider    text,
  created_at  timestamptz not null default now()
);
create index if not exists chat_messages_profile_idx
  on public.chat_messages (profile_id, created_at desc);
alter table public.chat_messages enable row level security;

drop policy if exists "chat_messages_owner_select" on public.chat_messages;
create policy "chat_messages_owner_select" on public.chat_messages
  for select using (owner_id = auth.uid() or public.is_admin());
drop policy if exists "chat_messages_owner_insert" on public.chat_messages;
create policy "chat_messages_owner_insert" on public.chat_messages
  for insert with check (owner_id = auth.uid() or public.is_admin());

-- ---------- feedback: sugestões estruturadas (visíveis no Studio) ----------
create table if not exists public.feedback (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  owner_id    uuid not null,
  raw         text not null,
  category    text,
  structured  jsonb,
  status      text not null default 'new' check (status in ('new','reviewed','done','ignored')),
  created_at  timestamptz not null default now()
);
create index if not exists feedback_profile_idx
  on public.feedback (profile_id, created_at desc);
create index if not exists feedback_status_idx on public.feedback (status);
alter table public.feedback enable row level security;

drop policy if exists "feedback_owner_select" on public.feedback;
create policy "feedback_owner_select" on public.feedback
  for select using (owner_id = auth.uid() or public.is_admin());
drop policy if exists "feedback_owner_insert" on public.feedback;
create policy "feedback_owner_insert" on public.feedback
  for insert with check (owner_id = auth.uid() or public.is_admin());
-- status só o estúdio (admin) altera
drop policy if exists "feedback_admin_update" on public.feedback;
create policy "feedback_admin_update" on public.feedback
  for update using (public.is_admin()) with check (public.is_admin());
