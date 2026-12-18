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
function stagger(scope){
  var root = scope || document;
  /* --v / --i via CSSOM: atributo style="" é bloqueado pela CSP (sem unsafe-inline) */
  root.querySelectorAll(".bar[data-v]").forEach(function(b){
    b.style.setProperty("--v", b.getAttribute("data-v") + "%");
  });
  var groups = {};
  Array.prototype.forEach.call(root.querySelectorAll(".rv"), function(el){
    el.classList.remove("in");
    var p = el.parentElement; if(p) (groups[p] = groups[p] || []).push(el);
  });
  Object.keys(groups).forEach(function(k){
    groups[k].forEach(function(el, i){ el.style.setProperty("--i", String(Math.min(i, 12))); });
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

var state = { user:null, profiles:[], profile:null, reports:[], view:"overview", filter:"all", search:"", repAnswers:null, rankings:null };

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
  loadProfiles();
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
}
function loadAnswers(reportId){
  return sb.from("report_answers").select("*").eq("report_id", reportId).order("question_order", { ascending: true }).order("engine", { ascending: true });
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
    '<path d="' + d + '" fill="none" stroke="#C8FF00" stroke-width="2.5" />' +
    '<circle cx="' + lx + '" cy="' + ly + '" r="4" fill="#C8FF00" /></svg>';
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
  if(kind === "overview") renderOverview(m);
  else if(kind === "report") renderReport(m);
  else if(kind === "keywords") renderKeywords(m);
  else if(kind === "content") renderContent(m);
  else if(kind === "settings") renderSettings(m);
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
function renderReport(m){
  setCrumb(t("rep_title"));
  head(m, t("rep_title"));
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
  '</div><div id="ansList"></div>';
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
  fillAnswers(rep);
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
  document.body.style.overflow = "hidden";
}
function gmClose(){
  $("#gm").classList.remove("on");
  $("#gm").setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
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

/* ---------- nav ---------- */
Array.prototype.forEach.call(document.querySelectorAll("#sideNav button"), function(b){
  b.addEventListener("click", function(){
    state.view = b.dataset.view;
    Array.prototype.forEach.call(document.querySelectorAll("#sideNav button"), function(x){ x.classList.toggle("on", x === b); });
    render(state.view);
    var c = $("#main"); if(c) c.focus({ preventScroll: true });
  });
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
