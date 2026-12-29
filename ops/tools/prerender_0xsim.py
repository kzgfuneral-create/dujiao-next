#!/usr/bin/env python3
"""0xSIM 站点预渲染生成器。

从公开接口拉取数据，生成带 title / description / canonical / h1 / JSON-LD 的静态 HTML，
供 nginx 直接返回，使不执行 JavaScript 的抓取器也能读到正文。

- 模板：每次重新读取线上 https://0xsim.shop/index.html（保留其 script、样式、
  theme.css 与 ox-ready 脚本，资源文件名不写死）。
- 数据：只用 /api/v1/public/{config,products,categories,banners} 与 /sitemap.xml。
- 语言：zh-CN（站点默认语言）。
- 产物先写临时目录并校验，再整体替换正式目录。
"""

from __future__ import annotations

import argparse
import datetime
import html
import json
import os
import re
import shutil
import sys
import tempfile
import urllib.request
from typing import Any

SITE = "https://0xsim.shop"
LANG = "zh-CN"
LANG_FALLBACKS = ("zh-CN", "zh-TW", "en-US")

HEAD_MARK_BEGIN = "<!--prerender:head-->"

# 站点自定义主题样式与「图片加载完成后再显示」开关。
# 这些内容不在前端构建产物里，生成器不产就会漏，
# 导致直接打开预渲染页时是冷灰紫背景 + 蓝色按钮。
# 模板（ops/prerender/*.html）与线上 SPA 页（/cart、/guest/orders）用的是同一份，
# 这里以同样内容注入，保证预渲染页与 SPA 页视觉一致。
THEME_ASSET_TAGS = (
    '<link rel="stylesheet" href="/uploads/wl/theme.css?v=20261226a">'
    '<script>(function(){function r(){var im=document.querySelectorAll("header a img");'
    'for(var k=0;k<im.length;k++){if((im[k].getAttribute("src")||"").indexOf("/uploads/")>=0){'
    'document.documentElement.classList.add("ox-ready");if(o)o.disconnect();return;}}}'
    'var o=new MutationObserver(r);o.observe(document.documentElement,{childList:true,subtree:true});'
    'r();setTimeout(function(){document.documentElement.classList.add("ox-ready");},8000);})();</script>'
)

HEAD_MARK_END = "<!--/prerender:head-->"
# 注入块的组成部分：单独拆出来是为了生成时能按精确字符串幂等去重。
THEME_LINK_TAGS = (
    '<link rel="stylesheet" href="/uploads/wl/theme.css?v=20261226a">',
)
THEME_SCRIPT_TAGS = (
    '<script>(function(){function r(){var im=document.querySelectorAll("header a img");',
    'for(var k=0;k<im.length;k++){if((im[k].getAttribute("src")||"").indexOf("/uploads/")>=0){',
    'document.documentElement.classList.add("ox-ready");if(o)o.disconnect();return;}}}',
    'var o=new MutationObserver(r);o.observe(document.documentElement,{childList:true,subtree:true});',
    'r();setTimeout(function(){document.documentElement.classList.add("ox-ready");},8000);})();</script>',
)

# 匹配任意版本号的 theme.css link，用于生成前把旧版本副本清干净，
# 避免页面上出现多份 theme.css。
#
# 注意：这里只匹配 link 本身，不能顺带把后面紧跟的任意 <script> 一起吃掉。
# 若用「link + 任意 script」，就会误删页面上其它紧跟的脚本
# （例如 analytics / 支付相关 script）。ox-ready 脚本由 THEME_SCRIPT_TAGS 精确匹配移除。
THEME_LINK_ANY_RE = re.compile(
    r'<link[^>]*href="/uploads/wl/theme\.css[^\"]*"[^>]*>',
)

# 预渲染接管脚本：等 Vue 真正挂载后移除 #ox-prerender-root。
#
# 为什么不能只用 ox-ready：
#   ox-ready 是「页头 logo 图片加载完」或「8 秒兜底」时才加的，
#   它既不等于 Vue 已挂载，也可能比 Vue 挂载晚很多。
#   若以 ox-ready 为准移除预渲染内容，会出现「预渲染被移除但 Vue 还没画出来」
#   的空白窗口——这正是首屏中间空白的成因。
#
# 判定「Vue 已接管」的可靠信号：
#   Vue 挂载后会在 #app 内生成带 __vue_app__ 的根节点，
#   并且 #app 里出现真实页面内容（不是我们预渲染塞进去的 JSON-LD）。
#   这里用 MutationObserver 监听 #app 子树，一旦发现 Vue 根节点，
#   再等一帧（requestAnimationFrame）确保已绘制，然后移除预渲染根容器。
#
# 兜底：最多等待 8 秒；超时则保守保留预渲染内容（宁可重复也不空白）。
PRERENDER_TAKEOVER_SCRIPT = (
    '<script>(function(){'
    'var root=document.getElementById("ox-prerender-root");'
    'var app=document.getElementById("app");'
    'if(!root||!app){return;}'
    'var done=false;'
    'function takeover(){'
    'if(done){return;}'
    'if(!app.__vue_app__){return;}'
    'done=true;'
    'if(mo){mo.disconnect();}'
    'requestAnimationFrame(function(){requestAnimationFrame(function(){'
    'root.style.display="none";'
    'root.parentNode&&root.parentNode.removeChild(root);'
    'document.documentElement.classList.add("ox-mounted");'
    '});});'
    '}'
    'var mo=new MutationObserver(takeover);'
    'mo.observe(app,{childList:true,subtree:true});'
    'takeover();'
    'setTimeout(function(){'
    'if(!done){document.documentElement.classList.add("ox-mounted");}'
    '},8000);'
    '})();</script>'
)


# 预渲染公开路径（对应 sitemap 中的页面 + 附加资源）
STATIC_PAGES = {
    "/": "index.html",
    "/products": "products.html",
    "/blog": "blog.html",
    "/notice": "notice.html",
    "/about": "about.html",
    "/terms": "terms.html",
    "/privacy": "privacy.html",
}

UA = "Mozilla/5.0 (X11; Linux x86_64) 0xSIM-Prerender/1.0"


# ---------------------------------------------------------------- 基础工具

def http_get(url: str, timeout: int = 30) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def http_get_json(url: str, timeout: int = 30) -> Any:
    return json.loads(http_get(url, timeout).decode("utf-8"))


