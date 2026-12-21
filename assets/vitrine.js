/* ============================================================
   NOTED — vitrine 2.0 · comportamento
   mont-fort language: reveal por palavra, chapters nav c/
   progresso por seção, cursor custom, coverflow 3D, hero 3D
   (three.js, fallback CSS). Zero libs além do three (CDN).
   ============================================================ */
(function(){
"use strict";
var LANG = (new URLSearchParams(location.search).get("lang")) || localStorage.getItem("noted-lang") || "en";
if(!I18N[LANG]) LANG = "en";
function t(k){ return (I18N[LANG] && I18N[LANG][k] !== undefined) ? I18N[LANG][k] : I18N.en[k]; }
var REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
function $(s, c){ return (c || document).querySelector(s); }
function clamp(v, a, b){ return Math.max(a, Math.min(b, v)); }
function fmt(n){ return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "."); }

/* ---------------- estilos dinâmicos via CSSOM (inline style = bloqueado pela CSP) ---------------- */
function wireInlineStyles(){
  document.querySelectorAll(".bar[data-v]").forEach(function(b){
    b.style.setProperty("--v", b.getAttribute("data-v") + "%");
  });
  var groups = {};
  document.querySelectorAll(".rv").forEach(function(el){
    var p = el.parentElement; if(!p) return;
    (groups[p] = groups[p] || []).push(el);
  });
  Object.keys(groups).forEach(function(k){
    groups[k].forEach(function(el, i){ el.style.setProperty("--i", String(Math.min(i, 12))); });
  });
}

/* ---------------- i18n ---------------- */
function applyI18n(){
  document.documentElement.lang = LANG;
  if(I18N[LANG].doc_title) document.title = I18N[LANG].doc_title;
  if(I18N[LANG].doc_desc){
    var md = document.querySelector('meta[name="description"]');
    if(md) md.setAttribute("content", I18N[LANG].doc_desc);
  }
  wireInlineStyles();
  document.querySelectorAll("[data-i18n]").forEach(function(el){
    var k = el.getAttribute("data-i18n");
    if(I18N[LANG][k] !== undefined) el.innerHTML = I18N[LANG][k];
  });
  document.querySelectorAll("[data-i18n-ph]").forEach(function(el){
    var k = el.getAttribute("data-i18n-ph");
    if(I18N[LANG][k] !== undefined) el.setAttribute("alt", I18N[LANG][k]);
  });
  prepReveals();
  startReveals();
  startCounters();
  paintLangHd();
}

/* ---------------- reveal (palavra a palavra, stagger) ---------------- */
function splitWords(root){
  var i = 0;
  (function walk(node){
    Array.prototype.slice.call(node.childNodes).forEach(function(child){
      if(child.nodeType === 3){
        var parts = child.textContent.split(/(\s+)/);
        var frag = document.createDocumentFragment();
        parts.forEach(function(part){
          if(part === "") return;
          if(/^\s+$/.test(part)) frag.appendChild(document.createTextNode(part));
          else{
            var w = document.createElement("span");
            w.className = "w";
            w.style.setProperty("--i", i++);
            w.textContent = part;
            frag.appendChild(w);
          }
        });
        node.replaceChild(frag, child);
      } else if(child.nodeType === 1) walk(child);
    });
  })(root);
}
function prepReveals(){
  document.querySelectorAll("[data-reveal]").forEach(function(el){
    el.classList.remove("in");
    splitWords(el);
  });
  document.querySelectorAll(".rv").forEach(function(el){ el.classList.remove("in"); });
}
var ioReveal = null;
function startReveals(){
  if(ioReveal) ioReveal.disconnect();
  ioReveal = new IntersectionObserver(function(ens){
    ens.forEach(function(en){
      if(en.isIntersecting){ en.target.classList.add("in"); ioReveal.unobserve(en.target); }
    });
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.05 });
  document.querySelectorAll("[data-reveal], .rv").forEach(function(el){ ioReveal.observe(el); });
}

/* ---------------- contadores ---------------- */
var countDone = null;
function startCounters(){
  if(!countDone) countDone = new WeakSet();
  document.querySelectorAll("[data-count]").forEach(function(el){
    if(countDone.has(el)) return;
    var target = parseInt(el.getAttribute("data-count"), 10) || 0;
    if(REDUCED){ el.textContent = fmt(target); countDone.add(el); return; }
    var io = new IntersectionObserver(function(ens){
      if(!ens[0].isIntersecting) return;
      io.disconnect();
      countDone.add(el);
      var t0 = performance.now(), dur = 1300;
      function step(now){
        var p = clamp((now - t0) / dur, 0, 1);
        var e = 1 - Math.pow(1 - p, 3); /* easeOutCubic */
        el.textContent = fmt(Math.round(target * e));
        if(p < 1) requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    }, { threshold: 0.4 });
    io.observe(el);
  });
}

/* ---------------- header ---------------- */
var hd = $("#hd");
function onScrollBase(){
  if(hd) hd.classList.toggle("scrolled", window.scrollY > 40);
}
window.addEventListener("scroll", onScrollBase, { passive: true });
onScrollBase();

/* ---------------- chapters nav ---------------- */
var chapSecs = Array.prototype.slice.call(document.querySelectorAll("section[data-chapter]"));
var chapNav = $("#chapters");
function buildChapters(){
  if(!chapNav || chapSecs.length === 0) return;
  chapNav.innerHTML = "";
  chapSecs.forEach(function(s){
    var b = document.createElement("button");
    b.type = "button";
    b.setAttribute("aria-label", s.dataset.chapLabel || s.id);
    b.innerHTML = '<span class="cl">' + escHtml(s.dataset.chapLabel || "") + '</span><span class="cd"></span><span class="cb"><i></i></span>';
    b.addEventListener("click", function(){ s.scrollIntoView({ behavior: REDUCED ? "auto" : "smooth" }); });
    s._chapBtn = b;
    chapNav.appendChild(b);
  });
}
function escHtml(s){ return String(s).replace(/[&<>]/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;"}[c]; }); }
var ticking = false;
function onScrollChap(){
  if(ticking) return;
  ticking = true;
  requestAnimationFrame(function(){
    ticking = false;
    var vh = window.innerHeight;
    var mid = vh * 0.5;
    var active = null;
    chapSecs.forEach(function(s){
      var r = s.getBoundingClientRect();
      var p = clamp((mid - r.top) / Math.max(r.height, 1), 0, 1);
      var bar = s._chapBtn && s._chapBtn.querySelector(".cb i");
      if(bar) bar.style.transform = "scaleY(" + p.toFixed(3) + ")";
      if(r.top <= mid && r.bottom > mid) active = s;
    });
    chapSecs.forEach(function(s){
      if(s._chapBtn) s._chapBtn.classList.toggle("on", s === active);
    });
    if(chapNav) chapNav.classList.toggle("dark", !!(active && active.classList.contains("ch-dark")));
  });
}
window.addEventListener("scroll", onScrollChap, { passive: true });

/* ---------------- custom cursor ---------------- */
function initCursor(){
  if(!window.matchMedia("(pointer:fine)").matches || REDUCED) return;
  var cur = $("#cur");
  if(!cur) return;
  var cx = window.innerWidth / 2, cy = window.innerHeight / 2, tx = cx, ty = cy;
  window.addEventListener("mousemove", function(e){ tx = e.clientX; ty = e.clientY; }, { passive: true });
  document.addEventListener("mouseover", function(e){
    cur.classList.toggle("ring", !!(e.target.closest && e.target.closest("a,button,summary,.flow-item")));
  });
  (function loop(){
    cx += (tx - cx) * 0.22;
    cy += (ty - cy) * 0.22;
    cur.style.transform = "translate(" + cx.toFixed(1) + "px," + cy.toFixed(1) + "px) translate(-50%,-50%)";
    requestAnimationFrame(loop);
  })();
}

/* ---------------- coverflow 3D ---------------- */
function initFlow(){
  var flow = $("#flow");
  if(!flow) return;
  var items = Array.prototype.slice.call(flow.querySelectorAll(".flow-item"));
  var center = 0;
  function layout(){
    items.forEach(function(el, i){
      var off = i - center;
      var ax = Math.abs(off);
      el.style.transform = "translate(-50%,-50%) translateX(" + (off * 34) + "%) translateZ(" + (-ax * 260) + "px) rotateY(" + (-off * 22) + "deg) scale(" + (1 - ax * 0.06) + ")";
      el.style.opacity = ax > 2 ? 0 : (1 - ax * 0.22);
      el.style.filter = ax > 0 ? "blur(" + (ax * 1.3).toFixed(1) + "px)" : "none";
      el.style.zIndex = String(10 - ax);
      el.style.pointerEvents = ax === 0 ? "auto" : "none";
    });
  }
  function go(d){
    center = clamp(center + d, 0, items.length - 1);
    layout();
  }
  var prev = $("#flowPrev"), next = $("#flowNext");
  if(prev) prev.addEventListener("click", function(){ go(-1); });
  if(next) next.addEventListener("click", function(){ go(1); });
  var sx = null;
  flow.addEventListener("pointerdown", function(e){ sx = e.clientX; });
  window.addEventListener("pointerup", function(e){
    if(sx === null) return;
    var dx = e.clientX - sx;
    sx = null;
    if(dx > 70) go(-1);
    else if(dx < -70) go(1);
  });
  layout();
}

/* ---------------- hero 3D (radar) ---------------- */
var heroRecolor = null;
window.__notedRecolor = function(){ if(heroRecolor) heroRecolor(); };
function cssHex(n){
  var c = (getComputedStyle(document.documentElement).getPropertyValue(n) || "").trim();
  if(c.charAt(0) === "#") return parseInt(c.slice(1), 16);
  var m = c.match(/\d+/g);
  return m ? ((parseInt(m[0]) << 16) | (parseInt(m[1]) << 8) | parseInt(m[2])) : 0x888888;
}
function initHero(){
  var hero = $(".hero"), gl = $("#gl");
  if(!hero || !gl) return;
  if(REDUCED){ hero.classList.add("no-gl"); return; }
  import("https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js").then(function(THREE){
    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: gl, alpha: true, antialias: true });
    } catch(e){ hero.classList.add("no-gl"); return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    camera.position.set(0, 1.4, 6.4);
    var group = new THREE.Group();
    group.rotation.x = 0.42;
    scene.add(group);
    /* anéis (wireframe) */
    var i, a, t;
    var ringMats = [];
    [1.1, 1.8, 2.5, 3.2].forEach(function(r, idx){
      var pts = [];
      for(var s2 = 0; s2 <= 64; s2++){
        t = s2 / 64 * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(t) * r, 0, Math.sin(t) * r));
      }
      var g = new THREE.BufferGeometry().setFromPoints(pts);
      var mat = new THREE.LineBasicMaterial({ color: cssHex("--steel"), transparent: true, opacity: 0.62 - idx * 0.1 });
      ringMats.push(mat);
      group.add(new THREE.Line(g, mat));
    });
    /* pontos (menções) */
    var N = 140, pos = new Float32Array(N * 3), seeds = [];
    for(i = 0; i < N; i++){
      var rad = 1.1 + Math.random() * 2.1;
      var an = Math.random() * Math.PI * 2;
      seeds.push({ bob: Math.random() * 6.28, h: (Math.random() - 0.5) * 0.3 });
      pos[i * 3] = Math.cos(an) * rad;
      pos[i * 3 + 1] = 0;
      pos[i * 3 + 2] = Math.sin(an) * rad;
    }
    var pg = new THREE.BufferGeometry();
    pg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    var pointMat = new THREE.PointsMaterial({ color: cssHex("--brand"), size: 0.045, transparent: true, opacity: 0.8 });
    var points = new THREE.Points(pg, pointMat);
    group.add(points);
    /* sweep */
    var sw = new THREE.Group();
    var lg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(3.2, 0, 0)]);
    var sweepMat = new THREE.LineBasicMaterial({ color: cssHex("--brand"), transparent: true, opacity: 0.8 });
    sw.add(new THREE.Line(lg, sweepMat));
    var dotMat = new THREE.MeshBasicMaterial({ color: cssHex("--accent") });
    var dot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 12), dotMat);
    dot.position.set(3.2, 0, 0);
    sw.add(dot);
    group.add(sw);
    /* núcleo pulsante */
    var coreMat = new THREE.MeshBasicMaterial({ color: cssHex("--brand") });
    var core = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 16), coreMat);
    group.add(core);
    heroRecolor = function(){
      ringMats.forEach(function(mm){ mm.color.setHex(cssHex("--steel")); });
      pointMat.color.setHex(cssHex("--brand"));
      sweepMat.color.setHex(cssHex("--brand"));
      dotMat.color.setHex(cssHex("--accent"));
      coreMat.color.setHex(cssHex("--brand"));
    };
    function resize(){
      var w = gl.clientWidth, h = gl.clientHeight;
      if(w && (gl.width !== w || gl.height !== h)){
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      }
    }
    resize();
    var running = true;
    new IntersectionObserver(function(ens){
      var was = running;
      running = ens[0].isIntersecting;
      if(running && !was) requestAnimationFrame(tick);
    }, { threshold: 0 }).observe(hero);
    var t0 = performance.now();
    function tick(){
      if(!running) return;
      resize();
      var s = (performance.now() - t0) / 1000;
      var p = clamp(window.scrollY / (hero.offsetHeight * 0.9), 0, 1);
      group.rotation.y = s * 0.12 + p * 1.4;
      camera.position.y = 1.4 - p * 1.6;
      camera.position.z = 6.4 - p * 0.8;
      camera.lookAt(0, -p * 0.4, 0);
      sw.rotation.y = s * 0.9;
      core.scale.setScalar(1 + Math.sin(s * 2.2) * 0.18);
      var arr = pg.attributes.position.array;
      for(var j = 0; j < N; j++){
        arr[j * 3 + 1] = Math.sin(s * 0.8 + seeds[j].bob) * 0.08 + seeds[j].h * 0.3;
      }
      pg.attributes.position.needsUpdate = true;
      gl.style.opacity = String(0.95 - p * 0.6);
      renderer.render(scene, camera);
      requestAnimationFrame(tick);
    }
    tick();
    window.addEventListener("resize", resize);
  }).catch(function(){ hero.classList.add("no-gl"); });
}

/* ---------------- seletor de idioma ---------------- */
function paintLangHd(){
  var box = $("#langHd");
  if(!box) return;
  box.innerHTML = "";
  ["en", "pt", "es"].forEach(function(l){
    var b = document.createElement("button");
    b.type = "button";
    b.textContent = l.toUpperCase();
    b.className = l === LANG ? "on" : "";
    b.setAttribute("aria-label", l);
    b.addEventListener("click", function(){
      if(l === LANG) return;
      LANG = l;
      localStorage.setItem("noted-lang", l);
      applyI18n();
    });
    box.appendChild(b);
  });
}

/* ---------------- boot ---------------- */
applyI18n();
buildChapters();
onScrollChap();
initCursor();
initFlow();
initHero();
})();
