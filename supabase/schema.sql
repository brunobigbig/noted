-- ============================================================
-- NOTED PORTAL — schema (SNAPSHOT VIVO do production)
-- Gerado: supabase db pull --remote=yrpxhpnorjwzffnlhtqo (2026-12-21)
-- Fonte da verdade: banco yrpxhpnorjwzffnlhtqo. As mudancas entram via
-- migrations/ (idempotentes) ou SQL editor; depois, re-pullar para
-- sincronizar este arquivo. O arquivo timestampado em migrations/
-- e' a baseline do ledger da CLI — nao apagar.
-- ============================================================
SET local check_function_bodies = off;

CREATE EXTENSION "pg_cron";

CREATE TABLE "public"."alerts" (
  "id"         bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "profile_id" uuid                     NOT NULL,
  "owner_id"   uuid                     NOT NULL,
  "kind"       text                     NOT NULL,
  "severity"   text                     NOT NULL DEFAULT '24h'::text,
  "title"      text                     NOT NULL,
  "detail"     jsonb                    NOT NULL DEFAULT '{}'::jsonb,
  "status"     text                     NOT NULL DEFAULT 'unread'::text,
  "dedup_key"  text                     NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "alerts_kind_check" CHECK ((kind = ANY (ARRAY['crisis'::text, 'sentiment_shift'::text, 'ai_shift'::text, 'new_source'::text]))),
  CONSTRAINT "alerts_pkey" PRIMARY KEY (id),
  CONSTRAINT "alerts_profile_id_dedup_key_key" UNIQUE (profile_id, dedup_key),
  CONSTRAINT "alerts_severity_check" CHECK ((severity = ANY (ARRAY['imediata'::text, '1h'::text, '6h'::text, '24h'::text]))),
  CONSTRAINT "alerts_status_check" CHECK ((status = ANY (ARRAY['unread'::text, 'read'::text, 'accepted'::text, 'ignored'::text])))
);

ALTER TABLE "public"."alerts"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."app_users" (
  "id"         uuid                     NOT NULL,
  "role"       text                     NOT NULL DEFAULT 'client'::text,
  "name"       text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "app_users_pkey" PRIMARY KEY (id),
  CONSTRAINT "app_users_role_check" CHECK ((role = ANY (ARRAY['client'::text, 'admin'::text])))
);

ALTER TABLE "public"."app_users"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."chat_messages" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "profile_id" uuid                     NOT NULL,
  "owner_id"   uuid                     NOT NULL,
  "role"       text                     NOT NULL,
  "content"    text                     NOT NULL,
  "provider"   text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "chat_messages_pkey" PRIMARY KEY (id),
  CONSTRAINT "chat_messages_role_check" CHECK ((role = ANY (ARRAY['user'::text, 'assistant'::text])))
);

ALTER TABLE "public"."chat_messages"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."contents" (
  "id"         bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "profile_id" uuid                     NOT NULL,
  "topic"      text                     NOT NULL,
  "title"      text                     NOT NULL DEFAULT ''::text,
  "slug"       text                     NOT NULL DEFAULT ''::text,
  "meta_desc"  text                     NOT NULL DEFAULT ''::text,
  "body_md"    text                     NOT NULL DEFAULT ''::text,
  "seo_score"  integer                  NOT NULL DEFAULT 0,
  "seo_checks" jsonb                    NOT NULL DEFAULT '[]'::jsonb,
  "status"     text                     NOT NULL DEFAULT 'draft'::text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "keyword"    text,
  CONSTRAINT "contents_pkey" PRIMARY KEY (id),
  CONSTRAINT "contents_seo_score_check" CHECK (((seo_score >= 0) AND (seo_score <= 100))),
  CONSTRAINT "contents_status_check" CHECK ((status = ANY (ARRAY['draft'::text, 'ready'::text, 'approved'::text, 'published'::text]))),
  "owner_id"   uuid                     NOT NULL DEFAULT auth.uid()
);

ALTER TABLE "public"."contents"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."daily_reports" (
  "id"          uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "profile_id"  uuid                     NOT NULL,
  "owner_id"    uuid                     NOT NULL,
  "report_date" date                     NOT NULL,
  "text"        text                     NOT NULL,
  "provider"    text,
  "data_as_of"  timestamp with time zone,
  "created_at"  timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "daily_reports_pkey" PRIMARY KEY (id),
  CONSTRAINT "daily_reports_profile_id_report_date_key" UNIQUE (profile_id, report_date)
);

