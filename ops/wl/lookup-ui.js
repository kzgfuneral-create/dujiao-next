(function(){
  if (window.__OX_LOOKUP_UI__) return;
  window.__OX_LOOKUP_UI__ = true;
  function oxL(){var l=(document.documentElement.lang||"").toLowerCase(); if(!l){try{l=(localStorage.getItem("locale")||"zh-cn").toLowerCase()}catch(e){l="zh-cn"}} return l;}
  function T(cn,tw,en){var l=oxL(); if(l.indexOf("zh")<0) return en; if(l.indexOf("tw")>=0||l.indexOf("hk")>=0||l.indexOf("hant")>=0) return tw; return cn;}
  // oxTitleKey 把当前语言映射到商品 title 多语言对象的键名。
  // 注意：多语言对象的键是 "zh-CN"/"zh-TW"/"en-US"（带大小写），不能用 oxL() 返回的小写字符串直接索引，
  // 否则 en-US 永远匹配不到，会回退到中文商品名。
  function oxTitleKey(){
    var l=oxL();
    if(l.indexOf("tw")>=0||l.indexOf("hk")>=0||l.indexOf("hant")>=0) return "zh-TW";
    if(l.indexOf("zh")>=0) return "zh-CN";
    return "en-US";
  }
  // oxTitle 按当前语言取商品名，取不到时按 zh-CN -> zh-TW -> en-US 回退。
  function oxTitle(t){
    if(!t) return "";
    if(typeof t === "string") return t;
    if(typeof t !== "object") return "";
    return t[oxTitleKey()] || t["zh-CN"] || t["zh-TW"] || t["en-US"] || "";
  }
  function ce(t,c,h){var e=document.createElement(t);if(c)e.className=c;if(h)e.innerHTML=h;return e;}
  function esc(s){return String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/"/g,"&quot;");}
  // 金额接口现在返回 "198.00" 这类字符串。Number 同时接受字符串和数字，避免 toFixed 在字符串上抛错后被当成网络错误。
  function fmtAmount(v){
    if (v==null || v==="") return "";
    var n=typeof v==="number"?v:parseFloat(String(v).replace(/,/g,""));
    if (!isFinite(n)) return esc(v);
    return n.toFixed(2);
  }
  function saveGuestAuth(orderNo, last4){
    var payload=JSON.stringify({email:"",order_password:"",orderNo:String(orderNo||""),last4:String(last4||"")});
    try{ sessionStorage.setItem("guest_order_auth", payload); }catch(e){}
    try{ localStorage.setItem("guest_order_auth", payload); }catch(e){}
  }
  function render(d){
    var st={
      pending_payment:T("待付款","待付款","Pending Payment"),
      paid:T("已付款 · 待发货","已付款 · 待發貨","Paid · Awaiting Shipment"),
      fulfilling:T("处理中","處理中","Processing"),
      delivered:T("已发货","已發貨","Delivered"),
      completed:T("已完成","已完成","Completed"),
      canceled:T("已取消","已取消","Canceled"),
      refunded:T("已退款","已退款","Refunded"),
      partially_delivered:T("部分发货","部分發貨","Partially Shipped"),
      partially_refunded:T("部分退款","部分退款","Partially Refunded")
    };
    var orderNo=d && d.order_no ? String(d.order_no) : "";
    var html='<div style="margin-top:12px;font-size:13px;line-height:1.8;color:#3A352C">'
      + '<div style="display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline">'
      + '<span><b>'+T("订单号：","訂單號：","Order No: ")+'</b>'+esc(orderNo)+'</span>'
      + '<span style="white-space:nowrap"><b>'+T("状态：","狀態：","Status: ")+'</b>'+ esc(st[d.status]||d.status) +'</span>'
      + '</div>'
      + '<div><b>'+T("金额：","金額：","Amount: ")+'</b>'+fmtAmount(d.total_amount)+' '+esc(d.currency)+'</div>';
    (d.items||[]).forEach(function(it){
      var title = it.title;
      title = oxTitle(title);
      html+='<div>· '+esc(title||"")+' ×'+esc(it.quantity)+'</div>';
    });
    if (d.fulfillments && d.fulfillments.length){
      d.fulfillments.forEach(function(f){
        var txt=(f.payload||"").replace(/</g,"&lt;").replace(/\n/g,"<br>").replace(/(https?:\/\/[^\s<]+)/g,'<a href="$1" target="_blank" style="color:#B4633A">$1</a>');
        html+='<div style="margin-top:8px;padding:10px 12px;background:#F7F3EA;border-radius:10px;border:1px solid #DED6C7">'+txt+'</div>';
      });
    } else if (d.status==="paid" || d.status==="fulfilling"){
      html+='<div style="color:#6B6459;margin-top:6px">'+T("已付款，24–48 小时内发货。","已付款，24–48 小時內發貨。","Paid. Ships within 24–48 hours.")+'</div>';
    }
    html+='<div style="margin-top:10px;display:flex;flex-wrap:wrap;gap:8px">'
      + '<a href="/guest/orders/'+encodeURIComponent(orderNo)+'" style="display:inline-block;height:36px;line-height:36px;padding:0 14px;border:1px solid #DED6C7;border-radius:10px;color:#3A352C;text-decoration:none;font-size:13px;background:#FFFDF8">'+T("查看详情","查看詳情","View details")+'</a>';
    if (d.status==="pending_payment"){
      html+='<a href="/pay?guest=1&order_no='+encodeURIComponent(orderNo)+'" style="display:inline-block;height:36px;line-height:36px;padding:0 14px;border:0;border-radius:10px;background:#B4633A;color:#FFFDF8;text-decoration:none;font-weight:700;font-size:13px">'+T("去支付","去支付","Pay now")+'</a>';
    }
    html+='</div></div>';
    return html;
  }
  function cleanupLookup(){
    var el=document.getElementById("ox-lookup"); if(el) el.remove();
  }
  function init(){
    if (location.pathname !== "/guest/orders"){ cleanupLookup(); return; }
    if (document.getElementById("ox-lookup")) return;
    var box=ce("section","", "");
    box.id="ox-lookup";
    box.style.cssText="max-width:560px;margin:0 0 22px;padding:20px;border:1px solid #DED6C7;border-radius:16px;background:#FFFDF8";
    box.innerHTML='<div style="display:flex;flex-wrap:wrap;gap:8px">'
      + '<input id="ox-on" placeholder="'+T("订单号，如 DJ2026...","訂單號，如 DJ2026...","Order number, e.g. DJ2026...")+'" style="flex:1 1 200px;height:42px;padding:0 12px;border:1px solid #DED6C7;border-radius:10px;background:#fff;color:#0B0B0B;font-size:14px">'
      + '<input id="ox-l4" placeholder="'+T("手机后四位","手機後四位","Last 4 digits")+'" maxlength="4" inputmode="numeric" style="width:120px;height:42px;padding:0 12px;border:1px solid #DED6C7;border-radius:10px;background:#fff;color:#0B0B0B;font-size:14px">'
      + '<button id="ox-go" style="height:42px;padding:0 20px;border:0;border-radius:10px;background:#B4633A;color:#FFFDF8;font-weight:700;font-size:14px;cursor:pointer">'+T("查询","查詢","Search")+'</button>'
      + '</div><div id="ox-res"></div>';
    // 只在「/guest/orders 自己的标题」渲染进主容器后插入。SPA 切换瞬间 main 里可能还残留上一页的 h1，
    // 不能只判断 h1 存在。
    var title=document.querySelector("main h1");
    if (!title || !/(订单|Order Lookup|訂單)/i.test(title.textContent || "")){ setTimeout(sync, 120); return; }
    var main=document.querySelector("main");
    var anchor=title.parentElement || title;
    if (!anchor || !anchor.parentElement || anchor === main || !main || !main.contains(title)){ setTimeout(sync, 120); return; }
    anchor.parentElement.insertBefore(box, anchor.nextSibling);
    document.getElementById("ox-go").addEventListener("click", function(){
      var on=document.getElementById("ox-on").value.trim();
      var l4=document.getElementById("ox-l4").value.trim();
      var res=document.getElementById("ox-res");
      if(!on||!l4){ res.innerHTML='<div style="color:#B3261E;font-size:13px;margin-top:10px">'+T("请输入订单号和手机号后四位","請輸入訂單號和手機號後四位","Please enter the order number and last 4 digits of the phone")+'</div>'; return; }
      res.innerHTML='<div style="color:#6B6459;font-size:13px;margin-top:10px">'+T("查询中…","查詢中…","Searching...")+'</div>';
      fetch("/api/v1/guest/orders/lookup?order_no="+encodeURIComponent(on)+"&last4="+encodeURIComponent(l4))
        .then(function(r){return r.json();})
        .then(function(j){
          if(j.status_code===0){
            // 校验已通过：把订单号+后四位写入与详情页相同的 guest_order_auth，后续支付页可沿用。
            saveGuestAuth(on, l4);
            res.innerHTML=render(j.data||{});
            Array.prototype.slice.call(document.querySelectorAll("main .border-dashed, main .ox-guest-empty")).forEach(function(d){ d.style.display="none"; });
          }
          else { res.innerHTML='<div style="color:#B3261E;font-size:13px;margin-top:10px">'+T("查询失败，请核对订单号和手机号后四位","查詢失敗，請核對訂單號和手機號後四位","Lookup failed. Check the order number and last 4 digits.")+'</div>'; }
        })
        .catch(function(){ res.innerHTML='<div style="color:#B3261E;font-size:13px;margin-top:10px">'+T("网络错误，请重试","網絡錯誤，請重試","Network error, please try again")+'</div>'; });
    });
  }
  function cleanupOld(){
    if (location.pathname !== "/guest/orders") return;
    // 隐藏旧版查单表单。之前靠 main input[type="email"] 定位，但游客订单密码与邮箱
    // 输入框已移除，email 选择器不再命中，导致旧表单与注入的 ox-lookup 同时显示。
    // 改为按「订单号 + 手机号后四位」输入框定位，兼容两代表单结构。
    // 注意：不能用 placeholder*=匹配，注入框的 placeholder 是「订单号，如 DJ2026...」，
    // 会被通配符先命中。这里要求 placeholder 精确等于「订单号」，且排除注入框自身。
    var legacy = null;
    var phs = ["订单号", "訂單號", "Order number"];
    var cands = document.querySelectorAll("main input");
    for (var ci = 0; ci < cands.length; ci++){
      var c = cands[ci];
      if (c.id === "ox-on") continue;
      if (phs.indexOf((c.placeholder || "").trim()) >= 0){ legacy = c; break; }
    }
    if (legacy){
      // 旧表单容器：vault 模板是 div.rounded-xl，classic 模板是 div.theme-float.rounded-[22px]。
      var form = legacy.closest('div.rounded-xl') || legacy.closest('div[class*="rounded-["]') || legacy.closest('div[class*="theme-float"]');
      if (form) form.style.display = "none";
      // 兜底：容器类名变化时，直接隐藏输入框所在的 grid 行，避免出现重复查单框。
      else {
        var grid = legacy.closest('div.grid');
        if (grid) grid.style.display = "none";
        else legacy.style.display = "none";
      }
    }
    Array.prototype.slice.call(document.querySelectorAll("main div.border-dashed")).forEach(function(d){
      var t = (d.textContent || "");
      if (/No order records|暂无订单记录|暫無訂單紀錄|未找到匹配訂單|No matching order found|记录|紀錄|record/i.test(t)) d.style.display = "none";
    });
    var head = document.querySelector("main .my-6");
    if (head){
      var badge = head.querySelector("span"); if (badge) badge.style.display = "none";
      var h1 = head.querySelector("h1"); if (h1) h1.textContent = T("订单查询","訂單查詢","Order Lookup");
      var p = head.querySelector("p"); if (p) p.textContent = T("订单号 + 手机号后四位，无需登录","訂單號 + 手機號後四位，無需登入","Order number + last 4 digits of phone, no login needed");
    }
  }
  function sync(){
    if (location.pathname !== "/guest/orders"){ cleanupLookup(); return; }
    init(); cleanupOld();
  }
  sync(); setTimeout(sync, 600); setTimeout(sync, 1600); setTimeout(sync, 3200);
  window.addEventListener("popstate", function(){ setTimeout(sync, 80); });
  new MutationObserver(function(){ if (location.pathname !== "/guest/orders"){ cleanupLookup(); } else if (!document.getElementById("ox-lookup")){ setTimeout(sync, 50); } }).observe(document.body,{childList:true,subtree:true});


  // 语言切换：查单区状态文案等注入内容需按新语言重建
  window.addEventListener("ox:locale", function(){
    try{
      var old=document.getElementById("ox-lookup"); if(old) old.remove();
    }catch(e){}
    setTimeout(function(){ try{ sync(); }catch(e){} }, 40);
    setTimeout(function(){ try{ sync(); }catch(e){} }, 350);
  });
})();
