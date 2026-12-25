(function(){
  if (window.__OX_MERGE_READY__) return;
  window.__OX_MERGE_READY__ = true;
  function oxL(){var l=(document.documentElement.lang||"").toLowerCase(); if(!l){try{l=(localStorage.getItem("locale")||"zh-cn").toLowerCase()}catch(e){l="zh-cn"}} return l;}
  function T(cn,tw,en){var l=oxL(); if(l.indexOf("zh")<0) return en; if(l.indexOf("tw")>=0||l.indexOf("hk")>=0||l.indexOf("hant")>=0) return tw; return cn;}
  function isCheckout(){ return location.pathname === "/checkout"; }
  var SHARED = /收件人|收貨|收货|手机|手機|地址|备注|備註|Recipient|phone|address|note/i;
  function blocks(){
    var h2s = Array.prototype.slice.call(document.querySelectorAll("h2"));
    var card = h2s.map(function(h){ return h.closest("div.rounded-2xl"); }).filter(Boolean)[0];
    if (!card) return [];
    return Array.prototype.slice.call(card.querySelectorAll("div.space-y-5 > div.rounded-2xl, div.space-y-5 > div[class*='rounded-2xl']"));
  }
  function fieldWraps(block){
    return Array.prototype.slice.call(block.querySelectorAll(":scope > div.grid > div, :scope div.grid.grid-cols-1 > div"));
  }
  function labelOf(wrap){
    var lab = wrap.querySelector("label");
    return ((lab && lab.textContent) || "").replace(/\*/g, "").trim();
  }
  function isShared(wrap){
    return SHARED.test(labelOf(wrap));
  }
  function setNative(el, value){
    if (!el) return;
    var proto = Object.getPrototypeOf(el);
    var desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc && desc.set) desc.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", {bubbles:true}));
    el.dispatchEvent(new Event("change", {bubbles:true}));
  }
  function copyShared(src, dst){
    var srcFields = fieldWraps(src).filter(isShared);
    var dstFields = fieldWraps(dst).filter(isShared);
    srcFields.forEach(function(sw){
      var lab = labelOf(sw);
      var dw = dstFields.filter(function(x){ return labelOf(x) === lab; })[0];
      if (!dw) return;
      var sInputs = sw.querySelectorAll("input,textarea");
      var dInputs = dw.querySelectorAll("input,textarea");
      for (var i=0;i<Math.min(sInputs.length,dInputs.length);i++){
        if (dInputs[i].value !== sInputs[i].value) setNative(dInputs[i], sInputs[i].value);
      }
    });
  }
  function hideShared(block){
    fieldWraps(block).forEach(function(wrap){
      if (isShared(wrap)) wrap.style.display = "none";
    });
  }
  function uniqueVisible(block){
    return fieldWraps(block).some(function(wrap){
      return !isShared(wrap) && wrap.style.display !== "none";
    });
  }
  function run(){
    if (!isCheckout()) return;
    var bs = blocks();
    if (bs.length < 2) return;
    if (bs[0].dataset.oxMerged === "1") {
      for (var k=1;k<bs.length;k++) copyShared(bs[0], bs[k]);
      return;
    }
    bs[0].dataset.oxMerged = "1";
    // 只合并各商品共有的收货字段。美国卡的「卡片类型」等独有必填项必须保持可见，
    // 否则混合购物车会提示必填却找不到选项，提交按钮一直不可用。
    for (var i=1;i<bs.length;i++){
      hideShared(bs[i]);
      if (!uniqueVisible(bs[i])) bs[i].style.display = "none";
    }
    var hint = document.createElement("div");
    hint.id = "ox-merge-hint";
    hint.textContent = T("以上收货信息将用于本单全部商品","以上收貨資訊將用於本單全部商品","The shipping info above applies to all items in this order");
    hint.style.cssText = "font-size:12px;color:#6B6459;margin:-4px 0 10px";
    if (!document.getElementById("ox-merge-hint")) bs[0].parentNode.insertBefore(hint, bs[0]);
    bs[0].addEventListener("input", function(){ for (var j=1;j<bs.length;j++) copyShared(bs[0], bs[j]); });
    for (var j=1;j<bs.length;j++) copyShared(bs[0], bs[j]);
  }
  run(); setTimeout(run, 800); setTimeout(run, 2000); setTimeout(run, 3500);
  window.addEventListener("popstate", function(){ setTimeout(run, 120); });
  new MutationObserver(function(){ if (isCheckout()) setTimeout(run, 150); }).observe(document.body,{childList:true,subtree:true});
})();  new MutationObserver(function(){ if (isCheckout()) setTimeout(run, 150); }).observe(document.body,{childList:true,subtree:true});

  // 语言切换：收货信息提示等注入文案需按新语言重建
  window.addEventListener("ox:locale", function(){
    try{
      var h=document.querySelectorAll("[data-ox-merge-hint]");
      Array.prototype.slice.call(h).forEach(function(x){ x.remove(); });
    }catch(e){}
    setTimeout(function(){ try{ run(); }catch(e){} }, 40);
    setTimeout(function(){ try{ run(); }catch(e){} }, 350);
  });
})();
