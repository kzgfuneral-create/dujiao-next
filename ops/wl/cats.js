(function(){
  function isHome(){ return location.pathname==="/" || location.pathname==="/index.html"; }
  function cleanup(){ if(isHome()) return; ["ox-cats","ox-trust"].forEach(function(id){ var el=document.getElementById(id); if(el) el.remove(); }); }
  if(!isHome()){ cleanup(); return; }
  window.addEventListener("popstate", function(){ if(!isHome()) cleanup(); });
  function oxL(){var l=(document.documentElement.lang||"").toLowerCase(); if(!l){try{l=(localStorage.getItem("locale")||"zh-cn").toLowerCase()}catch(e){l="zh-cn"}} return l;}
  function T(cn,tw,en){var l=oxL(); if(l.indexOf("zh")<0) return en; if(l.indexOf("tw")>=0||l.indexOf("hk")>=0||l.indexOf("hant")>=0) return tw; return cn;}
  var ALIAS={hongkong:"hk","hongkongcard":"hk",hk:"hk","us-eu":"eu",useu:"eu",europe:"eu",eu:"eu","europeanunion":"eu",uk:"gb","unitedkingdom":"gb",britain:"gb",england:"gb",japan:"jp",korea:"kr",southkorea:"kr",sea:"un",asean:"un",southeastasia:"un",global:"un",world:"un",longterm:"un","longtermnumber":"un",usa:"us",america:"us",thailand:"th",singapore:"sg",malaysia:"my",indonesia:"id",philippines:"ph",vietnam:"vn",mainlandchina:"cn",china:"cn",taiwan:"tw",macau:"mo",macao:"mo",australia:"au",newzealand:"nz",canada:"ca",france:"fr",germany:"de",italy:"it",spain:"es"};
  var EN={"andorra": "ad", "unitedarabemirates": "ae", "afghanistan": "af", "antiguaandbarbuda": "ag", "anguilla": "ai", "albania": "al", "armenia": "am", "angola": "ao", "antarctica": "aq", "argentina": "ar", "americansamoa": "as", "austria": "at", "australia": "au", "aruba": "aw", "landislands": "ax", "azerbaijan": "az", "bosniaandherzegovina": "ba", "barbados": "bb", "bangladesh": "bd", "belgium": "be", "burkinafaso": "bf", "bulgaria": "bg", "bahrain": "bh", "burundi": "bi", "benin": "bj", "saintbarthlemy": "bl", "bermuda": "bm", "brunei": "bn", "bolivia": "bo", "caribbeannetherlands": "bq", "brazil": "br", "bahamas": "bs", "bhutan": "bt", "bouvetisland": "bv", "botswana": "bw", "belarus": "by", "belize": "bz", "canada": "ca", "cocoskeelingislands": "cc", "drcongo": "cd", "centralafricanrepublic": "cf", "republicofthecongo": "cg", "switzerland": "ch", "ctedivoireivorycoast": "ci", "cookislands": "ck", "chile": "cl", "cameroon": "cm", "china": "cn", "colombia": "co", "costarica": "cr", "cuba": "cu", "capeverde": "cv", "curaao": "cw", "christmasisland": "cx", "cyprus": "cy", "czechia": "cz", "germany": "de", "djibouti": "dj", "denmark": "dk", "dominica": "dm", "dominicanrepublic": "do", "algeria": "dz", "ecuador": "ec", "estonia": "ee", "egypt": "eg", "westernsahara": "eh", "eritrea": "er", "spain": "es", "ethiopia": "et", "europeanunion": "eu", "finland": "fi", "fiji": "fj", "falklandislands": "fk", "micronesia": "fm", "faroeislands": "fo", "france": "fr", "gabon": "ga", "unitedkingdom": "gb", "england": "gb-eng", "northernireland": "gb-nir", "scotland": "gb-sct", "wales": "gb-wls", "grenada": "gd", "georgia": "ge", "frenchguiana": "gf", "guernsey": "gg", "ghana": "gh", "gibraltar": "gi", "greenland": "gl", "gambia": "gm", "guinea": "gn", "guadeloupe": "gp", "equatorialguinea": "gq", "greece": "gr", "southgeorgia": "gs", "guatemala": "gt", "guam": "gu", "guineabissau": "gw", "guyana": "gy", "hongkong": "hk", "heardislandandmcdonaldislands": "hm", "honduras": "hn", "croatia": "hr", "haiti": "ht", "hungary": "hu", "indonesia": "id", "ireland": "ie", "israel": "il", "isleofman": "im", "india": "in", "britishindianoceanterritory": "io", "iraq": "iq", "iran": "ir", "iceland": "is", "italy": "it", "jersey": "je", "jamaica": "jm", "jordan": "jo", "japan": "jp", "kenya": "ke", "kyrgyzstan": "kg", "cambodia": "kh", "kiribati": "ki", "comoros": "km", "saintkittsandnevis": "kn", "northkorea": "kp", "southkorea": "kr", "kuwait": "kw", "caymanislands": "ky", "kazakhstan": "kz", "laos": "la", "lebanon": "lb", "saintlucia": "lc", "liechtenstein": "li", "srilanka": "lk", "liberia": "lr", "lesotho": "ls", "lithuania": "lt", "luxembourg": "lu", "latvia": "lv", "libya": "ly", "morocco": "ma", "monaco": "mc", "moldova": "md", "montenegro": "me", "saintmartin": "mf", "madagascar": "mg", "marshallislands": "mh", "northmacedonia": "mk", "mali": "ml", "myanmar": "mm", "mongolia": "mn", "macau": "mo", "northernmarianaislands": "mp", "martinique": "mq", "mauritania": "mr", "montserrat": "ms", "malta": "mt", "mauritius": "mu", "maldives": "mv", "malawi": "mw", "mexico": "mx", "malaysia": "my", "mozambique": "mz", "namibia": "na", "newcaledonia": "nc", "niger": "ne", "norfolkisland": "nf", "nigeria": "ng", "nicaragua": "ni", "netherlands": "nl", "norway": "no", "nepal": "np", "nauru": "nr", "niue": "nu", "newzealand": "nz", "oman": "om", "panama": "pa", "peru": "pe", "frenchpolynesia": "pf", "papuanewguinea": "pg", "philippines": "ph", "pakistan": "pk", "poland": "pl", "saintpierreandmiquelon": "pm", "pitcairnislands": "pn", "puertorico": "pr", "palestine": "ps", "portugal": "pt", "palau": "pw", "paraguay": "py", "qatar": "qa", "runion": "re", "romania": "ro", "serbia": "rs", "russia": "ru", "rwanda": "rw", "saudiarabia": "sa", "solomonislands": "sb", "seychelles": "sc", "sudan": "sd", "sweden": "se", "singapore": "sg", "sainthelenaascensionandtristandacunha": "sh", "slovenia": "si", "svalbardandjanmayen": "sj", "slovakia": "sk", "sierraleone": "sl", "sanmarino": "sm", "senegal": "sn", "somalia": "so", "suriname": "sr", "southsudan": "ss", "sotomandprncipe": "st", "elsalvador": "sv", "sintmaarten": "sx", "syria": "sy", "eswatiniswaziland": "sz", "turksandcaicosislands": "tc", "chad": "td", "frenchsouthernandantarcticlands": "tf", "togo": "tg", "thailand": "th", "tajikistan": "tj", "tokelau": "tk", "timorleste": "tl", "turkmenistan": "tm", "tunisia": "tn", "tonga": "to", "turkey": "tr", "trinidadandtobago": "tt", "tuvalu": "tv", "taiwan": "tw", "tanzania": "tz", "ukraine": "ua", "uganda": "ug", "unitedstatesminoroutlyingislands": "um", "unitednations": "un", "unitedstates": "us", "alaska": "us-ak", "alabama": "us-al", "arkansas": "us-ar", "arizona": "us-az", "california": "us-ca", "colorado": "us-co", "connecticut": "us-ct", "delaware": "us-de", "florida": "us-fl", "hawaii": "us-hi", "iowa": "us-ia", "idaho": "us-id", "illinois": "us-il", "indiana": "us-in", "kansas": "us-ks", "kentucky": "us-ky", "louisiana": "us-la", "massachusetts": "us-ma", "maryland": "us-md", "maine": "us-me", "michigan": "us-mi", "minnesota": "us-mn", "missouri": "us-mo", "mississippi": "us-ms", "montana": "us-mt", "northcarolina": "us-nc", "northdakota": "us-nd", "nebraska": "us-ne", "newhampshire": "us-nh", "newjersey": "us-nj", "newmexico": "us-nm", "nevada": "us-nv", "newyork": "us-ny", "ohio": "us-oh", "oklahoma": "us-ok", "oregon": "us-or", "pennsylvania": "us-pa", "rhodeisland": "us-ri", "southcarolina": "us-sc", "southdakota": "us-sd", "tennessee": "us-tn", "texas": "us-tx", "utah": "us-ut", "virginia": "us-va", "vermont": "us-vt", "washington": "us-wa", "wisconsin": "us-wi", "westvirginia": "us-wv", "wyoming": "us-wy", "uruguay": "uy", "uzbekistan": "uz", "vaticancityholysee": "va", "saintvincentandthegrenadines": "vc", "venezuela": "ve", "britishvirginislands": "vg", "unitedstatesvirginislands": "vi", "vietnam": "vn", "vanuatu": "vu", "wallisandfutuna": "wf", "samoa": "ws", "kosovo": "xk", "yemen": "ye", "mayotte": "yt", "southafrica": "za", "zambia": "zm", "zimbabwe": "zw"};
  var ZH={"香港": "hk", "澳门": "mo", "澳門": "mo", "台湾": "tw", "台灣": "tw", "中国大陆": "cn", "中國大陸": "cn", "中国": "cn", "中國": "cn", "日本": "jp", "韩国": "kr", "韓國": "kr", "南韩": "kr", "朝鲜": "kp", "泰國": "th", "泰国": "th", "新加坡": "sg", "马来西亚": "my", "馬來西亞": "my", "印尼": "id", "印度尼西亚": "id", "印度尼西亞": "id", "菲律宾": "ph", "菲律賓": "ph", "越南": "vn", "缅甸": "mm", "緬甸": "mm", "柬埔寨": "kh", "老挝": "la", "寮國": "la", "文莱": "bn", "汶萊": "bn", "印度": "in", "巴基斯坦": "pk", "孟加拉": "bd", "斯里兰卡": "lk", "斯里蘭卡": "lk", "尼泊尔": "np", "美国": "us", "美國": "us", "加拿大": "ca", "墨西哥": "mx", "巴西": "br", "阿根廷": "ar", "智利": "cl", "哥伦比亚": "co", "哥倫比亞": "co", "秘鲁": "pe", "英国": "gb", "英國": "gb", "法国": "fr", "法國": "fr", "德国": "de", "德國": "de", "意大利": "it", "義大利": "it", "西班牙": "es", "葡萄牙": "pt", "荷兰": "nl", "荷蘭": "nl", "比利时": "be", "比利時": "be", "瑞士": "ch", "奥地利": "at", "奧地利": "at", "瑞典": "se", "挪威": "no", "丹麦": "dk", "丹麥": "dk", "芬兰": "fi", "芬蘭": "fi", "波兰": "pl", "波蘭": "pl", "捷克": "cz", "匈牙利": "hu", "罗马尼亚": "ro", "羅馬尼亞": "ro", "希腊": "gr", "希臘": "gr", "土耳其": "tr", "俄罗斯": "ru", "俄羅斯": "ru", "乌克兰": "ua", "烏克蘭": "ua", "以色列": "il", "阿联酋": "ae", "阿聯酋": "ae", "沙特": "sa", "沙特阿拉伯": "sa", "卡塔尔": "qa", "卡達": "qa", "科威特": "kw", "埃及": "eg", "南非": "za", "尼日利亚": "ng", "奈及利亞": "ng", "肯尼亚": "ke", "摩洛哥": "ma", "澳大利亚": "au", "澳洲": "au", "新西兰": "nz", "紐西蘭": "nz", "斐济": "fj", "欧洲": "eu", "歐洲": "eu", "欧盟": "eu", "歐盟": "eu", "东南亚": "un", "東南亞": "un", "全球": "un", "长期保号": "un", "長期保號": "un", "北美": "us", "南美": "br", "中东": "ae", "中東": "ae", "非洲": "za", "大洋洲": "au", "亚洲": "cn", "亞洲": "cn", "英国欧洲": "gb", "英國歐洲": "gb", "美欧": "us", "美歐": "us", "香港卡": "hk", "欧洲卡": "eu", "歐洲卡": "eu"};
  function norm(s){return String(s||"").toLowerCase().replace(/[^a-z0-9]/g,"");}
  function resolveCode(slug,name){
    var s=norm(slug);
    if(ALIAS[s]) return ALIAS[s];
    if(EN[s]) return EN[s];
    var n=String(name||"").trim();
    if(ZH[n]) return ZH[n];
    // 含中文国名/地区名（取最长匹配，避免 "英国欧洲" 之类歧义）
    var ks=Object.keys(ZH).sort(function(a,b){return b.length-a.length;});
    for(var i=0;i<ks.length;i++){ if(n.indexOf(ks[i])>=0) return ZH[ks[i]]; }
    var nn=norm(n);
    if(EN[nn]) return EN[nn];
    if(/^[a-z]{2,3}$/.test(s)) return s; // slug 本身就是 ISO 代码
    return "un";
  }
  function ce(t,c,h){var e=document.createElement(t);if(c)e.className=c;if(h)e.innerHTML=h;return e;}
  // 分类显示名兜底：锚文本为空或等于 slug 时使用，避免出现空的分类名或直接显示 us-eu。
  var CATN={
    "us-eu":{"cn":"英国及欧洲","tw":"英國及歐洲","en":"UK & Europe"},
    "hk":{"cn":"中国香港","tw":"中國香港","en":"Hong Kong"},
    "mo":{"cn":"中国澳门","tw":"中國澳門","en":"Macao"},
    "tw":{"cn":"中国台湾","tw":"中國台灣","en":"Taiwan"},
    "cn":{"cn":"中国大陆","tw":"中國大陸","en":"Mainland China"},
    "jp":{"cn":"日本","tw":"日本","en":"Japan"},
    "kr":{"cn":"韩国","tw":"韓國","en":"Korea"},
    "sg":{"cn":"新加坡","tw":"新加坡","en":"Singapore"},
    "th":{"cn":"泰国","tw":"泰國","en":"Thailand"},
    "my":{"cn":"马来西亚","tw":"馬來西亞","en":"Malaysia"},
    "id":{"cn":"印度尼西亚","tw":"印度尼西亞","en":"Indonesia"},
    "ph":{"cn":"菲律宾","tw":"菲律賓","en":"Philippines"},
    "vn":{"cn":"越南","tw":"越南","en":"Vietnam"},
    "us":{"cn":"美国","tw":"美國","en":"United States"},
    "ca":{"cn":"加拿大","tw":"加拿大","en":"Canada"},
    "au":{"cn":"澳大利亚","tw":"澳大利亞","en":"Australia"},
    "gb":{"cn":"英国","tw":"英國","en":"United Kingdom"},
    "eu":{"cn":"欧洲","tw":"歐洲","en":"Europe"},
    "un":{"cn":"全球","tw":"全球","en":"Global"}}
  function catName(slug,name){
    var l=oxL(); var key=(l.indexOf("zh")<0)?"en":((l.indexOf("tw")>=0||l.indexOf("hk")>=0||l.indexOf("hant")>=0)?"tw":"cn");
    var n=String(name||"").trim();
    if(!n || n.toLowerCase()===String(slug||"").toLowerCase()){
      // 先按原始 slug 查表（表键如 "us-eu" 本身带连字符），再退回 norm(slug) 查
      // （表键如 "hk"、"eu" 这类本身即可被 norm 的键）。
      // 注意：只用 norm 查会把 "us-eu" 变成 "useu"，查不到就会漏出 slug 本身。
      var raw=String(slug||"").trim().toLowerCase();
      var hit=CATN[raw]||CATN[norm(raw)]; if(hit) return hit[key];
    }
    return n;
  }
  function labelOf(t){return t.replace(/^[\s🇦-🇿]{0,3}/u,"").replace(/^HK\s*/,"").replace(/^JP\s*/,"").replace(/^KR\s*/,"").trim();}
  function build(){
    if(!isHome()){ cleanup(); return; }
    if (document.getElementById("ox-cats")) return;
    var links = Array.prototype.slice.call(document.querySelectorAll('a[href^="/categories/"]'));
    if (!links.length) return;
    var items = links.map(function(a){var slug=a.getAttribute("href").split("/").pop(); return {slug:slug,name:catName(slug,labelOf((a.textContent||"").trim()))};})
      .filter(function(x,i,arr){return x.slug && arr.findIndex(function(y){return y.slug===x.slug;})===i;})
      .filter(function(x){ return ["thailand","korea","japan"].indexOf(x.slug) < 0; });
    var sec = links[0].closest("section"); if (sec) sec.style.display = "none";
    var wrap = ce("section","", ""); wrap.id="ox-cats";
    wrap.style.cssText = "max-width:1180px;margin:0 auto;padding:20px 20px 26px";
    wrap.innerHTML = '<div style="display:flex;align-items:flex-end;justify-content:space-between;gap:12px;margin:0 0 14px">'
      + '<div><div style="font-size:11px;letter-spacing:.2em;color:#B4633A;font-weight:700;margin-bottom:4px">DESTINATIONS</div>'
      + '<h2 style="font-size:22px;font-weight:800;letter-spacing:-.01em;margin:0;color:#0B0B0B">'+T("按地区选卡","按地區選卡","Shop by Region")+'</h2></div>'
      + '<a href="/products" style="font-size:13px;font-weight:700;color:#B4633A;text-decoration:none;white-space:nowrap">'+T("查看全部 →","查看全部 →","View All →")+'</a></div>';
    var grid = ce("div","", ""); grid.style.cssText="display:grid;grid-template-columns:repeat(auto-fill,minmax(156px,1fr));gap:10px";
    items.forEach(function(it){
      var code=resolveCode(it.slug,it.name);
      var a=ce("a","ox-tile",""); a.href="/categories/"+it.slug;
      a.title=it.name;
      a.style.cssText="display:flex;align-items:center;gap:9px;padding:11px 13px;border:1px solid #E4DAC8;border-radius:14px;background:#FFFDF8;text-decoration:none;box-shadow:0 12px 26px -24px rgba(11,11,11,.35);min-width:0";
      var flag=ce("span","", ""); flag.style.cssText="flex:0 0 26px;width:26px;height:19px;border-radius:3px;overflow:hidden;box-shadow:0 0 0 1px rgba(11,11,11,.08);display:inline-flex;align-items:center;justify-content:center;background:#F2ECDF";
      var img=ce("img","", ""); img.src="/uploads/wl/flags/"+code+".png"; img.alt="";
      img.onerror=function(){ this.onerror=null; this.src="/uploads/wl/flags/un.png"; };
      img.style.cssText="width:100%;height:100%;object-fit:cover;display:block";
      flag.appendChild(img); a.appendChild(flag);
      var nm=ce("span","", ""); nm.textContent=it.name;
      nm.style.cssText="flex:1;min-width:0;font-size:14px;font-weight:800;color:#0B0B0B;line-height:1.25;white-space:normal;overflow-wrap:anywhere";
      a.appendChild(nm);
      grid.appendChild(a);
    });
    wrap.appendChild(grid);
    var hero=document.getElementById("ox-hero");
    if(hero && hero.parentNode) hero.parentNode.insertBefore(wrap, hero.nextSibling); else document.body.insertBefore(wrap, document.body.firstChild);
  }
  build(); setTimeout(build,900); setTimeout(build,2200); setTimeout(build,4000);


  // 语言切换：分类区标题等注入文案需按新语言重建
  window.addEventListener("ox:locale", function(){
    try{
      var old=document.getElementById("ox-cats"); if(old) old.remove();
    }catch(e){}
    setTimeout(function(){ try{ build(); }catch(e){} }, 40);
    setTimeout(function(){ try{ build(); }catch(e){} }, 350);
  });
})();
