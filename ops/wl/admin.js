(function(){
  var H = ["Dujiao","dujiao","D&J","独角仙","独角兽","查文档","官方 Telegram","立即关注","github.com/dujiao"];
  function hideBig(el){
    var p = el;
    for (var k=0;k<7 && p.parentElement;k++){
      p = p.parentElement;
      var cl = String(p.className||"");
      if (cl.indexOf("rounded")>=0 && p.offsetWidth>220){ p.style.display="none"; return; }
    }
    el.style.display="none";
  }
  function clean(){
    document.querySelectorAll('body *').forEach(function(e){
      if (e.children.length) return;
      var t = (e.textContent||"").trim();
      if (!t) return;
      if (t === "广告"){ hideBig(e); return; }
      for (var i=0;i<H.length;i++){
        if (t.indexOf(H[i])>=0){ hideBig(e); return; }
      }
    });
  }
  clean(); setTimeout(clean,600); setTimeout(clean,1500); setTimeout(clean,3000);
  new MutationObserver(clean).observe(document.body,{childList:true,subtree:true});

  /* ==== 发货 · 录入物流单号（管理端订单详情内注入，支持拆包/部分发货）==== */
  function token(){ try{ return localStorage.getItem('admin_token') || ''; }catch(e){ return ''; } }
  function visible(el){ if(!el) return false; var r=el.getBoundingClientRect(); return r.width>0 && r.height>0; }
  function findDialog(){
    var ds = Array.prototype.slice.call(document.querySelectorAll('[role="dialog"]'));
    for (var i=ds.length-1;i>=0;i--){
      var d=ds[i];
      if (!visible(d)) continue;
      var t=d.textContent||"";
      if (/订单详情|Order Detail|DJ\d{10,}/.test(t)) return d;
    }
    return null;
  }
  function parentOrderNo(orderNo){
    return String(orderNo||"").replace(/-\d+$/,"");
  }
  function orderNoOf(dialog){
    var t=dialog.textContent||"";
    var parent=t.match(/DJ\d{10,}(?!-\d)/);
    if(parent) return parent[0];
    var any=t.match(/DJ\d{10,}(?:-\d+)?/);
    return any ? parentOrderNo(any[0]) : null;
  }
  function authHeaders(extra){
    var h = extra || {};
    h['Authorization'] = 'Bearer ' + token();
    return h;
  }
  function getJSON(url){
    return fetch(url,{headers:authHeaders()}).then(function(r){ return r.json(); });
  }
  function p2(n){ return n<10 ? ('0'+n) : (''+n); }
  function loadOrderDetail(orderNo){
    var want=parentOrderNo(orderNo);
    return getJSON('/api/v1/admin/orders?order_no='+encodeURIComponent(want)+'&page=1&page_size=5').then(function(j){
      if(j.status_code!==0) throw new Error(j.msg||'查询订单失败');
      var list=Array.isArray(j.data)?j.data:((j.data&&j.data.data)||[]);
      var parent=list.filter(function(o){return o && o.order_no===want;})[0];
      if(!parent) throw new Error('未找到订单');
      return getJSON('/api/v1/admin/orders/'+parent.id);
    }).then(function(j){
      if(j.status_code!==0) throw new Error(j.msg||'获取订单详情失败');
      var data=j.data||{};
      if(data.order_no && parentOrderNo(data.order_no)!==want) throw new Error('未找到订单');
      return data;
    });
  }
  function fmtTitle(t){
    if (!t) return '';
    if (typeof t === 'string') return t;
    if (typeof t === 'object') return t['zh-CN'] || t['en-US'] || t['zh-TW'] || '';
    return String(t);
  }
  function currentLocale(){
    try{
      var v=localStorage.getItem('admin_locale')||'zh-CN';
      if(v==='zh-TW'||v==='en-US'||v==='zh-CN') return v;
    }catch(e){}
    return 'zh-CN';
  }
  var SHIP_I18N={
    'zh-CN':{
      title:'发货 · 录入物流单号（人工交付）',
      loading:'正在加载订单子单...',
      courier:'快递公司，如 中通',
      track:'运单号',
      note:'备注（可选）',
      submit:'录入物流并发货',
      pickKids:'选择要发货的子单（可只勾部分，实现拆包/部分发货）：',
      noShippable:'该订单没有可发货的子单',
      noShippableDetail:'该订单没有可发货的子单（子单状态：{detail}）。',
      wholeOrder:'整单发货：{orderNo} · {status}',
      loadFail:'加载子单信息失败：',
      needCourier:'请填写快递公司和运单号',
      querying:'查询订单中...',
      cannotShip:'当前订单状态不可发货：',
      pickOne:'请至少勾选一个可发货的子单',
      submitting:'提交中...',
      shipped:'已发货（{count} 个子单），物流单号已录入，正在刷新...',
      queryFail:'查询订单失败',
      detailFail:'获取订单详情失败',
      notFound:'未找到订单',
      shipFail:'发货失败',
      status:{pending_payment:'待支付',paid:'已支付',fulfilling:'交付中',partially_delivered:'部分交付',partially_refunded:'部分退款',delivered:'已交付',completed:'已完成',canceled:'已取消',refunded:'已退款'}
    },
    'zh-TW':{
      title:'發貨 · 錄入物流單號（人工交付）',
      loading:'正在載入訂單子單...',
      courier:'快遞公司，如 中通',
      track:'運單號',
      note:'備註（可選）',
      submit:'錄入物流並發貨',
      pickKids:'選擇要發貨的子單（可只勾部分，實現拆包/部分發貨）：',
      noShippable:'該訂單沒有可發貨的子單',
      noShippableDetail:'該訂單沒有可發貨的子單（子單狀態：{detail}）。',
      wholeOrder:'整單發貨：{orderNo} · {status}',
      loadFail:'載入子單資訊失敗：',
      needCourier:'請填寫快遞公司和運單號',
      querying:'查詢訂單中...',
      cannotShip:'當前訂單狀態不可發貨：',
      pickOne:'請至少勾選一個可發貨的子單',
      submitting:'提交中...',
      shipped:'已發貨（{count} 個子單），物流單號已錄入，正在重新整理...',
      queryFail:'查詢訂單失敗',
      detailFail:'獲取訂單詳情失敗',
      notFound:'未找到訂單',
      shipFail:'發貨失敗',
      status:{pending_payment:'待付款',paid:'已付款',fulfilling:'交付中',partially_delivered:'部分交付',partially_refunded:'部分退款',delivered:'已交付',completed:'已完成',canceled:'已取消',refunded:'已退款'}
    },
    'en-US':{
      title:'Ship · Enter tracking number (manual delivery)',
      loading:'Loading child orders...',
      courier:'Courier, e.g. ZTO',
      track:'Tracking number',
      note:'Note (optional)',
      submit:'Save tracking and ship',
      pickKids:'Select child orders to ship (partial shipping is allowed):',
      noShippable:'This order has no shippable child orders',
      noShippableDetail:'This order has no shippable child orders (child status: {detail}).',
      wholeOrder:'Ship entire order: {orderNo} · {status}',
      loadFail:'Failed to load child orders: ',
      needCourier:'Please enter the courier and tracking number',
      querying:'Looking up order...',
      cannotShip:'This order cannot be shipped in status: ',
      pickOne:'Select at least one shippable child order',
      submitting:'Submitting...',
      shipped:'Shipped {count} child order(s). Tracking saved, refreshing...',
      queryFail:'Failed to look up order',
      detailFail:'Failed to load order detail',
      notFound:'Order not found',
      shipFail:'Shipment failed',
      status:{pending_payment:'Pending',paid:'Paid',fulfilling:'Fulfilling',partially_delivered:'Partially Delivered',partially_refunded:'Partially Refunded',delivered:'Delivered',completed:'Completed',canceled:'Canceled',refunded:'Refunded'}
    }
  };
  function tShip(key){
    var pack=SHIP_I18N[currentLocale()]||SHIP_I18N['zh-CN'];
    return pack[key]||SHIP_I18N['zh-CN'][key]||key;
  }
  function statusLabel(status){
    var raw=String(status||'').toLowerCase();
    if(!raw) return '-';
    var pack=SHIP_I18N[currentLocale()]||SHIP_I18N['zh-CN'];
    return (pack.status&&pack.status[raw])||(SHIP_I18N['zh-CN'].status[raw])||raw;
  }
  function fillTpl(tpl, vars){
    return String(tpl||'').replace(/\{(\w+)\}/g,function(_,k){ return vars[k]!=null?String(vars[k]):''; });
  }
  // 仍允许发货的子单状态。人工发货接口只接受 paid / fulfilling；
  // 已取消、已交付、部分交付的子单都不能再发货，也不应出现在发货区。
  function canShipStatus(status){
    return ['paid','fulfilling'].indexOf(String(status||'').toLowerCase())>=0;
  }
  function childBelongsToOrder(order, child){
    if(!child) return false;
    if(child.parent_id!=null && order && order.id!=null && Number(child.parent_id)!==Number(order.id)) return false;
    return true;
  }
  function shippableKids(order){
    var kids=Array.isArray(order.fulfillable_children)?order.fulfillable_children:[];
    kids=kids.filter(function(c){ return childBelongsToOrder(order,c) && canShipStatus(c.status); });
    if(!kids.length){
      var all=Array.isArray(order.children)?order.children:[];
      kids=all.filter(function(c){ return childBelongsToOrder(order,c) && canShipStatus(c.status); });
    }
    return kids;
  }
  function orderChildren(order){
    var all=Array.isArray(order.children)?order.children:[];
    return all.filter(function(c){ return childBelongsToOrder(order,c); });
  }
  function setShipFormVisible(show){
    var form=document.getElementById('ox-ship-form');
    if(form) form.style.display=show?'flex':'none';
  }
  function renderKids(orderNo){
    var host=document.getElementById('ox-ship-kids'); if(!host) return;
    setShipFormVisible(false);
    loadOrderDetail(orderNo).then(function(o){
      host.innerHTML='';
      // 发货区只列**仍可发货**的子单。
      // 后端 fulfillable_children 只放仍可发货的子单（children 保留全部子单，
      // 供订单详情展示已取消/已交付的子单）。这里优先读 fulfillable_children，
      // 再按状态过滤一层，避免把不能发货的子单列进发货区。
      var kids=shippableKids(o);
      var allKids=orderChildren(o);
      if(kids.length){
        var tip=document.createElement('div');
        tip.style.cssText='font-weight:600;margin-bottom:4px;color:#6B5D4E';
        tip.textContent=tShip('pickKids');
        host.appendChild(tip);
        kids.forEach(function(c){
          var row=document.createElement('label');
          row.style.cssText='display:flex;align-items:center;gap:6px;margin:2px 0;cursor:pointer';
          var cb=document.createElement('input');
          cb.type='checkbox';
          cb.dataset.shipChild=c.id;
          cb.checked=true;
          var s=document.createElement('span');
          var goods=(Array.isArray(c.items)?c.items:[]).map(function(it){ return fmtTitle(it.title||it.product_title||it.product_name||''); }).filter(Boolean).join('、');
          s.textContent=c.order_no+' · '+statusLabel(c.status)+' · '+(c.total_amount!=null?c.total_amount:'-')+' CNY'+(goods?(' · '+goods):'');
          row.appendChild(cb); row.appendChild(s);
          host.appendChild(row);
        });
        setShipFormVisible(true);
      } else if(!allKids.length && canShipStatus(o.status)){
        host.textContent=fillTpl(tShip('wholeOrder'),{orderNo:o.order_no,status:statusLabel(o.status)});
        setShipFormVisible(true);
      } else {
        if(allKids.length){
          host.textContent=fillTpl(tShip('noShippableDetail'),{detail:allKids.map(function(c){return c.order_no+' '+statusLabel(c.status);}).join('、')});
        } else {
          host.textContent=tShip('noShippable')+'。';
        }
        setShipFormVisible(false);
      }
    }).catch(function(e){
      host.textContent=tShip('loadFail')+((e&&e.message)||e);
      setShipFormVisible(false);
    });
  }
  function buildPanel(dlg, orderNo){
    if (document.getElementById('ox-ship-panel')) return;
    var el=document.createElement('div');
    el.id='ox-ship-panel';
    el.style.cssText='margin-top:16px;border:1px solid #DED6C7;border-radius:12px;padding:14px 16px;background:#FFFDF8;color:#3A2E24;font-family:inherit';
    el.innerHTML=''
      +'<div style="font-size:14px;font-weight:700;margin-bottom:8px">'+tShip('title')+'</div>'
      +'<div id="ox-ship-kids" style="font-size:12.5px;color:#6B5D4E;margin:0 0 10px">'+tShip('loading')+'</div>'
      +'<div id="ox-ship-form" style="display:none;flex-wrap:wrap;gap:8px;align-items:center">'
      +'<input id="ox-ship-courier" placeholder="'+tShip('courier')+'" style="height:36px;padding:0 10px;border:1px solid #DED6C7;border-radius:8px;font-size:13px;background:#FFFDF8;color:#3A2E24;width:150px">'
      +'<input id="ox-ship-track" placeholder="'+tShip('track')+'" style="height:36px;padding:0 10px;border:1px solid #DED6C7;border-radius:8px;font-size:13px;background:#FFFDF8;color:#3A2E24;width:200px">'
      +'<input id="ox-ship-note" placeholder="'+tShip('note')+'" style="height:36px;padding:0 10px;border:1px solid #DED6C7;border-radius:8px;font-size:13px;background:#FFFDF8;color:#3A2E24;width:170px">'
      +'<button type="button" id="ox-ship-go" style="height:36px;padding:0 16px;border-radius:8px;border:0;background:#B4633A;color:#FFFDF8;font-size:13px;font-weight:600;cursor:pointer">'+tShip('submit')+'</button>'
      +'<span id="ox-ship-msg" style="font-size:13px;color:#6B5D4E"></span>'
      +'</div>';
    dlg.appendChild(el);
    renderKids(orderNo);
    document.getElementById('ox-ship-go').addEventListener('click', function(){
      var msg=document.getElementById('ox-ship-msg');
      var form=document.getElementById('ox-ship-form');
      if(!form || form.style.display==='none') return;
      var courier=document.getElementById('ox-ship-courier').value.trim();
      var tracking=document.getElementById('ox-ship-track').value.trim();
      var note=document.getElementById('ox-ship-note').value.trim();
      if(!courier || !tracking){ msg.style.color='#b91c1c'; msg.textContent=tShip('needCourier'); return; }
      msg.style.color='#6B5D4E'; msg.textContent=tShip('querying');
      loadOrderDetail(orderNo).then(function(o){
        var allowedParent=['paid','fulfilling','partially_delivered'];
        if(allowedParent.indexOf(String(o.status||'').toLowerCase())<0) throw new Error(tShip('cannotShip')+statusLabel(o.status));
        var ids=[];
        var allKids=orderChildren(o);
        var shippable=shippableKids(o);
        if(allKids.length){
          var allowedIds={};
          shippable.forEach(function(c){ allowedIds[String(c.id)]=true; });
          var cbs=Array.prototype.slice.call(document.querySelectorAll('#ox-ship-kids input[data-ship-child]'));
          cbs.forEach(function(cb){
            var id=String(cb.dataset.shipChild||'');
            if(cb.checked && !cb.disabled && allowedIds[id]) ids.push(Number(id));
          });
          if(!ids.length) throw new Error(tShip('pickOne'));
        } else {
          if(!canShipStatus(o.status)) throw new Error(tShip('cannotShip')+statusLabel(o.status));
          ids.push(o.id);
        }
        var now=new Date();
        var stamp=now.getFullYear()+'-'+p2(now.getMonth()+1)+'-'+p2(now.getDate())+' '+p2(now.getHours())+':'+p2(now.getMinutes());
        var trackUrl='https://t.17track.net/zh-cn#nums='+encodeURIComponent(tracking);
        var lines=['快递公司：'+courier,'运单号：'+tracking,'发货时间：'+stamp,'查件：'+trackUrl];
        if(note) lines.push('备注：'+note);
        var payload=lines.join('\n');
        var delivery={courier:courier,tracking_no:tracking,shipped_at:stamp,tracking_url:trackUrl};
        if(note) delivery.note=note;
        msg.textContent=tShip('submitting');
        return ids.reduce(function(pr,id){
          return pr.then(function(){
            return fetch('/api/v1/admin/fulfillments',{method:'POST',headers:authHeaders({'Content-Type':'application/json'}),body:JSON.stringify({order_id:id,payload:payload,delivery_data:delivery})}).then(function(r){return r.json();}).then(function(jr){
              if(jr.status_code!==0) throw new Error(jr.msg||(tShip('shipFail')+' '+id));
            });
          });
        }, Promise.resolve()).then(function(){ return ids.length; });
      }).then(function(count){
        msg.style.color='#15803d'; msg.textContent=fillTpl(tShip('shipped'),{count:count});
        setTimeout(function(){ location.reload(); }, 1200);
      }).catch(function(err){
        msg.style.color='#b91c1c'; msg.textContent=(err && err.message) ? err.message : String(err);
      });
    });
  }
  function shipRun(){
    var dlg=findDialog();
    var existing=document.getElementById('ox-ship-panel');
    if(!dlg){ if(existing) existing.remove(); return; }
    if(existing && !dlg.contains(existing)) existing.remove();
    if(existing) return;
    var no=orderNoOf(dlg); if(!no) return;
    buildPanel(dlg,no);
  }
  var st=null;
  new MutationObserver(function(){ clearTimeout(st); st=setTimeout(shipRun,300); }).observe(document.body,{childList:true,subtree:true});
  setInterval(shipRun, 1200);

  function fixAdminTitle(){ try{ if(document.title!=="0xSIM 后台") document.title="0xSIM 后台"; }catch(e){} }
  fixAdminTitle(); setTimeout(fixAdminTitle, 500); setTimeout(fixAdminTitle, 1500);
  new MutationObserver(fixAdminTitle).observe(document.head||document.documentElement,{childList:true,subtree:true});
  setInterval(fixAdminTitle, 2000);
})();
