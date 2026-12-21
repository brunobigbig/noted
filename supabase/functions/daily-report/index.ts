import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { ask } from "./llm.ts";

/* daily-report — B8: o relatório da manhã (1 por perfil por dia).
   Disparado pelo cron do Worker Cloudflare (0 11 * * * = 08:00 BRT) com
   x-trigger-token (mesmo COLLECT_TRIGGER_TOKEN dos collectors — mesma
   confiança, zero segredo novo). Gera a partir dos dados JÁ guardados
   (NBI, menções 7d, alertas, conteúdo, último report) — a coleta continua
   sob demanda (regra $0): o cron gera relatório, não varredura.
   Upsert em daily_reports (profile_id, report_date): re-disparo no mesmo
   dia substitui, não duplica. Resposta: {ok, generated, skipped, errors}. */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

  const url = Deno.env.get("SUPABASE_URL")!;
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const H = { apikey: svc, Authorization: "Bearer " + svc, "Content-Type": "application/json" };

  /* auth: mesmo token dos collectors (service role confere server-side) */
  const t = await (await fetch(url + "/rest/v1/secret_store?key=eq.COLLECT_TRIGGER_TOKEN&select=value", { headers: H })).json().catch(() => []);
  const expect = (Array.isArray(t) && t[0] && t[0].value) || "";
  const got = req.headers.get("x-trigger-token") || "";
  if (!expect || got !== expect) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: h() });

  const today = new Date().toISOString().slice(0, 10);
  const profiles = await (await fetch(url + "/rest/v1/profiles?select=id,owner_id,name,kind,website,keywords,news_locale", { headers: H })).json().catch(() => []);
  if (!Array.isArray(profiles) || profiles.length === 0) {
    return new Response(JSON.stringify({ ok: true, generated: 0, skipped: 0, errors: ["no profiles"] }), { headers: h() });
  }

  const get = async (path: string): Promise<any[]> => (await fetch(url + "/rest/v1" + path, { headers: H })).json().catch(() => []);
  const out: { generated: number; skipped: number; errors: string[] } = { generated: 0, skipped: 0, errors: [] };

  for (const p of profiles) {
    const pid = p.id;
    try {
      const [nbi, news, alerts, contents, reps] = await Promise.all([
        get(`/nbi_snapshots?profile_id=eq.${pid}&order=created_at.desc&limit=2&select=nbi,trend,created_at`),
        get(`/mentions_news?profile_id=eq.${pid}&published_at=gte.now()-interval%20'7%20days'&order=published_at.desc&limit=10&select=title,domain,sentiment,published_at`),
        get(`/alerts?profile_id=eq.${pid}&order=created_at.desc&limit=5&select=kind,title,created_at`),
        get(`/contents?profile_id=eq.${pid}&order=updated_at.desc&limit=3&select=title,status,updated_at`),
        get(`/reports?profile_id=eq.${pid}&order=created_at.desc&limit=1&select=score,questions,created_at`)
      ]);
      const hasData = (Array.isArray(nbi) && nbi.length) || (Array.isArray(news) && news.length)
        || (Array.isArray(alerts) && alerts.length) || (Array.isArray(reps) && reps.length);
      if (!hasData) { out.skipped++; continue; }

      const stamps: string[] = [];
      const nbi0 = Array.isArray(nbi) && nbi[0] ? nbi[0] : null;
      if (nbi0 && nbi0.created_at) stamps.push(nbi0.created_at);
      (Array.isArray(news) ? news : []).forEach((n: any) => n.published_at && stamps.push(n.published_at));
      (Array.isArray(alerts) ? alerts : []).forEach((a: any) => a.created_at && stamps.push(a.created_at));
      const dataAsOf = stamps.sort().pop() || null;

      const pt = (p.news_locale || "en-US") === "pt-BR";
      const lines: string[] = [];
      lines.push(`PROFILE: ${p.name} (${p.kind})${p.website ? " — " + p.website : ""}`);
      lines.push("KEYWORDS: " + ((p.keywords && p.keywords.length) ? p.keywords.join(", ") : "—"));
      if (nbi0) {
        const prev = Array.isArray(nbi) && nbi[1] ? nbi[1] : null;
        lines.push(`NBI (last snapshot ${String(nbi0.created_at).slice(0, 10)}): ${nbi0.nbi} (trend: ${nbi0.trend ?? "n/a"})` + (prev ? `; previous: ${prev.nbi}` : ""));
      } else lines.push("NBI: no snapshot yet");
      if (Array.isArray(news) && news.length) {
        lines.push("MENTIONS LAST 7 DAYS:");
        for (const n of news) lines.push(`- ${n.title} | ${n.domain} | ${n.sentiment ?? "neu"} | ${String(n.published_at).slice(0, 10)}`);
      } else lines.push("MENTIONS LAST 7 DAYS: none");
      if (Array.isArray(alerts) && alerts.length) {
        lines.push("ALERTS:");
        for (const a of alerts) lines.push(`- [${a.kind}] ${a.title}`);
      } else lines.push("ALERTS: none");
      if (Array.isArray(contents) && contents.length) {
        lines.push("RECENT CONTENT:");
        for (const c of contents) lines.push(`- ${c.title} (${c.status})`);
      } else lines.push("RECENT CONTENT: none");
      if (Array.isArray(reps) && reps[0]) {
        lines.push(`LAST ANSWER REPORT: score ${reps[0].score}/100 over ${reps[0].questions} questions (${String(reps[0].created_at).slice(0, 10)})`);
      }
      lines.push(pt ? "LANGUAGE: answer in Portuguese (pt-BR)." : "LANGUAGE: answer in English.");

      const r = await ask({
        system: "You are the Noted Assistant, the AI of an AI visibility studio. You write the client's DAILY REPORT, every morning, using ONLY the provided data — never invent facts, names or numbers that are not in it.\n" +
          "Format: exactly three sections, in this order. The section title lines must be exactly \"## Signal\", \"## Change\" and \"## Action\" — nothing else on the title line, and never repeat these instructions in the answer.\n" +
          "Each section: 1-3 short bullets, one per line, starting with \"- \".\n" +
          "Signal — what the AIs and the web are saying about the profile right now; cite the domain of every mention you use.\n" +
          "Change — what moved vs. the previous data (score/NBI trend, new alerts, new content); if nothing, the single bullet \"Nothing relevant.\"\n" +
          "Action — 1-3 concrete actions for this week, ordered by impact.\n" +
          "Maximum 180 words total. If data is missing for a section, say so in one bullet.",
        messages: [{ role: "user", content: lines.join("\n") }],
        maxTokens: 900
      });

      /* upsert no dia: re-disparo substitui, não duplica */
      const w = await fetch(url + "/rest/v1/daily_reports?on_conflict=profile_id,report_date", {
        method: "POST",
        headers: Object.assign({}, H, { Prefer: "resolution=merge-duplicates,return=minimal" }),
        body: JSON.stringify({
          profile_id: pid, owner_id: p.owner_id, report_date: today,
          text: r.text, provider: r.provider, data_as_of: dataAsOf
        })
      });
      if (!w.ok) throw new Error("upsert " + w.status);
      out.generated++;
    } catch (e) {
      out.errors.push(`${p.name}: ${String(e).slice(0, 160)}`);
    }
    await sleep(1500); /* cordato com as quotas free da cascade */
  }

  return new Response(JSON.stringify({ ok: out.errors.length < profiles.length, today, ...out }), { headers: h() });
});
