/* noted — assets + /p/<slug> (SSR: HTML completo, zero JS) + /sitemap.xml + scheduled (collector sob demanda, sem cron)
   Páginas (/, /app/, /pub) são texto importado e respondidas pelo worker — não existem na
   camada de assets (ver .assetsignore), então SEMPRE passam por withSecurity (headers). */
import homeHtml from "./home.html" with { type: "text" };
import appHtml from "./app/app.html" with { type: "text" };
import pubHtml from "./pub-fallback.html" with { type: "text" };
const PAGE_HEADERS = { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=0, must-revalidate" };
const COLLECT_URL = "https://yrpxhpnorjwzffnlhtqo.supabase.co/functions/v1/collect-rankings";
const REPORT_URL = "https://yrpxhpnorjwzffnlhtqo.supabase.co/functions/v1/daily-report";
const SUPABASE_URL = "https://yrpxhpnorjwzffnlhtqo.supabase.co";
// publishable key (mesma do pub.html) — RLS expõe só conteúdo publicado
const SUPABASE_KEY = "sb_publishable_j7XBhGE5zmDSbYAzadyuhw_Wz4KGpO7";

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/* frame-ancestors s/ meta CSP (inválido lá) → header HTTP em toda resposta HTML */
function withSecurity(res) {
  const out = new Response(res.body, res);
  out.headers.set("Content-Security-Policy", "frame-ancestors 'none'");
  out.headers.set("X-Content-Type-Options", "nosniff");
  out.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  return out;
}
/* markdown mínimo — mesmo render do pub.js: ## e parágrafos, sempre escapado */
const md = (s) =>
  String(s || "")
    .split(/\n{2,}/)
    .map((b) => {
      b = b.trim();
      if (!b) return "";
      if (/^# /.test(b)) return "";
      if (/^## /.test(b)) return "<h2>" + esc(b.slice(3)) + "</h2>";
      return "<p>" + esc(b).replace(/\n/g, "<br>") + "</p>";
    })
    .join("");
const fmtDate = (iso) => new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });

/* /p/<slug> renderizado no servidor: página completa SEM JS — visível p/ todos os crawlers de IA
   (estudo A12: ChatGPT, Claude, Bing, Perplexity, Meta e Amazon falham com conteúdo injetado via JS) */
function renderPub(c, u) {
  const url = u.origin + "/p/" + c.slug;
  const title = c.title || "noted.";
  const published = new Date(c.created_at || new Date().toISOString());
  const modified = new Date(c.updated_at || c.created_at || published);
  const byline = "Published " + fmtDate(published) + (modified.getTime() !== published.getTime() ? " · Updated " + fmtDate(modified) : "");
  const jsonld = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Article",
    headline: title,
    description: c.meta_desc || "",
    datePublished: published.toISOString(),
    dateModified: modified.toISOString(),
    mainEntityOfPage: url,
    author: { "@type": "Organization", name: "Noted", url: u.origin + "/" },
    publisher: { "@type": "Organization", name: "Noted" },
  });
  return (
    '<!doctype html>\n<html lang="en" translate="no">\n<head>\n<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">\n' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'self\' https://fonts.googleapis.com; font-src \'self\' data: https://fonts.gstatic.com; img-src \'self\' data:; base-uri \'none\'; frame-ancestors \'none\'">\n' +
    "<title>" + esc(title) + " — Noted</title>\n" +
    '<meta name="description" content="' + esc(c.meta_desc || "") + '">\n' +
    '<link rel="canonical" href="' + url + '">\n' +
    '<meta property="og:type" content="article">\n<meta property="og:site_name" content="Noted">\n' +
    '<meta property="og:title" content="' + esc(title) + '">\n<meta property="og:description" content="' + esc(c.meta_desc || "") + '">\n' +
    '<meta property="og:url" content="' + url + '">\n<meta property="og:image" content="' + u.origin + '/og.png">\n' +
    '<meta name="twitter:card" content="summary_large_image">\n' +
    '<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 64 64\'%3E%3Crect width=\'64\' height=\'64\' rx=\'14\' fill=\'%23F9F7F3\'/%3E%3Ctext x=\'12\' y=\'47\' font-family=\'Georgia,serif\' font-size=\'42\' font-weight=\'600\' fill=\'%23261E21\'%3En%3C/text%3E%3Ccircle cx=\'50\' cy=\'43\' r=\'5.5\' fill=\'%238E2740\'/%3E%3C/svg%3E">\n' +
    '<meta name="theme-color" content="#F9F7F3">\n' +
    '<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n' +
    '<link href="https://fonts.googleapis.com/css2?family=Josefin+Sans:wght@300;400&family=Montserrat:wght@700;800&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">\n' +
    '<link rel="stylesheet" href="/assets/pub.css">\n' +
    '<script type="application/ld+json">' + jsonld + "</script>\n" +
    "</head>\n<body>\n" +
    '<header><div class="wrap top">\n  <a class="wordmark" href="/">noted<i></i></a>\n  <a class="back" href="/">&larr; site</a>\n</div></header>\n' +
    '<main><div class="wrap" id="doc">\n  <p class="eyebrow">Noted · Published</p>\n  <h1>' + esc(title) + "</h1>\n" +
    '  <p class="byline">' + esc(byline) + "</p>\n" +
    "  <div class=\"article\">" + md(c.body_md) + "</div>\n</div></main>\n" +
    '<footer><div class="wrap ft">\n  <span>noted. — We make sure the AI cites you.</span>\n  <a href="/#contact">Get your Answer Report →</a>\n</div></footer>\n' +
    "</body>\n</html>"
  );
}

