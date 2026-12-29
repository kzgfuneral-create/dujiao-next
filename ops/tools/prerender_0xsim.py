#!/usr/bin/env python3
"""Generate 0xSIM prerender HTML using the filenames nginx already serves.

Production nginx looks up:
  /                 -> /index.html
  /about            -> /about.html
  /products         -> /products.html
  /products/<slug>  -> /products/<slug>.html
  /categories/<slug>-> /categories/<slug>.html
  /terms            -> /terms.html
  /privacy          -> /privacy.html
  /blog             -> /blog.html
  /notice           -> /notice.html
  404               -> /404.html
  /sitemap.xml      -> /sitemap.xml

Directory layouts such as about/index.html are not served by that config.
This generator writes the flat files above, keeps og:image / twitter tags /
JSON-LD, and corrects stale region and 免实名 / 插卡即用 copy.
Empty blog/notice pages are generated so nginx still finds them, but they
stay out of sitemap.xml.
"""
from __future__ import annotations

import argparse
import html
import json
import re
import shutil
import urllib.request
from datetime import date
from pathlib import Path

EMPTY_CATEGORY_SLUGS = {"thailand", "korea", "japan"}
ASSET_TAG_RE = (
    r'<script\b[^>]*?src=\"/assets/[^\"]*\"[^>]*?>[\s\S]*?</script>'
    r'|<link\b[^>]*?href=\"/assets/[^\"]*\"[^>]*?>'
)

SITE = "https://0xsim.shop"
DEFAULT_OG_IMAGE = f"{SITE}/uploads/common/2026/12/7ec3e40a-97c6-4eb4-84d0-8a4fb9d49a23.png"


def fetch_json(url: str):
    with urllib.request.urlopen(url, timeout=20) as resp:
        payload = json.load(resp)
    return payload.get("data", payload)


def localized(raw: object, locale: str = "zh-CN") -> str:
    if isinstance(raw, str):
        return raw
    if not isinstance(raw, dict):
        return ""
    for key in (locale, "zh-CN", "zh-TW", "en-US"):
        value = raw.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return ""


def sanitize(text: str, locale: str = "zh-CN") -> str:
    # 「插卡即用」的替换结果要跟随语言：繁体不能出现简体「收货后按说明启用」。
    if locale == "zh-TW":
        plug_and_use = "收貨後按說明啟用"
    elif locale == "en-US":
        plug_and_use = "Activate after delivery"
    else:
        plug_and_use = "收货后按说明启用"
    replacements = (
        ("香港、日本、韩国、泰国、美国与欧洲", "香港、英国及欧洲、美国"),
        ("覆盖香港、日本、韩国、泰国、美国与欧洲", "覆盖香港、英国及欧洲、美国"),
        ("香港、英国、欧洲实体 SIM 卡", "香港、英国及欧洲、美国实体 SIM 卡"),
        ("香港、英国、欧洲(?!、美国)", "香港、英国及欧洲、美国"),
        ("香港、日本、韓國、泰國、美國與歐洲", "香港、英國及歐洲、美國"),
        ("Hong Kong, Japan, Korea, Thailand, the United States and Europe", "Hong Kong, the UK & Europe, and the United States"),
        ("Coverage across Hong Kong, Japan, Korea, Thailand, the United States and Europe", "Coverage across Hong Kong, the UK & Europe, and the United States"),
        ("免实名注册、插卡即用", "支持游客下单"),
        ("免实名注册，插卡即用，无需提供身份信息", "支持游客直接下单，无需先注册账号"),
        ("免實名註冊，插卡即用，無需提供身分資訊", "支援訪客直接下單，無需先註冊帳號"),
        ("免实名、可充值续费", "可充值续费"),
        ("免實名、可充值續費", "可儲值續費"),
        ("免实名；", ""),
        ("免实名，插卡即用", plug_and_use),
        ("插卡即用", plug_and_use),
        ("免实名注册", "支持游客下单"),
        ("免实名", ""),
        ("No real-name registration, top-up", "Guest checkout, top-up"),
        ("no real-name registration, top-up", "guest checkout, top-up"),
        ("No real-name registration — plug and use, no identity documents required", "Guest checkout — no account required"),
        ("同一商品下单时备注即可", "请在结算页选择实体卡或 eSIM"),
        ("（续费约 3 美元/月）", ""),
        ("（续费约 5 美元/月）", ""),
        ("（续费约 8 美元/月）", ""),
    )
    for old, new in replacements:
        text = text.replace(old, new)
    return text.strip()


