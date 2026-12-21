import "jsr:@supabase/functions-js/edge-runtime.d.ts";

/* collect-news — varredura de notícias sob demanda (regra $0: sem cron, roda só quando o portal pede)
   1 chamada = 1 entidade (perfil ou concorrente), janela 90d.
   B6: locale do perfil (profiles.news_locale) dirige gnews/bing
   (en-US → hl=en-US&gl=US; pt-BR → hl=pt-BR&gl=BR) e, para pt-BR,
   entra o RSS direto de mídia BR (Exame/InfoMoney/Estadão/UOL/Valor).
   Fontes (cascade, todas grátis p/ sempre/sem chave):
   Google News RSS → Bing News RSS → [RSS mídia BR, só pt-BR] → Hacker News (Algolia) → GDELT DOC 2.0.
   (Google bloqueia IP de datacenter de forma intermitente; o cascade garante fonte.)
   Escreve (service role): mentions_news (dedupe por url) + scan_runs (log)
   Entidade principal (nome do perfil): + nbi_snapshots (NBI) + alerts (diff) + source_profiles (radar).
   B5: admin do estúdio (app_users) opera qualquer perfil; senão, dono ou membro. */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function h(extra?: Record<string, string>) {
  return Object.assign({ "Content-Type": "application/json" }, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS"
  }, extra || {});
}

function sentOf(tone: number | null | undefined): string | null {
  if (tone == null) return null;
  if (tone >= 1.5) return "pos";
  if (tone <= -1.5) return "neg";
  return "neu";
}

/* GDELT seendate: "YYYYMMDDTHHMMSSZ" (DOC 2.0) ou "YYYYMMDDHHMMSS" (legado) — UTC */
function parseSeen(s: string | null | undefined): string | null {
  const m = String(s || "").match(/(\d{4})(\d{2})(\d{2})[T ]?(\d{2})(\d{2})(\d{2})/);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])).toISOString();
}

/* Bing News RSS — sem chave, sem quota documentada; o link vem encaixotado num
   redirect (apiclick.aspx?url=...) de onde se extrai a URL real. */
async function bingnews(entity: string, loc: string): Promise<Array<any> | null> {
  try {
    const mkt = loc === "pt-BR" ? "pt-BR" : "en-US";
    const setlang = loc === "pt-BR" ? "pt-BR" : "en";
    const u = "https://www.bing.com/news/search?q=" + encodeURIComponent('"' + entity + '"') +
      "&format=rss&count=50&mkt=" + mkt + "&setlang=" + setlang;
    const r = await fetch(u, { headers: { "User-Agent": "Mozilla/5.0 (compatible; NotedStudio/1.0; AI visibility monitor)" } });
    if (r.status !== 200) return null;
    const xml = await r.text();
    const out: Array<{ title: string; url: string; pub: string; domain: string; excerpt: string }> = [];
    const re = /<item>([\s\S]*?)<\/item>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(xml)) && out.length < 100) {
      const b = m[1];
      const pick = (tag: string) => {
        const mm = b.match(new RegExp("<" + tag + "[^>]*>([\\s\\S]*?)</" + tag + ">"));
        return mm ? decodeEnt(mm[1]) : "";
      };
      let link = pick("link");
      const mm = link.match(/[?&]url=([^&]+)/);
      if (mm) { try { link = decodeURIComponent(mm[1]); } catch {} }
      let domain = "bing.com";
      try { domain = new URL(link).hostname.replace(/^www\./, ""); } catch {}
      out.push({
        title: pick("title"),
        url: link,
        pub: pick("pubDate"),
        domain,
        excerpt: pick("description").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300)
      });
    }
    return out;
  } catch { return null; }
}

/* Hacker News (Algolia) — sem chave, 10k req/h por IP (documentado), grátis p/ sempre.
   Só stories (comentário = ruído); post sem URL vira link p/ o item do HN. */