export default {
  async fetch(request, env) {
    if (request.headers.get("cf-scheduled")) {
      /* cron 0 11 * * * (08:00 BRT): relatório diário da IA a partir dos dados
         já guardados — a coleta continua SOB DEMANDA (regra $0); o hook do
         collect só roda se COLLECT_CRON=1 no env do worker (desligado) */
      try {
        const r = await fetch(REPORT_URL, { method: "POST", headers: { "x-trigger-token": env.TRIGGER_TOKEN || "" } });
        if (env.COLLECT_CRON === "1") {
          const c = await fetch(COLLECT_URL, { method: "POST", headers: { "x-trigger-token": env.TRIGGER_TOKEN || "" } });
          return new Response("daily " + r.status + " collect " + c.status);
        }
        return new Response("daily-report " + r.status);
      } catch (e) {
        return new Response("daily failed: " + e, { status: 500 });
      }
    }
    const u = new URL(request.url);
    /* Páginas HTML: respondidas aqui (withSecurity) — não existem na camada de assets,
       então a edge não tem como servi-las sem rodar este código. */
    if (u.pathname === "/" || u.pathname === "/index.html") {
      return withSecurity(new Response(homeHtml, { headers: PAGE_HEADERS }));
    }
    if (u.pathname === "/app" || u.pathname === "/app/") {
      return withSecurity(new Response(appHtml, { headers: PAGE_HEADERS }));
    }
    if (u.pathname === "/pub" || u.pathname === "/pub.html") {
      return withSecurity(new Response(pubHtml, { headers: PAGE_HEADERS }));
    }
    // sitemap: raiz + todos os /p/ publicados, gerado na hora (não fossiliza, sem cron)
    if (u.pathname === "/sitemap.xml") {
      const base = u.origin;
      const urls = ["<url><loc>" + base + "/</loc></url>"];
      try {
        const r = await fetch(SUPABASE_URL + "/rest/v1/contents?select=slug&status=eq.published&order=created_at.desc", {
          headers: { apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY },
        });
        if (r.ok) {
          for (const row of await r.json()) {
            if (row && row.slug) urls.push("<url><loc>" + base + "/p/" + row.slug + "</loc></url>");
          }
        }
      } catch (e) {
        /* degrada gracioso: sitemap só com a raiz */
      }
      return new Response(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls.join("\n") + "\n</urlset>",
        { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } },
      );
    }
    const m = u.pathname.match(/^\/p\/([^\/]+)\/?$/);
    if (m && m[1].indexOf("..") === -1) {
      const slug = decodeURIComponent(m[1]);
      // SSR: busca a peça (RLS só devolve published) e responde HTML completo, sem JS
      try {
        const r = await fetch(
          SUPABASE_URL + "/rest/v1/contents?select=title,slug,meta_desc,body_md,created_at,updated_at&slug=eq." + encodeURIComponent(slug) + "&limit=1",
          { headers: { apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY } },
        );
        if (r.ok) {
          const rows = await r.json();
          if (rows.length) {
            return withSecurity(
              new Response(renderPub(rows[0], u), {
                headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" },
              })
            );
          }
        }
      } catch (e) {
        /* Supabase fora do ar → fallback: shell com JS (browser) */
      }
      return withSecurity(new Response(pubHtml, { headers: PAGE_HEADERS }));
    }
/* /_ai — proxy autenticado p/ Cloudflare Workers AI (10.000 neurons/dia grátis,
   reset 00:00 UTC, sem cartão). 3º elo da cascade LLM (llm.ts): Gemini → Groq →
   Workers AI. Auth sem segredo novo: o caller (edge function assist) manda o
   service role JWT e o worker confere na função verify-ai-caller (comparação
   exata server-side — a chave não sai do Supabase; repo público: segredo
   estático no worker fora de questão). */
if (u.pathname === "/_ai" && request.method === "POST") {
  const caller = (request.headers.get("authorization") || "").replace("Bearer ", "");
  if (!caller) return new Response("unauthorized", { status: 401 });
  let okAuth = false;
  try {
    const v = await fetch(SUPABASE_URL + "/functions/v1/verify-ai-caller", {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY },
      body: JSON.stringify({ token: caller })
    });
    const j = await v.json().catch(() => null);
    okAuth = v.status === 200 && !!(j && j.ok);
  } catch { okAuth = false; }
  if (!okAuth) return new Response("unauthorized", { status: 401 });
  try {
    const b = await request.json().catch(() => null);
    const messages = (b && Array.isArray(b.messages)) ? b.messages : [];
    const model = (b && typeof b.model === "string" && b.model) || "@cf/openai/gpt-oss-20b";
    if (!messages.length) return new Response(JSON.stringify({ error: "messages required" }), { status: 400, headers: { "content-type": "application/json" } });
    /* reasoning_effort: "low" — o gpt-oss é reasoning model e com o default
       (medium) o "pensamento" devora o budget de max_tokens e o texto chega vazio */
    const res = await env.AI.run(model, { messages, max_tokens: 1024, reasoning_effort: "low" });
    /* gpt-oss devolve shape OpenAI (choices[].message.content = string);
       modelos meta/llama devolvem shape Workers AI (result.message.content = [{text}]) */
    let text = "";
    if (res && Array.isArray(res.choices)) {
      text = res.choices.map((c) => (c && c.message && typeof c.message.content === "string" ? c.message.content : "")).join("").trim();
    } else {
      const r2 = (res && res.result) || {};
      const cands = [r2.message && r2.message.content, r2.content].filter((x) => Array.isArray(x));
      for (const arr of cands) for (const c of arr) {
        if (c && typeof c.text === "string" && c.text.trim()) text = c.text;
      }
      if (text) text = text.trim();
    }
    return new Response(JSON.stringify({ ok: !!text, text, model }), { headers: { "content-type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: String((e && e.message) || e) }), { status: 502, headers: { "content-type": "application/json" } });
  }
}
    return withSecurity(await env.ASSETS.fetch(request));
  }
};