def pick(node: Any, *langs: str) -> str:
    """按语言优先级取本地化文本，非字典时按字符串处理。"""
    if not node:
        return ""
    if isinstance(node, str):
        return node.strip()
    if not isinstance(node, dict):
        return ""
    for lang in langs:
        val = node.get(lang)
        if isinstance(val, str) and val.strip():
            return val.strip()
    return ""


def pick_lang(node: Any) -> str:
    text = pick(node, LANG, *LANG_FALLBACKS)
    if not text:
        return ""
    locale = LANG
    if isinstance(node, dict):
        for lang in (LANG, *LANG_FALLBACKS):
            val = node.get(lang)
            if isinstance(val, str) and val.strip():
                locale = lang
                break
    return sanitize(text, locale)


# --- 文案净化规则（与仓库 ops/tools/prerender_0xsim.py 保持一致）---
# 站点已不在日本/韩国/泰国落地，且不宣称免实名；这些旧文案来自后台配置，
# 预渲染必须统一改写，否则线上会继续对外宣传已下架的国家与免实名。
def sanitize(text, locale='zh-CN'):
    if locale == 'zh-TW':
        plug_and_use = u'收货後按说明啟用'
    elif locale == 'en-US':
        plug_and_use = 'Activate after delivery'
    else:
        plug_and_use = u'收货后按说明启用'
    replacements = (
        (u'香港、日本、韩国、泰国、美国与欧洲', u'香港、英国及欧洲、美国'),
        (u'覆盖香港、日本、韩国、泰国、美国与欧洲', u'覆盖香港、英国及欧洲、美国'),
        (u'香港、英国、欧洲实体 SIM 卡', u'香港、英国及欧洲、美国实体 SIM 卡'),
        (u'香港、英国、欧洲(?![、美国])', u'香港、英国及欧洲、美国'),
        (u'香港、日本、韻國、泰國、美國與欧洲', u'香港、英國及欧洲、美國'),
        ('Hong Kong, Japan, Korea, Thailand, the United States and Europe', 'Hong Kong, the UK & Europe, and the United States'),
        ('Coverage across Hong Kong, Japan, Korea, Thailand, the United States and Europe', 'Coverage across Hong Kong, the UK & Europe, and the United States'),
        (u'免实名注册、插卡即用', u'支持游客下单'),
        (u'免实名注册，插卡即用，无需提供身份信息', u'支持游客直接下单，无需先注册账号'),
        (u'免實名註冊，插卡即用，無需提供身分資訊', u'支援訪客直接下單，無需先註冊帳號'),
        (u'免实名、可充值续费', u'可充值续费'),
        (u'免實名、可充值續費', u'可儲值續費'),
        (u'免实名；', u''),
        (u'免实名，插卡即用', plug_and_use),
        (u'插卡即用', plug_and_use),
        (u'免实名注册', u'支持游客下单'),
        (u'免实名', u''),
        ('No real-name registration, top-up', 'Guest checkout, top-up'),
        ('no real-name registration, top-up', 'guest checkout, top-up'),
        ('No real-name registration — plug and use, no identity documents required', 'Guest checkout — no account required'),
        (u'同一商品下单时备注即可', u'请在结算页选择实体卡或 eSIM'),
        (u'（续费约 3 美元/月）', u''),
        (u'（续费约 5 美元/月）', u''),
        (u'（续费约 8 美元/月）', u''),
    )
    for old, new in replacements:
        text = text.replace(old, new)
    return text.strip()


def dget(node: Any, key: str, default: Any = None) -> Any:
    """安全取字典字段：node 为 None / 非字典时返回 default。

    后台可把 seo_meta / category 等 JSON 字段存成 null，接口会原样返回
    "seo_meta": null，直接用 .get(key, {}) 会拿到 None 再 .get() 就会抛
    AttributeError，导致整轮预渲染失败。default 默认为空字典，
    保证 dget(x, k).get(...) 这种链式调用永远安全。
    """
    if default is None:
        default = {}
    if not isinstance(node, dict):
        return default
    val = node.get(key, default)
    if val is None:
        return default
    return val


def esc(text: Any) -> str:
    return html.escape(str(text if text is not None else ""), quote=True)


def strip_scripts(raw_html: str) -> str:
    """移除后台富文本里可能出现的 script，避免预渲染页带可执行片段。"""
    return re.sub(r"(?is)<script\b[^>]*>.*?</script>", "", raw_html or "")


def text_of(raw_html: str) -> str:
    """把富文本 HTML 压成纯文本，用于 description / og:description。"""
    txt = re.sub(r"(?is)<br\s*/?>", "\n", raw_html or "")
    txt = re.sub(r"(?is)</(p|li|ul|ol|h[1-6]|tr|div)>", "\n", txt)
    txt = re.sub(r"(?s)<[^>]+>", "", txt)
    txt = html.unescape(txt)
    txt = re.sub(r"[ \t\r\f\v]+", " ", txt)
    txt = re.sub(r"\n\s*\n+", "\n", txt)
    return txt.strip()


def absolute(url: str) -> str:
    if not url:
        return ""
    if url.startswith("http://") or url.startswith("https://"):
        return url
    return SITE + (url if url.startswith("/") else "/" + url)


# ---------------------------------------------------------------- 数据加载

def load_data(site: str) -> dict:
    base = site.rstrip("/")
    cfg = http_get_json(f"{base}/api/v1/public/config")["data"]
    products = http_get_json(f"{base}/api/v1/public/products")["data"]
    categories = http_get_json(f"{base}/api/v1/public/categories")["data"]
    banners = http_get_json(f"{base}/api/v1/public/banners")["data"]
    try:
        sitemap = http_get(f"{base}/sitemap.xml").decode("utf-8", "ignore")
    except Exception:
        sitemap = ""
    # 已发布的文章（blog / notice）。列表页是否收录、是否 noindex 取决于它们是否为空。
    posts: dict[str, list] = {}
    for post_type in ("blog", "notice"):
        try:
            payload = http_get_json(f"{base}/api/v1/public/posts?type={post_type}&page=1&page_size=100")
            posts[post_type] = payload.get("data") or []
        except Exception:
            posts[post_type] = []
    return {
        "config": cfg,
        "products": products or [],
        "categories": categories or [],
        "banners": banners or [],
        "posts": posts,
        "sitemap": sitemap,
    }


# ---------------------------------------------------------------- 标题规则