ALTER TABLE "public"."daily_reports"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."feedback" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "profile_id" uuid                     NOT NULL,
  "owner_id"   uuid                     NOT NULL,
  "raw"        text                     NOT NULL,
  "category"   text,
  "structured" jsonb,
  "status"     text                     NOT NULL DEFAULT 'new'::text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "feedback_pkey" PRIMARY KEY (id),
  CONSTRAINT "feedback_status_check" CHECK ((status = ANY (ARRAY['new'::text, 'reviewed'::text, 'done'::text, 'ignored'::text])))
);

ALTER TABLE "public"."feedback"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."keyword_rankings" (
  "id"         bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "profile_id" uuid                     NOT NULL,
  "owner_id"   uuid                     NOT NULL,
  "keyword"    text                     NOT NULL,
  "position"   integer,
  "checked_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "keyword_rankings_pkey" PRIMARY KEY (id),
  CONSTRAINT "keyword_rankings_position_check" CHECK ((("position" >= 1) AND ("position" <= 100)))
);

ALTER TABLE "public"."keyword_rankings"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."members" (
  "profile_id" uuid                     NOT NULL,
  "user_id"    uuid                     NOT NULL,
  "role"       text                     NOT NULL DEFAULT 'viewer'::text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "members_pkey" PRIMARY KEY (profile_id, user_id),
  CONSTRAINT "members_role_check" CHECK ((role = ANY (ARRAY['owner'::text, 'viewer'::text])))
);

ALTER TABLE "public"."members"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."mentions_news" (
  "id"           bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "profile_id"   uuid                     NOT NULL,
  "owner_id"     uuid                     NOT NULL,
  "entity"       text                     NOT NULL,
  "source"       text                     NOT NULL,
  "domain"       text                     NOT NULL,
  "title"        text                     NOT NULL,
  "url"          text                     NOT NULL,
  "excerpt"      text,
  "language"     text,
  "country"      text,
  "tone"         numeric(6,2),
  "sentiment"    text,
  "published_at" timestamp with time zone,
  "created_at"   timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "mentions_news_pkey" PRIMARY KEY (id),
  CONSTRAINT "mentions_news_profile_id_entity_url_key" UNIQUE (profile_id, entity, url),
  CONSTRAINT "mentions_news_sentiment_check" CHECK ((sentiment = ANY (ARRAY['pos'::text, 'neu'::text, 'neg'::text]))),
  CONSTRAINT "mentions_news_source_check" CHECK ((source = ANY (ARRAY['gdelt'::text, 'gnews'::text, 'bing'::text, 'hn'::text])))
);

ALTER TABLE "public"."mentions_news"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."mentions" (
  "id"                   bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "profile_id"           uuid                     NOT NULL,
  "owner_id"             uuid                     NOT NULL,
  "source"               text                     NOT NULL,
  "source_type"          text,
  "title"                text                     NOT NULL,
  "url"                  text,
  "excerpt"              text,
  "sentiment_score"      numeric(4,2),
  "sentiment_confidence" integer,
  "topics"               text[]                   NOT NULL DEFAULT '{}'::text[],
  "suggested_action"     text,
  "status"               text                     NOT NULL DEFAULT 'unread'::text,
  "created_at"           timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "mentions_pkey" PRIMARY KEY (id),
  CONSTRAINT "mentions_status_check" CHECK ((status = ANY (ARRAY['unread'::text, 'read'::text, 'accepted'::text, 'ignored'::text])))
);