def repair_orphan_list_items(markup: str) -> str:
    """Wrap consecutive <li> nodes that sit outside <ul>/<ol>."""
    if not markup or "<li" not in markup:
        return markup
    parts = re_split_tags(markup)
    out: list[str] = []
    list_depth = 0
    orphan: list[str] = []

    def flush_orphan() -> None:
        if not orphan:
            return
        out.append("<ul>")
        out.extend(orphan)
        out.append("</ul>")
        orphan.clear()

    for part in parts:
        lower = part.lower()
        if lower.startswith("<ul") or lower.startswith("<ol"):
            flush_orphan()
            list_depth += 1
            out.append(part)
            continue
        if lower.startswith("</ul") or lower.startswith("</ol"):
            flush_orphan()
            list_depth = max(0, list_depth - 1)
            out.append(part)
            continue
        if list_depth == 0 and (lower.startswith("<li") or lower.startswith("</li") or (orphan and not part.strip().startswith("<"))):
            orphan.append(part)
            continue
        flush_orphan()
        out.append(part)
    flush_orphan()
    return "".join(out)


def re_split_tags(markup: str) -> list[str]:
    return re.split(r"(<[^>]+>)", markup)


def unique_service_items(items: list) -> list[str]:
    seen_guest_checkout = False
    result: list[str] = []
    for item in items:
        text = sanitize(localized(item))
        if not text:
            continue
        guest_checkout = ("游客" in text or "访客" in text) and ("下单" in text or "注册" in text)
        if guest_checkout:
            if seen_guest_checkout:
                continue
            seen_guest_checkout = True
            text = "访客可直接下单，无需注册账号"
        result.append(text)
    return result


# 需要兜底显示名的分类 slug → 三语文案（与前端 storefrontCategoryNames.ts 保持一致）
CATEGORY_DISPLAY_NAMES = {
    "us-eu": {
        "zh-CN": "英国及欧洲",
        "zh-TW": "英國及歐洲",
        "en-US": "UK & Europe",
    },
}


def category_name(category: dict, locale: str = "zh-CN") -> str:
    slug = str(category.get("slug") or "")
    fallback = CATEGORY_DISPLAY_NAMES.get(slug, {}).get(locale)
    if fallback:
        return fallback
    name = sanitize(localized(category.get("name"), locale), locale)
    # 接口名称为空或干脆等于 slug 时用兜底文案，避免把 us-eu 直接展示出去
    if not name or name.lower() == slug.lower():
        return CATEGORY_DISPLAY_NAMES.get(slug, {}).get(locale) or name
    return name


def abs_url(path: str) -> str:
    value = str(path or "").strip()
    if not value:
        return DEFAULT_OG_IMAGE
    if value.startswith("http://") or value.startswith("https://"):
        return value
    if not value.startswith("/"):
        value = "/" + value
    return SITE + value


def json_ld(payload: dict) -> str:
    return '<script type="application/ld+json">' + json.dumps(payload, ensure_ascii=False) + "</script>"


def page(
    title: str,
    description: str,
    canonical: str,
    body: str,
    asset_tags: str,
    *,
    og_image: str = DEFAULT_OG_IMAGE,
    og_type: str = "website",
    robots: str = "",
    extra_head: str = "",
    body_prefix: str = "",
) -> str:
    safe_title = html.escape(sanitize(title))
    safe_desc = html.escape(sanitize(description).replace("\n", " "))
    robots_tag = f'<meta name="robots" content="{html.escape(robots)}">\n' if robots else ""
    # 主题样式 + ox-ready 必须恰好注入一次：先按精确字符串清掉旧副本再补一份。
    asset_tags = ensure_theme_tags(asset_tags)
    return f"""<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  {asset_tags}
<!--prerender:head-->
<title>{safe_title}</title>
<meta name="description" content="{safe_desc}">
<link rel="canonical" href="{html.escape(canonical)}">
{robots_tag}<meta property="og:title" content="{safe_title}">
<meta property="og:description" content="{safe_desc}">
<meta property="og:url" content="{html.escape(canonical)}">
<meta property="og:type" content="{html.escape(og_type)}">
<meta property="og:site_name" content="0xSIM">
<meta property="og:image" content="{html.escape(og_image)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{safe_title}">
<meta name="twitter:description" content="{safe_desc}">
<meta name="twitter:image" content="{html.escape(og_image)}">
{extra_head}<!--/prerender:head-->
</head>
<body class="ox-prerender">
  <div id="ox-prerender-root" class="ox-prerender-root">{body_prefix}<main class="prerender-main">{body}</main></div>
  <div id="app"></div>
  {PRERENDER_TAKEOVER_SCRIPT}
</body>
</html>
"""