def site_title(cfg: dict) -> str:
    return pick_lang(dget(cfg, "seo").get("title")) or pick_lang(dget(cfg, "brand").get("site_name"))


def site_description(cfg: dict) -> str:
    return pick_lang(dget(cfg, "seo").get("description"))


def page_title(cfg: dict, page_name: str) -> str:
    """普通页面：页面名 - 全站标题（与前端 usePageSeo 一致）。"""
    st = site_title(cfg)
    if not page_name:
        return st
    if page_name == st:
        return st
    return f"{page_name} - {st}"


def product_description(prod: dict) -> str:
    """商品描述：优先 seo_meta.description，其次商品自身 description。"""
    seo_desc = pick_lang(dget(prod, "seo_meta").get("description"))
    if seo_desc:
        return seo_desc
    own = pick_lang(prod.get("description"))
    if own:
        return own
    return text_of(pick_lang(prod.get("content")))


# ---------------------------------------------------------------- 头部生成

def canonical_url(path: str) -> str:
    """首页保留末尾斜杠，其他页面不带末尾斜杠，不带查询参数。"""
    if path == "/":
        return SITE + "/"
    return SITE + path.rstrip("/")


def build_head_block(*, title: str, description: str, canonical: str,
                     og_type: str, og_image: str, extra_meta: list[str] | None = None,
                     json_ld: str = "") -> str:
    parts: list[str] = [HEAD_MARK_BEGIN]
    parts.append(f'<title>{esc(title)}</title>')
    parts.append(f'<meta name="description" content="{esc(description)}">')
    parts.append(f'<link rel="canonical" href="{esc(canonical)}">')
    for extra in extra_meta or []:
        parts.append(extra)
    parts.append(f'<meta property="og:title" content="{esc(title)}">')
    parts.append(f'<meta property="og:description" content="{esc(description)}">')
    parts.append(f'<meta property="og:url" content="{esc(canonical)}">')
    parts.append(f'<meta property="og:type" content="{esc(og_type)}">')
    parts.append(f'<meta property="og:site_name" content="{esc(site_title_cache.get("name", ""))}">')
    if og_image:
        parts.append(f'<meta property="og:image" content="{esc(og_image)}">')
    parts.append('<meta name="twitter:card" content="summary_large_image">')
    parts.append(f'<meta name="twitter:title" content="{esc(title)}">')
    parts.append(f'<meta name="twitter:description" content="{esc(description)}">')
    if og_image:
        parts.append(f'<meta name="twitter:image" content="{esc(og_image)}">')
    if json_ld:
        parts.append('<script type="application/ld+json">' + json_ld + "</script>")
    parts.append(HEAD_MARK_END)
    return "\n".join(parts)


site_title_cache: dict[str, str] = {}


def render_html(template: str, *, title: str, description: str, canonical: str,
                og_type: str, og_image: str, body: str,
                extra_meta: list[str] | None = None, json_ld: str = "",
                json_ld_in_app: bool = False) -> str:
    """把预渲染内容注入模板：head 放 SEO 标签，body 放 <div id="app"> 内的正文。

    json_ld_in_app=True 时，JSON-LD 放进 #app 内而不是 <head>。
    原因：商品详情页前端自己会用 useHead 注入一份 Product JSON-LD，
    预渲染那份若留在 <head>，JS 执行后就会变成两份重复的 Product 结构化数据。
    放在 #app 内则会被 Vue 挂载时整体接管清掉，JS 执行后只剩前端那一份，
    而不执行 JS 的抓取器仍能从 #app 里读到 JSON-LD。
    """
    doc = template

    # 1) 去掉上一次生成的 head 块，保证可重复生成
    doc = re.sub(re.escape(HEAD_MARK_BEGIN) + r".*?" + re.escape(HEAD_MARK_END), "", doc, flags=re.S)

    # 2) 规范 html lang：先去掉已有的所有 lang 属性，再写一个。
    #    模板可能是上一轮预渲染产物（线上 /index.html 已由 nginx 直接返回），
    #    直接做属性替换会在已有 lang 上再套一层，变成 lang="zh-CN" lang="zh-CN"。
    html_tag = re.search(r"<html\b[^>]*>", doc)
    if html_tag:
        tag = html_tag.group(0)
        tag = re.sub(r'\s*lang\s*=\s*"[^"]*"', "", tag)
        tag = re.sub(r"\s*lang\s*=\s*'[^']*'", "", tag)
        tag = re.sub(r"<html\b", f'<html lang="{LANG}"', tag, count=1)
        doc = doc[:html_tag.start()] + tag + doc[html_tag.end():]
    else:
        doc = re.sub(r"<html\b", f'<html lang="{LANG}"', doc, count=1)

    # 3) 取 <head>...</head>，重建 head
    head_end = doc.find("</head>")
    if head_end == -1:
        raise SystemExit("模板缺少 </head>")
    head = doc[:head_end]

    head = re.sub(r"(?is)<title>.*?</title>", "", head, count=1)
    head = re.sub(r"(?is)<title[^>]*>.*?</title>", "", head, count=1)
    # 模板可能已经是上一轮预渲染产物（nginx 直接返回线上 /index.html 后就是这样），
    # 统一清掉所有 SEO 标签，保证重复生成不会叠加。
    head = re.sub(r"(?is)<script[^>]*type=[\"']application/ld\+json[\"'][^>]*>.*?</script>", "", head)
    head = re.sub(r"(?is)<meta[^>]+name=[\"']description[\"'][^>]*>", "", head)
    head = re.sub(r"(?is)<meta[^>]+name=[\"']robots[\"'][^>]*>", "", head)
    head = re.sub(r"(?is)<meta[^>]+property=[\"']og:[^>]*>", "", head)
    head = re.sub(r"(?is)<meta[^>]+name=[\"']twitter:[^>]*>", "", head)
    head = re.sub(r"(?is)<link[^>]+rel=[\"']canonical[\"'][^>]*>", "", head)

    block = build_head_block(title=title, description=description, canonical=canonical,
                             og_type=og_type, og_image=og_image, extra_meta=extra_meta,
                             json_ld=("" if json_ld_in_app else json_ld))
    # 注入 theme.css + ox-ready。
    # 幂等：先把上一轮可能已存在的副本清掉再插入，避免重复生成叠加。
    # 清掉上一轮注入的 theme.css 链接（按精确字符串删，避免正则转义踩坑）
    for _old in THEME_LINK_TAGS:
        head = head.replace(_old, "")
    # 一并清掉上一轮注入的 ox-ready 脚本，同样按精确字符串删。
    for _old in THEME_SCRIPT_TAGS:
        head = head.replace(_old, "")
    # 再按「任意版本号」清理 theme.css link，避免上一轮残留的旧版本副本
    # （例如 v=20261218d）留在页面上，导致出现多份 theme.css。
    head = THEME_LINK_ANY_RE.sub("", head)
    head = head.rstrip() + "\n" + block + "\n" + THEME_ASSET_TAGS + "\n</head>"

    # 4) 重建 body。
    #
    # 预渲染正文放在 #app 之外（ox-prerender-root），#app 保持为空：
    #   - 放在 #app 内时，Vue 挂载会整体清空 #app，预渲染内容瞬间消失；
    #     而 theme.css 会把 #app 隐藏到 ox-ready 出现为止（约 1.9s），
    #     于是「预渲染消失 -> 空白 -> 应用出现」中间出现一段空白。
    #   - 放在 #app 外时，预渲染内容一直可见；等 Vue 真正接管（ox-mounted
    #     标记）后再由脚本移除，视觉上无缝衔接，不会出现空白。
    #
    # JSON-LD 仍放在 #app 内：商品详情页前端自己会注入一份 Product JSON-LD，
    # 预渲染那份留在 head 会变成重复结构化数据。放在 #app 内则会被 Vue
    # 挂载时接管清掉，不执行 JS 的抓取器仍能从 #app 里读到。
    ld_app = (f'\n<script type="application/ld+json">{json_ld}</script>'
              if (json_ld and json_ld_in_app) else "")
    body_html = (
        f'\n<body class="ox-prerender">\n'
        f'  <div id="ox-prerender-root" class="ox-prerender-root">{body}</div>\n'
        f'  <div id="app">{ld_app}</div>\n'
        f'  {PRERENDER_TAKEOVER_SCRIPT}\n'
        f'</body>\n\n</html>\n'
    )
    return head + body_html