ALTER TABLE "public"."mentions"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."nbi_snapshots" (
  "id"         bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "profile_id" uuid                     NOT NULL,
  "owner_id"   uuid                     NOT NULL,
  "nbi"        numeric(5,2)             NOT NULL,
  "ai_vis"     numeric(5,2)             NOT NULL,
  "web"        numeric(5,2)             NOT NULL,
  "sentiment"  numeric(5,2)             NOT NULL,
  "trend"      numeric(5,2)             NOT NULL,
  "meta"       jsonb                    NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "nbi_snapshots_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."nbi_snapshots"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."profiles" (
  "id"          uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "owner_id"    uuid                     NOT NULL,
  "name"        text                     NOT NULL,
  "kind"        text                     NOT NULL DEFAULT 'company'::text,
  "website"     text,
  "keywords"    text[]                   NOT NULL DEFAULT '{}'::text[],
  "competitors" text[]                   NOT NULL DEFAULT '{}'::text[],
  "handles"     jsonb                    NOT NULL DEFAULT '{}'::jsonb,
  "created_at"  timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"  timestamp with time zone NOT NULL DEFAULT now(),
  "news_locale" text                     NOT NULL DEFAULT 'en-US'::text,
  CONSTRAINT "profiles_kind_check" CHECK ((kind = ANY (ARRAY['company'::text, 'person'::text]))),
  CONSTRAINT "profiles_news_locale_check" CHECK ((news_locale = ANY (ARRAY['en-US'::text, 'pt-BR'::text]))),
  CONSTRAINT "profiles_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."profiles"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."repairs" (
  "id"          bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "profile_id"  uuid                     NOT NULL,
  "owner_id"    uuid                     NOT NULL,
  "title"       text                     NOT NULL,
  "draft"       text,
  "action_type" text,
  "tone"        text,
  "risk"        text                     NOT NULL DEFAULT 'low'::text,
  "status"      text                     NOT NULL DEFAULT 'pending'::text,
  "created_at"  timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "repairs_pkey" PRIMARY KEY (id),
  CONSTRAINT "repairs_risk_check" CHECK ((risk = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text]))),
  CONSTRAINT "repairs_status_check" CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'ignored'::text])))
);

ALTER TABLE "public"."repairs"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."report_answers" (
  "id"             bigint  GENERATED ALWAYS AS IDENTITY NOT NULL,
  "report_id"      uuid    NOT NULL,
  "question_order" integer NOT NULL DEFAULT 0,
  "question"       text    NOT NULL,
  "engine"         text    NOT NULL,
  "answer"         text    NOT NULL DEFAULT ''::text,
  "mentioned"      boolean NOT NULL DEFAULT false,
  "position"       integer,
  "has_error"      boolean NOT NULL DEFAULT false,
  "sentiment"      text,
  "screenshot"     text,
  CONSTRAINT "report_answers_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."report_answers"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."reports" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "profile_id" uuid                     NOT NULL,
  "owner_id"   uuid                     NOT NULL,
  "label"      text,
  "score"      integer                  NOT NULL,
  "questions"  integer                  NOT NULL DEFAULT 30,
  "engines"    integer                  NOT NULL DEFAULT 4,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "reports_pkey" PRIMARY KEY (id),
  CONSTRAINT "reports_score_check" CHECK (((score >= 0) AND (score <= 100)))
);

ALTER TABLE "public"."reports"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."scan_runs" (
  "id"         bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "profile_id" uuid                     NOT NULL,
  "owner_id"   uuid                     NOT NULL,
  "entity"     text                     NOT NULL,
  "source"     text                     NOT NULL DEFAULT 'news'::text,
  "items"      integer                  NOT NULL DEFAULT 0,
  "inserted"   integer                  NOT NULL DEFAULT 0,
  "error"      text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "scan_runs_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."scan_runs"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."secret_store" (
  "key"        text                     NOT NULL,
  "value"      text                     NOT NULL,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "secret_store_pkey" PRIMARY KEY (key)
);

ALTER TABLE "public"."secret_store"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."source_profiles" (
  "id"           bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "profile_id"   uuid                     NOT NULL,
  "owner_id"     uuid                     NOT NULL,
  "domain"       text                     NOT NULL,
  "name"         text,
  "stance"       text                     NOT NULL DEFAULT 'unclassified'::text,
  "relevance"    integer                  NOT NULL DEFAULT 1,
  "articles_90"  integer                  NOT NULL DEFAULT 0,
  "tone_avg"     numeric(6,2),
  "last_checked" timestamp with time zone,
  "note"         text,
  CONSTRAINT "source_profiles_pkey" PRIMARY KEY (id),
  CONSTRAINT "source_profiles_profile_id_domain_key" UNIQUE (profile_id, DOMAIN),
  CONSTRAINT "source_profiles_relevance_check" CHECK (((relevance >= 1) AND (relevance <= 5))),
  CONSTRAINT "source_profiles_stance_check" CHECK ((stance = ANY (ARRAY['favorable'::text, 'neutral'::text, 'unfavorable'::text, 'unclassified'::text])))
);