async function hnsearch(entity: string): Promise<Array<any> | null> {
  try {
    const since = Math.floor((Date.now() - 90 * 864e5) / 1000);
    const u = "https://hn.algolia.com/api/v1/search?query=" + encodeURIComponent('"' + entity + '"') +
      "&tags=story&hitsPerPage=100&numericFilters=created_at_i>=" + since;
    const r = await fetch(u, { headers: { "User-Agent": "NotedStudio/1.0 (AI visibility studio)" } });
    if (r.status !== 200) return null;
    const j = await r.json();
    const hits = Array.isArray(j && j.hits) ? j.hits : [];
    return hits.filter((x: any) => x && x.title && x.objectID).map((x: any) => {
      const link = x.url || ("https://news.ycombinator.com/item?id=" + x.objectID);
      let domain = "news.ycombinator.com";
      try { domain = new URL(link).hostname.replace(/^www\./, ""); } catch {}
      return {
        title: String(x.title),
        url: String(link),
        pub: x.created_at ? new Date(x.created_at).toISOString() : null,
        domain,
        excerpt: ""
      };
    });
  } catch { return null; }
}

/* GDELT: limite público = 1 query/15min por IP. A egress da edge é compartilhada,
   então a 1ª entidade do sweep tem chance, as outras caem no fallback logo.
   1 tentativa só (sem backoff) — o resto do sweep não pode esperar 44s por entity. */
async function gdelt(entity: string): Promise<Array<any> | null> {
  const u = "https://api.gdeltproject.org/api/v2/doc/doc?query=" + encodeURIComponent('"' + entity + '"') +
    "&mode=ArtList&maxrecords=250&format=json&timespan=90d&sort=DateDesc";
  try {
    const r = await fetch(u, { headers: { "User-Agent": "NotedStudio/1.0 (AI visibility studio)" } });
    if (r.status !== 200) return null;
    const j = await r.json();
    /* DOC 2.0 ArtList devolve { articles: [...] } (ou array em formatos legados) */
    const arr = Array.isArray(j) ? j : (j && j.articles) || [];
    return Array.isArray(arr) ? arr : [];
  } catch { return null; }
}

function decodeEnt(s: string): string {
  return String(s || "")
    .replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");
}

async function gnews(entity: string, loc: string): Promise<Array<any> | null> {
  try {
    const geo = loc === "pt-BR" ? "hl=pt-BR&gl=BR&ceid=BR:pt-419" : "hl=en-US&gl=US&ceid=US:en";
    const u = "https://news.google.com/rss/search?q=" + encodeURIComponent('"' + entity + '" when:90d') + "&" + geo;
    const r = await fetch(u);
    if (r.status !== 200) return null;
    const xml = await r.text();
    const out: Array<{ title: string; url: string; pub: string; domain: string; excerpt: string }> = [];
    const re = /<item>([\s\S]*?)<\/item>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(xml)) && out.length < 100) {
      const b = m[1];
      const pick = (tag: string) => {
        const mm = b.match(new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">"));
        return mm ? decodeEnt(mm[1]) : "";
      };
      const src = (b.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1] || "";
      out.push({
        title: pick("title"),
        url: pick("link"),
        pub: pick("pubDate"),
        domain: decodeEnt(src) || "news.google.com",
        excerpt: pick("description").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300)
      });
    }
    return out;
  } catch { return null; }
}

/* RSS direto de mídia BR (B6) — sem chave, sem quota; feed geral de cada veículo
   filtrado pelo nome da entidade (match normalizado, sem acento). Cobertura
   PT-BR que gnews/bing perdem (viés de índice) — vale p/ perfis pt-BR. */