# ---------------------------------------------------------------- 正文片段

def product_card(prod: dict) -> str:
    title = pick_lang(prod.get("title"))
    desc = pick_lang(prod.get("description"))
    price = prod.get("price_amount") or ""
    slug = prod.get("slug") or ""
    img = (prod.get("images") or [""])[0]
    price_html = f'<p class="price">{esc(price)} CNY</p>' if price else ""
    img_html = (f'<img src="{esc(absolute(img))}" alt="{esc(title)}" '
                f'style="max-width:100%;height:auto;border-radius:12px">') if img else ""
    return (
        f'<article class="product-card">'
        f'<h3><a href="/products/{esc(slug)}">{esc(title)}</a></h3>'
        f'{img_html}'
        f'<p>{esc(desc)}</p>{price_html}'
        f'</article>'
    )


def category_link(cat: dict) -> str:
    name = pick_lang(cat.get("name"))
    slug = cat.get("slug") or ""
    return f'<li><a href="/categories/{esc(slug)}">{esc(name)}</a></li>'


def build_home(cfg: dict, products: list[dict], categories: list[dict], banners: list[dict]) -> tuple[str, str, str]:
    seo_title = pick_lang(dget(cfg, "seo").get("title"))
    desc = site_description(cfg)
    logo = absolute(pick_lang(dget(cfg, "brand").get("site_logo")))

    # 首页 H1 必须是「站点自己的标题」，不能取轮播 banner 的商品标题，
    # 也不能取「关于 0xSIM」（那是关于页 hero 的标题）。
    # home_hero 是轮播位（可配置多个商品广告），直接取第一条会让首页 H1
    # 变成某个商品名（如「美国 T-Mobile 原生实体卡」），与站点标题不一致。
    # 优先级：站点名+SEO 标题 -> SEO 标题 -> 站点名。
    site_name = pick_lang(dget(cfg, "brand").get("site_name")) or "0xSIM"
    hero_title = site_name
    if seo_title:
        # seo.title 形如「0xSIM · 全球流量卡一站购齐｜香港/英国/欧洲/美国实体 SIM · 支持 USDT」，
        # 取第一个「｜」之前的部分作为首页 H1，避免塞入整串 SEO 标题。
        head = str(seo_title).split("｜")[0].split("|")[0].strip()
        if head:
            hero_title = head
    if not hero_title:
        hero_title = seo_title or site_name

    # 副标题优先用站点自己的文案，其次用 SEO 描述。
    hero_sub = pick_lang(dget(dget(cfg, "about"), "hero").get("subtitle"))
    if not hero_sub:
        hero_sub = desc

    cats_with_products = {dget(p, "category").get("slug") for p in products if p.get("category")}
    cat_links = "".join(
        category_link(c) for c in categories
        if c.get("slug") in cats_with_products
    )

    prod_links = "".join(
        f'<li><a href="/products/{esc(p.get("slug"))}">{esc(pick_lang(p.get("title")))}</a></li>'
        for p in products
    )

    body = (
        '<main class="prerender-main">'
        f'<h1>{esc(hero_title)}</h1>'
        f'<p class="lead">{esc(hero_sub)}</p>'
        f'<section><h2>商品中心</h2><ul class="link-list">{prod_links}</ul>'
        f'<p><a href="/products">查看全部商品 →</a></p></section>'
        f'<section><h2>商品分类</h2><ul class="link-list">{cat_links}</ul></section>'
        f'<section><h2>热门商品</h2>'
        + "".join(product_card(p) for p in products) +
        '</section>'
        '<section><h2>关于 0xSIM</h2>'
        f'<p>{esc(pick_lang(dget(cfg, "about").get("introduction")))}</p>'
        '<p><a href="/about">了解更多 →</a></p></section>'
        f'<section><h2>服务条款与隐私政策</h2><ul class="link-list">'
        '<li><a href="/terms">服务条款</a></li>'
        '<li><a href="/privacy">隐私政策</a></li>'
        '</ul></section>'
        '</main>'
    )

    json_ld = json.dumps({
        "@context": "https://schema.org",
        "@type": "Organization",
        "name": pick_lang(dget(cfg, "brand").get("site_name")) or "0xSIM",
        "url": SITE + "/",
        "logo": logo,
        "description": desc,
        "sameAs": [pick_lang(dget(cfg, "contact").get("telegram"))] if pick_lang(dget(cfg, "contact").get("telegram")) else [],
    }, ensure_ascii=False)

    return seo_title, desc, (body, json_ld)  # type: ignore[return-value]