ALTER TABLE "public"."source_profiles"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.handle_new_portal_user()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
begin
  insert into public.app_users (id, role, name)
  values (new.id,
          coalesce(new.raw_user_meta_data ->> 'role', 'client'),
          coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.is_admin()
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  AS $function$
  select exists (
    select 1 from public.app_users
    where id = auth.uid() and role = 'admin'
  );
$function$;

CREATE OR REPLACE FUNCTION public.is_member (
  pid uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  AS $function$
  select exists (
    select 1 from public.members m
    where m.profile_id = pid and m.user_id = auth.uid()
  );
$function$;

ALTER TABLE "public"."alerts"
  ADD CONSTRAINT "alerts_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."app_users"
  ADD CONSTRAINT "app_users_id_fkey" FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."daily_reports"
  ADD CONSTRAINT "daily_reports_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."keyword_rankings"
  ADD CONSTRAINT "keyword_rankings_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."members"
  ADD CONSTRAINT "members_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."mentions"
  ADD CONSTRAINT "mentions_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."mentions_news"
  ADD CONSTRAINT "mentions_news_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."nbi_snapshots"
  ADD CONSTRAINT "nbi_snapshots_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."profiles"
  ADD CONSTRAINT "profiles_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."alerts"
  ADD CONSTRAINT "alerts_profile_id_fkey" FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE "public"."chat_messages"
  ADD CONSTRAINT "chat_messages_profile_id_fkey" FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE "public"."contents"
  ADD CONSTRAINT "contents_profile_id_fkey" FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE "public"."daily_reports"
  ADD CONSTRAINT "daily_reports_profile_id_fkey" FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE "public"."feedback"
  ADD CONSTRAINT "feedback_profile_id_fkey" FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE "public"."keyword_rankings"
  ADD CONSTRAINT "keyword_rankings_profile_id_fkey" FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE "public"."members"
  ADD CONSTRAINT "members_profile_id_fkey" FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE "public"."mentions"
  ADD CONSTRAINT "mentions_profile_id_fkey" FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE "public"."mentions_news"
  ADD CONSTRAINT "mentions_news_profile_id_fkey" FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE "public"."nbi_snapshots"
  ADD CONSTRAINT "nbi_snapshots_profile_id_fkey" FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE "public"."repairs"
  ADD CONSTRAINT "repairs_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."repairs"
  ADD CONSTRAINT "repairs_profile_id_fkey" FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE "public"."reports"
  ADD CONSTRAINT "reports_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."report_answers"
  ADD CONSTRAINT "report_answers_report_id_fkey" FOREIGN KEY (report_id) REFERENCES public.reports(id) ON DELETE CASCADE;

ALTER TABLE "public"."reports"
  ADD CONSTRAINT "reports_profile_id_fkey" FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE "public"."scan_runs"
  ADD CONSTRAINT "scan_runs_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."scan_runs"
  ADD CONSTRAINT "scan_runs_profile_id_fkey" FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE "public"."source_profiles"
  ADD CONSTRAINT "source_profiles_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."source_profiles"
  ADD CONSTRAINT "source_profiles_profile_id_fkey" FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

CREATE INDEX alerts_profile_idx ON public.alerts USING btree (profile_id, created_at DESC);

CREATE INDEX answers_report_idx ON public.report_answers USING btree (report_id);

CREATE INDEX app_users_role_idx ON public.app_users USING btree (ROLE);

CREATE INDEX chat_messages_profile_idx ON public.chat_messages USING btree (profile_id, created_at DESC);

CREATE INDEX contents_profile_idx ON public.contents USING btree (profile_id, created_at DESC);

CREATE INDEX daily_reports_profile_date_idx ON public.daily_reports USING btree (profile_id, report_date DESC);

CREATE INDEX feedback_profile_idx ON public.feedback USING btree (profile_id, created_at DESC);

CREATE INDEX feedback_status_idx ON public.feedback USING btree (status);

CREATE INDEX mentions_news_domain_idx ON public.mentions_news USING btree (profile_id, DOMAIN);

CREATE INDEX mentions_news_profile_idx ON public.mentions_news USING btree (profile_id, published_at DESC);

CREATE INDEX mentions_profile_idx ON public.mentions USING btree (profile_id, created_at DESC);

CREATE INDEX nbi_snapshots_profile_idx ON public.nbi_snapshots USING btree (profile_id, created_at DESC);

CREATE INDEX rankings_profile_idx ON public.keyword_rankings USING btree (profile_id, keyword, checked_at DESC);

CREATE INDEX repairs_profile_idx ON public.repairs USING btree (profile_id, created_at DESC);

CREATE INDEX reports_profile_idx ON public.reports USING btree (profile_id, created_at DESC);

CREATE INDEX scan_runs_profile_idx ON public.scan_runs USING btree (profile_id, created_at DESC);

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_portal_user();

CREATE POLICY "alerts_admin_select" ON "public"."alerts"
  FOR SELECT
  TO PUBLIC
  USING (public.is_admin());

CREATE POLICY "alerts_admin_update" ON "public"."alerts"
  FOR UPDATE
  TO PUBLIC
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "alerts_member_select" ON "public"."alerts"
  FOR SELECT
  TO PUBLIC
  USING (((owner_id = auth.uid()) OR public.is_member(profile_id)));

CREATE POLICY "alerts_owner_update" ON "public"."alerts"
  FOR UPDATE
  TO PUBLIC
  USING ((owner_id = auth.uid()))
  WITH CHECK ((owner_id = auth.uid()));

CREATE POLICY "app_users_self_select" ON "public"."app_users"
  FOR SELECT
  TO PUBLIC
  USING (((id = auth.uid()) OR public.is_admin()));

CREATE POLICY "app_users_self_update" ON "public"."app_users"
  FOR UPDATE
  TO PUBLIC
  USING ((id = auth.uid()))
  WITH CHECK ((id = auth.uid()));

CREATE POLICY "chat_messages_owner_insert" ON "public"."chat_messages"
  FOR INSERT
  TO PUBLIC
  WITH CHECK (((owner_id = auth.uid()) OR public.is_admin()));

CREATE POLICY "chat_messages_owner_select" ON "public"."chat_messages"
  FOR SELECT
  TO PUBLIC
  USING (((owner_id = auth.uid()) OR public.is_admin()));

CREATE POLICY "contents_admin_select" ON "public"."contents"
  FOR SELECT
  TO PUBLIC
  USING (public.is_admin());

CREATE POLICY "contents_member_select" ON "public"."contents"
  FOR SELECT
  TO PUBLIC
  USING (public.is_member(profile_id));

CREATE POLICY "contents_published_public" ON "public"."contents"
  FOR SELECT
  TO PUBLIC
  USING ((status = 'published'::text));

CREATE POLICY "daily_reports_admin_select" ON "public"."daily_reports"
  FOR SELECT
  TO PUBLIC
  USING (public.is_admin());

CREATE POLICY "daily_reports_owner_select" ON "public"."daily_reports"
  FOR SELECT
  TO PUBLIC
  USING ((owner_id = auth.uid()));

CREATE POLICY "feedback_admin_update" ON "public"."feedback"
  FOR UPDATE
  TO PUBLIC
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "feedback_owner_insert" ON "public"."feedback"
  FOR INSERT
  TO PUBLIC
  WITH CHECK (((owner_id = auth.uid()) OR public.is_admin()));

CREATE POLICY "feedback_owner_select" ON "public"."feedback"
  FOR SELECT
  TO PUBLIC
  USING (((owner_id = auth.uid()) OR public.is_admin()));

CREATE POLICY "rankings_admin_select" ON "public"."keyword_rankings"
  FOR SELECT
  TO PUBLIC
  USING (public.is_admin());

CREATE POLICY "rankings_member_select" ON "public"."keyword_rankings"
  FOR SELECT
  TO PUBLIC
  USING (public.is_member(profile_id));

CREATE POLICY "rankings_owner_select" ON "public"."keyword_rankings"
  FOR SELECT
  TO PUBLIC
  USING ((owner_id = auth.uid()));

CREATE POLICY "members_admin_select" ON "public"."members"
  FOR SELECT
  TO PUBLIC
  USING (public.is_admin());

CREATE POLICY "members_owner_manage" ON "public"."members"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.profiles p
  WHERE ((p.id = members.profile_id) AND (p.owner_id = auth.uid())))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM public.profiles p
  WHERE ((p.id = members.profile_id) AND (p.owner_id = auth.uid())))));

