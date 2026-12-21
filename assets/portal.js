/* ============================================================
   NOTED — portal 2.0
   Mesmo backend (Supabase + RLS, key anon). UI: sidebar +
   topbar, view Keywords nova, editor em modal glass,
   stagger de entrada, busca com debounce (<400ms em tudo).
   ============================================================ */
(function(){
"use strict";
var SB_URL = "https://yrpxhpnorjwzffnlhtqo.supabase.co";
var SB_KEY = "sb_publishable_j7XBhGE5zmDSbYAzadyuhw_Wz4KGpO7";

/* ---------- i18n (trilingue) ---------- */
var LANG = (new URLSearchParams(location.search).get("lang")) || localStorage.getItem("noted-lang") || "en";
if(!I18N[LANG]) LANG = "en";
var t = function(k){ return (I18N[LANG][k] !== undefined) ? I18N[LANG][k] : I18N.en[k]; };

/* ---------- utils ---------- */
var $ = function(s){ return document.querySelector(s); };
function esc(s){ return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
function fmtDate(iso){
  if(!iso) return "—";
  var d = new Date(iso);
  var p = function(n){ return (n < 10 ? "0" : "") + n; };
  return p(d.getDate()) + "/" + p(d.getMonth() + 1) + "/" + d.getFullYear();
}
var toastEl = $("#toast"), toastTimer = null;
function toast(msg){
  toastEl.textContent = msg; toastEl.classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(function(){ toastEl.classList.remove("on"); }, 2600);
}
/* injeta percentual via classe .pct-N (a CSP bloqueia inline style — atributo E CSSOM setProperty) */
function setPct(el, v){
  var n = Math.max(0, Math.min(100, Math.round(parseFloat(v) || 0)));
  Array.prototype.slice.call(el.classList).forEach(function(x){ if(/^pct-/.test(x)) el.classList.remove(x); });
  el.classList.add("pct-" + n);
}
function stagger(scope){
  var root = scope || document;
  /* barras: data-v → classe .pct-N (CSS define --v/--sp); stagger: .dN (CSS define transition-delay) */
  root.querySelectorAll(".bar[data-v]").forEach(function(b){
    setPct(b, b.getAttribute("data-v"));
  });
  var groups = {};
  Array.prototype.forEach.call(root.querySelectorAll(".rv"), function(el){
    el.classList.remove("in");
    Array.prototype.slice.call(el.classList).forEach(function(x){ if(/^d\d+$/.test(x)) el.classList.remove(x); });
    var p = el.parentElement; if(p) (groups[p] = groups[p] || []).push(el);
  });
  Object.keys(groups).forEach(function(k){
    groups[k].forEach(function(el, i){ if(i) el.classList.add("d" + Math.min(i, 12)); });
  });
  requestAnimationFrame(function(){
    requestAnimationFrame(function(){
      Array.prototype.forEach.call(root.querySelectorAll(".rv"), function(el){ el.classList.add("in"); });
    });
  });
}
function buildLang(container){
  container.innerHTML = "";
  ["en","pt","es"].forEach(function(l){
    var b = document.createElement("button");
    b.type = "button";
    b.textContent = l.toUpperCase(); b.dataset.lang = l;
    if(l === LANG) b.classList.add("on");
    b.addEventListener("click", function(){
      if(l === LANG) return;
      LANG = l; localStorage.setItem("noted-lang", l);
      document.documentElement.lang = l;
      applyLang();
      if(state.user && !$("#app").classList.contains("hidden")) render(state.view);
    });
    container.appendChild(b);
  });
}
function applyLang(){
  $$i18n();
  var ll = $("#langLogin"); if(ll) buildLang(ll);
  var lt = $("#langTop"); if(lt) buildLang(lt);
}
function $$i18n(){
  Array.prototype.forEach.call(document.querySelectorAll("[data-i18n]"), function(el){
    var k = el.getAttribute("data-i18n");
    if(I18N[LANG][k] !== undefined) el.innerHTML = I18N[LANG][k];
  });
}

/* ---------- supabase ---------- */
var sb = null;
try { sb = window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true } }); }
catch(e){ sb = null; }

var state = { user:null, role:"client", profiles:[], profile:null, reports:[], view:"pulse", filter:"all", search:"", repAnswers:null, rankings:null, studio:null, pulse:{ nbi:[], runs:[], mentions:[], alerts:[], sources:[] }, sweep:{ running:false, i:0, n:0, done:0, failed:0, cur:"" } };

/* ---------- auth views ---------- */
function showLogin(){
  $("#app").classList.add("hidden");
  $("#login").classList.remove("hidden");
}
function showApp(){
  $("#login").classList.add("hidden");
  $("#app").classList.remove("hidden");
  var name = state.user.user_metadata && state.user.user_metadata.full_name ? state.user.user_metadata.full_name : (state.user.email || "").split("@")[0];
  $("#uName").textContent = name;
  $("#uMail").textContent = state.user.email || "";
  $("#uAvatar").textContent = name.slice(0, 2).toUpperCase();
  loadRole();
}
/* ---------- B5: papel do usuário (client enxuta × admin completo) ---------- */
var CLIENT_HIDDEN = { radar:1, keywords:1, studio:1 };
function loadRole(){
  state.role = "client";
  applyRoleUI();
  sb.from("app_users").select("role").eq("id", state.user.id).maybeSingle()
    .then(function(r){
      if(r.data && r.data.role === "admin") state.role = "admin";
      applyRoleUI();
      loadProfiles();
    })
    .catch(function(){ loadProfiles(); });
}
function applyRoleUI(){
  Array.prototype.forEach.call(document.querySelectorAll("#sideNav button"), function(x){
    x.hidden = state.role !== "admin" && !!CLIENT_HIDDEN[x.dataset.view];
  });
  if(state.role !== "admin" && CLIENT_HIDDEN[state.view]) state.view = "pulse";
}
$("#loginForm").addEventListener("submit", function(ev){
  ev.preventDefault();
  var errEl = $("#loginErr"); errEl.textContent = "";
  var btn = ev.target.querySelector("button[type=submit]");
  btn.disabled = true;
  sb.auth.signInWithPassword({ email: $("#em").value.trim(), password: $("#pw").value })
    .then(function(r){
      btn.disabled = false;
      if(r.data && r.data.session){ state.user = r.data.session.user; showApp(); }
    })
    .catch(function(err){
      btn.disabled = false;
      errEl.textContent = (err && err.status === 400) ? t("err_auth") : t("err_generic");
    });
});
$("#forgot").addEventListener("click", function(ev){
  ev.preventDefault();
  var email = $("#em").value.trim();
  if(!email) return;
  sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname })
    .then(function(){ $("#loginErr").textContent = t("err_sent"); })
    .catch(function(){ $("#loginErr").textContent = t("err_generic"); });
});
$("#signout").addEventListener("click", function(){
  sb.auth.signOut().then(function(){ toast(t("toast_out")); });
});

/* ---------- data ---------- */
function loadProfiles(){
  render("spin");
  sb.from("profiles").select("*").order("created_at", { ascending: true })
    .then(function(r){
      if(r.error) throw r.error;
      state.profiles = r.data || [];
      var sel = $("#pfSelect");
      sel.innerHTML = "";
      state.profiles.forEach(function(p){
        var o = document.createElement("option");
        o.value = p.id; o.textContent = p.name;
        sel.appendChild(o);
      });
      if(state.profiles.length === 0){
        state.profile = null;
        render("noProfiles");
        return;
      }
      var want = sel.value || state.profiles[0].id;
      sel.value = want;
      setProfile(state.profiles.filter(function(p){ return p.id === want; })[0] || state.profiles[0]);
    })
    .catch(function(){ toast(t("err_generic")); render("spin"); });
}
function setProfile(p){
  state.profile = p;
  state.repAnswers = null;
  state.rankings = null;
  state.pulse = { nbi:[], runs:[], mentions:[], alerts:[], sources:[] };
  loadReports();
}
function loadReports(){
  render("spin");
  sb.from("reports").select("*").eq("profile_id", state.profile.id).order("created_at", { ascending: false })
    .then(function(r){
      if(r.error) throw r.error;
      state.reports = r.data || [];
      loadRepExtras();
      render(state.view);
    })
    .catch(function(){ toast(t("err_generic")); render("spin"); });
}
function loadRepExtras(){
  var since = new Date(Date.now() - 7 * 864e5).toISOString();
  var q1 = sb.from("keyword_rankings").select("keyword, position, checked_at").eq("profile_id", state.profile.id).gte("checked_at", since);
  var rep = state.reports[0];
  var q2 = rep ? loadAnswers(rep.id) : Promise.resolve({ data: [] });
  Promise.all([q1, q2]).then(function(rs){
    state.rankings = rs[0].data || [];
    state.repAnswers = rs[1].data || [];
    if(state.view === "overview") render("overview");
    else if(state.view === "keywords") render("keywords");
  }).catch(function(){});
  loadPulseData(); /* B4: dados do Pulso (fire-and-forget, re-renderiza a view atual quando chegar) */
}
function loadAnswers(reportId){
  return sb.from("report_answers").select("*").eq("report_id", reportId).order("question_order", { ascending: true }).order("engine", { ascending: true });
}

/* ---------- B4: dados do Pulso (5 queries paralelas) ---------- */
function loadPulseData(){
  if(!state.profile) return;
  var pid = state.profile.id;
  var d90 = new Date(Date.now() - 90 * 864e5).toISOString();
  Promise.all([
    sb.from("nbi_snapshots").select("*").eq("profile_id", pid).order("created_at", { ascending: true }).limit(40),
    sb.from("scan_runs").select("*").eq("profile_id", pid).order("created_at", { ascending: false }).limit(12),
    sb.from("mentions_news").select("*").eq("profile_id", pid).gte("published_at", d90).order("published_at", { ascending: false }).limit(250),
    sb.from("alerts").select("*").eq("profile_id", pid).order("created_at", { ascending: false }).limit(50),
    sb.from("source_profiles").select("*").eq("profile_id", pid)
  ]).then(function(rs){
    state.pulse = { nbi: rs[0].data || [], runs: rs[1].data || [], mentions: rs[2].data || [], alerts: rs[3].data || [], sources: rs[4].data || [] };
    if(state.view === "pulse") render("pulse");
    else if(state.view === "mentions") render("mentions");
    else if(state.view === "alerts") render("alerts");
    else if(state.view === "radar") render("radar");
  }).catch(function(){});
}
function fmtDT(iso){
  if(!iso) return "—";
  var d = new Date(iso);
  var p = function(n){ return (n < 10 ? "0" : "") + n; };
  return p(d.getDate()) + "/" + p(d.getMonth() + 1) + " · " + p(d.getHours()) + ":" + p(d.getMinutes());
}
function relTime(iso){
  if(!iso) return "—";
  var s = (Date.now() - new Date(iso).getTime()) / 1000;
  if(s < 90) return t("pulse_now");
  if(s < 3600) return Math.round(s / 60) + " " + t("pulse_m");
  if(s < 86400) return Math.round(s / 3600) + " " + t("pulse_h");
  return Math.round(s / 86400) + " " + t("pulse_d");
}

