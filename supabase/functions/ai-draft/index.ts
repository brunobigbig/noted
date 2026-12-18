import "jsr:@supabase/functions-js/edge-runtime.d.ts";

/* ai-draft — gera o corpo da peça com Gemini (chave em secret_store, só server-side)
   shortcut: seções sempre em EN; upgrade quando um perfil PT entrar em produção */
const SYSTEM = [
  "You are the senior writer of Noted, a Boston studio for AI visibility.",
  "Write in English. Evidence first, adjectives last. Concrete numbers, named examples, no hype, no placeholder text.",
  "Use exactly these H2 sections, in this order, nothing else (no H1, no text before the first H2, no bullet points):",
  "## What we checked",
  "## What we found",
  "## The numbers",
  "## Bottom line",
  "Total length: 400-550 words of flowing prose. Use the target keyword naturally in the first paragraph."
].join("\n");

function h(extra?) {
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
  const topic = String((body && body.topic) || "").trim();
  const keyword = String((body && body.keyword) || "").trim();
  const name = String((body && body.name) || "").trim();
  if (!topic) return new Response(JSON.stringify({ error: "topic required" }), { status: 400, headers: h() });

  const url = Deno.env.get("SUPABASE_URL")!;
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const rest = await fetch(`${url}/rest/v1/secret_store?key=eq.GEMINI_API_KEY&select=value`, {
    headers: { apikey: svc, Authorization: `Bearer ${svc}` }
  });
  const rows = await rest.json().catch(() => []);
  const geminiKey = (Array.isArray(rows) && rows[0] && rows[0].value) || "";
  if (!geminiKey) return new Response(JSON.stringify({ error: "missing key" }), { status: 500, headers: h() });

  const gen = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ parts: [{ text: `Company: ${name}\nTopic: ${topic}\nTarget keyword: ${keyword || "none"}` }] }],
      generationConfig: { temperature: 0.7, maxOutputTokens: 2048 }
    })
  });
  const gj = await gen.json().catch(() => null);
  const parts = (gj && gj.candidates && gj.candidates[0] && gj.candidates[0].content && gj.candidates[0].content.parts) || [];
  const body_md = parts.map((p: { text?: string }) => p.text || "").join("").trim();
  if (!body_md) return new Response(JSON.stringify({ error: "generation failed", detail: gj }), { status: 502, headers: h() });
  return new Response(JSON.stringify({ body_md }), { status: 200, headers: h() });
});