CREATE POLICY "members_self_read" ON "public"."members"
  FOR SELECT
  TO PUBLIC
  USING ((user_id = auth.uid()));

CREATE POLICY "mentions_admin_select" ON "public"."mentions"
  FOR SELECT
  TO PUBLIC
  USING (public.is_admin());

CREATE POLICY "mentions_member_select" ON "public"."mentions"
  FOR SELECT
  TO PUBLIC
  USING (public.is_member(profile_id));

CREATE POLICY "mentions_owner_select" ON "public"."mentions"
  FOR SELECT
  TO PUBLIC
  USING ((owner_id = auth.uid()));

CREATE POLICY "mentions_owner_update" ON "public"."mentions"
  FOR UPDATE
  TO PUBLIC
  USING ((owner_id = auth.uid()))
  WITH CHECK ((owner_id = auth.uid()));

CREATE POLICY "news_admin_select" ON "public"."mentions_news"
  FOR SELECT
  TO PUBLIC
  USING (public.is_admin());

CREATE POLICY "news_member_select" ON "public"."mentions_news"
  FOR SELECT
  TO PUBLIC
  USING (((owner_id = auth.uid()) OR public.is_member(profile_id)));

CREATE POLICY "nbi_admin_select" ON "public"."nbi_snapshots"
  FOR SELECT
  TO PUBLIC
  USING (public.is_admin());

