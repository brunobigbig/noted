/* llm — ESPELHO byte a byte de assist/llm.ts (a cascade LLM $0). Mantê-los
   idênticos: se mudar a ordem/fallback, mudar nos dois.
   1) Gemini flash-lite (500 req/dia por projeto GCP, sem cartão)
   2) Groq openai/gpt-oss-20b (10 RPM / 100 req/dia por modelo, sem cartão)
   3) CF Workers AI (10.000 neurons/dia, reset 00:00 UTC — nosso worker /_ai,
   autenticado via service role JWT — o caller já o tem)
   Chaves vêm de secret_store (só server-side). Sem chave → elo pulado. */

export interface LLMMsg { role: string; content: string }

const KEYS = ["GEMINI_API_KEY", "GROQ_API_KEY"];

async function loadKeys(url: string, svc: string): Promise<Record<string, string>> {
  try {
    const r = await fetch(`${url}/rest/v1/secret_store?key=in.(${KEYS.join(",")})&select=key,value`, {
      headers: { apikey: svc, Authorization: "Bearer " + svc }
    });
    const rows = await r.json().catch(() => []);
    const out: Record<string, string> = {};
    if (Array.isArray(rows)) for (const x of rows) if (x && x.key) out[x.key] = String(x.value || "");
    return out;
  } catch { /* sem chaves = só degradação */ }
  return {};
}

export async function ask(opts: {
  system: string;
  messages: LLMMsg[];
  maxTokens?: number;
}): Promise<{ text: string; provider: string }> {
  const url = Deno.env.get("SUPABASE_URL")!;
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const keys = await loadKeys(url, svc);
  const maxTokens = opts.maxTokens || 1024;
  const errors: string[] = [];

  /* 1) Gemini */
  if (keys.GEMINI_API_KEY) {
    try {
      const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": keys.GEMINI_API_KEY },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: opts.system }] },
          contents: opts.messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
          generationConfig: { temperature: 0.4, maxOutputTokens: maxTokens }
        })
      });
      if (r.status === 200) {
        const j = await r.json().catch(() => null);
        const parts = (j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
        const text = parts.map((p: any) => p.text || "").join("").trim();
        if (text) return { text, provider: "gemini" };
        errors.push("gemini: empty");
      } else errors.push("gemini: " + r.status);
    } catch (e) { errors.push("gemini: " + String(e)); }
  }

  /* 2) Groq (OpenAI-compatible) */
  if (keys.GROQ_API_KEY) {
    try {
      const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + keys.GROQ_API_KEY },
        body: JSON.stringify({ model: "openai/gpt-oss-20b", messages: [{ role: "system", content: opts.system }, ...opts.messages], max_tokens: maxTokens, temperature: 0.4 })
      });
      if (r.status === 200) {
        const j = await r.json().catch(() => null);
        const text = (j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content || "").trim();
        if (text) return { text, provider: "groq" };
        errors.push("groq: empty");
      } else errors.push("groq: " + r.status);
    } catch (e) { errors.push("groq: " + String(e)); }
  }

  /* 3) CF Workers AI (nosso worker, /_ai — auth via service role JWT) */
  try {
    const r = await fetch("https://noted.noted.workers.dev/_ai", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + svc },
      body: JSON.stringify({ model: "@cf/openai/gpt-oss-20b", messages: [{ role: "system", content: opts.system }, ...opts.messages] })
    });
    if (r.status === 200) {
      const j = await r.json().catch(() => null);
      if (j && j.text) return { text: String(j.text).trim(), provider: "workers-ai" };
      errors.push("workers-ai: empty " + JSON.stringify(j).slice(0, 400));
    } else {
      const eb = await r.text().catch(() => "");
      errors.push("workers-ai: " + r.status + " " + eb.slice(0, 200));
    }
  } catch (e) { errors.push("workers-ai: " + String(e)); }

  throw new Error("all LLM providers failed: " + errors.join("; "));
}
