(function(){
  // 全站站内导航统一交给 Vue Router（SPA 无刷新切换）。
  // 之前的实现会拦截所有 /me 之外的站内链接并 location.assign 整页刷新，
  // 导致点击导航时 200-300ms 空白帧、并重复请求 /api/v1/public/config 等接口。
  // 现在放开：站内同源链接、pushState/replaceState 一律不拦截。
  // 只保留对“带 modifier / 新窗口 / 下载 / 外链 / 非 http 协议 / 锚点”的原生行为放行。
  document.addEventListener("click", function(e){
    if (e.defaultPrevented) return;
    var a = e.target.closest("a"); if (!a) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button === 1) return;
    if (a.target && a.target !== "_self") return;
    if (a.hasAttribute("download")) return;
    var href = a.getAttribute("href"); if (!href) return;
    if (href.charAt(0) === "#") return;
    if (href.indexOf("javascript:") === 0 || href.indexOf("mailto:") === 0 || href.indexOf("tel:") === 0) return;
    try {
      var u = new URL(a.href, location.href);
      if (u.origin !== location.origin) return;
    } catch (err) {}
    // 同源站内链接：不 preventDefault、不 assign —— 交给事件冒泡里的 Vue Router <a> 处理器完成无刷新跳转。
  }, false);
})();

(function(){
  var last=document.documentElement.lang;
  new MutationObserver(function(){
    var cur=document.documentElement.lang;
    if(!cur || cur===last) return;
    last=cur;
    try{ if(sessionStorage.getItem('ox_lang_reload')===cur) return; sessionStorage.setItem('ox_lang_reload',cur);}catch(e){}
    location.reload();
  }).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
})();
