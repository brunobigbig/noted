/* noted — assets + /p/<slug> + /sitemap.xml + scheduled (collector sob demanda, sem cron) */
const COLLECT_URL = "https://yrpxhpnorjwzffnlhtqo.supabase.co/functions/v1/collect-rankings";
const SUPABASE_URL = "https://yrpxhpnorjwzffnlhtqo.supabase.co";
// publishable key (mesma do pub.html) — RLS expõe só conteúdo publicado
const SUPABASE_KEY = "sb_publishable_j7XBhGE5zmDSbYAzadyuhw_Wz4KGpO7";

export default {
  async fetch(request, env) {
    if (request.headers.get("cf-scheduled")) {
      try {
        const r = await fetch(COLLECT_URL, { method: "POST", headers: { "x-trigger-token": env.TRIGGER_TOKEN || "" } });
        return new Response("collected " + r.status);
      } catch (e) {
        return new Response("collect failed: " + e, { status: 500 });
      }
    }
    const u = new URL(request.url);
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
      // "pub" (URL limpa) e não "pub.html": assets faz 307 .html→sem extensão, o que mudaria a URL do cliente
      return env.ASSETS.fetch(new Request(u.origin + "/pub", request));
    }
    return env.ASSETS.fetch(request);
  }
};