def build_products_listing(products: list[dict], categories: list[dict]) -> str:
    cats_with_products = {dget(p, "category").get("slug") for p in products if p.get("category")}
    cat_links = "".join(category_link(c) for c in categories if c.get("slug") in cats_with_products)
    cards = "".join(product_card(p) for p in products)
    return (
        '<main class="prerender-main">'
        '<h1>商品中心</h1>'
        f'<section><h2>分类</h2><ul class="link-list">{cat_links}</ul></section>'
        f'<section><h2>全部商品</h2>{cards}</section>'
        '</main>'
    )


def build_category(cat: dict, products: list[dict], all_cats: list[dict]) -> tuple[str, str, str, bool]:
    name = pick_lang(cat.get("name"))
    slug = cat.get("slug") or ""
    mine = [p for p in products if dget(p, "category").get("slug") == slug]
    empty = len(mine) == 0
    if empty:
        desc = f"{name}分类暂无在售商品。0xSIM 提供香港、英国、欧洲、美国、泰国、韩国、日本等地的实体 SIM 卡与 eSIM，免实名、可充值续费，支持 USDT（TRC20 / BEP20）支付。"
    else:
        desc = f"{name}分类在售商品：{'、'.join(pick_lang(p.get('title')) for p in mine)}。0xSIM 全球流量卡，免实名、可充值续费，支持 USDT（TRC20 / BEP20）支付。"
    body = (
        '<main class="prerender-main">'
        f'<h1>{esc(name)}</h1>'
        f'<p class="lead">{esc(desc)}</p>'
    )
    if mine:
        body += f'<section><h2>商品列表</h2>{"".join(product_card(p) for p in mine)}</section>'
    else:
        body += '<section><p>该分类暂无在售商品，欢迎浏览<a href="/products">商品中心</a>查看全部商品。</p></section>'
    others = "".join(category_link(c) for c in all_cats if c.get("slug") != slug)
    body += (f'<section><h2>其他分类</h2><ul class="link-list">{others}</ul></section>'
             '<p><a href="/products">← 返回商品中心</a></p></main>')
    return name, desc, body, empty


def build_product(prod: dict, all_cats: list[dict]) -> tuple[str, str, str, str]:
    title = pick_lang(prod.get("title"))
    desc = product_description(prod)
    slug = prod.get("slug") or ""
    cat = prod.get("category") or {}
    cat_name = pick_lang(cat.get("name"))
    cat_slug = cat.get("slug") or ""
    content_html = strip_scripts(pick_lang(prod.get("content")))
    price = prod.get("price_amount") or ""
    currency = "CNY"
    images = [absolute(i) for i in (prod.get("images") or []) if i]

    body = (
        '<main class="prerender-main">'
        f'<h1>{esc(title)}</h1>'
        f'<p class="price">{esc(price)} {esc(currency)}</p>'
        f'<p class="lead">{esc(desc)}</p>'
    )
    if images:
        body += (f'<img src="{esc(images[0])}" alt="{esc(title)}" '
                 'style="max-width:100%;height:auto;border-radius:12px">')
    if content_html:
        body += f'<section class="product-content">{content_html}</section>'
    body += (
        '<section><h2>商品信息</h2><ul class="link-list">'
        f'<li><a href="/categories/{esc(cat_slug)}">{esc(cat_name)}</a></li>'
        '<li><a href="/products">商品中心</a></li>'
        '</ul></section>'
        '<p><a href="/products">← 返回商品中心</a></p>'
        '</main>'
    )

    json_ld = json.dumps({
        "@context": "https://schema.org",
        "@type": "Product",
        "name": title,
        "url": f"{SITE}/products/{slug}",
        "description": desc,
        "image": images,
        "category": cat_name,
        "offers": {
            "@type": "Offer",
            "price": price,
            "priceCurrency": currency,
            "availability": "https://schema.org/OutOfStock"
            if prod.get("stock_status") == "out_of_stock" else "https://schema.org/InStock",
        },
    }, ensure_ascii=False)

    return title, desc, body, json_ld


def build_about(cfg: dict) -> tuple[str, str, str]:
    about = cfg.get("about", {})
    hero_title = pick_lang(dget(about, "hero").get("title")) or "关于 0xSIM"
    hero_sub = pick_lang(dget(about, "hero").get("subtitle"))
    intro = pick_lang(about.get("introduction"))
    services_title = pick_lang(dget(about, "services").get("title"))
    services = [pick_lang(i) for i in (dget(about, "services").get("items") or [])]
    services = [s for s in services if s]
    contact_title = pick_lang(dget(about, "contact").get("title"))
    contact_text = pick_lang(dget(about, "contact").get("text"))
    telegram = pick_lang(dget(cfg, "contact").get("telegram"))

    body = (
        '<main class="prerender-main">'
        f'<h1>{esc(hero_title)}</h1>'
        + (f'<p class="lead">{esc(hero_sub)}</p>' if hero_sub else "") +
        (f'<section><h2>关于我们</h2><p>{esc(intro)}</p></section>' if intro else "") +
        (f'<section><h2>{esc(services_title or "我们的服务")}</h2><ul class="link-list">'
         + "".join(f'<li>{esc(s)}</li>' for s in services) + '</ul></section>' if services else "") +
        (f'<section><h2>{esc(contact_title or "联系我们")}</h2><p>{esc(contact_text)}</p>'
         + (f'<p><a href="{esc(telegram)}">Telegram 客服</a></p>' if telegram else "") +
         '</section>' if (contact_title or contact_text or telegram) else "") +
        '</main>'
    )
    desc = hero_sub or intro or site_description(cfg)
    return hero_title, desc, body


def build_legal(cfg: dict, kind: str) -> tuple[str, str, str]:
    legal = cfg.get("legal", {})
    if kind == "terms":
        title = "服务条款"
        raw = pick_lang(legal.get("terms"))
    else:
        title = "隐私政策"
        raw = pick_lang(legal.get("privacy"))
    content = strip_scripts(raw)
    plain = text_of(content)
    desc = plain[:180] if plain else site_description(cfg)
    body = (
        '<main class="prerender-main">'
        f'<h1>{esc(title)}</h1>'
        f'<section class="legal-content">{content}</section>'
        '<p><a href="/">← 返回首页</a></p>'
        '</main>'
    )
    return title, desc, body


