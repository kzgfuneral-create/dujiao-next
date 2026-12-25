(function(){
  if (window.__OX_UX_READY__) return;
  window.__OX_UX_READY__ = true;
  function oxL(){var l=(document.documentElement.lang||"").toLowerCase(); if(!l){try{l=(localStorage.getItem("locale")||"zh-cn").toLowerCase()}catch(e){l="zh-cn"}} return l;}
  function T(cn,tw,en){var l=oxL(); if(l.indexOf("zh")<0) return en; if(l.indexOf("tw")>=0||l.indexOf("hk")>=0||l.indexOf("hant")>=0) return tw; return cn;}
  function ce(t,c,h){var e=document.createElement(t);if(c)e.className=c;if(h)e.innerHTML=h;return e;}
  function toast(msg){
    var t=document.getElementById("ox-toast");
    if(!t){ t=ce("div","", ""); t.id="ox-toast";
      t.style.cssText="position:fixed;left:50%;bottom:96px;transform:translateX(-50%);background:#0B0B0B;color:#F7F3EA;padding:12px 20px;border-radius:999px;font-size:14px;font-weight:600;z-index:10001;opacity:0;transition:opacity .2s,transform .2s;pointer-events:none";
      document.body.appendChild(t);
    }
    t.textContent=msg; t.style.opacity="1"; t.style.transform="translateX(-50%) translateY(-6px)";
    clearTimeout(t._tm); t._tm=setTimeout(function(){t.style.opacity="0";t.style.transform="translateX(-50%)";},1800);
  }
  document.addEventListener("click",function(e){
    var b=e.target.closest("button,a");
    if(!b) return;
    var txt=(b.textContent||"").trim();
    if(/Add to cart|加入购物车|加入購物車/.test(txt)){
      setTimeout(function(){
        toast(T("已加入购物车","已加入購物車","Added to cart"));
        var badge=document.querySelector("header a[href='/cart'] span, header a[href='/cart'] div");
        if(badge){ badge.style.transform="scale(1.25)"; setTimeout(function(){badge.style.transform="scale(1)";},180); }
      },120);
    }
  },true);

  function inlineErrors(){
    if(!/checkout|cart/.test(location.pathname)) return;
    var inputs=Array.prototype.slice.call(document.querySelectorAll("input,textarea"));
    inputs.forEach(function(inp){
      if(inp.dataset.oxVal) return; inp.dataset.oxVal="1";
      function check(){
        var req = inp.required || inp.getAttribute("aria-required")==="true" || /收件人|地址|手机号|Recipient|address|phone/i.test((inp.placeholder||"")+(inp.name||""));
        var empty = !String(inp.value||"").trim();
        var box = inp.closest("div");
        var old = box && box.querySelector(".ox-err");
        if(req && empty){
          if(!old && box){ var s=ce("div","ox-err",T("请填写此项","請填寫此項","This field is required")); s.style.cssText="color:#B3261E;font-size:12px;margin-top:4px"; box.appendChild(s); }
          inp.style.borderColor="#B3261E";
        } else {
          if(old) old.remove(); inp.style.borderColor="";
        }
      }
      inp.addEventListener("blur",check);
      inp.addEventListener("input",function(){ if(inp.value) check(); });
    });
  }

  function emptyStates(){
    var path=location.pathname;
    if(path==="/cart"){
      var main=document.querySelector("main"); if(!main) return;
      var tx=(main.textContent||"").replace(/\s/g,"");
      if((tx.indexOf("购物车是空的")>=0 || tx.indexOf("購物車是空的")>=0 || /cartisempty/i.test(tx)) && !document.getElementById("ox-empty")){
        var d=ce("p","", T("购物车还是空的，去看看 <a href='/products' style='color:#B4633A'>流量卡</a>，或直接联系客服。","購物車還是空的，去看看 <a href='/products' style='color:#B4633A'>流量卡</a>，或直接聯絡客服。","Your cart is empty. Check out our <a href='/products' style='color:#B4633A'>SIM cards</a> or contact support."));
        d.id="ox-empty"; d.style.cssText="margin-top:10px;font-size:13px;color:#6B6459";
        main.appendChild(d);
      }
    }
    if(path==="/notice"){
      var m=document.querySelector("main"); if(!m) return;
      if(!document.getElementById("ox-empty") && /暂无|No .*yet|No notices|暫無|empty/i.test(m.textContent||"")){
        var p=ce("p","", T("有问题可以直接点右下角 Telegram 客服。","有問題可以直接點右下角 Telegram 客服。","Questions? Tap the Telegram support button at bottom-right."));
        p.id="ox-empty"; p.style.cssText="margin-top:12px;font-size:13px;color:#6B6459";
        m.appendChild(p);
      }
    }
  }


  /* ==== 游客结算简化：订单密码隐藏并自动生成 ==== */
  function simplifyGuestCheckout(){
    if (location.pathname !== "/checkout") return;
    var inp = document.querySelector("main input[type=password]");
    if (!inp) return;
    if (!inp.dataset.oxAutoPwd) {
      var pwd = "Gx" + Math.random().toString(36).slice(2, 11) + "9!";
      var d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
      d.set.call(inp, pwd);
      inp.dispatchEvent(new Event("input", {bubbles: true}));
      inp.dispatchEvent(new Event("change", {bubbles: true}));
      inp.dataset.oxAutoPwd = "1";
      inp.type = "text";
      inp.readOnly = true;
      var tip = document.createElement("p");
      tip.className = "ox-pwd-tip";
      tip.style.cssText = "margin-top:6px;font-size:12px;color:#6B6459";
      tip.textContent = T("请保存此订单密码，稍后继续支付或查单时需要用到。","請保存此訂單密碼，稍後繼續支付或查單時需要用到。","Save this order password. You will need it to continue payment or look up the order.");
      if (inp.parentNode && !inp.parentNode.querySelector(".ox-pwd-tip")) inp.parentNode.appendChild(tip);
    }
  }

  /* ==== 注册图形验证码（客户端人机校验 + nginx 限流）==== */
  var regCap = { code: "", draw: null };
  function regCaptcha(){
    // 站点已关闭图形验证码（captcha.provider=none），不再注入客户端图形码，否则会阻断注册提交
    return;
    if (location.pathname !== "/auth/register") return;
    var form = document.querySelector("main form");
    if (!form || document.getElementById("ox-reg-cap")) return;
    var btn = form.querySelector('button[type="submit"]');
    if (!btn) return;
    var chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    var wrap = ce("div", "", "");
    wrap.id = "ox-reg-cap";
    wrap.style.cssText = "display:flex;flex-direction:column;gap:8px;margin:0 0 4px";
    var row = ce("div", "", "");
    row.style.cssText = "display:flex;align-items:center;gap:10px";
    var canvas = ce("canvas", "", "");
    canvas.id = "ox-reg-cap-img"; canvas.width = 132; canvas.height = 44;
    canvas.style.cssText = "border:1px solid #DED6C7;border-radius:10px;background:#F7F3EA;cursor:pointer;flex:0 0 auto";
    canvas.title = T("点击刷新验证码", "點擊刷新驗證碼", "Click to refresh captcha");
    var refresh = ce("button", "", T("换一张", "換一張", "Refresh"));
    refresh.type = "button";
    refresh.style.cssText = "height:32px;padding:0 12px;border-radius:8px;border:1px solid #DED6C7;background:#FFFDF8;color:#3A352C;font-size:12.5px;font-weight:600;cursor:pointer";
    var inp = ce("input", "", "");
    inp.id = "ox-reg-cap-inp"; inp.type = "text"; inp.autocomplete = "off"; inp.maxLength = 4;
    inp.placeholder = T("输入图形验证码", "輸入圖形驗證碼", "Enter image captcha");
    inp.setAttribute("aria-label", inp.placeholder);
    inp.style.cssText = "height:42px;border:1px solid #DED6C7;border-radius:10px;padding:0 12px;font-size:14px;background:#fff;color:#0B0B0B;text-transform:uppercase;letter-spacing:.2em";
    var err = ce("div", "", "");
    err.id = "ox-reg-cap-err";
    err.style.cssText = "display:none;color:#B3261E;font-size:12px";
    err.textContent = T("图形验证码错误，请重新输入", "圖形驗證碼錯誤，請重新輸入", "Incorrect image code, please try again");
    function draw(){
      var code = "";
      for (var i = 0; i < 4; i++) code += chars.charAt(Math.floor(Math.random() * chars.length));
      regCap.code = code;
      var ctx = canvas.getContext("2d");
      var w = canvas.width, h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "#F7F3EA"; ctx.fillRect(0, 0, w, h);
      for (var i = 0; i < 6; i++) {
        ctx.strokeStyle = "rgba(" + (120 + Math.floor(Math.random() * 100)) + "," + (80 + Math.floor(Math.random() * 100)) + "," + (60 + Math.floor(Math.random() * 100)) + ",0.35)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.random() * w, Math.random() * h);
        ctx.bezierCurveTo(Math.random() * w, Math.random() * h, Math.random() * w, Math.random() * h, Math.random() * w, Math.random() * h);
        ctx.stroke();
      }
      var colors = ["#0B0B0B", "#8A4A2E", "#2F5D50", "#4A3A6B"];
      for (var j = 0; j < 4; j++) {
        ctx.save();
        ctx.translate(22 + j * 28, 23);
        ctx.rotate((Math.random() - 0.5) * 0.5);
        ctx.font = "bold 25px Rubik, system-ui, sans-serif";
        ctx.textBaseline = "middle";
        ctx.fillStyle = colors[Math.floor(Math.random() * colors.length)];
        ctx.fillText(code.charAt(j), -9, 0);
        ctx.restore();
      }
      for (var k = 0; k < 35; k++) {
        ctx.fillStyle = "rgba(11,11,11," + (0.08 + Math.random() * 0.18) + ")";
        ctx.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5);
      }
    }
    regCap.draw = draw;
    canvas.addEventListener("click", draw);
    refresh.addEventListener("click", function(e){ e.preventDefault(); draw(); inp.value = ""; });
    row.appendChild(canvas); row.appendChild(refresh);
    wrap.appendChild(row); wrap.appendChild(inp); wrap.appendChild(err);
    btn.parentNode.insertBefore(wrap, btn);
    draw();
  }
  document.addEventListener("submit", function(e){
    var form = e.target;
    if (!form || form.tagName !== "FORM") return;
    var cap = document.getElementById("ox-reg-cap-inp");
    if (!cap || !form.contains(cap)) return;
    var err = document.getElementById("ox-reg-cap-err");
    var v = (cap.value || "").trim().toUpperCase();
    if (!regCap.code || v !== regCap.code) {
      e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation();
      if (err) err.style.display = "block";
      if (regCap.draw) regCap.draw();
      cap.value = "";
      try { cap.focus(); } catch (ignored) {}
    } else if (err) {
      err.style.display = "none";
    }
  }, true);


  function copyFixes(){
    var path = location.pathname;
    var l = (document.documentElement.lang || "").toLowerCase();
    if (!l) { try { l = (localStorage.getItem("locale") || "zh-CN").toLowerCase(); } catch(e) { l = "zh-cn"; } }
    var maps;
    if (l.indexOf("zh") < 0) {
      maps = [
        ["Register with email and complete verification.", "Register with your email."],
        ["Email (for order lookup)", "Email (for order updates)"],
        ["Email: Please provide an email address that can receive emails. After payment, we could send product information and contact you through this email.", "Email: Used for order notifications and contact — please enter a valid email address."],
        ["Order Password: Please set a complex password and keep it safe. This password is used for you to query your purchased products through the \"Guest Order Lookup\" menu after purchase.", "Order lookup: save your order number. Guests can check orders with the order number + last 4 digits of the phone used at checkout."],
        ["Please enter email and order password", "Please enter your email"],
        ["After payment, your order is handled manually. Progress and results are posted to the order page and your email.", "After payment, your order is processed manually. Progress and results are available on the Order Lookup page."]
      ];
    } else if (l.indexOf("tw") >= 0 || l.indexOf("hk") >= 0) {
      maps = [
        ["使用信箱註冊帳號並完成驗證。", "使用信箱註冊帳號。"],
        ["信箱（用於查詢訂單）", "信箱（用於接收訂單資訊）"],
        ["信箱：請填寫一個可接收郵件的信箱，您在付款後我們可通過該信箱向您發送商品資訊並可通過該信箱聯絡您", "信箱：用於接收訂單通知與聯絡，請填寫常用信箱。"],
        ["訂單密碼：請自行設置一個複雜密碼並妥善保管，該密碼用於您在購買之後，通過“遊客查單”菜單，查詢您所購買的商品", "查單方式：下單後請保存訂單號，遊客可憑「訂單號 + 下單手機號後四位」前往「訂單查詢」頁查單。"],
        ["請輸入信箱與訂單密碼", "請輸入信箱"],
        ["付款成功後由人工為你處理，處理進度與結果會同步到訂單頁與郵箱。", "付款成功後由人工處理，處理進度與結果可在訂單查詢頁查看。"]
      ];
    } else {
      maps = [
        ["使用邮箱注册账号并完成验证。", "使用邮箱注册账号。"],
        ["邮箱（用于查询订单）", "邮箱（用于接收订单信息）"],
        ["邮箱：请填写一个可接收邮件的邮箱，您在付款后我们可通过该邮箱向您发送商品信息并可通过该邮箱联系您", "邮箱：用于接收订单通知与联系，请填写常用邮箱。"],
        ["订单密码：请自行设置一个复杂密码并妥善保管，该密码用于您在购买之后，通过“游客查单”菜单，查询您所购买的商品", "查单方式：下单后请保存订单号，游客可凭「订单号 + 下单手机号后四位」前往「订单查询」页查单。"],
        ["请输入邮箱与订单密码", "请输入邮箱"],
        ["付款成功后由人工为你处理，处理进度与结果会同步到订单页与邮箱。", "付款成功后由人工处理，处理进度与结果可在订单查询页查看。"]
      ];
    }
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
    var nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function(n){
      var v = n.nodeValue; if (!v) return;
      for (var i = 0; i < maps.length; i++) {
        if (v.indexOf(maps[i][0]) >= 0) v = v.split(maps[i][0]).join(maps[i][1]);
      }
      v = v.replace(/\s+为必填项/g, "为必填项").replace(/\s+為必填項/g, "為必填項");
      if (v !== n.nodeValue) n.nodeValue = v;
    });
    if (path === "/checkout") {
      var em = document.querySelector("main input[type=email]");
      if (em) em.placeholder = T("邮箱（用于接收订单信息）", "信箱（用於接收訂單資訊）", "Email (for order updates)");
    }
  }
  function cleanupUx(){
    var path=location.pathname;
    if(path!=="/cart" && path!=="/notice"){
      var e=document.getElementById("ox-empty"); if(e) e.remove();
    }
    if(path!=="/checkout"){
      // 结算页专属的密码自动填充/隐藏字段若残留，这里不处理输入框（由 Vue 卸载）
    }
  }
  function run(){ cleanupUx(); inlineErrors(); emptyStates(); simplifyGuestCheckout(); regCaptcha(); copyFixes(); }
  run(); setTimeout(run,800); setTimeout(run,2000); setTimeout(run,4000);
  window.addEventListener("popstate", function(){ setTimeout(run, 60); });
  document.addEventListener('click', function(){ setTimeout(copyFixes, 80); setTimeout(copyFixes, 400); }, true);
  new MutationObserver(function(){ clearTimeout(window.__oxCopyT); window.__oxCopyT=setTimeout(copyFixes, 120); }).observe(document.body,{childList:true,subtree:true,characterData:true});
})();
