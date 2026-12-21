import "jsr:@supabase/functions-js/edge-runtime.d.ts";

/* create-account — o estúdio cria contas dentro do próprio portal (módulo Studio).
   client: auth user + app_users(client) + profile + members(owner).
   admin:  auth user + app_users(admin) — exige ADMIN_ACCESS_CODE (secret_store).
   Segurança: só admin do portal chama (JWT validado aqui, não só no config). */

function h(extra?: Record<string, string>) {
  return Object.assign({ "Content-Type": "application/json" }, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS"
  }, extra || {});
}
function json(status: number, obj: any) {
  return new Response(JSON.stringify(obj), { status, headers: h() });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { status: 200, headers: h() });
  if (req.method !== "POST") return json(405, { error: "method not allowed" });

  const url = Deno.env.get("SUPABASE_URL")!;
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const H = { apikey: svc, Authorization: "Bearer " + svc, "Content-Type": "application/json" };

  /* --- chamador: precisa ser usuário logado E admin --- */
  const token = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  if (!token) return json(401, { error: "unauthorized" });
  const me = await fetch(url + "/auth/v1/user", { headers: { Authorization: "Bearer " + token, apikey: svc } });
  if (me.status !== 200) return json(401, { error: "unauthorized" });
  const meJ = await me.json().catch(() => null) || {};
  const uid: string = meJ.id || "";
  if (!uid) return json(401, { error: "unauthorized" });
  const au = await (await fetch(`${url}/rest/v1/app_users?id=eq.${uid}&select=role`, { headers: H })).json().catch(() => []);
  if (!Array.isArray(au) || au.length === 0 || au[0].role !== "admin") return json(403, { error: "admin only" });

  /* --- payload --- */
  const b = await req.json().catch(() => null);
  const role: "client" | "admin" = b && b.role === "admin" ? "admin" : "client";
  const name = String((b && b.name) || "").trim();
  const email = String((b && b.email) || "").trim().toLowerCase();
  const password = String((b && b.password) || "");
  if (!name || !email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(400, { error: "name and valid email required" });
  if (password.length < 8) return json(400, { error: "password: min 8 characters" });

  if (role === "admin") {
    const rows = await (await fetch(`${url}/rest/v1/secret_store?key=eq.ADMIN_ACCESS_CODE&select=value`, { headers: H })).json().catch(() => []);
    const code = Array.isArray(rows) && rows.length ? rows[0].value : null;
    if (!code || String((b && b.code) || "").trim() !== code) return json(403, { error: "invalid access code" });
  }

  /* --- e-mail já usado? --- */
  const existing = await (await fetch(`${url}/auth/v1/admin/users?filter=${encodeURIComponent(email)}`, { headers: H })).json().catch(() => null);
  if (Array.isArray(existing) && existing.length > 0) return json(409, { error: "email already in use" });

  /* --- cria o usuário (email_confirm: true → login imediato, sem SMTP) --- */
  const cu = await fetch(url + "/auth/v1/admin/users", {
    method: "POST", headers: H,
    body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { full_name: name, role } })
  });
  const cuJ = await cu.json().catch(() => null) || {};
  if (cu.status !== 200) return json(409, { error: "create user: " + (cuJ.msg || cu.status) });
  const newId: string = cuJ.id || "";
  if (!newId) return json(500, { error: "create user: no id" });

  await fetch(`${url}/rest/v1/app_users`, {
    method: "POST", headers: H,
    body: JSON.stringify({ id: newId, role, name })
  });

  /* --- cliente: perfil da empresa + membro owner --- */
  let profile: { id: string; name: string } | null = null;
  if (role === "client") {
    const p = (b && b.profile) || {};
    const csv = (v: any): string[] => Array.isArray(v)
      ? v.map((x) => String(x).trim()).filter(Boolean)
      : typeof v === "string" ? v.split(",").map((x: string) => x.trim()).filter(Boolean) : [];
    const ins = await fetch(`${url}/rest/v1/profiles`, {
      method: "POST",
      headers: Object.assign({}, H, { Prefer: "return=representation" }),
      body: JSON.stringify({
        name: String(p.name || "").trim() || name,
        kind: p.kind === "person" ? "person" : "company",
        news_locale: p.news_locale === "pt-BR" ? "pt-BR" : "en-US",
        website: String(p.website || "").trim() || null,
        keywords: csv(p.keywords),
        competitors: csv(p.competitors),
        handles: p.handles || {},
        owner_id: newId
      })
    });
    const pj = await ins.json().catch(() => []);
    if (ins.status === 201 && Array.isArray(pj) && pj[0]) {
      profile = { id: pj[0].id, name: pj[0].name };
      await fetch(`${url}/rest/v1/members`, {
        method: "POST", headers: H,
        body: JSON.stringify({ profile_id: pj[0].id, user_id: newId, role: "owner" })
      });
    }
  }

  return json(200, { ok: true, role, user: { id: newId, email, name }, profile });
});
