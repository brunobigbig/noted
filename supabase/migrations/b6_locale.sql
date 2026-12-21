-- ============================================================
-- NOTED PORTAL — B6 "Cobertura BR: locale por perfil" (migration b6_locale)
-- perfis.news_locale: idioma/país das buscas de notícia
-- (gnews + bing) e gatilho p/ fontes diretas de mídia BR.
-- Empresa BR → 'pt-BR' (buscas PT-BR + RSS de Exame/InfoMoney/
-- Estadão/UOL/Valor); empresa US/outros → 'en-US' (padrão).
-- Rodar via SQL editor do projeto yrpxhpnorjwzffnlhtqo.
-- Idempotente: pode rodar de novo sem efeito colateral.
-- ============================================================

alter table public.profiles
  add column if not exists news_locale text not null default 'en-US'
  check (news_locale in ('en-US','pt-BR'));