/* ---------- B4: Chart.js (auto-hospedado, tema do portal) ---------- */
var charts = {};
function cssVar(n){ return (getComputedStyle(document.documentElement).getPropertyValue(n) || "").trim() || "#888888"; }
function tipStyle(){
  return { backgroundColor: cssVar("--deep"), borderColor: cssVar("--line-2"), borderWidth: 1, padding: 10, displayColors: false, titleColor: cssVar("--ink"), bodyColor: cssVar("--g2") };
}
function chartEl(id){
  if(charts[id]){ charts[id].destroy(); delete charts[id]; }
  return document.getElementById(id);
}
function drawGauge(id, val){
  var el = chartEl(id); if(!el || !window.Chart) return;
  var v = (val == null ? 0 : val);
  var col = val == null ? cssVar("--line") : (v < 40 ? cssVar("--err") : (v < 60 ? cssVar("--warn") : cssVar("--hl")));
  charts[id] = new Chart(el, {
    type: "doughnut",
    data: { labels: ["NBI", ""], datasets: [{ data: [v, 100 - v], backgroundColor: [col, cssVar("--grid")], borderWidth: 0, borderRadius: 6 }] },
    options: { rotation: -90, circumference: 180, cutout: "76%", responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { enabled: false } }, animation: { duration: 800, easing: "easeOutQuart" } }
  });
}
function drawLine(id, pts){
  var el = chartEl(id); if(!el || !window.Chart) return;
  charts[id] = new Chart(el, {
    type: "line",
    data: { labels: pts.map(function(p){ return fmtDT(p.created_at); }), datasets: [{ data: pts.map(function(p){ return p.nbi; }), borderColor: cssVar("--hl"), backgroundColor: cssVar("--hl-soft"), fill: true, tension: .35, borderWidth: 2, pointRadius: 2.5, pointBackgroundColor: cssVar("--hl") }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: tipStyle() }, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 6 } }, y: { min: 0, max: 100, ticks: { stepSize: 25 }, grid: { color: cssVar("--grid") } } } }
  });
}
function drawBars(id, labels, values, colors){
  var el = chartEl(id); if(!el || !window.Chart) return;
  charts[id] = new Chart(el, {
    type: "bar",
    data: { labels: labels, datasets: [{ data: values, backgroundColor: colors || cssVar("--hl-fill"), borderRadius: 4, barThickness: 18 }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: tipStyle() }, scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: cssVar("--grid") } } } }
  });
}
function drawBarsH(id, labels, values){
  var el = chartEl(id); if(!el || !window.Chart) return;
  charts[id] = new Chart(el, {
    type: "bar",
    data: { labels: labels, datasets: [{ data: values, backgroundColor: cssVar("--hl-fill"), borderRadius: 4, barThickness: 14 }] },
    options: { indexAxis: "y", responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: tipStyle() }, scales: { x: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: cssVar("--grid") } }, y: { grid: { display: false } } } }
  });
}
function drawDonut(id, labels, values, colors){
  var el = chartEl(id); if(!el || !window.Chart) return;
  charts[id] = new Chart(el, {
    type: "doughnut",
    data: { labels: labels, datasets: [{ data: values, backgroundColor: colors, borderColor: cssVar("--panel"), borderWidth: 3 }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: "62%", plugins: { legend: { position: "bottom", labels: { boxWidth: 10, padding: 14, usePointStyle: true } }, tooltip: tipStyle() } }
  });
}

/* ---------- B4: varredura sob demanda (perfil + até 4 concorrentes) ----------
   B5: entidades em paralelo — GDELT virou 1 tentativa sem backoff, não há
   mais o que espaçar; cada chamada é 1 entidade (dedupe por url no banco). */
function runSweep(){
  var s = state.sweep;
  if(s.running || !state.profile || !state.user) return;
  var p = state.profile;
  var ents = [p.name].concat(p.competitors || []).slice(0, 5);
  s.running = true; s.i = 0; s.n = ents.length; s.done = 0; s.failed = 0; s.cur = ents[0];
  updateSweepUI();
  var finished = 0;
  ents.forEach(function(ent){
    s.cur = ent;
    sb.functions.invoke("collect-news", { body: { profile_id: p.id, entity: ent } })
      .then(function(r){ if(r.data && r.data.ok) s.done++; else s.failed++; })
      .catch(function(){ s.failed++; })
      .then(function(){
        finished++;
        s.i = finished;
        updateSweepUI();
        if(finished === ents.length){
          s.running = false; s.cur = "";
          toast(s.failed ? t("pulse_done_err") : t("pulse_done"));
          loadPulseData();
        }
      });
  });
}
function updateSweepUI(){
  var zone = $("#sweepZone"); if(!zone) return;
  var s = state.sweep;
  if(!s.running){
    zone.innerHTML = '<button class="btn btn-hl" id="sweepBtn" type="button">' + esc(t("pulse_sweep")) + '</button>';
    $("#sweepBtn").addEventListener("click", runSweep);
    return;
  }
  var pct = s.n ? Math.round((s.i / s.n) * 100) : 0;
  zone.innerHTML = '<div class="sweep-box"><div class="sweep-top"><b>' + esc(t("pulse_sweeping")) + ' ' + s.i + '/' + s.n + '</b><span class="mono sw-ent">' + esc(s.cur) + '</span></div><div class="sweep-bar"><i id="sweepBar"></i></div></div>';
  var bar = $("#sweepBar");
  if(bar) setPct(bar, pct);
}

/* ---------- sparkline ---------- */
function sparkline(reports){
  var pts = reports.slice().reverse().slice(-12);
  if(pts.length < 2) return "";
  var w = 600, h = 64, pad = 4;
  var min = Math.min.apply(null, pts.map(function(r){ return r.score; }));
  var max = Math.max.apply(null, pts.map(function(r){ return r.score; }));
  var span = (max - min) || 1;
  var step = (w - pad * 2) / (pts.length - 1);
  var d = pts.map(function(r, i){
    var x = pad + i * step;
    var y = h - pad - ((r.score - min) / span) * (h - pad * 2);
    return (i === 0 ? "M" : "L") + x.toFixed(1) + " " + y.toFixed(1);
  }).join(" ");
  var last = pts[pts.length - 1];
  var lx = pad + (pts.length - 1) * step;
  var ly = h - pad - ((last.score - min) / span) * (h - pad * 2);
  return '<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" aria-hidden="true">' +
    '<path d="' + d + '" fill="none" stroke=' + cssVar("--hl") + ' stroke-width="2.5" />' +
    '<circle cx="' + lx + '" cy="' + ly + '" r="4" fill=' + cssVar("--hl") + ' /></svg>';
}

/* ---------- B3: reputation pillars ---------- */
function repPillars(){
  var a = state.repAnswers || [];
  var n = a.length || 1;
  var ment = 0, posPts = 0, sentN = 0, sentPts = 0;
  a.forEach(function(x){
    if(x.mentioned) ment++;
    if(x.position) posPts += (x.position === 1 ? 1 : x.position === 2 ? 0.6 : 0.3);
    if(x.sentiment){ sentN++; sentPts += (/neg|cold/i.test(x.sentiment) ? 0 : (/warm|pos/i.test(x.sentiment) ? 1 : 0.5)); }
  });
  var kws = (state.profile && state.profile.keywords || []).length;
  var top10 = {};
  (state.rankings || []).forEach(function(r){ if(r.position && r.position <= 10) top10[r.keyword] = 1; });
  var kTop = Object.keys(top10).length;
  var p1 = Math.round(40 * ment / n), p2 = Math.round(30 * posPts / n),
      p3 = Math.round(15 * (sentN ? sentPts / sentN : 0.5)),
      p4 = kws ? Math.round(15 * kTop / kws) : 0;
  return { p1:p1, p2:p2, p3:p3, p4:p4, kTop:kTop, kws:kws, ment:ment, total:p1+p2+p3+p4 };
}

/* ---------- views ---------- */
function setCrumb(label){
  var c = $("#crumb");
  if(c) c.innerHTML = "NOTED / <b>" + esc(label) + "</b>";
}
function render(kind){
  var m = $("#main");
  if(kind === "spin"){ m.innerHTML = '<div class="spin" role="status">' + esc(t("loading")) + '</div>'; return; }
  if(kind === "noProfiles"){
    setCrumb(t("ov_title"));
    m.innerHTML = '<div class="main-head"><div><p class="eyebrow">NOTED · PORTAL</p><h1 class="h2">' + esc(t("ov_title")) + '</h1></div></div>' +
      '<div class="card empty"><h3>' + esc(t("ov_no_t")) + '</h3><p>' + esc(t("ov_no_d")) + '</p></div>';
    return;
  }
  if(kind === "pulse") renderPulse(m);
  else if(kind === "mentions") renderMentions(m);
  else if(kind === "alerts") renderAlerts(m);
  else if(kind === "assistant") renderAssistant(m);
  else if(kind === "radar") renderRadar(m);
  else if(kind === "overview") renderOverview(m);
  else if(kind === "report") renderReport(m);
  else if(kind === "keywords") renderKeywords(m);
  else if(kind === "content") renderContent(m);
  else if(kind === "settings") renderSettings(m);
  else if(kind === "studio") renderStudio(m);
  stagger(m);
}
function head(m, title, sub){
  m.innerHTML = '<div class="main-head"><div><p class="eyebrow">' + esc(state.profile ? state.profile.name : "") + '</p>' +
    '<h1 class="h2">' + esc(title) + '</h1>' + (sub ? '<p class="lede sub">' + esc(sub) + '</p>' : '') + '</div></div>';
}
function deltaHtml(d){
  if(d === null || d === undefined) return '<span class="d delta-flat">—</span>';
  return '<span class="d ' + (d >= 0 ? "delta-up" : "delta-dn") + '">' + (d >= 0 ? "▲ +" : "▼ ") + d + '</span>';
}
function renderOverview(m){
  var rep = state.reports[0];
  if(!rep){
    setCrumb(t("ov_title"));
    head(m, t("ov_title"));
    m.innerHTML += '<div class="card empty"><h3>' + esc(t("ov_empty_t")) + '</h3><p>' + esc(t("ov_empty_d")) + '</p>' +
      '<a class="btn btn-hl" href="/#contact">' + esc(t("ov_empty_cta")) + ' →</a></div>';
    return;
  }
  setCrumb(t("ov_title"));
  head(m, t("ov_title"));
  var R = repPillars();
  var prev = state.reports[1];
  var dScore = prev ? rep.score - prev.score : null;
  m.innerHTML +=
  '<div class="kpis">' +
    '<div class="kpi rv"><p class="l">' + esc(t("ov_score")) + '</p><div class="v">' + rep.score + '<small>/100</small></div>' + deltaHtml(dScore) + '</div>' +
    '<div class="kpi rv"><p class="l">' + esc(t("ov_p1")) + '</p><div class="v">' + R.ment + '<small>/' + (state.repAnswers ? state.repAnswers.length : 120) + '</small></div><span class="d delta-flat">' + esc(t("ov_rp1").toLowerCase()) + '</span></div>' +
    '<div class="kpi rv"><p class="l">' + esc(t("ov_p4")) + '</p><div class="v">' + R.kTop + '<small>/' + R.kws + '</small></div><span class="d delta-flat">' + esc(t("ov_rp4").toLowerCase()) + '</span></div>' +
    '<div class="kpi rv"><p class="l">' + esc(t("ov_runs").replace("LATEST","")) + '</p><div class="v">' + state.reports.length + '</div><span class="d delta-flat">' + esc(fmtDate(rep.created_at)) + '</span></div>' +
  '</div>' +
  '<div class="ov-grid">' +
    '<div class="card rv">' +
      '<div class="score-hero">' +
        '<div><p class="eyebrow">' + esc(t("ov_score")) + '</p><div class="score-big">' + rep.score + '<small>/100</small></div></div>' +
        '<div class="pillars flex-grow">' +
          '<div class="pillar"><div class="row"><b>' + esc(t("ov_p1")) + '</b><span><b class="v">' + R.p1 + '</b>/40</span></div><i class="bar" data-v="' + Math.round(R.p1/40*100) + '"><i></i></i></div>' +
          '<div class="pillar"><div class="row"><b>' + esc(t("ov_p2")) + '</b><span><b class="v">' + R.p2 + '</b>/30</span></div><i class="bar" data-v="' + Math.round(R.p2/30*100) + '"><i></i></i></div>' +
          '<div class="pillar"><div class="row"><b>' + esc(t("ov_p3")) + '</b><span><b class="v">' + R.p3 + '</b>/15</span></div><i class="bar" data-v="' + Math.round(R.p3/15*100) + '"><i></i></i></div>' +
          '<div class="pillar"><div class="row"><b>' + esc(t("ov_p4")) + '</b><span><b class="v">' + R.p4 + '</b>/15</span></div><i class="bar" data-v="' + Math.round(R.p4/15*100) + '"><i></i></i></div>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="card rv">' +
      (state.reports.length >= 2 ? '<p class="eyebrow">' + esc(t("ov_snap")) + '</p><div class="spark">' + sparkline(state.reports) + '</div>' : '') +
      '<p class="eyebrow mt-md">' + esc(t("ov_runs")) + '</p>' +
      state.reports.slice(0, 6).map(function(r, i){
        var pv = state.reports[i + 1];
        return '<div class="run-row"><div><span class="n">' + r.score + ' <small class="run-sub">/100</small></span> <span class="d">' + esc(fmtDate(r.created_at)) + (r.label ? ' · ' + esc(r.label) : '') + '</span></div>' + (pv ? deltaHtml(r.score - pv.score) : '<span class="d delta-flat">—</span>') + '</div>';
      }).join("") +
    '</div>' +
  '</div>';
}
/* B8: relatório diário da IA (1 por perfil por dia, gerado pelo cron 08:00 BRT
   a partir dos dados já guardados — RLS: dono/admin lê o próprio) */
function fillDaily(){
  var pid = state.profile && state.profile.id; if(!pid) return;
  sb.from("daily_reports").select("text,report_date,provider")
    .eq("profile_id", pid).order("report_date", { ascending: false }).limit(1).then(function(r){
    /* re-query na resolução: os m.innerHTML += posteriores em renderReport
       re-parseiam o #main e recriam o card — a ref capturada aqui morre.
       Guard de perfil: se o usuário trocou de perfil antes de resolver, ignora. */
    if(!(state.profile && state.profile.id === pid)) return;
    var box = $("#dailyCard"); if(!box) return;
    var row = (r.data && r.data[0]) || null;
    if(!row){
      box.innerHTML = '<p class="eyebrow">' + esc(t("daily_title")) + '</p><p class="sub">' + esc(t("daily_none")) + '</p>';
      return;
    }
    /* markdown mínimo do relatório: "## Seção" → h3, "- item" → bullet, resto → p */
    var html = String(row.text || "").split(/\r?\n/).map(function(l){
      l = l.trim(); if(!l) return "";
      if(/^##\s+/.test(l)) return "<h3>" + esc(l.replace(/^##\s+/, "")) + "</h3>";
      if(/^[-•*]\s+/.test(l)) return '<div class="daily-item">• ' + esc(l.replace(/^[-•*]\s+/, "")) + '</div>';
      return "<p>" + esc(l) + "</p>";
    }).join("");
    box.innerHTML = '<p class="eyebrow">' + esc(t("daily_title")) + ' · ' + esc(fmtDate(row.report_date)) + '</p>' +
      html +
      '<p class="sub daily-by">' + esc(t("daily_by")) + (row.provider ? ' · ' + esc(row.provider) : '') + '</p>';
  }).catch(function(){
    if(!(state.profile && state.profile.id === pid)) return;
    var box = $("#dailyCard"); if(box) box.innerHTML = "";
  });
}
function renderReport(m){
  setCrumb(t("rep_title"));
  head(m, t("rep_title"));
  m.innerHTML += '<div id="dailyCard" class="card mt-sm"></div>';
  fillDaily();
  var rep = state.reports[0];
  if(!rep){
    m.innerHTML += '<div class="card empty"><h3>' + esc(t("rep_empty_t")) + '</h3><p>' + esc(t("rep_empty_d")) + '</p></div>';
    return;
  }
  m.innerHTML += '<p class="lede"><span id="ansCount">…</span> ' + t("rep_ans").toLowerCase() + ' · ' + esc(fmtDate(rep.created_at)) + '</p>' +
  '<div class="filters" id="ansFilters">' +
    '<button data-f="all" class="on">' + esc(t("rep_f_all")) + '</button>' +
    '<button data-f="ment">' + esc(t("rep_f_ment")) + '</button>' +
    '<button data-f="err">' + esc(t("rep_f_err")) + '</button>' +
    '<span class="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg><input id="ansSearch" type="search" placeholder="' + esc(t("rep_search")) + '" autocomplete="off"></span>' +
  '</div>' +
  '<div class="card rv mt-md"><p class="eyebrow">' + esc(t("perf_title")) + '</p><p class="sub">' + esc(t("perf_d")) + '</p>' +
  '<div id="perfBody"><button class="btn" id="perfRun" type="button">' + esc(t("perf_run")) + '</button> <span id="perfMeta" class="sub"></span></div></div>' +
  '<div id="ansList"></div>';
  Array.prototype.forEach.call(m.querySelectorAll("#ansFilters button"), function(b){
    b.addEventListener("click", function(){
      state.filter = b.dataset.f;
      Array.prototype.forEach.call(m.querySelectorAll("#ansFilters button"), function(x){ x.classList.toggle("on", x === b); });
      fillAnswers(rep);
    });
  });
  /* busca com debounce (reel: uma busca a cada N ms, não a cada tecla) */
  var st = null;
  $("#ansSearch").addEventListener("input", function(){
    var v = this.value;
    clearTimeout(st);
    st = setTimeout(function(){ state.search = v.trim().toLowerCase(); fillAnswers(rep); }, 300);
  });
  /* Performance (PSI, grátis c/ chave GCP): sob demanda, sem persistir */
  var pWeb = state.profile && state.profile.website;
  var perfBtn = $("#perfRun");
  if(perfBtn){
    if(!pWeb){ perfBtn.disabled = true; perfBtn.title = t("perf_noweb"); }
    perfBtn.addEventListener("click", function(){
      perfBtn.disabled = true;
      $("#perfMeta").textContent = " " + t("perf_running");
      sb.functions.invoke("psi", { body: { website: pWeb } }).then(function(r){
        var d = r.data || {};
        if(!d.ok){ $("#perfMeta").textContent = " " + t(d.error === "psi key not configured" ? "perf_noke" : "perf_err"); return; }
        $("#perfMeta").innerHTML = perfMetaHtml(d);
      }).catch(function(){ $("#perfMeta").textContent = " " + t("perf_err"); })
        .then(function(){ perfBtn.disabled = false; });
    });
  }
  fillAnswers(rep);
}
function perfMetaHtml(d){
  var chip = function(k, v){ return '<span class="perf-chip"><b>' + esc(v) + '</b>' + esc(k) + '</span>'; };
  var html = '<div class="perf-row">' +
    chip("PERF", d.score == null ? "—" : d.score + "/100") +
    chip("LCP", d.lcp || "—") + chip("CLS", d.cls || "—") + chip("TBT", d.tbt || "—") + chip("FCP", d.fcp || "—") +
  '</div>';
  if(d.insights && d.insights.length){
    html += '<p class="sub insights">' + d.insights.map(function(i){ return esc(i.label) + (i.saved ? ' (≈' + i.saved + ' ms)' : ''); }).join(" · ") + '</p>';
  }
  return html;
}
function fillAnswers(rep){
  var box = $("#ansList"); if(!box) return;
  box.innerHTML = '<div class="spin" role="status">' + esc(t("loading")) + '</div>';
  loadAnswers(rep.id).then(function(r){
    if(r.error) throw r.error;
    var all = r.data || [];
    var cnt = $("#ansCount"); if(cnt) cnt.textContent = all.length;
    var rows = all.filter(function(a){
      if(state.filter === "ment") return a.mentioned;
      if(state.filter === "err") return a.has_error;
      return true;
    });
    if(state.search) rows = rows.filter(function(a){
      return String(a.question || "").toLowerCase().indexOf(state.search) !== -1 ||
             String(a.answer || "").toLowerCase().indexOf(state.search) !== -1;
    });
    if(rows.length === 0){ box.innerHTML = '<div class="empty"><p>' + esc(t("rep_empty_d")) + '</p></div>'; return; }
    box.innerHTML = rows.map(function(a, i){
      var badge = a.mentioned ? '<span class="b b-lime">Mention</span>' : '<span class="b">' + (a.position === null ? "Silent" : ("Pos " + a.position)) + '</span>';
      if(a.has_error) badge += ' <span class="b b-err">Error</span>';
      var shot = a.screenshot ? '<a href="' + esc(a.screenshot) + '" target="_blank" rel="noopener">' + esc(t("rep_shot")) + ' ↗</a>' : "";
      return '<div class="ans rv"><div class="ans-top"><span class="ans-q">' + esc(a.question) + '</span><span class="ans-e">' + esc(a.engine) + '</span></div>' +
        '<p class="ans-p">' + esc(a.answer) + '</p>' +
        '<div class="ans-meta">' + badge + shot + '</div></div>';
    }).join("");
    stagger(box);
  }).catch(function(){ box.innerHTML = ''; toast(t("err_generic")); });
}
function renderKeywords(m){
  setCrumb(t("nav_keywords"));
  head(m, t("kw_title"), t("kw_sub"));
  var groups = {};
  (state.rankings || []).forEach(function(r){ (groups[r.keyword] = groups[r.keyword] || []).push(r); });
  var list = Object.keys(groups).map(function(k){
    var arr = groups[k].sort(function(a, b){ return new Date(b.checked_at) - new Date(a.checked_at); });
    return { kw: k, cur: arr[0], prev: arr[1] || null };
  }).sort(function(a, b){
    var pa = a.cur.position || 999, pb = b.cur.position || 999;
    return pa - pb;
  });
  var top = list.filter(function(x){ return x.cur.position && x.cur.position <= 10; }).length;
  m.innerHTML += '<div class="card rv"><div class="kw-sum"><span class="v">' + top + '<small>/' + list.length + '</small></span><span class="l">' + esc(t("kw_sum")) + '</span></div>' +
    (list.length === 0 ?
      '<div class="empty"><h3>' + esc(t("kw_empty_t")) + '</h3><p>' + esc(t("kw_none")) + '</p></div>' :
      '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>' + esc(t("kw_kw")) + '</th><th>' + esc(t("kw_pos")) + '</th><th>' + esc(t("kw_prev")) + '</th><th>' + esc(t("kw_delta")) + '</th><th>' + esc(t("kw_when")) + '</th></tr></thead><tbody>' +
      list.map(function(x, i){
        var p = x.cur.position;
        var pcls = p == null ? "out" : (p <= 10 ? "top" : "");
        var delta = '<span class="delta-flat">—</span>';
        if(x.prev && x.prev.position != null && p != null){
          var d = x.prev.position - p; /* positivo = subiu de posição */
          delta = d > 0 ? '<span class="delta-up">▲' + d + '</span>' : (d < 0 ? '<span class="delta-dn">▼' + Math.abs(d) + '</span>' : '<span class="delta-flat">—</span>');
        }
        return '<tr class="rv"><td class="kw">' + esc(x.kw) + '</td><td><span class="pos ' + pcls + '">' + (p == null ? "—" : p) + '</span></td><td class="mono">' + (x.prev && x.prev.position != null ? x.prev.position : "—") + '</td><td>' + delta + '</td><td class="mono">' + esc(fmtDate(x.cur.checked_at)) + '</td></tr>';
      }).join("") +
      '</tbody></table></div>'
    ) + '</div>';
}

/* ---------- B3: content (redator) ---------- */
function aiDraft(topic){
  var p = state.profile || {};
  return sb.functions.invoke("ai-draft", { body: { topic: topic, keyword: (p.keywords && p.keywords[0]) || "", name: p.name || "" } })
    .then(function(r){ return (r.data && r.data.body_md) || null; })
    .catch(function(){ return null; });
}
function norm(s){ return String(s == null ? "" : s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
function slugify(s){ return norm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""); }
function seoChecks(item){
  var p = state.profile || {};
  var kwRaw = item.keyword || (p.keywords && p.keywords[0]) || "";
  var kw = norm(kwRaw);
  var kwSlug = kw ? slugify(kwRaw) : "";
  var words = String(item.body_md || "").split(/\s+/).filter(Boolean).length;
  var ti = norm(item.title), me = norm(item.meta_desc), sl = norm(item.slug);
  var c = [
    { k: "ck_kw_title", pts: 20, pass: !!kw && ti.indexOf(kw) !== -1 },
    { k: "ck_kw_slug", pts: 15, pass: !!kwSlug && sl.indexOf(kwSlug) !== -1 },
    { k: "ck_kw_meta", pts: 15, pass: !!kw && me.indexOf(kw) !== -1 },
    { k: "ck_title", pts: 20, pass: item.title.length >= 50 && item.title.length <= 60 },
    { k: "ck_meta", pts: 15, pass: item.meta_desc.length >= 120 && item.meta_desc.length <= 160 },
    { k: "ck_body", pts: 15, pass: words >= 300 }
  ];
  var score = 0; c.forEach(function(x){ if(x.pass) score += x.pts; });
  return { score: score, checks: c };
}
function skeletonDraft(topic){
  var p = state.profile, name = p ? p.name : "";
  var title = topic + " — " + name;
  var meta = name + " on " + topic.toLowerCase() + ": what we checked, what we found and the numbers behind it. Evidence first, adjectives last.";
  var body = "# " + title + "\n\n" + meta + "\n\n## What we checked\n\nPlaceholder: scope, sources and method.\n\n## What we found\n\nPlaceholder: findings, ranked by impact.\n\n## The numbers\n\nPlaceholder: data, comparisons and context.\n\n## Bottom line\n\nPlaceholder: recommendation and next step.\n";
  return { topic: topic, title: title, slug: slugify(topic + " " + name), meta_desc: meta, body_md: body };
}
function statusBadge(status){
  var cls = status === "published" ? "b-ok" : status === "approved" ? "b-lime" : status === "ready" ? "b-warn" : "b";
  return '<span class="' + cls + '">' + esc(t("ct_status_" + status)) + '</span>';
}
function renderContent(m){
  setCrumb(t("ct_title"));
  head(m, t("ct_title"), t("ct_sub"));
  m.innerHTML += '<div class="card rv"><p class="eyebrow">' + esc(t("ct_new")) + '</p>' +
    '<div class="ct-new"><div class="field"><label for="cTopic">' + esc(t("ct_topic")) + '</label><input id="cTopic" placeholder="Why demand generation breaks in Q1"><p class="hint">' + esc(t("ct_topic_h")) + '</p></div>' +
    '<button class="btn btn-hl" id="cCreate" type="button">' + esc(t("ct_create")) + ' →</button></div></div>' +
    '<div id="ctList" class="mt-md"></div>';
  $("#cCreate").addEventListener("click", createDraft);
  fillContentList();
}
function fillContentList(){
  var box = $("#ctList"); if(!box || !state.profile) return;
  box.innerHTML = '<div class="spin" role="status">' + esc(t("loading")) + '</div>';
  sb.from("contents").select("*").eq("profile_id", state.profile.id).order("created_at", { ascending: false }).then(function(r){
    if(r.error) throw r.error;
    var rows = r.data || [];
    if(rows.length === 0){ box.innerHTML = '<div class="card empty"><h3>' + esc(t("ct_empty_t")) + '</h3><p>' + esc(t("ct_empty_d")) + '</p></div>'; return; }
    box.innerHTML = rows.map(function(c, i){
      var seo = seoChecks(c);
      return '<div class="ct-card rv">' +
        '<div class="ct-top"><span class="t">' + esc(c.title || c.topic) + '</span><span class="seo">SEO <b>' + seo.score + '</b>/100</span></div>' +
        '<div class="ct-meta">' + statusBadge(c.status) + '<span class="dt">' + esc(fmtDate(c.created_at)) + '</span>' + (c.keyword ? '<span class="dt">#' + esc(c.keyword) + '</span>' : '') + '</div>' +
        '<div class="ct-actions">' +
          '<button class="btn btn-sm" data-act="edit" data-id="' + c.id + '">' + esc(t("ct_edit")) + '</button>' +
          (c.status !== "approved" && c.status !== "published" ? '<button class="btn btn-sm btn-hl" data-act="approve" data-id="' + c.id + '">' + esc(t("ct_approve")) + '</button>' : '') +
          (c.status === "approved" ? '<button class="btn btn-sm btn-hl" data-act="pub" data-id="' + c.id + '">' + esc(t("ct_pub")) + ' →</button>' : '') +
          (c.status === "published" ? '<a class="btn btn-sm" href="/p/' + esc(c.slug) + '" target="_blank" rel="noopener">' + esc(t("ct_read")) + ' ↗</a>' : '') +
          '<button class="btn btn-sm" data-act="del" data-id="' + c.id + '">' + esc(t("ct_delete")) + '</button>' +
        '</div></div>';
    }).join("");
    Array.prototype.forEach.call(box.querySelectorAll("button[data-act]"), function(b){
      b.addEventListener("click", function(){
        var id = b.dataset.id, act = b.dataset.act;
        if(act === "edit") openEditor(id);
        else if(act === "approve"){
          sb.from("contents").update({ status: "approved" }).eq("id", id).then(function(r){ if(r.error) throw r.error; toast(t("ct_approved")); fillContentList(); }).catch(function(){ toast(t("err_generic")); });
        }
        else if(act === "pub"){
          sb.from("contents").update({ status: "published" }).eq("id", id).then(function(r){ if(r.error) throw r.error; toast(t("ct_published")); fillContentList(); }).catch(function(){ toast(t("err_generic")); });
        }
        else if(act === "del" && window.confirm("Delete?")){
          sb.from("contents").delete().eq("id", id).then(function(){ toast(t("ct_deleted")); fillContentList(); }).catch(function(){ toast(t("err_generic")); });
        }
      });
    });
    stagger(box);
  }).catch(function(){ box.innerHTML = ''; toast(t("err_generic")); });
}
/* ---------- modal glass (editor) ---------- */
function gmOpen(title){
  $("#gmTitle").textContent = title;
  $("#gm").classList.add("on");
  $("#gm").setAttribute("aria-hidden", "false");
  document.body.classList.add("modal-open");
}
function gmClose(){
  $("#gm").classList.remove("on");
  $("#gm").setAttribute("aria-hidden", "true");
  document.body.classList.remove("modal-open");
}
$("#gm").addEventListener("click", function(e){
  if(e.target.closest("[data-close]")) gmClose();
});
document.addEventListener("keydown", function(e){
  if(e.key === "Escape" && $("#gm").classList.contains("on")) gmClose();
});
function openEditor(id){
  sb.from("contents").select("*").eq("id", id).single().then(function(r){
    if(r.error) throw r.error;
    var c = r.data;
    var seo = seoChecks(c);
    $("#gmBody").innerHTML =
    '<div class="card card-sm"><p class="eyebrow">' + esc(t("ct_seo")) + ' · ' + seo.score + '/100</p>' +
      seo.checks.map(function(x){
        return '<div class="chk"><span>' + esc(t(x.k)) + ' <span class="pts">+' + x.pts + '</span></span>' + (x.pass ? '<span class="b b-ok">OK</span>' : '<span class="b">—</span>') + '</div>';
      }).join("") + '</div>' +
    '<form id="ctForm" class="mt-md">' +
      '<div class="field"><label>' + esc(t("ct_f_title")) + '</label><input id="eTitle" value="' + esc(c.title) + '"></div>' +
      '<div class="field"><label>' + esc(t("ct_f_slug")) + '</label><input id="eSlug" value="' + esc(c.slug) + '"></div>' +
      '<div class="field"><label>' + esc(t("ct_f_meta")) + '</label><textarea id="eMeta" class="ta-sm">' + esc(c.meta_desc) + '</textarea></div>' +
      '<div class="field"><label>' + esc(t("ct_f_body")) + '</label><textarea id="eBody">' + esc(c.body_md) + '</textarea></div>' +
      '<div class="ct-actions"><button class="btn btn-hl" type="submit">' + esc(t("set_save")) + '</button><button class="btn" type="button" id="eBack">' + esc(t("ct_back")) + '</button></div>' +
    '</form>';
    gmOpen(c.title || c.topic);
    setTimeout(function(){ var f = $("#eTitle"); if(f) f.focus(); }, 60);
    $("#eBack").addEventListener("click", function(){ gmClose(); });
    $("#ctForm").addEventListener("submit", function(ev){
      ev.preventDefault();
      var item = { title: $("#eTitle").value.trim(), slug: slugify($("#eSlug").value), meta_desc: $("#eMeta").value.trim(), body_md: $("#eBody").value };
      var s2 = seoChecks(item);
      var payload = Object.assign({ seo_score: s2.score, seo_checks: s2.checks.map(function(x){ return { k: x.k, pass: x.pass, pts: x.pts }; }), status: s2.score >= 80 ? "ready" : "draft", updated_at: new Date().toISOString() }, item);
      sb.from("contents").update(payload).eq("id", c.id).then(function(r){ if(r.error) throw r.error; toast(t("ct_saved")); gmClose(); fillContentList(); }).catch(function(){ toast(t("err_generic")); });
    });
  }).catch(function(){ toast(t("err_generic")); });
}
function createDraft(){
  var topic = $("#cTopic").value.trim();
  if(!topic || !state.profile || !state.user) return;
  var d = skeletonDraft(topic);
  var s = seoChecks(d);
  sb.from("contents").insert({ profile_id: state.profile.id, owner_id: state.user.id, keyword: (state.profile.keywords || [])[0] || null, topic: d.topic, title: d.title, slug: d.slug, meta_desc: d.meta_desc, body_md: d.body_md, seo_score: s.score, status: s.score >= 80 ? "ready" : "draft" }).select().then(function(r){
    if(r.error) throw r.error;
    aiDraft(d.topic).then(function(md){
      if(!md) return;
      var s2 = seoChecks(Object.assign({}, d, { body_md: md }));
      sb.from("contents").update({ body_md: md, seo_score: s2.score, seo_checks: s2.checks.map(function(x){ return { k: x.k, pass: x.pass, pts: x.pts }; }), status: s2.score >= 80 ? "ready" : "draft", updated_at: new Date().toISOString() }).eq("id", r.data[0].id).then(function(){ fillContentList(); });
    }).catch(function(){});
    toast(t("ct_saved"));
    fillContentList();
  }).catch(function(){ toast(t("err_generic")); });
}

/* ---------- B4: views do Pulso ---------- */
function liveRow(on, label, meta){
  return '<div class="live-row"><i class="live-dot' + (on ? " on" : "") + '"></i><div class="live-txt"><b>' + esc(label) + '</b><span>' + esc(meta) + '</span></div></div>';
}
function rankData(){
  var p = state.profile; if(!p) return [];
  var names = [p.name].concat(p.competitors || []).slice(0, 5);
  var out = [];
  names.forEach(function(n, i){
    var c = 0;
    (state.pulse.mentions || []).forEach(function(x){ if(x.entity === n) c++; });
    out.push({ label: n, n: c, me: i === 0 });
  });
  return out.some(function(x){ return x.n > 0; }) ? out : [];
}
function renderPulse(m){
  setCrumb(t("nav_pulse"));
  head(m, t("pulse_title"), t("pulse_sub"));
  var P = state.pulse;
  var last = P.nbi.length ? P.nbi[P.nbi.length - 1] : null;
  var lastRun = P.runs.length ? P.runs[0] : null;
  var unread = P.alerts.filter(function(a){ return a.status === "unread"; }).length;
  m.innerHTML += '<div class="kpis">' +
    '<div class="kpi rv"><p class="l">' + esc(t("pulse_kpi_nbi")) + '</p><div class="v ' + (last ? "text-lime" : "") + '">' + (last ? esc(last.nbi) : "—") + '<small>/100</small></div><span class="d delta-flat">' + esc(t("pulse_nbi_l")) + '</span></div>' +
    '<div class="kpi rv"><p class="l">' + esc(t("pulse_kpi_arts")) + '</p><div class="v">' + P.mentions.length + '</div><span class="d delta-flat">GDELT · 90d</span></div>' +
    '<div class="kpi rv"><p class="l">' + esc(t("pulse_kpi_alerts")) + '</p><div class="v">' + unread + '</div><span class="d delta-flat">' + (P.alerts.length ? P.alerts.length + " total" : "—") + '</span></div>' +
    '<div class="kpi rv"><p class="l">' + esc(t("pulse_kpi_last")) + '</p><div class="v">' + (lastRun ? esc(relTime(lastRun.created_at)) : "—") + '</div><span class="d delta-flat">' + (lastRun ? esc(lastRun.source) + " · " + lastRun.items + " " + t("pulse_items") : "—") + '</span></div>' +
  '</div>';
  if(!last && !lastRun){
    m.innerHTML += '<div class="card empty rv"><h3>' + esc(t("pulse_none")) + '</h3><p>' + esc(t("pulse_none_d")) + '</p><div id="sweepZone" class="sweep-zone"></div></div>';
    updateSweepUI();
    return;
  }
  var pil = last ? [["ai_vis", t("pulse_p_ai")], ["web", t("pulse_p_web")], ["sentiment", t("pulse_p_sent")], ["trend", t("pulse_p_trend")]] : [];
  m.innerHTML += '<div class="ov-grid">' +
    '<div class="card rv">' +
      '<p class="eyebrow">' + esc(t("pulse_nbi")) + ' · ' + esc(t("pulse_nbi_l")) + '</p>' +
      '<div class="gauge-wrap"><canvas id="nbiGauge"></canvas><div class="gauge-c"><b>' + (last ? esc(last.nbi) : "—") + '</b><span>' + esc(t("pulse_nbi")) + '</span></div></div>' +
      '<div class="pillars">' + pil.map(function(x){
        var v = last ? Math.max(0, Math.min(100, Math.round(last[x[0]] || 0))) : 0;
        return '<div class="pillar"><div class="row"><b>' + esc(x[1]) + '</b><span><b class="v">' + v + '</b>/100</span></div><i class="bar" data-v="' + v + '"><i></i></i></div>';
      }).join("") + '</div>' +
      '<details class="signals"><summary>' + esc(t("pulse_signals")) + '</summary><p>' + esc(t("pulse_signals_d")) + '</p></details>' +
    '</div>' +
    '<div class="card rv">' +
      '<p class="eyebrow">' + esc(t("pulse_live")) + '</p>' +
      liveRow(true, t("pulse_gdelt"), lastRun ? (lastRun.items + " " + t("pulse_items") + " · " + relTime(lastRun.created_at)) : "—") +
      liveRow(state.reports.length > 0, t("pulse_ai"), state.reports.length ? fmtDate(state.reports[0].created_at) : "—") +
      liveRow((state.rankings || []).length > 0, t("pulse_kw"), (state.rankings || []).length ? ((state.rankings || []).length + " " + t("pulse_items")) : "—") +
      '<div id="sweepZone" class="sweep-zone"></div>' +
      '<p class="eyebrow ey-gap">' + esc(t("pulse_runs")) + '</p>' +
      P.runs.slice(0, 5).map(function(r){
        return '<div class="run-row"><div><span class="n">' + r.items + ' ' + esc(t("pulse_items")) + '</span> <span class="d">' + esc(fmtDT(r.created_at)) + ' · ' + esc(r.entity) + ' · ' + esc(r.source) + '</span></div>' + (r.error ? '<span class="d delta-dn" title="' + esc(r.error) + '">' + esc(t("pulse_err")) + '</span>' : '<span class="d delta-up">OK</span>') + '</div>';
      }).join("") +
    '</div>' +
  '</div>';
  var rank = rankData();
  m.innerHTML += '<div class="ov-grid mt-md">' +
    '<div class="card rv"><p class="eyebrow">' + esc(t("pulse_hist")) + '</p>' +
      (P.nbi.length >= 2 ? '<div class="chart-box"><canvas id="nbiHist"></canvas></div>' : '<div class="empty-sm"><p>' + esc(t("pulse_hist_empty")) + '</p></div>') +
    '</div>' +
    '<div class="card rv"><p class="eyebrow">' + esc(t("pulse_rank")) + ' <span class="ey-sub">' + esc(t("pulse_rank_d")) + '</span></p>' +
      (rank.length ? '<div class="chart-box"><canvas id="rankBars"></canvas></div>' : '<div class="empty-sm"><p>' + esc(t("pulse_hist_empty")) + '</p></div>') +
    '</div>' +
  '</div>';
  if(P.alerts.length){
    m.innerHTML += '<div class="card rv mt-md"><div class="card-head"><p class="eyebrow">' + esc(t("pulse_alerts")) + '</p><a href="#" data-goto="alerts">' + esc(t("pulse_see_all")) + '</a></div>' +
      P.alerts.slice(0, 4).map(alertRow).join("") + '</div>';
  }
  var go = m.querySelector("[data-goto]");
  if(go) go.addEventListener("click", function(ev){ ev.preventDefault(); setNav("alerts"); });
  drawGauge("nbiGauge", last ? last.nbi : null);
  if(P.nbi.length >= 2) drawLine("nbiHist", P.nbi.slice(-24));
  if(rank.length) drawBars("rankBars", rank.map(function(x){ return x.label.length > 16 ? x.label.slice(0, 15) + "…" : x.label; }), rank.map(function(x){ return x.n; }), rank.map(function(x){ return x.me ? cssVar("--hl") : cssVar("--line-2"); }));
  alertActs(m);
  updateSweepUI();
}
function feedRows(){
  var p = state.profile;
  var out = [];
  (state.pulse.mentions || []).forEach(function(x){
    if(p && x.entity !== p.name) return; /* menções = só sobre você; concorrentes vão no ranking */
    out.push({ kind: "news", sent: x.sentiment || "neu", tone: x.tone, when: x.published_at ? new Date(x.published_at).getTime() : null, title: x.title, sub: x.domain, url: x.url, src: x.source === "gnews" ? "m_gnews" : x.source === "bing" ? "m_bing" : x.source === "hn" ? "m_hn" : x.source === "rssbr" ? "m_rssbr" : "m_gdelt" });
  });
  (state.repAnswers || []).forEach(function(a){
    if(!a.mentioned) return;
    out.push({ kind: "ai", sent: /neg|cold/i.test(a.sentiment || "") ? "neg" : (/warm|pos/i.test(a.sentiment || "") ? "pos" : "neu"), tone: null, when: null, title: a.question, sub: a.engine, url: a.screenshot || null, src: "m_ai" });
  });
  out.sort(function(a, b){ return (b.when || 0) - (a.when || 0); });
  return out;
}
function fillFeed(f){
  var box = $("#mFeed"); if(!box) return;
  var rows = feedRows().filter(function(x){ return f === "all" || x.sent === f; });
  if(!rows.length){ box.innerHTML = '<div class="empty"><p>' + esc(t("m_empty")) + '</p></div>'; return; }
  box.innerHTML = rows.map(function(x){
    var sb2 = x.sent === "pos" ? "b-ok" : x.sent === "neg" ? "b-err" : "b";
    var title = x.url ? '<a class="f-title" href="' + esc(x.url) + '" target="_blank" rel="noopener">' + esc(x.title) + '</a>' : '<span class="f-title">' + esc(x.title) + '</span>';
    return '<div class="feed-row"><span class="f-when">' + (x.when ? esc(fmtDT(new Date(x.when).toISOString())) : "—") + '</span><div class="f-body">' + title + '<span class="f-dom">' + esc(x.sub) + '</span></div><span class="f-tags"><span class="b ' + sb2 + '">' + esc(x.sent.toUpperCase()) + '</span><span class="b b-src">' + esc(t(x.src)) + '</span></span></div>';
  }).join("");
}
function exportMentions(){
  var rows = [["date", "title", "domain", "source", "tone", "sentiment", "url"]];
  (state.pulse.mentions || []).forEach(function(x){
    rows.push([(x.published_at || "").slice(0, 10), x.title, x.domain, x.source, x.tone == null ? "" : x.tone, x.sentiment || "", x.url]);
  });
  var csv = rows.map(function(r){ return r.map(function(v){ return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"'; }).join(","); }).join("\n");
  var blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
  var u = URL.createObjectURL(blob);
  var a = document.createElement("a");
  a.href = u; a.download = "noted-mentions.csv";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function(){ URL.revokeObjectURL(u); }, 4000);
  toast(t("m_csv"));
}
function renderMentions(m){
  setCrumb(t("nav_mentions"));
  head(m, t("m_title"), t("m_sub"));
  var rows = feedRows();
  var c7 = rows.filter(function(x){ return x.when && (Date.now() - x.when) <= 7 * 864e5; }).length;
  var tones = rows.filter(function(x){ return x.tone != null; });
  var avgTone = tones.length ? Math.round(tones.reduce(function(s, x){ return s + x.tone; }, 0) / tones.length * 10) / 10 : null;
  m.innerHTML += '<div class="kpis">' +
    '<div class="kpi rv"><p class="l">' + esc(t("m_kpi_total")) + '</p><div class="v">' + rows.length + '</div></div>' +
    '<div class="kpi rv"><p class="l">' + esc(t("m_kpi_7d")) + '</p><div class="v">' + c7 + '</div></div>' +
    '<div class="kpi rv"><p class="l">' + esc(t("m_kpi_tone")) + '</p><div class="v">' + (avgTone == null ? "—" : esc(avgTone)) + '</div></div>' +
  '</div>';
  if(!rows.length){
    m.innerHTML += '<div class="card empty rv"><h3>' + esc(t("m_empty")) + '</h3><p>' + esc(t("m_empty_d")) + '</p></div>';
    return;
  }
  var sPos = 0, sNeu = 0, sNeg = 0;
  rows.forEach(function(x){ if(x.sent === "pos") sPos++; else if(x.sent === "neg") sNeg++; else sNeu++; });
  var hours = []; for(var h = 0; h < 24; h++) hours.push(0);
  rows.forEach(function(x){ if(x.when && (Date.now() - x.when) <= 7 * 864e5) hours[new Date(x.when).getHours()]++; });
  m.innerHTML += '<div class="ov-grid">' +
    '<div class="card rv"><p class="eyebrow">' + esc(t("m_sent")) + '</p><div class="chart-box"><canvas id="sentDonut"></canvas></div></div>' +
    '<div class="card rv"><p class="eyebrow">' + esc(t("m_hours")) + '</p><div class="chart-box"><canvas id="hourBars"></canvas></div></div>' +
  '</div>' +
  '<div class="card rv mt-md"><div class="card-head"><p class="eyebrow">' + esc(t("m_feed")) + '</p>' +
    '<div class="m-tools"><div class="filters m-fil" id="mfFil">' +
      '<button data-mf="all" class="on">' + esc(t("m_all")) + '</button>' +
      '<button data-mf="pos">' + esc(t("m_pos")) + '</button>' +
      '<button data-mf="neu">' + esc(t("m_neu")) + '</button>' +
      '<button data-mf="neg">' + esc(t("m_neg")) + '</button>' +
    '</div><button class="btn btn-sm" id="mExport" type="button">↓ ' + esc(t("m_export")) + '</button></div></div>' +
    '<div id="mFeed"></div></div>';
  Array.prototype.forEach.call(m.querySelectorAll("#mfFil button"), function(b){
    b.addEventListener("click", function(){
      Array.prototype.forEach.call(m.querySelectorAll("#mfFil button"), function(x){ x.classList.toggle("on", x === b); });
      fillFeed(b.dataset.mf);
    });
  });
  $("#mExport").addEventListener("click", exportMentions);
  fillFeed("all");
  drawDonut("sentDonut", [t("m_pos"), t("m_neu"), t("m_neg")], [sPos, sNeu, sNeg], [cssVar("--ok"), cssVar("--g3"), cssVar("--err")]);
  drawBars("hourBars", hours.map(function(_, i){ return i; }), hours);
}
function sevBadge(sev){
  var map = { "imediata": "b-err", "1h": "b-err", "6h": "b-warn", "24h": "b" };
  var key = sev === "imediata" ? "al_imediata" : sev === "1h" ? "al_1h" : sev === "6h" ? "al_6h" : "al_24h";
  return '<span class="b ' + (map[sev] || "b") + '">' + esc(t(key)) + '</span>';
}
function alertRow(a){
  return '<div class="al-row' + (a.status === "unread" ? " unread" : "") + '"><div class="al-main">' +
    '<div class="al-top">' + sevBadge(a.severity) + '<span class="b">' + esc(t("al_k_" + a.kind)) + '</span>' +
    (a.status !== "unread" ? '<span class="b b-mut">' + esc(a.status) + '</span>' : "") + '</div>' +
    '<p class="al-t">' + esc(a.title) + '</p>' +
    '<span class="al-when">' + esc(fmtDT(a.created_at)) + '</span></div>' +
    (a.status === "unread" ? '<div class="al-acts"><button class="btn btn-sm" data-alact="read" data-id="' + a.id + '">' + esc(t("al_read")) + '</button><button class="btn btn-sm" data-alact="ign" data-id="' + a.id + '">' + esc(t("al_ignore")) + '</button></div>' : "") +
    '</div>';
}
function alertActs(scope){
  Array.prototype.forEach.call(scope.querySelectorAll("[data-alact]"), function(b){
    b.addEventListener("click", function(){
      sb.from("alerts").update({ status: b.dataset.alact === "read" ? "read" : "ignored" }).eq("id", b.dataset.id).then(function(r){
        if(r.error) throw r.error;
        toast(t("al_marked"));
        loadPulseData();
      }).catch(function(){ toast(t("err_generic")); });
    });
  });
}
function renderAlerts(m){
  setCrumb(t("nav_alerts"));
  head(m, t("al_title"), t("al_sub"));
  var A = state.pulse.alerts || [];
  var now = new Date();
  var dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  var unread = A.filter(function(a){ return a.status === "unread"; });
  var crit = A.filter(function(a){ return a.kind === "crisis" && new Date(a.created_at).getTime() >= dayStart; });
  var d30 = A.filter(function(a){ return new Date(a.created_at).getTime() >= Date.now() - 30 * 864e5; });
  m.innerHTML += '<div class="kpis">' +
    '<div class="kpi rv"><p class="l">' + esc(t("al_kpi_unread")) + '</p><div class="v">' + unread.length + '</div></div>' +
    '<div class="kpi rv"><p class="l">' + esc(t("al_kpi_crit")) + '</p><div class="v">' + crit.length + '</div></div>' +
    '<div class="kpi rv"><p class="l">' + esc(t("al_kpi_30d")) + '</p><div class="v">' + d30.length + '</div></div>' +
  '</div>';
  if(!A.length){
    m.innerHTML += '<div class="card empty rv"><h3>' + esc(t("al_empty")) + '</h3><p>' + esc(t("al_empty_d")) + '</p></div>';
    return;
  }
  var today = A.filter(function(a){ return new Date(a.created_at).getTime() >= dayStart; });
  if(today.length){
    m.innerHTML += '<div class="card rv"><p class="eyebrow">' + esc(t("al_digest")) + '</p>' +
      today.map(function(a){
        return '<div class="al-row"><div class="al-main"><div class="al-top">' + sevBadge(a.severity) + '<span class="b">' + esc(t("al_k_" + a.kind)) + '</span></div><p class="al-t">' + esc(a.title) + '</p></div></div>';
      }).join("") + '</div>';
  }
  m.innerHTML += '<div class="card rv"><p class="eyebrow">' + esc(t("nav_alerts")) + '</p>' + A.map(alertRow).join("") + '</div>';
  alertActs(m);
}
function stanceBadge(s){
  var cls = s === "favorable" ? "b-ok" : s === "unfavorable" ? "b-err" : s === "neutral" ? "b" : "b b-mut";
  return '<span class="' + cls + '">' + esc(t("radar_s_" + s) || s) + '</span>';
}
function stars(n){
  var s = "";
  for(var i = 1; i <= 5; i++) s += (i <= n ? "★" : "☆");
  return '<span class="stars">' + s + '</span>';
}
function renderRadar(m){
  setCrumb(t("nav_radar"));
  head(m, t("radar_title"), t("radar_sub"));
  var S = (state.pulse.sources || []).slice();
  var fav = S.filter(function(x){ return x.stance === "favorable"; }).length;
  var unf = S.filter(function(x){ return x.stance === "unfavorable"; }).length;
  var neu = S.filter(function(x){ return x.stance === "neutral"; }).length;
  var unc = S.length - fav - unf - neu;
  m.innerHTML += '<div class="kpis">' +
    '<div class="kpi rv"><p class="l">' + esc(t("radar_kpi_class")) + '</p><div class="v">' + (S.length - unc) + '</div></div>' +
    '<div class="kpi rv"><p class="l">' + esc(t("radar_kpi_fav")) + '</p><div class="v">' + fav + '</div></div>' +
    '<div class="kpi rv"><p class="l">' + esc(t("radar_kpi_unf")) + '</p><div class="v">' + unf + '</div></div>' +
  '</div>';
  if(!S.length){
    m.innerHTML += '<div class="card empty rv"><h3>' + esc(t("radar_empty")) + '</h3><p>' + esc(t("radar_empty_d")) + '</p></div>';
    return;
  }
  S.sort(function(a, b){ return (b.articles_90 || 0) - (a.articles_90 || 0); });
  var top = S.slice(0, 8);
  m.innerHTML += '<div class="ov-grid">' +
    '<div class="card rv"><p class="eyebrow">' + esc(t("radar_stance")) + '</p><div class="chart-box"><canvas id="stanceDonut"></canvas></div></div>' +
    '<div class="card rv"><p class="eyebrow">' + esc(t("radar_top")) + '</p><div class="chart-box chart-tall"><canvas id="outletBars"></canvas></div></div>' +
  '</div>' +
  '<div class="card rv mt-md"><p class="eyebrow">' + esc(t("radar_tbl")) + '</p><div class="tbl-wrap"><table class="tbl"><thead><tr><th>' + esc(t("radar_dom")) + '</th><th>' + esc(t("radar_n")) + '</th><th>' + esc(t("radar_tone")) + '</th><th>' + esc(t("radar_st")) + '</th><th>' + esc(t("radar_rel")) + '</th></tr></thead><tbody>' +
  S.map(function(x){
    return '<tr class="rv"><td class="kw">' + esc(x.domain) + '</td><td class="mono">' + (x.articles_90 || 0) + '</td><td class="mono">' + (x.tone_avg == null ? "—" : (x.tone_avg > 0 ? "+" : "") + x.tone_avg) + '</td><td>' + stanceBadge(x.stance) + '</td><td>' + stars(x.relevance || 1) + '</td></tr>';
  }).join("") + '</tbody></table></div></div>';
  drawDonut("stanceDonut", [t("radar_s_favorable"), t("radar_s_neutral"), t("radar_s_unfavorable"), t("radar_s_unclassified")], [fav, neu, unf, unc], [cssVar("--ok"), cssVar("--g3"), cssVar("--err"), cssVar("--line")]);
  drawBarsH("outletBars", top.map(function(x){ return x.domain.length > 22 ? x.domain.slice(0, 21) + "…" : x.domain; }), top.map(function(x){ return x.articles_90 || 0; }));
}

/* ---------- settings ---------- */
function renderSettings(m){
  setCrumb(t("set_title"));
  head(m, t("set_title"), t("set_sub"));
  var p = state.profile, h = p.handles || {};
  m.innerHTML +=
  '<div class="card rv max46">' +
    '<form id="setForm">' +
    '<div class="grid2">' +
      '<div class="field"><label for="fName">' + esc(t("set_name")) + '</label><input id="fName" value="' + esc(p.name) + '" required></div>' +
      '<div class="field"><label for="fKind">' + esc(t("set_kind")) + '</label><select id="fKind">' +
        '<option value="company"' + (p.kind === "company" ? " selected" : "") + '>' + esc(t("set_company")) + '</option>' +
        '<option value="person"' + (p.kind === "person" ? " selected" : "") + '>' + esc(t("set_person")) + '</option>' +
      '</select></div>' +
    '</div>' +
    '<div class="field"><label for="fLocale">' + esc(t("set_locale")) + '</label><select id="fLocale">' +
      '<option value="en-US"' + (p.news_locale === "pt-BR" ? "" : " selected") + '>' + esc(t("set_locale_en")) + '</option>' +
      '<option value="pt-BR"' + (p.news_locale === "pt-BR" ? " selected" : "") + '>' + esc(t("set_locale_pt")) + '</option>' +
    '</select><p class="hint">' + esc(t("set_locale_h")) + '</p></div>' +
    '<div class="field"><label for="fWeb">' + esc(t("set_web")) + '</label><input id="fWeb" type="url" placeholder="https://" value="' + esc(p.website || "") + '"></div>' +
    '<div class="field"><label for="fKw">' + esc(t("set_kw")) + '</label><input id="fKw" value="' + esc((p.keywords || []).join(", ")) + '"><p class="hint">' + esc(t("set_kw_h")) + '</p></div>' +
    '<div class="field"><label for="fComp">' + esc(t("set_comp")) + '</label><input id="fComp" value="' + esc((p.competitors || []).join(", ")) + '"><p class="hint">' + esc(t("set_comp_h")) + '</p></div>' +
    '<p class="eyebrow ey-gap">' + esc(t("set_soc")) + '</p>' +
    '<div class="grid2">' +
      '<div class="field"><label for="fIg">' + esc(t("set_ig")) + '</label><input id="fIg" value="' + esc(h.instagram || "") + '"></div>' +
      '<div class="field"><label for="fYt">' + esc(t("set_yt")) + '</label><input id="fYt" value="' + esc(h.youtube || "") + '"></div>' +
      '<div class="field"><label for="fTt">' + esc(t("set_tt")) + '</label><input id="fTt" value="' + esc(h.tiktok || "") + '"></div>' +
      '<div class="field"><label for="fX">' + esc(t("set_x")) + '</label><input id="fX" value="' + esc(h.x || "") + '"></div>' +
      '<div class="field"><label for="fFb">' + esc(t("set_fb")) + '</label><input id="fFb" value="' + esc(h.facebook || "") + '"></div>' +
    '</div>' +
    '<button class="btn btn-hl" type="submit">' + esc(t("set_save")) + '</button>' +
    '</form>' +
  '</div>';
  $("#setForm").addEventListener("submit", function(ev){
    ev.preventDefault();
    var csv = function(s){ return s.split(",").map(function(x){ return x.trim(); }).filter(Boolean); };
    var payload = {
      name: $("#fName").value.trim(),
      kind: $("#fKind").value,
      news_locale: $("#fLocale").value,
      website: $("#fWeb").value.trim() || null,
      keywords: csv($("#fKw").value),
      competitors: csv($("#fComp").value),
      handles: {
        instagram: $("#fIg").value.trim() || null,
        youtube: $("#fYt").value.trim() || null,
        tiktok: $("#fTt").value.trim() || null,
        x: $("#fX").value.trim() || null,
        facebook: $("#fFb").value.trim() || null
      }
    };
    sb.from("profiles").update(payload).eq("id", p.id).then(function(r){
      if(r.error) throw r.error;
      toast(t("set_saved"));
      state.profile = Object.assign({}, p, payload);
      Array.prototype.forEach.call($("#pfSelect").options, function(o){ if(o.value === p.id) o.textContent = payload.name; });
    }).catch(function(){ toast(t("err_generic")); });
  });
}

/* ---------- Noted Assistant — chat multilíngue + modo sugestão ----------
   Idioma: o backend responde no idioma do cliente (system prompt) — a UI
   só localiza os próprios rótulos. RLS: cliente vê só o próprio histórico. */
function renderAssistant(m){
  var p = state.profile;
  if(!p){ renderOverview(m); return; }
  setCrumb(t("nav_assistant"));
  head(m, "Noted Assistant", t("as_sub"));
  state.assist = state.assist || { msgs: [], busy: false, loaded: false };
  m.innerHTML +=
  '<div class="card rv max46">' +
    '<div id="asMsgs" class="as-msgs">' + asMsgHtml() + '</div>' +
    '<div class="as-row">' +
      '<input id="asInput" type="text" maxlength="2000" placeholder="' + esc(t("as_ph")) + '" autocomplete="off">' +
      '<button class="btn btn-hl" id="asAsk" type="button">' + esc(t("as_ask")) + '</button>' +
      '<button class="btn" id="asSug" type="button" title="' + esc(t("as_sug_h")) + '">' + esc(t("as_suggest")) + '</button>' +
    '</div>' +
  '</div>';
  var inp = $("#asInput");
  inp.addEventListener("keydown", function(ev){ if(ev.key === "Enter" && !ev.shiftKey){ ev.preventDefault(); asSend("chat"); } });
  $("#asAsk").addEventListener("click", function(){ asSend("chat"); });
  $("#asSug").addEventListener("click", function(){ asSend("feedback"); });
  if(!state.assist.loaded){
    state.assist.loaded = true;
    sb.from("chat_messages").select("role,content,provider").eq("profile_id", p.id).order("created_at", { ascending: true }).limit(50)
      .then(function(r){
        if(state.profile && state.profile.id !== p.id) return;
        if(r.error) throw r.error;
        state.assist.msgs = (r.data || []).map(function(x){ return { role: x.role, text: x.content, src: x.provider || "" }; });
        paintChat();
      }).catch(function(){ state.assist.loaded = false; });
  }
}
function asMsgHtml(){
  var msgs = (state.assist && state.assist.msgs) || [];
  if(!msgs.length) return '<div class="empty"><p>' + esc(t("as_empty")) + '</p></div>';
  return msgs.map(function(x){
    var cls = x.role === "user" ? "as-u" : "as-a";
    return '<div class="as-msg ' + cls + '">' + esc(x.text) +
      (x.role === "assistant" && x.src ? '<div class="as-src">' + esc(x.src) + '</div>' : '') + '</div>';
  }).join("");
}
function paintChat(){
  var box = $("#asMsgs"); if(!box) return;
  box.innerHTML = asMsgHtml();
  box.scrollTop = box.scrollHeight;
}
function asSend(mode){
  var p = state.profile, inp = $("#asInput");
  var text = (inp && inp.value || "").trim();
  if(!text || state.assist.busy) return;
  state.assist.busy = true;
  inp.value = "";
  var bA = $("#asAsk"), bS = $("#asSug"); if(bA) bA.disabled = true; if(bS) bS.disabled = true;
  state.assist.msgs.push({ role: "user", text: text });
  state.assist.msgs.push({ role: "assistant", text: "…", pending: true });
  paintChat();
  sb.functions.invoke("assist", { body: { profile_id: p.id, message: text, mode: mode } }).then(function(r){
    if(state.profile && state.profile.id !== p.id) return; /* perfil trocou no meio — descarta */
    var d = r.data || {};
    var last = state.assist.msgs[state.assist.msgs.length - 1];
    if(last && last.pending){
      if(d.ok){
        last.text = d.text || "";
        last.src = d.provider ? d.provider + (d.sources && d.sources.length ? " · " + d.sources.join("+") : "") : "";
        delete last.pending;
      } else { last.text = t("as_err"); last.err = true; delete last.pending; }
    }
    paintChat();
  }).catch(function(){
    if(state.profile && state.profile.id !== p.id) return;
    var last = state.assist.msgs[state.assist.msgs.length - 1];
    if(last && last.pending){ last.text = t("as_err"); last.err = true; delete last.pending; }
    paintChat();
  }).then(function(){
    state.assist.busy = false;
    var a = $("#asAsk"), s = $("#asSug"); if(a) a.disabled = false; if(s) s.disabled = false;
    if($("#asInput")) $("#asInput").focus();
  });
}

/* ---------- B5: Studio (só admin) — clientes + criação de contas ---------- */
function renderStudio(m){
  if(state.role !== "admin"){ setNav("pulse"); return; }
  setCrumb(t("st_title"));
  head(m, t("st_title"), t("st_sub"));
  m.innerHTML +=
  '<div class="card rv" id="stList"><div class="spin" role="status">' + esc(t("loading")) + '</div></div>' +
  '<div class="grid2 mt-md">' +
    '<div class="card rv"><p class="eyebrow">' + esc(t("st_new_client")) + '</p><p class="sub">' + esc(t("st_client_d")) + '</p>' +
    '<form id="stClientForm">' +
      '<div class="grid2">' +
        '<div class="field"><label for="ncName">' + esc(t("set_company")) + '</label><input id="ncName" required></div>' +
        '<div class="field"><label for="ncKind">' + esc(t("set_kind")) + '</label><select id="ncKind">' +
          '<option value="company">' + esc(t("set_company")) + '</option><option value="person">' + esc(t("set_person")) + '</option></select></div>' +
      '</div>' +
      '<div class="field"><label for="ncLocale">' + esc(t("set_locale")) + '</label><select id="ncLocale">' +
        '<option value="en-US">' + esc(t("set_locale_en")) + '</option><option value="pt-BR">' + esc(t("set_locale_pt")) + '</option>' +
      '</select><p class="hint">' + esc(t("set_locale_h")) + '</p></div>' +
      '<div class="field"><label for="ncWeb">' + esc(t("set_web")) + '</label><input id="ncWeb" type="url" placeholder="https://"></div>' +
      '<div class="field"><label for="ncKw">' + esc(t("set_kw")) + '</label><input id="ncKw"><p class="hint">' + esc(t("set_kw_h")) + '</p></div>' +
      '<div class="field"><label for="ncComp">' + esc(t("set_comp")) + '</label><input id="ncComp"><p class="hint">' + esc(t("set_comp_h")) + '</p></div>' +
      '<p class="eyebrow ey-gap">' + esc(t("st_contact")) + '</p>' +
      '<div class="field"><label for="ncCName">' + esc(t("st_contact")) + '</label><input id="ncCName" required></div>' +
      '<div class="grid2">' +
        '<div class="field"><label for="ncCEmail">' + esc(t("st_email")) + '</label><input id="ncCEmail" type="email" required></div>' +
        '<div class="field"><label for="ncCPw">' + esc(t("st_pw")) + '</label><input id="ncCPw" type="password" required><p class="hint">' + esc(t("st_pw_h")) + '</p></div>' +
      '</div>' +
      '<button class="btn btn-hl" type="submit">' + esc(t("st_create")) + '</button>' +
    '</form></div>' +
    '<div class="card rv"><p class="eyebrow">' + esc(t("st_new_admin")) + '</p><p class="sub">' + esc(t("st_admin_d")) + '</p>' +
    '<form id="stAdminForm">' +
      '<div class="field"><label for="naName">' + esc(t("st_contact")) + '</label><input id="naName" required></div>' +
      '<div class="field"><label for="naEmail">' + esc(t("st_email")) + '</label><input id="naEmail" type="email" required></div>' +
      '<div class="field"><label for="naPw">' + esc(t("st_pw")) + '</label><input id="naPw" type="password" required><p class="hint">' + esc(t("st_pw_h")) + '</p></div>' +
      '<div class="field"><label for="naCode">' + esc(t("st_code")) + '</label><input id="naCode" required></div>' +
      '<button class="btn" type="submit">' + esc(t("st_create_admin")) + '</button>' +
    '</form></div>' +
  '</div>' +
  '<div class="card rv mt-md"><p class="eyebrow">' + esc(t("st_fb")) + '</p><p class="sub">' + esc(t("st_fb_d")) + '</p>' +
    '<div id="stFbList"><div class="spin" role="status">' + esc(t("loading")) + '</div></div>' +
  '</div>';

  function createAccount(body, form, okKey){
    var btn = form.querySelector("button[type=submit]"); btn.disabled = true;
    sb.functions.invoke("create-account", { body: body }).then(function(r){
      if(r.data && r.data.ok){
        toast(t(okKey));
        form.reset();
        loadProfiles();
        loadStudioData();
        return;
      }
      var k = (r.data && r.data.error === "email already in use") ? "st_err_email"
            : (r.data && r.data.error === "invalid access code") ? "st_err_code" : "err_generic";
      toast(t(k));
      btn.disabled = false;
    }).catch(function(){ toast(t("err_generic")); btn.disabled = false; });
  }
  var csv = function(s){ return s.split(",").map(function(x){ return x.trim(); }).filter(Boolean); };
  $("#stClientForm").addEventListener("submit", function(ev){
    ev.preventDefault();
    createAccount({
      role: "client",
      name: $("#ncCName").value.trim(), email: $("#ncCEmail").value.trim(), password: $("#ncCPw").value,
      profile: { name: $("#ncName").value.trim(), kind: $("#ncKind").value, news_locale: $("#ncLocale").value, website: $("#ncWeb").value.trim(),
                 keywords: csv($("#ncKw").value), competitors: csv($("#ncComp").value) }
    }, ev.target, "st_done_client");
  });
  $("#stAdminForm").addEventListener("submit", function(ev){
    ev.preventDefault();
    createAccount({
      role: "admin", name: $("#naName").value.trim(), email: $("#naEmail").value.trim(),
      password: $("#naPw").value, code: $("#naCode").value
    }, ev.target, "st_done_admin");
  });
  loadStudioData();
  loadStudioFeedback();
}
function loadStudioFeedback(){
  var box = $("#stFbList"); if(!box) return;
  sb.from("feedback").select("id,category,structured,raw,status,created_at,profiles(name)").order("created_at", { ascending: false }).limit(30)
    .then(function(r){
      if(r.error) throw r.error;
      var list = r.data || [];
      if(!list.length){ box.innerHTML = '<div class="empty"><p>' + esc(t("st_fb_empty")) + '</p></div>'; return; }
      box.innerHTML = list.map(function(f){
        var s = f.structured || {};
        var sum = s.summary || (f.raw || "").slice(0, 140);
        var opts = ["new","reviewed","done","ignored"].map(function(st){
          return '<option value="' + st + '"' + (f.status === st ? " selected" : "") + '>' + esc(t("st_fb_" + st)) + '</option>';
        }).join("");
        return '<div class="feed-row">' +
          '<span class="f-when">' + esc(fmtDate(f.created_at)) + '</span>' +
          '<div class="f-body"><a class="f-title" href="javascript:void(0)">' + esc(sum) + '</a>' +
          '<span class="f-dom">' + esc(f.profiles && f.profiles.name ? f.profiles.name : "?") + (s.priority ? ' · ' + esc(t("st_fb_prio")) + ' ' + s.priority : "") + '</span></div>' +
          '<span class="f-tags"><span class="b b-src">' + esc(t("fb_" + (f.category || "other"))) + '</span>' +
          '<select class="f-status fs-gap" data-id="' + f.id + '">' + opts + '</select></span></div>';
      }).join("");
      Array.prototype.forEach.call(box.querySelectorAll(".f-status"), function(sel){
        sel.addEventListener("change", function(ev){
          ev.stopPropagation();
          sb.from("feedback").update({ status: sel.value }).eq("id", sel.dataset.id)
            .then(function(r){ if(r.error) throw r.error; toast(t("set_saved")); })
            .catch(function(){ toast(t("err_generic")); });
        });
      });
    }).catch(function(){ box.innerHTML = '<div class="empty"><p>' + esc(t("err_generic")) + '</p></div>'; });
}
function loadStudioData(){
  var box = $("#stList"); if(!box) return;
  var pids = state.profiles.map(function(p){ return p.id; });
  if(!pids.length){
    box.innerHTML = '<h3>' + esc(t("st_no_clients")) + '</h3><p>' + esc(t("st_no_clients_d")) + '</p>';
    return;
  }
  Promise.all([
    sb.from("nbi_snapshots").select("profile_id,nbi,created_at").in("profile_id", pids).order("created_at", { ascending: false }).limit(200),
    sb.from("scan_runs").select("profile_id,created_at").in("profile_id", pids).order("created_at", { ascending: false }).limit(40)
  ]).then(function(rs){
    var lastNbi = {}, lastRun = {};
    (rs[0].data || []).forEach(function(x){ if(lastNbi[x.profile_id] == null) lastNbi[x.profile_id] = x.nbi; });
    (rs[1].data || []).forEach(function(x){ if(!lastRun[x.profile_id]) lastRun[x.profile_id] = x.created_at; });
    box.innerHTML =
    '<div class="tbl"><table><thead><tr><th>' + esc(t("st_clients")) + '</th><th>' + esc(t("st_nbi")) + '</th><th>' + esc(t("st_last")) + '</th><th></th></tr></thead><tbody>' +
    state.profiles.map(function(p){
      return '<tr><td><b>' + esc(p.name) + '</b> <span class="run-sub">· ' + esc(fmtDate(p.created_at)) + '</span></td>' +
        '<td>' + (lastNbi[p.id] != null ? lastNbi[p.id] : "—") + '</td>' +
        '<td>' + (lastRun[p.id] ? fmtDate(lastRun[p.id]) : "—") + '</td>' +
        '<td><button class="btn st-open" data-pid="' + p.id + '" type="button">' + esc(t("st_open")) + ' →</button></td></tr>';
    }).join("") +
    '</tbody></table></div>';
    Array.prototype.forEach.call(box.querySelectorAll(".st-open"), function(b){
      b.addEventListener("click", function(){
        var p = state.profiles.filter(function(x){ return x.id === b.dataset.pid; })[0];
        if(p){ setProfile(p); setNav("pulse"); }
      });
    });
  }).catch(function(){ box.innerHTML = ""; });
}

/* ---------- nav ---------- */
function setNav(view){
  state.view = view;
  Array.prototype.forEach.call(document.querySelectorAll("#sideNav button"), function(x){ x.classList.toggle("on", x.dataset.view === view); });
  render(view);
  var c = $("#main"); if(c) c.focus({ preventScroll: true });
}
Array.prototype.forEach.call(document.querySelectorAll("#sideNav button"), function(b){
  b.addEventListener("click", function(){ setNav(b.dataset.view); });
});
$("#pfSelect").addEventListener("change", function(ev){
  var p = state.profiles.filter(function(x){ return x.id === ev.target.value; })[0];
  if(p) setProfile(p);
});

/* ---------- boot ---------- */
document.documentElement.lang = LANG;
buildLang($("#langLogin"));
buildLang($("#langTop"));
applyLang();
if(window.Chart){
  Chart.defaults.font.family = "'JetBrains Mono', ui-monospace, monospace";
  Chart.defaults.font.size = 11;
  Chart.defaults.color = cssVar("--g3");
  Chart.defaults.borderColor = cssVar("--line");
}
window.__notedRecolor = function(){ if(window.Chart){ Chart.defaults.color = cssVar("--g3"); Chart.defaults.borderColor = cssVar("--line"); } if(state.profile && !$("#app").classList.contains("hidden")) render(state.view); };
if(!sb || SB_URL.indexOf("REPLACE_") === 0){
  $("#loginErr").textContent = "Portal não configurado ainda.";
  return;
}
sb.auth.getSession().then(function(r){
  if(r.data && r.data.session){
    state.user = r.data.session.user;
    showApp();
  } else showLogin();
});
sb.auth.onAuthStateChange(function(evt){
  if(evt === "SIGNED_OUT"){ showLogin(); }
});
})();