CREATE POLICY "nbi_member_select" ON "public"."nbi_snapshots"
  FOR SELECT
  TO PUBLIC
  USING (((owner_id = auth.uid()) OR public.is_member(profile_id)));

CREATE POLICY "profiles_admin_select" ON "public"."profiles"
  FOR SELECT
  TO PUBLIC
  USING (public.is_admin());

CREATE POLICY "profiles_member_select" ON "public"."profiles"
  FOR SELECT
  TO PUBLIC
  USING (public.is_member(id));

CREATE POLICY "profiles_owner_all" ON "public"."profiles"
  FOR ALL
  TO PUBLIC
  USING ((owner_id = auth.uid()))
  WITH CHECK ((owner_id = auth.uid()));

CREATE POLICY "repairs_admin_select" ON "public"."repairs"
  FOR SELECT
  TO PUBLIC
  USING (public.is_admin());

CREATE POLICY "repairs_member_select" ON "public"."repairs"
  FOR SELECT
  TO PUBLIC
  USING (public.is_member(profile_id));

CREATE POLICY "repairs_owner_select" ON "public"."repairs"
  FOR SELECT
  TO PUBLIC
  USING ((owner_id = auth.uid()));

CREATE POLICY "repairs_owner_update" ON "public"."repairs"
  FOR UPDATE
  TO PUBLIC
  USING ((owner_id = auth.uid()))
  WITH CHECK ((owner_id = auth.uid()));

CREATE POLICY "answers_admin_select" ON "public"."report_answers"
  FOR SELECT
  TO PUBLIC
  USING (public.is_admin());

CREATE POLICY "answers_member_select" ON "public"."report_answers"
  FOR SELECT
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.reports r
  WHERE ((r.id = report_answers.report_id) AND public.is_member(r.profile_id)))));

CREATE POLICY "answers_owner_select" ON "public"."report_answers"
  FOR SELECT
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.reports r
  WHERE ((r.id = report_answers.report_id) AND (r.owner_id = auth.uid())))));

CREATE POLICY "reports_admin_select" ON "public"."reports"
  FOR SELECT
  TO PUBLIC
  USING (public.is_admin());

CREATE POLICY "reports_member_select" ON "public"."reports"
  FOR SELECT
  TO PUBLIC
  USING (public.is_member(profile_id));

CREATE POLICY "reports_owner_select" ON "public"."reports"
  FOR SELECT
  TO PUBLIC
  USING ((owner_id = auth.uid()));

CREATE POLICY "scans_admin_select" ON "public"."scan_runs"
  FOR SELECT
  TO PUBLIC
  USING (public.is_admin());

CREATE POLICY "scans_member_select" ON "public"."scan_runs"
  FOR SELECT
  TO PUBLIC
  USING (((owner_id = auth.uid()) OR public.is_member(profile_id)));