def build_post_list(cfg: dict, kind: str, posts: list[dict] | None = None) -> tuple[str, str, str]:
    """博客 / 公告列表页。

    有文章时列出文章链接（空态语义交由前端渲染）；无文章时给出空态文案。
    列表为空时该页不进 sitemap 且加 noindex —— 空内容页对搜索引擎没有价值，
    而挂着 noindex 却在 sitemap 里是自相矛盾的信号。
    """
    posts = posts or []
    if kind == "blog":
        title = "博客"
        empty_text = "暂无文章"
    else:
        title = "公告"
        empty_text = "暂无公告"
    desc = f"{title}：0xSIM 全球流量卡最新动态与重要公告，免实名、可充值续费、支持 USDT（TRC20 / BEP20）支付。"

    body = f'<main class="prerender-main"><h1>{esc(title)}</h1>'
    if posts:
        items = "".join(
            f'<li><a href="/blog/{esc(p.get("slug"))}">{esc(pick_lang(p.get("title")))}</a></li>'
            for p in posts
        )
        body += f'<section><h2>{esc(title)}</h2><ul class="link-list">{items}</ul></section>'
    else:
        body += f'<section><p>{esc(empty_text)}</p></section>'
    body += (
        '<section><h2>快速链接</h2><ul class="link-list">'
        '<li><a href="/products">商品中心</a></li>'
        '<li><a href="/about">关于我们</a></li>'
        '<li><a href="/terms">服务条款</a></li>'
        '<li><a href="/privacy">隐私政策</a></li>'
        '</ul></section>'
        '</main>'
    )
    return title, desc, body


def build_404(cfg: dict) -> tuple[str, str, str]:
    title = page_title(cfg, "页面不存在")
    desc = "你访问的页面可能已移动、删除，或链接地址有误。你可以继续浏览 0xSIM 的其他内容。"
    body = (
        '<main class="prerender-main">'
        '<h1>页面不存在</h1>'
        f'<p class="lead">{esc(desc)}</p>'
        '<section><h2>你可能会用到</h2><ul class="link-list">'
        '<li><a href="/">首页</a></li>'
        '<li><a href="/products">商品中心</a></li>'
        '<li><a href="/about">关于我们</a></li>'
        '<li><a href="/terms">服务条款</a></li>'
        '<li><a href="/privacy">隐私政策</a></li>'
        '</ul></section>'
        '</main>'
    )
    return title, desc, body


def build_sitemap(data: dict) -> str:
    """生成 sitemap.xml。

    收录规则与后端 Dujiao-Next 的 sitemap 服务保持一致（静态页 + 启用分类 +
    上架商品 + 已发布文章），但额外排除「没有任何内容的列表页」：
      - 没有商品的分类（泰国 / 韩国 / 日本）
      - 没有任何已发布文章的博客 / 公告列表页
    这些页面对搜索引擎没有价值，而挂着 noindex 却出现在 sitemap 里
    是自相矛盾的信号。等它们有内容了，下次生成会自动放回来。
    """
    cfg = data["config"]
    products = data.get("products") or []
    categories = data.get("categories") or []
    posts_by_type = data.get("posts") or {}
    today = datetime.datetime.now().strftime("%Y-%m-%d")

    urls: list[tuple[str, str, str, str]] = []  # loc, lastmod, changefreq, priority

    # 1. 静态页（博客 / 公告列表页仅在有内容时收录）
    static_pages = [
        ("/", "daily", "1.0"),
        ("/products", "daily", "0.9"),
        ("/about", "monthly", "0.3"),
        ("/terms", "yearly", "0.2"),
        ("/privacy", "yearly", "0.2"),
    ]
    for path, freq, priority in static_pages:
        urls.append((canonical_url(path), today, freq, priority))

    if posts_by_type.get("blog"):
        urls.append((canonical_url("/blog"), today, "weekly", "0.6"))
    if posts_by_type.get("notice"):
        urls.append((canonical_url("/notice"), today, "weekly", "0.5"))

    # 2. 分类：只收录有商品的分类
    cats_with_products = {dget(p, "category").get("slug") for p in products if p.get("category")}
    for cat in categories:
        slug = cat.get("slug") or ""
        if not slug or slug not in cats_with_products:
            continue
        urls.append((canonical_url(f"/categories/{slug}"), today, "weekly", "0.7"))

    # 3. 商品
    for prod in products:
        slug = prod.get("slug") or ""
        if not slug:
            continue
        urls.append((canonical_url(f"/products/{slug}"), today, "daily", "0.8"))

    # 4. 已发布的文章（blog 与 notice 共用 /blog/:slug 详情页）
    for post_type, items in posts_by_type.items():
        for post in items or []:
            slug = post.get("slug") or ""
            if not slug:
                continue
            urls.append((canonical_url(f"/blog/{slug}"), today, "monthly", "0.5"))

    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ]
    for loc, lastmod, freq, priority in urls:
        lines += [
            "  <url>",
            f"    <loc>{esc(loc)}</loc>",
            f"    <lastmod>{lastmod}</lastmod>",
            f"    <changefreq>{freq}</changefreq>",
            f"    <priority>{priority}</priority>",
            "  </url>",
        ]
    lines.append("</urlset>")
    return "\n".join(lines) + "\n"


def build_nginx_map(products: list[dict], categories: list[dict]) -> str:
    """生成 nginx map：区分“真实存在的资源”与“不存在的 slug”。

    nginx 用这两个 map 判断某个 /products/<slug> 或 /categories/<slug> 是否是真实资源：
    真实资源但预渲染文件缺失 → 回退给 Dujiao-Next（避免新上架商品直接 404）；
    不存在的 slug → 返回 404，不再返回 200 的空壳。
    """
    lines = [
        "# 本文件由 /opt/dujiao-tools/prerender_0xsim.py 自动生成，请勿手工编辑。",
        f"# 生成时间: {__import__('datetime').datetime.now().isoformat(timespec='seconds')}",
        "",
        "map $uri $known_product {",
        "    default 0;",
    ]
    for p in products:
        slug = (p.get("slug") or "").strip()
        if slug:
            lines.append(f'    "~^/products/{slug}(/|$)" 1;')
    lines += ["}", "", "map $uri $known_category {", "    default 0;"]
    cats_with_products = {dget(p, "category").get("slug") for p in products if p.get("category")}
    for c in categories:
        slug = (c.get("slug") or "").strip()
        if not slug:
            continue
        if slug not in cats_with_products:
            # 空分类（无在售商品）不再宣告为真实资源：其预渲染页是 noindex 空壳，
            # 留在 map 里会让 nginx 回退到预渲染空页而不是给 404。
            continue
        lines.append(f'    "~^/categories/{slug}(/|$)" 1;')
    lines += ["}", ""]
    return "\n".join(lines)


