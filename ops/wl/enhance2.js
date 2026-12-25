(function(){
  function oxL(){var l=(document.documentElement.lang||"").toLowerCase(); if(!l){try{l=(localStorage.getItem("locale")||"zh-cn").toLowerCase()}catch(e){l="zh-cn"}} return l;}
  function T(cn,tw,en){var l=oxL(); if(l.indexOf("zh")<0) return en; if(l.indexOf("tw")>=0||l.indexOf("hk")>=0||l.indexOf("hant")>=0) return tw; return cn;}
  function q(s,r){return (r||document).querySelector(s);}
  function qa(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s));}

  function heroSplit(){
    var hero = q("#ox-hero"); if (!hero) return;
    var inner = hero.firstElementChild; if (!inner || inner.dataset.oxSplit) return;
    inner.dataset.oxSplit = "1";
    var left = document.createElement("div");
    left.style.cssText = "flex:1 1 460px;min-width:280px";
    while (inner.firstChild) left.appendChild(inner.firstChild);
    inner.appendChild(left);
    var right = document.createElement("div");
    right.style.cssText = "flex:0 0 420px;max-width:100%;min-width:280px";
    right.innerHTML = '<div style="position:relative;border-radius:24px;background:radial-gradient(120% 110% at 70% 20%, #F3E2D2 0%, #FBF6EC 55%, #F7F3EA 100%);border:1px solid #E4DAC8;box-shadow:0 22px 50px -28px rgba(11,11,11,.28);padding:26px 22px 18px;overflow:hidden">'
      + '<div style="position:absolute;right:-60px;top:-70px;width:220px;height:220px;border-radius:50%;background:#B4633A1F"></div>'
      + '<div style="position:absolute;left:-40px;bottom:-60px;width:180px;height:180px;border-radius:50%;background:#0B0B0B0A"></div>'
      + '<div style="position:relative;height:300px">'
      + '<img src="/uploads/product/2026/12/2a3f36ab-f670-4e16-ad01-f61fda99aed4.png" alt="中国移动香港 SIM" style="position:absolute;left:4%;top:8px;width:56%;border-radius:16px;border:1px solid #E4DAC8;box-shadow:0 20px 40px -16px rgba(11,11,11,.35);transform:rotate(-5deg);background:#fff">'
      + '<img src="/uploads/product/2026/12/f0b3cf2e-fe44-4d1b-a066-187936ce593c.png" alt="CTExcel 中英欧洲卡" style="position:absolute;right:2%;top:78px;width:48%;border-radius:16px;border:1px solid #E4DAC8;box-shadow:0 18px 36px -14px rgba(11,11,11,.32);transform:rotate(4deg);background:#fff">'
      + '</div>'
      + '<div style="position:relative;display:flex;justify-content:space-between;margin-top:8px;font-size:12px;color:#6B6459"><span>0xSIM · Global Data SIM</span></div>'
      + '</div>';
    inner.appendChild(right);
    inner.style.cssText += "display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:36px;";
  }

  function decorateCards(){
    qa("main a[href^='/products/']").forEach(function(a){
      if (a.dataset.oxCard) return;
      if (a.offsetHeight < 120) return;
      var title = q("h3,h2", a); if (!title) return;
      a.dataset.oxCard="1";
      Array.prototype.slice.call(a.querySelectorAll("span")).forEach(function(sp){
        var t=(sp.textContent||"").trim();
        if (t==="Manual delivery"||t==="Guest purchase"||t==="手动发货"||t==="手动發貨"||t==="游客购买"||t==="遊客購買"){ sp.style.display="none"; }
      });
      var tags=document.createElement("div");
      tags.style.cssText="display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 0";
      [T("可充值续费","可儲值續費","Top-up & Renew"),T("长期使用","長期使用","Long-term Use"),T("可买流量包","可買流量包","Data Packs")].forEach(function(t){
        var s=document.createElement("span"); s.textContent=t;
        s.style.cssText="font-size:11px;padding:3px 8px;border:1px solid #DED6C7;border-radius:999px;color:#3A352C;background:#FFFDF8";
        tags.appendChild(s);
      });
      title.parentNode.insertBefore(tags, title.nextSibling);
    });
  }

  function run(){
    (function(){
      var nav = document.querySelector("header nav");
      if (!nav) return;
      var all = nav.querySelector("a[href='/products']");
      if (!all) return;
      var base = all.className.replace(/!bg-primary\/10|!text-primary|router-link-exact-active/g,"").replace(/\s+/g," ").trim();
      var act = "!bg-primary/10 !text-primary";
      var path = location.pathname;
      var ln=(document.documentElement.lang||"").toLowerCase(); var en=ln.indexOf("zh")<0, tw=(ln.indexOf("tw")>=0||ln.indexOf("hk")>=0||ln.indexOf("hant")>=0);
      nav.querySelectorAll("#ox-home,#ox-guide,#ox-orders").forEach(function(e){ e.remove(); });
      var notice = nav.querySelector("a[href='/notice']"); if (notice) notice.style.display = "none";
      nav.querySelectorAll("a[href='/guest/orders']").forEach(function(a){ if (a.id !== "ox-orders") a.style.display = "none"; });
      // 去重：顶栏右侧图标区的「商品中心」(/products) 和左侧主导航的
      // 「全部商品」指向同一页，属于重复入口，因此隐藏。
      // 范围只限 header 右侧图标区（header > div），不影响页脚与移动端抽屉。
      //
      // 游客查单入口（/guest/orders）不在这里隐藏：
      // 它是顶栏右侧图标入口，位于 nav 之外，不会被 nav 的 max-[900px]:hidden 隐藏，
      // 是宽度 ≤ 900px 时唯一仍然可见的查单入口。隐藏它会导致窄屏下无法查单。
      var header = document.querySelector("header");
      if (header) {
        var iconZone = null;
        header.querySelectorAll("div").forEach(function(d){
          if (!d.className || typeof d.className !== "string") return;
          if (d.className.indexOf("ml-auto") < 0) return;
          if (iconZone) return;
          iconZone = d;
        });
        if (iconZone) {
          iconZone.querySelectorAll("a[href='/products']").forEach(function(a){
            if (a.id === "ox-orders") return;
            a.style.display = "none";
          });
          // 图标入口可能被其他逻辑隐藏过，这里显式恢复，保证 ≤ 900px 时仍可见。
          iconZone.querySelectorAll("a[href='/guest/orders']").forEach(function(a){
            if (a.id === "ox-orders") return;
            a.style.removeProperty("display");
          });
        }
      }
      var h = document.createElement("a"); h.id="ox-home"; h.href="/"; h.textContent = en ? "Home" : (tw ? "首頁" : "首页");
      h.className = base + (path==="/" ? " "+act : "");
      var o = document.createElement("a"); o.id="ox-orders"; o.href="/guest/orders"; o.textContent = en ? "Order Lookup" : (tw ? "訂單查詢" : "订单查询");
      o.className = base + (path==="/guest/orders" ? " "+act : "");
      // 动态创建的链接不在 Vue Router 的 <router-link> 管理下（没有自己的点击处理器）。
      // 注意：不能自己 pushState({}) —— Vue Router 在 history.state 里存 {back,current,forward,position,scroll}，
      // 覆盖成空对象会让它下一次 push 写出 "https://域名undefined/" 并整页跳走。
      // 正确做法：调用 Vue Router 实例的 push（通过 #app.__vue_app__ 取），保留路由内部状态；
      // 取不到 router 时退回原生 <a> 导航（整页跳转，但不会坏）。
      function router(){
        try { return document.querySelector('#app').__vue_app__.config.globalProperties.$router; } catch (e) { return null; }
      }
      function go(ev, href){
        var r = router();
        if (!r) return; // 原生跳转
        ev.preventDefault(); ev.stopPropagation();
        r.push(href).catch(function(){});
      }
      h.addEventListener("click", function(ev){ go(ev, "/"); });
      o.addEventListener("click", function(ev){ go(ev, "/guest/orders"); });
      nav.insertBefore(h, all);
      all.parentNode.insertBefore(o, all.nextSibling);
    })();
    qa("footer a[href^='https://t.me/']").forEach(function(a){
      if (a.dataset.oxBtn) return; a.dataset.oxBtn="1";
      a.style.cssText="";
    });
  }
  heroSplit(); run(); setTimeout(run,700); setTimeout(run,1800); setTimeout(run,3500);
  // SPA 同路径搜索/翻页后，新商品卡也要补上标签
  var dt=null;
  new MutationObserver(function(){ clearTimeout(dt); dt=setTimeout(decorateCards, 150); }).observe(document.body,{childList:true,subtree:true});
  setTimeout(decorateCards, 600);


  // 语言切换：注入的标签文案在注入时求值，切换后需重算
  window.addEventListener("ox:locale", function(){
    try{
      var tagged=document.querySelectorAll("[data-ox-tag]");
      Array.prototype.slice.call(tagged).forEach(function(x){ x.removeAttribute("data-ox-tag"); x.remove(); });
    }catch(e){}
    setTimeout(function(){ try{ decorateCards(); }catch(e){} }, 40);
    setTimeout(function(){ try{ decorateCards(); }catch(e){} }, 350);
  });
})();