const BR_FEEDS: Array<{ name: string; url: string }> = [
  { name: "exame.com", url: "https://exame.com/feed/" },
  { name: "infomoney.com.br", url: "https://www.infomoney.com.br/feed/" },
  { name: "estadao.com.br", url: "https://www.estadao.com.br/feed/ultimas" },
  { name: "uol.com.br", url: "https://www.uol.com.br/ultimas-noticias/feed/" },
  { name: "valor.globo.com", url: "https://valor.globo.com/rss/ultimas-noticias.xml" }
];
const normBr = (s: string) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
async function rssbr(entity: string): Promise<Array<any> | null> {
  const target = normBr(entity).trim();
  if (target.length < 3) return null;
  try {
    const results = await Promise.all(BR_FEEDS.map(async (f) => {
      try {
        const r = await fetch(f.url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; NotedStudio/1.0; AI visibility monitor)" }, signal: AbortSignal.timeout(12000) });
        if (r.status !== 200) return [];
        const xml = await r.text();
        const out: Array<{ title: string; url: string; pub: string; domain: string; excerpt: string }> = [];
        const re = /<item>([\s\S]*?)<\/item>/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(xml)) && out.length < 50) {
          const b = m[1];
          const pick = (tag: string) => {
            const mm = b.match(new RegExp("<" + tag + "[^>]*>([\\s\\S]*?)</" + tag + ">"));
            return mm ? decodeEnt(mm[1]) : "";
          };
          const title = pick("title");
          const desc = pick("description").replace(/<[^>]+>/g, " ").trim();
          if (!title) continue;
          if (target && (normBr(title).includes(target) || normBr(desc).includes(target))) {
            out.push({ title, url: pick("link"), pub: pick("pubDate"), domain: f.name, excerpt: desc.slice(0, 300) });
          }
        }
        return out;
      } catch { return []; }
    }));
    return results.flat().slice(0, 100);
  } catch { return null; }
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { status: 200, headers: h() });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: h() });

  const url = Deno.env.get("SUPABASE_URL")!;
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const H = { apikey: svc, Authorization: "Bearer " + svc, "Content-Type": "application/json" };

  /* --- auth: quem está chamando (JWT do portal) --- */
  const token = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  if (!token) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: h() });
  const me = await fetch(url + "/auth/v1/user", { headers: { Authorization: "Bearer " + token, apikey: svc } });
  if (me.status !== 200) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: h() });
  const uid: string = (await me.json().catch(() => null) || {}).id || "";
  if (!uid) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: h() });

  const body = await req.json().catch(() => null);
  const pid = String((body && body.profile_id) || "");
  const entity = String((body && body.entity) || "").trim();
  if (!pid || !entity) return new Response(JSON.stringify({ error: "profile_id and entity required" }), { status: 400, headers: h() });

  /* --- permissão: dono do perfil ou membro (owner/viewer) --- */
  const profR = await fetch(`${url}/rest/v1/profiles?id=eq.${pid}&select=id,name,owner_id,news_locale`, { headers: H });
  const profs = await profR.json().catch(() => []);
  const prof = Array.isArray(profs) && profs.length ? profs[0] : null;
  if (!prof) return new Response(JSON.stringify({ error: "profile not found" }), { status: 404, headers: h() });
  if (prof.owner_id !== uid) {
    /* B5: admin do estúdio opera qualquer perfil; senão, dono ou membro (owner/viewer) */
    const admin = await (await fetch(`${url}/rest/v1/app_users?id=eq.${uid}&select=role`, { headers: H })).json().catch(() => []);
    const mem = await (await fetch(`${url}/rest/v1/members?profile_id=eq.${pid}&user_id=eq.${uid}&select=role`, { headers: H })).json().catch(() => []);
    const isAdm = Array.isArray(admin) && admin.length === 1 && admin[0].role === "admin";
    if (!isAdm && (!Array.isArray(mem) || mem.length === 0)) return new Response(JSON.stringify({ error: "forbidden" }), { status: 403, headers: h() });
  }

  /* --- rate guard: no máx. 1 varredura / 5s por perfil --- */
  const last = await (await fetch(`${url}/rest/v1/scan_runs?profile_id=eq.${pid}&order=created_at.desc&limit=1&select=created_at`, { headers: H })).json().catch(() => []);
  if (Array.isArray(last) && last[0] && Date.now() - new Date(last[0].created_at).getTime() < 5000) {
    return new Response(JSON.stringify({ error: "run too soon — wait 5s" }), { status: 429, headers: h() });
  }

  const eenc = encodeURIComponent(entity);
  const started = new Date().toISOString();
  const loc = prof.news_locale === "pt-BR" ? "pt-BR" : "en-US";
  const lang = loc === "pt-BR" ? "pt" : "en";

  /* --- coleta: cascade de fontes grátis p/ sempre.
     gnews (primária, match exato) → bing (2ª, IP costuma passar) →
     hn (3ª, cobertura tech) → gdelt (4ª, traz tone/sentimento mas 429 frequente
     na egress compartilhada). Google bloqueia IP datacenter de forma
     intermitente (503) — por isso o cascade. */
  let rows: Array<{ title: string; url: string; domain: string; excerpt: string; published_at: string | null; tone: number | null; lang: string | null }> = [];
  let source = "none";
  const gn = await gnews(entity, loc);
  if (gn) {
    source = "gnews";
    for (const it of gn) {
      if (!it || !it.url || !it.title) continue;
      rows.push({ title: it.title, url: it.url, domain: it.domain, excerpt: it.excerpt, published_at: it.pub ? new Date(it.pub).toISOString() : null, tone: null, lang });
    }
  }
  if (!rows.length) {
    const bn = await bingnews(entity, loc);
    if (bn) {
      source = "bing";
      for (const it of bn) {
        if (!it || !it.url || !it.title) continue;
        rows.push({ title: it.title, url: it.url, domain: it.domain, excerpt: it.excerpt, published_at: it.pub ? new Date(it.pub).toISOString() : null, tone: null, lang });
      }
    }
  }
  if (!rows.length && loc === "pt-BR") {
    const br = await rssbr(entity);
    if (br) {
      source = "rssbr";
      for (const it of br) {
        if (!it || !it.url || !it.title) continue;
        rows.push({ title: it.title, url: it.url, domain: it.domain, excerpt: it.excerpt, published_at: it.pub ? new Date(it.pub).toISOString() : null, tone: null, lang });
      }
    }
  }
  if (!rows.length) {
    const hn = await hnsearch(entity);
    if (hn) {
      source = "hn";
      for (const it of hn) {
        if (!it || !it.url || !it.title) continue;
        rows.push({ title: it.title, url: it.url, domain: it.domain, excerpt: it.excerpt, published_at: it.pub, tone: null, lang: null });
      }
    }
  }
  if (!rows.length) {
    const g = await gdelt(entity);
    if (g) {
      source = "gdelt";
      for (const it of g) {
        if (!it || !it.url || !it.title) continue;
        rows.push({ title: String(it.title), url: String(it.url), domain: String(it.domain || "unknown"), excerpt: "", published_at: parseSeen(it.seendate), tone: it.tone != null ? Math.round(Number(it.tone) * 100) / 100 : null, lang: null });
      }
    }
  }

  /* --- upsert em mentions_news (dedupe por url) --- */
  let inserted: Array<{ domain: string; tone: number | null }> = [];
  let insErr: string | null = null;
  if (rows.length) {
    const payload = rows.map((x) => ({
      profile_id: pid, owner_id: prof.owner_id, entity, source,
      domain: x.domain, title: x.title.slice(0, 400), url: x.url, excerpt: x.excerpt || null,
      language: x.lang, country: null, tone: x.tone, sentiment: sentOf(x.tone),
      published_at: x.published_at
    }));
    const ins = await fetch(`${url}/rest/v1/mentions_news`, {
      method: "POST",
      headers: Object.assign({}, H, { Prefer: "resolution=ignore-duplicates,return=representation" }),
      body: JSON.stringify(payload)
    });
    /* 409 = todas as linhas eram duplicatas (re-varredura sem novidade) — sucesso, não erro */
    inserted = (ins.status === 201 || ins.status === 409) ? await ins.json().catch(() => []) : [];
    if (ins.status !== 201 && ins.status !== 409) { insErr = "insert " + ins.status; inserted = []; }
  }

  /* --- log da varredura --- */
  await fetch(`${url}/rest/v1/scan_runs`, {
    method: "POST", headers: H,
    body: JSON.stringify({ profile_id: pid, owner_id: prof.owner_id, entity, source, items: rows.length, inserted: inserted.length, error: insErr || (rows.length === 0 ? (source === "none" ? "all sources failed (rate limit?)" : "no coverage in window") : null) })
  });

  /* --- entidade principal: NBI + alertas + radar de mídia --- */
  let nbi: number | null = null, pillars: Record<string, number> | null = null, alertsNew = 0;
  if (entity === prof.name) {
    const now = Date.now();
    const d14 = new Date(now - 14 * 864e5).toISOString();
    const d90 = new Date(now - 90 * 864e5).toISOString();

    const r14 = await (await fetch(`${url}/rest/v1/mentions_news?profile_id=eq.${pid}&entity=eq.${eenc}&published_at=gte.${d14}&select=domain,tone,published_at`, { headers: H })).json().catch(() => []);
    const priorDomains = new Set<string>();
    let c7 = 0, cPrev = 0, toneN = 0, toneSum = 0, tonePrevN = 0, tonePrevSum = 0, latest: number | null = null;
    if (Array.isArray(r14)) for (const x of r14) {
      priorDomains.add(x.domain);
      const t = x.published_at ? new Date(x.published_at).getTime() : NaN;
      const in7 = !isNaN(t) && t >= now - 7 * 864e5;
      if (in7) {
        c7++;
        if (x.tone != null) { toneN++; toneSum += Number(x.tone); }
        if (!isNaN(t) && (latest == null || t > latest)) latest = t;
      } else {
        cPrev++;
        if (x.tone != null) { tonePrevN++; tonePrevSum += Number(x.tone); }
      }
    }

    /* pilar IA: último report (menções + posição + sentimento) */
    const reps = await (await fetch(`${url}/rest/v1/reports?profile_id=eq.${pid}&order=created_at.desc&limit=2&select=id`, { headers: H })).json().catch(() => []);
    let ai = 0, aiSent = null as number | null, prevAiRate = null as number | null;
    if (Array.isArray(reps) && reps.length) {
      const ans = await (await fetch(`${url}/rest/v1/report_answers?report_id=eq.${reps[0].id}&select=mentioned,position,sentiment`, { headers: H })).json().catch(() => []);
      const n = (Array.isArray(ans) ? ans.length : 0) || 1;
      let ment = 0, posPts = 0, sN = 0, sPts = 0;
      for (const a of ans) {
        if (a.mentioned) ment++;
        if (a.position) posPts += a.position === 1 ? 1 : a.position === 2 ? 0.6 : 0.3;
        if (a.sentiment) { sN++; if (/neg|cold/i.test(a.sentiment)) {} else if (/warm|pos/i.test(a.sentiment)) sPts++; else sPts += 0.5; }
      }
      ai = clamp(Math.round(0.6 * 100 * (ment / n) + 0.4 * 100 * (posPts / n)), 0, 100);
      if (sN) aiSent = Math.round(100 * (sPts / sN));
      if (reps.length >= 2) {
        const ans2 = await (await fetch(`${url}/rest/v1/report_answers?report_id=eq.${reps[1].id}&select=mentioned`, { headers: H })).json().catch(() => []);
        if (Array.isArray(ans2) && ans2.length) prevAiRate = 100 * (ans2.filter((a: any) => a.mentioned).length / ans2.length);
      }
    }

    /* pilares (adaptação do IFDE p/ contexto enterprise) */
    const p_ai = ai;
    let p_web = Math.round(100 * (1 - Math.exp(-c7 / 15)));
    if (latest != null && now - latest <= 48 * 3600e3) p_web = Math.min(100, p_web + 10);
    p_web = clamp(p_web, 0, 100);
    const sNews = toneN ? clamp(Math.round(50 + (toneSum / toneN) * 5), 0, 100) : null;
    let p_sent = 50;
    if (sNews != null && aiSent != null) p_sent = Math.round((sNews + aiSent) / 2);
    else if (sNews != null) p_sent = sNews;
    else if (aiSent != null) p_sent = aiSent;
    const ratio = cPrev > 0 ? c7 / cPrev : (c7 > 0 ? 2 : 1);
    const p_trend = (c7 === 0 && cPrev === 0) ? 50 : clamp(Math.round(50 + 30 * Math.log2(ratio)), 5, 95);
    const F = 5; /* piso: perfil novo não zera o índice */
    nbi = Math.round(Math.pow(Math.max(p_ai, F) * Math.max(p_web, F) * Math.max(p_sent, F) * Math.max(p_trend, F), 0.25) * 100) / 100;
    pillars = { ai: p_ai, web: p_web, sentiment: p_sent, trend: p_trend };

    await fetch(`${url}/rest/v1/nbi_snapshots`, {
      method: "POST", headers: H,
      body: JSON.stringify({
        profile_id: pid, owner_id: prof.owner_id, nbi,
        ai_vis: p_ai, web: p_web, sentiment: p_sent, trend: p_trend,
        meta: { c7, cPrev7: cPrev, avgTone7: toneN ? Math.round((toneSum / toneN) * 100) / 100 : null, toneN, latest, aiMentions: ai }
      })
    });

    /* --- alertas (diff, dedupe 1 por tipo/dia) --- */
    const day = new Date().toISOString().slice(0, 10);
    const alerts: Array<Record<string, any>> = [];
    const negNew = inserted.filter((x) => x.tone != null && Number(x.tone) <= -3).length;
    const anyVeryNeg = inserted.some((x) => x.tone != null && Number(x.tone) <= -5);
    if (negNew >= 3 || anyVeryNeg) {
      alerts.push({ kind: "crisis", severity: "imediata", dedup_key: "crisis:" + day, title: "Negative spike: " + negNew + " new critical mentions", detail: { negNew, total: inserted.length } });
    }
    const t7 = toneN ? toneSum / toneN : null, tPrev = tonePrevN ? tonePrevSum / tonePrevN : null;
    if (t7 != null && tPrev != null && toneN >= 3 && tonePrevN >= 3 && t7 - tPrev <= -2) {
      alerts.push({ kind: "sentiment_shift", severity: t7 - tPrev <= -4 ? "1h" : "6h", dedup_key: "sentshift:" + day, title: "Sentiment dropped " + Math.abs(Math.round((t7 - tPrev) * 10)) / 10 + " pts (7d vs prev)", detail: { t7: Math.round(t7 * 100) / 100, tPrev: Math.round(tPrev * 100) / 100 } });
    }
    if (prevAiRate != null && ai - prevAiRate <= -20) {
      alerts.push({ kind: "ai_shift", severity: "6h", dedup_key: "aishift:" + day, title: "AI visibility dropped " + (prevAiRate - ai) + " pts vs last run", detail: { now: ai, prev: prevAiRate } });
    }
    const newDom = Array.from(new Set(inserted.map((x) => x.domain).filter((d) => !priorDomains.has(d))));
    if (newDom.length) {
      alerts.push({ kind: "new_source", severity: "24h", dedup_key: "newsource:" + day, title: newDom.length + " new " + (newDom.length === 1 ? "outlet" : "outlets") + " mentioning you", detail: { domains: newDom.slice(0, 10) } });
    }
    if (alerts.length) {
      const al = await fetch(`${url}/rest/v1/alerts`, {
        method: "POST",
        headers: Object.assign({}, H, { Prefer: "resolution=ignore-duplicates" }),
        body: JSON.stringify(alerts.map((a) => Object.assign({ profile_id: pid, owner_id: prof.owner_id, status: "unread" }, a)))
      });
      alertsNew = al.status === 201 ? alerts.length : 0;
    }

    /* --- radar de mídia: classifica veículos (90d, min 5 matérias) --- */
    const r90 = await (await fetch(`${url}/rest/v1/mentions_news?profile_id=eq.${pid}&entity=eq.${eenc}&published_at=gte.${d90}&select=domain,tone`, { headers: H })).json().catch(() => []);
    if (Array.isArray(r90) && r90.length) {
      const agg: Record<string, { n: number; tn: number; ts: number }> = {};
      for (const x of r90) {
        const a = (agg[x.domain] = agg[x.domain] || { n: 0, tn: 0, ts: 0 });
        a.n++;
        if (x.tone != null) { a.tn++; a.ts += Number(x.tone); }
      }
      const nowIso = new Date().toISOString();
      for (const [dom, a] of Object.entries(agg)) {
        const toneAvg = a.tn ? Math.round((a.ts / a.tn) * 100) / 100 : null;
        let stance = "unclassified";
        if (a.n >= 5) stance = toneAvg == null ? "neutral" : toneAvg >= 1.5 ? "favorable" : toneAvg <= -1.5 ? "unfavorable" : "neutral";
        const relevance = a.n >= 16 ? 5 : a.n >= 8 ? 4 : a.n >= 4 ? 3 : a.n >= 2 ? 2 : 1;
        await fetch(`${url}/rest/v1/source_profiles?on_conflict=profile_id,domain`, {
          method: "POST",
          headers: Object.assign({}, H, { Prefer: "resolution=merge-duplicates" }),
          body: JSON.stringify({ profile_id: pid, owner_id: prof.owner_id, domain: dom, stance, relevance, articles_90: a.n, tone_avg: toneAvg, last_checked: nowIso })
        });
      }
    }
  }

  return new Response(JSON.stringify({
    ok: true, entity, source, total: rows.length, inserted: inserted.length,
    nbi, pillars, alertsNew, started, finished: new Date().toISOString()
  }), { status: 200, headers: h() });
});
