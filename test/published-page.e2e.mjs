/* E2E — página publicada /p/<slug> no site no ar
   Uso: node test/published-page.e2e.mjs [base_url]   (default: https://noted.noted.workers.dev)
   Sem dependências — fetch global (Node 18+). Exit != 0 em qualquer falha.
   Contrato verificado (worker.js renderPub + withSecurity): HTML completo SSR, zero JS
   executável (só JSON-LD), CSP dura, title/meta/canonical/og/byline, sitemap dinâmico,
   fallback p/ slug inexistente (pub.html com JS p/ browser). */
import assert from "node:assert";

const BASE = (process.argv[2] || "https://noted.noted.workers.dev").replace(/\/+$/, "");
let okCount = 0, failCount = 0, warnCount = 0;
const fails = [];

function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => { okCount++; console.log("  ok    " + name); })
    .catch((e) => { failCount++; fails.push(name + " — " + e.message); console.log("  FAIL  " + name + "\n        " + e.message); });
}

async function get(path) {
  const r = await fetch(BASE + path, { headers: { "User-Agent": "noted-e2e/1.0" }, signal: AbortSignal.timeout(30000) });
  return { status: r.status, headers: r.headers, html: await r.text() };
}

console.log("E2E published page — " + BASE);

await check("root responde 200", async () => {
  const r = await get("/");
  assert.equal(r.status, 200);
});

/* Headers de segurança (withSecurity no worker.js): toda página HTML passa pelo worker
   — assets com caminho público (home.html etc.) nunca casam com a URL, então a camada de
   assets da edge não os serve direto. Regressão aqui falha o build. */
function assertSecHeaders(name, r) {
  assert.ok((r.headers.get("content-security-policy") || "").includes("frame-ancestors 'none'"), "CSP frame-ancestors ausente");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff", "nosniff ausente");
  assert.equal(r.headers.get("referrer-policy"), "strict-origin-when-cross-origin", "referrer-policy ausente");
  assert.ok(name, "ok");
}

await check("root — headers de segurança", async () => assertSecHeaders("root", await get("/")));
await check("/app/ responde 200 + headers de segurança", async () => assertSecHeaders("/app/", await get("/app/")));

/* /_ai (proxy p/ Workers AI, 3º elo da cascade LLM): sem segredo → 401;
   segredo errado → 401. 503 = rota sem segredo configurado (regressão de deploy). */
await check("/_ai sem segredo → 401", async () => {
  const r = await fetch(BASE + "/_ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: [] }), signal: AbortSignal.timeout(15000) });
  assert.equal(r.status, 401, "esperado 401, veio " + r.status);
  await r.text();
});

/* daily-report (B8: relatório diário da IA, disparado pelo cron do worker):
   sem token → 401. Token certo roda só o cron (o E2E nunca dispara geração). */
await check("daily-report sem token → 401", async () => {
  const r = await fetch("https://yrpxhpnorjwzffnlhtqo.supabase.co/functions/v1/daily-report", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(15000) });
  assert.equal(r.status, 401, "esperado 401, veio " + r.status);
  await r.text();
});

let slugs = [];
await check("sitemap.xml válido (raiz + /p/ publicados)", async () => {
  const r = await get("/sitemap.xml");
  assert.equal(r.status, 200);
  assert.match(r.html, /<urlset/);
  assert.ok(r.html.includes("<url><loc>" + BASE + "/</loc></url>"), "raiz ausente no sitemap");
  slugs = (r.html.match(/<url><loc>[^<]*\/p\/[^<]*<\/loc><\/url>/g) || [])
    .map((s) => decodeURIComponent(s.replace(/.*\/p\//, "").replace(/<\/loc>.*$/, "")));
});

for (const slug of slugs.slice(0, 5)) {
  let page = null;
  await check("/p/" + slug + " responde 200", async () => {
    page = await get("/p/" + encodeURIComponent(slug));
    assert.equal(page.status, 200);
  });
  if (!page) continue;
  const h = page.html;
  await check("/p/" + slug + " — title tag <título> — Noted", () => assert.ok(/ — Noted<\/title>/.test(h), "title não bate"));
  await check("/p/" + slug + " — meta description", () => assert.match(h, /<meta name="description" content="[^"]{10,}"/));
  await check("/p/" + slug + " — canonical", () => assert.ok(h.includes('<link rel="canonical" href="' + BASE + "/p/" + slug + '">'), "canonical ausente/errado"));
  await check("/p/" + slug + " — og:title + og:url", () => {
    assert.match(h, /<meta property="og:title" content="[^"]+"/);
    assert.ok(h.includes('og:url" content="' + BASE + "/p/" + slug + '">'), "og:url ausente/errado");
  });
  await check("/p/" + slug + " — JSON-LD Article (datePublished válido)", async () => {
    const m = h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(m, "JSON-LD ausente");
    const d = JSON.parse(m[1]);
    assert.equal(d["@type"], "Article");
    assert.ok(!isNaN(Date.parse(d.datePublished)), "datePublished inválido");
  });
  await check("/p/" + slug + " — byline Published", () => assert.match(h, /<p class="byline">Published/));
  await check("/p/" + slug + " — H1 + corpo", () => { assert.match(h, /<h1>/); assert.match(h, /<div class="article">/); });
  await check("/p/" + slug + " — zero JS executável (só JSON-LD)", () => {
    const n = (h.match(/<script/g) || []).length;
    assert.equal(n, 1, "esperado 1 <script> (JSON-LD), achei " + n);
    assert.ok(!/<script src=/.test(h), "script externo encontrado");
  });
  await check("/p/" + slug + " — CSP dura no meta (default-src 'none')", () => assert.match(h, /default-src 'none'/));
  await check("/p/" + slug + " — headers de segurança (CSP frame-ancestors + nosniff)", () => assertSecHeaders("/p/" + slug, page));
}

await check("slug inexistente → 200 c/ fallback (shell c/ JS)", async () => {
  const r = await get("/p/e2e-does-not-exist-" + Date.now());
  assert.equal(r.status, 200);
  assert.ok(/<script src=/.test(r.html), "fallback deveria ser o shell com JS");
});

console.log("\n" + okCount + " ok, " + warnCount + " warn, " + failCount + " fail");
if (fails.length) { console.log("FALHAS:\n- " + fails.join("\n- ")); process.exit(1); }
