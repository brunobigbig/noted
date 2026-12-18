import "jsr:@supabase/functions-js/edge-runtime.d.ts";

/* collect-rankings — collector diário (disparado pelo cron do Worker Cloudflare com x-trigger-token)
   1 keyword = 1 search.list (100 units); free quota YouTube = 10.000 units/dia */

function norm(s: string) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const url = Deno.env.get("SUPABASE_URL")!;
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const headers = { apikey: svc, Authorization: "Bearer " + svc, "Content-Type": "application/json" };

  const t = await (await fetch(url + "/rest/v1/secret_store?key=eq.COLLECT_TRIGGER_TOKEN&select=value", { headers })).json().catch(() => []);
  const expect = (Array.isArray(t) && t[0] && t[0].value) || "";
  const got = req.headers.get("x-trigger-token") || "";
  if (!expect || got !== expect) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });

  const y = await (await fetch(url + "/rest/v1/secret_store?key=eq.YOUTUBE_API_KEY&select=value", { headers })).json().catch(() => []);
  const ykey = (Array.isArray(y) && y[0] && y[0].value) || "";
  if (!ykey) return new Response(JSON.stringify({ error: "missing youtube key" }), { status: 500 });

  const p = await (await fetch(url + "/rest/v1/profiles?select=id,owner_id,name,keywords", { headers })).json().catch(() => []);
  if (!Array.isArray(p) || p.length === 0) return new Response(JSON.stringify({ error: "no profiles" }), { status: 404 });

  const written: Array<{ keyword: string; position: number | null; ok: boolean }> = [];
  for (const prof of p) {
    const kws: string[] = (prof && prof.keywords) || [];
    for (const kw of kws) {
      const s = await fetch("https://www.googleapis.com/youtube/v3/search?part=snippet&maxResults=10&q=" + encodeURIComponent(kw) + "&key=" + ykey);
      const sj = await s.json().catch(() => null);
      const items: any[] = (sj && sj.items) || [];
      let position: number | null = null;
      const name = norm(prof.name);
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const title = norm(it && it.snippet ? it.snippet.title : "");
        const chan = norm(it && it.snippet ? it.snippet.channelTitle : "");
        if (name && (title.indexOf(name) !== -1 || chan.indexOf(name) !== -1)) { position = i + 1; break; }
      }
      const ins = await fetch(url + "/rest/v1/keyword_rankings", {
        method: "POST",
        headers,
        body: JSON.stringify({ profile_id: prof.id, owner_id: prof.owner_id, keyword: kw, position: position })
      });
      const row = await ins.json().catch(() => null);
      written.push({ keyword: kw, position, ok: ins.status === 201 });
    }
  }
  return new Response(JSON.stringify({ written }), { status: 200, headers: { "Content-Type": "application/json" } });
});
