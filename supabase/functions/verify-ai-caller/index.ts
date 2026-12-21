import "jsr:@supabase/functions-js/edge-runtime.d.ts";

/* verify-ai-caller — confere se um JWT é a service role (comparação exata, server-side).
   A rota /_ai do worker CF usa isto: o worker manda o token do caller e só avança
   se ok:true. A service role nunca sai do server-side (fica só no env desta função).
   verify_jwt=false — a comparação É a auth; sem match → {ok:false} → 401 no worker. */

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
  const b = await req.json().catch(() => null);
  const token = String((b && b.token) || "");
  const expected = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const ok = !!token && !!expected && token === expected;
  return new Response(JSON.stringify({ ok }), { status: 200, headers: h() });
});