def product_card(product: dict) -> str:
    slug = html.escape(str(product.get("slug") or ""))
    title = html.escape(sanitize(localized(product.get("title"))))
    desc = html.escape(sanitize(localized(product.get("description"))))
    price = html.escape(str(product.get("price_amount") or ""))
    images = product.get("images") or []
    image = ""
    if isinstance(images, list) and images:
        image = (
            f'<img src="{html.escape(abs_url(str(images[0])))}" alt="{title}" '
            'style="max-width:100%;height:auto;border-radius:12px">'
        )
    return (
        f'<article class="product-card"><h3><a href="/products/{slug}">{title}</a></h3>'
        f"{image}<p>{desc}</p><p class=\"price\">{price} CNY</p></article>"
    )


def write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


# 从仓库模板里抽取注入块：theme.css link + 其紧跟的 ox-ready 脚本。
# 只认 ox-ready 这段脚本（ox-ready 标记 + MutationObserver 特征），
# 不匹配任意 script，避免把模板里其它紧跟的脚本一起抽走。
EXTRA_ASSET_RE = re.compile(
    r'<link[^>]*href="/uploads/wl/theme\.css[^\"]*"[^>]*>'
    r'(?:<script[^>]*>(?:(?!</script>).)*?ox-ready(?:(?!</script>).)*?</script>)?',
    re.S,
)

# 匹配任意版本号的 theme.css link，用于生成前把旧版本副本清干净，
# 避免页面上出现多份 theme.css。
#
# 注意：这里只匹配 link 本身，不能顺带把后面紧跟的任意 <script> 一起吃掉。
# 注入块里的 ox-ready 脚本是唯一需要一起移除的脚本，但它只出现在 theme.css
# link 的紧后方；若这里用「link + 任意 script」，就会误删页面上其它紧跟的脚本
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
#   Vue 3 在 app.mount(container) 之后会把 app 实例挂到 container.__vue_app__
#   （见 @vue/runtime-core 的 mount() 实现：rootContainer.__vue_app__ = app）。
#   这里用 MutationObserver 监听 #app 子树，一旦发现 __vue_app__，
#   再等两帧（requestAnimationFrame）确保已绘制，然后移除预渲染根容器。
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

# 预渲染页必须与线上 SPA 页（/cart、/guest/orders）用同一份主题样式，
# 否则直接打开预渲染页会看到冷灰紫背景 + 蓝色按钮。
# 下面的常量是 ops/prerender/*.html 里注入块的唯一来源：
#   - THEME_ASSET_TAGS：完整注入块（theme.css + ox-ready）
#   - THEME_LINK_TAGS / THEME_SCRIPT_TAGS：拆成精确字符串，用于按字符串幂等去重
#     （不要改成正则，转义很容易踩坑；也不要写成普通字符串，否则会被逐字符替换）
THEME_ASSET_TAGS = (
    '<link rel="stylesheet" href="/uploads/wl/theme.css?v=20261226a">'
    '<script>(function(){function r(){var im=document.querySelectorAll("header a img");'
    'for(var k=0;k<im.length;k++){if((im[k].getAttribute("src")||"").indexOf("/uploads/")>=0){'
    'document.documentElement.classList.add("ox-ready");if(o)o.disconnect();return;}}}'
    'var o=new MutationObserver(r);o.observe(document.documentElement,{childList:true,subtree:true});'
    'r();setTimeout(function(){document.documentElement.classList.add("ox-ready");},8000);})();</script>'
)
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


def strip_theme_tags(text: str) -> str:
    """去掉上一轮注入的 theme.css / ox-ready，保证重复生成不叠加。

    除了按精确字符串去重，这里还要按「任意版本号」的 theme.css link 清理：
    之前的生成结果里可能残留旧版本号（例如 v=20261218d）的 link，
    只按新版本字符串去重会把旧副本留下来，页面上就会出现两份 theme.css。
    """
    for old in THEME_LINK_TAGS:
        text = text.replace(old, "")
    for old in THEME_SCRIPT_TAGS:
        text = text.replace(old, "")
    # 清理任意版本号的 theme.css link（带或不带随后的 ox-ready script）
    text = THEME_LINK_ANY_RE.sub("", text)
    return text


