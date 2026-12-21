/* NOTED — pub · busca por slug (key anon + RLS contents_published_public) */
(function(){
"use strict";
var SB_URL = "https://yrpxhpnorjwzffnlhtqo.supabase.co";
var SB_KEY = "sb_publishable_j7XBhGE5zmDSbYAzadyuhw_Wz4KGpO7";
var sb = window.supabase.createClient(SB_URL, SB_KEY);
function esc(s){ return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
/* markdown mínimo: # (título, já renderizado), ## e parágrafos — sempre escapado */
function md(s){
  return String(s || "").split(/\n{2,}/).map(function(b){
    b = b.trim(); if(!b) return "";
    if(/^# /.test(b)) return "";
    if(/^## /.test(b)) return "<h2>" + esc(b.slice(3)) + "</h2>";
    return "<p>" + esc(b).replace(/\n/g, "<br>") + "</p>";
  }).join("");
}
var slug = decodeURIComponent(new URLSearchParams(location.search).get("slug") || location.pathname.replace(/^\/p\//, "").replace(/\/+$/, ""));
var doc = document.getElementById("doc");
sb.from("contents").select("*").eq("slug", slug).maybeSingle().then(function(r){
  if(r.error || !r.data){ doc.innerHTML = '<div class="spin">Not published yet.</div>'; return; }
  var c = r.data;
  document.title = (c.title || "noted.") + " — Noted";
  var m = document.querySelector('meta[name="description"]'); if(m) m.setAttribute("content", c.meta_desc || "");
  var d = new Date(c.updated_at || c.created_at).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  doc.innerHTML = '<p class="eyebrow">Noted · Published</p><h1>' + esc(c.title) + '</h1>' +
    '<p class="byline">Published ' + esc(d) + '</p>' +
    '<div class="article">' + md(c.body_md) + '</div>';
}).catch(function(){ doc.innerHTML = '<div class="spin">Not published yet.</div>'; });
})();
