import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { ask } from "./llm.ts";

/* assist — Noted Assistant: chat multilíngue do cliente no portal.
   modo "chat": pergunta → resposta com contexto do cliente
   (NBI, menções, alertas, último report, pipeline de conteúdo) +
   conhecimento sob demanda (Wikipedia sempre; OpenAlex + SEC EDGAR +
   GitHub quando a pergunta pede pesquisa).
   modo "feedback": o cliente descreve ideia/crítica → a IA estrutura
   (categoria/problema/solução/prioridade) → tabela feedback → Studio.
   Idioma: o modelo responde no idioma do cliente (system prompt) — sem seletor.
   RLS: cliente só opera o próprio perfil; admin do estúdio, qualquer um (B5). */

function h(extra?: Record<string, string>) {
  return Object.assign({ "Content-Type": "application/json" }, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS"
  }, extra || {});
}

const looksPt = (s: string) => /\b(que|como|sobre|por que|porque|quando|onde|qual|quais|melhor|melhorias|conselho|sugest[aã]o|pesquis|empresa|mercado|not[ií]cia|sentimento|concorrente|ajuda|obrigad|você)\b/i.test(s);
const researchRe = /(pesquis|research|deep|fundo|background|hist[oó]ric|mercado|market|setor|industry|concorren|competi|financeir|financial|investid|papeis|papers|acad[eê]mic)/i;