def ensure_theme_tags(asset_tags: str) -> str:
    """确保 asset_tags 里恰好有一份 theme.css + ox-ready 注入块。"""
    cleaned = strip_theme_tags(asset_tags)
    if not cleaned.strip():
        return THEME_ASSET_TAGS
    return cleaned.rstrip() + chr(10) + chr(10) + THEME_ASSET_TAGS


def extra_asset_tags() -> str:
    """抽仓库 ops/prerender/*.html 里的 theme.css + ox-ready 注入块。

    这些是站点自定义样式与「图片加载完成后再显示」的开关，生成器不产，
    以前靠发布时手工注入，很容易漏。这里直接从仓库模板读，保证每次生成都带上。
    """
    here = Path(__file__).resolve().parent.parent / "prerender"
    if not here.is_dir():
        return ""
    for f in sorted(here.rglob("*.html")):
        try:
            text = f.read_text(encoding="utf-8")
        except OSError:
            continue
        m = EXTRA_ASSET_RE.search(text)
        if m:
            return m.group(0).strip()
    return ""


def asset_tags_from_shell(shell_path: str) -> str:
    if not shell_path:
        return ""
    shell = Path(shell_path).read_text(encoding="utf-8")
    start = shell.find("<script data-cfasync")
    end = shell.find("<!--prerender:head-->")
    if start >= 0 and end > start:
        return shell[start:end].strip()
    # 后端 /index.html 这类 shell 没有 prerender 标记：直接抓出 <head> 里的
    # 所有资源标签（script / modulepreload / stylesheet），保证资源名与新构建一致。
    # 注意 <title> 可能出现在资源标签之前，不能用「<title> 之前」做切片边界。
    head_start = shell.find("<head>")
    head_end = shell.find("</head>")
    if head_start >= 0 and head_end > head_start:
        head = shell[head_start + len("<head>"):head_end]
        tags = re.findall(ASSET_TAG_RE, head)
        if tags:
            return "\n".join(t.strip() for t in tags)
    return ""