CREATE POLICY "sources_admin_select" ON "public"."source_profiles"
  FOR SELECT
  TO PUBLIC
  USING (public.is_admin());

CREATE POLICY "sources_member_select" ON "public"."source_profiles"
  FOR SELECT
  TO PUBLIC
  USING (((owner_id = auth.uid()) OR public.is_member(profile_id)));

COMMENT ON EXTENSION "pg_cron" IS 'Job scheduler for PostgreSQL';

GRANT EXECUTE ON FUNCTION "public"."handle_new_portal_user"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."handle_new_portal_user"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."handle_new_portal_user"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."handle_new_portal_user"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."is_admin"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."is_admin"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_admin"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_admin"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."is_member"(uuid) TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."is_member"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_member"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_member"(uuid) TO "service_role";

REVOKE ALL ON SEQUENCE "public"."alerts_id_seq" FROM "anon";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."alerts_id_seq" TO "anon";

REVOKE ALL ON SEQUENCE "public"."alerts_id_seq" FROM "authenticated";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."alerts_id_seq" TO "authenticated";

REVOKE ALL ON SEQUENCE "public"."alerts_id_seq" FROM "postgres";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."alerts_id_seq" TO "postgres";

REVOKE ALL ON SEQUENCE "public"."alerts_id_seq" FROM "service_role";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."alerts_id_seq" TO "service_role";

REVOKE ALL ON SEQUENCE "public"."contents_id_seq" FROM "anon";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."contents_id_seq" TO "anon";

REVOKE ALL ON SEQUENCE "public"."contents_id_seq" FROM "authenticated";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."contents_id_seq" TO "authenticated";

REVOKE ALL ON SEQUENCE "public"."contents_id_seq" FROM "postgres";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."contents_id_seq" TO "postgres";

REVOKE ALL ON SEQUENCE "public"."contents_id_seq" FROM "service_role";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."contents_id_seq" TO "service_role";

REVOKE ALL ON SEQUENCE "public"."keyword_rankings_id_seq" FROM "anon";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."keyword_rankings_id_seq" TO "anon";

REVOKE ALL ON SEQUENCE "public"."keyword_rankings_id_seq" FROM "authenticated";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."keyword_rankings_id_seq" TO "authenticated";

REVOKE ALL ON SEQUENCE "public"."keyword_rankings_id_seq" FROM "postgres";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."keyword_rankings_id_seq" TO "postgres";

REVOKE ALL ON SEQUENCE "public"."keyword_rankings_id_seq" FROM "service_role";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."keyword_rankings_id_seq" TO "service_role";

REVOKE ALL ON SEQUENCE "public"."mentions_id_seq" FROM "anon";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."mentions_id_seq" TO "anon";

REVOKE ALL ON SEQUENCE "public"."mentions_id_seq" FROM "authenticated";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."mentions_id_seq" TO "authenticated";

REVOKE ALL ON SEQUENCE "public"."mentions_id_seq" FROM "postgres";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."mentions_id_seq" TO "postgres";

REVOKE ALL ON SEQUENCE "public"."mentions_id_seq" FROM "service_role";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."mentions_id_seq" TO "service_role";

REVOKE ALL ON SEQUENCE "public"."mentions_news_id_seq" FROM "anon";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."mentions_news_id_seq" TO "anon";

REVOKE ALL ON SEQUENCE "public"."mentions_news_id_seq" FROM "authenticated";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."mentions_news_id_seq" TO "authenticated";

REVOKE ALL ON SEQUENCE "public"."mentions_news_id_seq" FROM "postgres";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."mentions_news_id_seq" TO "postgres";

REVOKE ALL ON SEQUENCE "public"."mentions_news_id_seq" FROM "service_role";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."mentions_news_id_seq" TO "service_role";

REVOKE ALL ON SEQUENCE "public"."nbi_snapshots_id_seq" FROM "anon";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."nbi_snapshots_id_seq" TO "anon";

REVOKE ALL ON SEQUENCE "public"."nbi_snapshots_id_seq" FROM "authenticated";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."nbi_snapshots_id_seq" TO "authenticated";

REVOKE ALL ON SEQUENCE "public"."nbi_snapshots_id_seq" FROM "postgres";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."nbi_snapshots_id_seq" TO "postgres";

