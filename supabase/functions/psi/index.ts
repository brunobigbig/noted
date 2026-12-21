import "jsr:@supabase/functions-js/edge-runtime.d.ts";

/* psi — PageSpeed Insights $0 (chave GCP grátis em secret_store, ~25k queries/dia
   por projeto; sem chave = 429). Roda sob demanda a partir do portal
   (Report → Performance). Chave ausente → 503 "chave ainda não configurada".
   Retorno: score lab (mobile) + métricas-chave (LCP/CLS/TBT) + top insights. */

function h(extra?: Record<string, string>) {
  return Object.assign({ "Content-Type": "application/json" }, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS"
  }, extra || {});
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { status: 200, headers: h() });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: h() });

  const body = await req.json().catch(() => null);
  const website = String((body && body.website) || "").trim();
  if (!website) return new Response(JSON.stringify({ error: "website required" }), { status: 400, headers: h() });
  let target: string;
  try {
    target = new URL(website.startsWith("http") ? website : "https://" + website).href;
  } catch {
    return new Response(JSON.stringify({ error: "invalid url" }), { status: 400, headers: h() });
  }

  const url = Deno.env.get("SUPABASE_URL")!;
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const H = { apikey: svc, Authorization: "Bearer " + svc };

  const keyR = await fetch(`${url}/rest/v1/secret_store?key=eq.PSI_API_KEY&select=value`, { headers: H });
  const keyRows = await keyR.json().catch(() => []);
  const psiKey = (Array.isArray(keyRows) && keyRows[0] && keyRows[0].value) || "";
  if (!psiKey) return new Response(JSON.stringify({ error: "psi key not configured" }), { status: 503, headers: h() });

  const u = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=" + encodeURIComponent(target) +
    "&strategy=mobile&category=performance" + (psiKey ? "&key=" + encodeURIComponent(psiKey) : "");
  const r = await fetch(u);
  if (r.status === 429) return new Response(JSON.stringify({ error: "psi quota exhausted — try again later" }), { status: 429, headers: h() });
  if (r.status !== 200) return new Response(JSON.stringify({ error: "psi " + r.status }), { status: 502, headers: h() });
  const j = await r.json().catch(() => null);

  const lr = j && j.lighthouseResult;
  if (!lr) return new Response(JSON.stringify({ error: "psi no data" }), { status: 502, headers: h() });
  const cats = lr.categories || {};
  const audits = lr.audits || {};
  const num = (k: string) => (audits[k] && audits[k].displayValue != null ? audits[k].displayValue : null);
  const score = cats.performance ? Math.round(cats.performance.score * 100) : null;

  /* insights acionáveis: auditorias com peso e score < 0.9 (top 5 por perda de pontos) */
  const insights = Object.entries(audits)
    .filter((pair: any[]) => pair[1] && typeof pair[1].score === "number" && pair[1].score < 0.9 && pair[1].details && pair[1].details.type === "opportunity")
    .map((pair: any[]) => ({ id: pair[0], label: pair[1].title || pair[0], saved: pair[1].details.overallSavingsMs ? Math.round(pair[1].details.overallSavingsMs) : null }))
    .sort((a, b) => (b.saved || 0) - (a.saved || 0))
    .slice(0, 5);

  return new Response(JSON.stringify({
    ok: true,
    url: target,
    score,
    lcp: num("largest-contentful-paint"),
    cls: num("cumulative-layout-shift"),
    tbt: num("total-blocking-time"),
    fcp: num("first-contentful-paint"),
    tti: num("interactive"),
    insights
  }), { status: 200, headers: h() });
});
