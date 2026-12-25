(function(){
  // 已知商品 slug → 文案配置；未登记的 slug 不注入任何自定义胶囊/教程/购买栏
  var OX_PRODUCTS = {
    'cmhk-ai-sim': {
      pills: [
        ['原生号码 · 非虚拟号','原生號碼 · 非虛擬號','Native Number · Not Virtual'],
        ['支持话费充 Gemini','支援話費充 Gemini','Google Gemini Top-up'],
        ['可充值续费','可儲值續費','Top-up & Renew'],
        ['可买流量包','可買流量包','Data Packs']
      ],
      guide: [
        ['收到实体卡后插入手机','收到實體卡後插入手機','Insert the physical SIM into your phone'],
        ['打开「数据漫游」开关','開啟「數據漫遊」開關','Turn on Data Roaming'],
        ['如无法上网，检查 APN 或联系客服','如無法上網，檢查 APN 或聯絡客服','If mobile data fails, check APN or contact support'],
        ['20GB 流量 365 天有效，用完即止','20GB 流量 365 天有效，用完即止','20GB data valid for 365 days, until used up']
      ]
    },
    'ctexcel-uk-europe': {
      pills: [
        ['免实名','免實名','No KYC'],
        ['可充值续费','可儲值續費','Top-up & Renew'],
        ['可买流量包','可買流量包','Data Packs'],
        ['30天有效期','30天有效期','30-Day Validity'],
        ['英国短信 200','英國簡訊 200','200 UK SMS'],
        ['英国通话 200','英國通話 200','200 UK Minutes']
      ],
      guide: [
        ['收到实体卡后插入手机','收到實體卡後插入手機','Insert the physical SIM into your phone'],
        ['打开「数据漫游」开关','開啟「數據漫遊」開關','Turn on Data Roaming'],
        ['如无法上网，检查 APN 或联系客服','如無法上網，檢查 APN 或聯絡客服','If mobile data fails, check APN or contact support'],
        ['30 天有效期，套餐流量用完即止','30 天有效期，套餐流量用完即止','30-day validity; plan data ends when used up']
      ]
    },
    'tmobile-us-sim': {
      pills: [
        ['原生 +1 号码 · 非虚拟号','原生 +1 號碼 · 非虛擬號','Native +1 Number · Not Virtual'],
        ['实体卡 / eSIM 均可','實體卡 / eSIM 均可','Physical SIM or eSIM'],
        ['全球 Wi-Fi Calling','全球 Wi-Fi Calling','Global Wi-Fi Calling'],
        ['可收 Google +1 验证码','可收 Google +1 驗證碼','Receives Google +1 Codes'],
        ['客服协助激活与续费','客服協助啟用與續費','Activation & Top-up by Support']
      ],
      guide: [
        ['结算页选择实体卡或 eSIM，并填写收件信息','結算頁選擇實體卡或 eSIM，並填寫收件資訊','Choose Physical SIM or eSIM at checkout and fill in delivery details'],
        ['收到后联系客服协助激活','收到後聯絡客服協助啟用','Contact support to activate after delivery'],
        ['国内使用需开启 Wi-Fi Calling（无蜂窝信号属正常）','國內使用需開啟 Wi-Fi Calling（無蜂窩訊號屬正常）','Enable Wi-Fi Calling in mainland China (no cellular signal is normal)'],
        ['续费由客服代充','續費由客服代充','Top-ups are handled by our support team']
      ]
    }
  };
  function currentSlug(){ var m=/^\/products\/([^/]+)$/.exec(location.pathname); return m?m[1]:''; }
  function productProfile(){ return OX_PRODUCTS[currentSlug()] || null; }
  function isProduct(){ return !!productProfile(); }
  function pageKind(){
    var p=location.pathname;
    if(/^\/products\/[^/]+$/.test(p)) return 'product';
    if(p==='/cart'||/^\/cart\//.test(p)) return 'cart';
    if(/^\/checkout(\/|$)/.test(p)) return 'checkout';
    if(/^\/payment(\/|$)/.test(p)) return 'payment';
    return 'other';
  }
  function tagPage(){ try{ document.documentElement.setAttribute('data-ox-page', pageKind()); }catch(e){} }
  function cleanupProduct(){
    if(isProduct()) return;
    ["ox-buybar","guide"].forEach(function(id){ var el=document.getElementById(id); if(el) el.remove(); });
    var pl=document.querySelector(".ox-pills"); if(pl) pl.remove();
    // 清理已加的 pills 标记：让标签区块随 DOM 卸载即可（节点在 main 里，Vue 切换会移除）
  }
  function oxL(){var l=(document.documentElement.lang||"").toLowerCase(); if(!l){try{l=(localStorage.getItem("locale")||"zh-cn").toLowerCase()}catch(e){l="zh-cn"}} return l;}
  function T(cn,tw,en){var l=oxL(); if(l.indexOf("zh")<0) return en; if(l.indexOf("tw")>=0||l.indexOf("hk")>=0||l.indexOf("hant")>=0) return tw; return cn;}
  var HK_URL = "/products/cmhk-ai-sim";
  function q(s,r){return (r||document).querySelector(s);}
  function ce(t,c,h){var e=document.createElement(t);if(c)e.className=c;if(h)e.innerHTML=h;return e;}

  function heroText(){
    var h = q("#ox-hero h1");
    if (h && h.dataset.ox !== "1"){
      h.dataset.ox = "1";
      h.innerHTML = T("全球流量卡<br>一站购齐","全球流量卡<br>一站購齊","Global Data SIMs<br>One Store for All");
      var p = h.nextElementSibling;
      if (p && p.tagName === "P"){
        p.textContent = T("香港 · 英国 · 欧洲 · 更多地区持续上架｜免实名 · 可续费 · 支持 USDT","香港 · 英國 · 歐洲 ·更多地區持續上架｜免實名 · 可續費 · 支援 USDT","Hong Kong · UK · Europe · More regions being added soon | No KYC · Top-up · USDT accepted");
        p.style.maxWidth = "520px";
        p.style.fontSize = "15px";
        p.style.color = "#3A352C";
      }
      var a = q("#ox-hero a[href='/products']");
      if (a){ a.textContent = T("立即选购","立即選購","Shop Now"); a.href = "#ox-cats"; a.style.padding = "15px 26px"; a.style.fontSize = "15px"; }
      // 去掉与主按钮平级的次按钮（查看全部流量卡），只保留一个主 CTA
      var btns = q("#ox-hero a[href='#ox-cats']");
      if (btns && btns.parentNode){
        var group = btns.parentNode;
        Array.prototype.slice.call(group.querySelectorAll("a")).forEach(function(x){
          if (x !== btns) x.remove();
        });
      }
    }
  }

  function navExtra(){}

  function trust(){
    if (q("#ox-trust")) return;
    var hero = q("#ox-hero");
    if (!hero) return;
    var sec = ce("section","", "");
    sec.id="ox-trust";
    sec.style.cssText="max-width:1180px;margin:6px auto 0;padding:0 20px";
    sec.innerHTML = '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;background:#0B0B0B;color:#F7F3EA;border-radius:16px;padding:18px 22px">'
      + '<div><div style="font-size:12px;letter-spacing:.16em;text-transform:uppercase;opacity:.65;margin-bottom:4px">GLOBAL</div>'
      + '<div style="font-size:17px;font-weight:800">全球实体 SIM 卡 · 中国大陆包邮 · 支持 USDT</div></div></div>';
    var anchor = q("#ox-cats") || hero;
    anchor.parentNode.insertBefore(sec, anchor.nextSibling);
  }

  // 主题原生底部购买条（classic/atelier ProductMobileBar、vault VaultProductMobileBar）
  function nativeBar(){ return q(".theme-safe-bottom.fixed"); }

  function syncBuybar(){
    var old=document.getElementById("ox-buybar");
    if(old) old.remove();
    // 原生购买条已在 → 不再叠第二层，避免「加入购物车」被盖住
    if(!productProfile() || nativeBar()) return;
    var mainEl=q("main");
    if(!mainEl) return;
    var bar=ce("div","", "");
    bar.id="ox-buybar";
    bar.style.cssText="position:fixed;left:0;right:0;bottom:0;z-index:9998;display:none;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px calc(12px + env(safe-area-inset-bottom));background:#FFFDF8;border-top:1px solid #DED6C7";
    var pm=(mainEl.innerText||"").match(/([0-9][0-9,]*\.?[0-9]*)\s*CNY/);
    var priceTxt=pm?pm[0]:"";
    bar.innerHTML='<div style="font-size:16px;font-weight:800;color:#0B0B0B">'+priceTxt+'</div>'
      +'<button id="ox-buybtn" style="background:#B4633A;color:#FFFDF8;border:0;border-radius:999px;padding:12px 22px;font-size:15px;font-weight:700">'+T("立即购买","立即購買","Buy Now")+'</button>';
    document.body.appendChild(bar);
    var btn=q("#ox-buybtn");
    btn.onclick=function(){
      var b=Array.prototype.slice.call(document.querySelectorAll("button")).find(function(x){return /Buy now|立即购买|立即購買|立即選購/.test(x.textContent||"");});
      if(b){ b.scrollIntoView({behavior:"smooth",block:"center"}); b.click(); }
    };
    var mq=window.matchMedia("(max-width:640px)");
    function apply(){ bar.style.display = mq.matches ? "flex" : "none"; }
    apply(); mq.addEventListener ? mq.addEventListener("change",apply) : mq.addListener(apply);
  }

  function productPage(){
    var prof=productProfile();
    if(!prof) return;
    var slug=currentSlug();
    var h1 = q("main h1");
    if (!h1) return;
    if (h1.dataset.ox === "1" && h1.dataset.oxSlug === slug){ syncBuybar(); return; }
    var oldPills=document.querySelector(".ox-pills"); if(oldPills) oldPills.remove();
    var oldGuide=document.getElementById("guide"); if(oldGuide) oldGuide.remove();
    h1.dataset.ox = "1";
    h1.dataset.oxSlug = slug;

    var pills = ce("div","ox-pills", "");
    pills.style.cssText="display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 2px";
    prof.pills.forEach(function(t){
      var s=ce("span","",T(t[0],t[1],t[2]));
      s.style.cssText="display:inline-flex;align-items:center;border:1px solid #C6BBA5;color:#0B0B0B;background:#FFFDF8;border-radius:999px;padding:5px 12px;font-size:12px;font-weight:600";
      pills.appendChild(s);
    });
    h1.parentNode.insertBefore(pills, h1.nextSibling);

    var g=ce("section","", "");
    g.id="guide";
    g.className="ox-guide";
    g.style.cssText="margin:40px 0 0;padding:24px;border:1px solid #DED6C7;background:#FFFDF8;border-radius:16px";
    var items=prof.guide.map(function(t){ return '<li>'+T(t[0],t[1],t[2])+'</li>'; }).join('');
    g.innerHTML='<h3 style="font-size:18px;font-weight:800;margin:0 0 12px;color:#0B0B0B">'+T("使用教程","使用教學","How to Use")+'</h3>'
      +'<ol style="margin:0;padding-left:20px;color:#3A352C;font-size:14px;line-height:1.9">'+items+'</ol>';
    var main=q("main"); if(main) main.appendChild(g);

    syncBuybar();
  }

  function run(){
    tagPage();
    if(!isProduct()){ cleanupProduct(); heroText(); return; }
    heroText(); productPage();
  }
  // 路由变化兜底：Vue Router 的 pushState 不会触发 popstate，也不会派发 ox:route，
  // 之前只能靠 run() 的几个定时器，导致「立即购买」跳到结算页后，
  // 商品页的「使用教程」(#guide) 仍然留在结算页底部。
  // 这里监听 history 的 pushState/replaceState + popstate，统一在路由真正变化后重算。
  function onRouteChange(){
    tagPage();
    if(!isProduct()) cleanupProduct();
    else setTimeout(function(){ productPage(); }, 60);
  }
  function patchHistory(){
    ["pushState","replaceState"].forEach(function(fn){
      var orig = history[fn];
      if(orig && orig.__oxWrapped) return;
      var wrapped = function(){ var r = orig.apply(this, arguments); try{ onRouteChange(); }catch(e){} return r; };
      wrapped.__oxWrapped = true;
      try { history[fn] = wrapped; } catch(e){}
    });
  }
  patchHistory();
  // 兜底 2：DOM 变化时检查当前是否仍在商品页（合并/异步渲染也会导致 #guide 残留）。
  var __oxCheckT=null;
  function scheduleCheck(){
    if(__oxCheckT) return;
    __oxCheckT = setTimeout(function(){
      __oxCheckT = null;
      tagPage();
      if(!isProduct()) cleanupProduct();
    }, 120);
  }
  try {
    new MutationObserver(scheduleCheck).observe(document.body,{childList:true,subtree:true});
  } catch(e){}

  run(); setTimeout(run,700); setTimeout(run,1800); setTimeout(run,3500);
  window.addEventListener("popstate", function(){ onRouteChange(); });
  var __oxNavT=null;
  window.addEventListener("ox:route", function(){ clearTimeout(__oxNavT); __oxNavT=setTimeout(onRouteChange, 60); });
})();