def build_llms_txt(cfg: dict, products: list[dict]) -> str:
    site_name = pick_lang(dget(cfg, "brand").get("site_name")) or "0xSIM"
    brand_desc = pick_lang(dget(cfg, "brand").get("site_description"))
    intro = ("面向 Web3 与 AI 用户的全球流量卡，提供香港、英国、欧洲等地的实体 SIM 卡与 eSIM，"
             "免实名、可充值续费、支持 USDT（TRC20 / BEP20）")
    telegram = pick_lang(dget(cfg, "contact").get("telegram"))

    lines = [
        f"# {site_name}",
        "",
        intro,
        "",
        "## 商品",
        "",
    ]
    for p in products:
        title = pick_lang(p.get("title"))
        desc = pick_lang(p.get("description"))
        lines.append(f"- {title} — {SITE}/products/{p.get('slug')}")
        lines.append(f"  {desc}")
    lines += [
        "",
        "## 站点",
        "",
        f"- 商品中心: {SITE}/products",
        f"- 关于我们: {SITE}/about",
        f"- 服务条款: {SITE}/terms",
        f"- 隐私政策: {SITE}/privacy",
        "",
    ]
    if telegram:
        lines += [f"Telegram 客服: {telegram}", ""]
    if brand_desc:
        lines += [f"({brand_desc})", ""]
    return "\n".join(lines)


# ---------------------------------------------------------------- 主流程