/* Wikipedia REST — sem chave, 1 req/s (1 chamada por pergunta, 2 no máximo) */
async function wiki(entity: string, lang: string): Promise<string | null> {
  try {
    const title = entity.trim().replace(/ /g, "_");
    const r = await fetch(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`, { headers: { "User-Agent": "NotedStudio/1.0 (AI visibility studio)" } });
    if (r.status !== 200) return null;
    const j = await r.json().catch(() => null);
    return (j && j.extract) || null;
  } catch { return null; }
}

/* OpenAlex — sem chave (polite pool), 250M papers: contexto setorial/acadêmico */
async function openalex(entity: string): Promise<string | null> {
  try {
    const u = "https://api.openalex.org/works?search=" + encodeURIComponent(entity) + "&per-page=3&sort=cited_by_count:desc";
    const r = await fetch(u, { headers: { "User-Agent": "NotedStudio/1.0 (AI visibility studio)" } });
    if (r.status !== 200) return null;
    const j = await r.json().catch(() => null);
    const works = (j && j.results) || [];
    if (!works.length) return null;
    return works.map((w: any) => (w.title || "") + " (" + (w.publication_year || "?") + ", cited " + (w.cited_by_count || 0) + ")").join(" | ").slice(0, 600);
  } catch { return null; }
}

/* SEC EDGAR FTS — sem chave (UA com contato é exigido), filings de empresas US */
async function edgar(entity: string): Promise<string | null> {
  try {
    const u = "https://efts.sec.gov/LATEST/search-index?q=" + encodeURIComponent('"' + entity + '"') + "&forms=10-K,10-Q,8-K&starthit=0&rows=5";
    const r = await fetch(u, { headers: { "User-Agent": "NotedStudio contact:noted-studio (AI visibility monitor)" } });
    if (r.status !== 200) return null;
    const j = await r.json().catch(() => null);
    const hits = j && j.hits && j.hits.hits;
    if (!Array.isArray(hits) || !hits.length) return null;
    return hits.map((x: any) => (x._source && (x._source.form || "")) + " " + (x._source && (x._source.file_date || "")) + " " + (x._source && (x._source.display_names || []).join(","))).join(" | ").slice(0, 600);
  } catch { return null; }
}

/* GitHub search — token do secret_store (5k req/h) ou anônimo (10/min, ok p/ 1 call) */
async function ghSearch(entity: string, token: string): Promise<string | null> {
  try {
    const hd: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "NotedStudio" };
    if (token) hd.Authorization = "Bearer " + token;
    const r = await fetch("https://api.github.com/search/repositories?q=" + encodeURIComponent(entity) + "&per_page=3&sort=stars", { headers: hd });
    if (r.status !== 200) return null;
    const j = await r.json().catch(() => null);
    const items = (j && j.items) || [];
    if (!items.length) return null;
    return items.map((x: any) => (x.full_name || "") + " (stars " + (x.stargazers_count || 0) + ") " + (x.description || "").slice(0, 80)).join(" | ").slice(0, 600);
  } catch { return null; }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { status: 200, headers: h() });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: h() });

  const url = Deno.env.get("SUPABASE_URL")!;
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const H = { apikey: svc, Authorization: "Bearer " + svc, "Content-Type": "application/json" };

  /* --- auth: JWT do portal --- */
  const token = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  if (!token) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: h() });
  const me = await fetch(url + "/auth/v1/user", { headers: { Authorization: "Bearer " + token, apikey: svc } });
  if (me.status !== 200) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: h() });
  const uid: string = (await me.json().catch(() => null) || {}).id || "";
  if (!uid) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: h() });

  const body = await req.json().catch(() => null);
  const pid = String((body && body.profile_id) || "");
  const message = String((body && body.message) || "").trim();
  const mode = body && body.mode === "feedback" ? "feedback" : "chat";
  if (!pid || !message) return new Response(JSON.stringify({ error: "profile_id and message required" }), { status: 400, headers: h() });
  if (message.length > 4000) return new Response(JSON.stringify({ error: "message too long (max 4000)" }), { status: 400, headers: h() });

  /* --- permissão: dono, admin do estúdio ou membro (mesma regra do collect-news) --- */
  const profR = await fetch(`${url}/rest/v1/profiles?id=eq.${pid}&select=id,name,owner_id,kind,website,keywords,competitors,news_locale`, { headers: H });
  const profs = await profR.json().catch(() => []);
  const prof = Array.isArray(profs) && profs.length ? profs[0] : null;
  if (!prof) return new Response(JSON.stringify({ error: "profile not found" }), { status: 404, headers: h() });
  if (prof.owner_id !== uid) {
    const admin = await (await fetch(`${url}/rest/v1/app_users?id=eq.${uid}&select=role`, { headers: H })).json().catch(() => []);
    const mem = await (await fetch(`${url}/rest/v1/members?profile_id=eq.${pid}&user_id=eq.${uid}&select=role`, { headers: H })).json().catch(() => []);
    const isAdm = Array.isArray(admin) && admin.length === 1 && admin[0].role === "admin";
    if (!isAdm && (!Array.isArray(mem) || mem.length === 0)) return new Response(JSON.stringify({ error: "forbidden" }), { status: 403, headers: h() });
  }

  /* --- contexto do cliente (RLS já corta por perfil; service role lê o escopo do pid) --- */
  const ctxParts: string[] = [];
  ctxParts.push("CLIENT: " + prof.name + " (" + (prof.kind || "company") + (prof.website ? ", site " + prof.website : "") + (prof.news_locale === "pt-BR" ? ", Brazilian company — market in PT-BR" : "") +
    (prof.keywords && prof.keywords.length ? " · focus: " + prof.keywords.join(", ") : "") +
    (prof.competitors && prof.competitors.length ? " · competitors: " + prof.competitors.join(", ") : ""));
  const nbi = await (await fetch(`${url}/rest/v1/nbi_snapshots?profile_id=eq.${pid}&order=created_at.desc&limit=1&select=nbi,ai_vis,web,sentiment,trend`, { headers: H })).json().catch(() => []);
  if (Array.isArray(nbi) && nbi[0]) {
    const s = nbi[0];
    ctxParts.push("NBI (Enterprise Presence Index): " + s.nbi + "/100 — AI visibility " + s.ai_vis + " · web " + s.web + " · sentiment " + s.sentiment + " · trend " + s.trend);
  }
  const news = await (await fetch(`${url}/rest/v1/mentions_news?profile_id=eq.${pid}&order=published_at.desc&limit=10&select=title,domain,sentiment,published_at`, { headers: H })).json().catch(() => []);
  if (Array.isArray(news) && news.length) {
    ctxParts.push("RECENT MENTIONS: " + news.map((x: any) => (x.title || "") + " [" + (x.domain || "") + ", " + (x.sentiment || "neu") + "]").join(" | ").slice(0, 900));
  }
  const alerts = await (await fetch(`${url}/rest/v1/alerts?profile_id=eq.${pid}&order=created_at.desc&limit=3&select=kind,title`, { headers: H })).json().catch(() => []);
  if (Array.isArray(alerts) && alerts.length) {
    ctxParts.push("OPEN ALERTS: " + alerts.map((a: any) => (a.kind || "") + ": " + (a.title || "")).join(" | ").slice(0, 300));
  }
  const reps = await (await fetch(`${url}/rest/v1/reports?profile_id=eq.${pid}&order=created_at.desc&limit=1&select=id`, { headers: H })).json().catch(() => []);
  if (Array.isArray(reps) && reps.length) {
    const ans = await (await fetch(`${url}/rest/v1/report_answers?report_id=eq.${reps[0].id}&select=mentioned,position,sentiment`, { headers: H })).json().catch(() => []);
    if (Array.isArray(ans) && ans.length) {
      const n = ans.length;
      const ment = ans.filter((a: any) => a.mentioned).length;
      let posPts = 0, sPos = 0, sN = 0;
      for (const a of ans) {
        if (a.position) posPts += a.position === 1 ? 1 : a.position === 2 ? 0.6 : 0.3;
        if (a.sentiment) { sN++; if (/warm|pos/i.test(a.sentiment)) sPos++; else if (!/neg|cold/i.test(a.sentiment)) sPos += 0.5; }
      }
      ctxParts.push("LAST AI-ANSWER REPORT: " + ment + "/" + n + " questions mention the client · avg position " + (Math.round((posPts / n) * 100) / 100).toFixed(2) + " · sentiment " + (sN ? Math.round(100 * sPos / sN) : "?") + "% warm");
    }
  }
  const contents = await (await fetch(`${url}/rest/v1/contents?profile_id=eq.${pid}&order=updated_at.desc&limit=3&select=title,status`, { headers: H })).json().catch(() => []);
  if (Array.isArray(contents) && contents.length) {
    ctxParts.push("CONTENT PIPELINE: " + contents.map((c: any) => (c.title || "") + " (" + (c.status || "") + ")").join(" | ").slice(0, 300));
  }

  /* --- conhecimento sob demanda --- */
  const sources: string[] = [];
  if (mode === "chat") {
    const first = looksPt(message) ? "pt" : (prof.news_locale === "pt-BR" ? "pt" : "en");
    const other = first === "pt" ? "en" : "pt";
    const w = (await wiki(prof.name, first)) || (await wiki(prof.name, other));
    if (w) { sources.push("wikipedia"); ctxParts.push("WIKIPEDIA: " + w.slice(0, 900)); }
    if (researchRe.test(message)) {
      const ghTok = await (async () => {
        try {
          const r = await fetch(`${url}/rest/v1/secret_store?key=eq.GITHUB_TOKEN&select=value`, { headers: H });
          const rows = await r.json().catch(() => []);
          return (Array.isArray(rows) && rows[0] && rows[0].value) || "";
        } catch { return ""; }
      })();
      const [oa, eg, gh] = await Promise.all([openalex(prof.name), edgar(prof.name), ghSearch(prof.name, ghTok)]);
      if (oa) { sources.push("openalex"); ctxParts.push("OPENALEX (academic, top by citations): " + oa); }
      if (eg) { sources.push("sec-edgar"); ctxParts.push("SEC EDGAR (US filings): " + eg); }
      if (gh) { sources.push("github"); ctxParts.push("GITHUB (top repos): " + gh); }
    }
  }

  /* --- conversa (últimas 8 mensagens = memória curta) --- */
  const hist = await (await fetch(`${url}/rest/v1/chat_messages?profile_id=eq.${pid}&order=created_at.desc&limit=8&select=role,content`, { headers: H })).json().catch(() => []);
  const history = Array.isArray(hist) ? hist.slice().reverse().map((x: any) => ({ role: x.role, content: x.content })) : [];

  const saveMsg = async (role: string, content: string, provider?: string) => {
    await fetch(`${url}/rest/v1/chat_messages`, {
      method: "POST", headers: H,
      body: JSON.stringify({ profile_id: pid, owner_id: prof.owner_id, role, content, provider: provider || null })
    });
  };

  /* --- modo feedback: estrutura e grava (o Studio vê) --- */
  if (mode === "feedback") {
    const sys = [
      "You triage client feedback about Noted (a studio/product) or its services.",
      "Reply with ONLY a valid JSON object (no markdown fences, no extra text) with keys:",
      '"category" (one of: praise, idea, critique, feature, other), "problem" (one sentence or null), "solution" (one sentence or null), "priority" (integer: 1=urgent, 2=soon, 3=backlog), "summary" (one sentence in the client\'s language summarizing their message).'
    ].join("\n") + "\n\nFEEDBACK:\n" + message;
    let text = "", provider = "";
    try {
      const r = await ask({ system: sys, messages: [{ role: "user", content: message }], maxTokens: 400 });
      text = r.text; provider = r.provider;
    } catch (e) {
      /* LLM fora = feedback não se perde: grava bruto, categoria "other" */
      await saveMsg("user", message);
      await fetch(`${url}/rest/v1/feedback`, { method: "POST", headers: H, body: JSON.stringify({ profile_id: pid, owner_id: prof.owner_id, raw: message, category: "other", structured: null }) });
      const pt = looksPt(message);
      return new Response(JSON.stringify({ ok: true, mode: "feedback", text: pt ? "Sugestão registrada (IA indisponível — ficou bruta)." : "Suggestion saved (AI unavailable — kept raw)." }), { status: 200, headers: h() });
    }
    let parsed: any = null;
    try {
      const a = text.indexOf("{"), b = text.lastIndexOf("}");
      if (a >= 0 && b > a) parsed = JSON.parse(text.slice(a, b + 1));
    } catch { parsed = null; }
    const cat = parsed && ["praise", "idea", "critique", "feature", "other"].includes(parsed.category) ? parsed.category : "other";
    const structured = parsed ? { problem: parsed.problem || null, solution: parsed.solution || null, priority: Number(parsed.priority) >= 1 && Number(parsed.priority) <= 3 ? Number(parsed.priority) : 3, summary: parsed.summary || null } : null;
    await fetch(`${url}/rest/v1/feedback`, { method: "POST", headers: H, body: JSON.stringify({ profile_id: pid, owner_id: prof.owner_id, raw: message, category: cat, structured: structured ? JSON.stringify(structured) : null }) });
    await saveMsg("user", message);
    const pt = looksPt(message);
    const summary = structured && structured.summary ? structured.summary : message.slice(0, 120);
    const reply = (pt ? "Sugestão registrada: " : "Suggestion saved: ") + summary + (pt ? " O estúdio pode vê-la no Studio." : " The studio can see it in the Studio.");
    await saveMsg("assistant", reply, provider);
    return new Response(JSON.stringify({ ok: true, mode: "feedback", text: reply, provider, category: cat }), { status: 200, headers: h() });
  }

  /* --- modo chat --- */
  await saveMsg("user", message);
  const clientLang = looksPt(message) ? "Brazilian Portuguese" : "English";
  const sys = [
    "You are the Noted Assistant, client concierge of Noted Studio (an AI-visibility studio: news monitoring, AI-answer tracking, enterprise presence).",
    "RULES:",
    "1. LANGUAGE LOCK: the client wrote in " + clientLang + ". Your entire answer must be in " + clientLang + " — never in any other language, even if earlier messages in this conversation used a different one.",
    "2. Use ONLY the context below. Never invent numbers, dates, outlets or facts — if a data point is missing, say so plainly in one short sentence.",
    "3. Be direct and concrete: name the numbers, the outlets, the actions. Consultant tone: no flattery, no filler, no bullet spam.",
    "4. Max ~250 words, short paragraphs, at most 3 recommendations, each with its reason.",
    "5. If the question is about improving Noted itself (the product), answer briefly and say the suggestion can be sent via the feedback button."
  ].join("\n") + "\n\nCONTEXT:\n" + ctxParts.join("\n");

  try {
    const r = await ask({ system: sys, messages: [...history, { role: "user", content: message }], maxTokens: 1200 });
    await saveMsg("assistant", r.text, r.provider);
    return new Response(JSON.stringify({ ok: true, mode: "chat", text: r.text, provider: r.provider, sources }), { status: 200, headers: h() });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, mode: "chat", error: String(e) }), { status: 502, headers: h() });
  }
});