def sitemap_xml(urls: list[tuple[str, str, str]]) -> str:
    today = date.today().isoformat()
    parts = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ]
    for loc, freq, priority in urls:
        parts.extend(
            [
                "  <url>",
                f"    <loc>{html.escape(loc)}</loc>",
                f"    <lastmod>{today}</lastmod>",
                f"    <changefreq>{freq}</changefreq>",
                f"    <priority>{priority}</priority>",
                "  </url>",
            ]
        )
    parts.append("</urlset>")
    return "\n".join(parts) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("root", help="output directory")
    parser.add_argument("--api", default=SITE)
    parser.add_argument("--shell", default="", help="existing prerender HTML whose SPA asset tags should be reused")
    args = parser.parse_args()

    api = args.api.rstrip("/")
    products_payload = fetch_json(f"{api}/api/v1/public/products")
    products = products_payload if isinstance(products_payload, list) else (
        products_payload.get("items") or products_payload.get("list") or products_payload.get("products") or []
    )
    categories_payload = fetch_json(f"{api}/api/v1/public/categories")
    categories = categories_payload if isinstance(categories_payload, list) else (
        categories_payload.get("items") or categories_payload.get("list") or []
    )
    config = fetch_json(f"{api}/api/v1/public/config")
    if not isinstance(config, dict):
        config = {}

    sold_category_ids = {p.get("category_id") for p in products}
    visible_categories = []
    for category in categories:
        slug = str(category.get("slug") or "")
        if slug in EMPTY_CATEGORY_SLUGS:
            continue
        if category.get("id") not in sold_category_ids:
            continue
        visible_categories.append(category)

    brand = config.get("brand") or {}
    seo = config.get("seo") or {}
    about = config.get("about") or {}
    legal = config.get("legal") or {}
    site_title = localized(seo.get("title")) or "0xSIM · 全球流量卡一站购齐｜香港/英国/欧洲/美国实体 SIM · 支持 USDT"
    # 首页 H1 用「站点自己的标题」，不能取轮播 banner 的商品标题，也不能用
    # 「关于 0xSIM」（那是关于页 hero 的标题）。
    # seo.title 形如「0xSIM · 全球流量卡一站购齐｜香港/英国/欧洲/美国实体 SIM · 支持 USDT」，
    # 取第一个「｜」之前的部分作为首页 H1。
    site_name = localized(brand.get("site_name")) or "0xSIM"
    home_h1 = site_name
    _seo_head = str(site_title).split("｜")[0].split("|")[0].strip()
    if _seo_head:
        home_h1 = _seo_head
    home_lead = localized((about.get("hero") or {}).get("subtitle")) or sanitize(site_desc)
    site_desc = sanitize(localized(seo.get("description")) or "0xSIM 流量卡：香港、英国及欧洲、美国实体 SIM，支持游客下单、可充值续费，支持 USDT 支付。")
    og_image = abs_url(str(brand.get("site_logo") or DEFAULT_OG_IMAGE))
    asset_tags = asset_tags_from_shell(args.shell)
    extra_tags = extra_asset_tags()
    if extra_tags:
        asset_tags = (asset_tags + chr(10) + chr(10) + extra_tags).strip()
    # 主题样式 + ox-ready 由 page() 统一保证恰好一份（这里先清掉旧副本，避免叠加）。
    asset_tags = ensure_theme_tags(asset_tags)

    root = Path(args.root)
    if root.exists():
        shutil.rmtree(root)
    root.mkdir(parents=True, exist_ok=True)

    product_links = "".join(
        f'<li><a href="/products/{html.escape(str(p.get("slug") or ""))}">{html.escape(sanitize(localized(p.get("title"))))}</a></li>'
        for p in products
    )
    category_links = "".join(
        f'<li><a href="/categories/{html.escape(str(c.get("slug") or ""))}">{html.escape(category_name(c))}</a></li>'
        for c in visible_categories
    )
    cards = "".join(product_card(p) for p in products)
    org_ld = json_ld(
        {
            "@context": "https://schema.org",
            "@type": "Organization",
            "name": "0xSIM",
            "url": f"{SITE}/",
            "logo": og_image,
            "description": site_desc,
            "sameAs": ["https://t.me/SIMCard_Niko"],
        }
    )
    home_body = (
        f"<h1>{html.escape(home_h1)}</h1>"
        f'<p class="lead">{html.escape(home_lead)}</p>'
        f'<section><h2>商品中心</h2><ul class="link-list">{product_links}</ul>'
        '<p><a href="/products">查看全部商品 →</a></p></section>'
        f'<section><h2>商品分类</h2><ul class="link-list">{category_links}</ul></section>'
        f'<section><h2>热门商品</h2>{cards}</section>'
        "<section><h2>关于 0xSIM</h2><p>0xSIM 专注为跨境用户、AI 服务重度用户与 Web3 从业者提供香港、英国及欧洲、美国的实体 SIM 卡与 eSIM。"
        "支持游客下单，可充值续费与流量包加购。</p><p><a href=\"/about\">了解更多 →</a></p></section>"
        '<section><h2>服务条款与隐私政策</h2><ul class="link-list"><li><a href="/terms">服务条款</a></li>'
        '<li><a href="/privacy">隐私政策</a></li></ul></section>'
    )
    write(
        root / "index.html",
        page(site_title, site_desc, f"{SITE}/", home_body, asset_tags, og_image=og_image, extra_head=org_ld + "\n"),
    )

    about_title = sanitize(localized((about.get("hero") or {}).get("title")) or "关于 0xSIM")
    about_lead = sanitize(localized((about.get("hero") or {}).get("subtitle")))
    about_intro = sanitize(localized(about.get("introduction")))
    service_items = "".join(
        f"<li>{html.escape(item)}</li>"
        for item in unique_service_items((about.get("services") or {}).get("items") or [])
    )
    contact_text = sanitize(localized((about.get("contact") or {}).get("text")))
    about_body = (
        f"<h1>{html.escape(about_title)}</h1>"
        f'<p class="lead">{html.escape(about_lead)}</p>'
        f"<section><h2>关于我们</h2><p>{html.escape(about_intro).replace(chr(10), '<br>')}</p></section>"
        f"<section><h2>{html.escape(sanitize(localized((about.get('services') or {}).get('title')) or '为什么选择 0xSIM'))}</h2>"
        f'<ul class="link-list">{service_items}</ul></section>'
        f"<section><h2>联系我们</h2><p>{html.escape(contact_text).replace(chr(10), '<br>')}</p>"
        '<p><a href="https://t.me/SIMCard_Niko">Telegram 客服</a></p></section>'
    )
    write(
        root / "about.html",
        page(f"关于 - {site_title}", about_lead or site_desc, f"{SITE}/about", about_body, asset_tags, og_image=og_image),
    )

    products_body = (
        "<h1>商品中心</h1>"
        f'<section><h2>分类</h2><ul class="link-list">{category_links}</ul></section>'
        f'<section><h2>全部商品</h2>{cards}</section>'
    )
    write(
        root / "products.html",
        page(f"商品中心 - {site_title}", site_desc, f"{SITE}/products", products_body, asset_tags, og_image=og_image),
    )

    for category in visible_categories:
        slug = str(category.get("slug") or "")
        name = category_name(category)
        cat_products = [p for p in products if p.get("category_id") == category.get("id")]
        if not cat_products:
            continue
        other_links = "".join(
            f'<li><a href="/categories/{html.escape(str(c.get("slug") or ""))}">{html.escape(category_name(c))}</a></li>'
            for c in visible_categories
            if str(c.get("slug") or "") != slug
        )
        titles = "、".join(sanitize(localized(p.get("title"))) for p in cat_products)
        lead = f"{name}分类在售商品：{titles}。0xSIM 支持游客下单、可充值续费，支持 USDT（TRC20 / BEP20）支付。"
        body = (
            f"<h1>{html.escape(name)}</h1>"
            f'<p class="lead">{html.escape(lead)}</p>'
            f'<section><h2>商品列表</h2>{"".join(product_card(p) for p in cat_products)}</section>'
            f'<section><h2>其他分类</h2><ul class="link-list">{other_links}</ul></section>'
            '<p><a href="/products">← 返回商品中心</a></p>'
        )
        write(
            root / "categories" / f"{slug}.html",
            page(f"{name} - {site_title}", lead, f"{SITE}/categories/{slug}", body, asset_tags, og_image=og_image),
        )

    category_by_id = {c.get("id"): c for c in visible_categories}
    for product in products:
        slug = str(product.get("slug") or "")
        if not slug:
            continue
        title = sanitize(localized(product.get("title")))
        seo_desc = sanitize(localized((product.get("seo_meta") or {}).get("description")) or localized(product.get("description")))
        images = [abs_url(str(img)) for img in (product.get("images") or [])]
        product_image = images[0] if images else og_image
        category = category_by_id.get(product.get("category_id")) or product.get("category") or {}
        cat_slug = str(category.get("slug") or "")
        cat_name = category_name(category) if category else ""
        content = repair_orphan_list_items(sanitize(localized(product.get("content"))))
        availability = "https://schema.org/OutOfStock" if product.get("is_sold_out") else "https://schema.org/InStock"
        product_ld = json_ld(
            {
                "@context": "https://schema.org",
                "@type": "Product",
                "name": title,
                "url": f"{SITE}/products/{slug}",
                "description": seo_desc,
                "image": images or [product_image],
                "category": cat_name,
                "offers": {
                    "@type": "Offer",
                    "price": str(product.get("price_amount") or ""),
                    "priceCurrency": "CNY",
                    "availability": availability,
                },
            }
        )
        cat_link = (
            f'<li><a href="/categories/{html.escape(cat_slug)}">{html.escape(cat_name)}</a></li>'
            if cat_slug
            else ""
        )
        body = (
            f"<h1>{html.escape(title)}</h1>"
            f'<p class="price">{html.escape(str(product.get("price_amount") or ""))} CNY</p>'
            f'<p class="lead">{html.escape(seo_desc)}</p>'
            f'<img src="{html.escape(product_image)}" alt="{html.escape(title)}" style="max-width:100%;height:auto;border-radius:12px">'
            f'<section class="product-content">{content}</section>'
            f'<section><h2>商品信息</h2><ul class="link-list">{cat_link}<li><a href="/products">商品中心</a></li></ul></section>'
            '<p><a href="/products">← 返回商品中心</a></p>'
        )
        write(
            root / "products" / f"{slug}.html",
            page(
                title,
                seo_desc,
                f"{SITE}/products/{slug}",
                body,
                asset_tags,
                og_image=product_image,
                og_type="product",
                body_prefix=product_ld,
            ),
        )

    terms_html = localized(legal.get("terms"))
    privacy_html = localized(legal.get("privacy"))
    write(
        root / "terms.html",
        page(
            f"服务条款 - {site_title}",
            "欢迎使用 0xSIM。下单即表示你同意服务条款。",
            f"{SITE}/terms",
            f'<h1>服务条款</h1><section class="legal-content">{terms_html}</section><p><a href="/">← 返回首页</a></p>',
            asset_tags,
            og_image=og_image,
        ),
    )
    write(
        root / "privacy.html",
        page(
            f"隐私政策 - {site_title}",
            "0xSIM 隐私政策：只收集完成订单所必需的信息。",
            f"{SITE}/privacy",
            f'<h1>隐私政策</h1><section class="legal-content">{privacy_html}</section><p><a href="/">← 返回首页</a></p>',
            asset_tags,
            og_image=og_image,
        ),
    )

    empty_links = (
        '<section><h2>快速链接</h2><ul class="link-list">'
        '<li><a href="/products">商品中心</a></li><li><a href="/about">关于我们</a></li>'
        '<li><a href="/terms">服务条款</a></li><li><a href="/privacy">隐私政策</a></li>'
        "</ul></section>"
    )
    write(
        root / "blog.html",
        page(
            f"博客 - {site_title}",
            "博客：0xSIM 最新动态。",
            f"{SITE}/blog",
            f"<h1>博客</h1><section><p>暂无文章</p></section>{empty_links}",
            asset_tags,
            og_image=og_image,
            robots="noindex,follow",
        ),
    )
    write(
        root / "notice.html",
        page(
            f"公告 - {site_title}",
            "公告：0xSIM 站点通知。",
            f"{SITE}/notice",
            f"<h1>公告</h1><section><p>暂无公告</p></section>{empty_links}",
            asset_tags,
            og_image=og_image,
            robots="noindex,follow",
        ),
    )
    write(
        root / "404.html",
        page(
            f"页面不存在 - {site_title}",
            "你访问的页面可能已移动、删除，或链接地址有误。你可以继续浏览 0xSIM 的其他内容。",
            f"{SITE}/",
            "<h1>页面不存在</h1><p class=\"lead\">你访问的页面可能已移动、删除，或链接地址有误。你可以继续浏览 0xSIM 的其他内容。</p>"
            '<section><h2>你可能会用到</h2><ul class="link-list"><li><a href="/">首页</a></li>'
            '<li><a href="/products">商品中心</a></li><li><a href="/about">关于我们</a></li>'
            '<li><a href="/terms">服务条款</a></li><li><a href="/privacy">隐私政策</a></li></ul></section>',
            asset_tags,
            og_image=og_image,
            robots="noindex,follow",
        ),
    )

    sitemap_urls = [
        (f"{SITE}/", "daily", "1.0"),
        (f"{SITE}/products", "daily", "0.9"),
        (f"{SITE}/about", "monthly", "0.3"),
        (f"{SITE}/terms", "yearly", "0.2"),
        (f"{SITE}/privacy", "yearly", "0.2"),
    ]
    for category in visible_categories:
        sitemap_urls.append((f"{SITE}/categories/{category.get('slug')}", "weekly", "0.7"))
    for product in products:
        sitemap_urls.append((f"{SITE}/products/{product.get('slug')}", "daily", "0.8"))
    write(root / "sitemap.xml", sitemap_xml(sitemap_urls))

    llms = [
        "# 0xSIM",
        "",
        "> 0xSIM 提供香港、英国及欧洲、美国流量卡。支持游客下单，可充值续费，支持 USDT 支付。",
        "",
        "## 商品",
        "",
    ]
    for product in products:
        llms.append(
            f"- [{sanitize(localized(product.get('title')))}]({SITE}/products/{product.get('slug')}): "
            f"{sanitize(localized(product.get('description')))}"
        )
    llms.extend(["", "## 分类", ""])
    for category in visible_categories:
        llms.append(f"- [{category_name(category)}]({SITE}/categories/{category.get('slug')})")
    llms.extend(
        [
            "",
            "## 站点",
            "",
            f"- 商品中心: {SITE}/products",
            f"- 关于我们: {SITE}/about",
            f"- 服务条款: {SITE}/terms",
            f"- 隐私政策: {SITE}/privacy",
            "",
            "Telegram 客服: https://t.me/SIMCard_Niko",
            "",
        ]
    )
    write(root / "llms.txt", "\n".join(llms))


if __name__ == "__main__":
    main()