REVOKE ALL ON SEQUENCE "public"."nbi_snapshots_id_seq" FROM "service_role";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."nbi_snapshots_id_seq" TO "service_role";

REVOKE ALL ON SEQUENCE "public"."repairs_id_seq" FROM "anon";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."repairs_id_seq" TO "anon";

REVOKE ALL ON SEQUENCE "public"."repairs_id_seq" FROM "authenticated";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."repairs_id_seq" TO "authenticated";

REVOKE ALL ON SEQUENCE "public"."repairs_id_seq" FROM "postgres";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."repairs_id_seq" TO "postgres";

REVOKE ALL ON SEQUENCE "public"."repairs_id_seq" FROM "service_role";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."repairs_id_seq" TO "service_role";

REVOKE ALL ON SEQUENCE "public"."report_answers_id_seq" FROM "anon";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."report_answers_id_seq" TO "anon";

REVOKE ALL ON SEQUENCE "public"."report_answers_id_seq" FROM "authenticated";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."report_answers_id_seq" TO "authenticated";

REVOKE ALL ON SEQUENCE "public"."report_answers_id_seq" FROM "postgres";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."report_answers_id_seq" TO "postgres";

REVOKE ALL ON SEQUENCE "public"."report_answers_id_seq" FROM "service_role";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."report_answers_id_seq" TO "service_role";

REVOKE ALL ON SEQUENCE "public"."scan_runs_id_seq" FROM "anon";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."scan_runs_id_seq" TO "anon";

REVOKE ALL ON SEQUENCE "public"."scan_runs_id_seq" FROM "authenticated";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."scan_runs_id_seq" TO "authenticated";

REVOKE ALL ON SEQUENCE "public"."scan_runs_id_seq" FROM "postgres";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."scan_runs_id_seq" TO "postgres";

REVOKE ALL ON SEQUENCE "public"."scan_runs_id_seq" FROM "service_role";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."scan_runs_id_seq" TO "service_role";

REVOKE ALL ON SEQUENCE "public"."source_profiles_id_seq" FROM "anon";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."source_profiles_id_seq" TO "anon";

REVOKE ALL ON SEQUENCE "public"."source_profiles_id_seq" FROM "authenticated";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."source_profiles_id_seq" TO "authenticated";

REVOKE ALL ON SEQUENCE "public"."source_profiles_id_seq" FROM "postgres";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."source_profiles_id_seq" TO "postgres";

REVOKE ALL ON SEQUENCE "public"."source_profiles_id_seq" FROM "service_role";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."source_profiles_id_seq" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."alerts" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."alerts" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."alerts" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."alerts" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."app_users" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."app_users" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."app_users" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."app_users" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."chat_messages" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."chat_messages" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."chat_messages" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."chat_messages" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."contents" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."contents" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."contents" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."contents" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."daily_reports" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."daily_reports" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."daily_reports" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."daily_reports" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."feedback" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."feedback" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."feedback" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."feedback" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."keyword_rankings" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."keyword_rankings" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."keyword_rankings" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."keyword_rankings" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."members" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."members" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."members" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."members" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."mentions" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."mentions" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."mentions" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."mentions" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."mentions_news" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."mentions_news" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."mentions_news" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."mentions_news" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."nbi_snapshots" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."nbi_snapshots" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."nbi_snapshots" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."nbi_snapshots" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."profiles" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."repairs" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."repairs" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."repairs" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."repairs" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."report_answers" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."report_answers" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."report_answers" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."report_answers" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."reports" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."reports" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."reports" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."reports" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."scan_runs" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."scan_runs" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."scan_runs" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."scan_runs" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."secret_store" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."secret_store" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."secret_store" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."secret_store" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."source_profiles" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."source_profiles" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."source_profiles" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."source_profiles" TO "service_role";

SELECT cron.schedule_in_database('noted-keepalive', '15 */12 * * *', 'select 1', 'postgres', NULL, true);

ALTER TABLE "public"."contents"
  ADD CONSTRAINT "contents_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE POLICY "contents_owner_all" ON "public"."contents"
  FOR ALL
  TO PUBLIC
  USING ((owner_id = auth.uid()))
  WITH CHECK ((owner_id = auth.uid()));

