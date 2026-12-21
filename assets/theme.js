/* NOTED — tema claro/escuro · sync no <head>, antes do 1o paint
   prioridade: escolha do usuario (localStorage "noted-theme") > prefers-color-scheme */
(function(){
  var K = "noted-theme";
  var root = document.documentElement;
  function stored(){
    try { var s = localStorage.getItem(K); return (s === "light" || s === "dark") ? s : null; } catch(e){ return null; }
  }
  function sys(){
    return (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
  }
  function apply(t, save){
    root.setAttribute("data-theme", t);
    if(save){ try { localStorage.setItem(K, t); } catch(e){} }
    var m = document.querySelector('meta[name="theme-color"]');
    if(m) m.setAttribute("content", t === "dark" ? "#141210" : "#F5F2EB");
  }
  apply(stored() || sys(), false);
  Array.prototype.forEach.call(document.querySelectorAll("[data-theme-toggle]"), function(b){
    b.setAttribute("aria-pressed", root.getAttribute("data-theme") === "dark" ? "true" : "false");
  });
  document.addEventListener("click", function(ev){
    var el = ev.target;
    var b = (el && el.closest) ? el.closest("[data-theme-toggle]") : null;
    if(!b) return;
    var t = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    apply(t, true);
    b.setAttribute("aria-pressed", t === "dark" ? "true" : "false");
    if(typeof window.__notedRecolor === "function") window.__notedRecolor();
  });
  if(window.matchMedia){
    try {
      window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function(e){
        if(!stored()) apply(e.matches ? "dark" : "light", false);
      });
    } catch(e){}
  }
})();