def generate(template: str, data: dict, outdir: str) -> list[str]:
    cfg = data["config"]
    products = data["products"]
    categories = data["categories"]
    banners = data["banners"]

    site_title_cache["name"] = pick_lang(dget(cfg, "brand").get("site_name")) or "0xSIM"
    site_logo = absolute(pick_lang(dget(cfg, "brand").get("site_logo")))
    default_og = site_logo

    written: list[str] = []

    def write(rel: str, content: str) -> None:
        path = os.path.join(outdir, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(content)
        os.chmod(path, 0o644)
        written.append(rel)

    # --- 静态页 ---
    home_title, home_desc, home_payload = build_home(cfg, products, categories, banners)
    home_body, home_jsonld = home_payload
    write("index.html", render_html(
        template, title=home_title, description=home_desc, canonical=canonical_url("/"),
        og_type="website", og_image=default_og, body=home_body, json_ld=home_jsonld))

    products_title = page_title(cfg, "商品中心")
    products_desc = site_description(cfg)
    write("products.html", render_html(
        template, title=products_title, description=products_desc, canonical=canonical_url("/products"),
        og_type="website", og_image=default_og, body=build_products_listing(products, categories)))

    for kind, path in (("blog", "/blog"), ("notice", "/notice")):
        posts_of_kind = (data.get("posts") or {}).get(kind) or []
        t, d, b = build_post_list(cfg, kind, posts_of_kind)
        # 空列表页：加 noindex，且不进 sitemap（见 build_sitemap）。
        extra = ['<meta name="robots" content="noindex,follow">'] if not posts_of_kind else []
        write(STATIC_PAGES[path], render_html(
            template, title=page_title(cfg, t), description=d, canonical=canonical_url(path),
            og_type="website", og_image=default_og, body=b, extra_meta=extra))

    about_title, about_desc, about_body = build_about(cfg)
    write("about.html", render_html(
        template, title=page_title(cfg, "关于"), description=about_desc,
        canonical=canonical_url("/about"), og_type="website", og_image=default_og, body=about_body))

    for kind, path in (("terms", "/terms"), ("privacy", "/privacy")):
        t, d, b = build_legal(cfg, kind)
        write(STATIC_PAGES[path], render_html(
            template, title=page_title(cfg, t), description=d, canonical=canonical_url(path),
            og_type="website", og_image=default_og, body=b))

    # --- 分类页 ---
    for cat in categories:
        slug = cat.get("slug") or ""
        if not slug:
            continue
        name, desc, body, empty = build_category(cat, products, categories)
        extra = ['<meta name="robots" content="noindex,follow">'] if empty else []
        write(os.path.join("categories", slug + ".html"), render_html(
            template, title=page_title(cfg, name), description=desc,
            canonical=canonical_url(f"/categories/{slug}"), og_type="website",
            og_image=default_og, body=body, extra_meta=extra))

    # --- 商品页 ---
    for prod in products:
        slug = prod.get("slug") or ""
        if not slug:
            continue
        title, desc, body, json_ld = build_product(prod, categories)
        og_image = absolute((prod.get("images") or [""])[0]) if prod.get("images") else default_og
        write(os.path.join("products", slug + ".html"), render_html(
            template, title=title, description=desc,
            canonical=canonical_url(f"/products/{slug}"), og_type="product",
            og_image=og_image, body=body, json_ld=json_ld, json_ld_in_app=True))

    # --- 404 与 llms.txt ---
    t404, d404, b404 = build_404(cfg)
    write("404.html", render_html(
        template, title=t404, description=d404, canonical=canonical_url("/"),
        og_type="website", og_image=default_og, body=b404,
        extra_meta=['<meta name="robots" content="noindex,follow">']))

    write("llms.txt", build_llms_txt(cfg, products))
    write("nginx-map.conf", build_nginx_map(products, categories))
    write("sitemap.xml", build_sitemap(data))

    return written


REQUIRED_PATHS = [
    "index.html", "products.html", "blog.html", "notice.html", "about.html",
    "terms.html", "privacy.html", "404.html", "llms.txt",
]


def validate(outdir: str, written: list[str]) -> list[str]:
    """校验每个生成的 HTML 都有非空 title / description / canonical / h1。"""
    problems: list[str] = []
    for rel in written:
        path = os.path.join(outdir, rel)
        if not rel.endswith(".html"):
            continue
        with open(path, encoding="utf-8") as fh:
            doc = fh.read()
        if "<title></title>" in doc or "<title>" not in doc:
            problems.append(f"{rel}: title 缺失")
        m = re.search(r'<title>(.*?)</title>', doc, re.S)
        if not m or not m.group(1).strip():
            problems.append(f"{rel}: title 为空")
        m = re.search(r'<meta name="description" content="(.*?)">', doc, re.S)
        if not m or not m.group(1).strip():
            problems.append(f"{rel}: description 为空")
        m = re.search(r'<link rel="canonical" href="(.*?)">', doc, re.S)
        if not m or not m.group(1).strip():
            problems.append(f"{rel}: canonical 为空")
        if not re.search(r"<h1[\s>]", doc):
            problems.append(f"{rel}: h1 缺失")
        if '<div id="app">' not in doc:
            problems.append(f"{rel}: 缺少 #app 容器")
        if 'lang="' + LANG + '"' not in doc:
            problems.append(f"{rel}: html lang 不是 {LANG}")
        # 正文必须在 #app 之外的 ox-prerender-root 内：
        # 放在 #app 内会被 Vue 挂载清空，产生「预渲染消失 -> 空白」的首屏空白。
        root_start = doc.find('<div id="ox-prerender-root"')
        app_start = doc.find('<div id="app">')
        h1 = doc.find("<h1")
        if root_start == -1:
            problems.append(f"{rel}: 缺少 #ox-prerender-root 容器")
        elif h1 < root_start:
            problems.append(f"{rel}: h1 不在 #ox-prerender-root 内")
        if app_start != -1 and root_start != -1 and root_start > app_start:
            problems.append(f"{rel}: #ox-prerender-root 必须在 #app 之前")
        # 接管脚本必须存在，否则预渲染内容永远不会被移除
        if "ox-mounted" not in doc:
            problems.append(f"{rel}: 缺少 ox-mounted 接管脚本")
    for rel in REQUIRED_PATHS:
        if rel not in written:
            problems.append(f"缺少必需文件 {rel}")
    return problems


def main() -> int:
    ap = argparse.ArgumentParser(description="0xSIM 站点预渲染生成器")
    ap.add_argument("--out", default="/var/www/0xsim-prerender")
    ap.add_argument("--data-root", default="/var/www/0xsim-prerender-data")
    ap.add_argument("--map-out", default="/etc/nginx/conf.d/0xsim-prerender-map.conf",
                    help="nginx map 文件输出路径（必须放在不会被整体替换的目录）")
    ap.add_argument("--site", default=SITE)
    ap.add_argument("--template-url", default="http://127.0.0.1:8080/index.html",
                    help="模板来源（默认直连后端，避开 nginx 预渲染自引用死循环）")
    ap.add_argument("--dry-run", action="store_true", help="只生成到临时目录并校验，不切换正式目录")
    ap.add_argument("--keep", type=int, default=5, help="保留的历史版本数")
    args = ap.parse_args()

    # 模板来源：优先从后端直取，避免自引用死循环。
    # nginx 的 /index.html 由预渲染目录直接返回，若从这里取模板，
    # 模板会一直是上一轮的预渲染产物（bundle 文件名被锁死），
    # 新版 bundle 永远上不了线。直连后端拿到的才是当前二进制的真实 HTML。
    template = ""
    for tpl_url in (args.template_url, f"{args.site.rstrip('/')}/index.html"):
        if not tpl_url:
            continue
        try:
            candidate = http_get(tpl_url).decode("utf-8", "ignore")
        except Exception as exc:  # noqa: BLE001
            print(f"模板来源 {tpl_url} 取失败: {exc}", file=sys.stderr)
            continue
        if "<head" in candidate.lower():
            template = candidate
            print(f"模板来源: {tpl_url}")
            break
    if not template:
        raise SystemExit("模板异常：拿不到 <head>")

    data = load_data(args.site)

    outdir = os.path.abspath(args.out)          # 软链：/var/www/0xsim-prerender -> data/<ts>
    dataroot = os.path.abspath(args.data_root)
    os.makedirs(dataroot, exist_ok=True)

    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    version_dir = os.path.join(dataroot, stamp)
    tmpdir = tempfile.mkdtemp(prefix=".tmp-", dir=dataroot)
    try:
        written = generate(template, data, tmpdir)
        problems = validate(tmpdir, written)
        if problems:
            for p in problems:
                print("校验失败:", p, file=sys.stderr)
            print(f"生成中止，共 {len(problems)} 项问题，正式目录未改动", file=sys.stderr)
            return 1
        print(f"生成完成：{len(written)} 个文件，校验通过")
        for rel in sorted(written):
            size = os.path.getsize(os.path.join(tmpdir, rel))
            print(f"  {rel:44s} {size:>7d} B")

        # nginx map：写到固定路径（不能放在会被替换的目录里）
        if args.map_out:
            map_path = os.path.abspath(args.map_out)
            map_tmp = map_path + ".tmp"
            with open(map_tmp, "w", encoding="utf-8") as fh:
                fh.write(open(os.path.join(tmpdir, "nginx-map.conf"), encoding="utf-8").read())
            os.chmod(map_tmp, 0o644)
            os.replace(map_tmp, map_path)
            print(f"nginx map 已更新：{map_path}")

        if args.dry_run:
            print("--dry-run：正式目录未改动")
            return 0

        # 原子切换：版本目录落盘 → 软链替换
        os.chmod(tmpdir, 0o755)
        os.rename(tmpdir, version_dir)
        tmpdir = ""
        link_tmp = outdir + ".newlink"
        if os.path.islink(link_tmp) or os.path.exists(link_tmp):
            os.remove(link_tmp)
        os.symlink(version_dir, link_tmp)
        if os.path.isdir(outdir) and not os.path.islink(outdir):
            # 旧版布局：实目录 → 先移走再放软链
            shutil.rmtree(outdir, ignore_errors=True)
        os.replace(link_tmp, outdir)   # 原子替换软链
        print(f"已切换正式目录：{outdir} -> {version_dir}")

        # 清理历史版本
        versions = sorted((d for d in os.listdir(dataroot) if os.path.isdir(os.path.join(dataroot, d))),
                           reverse=True)
        for old in versions[args.keep:]:
            shutil.rmtree(os.path.join(dataroot, old), ignore_errors=True)
            print(f"  清理旧版本：{old}")
        return 0
    finally:
        if tmpdir and os.path.isdir(tmpdir):
            shutil.rmtree(tmpdir, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
