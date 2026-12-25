(function(){
  if (window.__OX_MERGE_READY__) return;
  window.__OX_MERGE_READY__ = true;
  function oxL(){var l=(document.documentElement.lang||"").toLowerCase(); if(!l){try{l=(localStorage.getItem("locale")||"zh-cn").toLowerCase()}catch(e){l="zh-cn"}} return l;}
  function T(cn,tw,en){var l=oxL(); if(l.indexOf("zh")<0) return en; if(l.indexOf("tw")>=0||l.indexOf("hk")>=0||l.indexOf("hant")>=0) return tw; return cn;}
  function isCheckout(){ return location.pathname === "/checkout"; }
  function blocks(){
    // 收货表单卡片：包含多个 rounded-2xl.bg-secondary/60 的商品块
    var h2s = Array.prototype.slice.call(document.querySelectorAll("h2"));
    var card = h2s.map(function(h){ return h.closest("div.rounded-2xl"); }).filter(Boolean)[0];
    if (!card) return [];
    return Array.prototype.slice.call(card.querySelectorAll("div.space-y-5 > div.rounded-2xl, div.space-y-5 > div[class*='rounded-2xl']"));
  }
  function copy(src, dst){
    var s = src.querySelectorAll("input,textarea");
    var d = dst.querySelectorAll("input,textarea");
    for (var i=0;i<Math.min(s.length,d.length);i++){
      var v = s[i].value;
      var setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(d[i]), "value").set;
      setter.call(d[i], v);
      d[i].dispatchEvent(new Event("input", {bubbles:true}));
    }
  }
  function run(){
    if (!isCheckout()) return;
    var bs = blocks();
    if (bs.length < 2) return;
    if (bs[0].dataset.oxMerged === "1") return;
    bs[0].dataset.oxMerged = "1";
    for (var i=1;i<bs.length;i++){
      bs[i].style.display = "none";
    }
    // hint
    var hint = document.createElement("div");
    hint.textContent = T("以上收货信息将用于本单全部商品","以上收貨資訊將用於本單全部商品","The shipping info above applies to all items in this order");
    hint.style.cssText = "font-size:12px;color:#6B6459;margin:-4px 0 10px";
    bs[0].parentNode.insertBefore(hint, bs[0]);
    bs[0].addEventListener("input", function(){ for (var j=1;j<bs.length;j++) copy(bs[0], bs[j]); });
    copy(bs[0], bs[0]);
  }
  run(); setTimeout(run, 800); setTimeout(run, 2000); setTimeout(run, 3500);
  window.addEventListener("popstate", function(){ setTimeout(run, 120); });
  new MutationObserver(function(){ if (isCheckout()) setTimeout(run, 150); }).observe(document.body,{childList:true,subtree:true});
})();
