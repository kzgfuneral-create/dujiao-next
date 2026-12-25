#!/usr/bin/env python3
"""Generate 0xSIM prerender HTML from the public catalog APIs.

This is the source generator for crawler HTML. Production currently runs a
separate copy at /opt/dujiao-tools/prerender_0xsim.py and writes
/var/www/0xsim-prerender. Those server files are not in this repository.

The generator:
- uses a shop-level homepage h1
- titles us-eu as 英国及欧洲
- drops unsold regions and 免实名 / 插卡即用
- omits empty blog/notice and Thailand/Korea/Japan categories
"""
from __future__ import annotations

import argparse
import html
import json
import urllib.request
from pathlib import Path

EMPTY_CATEGORY_SLUGS = {"thailand", "korea", "japan"}
SITE = "https://0xsim.shop"


def fetch_json(url: str) -> dict:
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


def sanitize(text: str) -> str:
    replacements = (
        ("香港、日本、韩国、泰国、美国与欧洲", "香港、英国及欧洲、美国"),
        ("免实名注册、插卡即用", "支持游客下单"),
        ("免实名注册，插卡即用，无需提供身份信息", "支持游客直接下单，无需先注册账号"),
        ("免实名、可充值续费", "可充值续费"),
        ("免实名；", ""),
        ("免实名，插卡即用", "收货后按说明启用"),
        ("插卡即用", "收货后按说明启用"),
        ("免实名注册", "支持游客下单"),
        ("免实名", ""),
        ("欧洲分类", "英国及欧洲分类"),
    )
    for old, new in replacements:
        text = text.replace(old, new)
    return text.strip()


def category_name(category: dict) -> str:
    slug = str(category.get("slug") or "")
    if slug == "us-eu":
        return "英国及欧洲"
    return sanitize(localized(category.get("name")))


def page(title: str, description: str, canonical: str, body: str, asset_tags: str) -> str:
    safe_title = html.escape(title)
    safe_desc = html.escape(description)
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
<meta property="og:title" content="{safe_title}">
<meta property="og:description" content="{safe_desc}">
<meta property="og:url" content="{html.escape(canonical)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="0xSIM">
<!--/prerender:head-->
</head>
<body>
  <div id="app"><main class="prerender-main">{body}</main></div>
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
        image = f'<img src="{html.escape(str(images[0]))}" alt="{title}" style="max-width:100%;height:auto;border-radius:12px">'
    return (
        f'<article class="product-card"><h3><a href="/products/{slug}">{title}</a></h3>'
        f"{image}<p>{desc}</p><p class=\"price\">{price} CNY</p></article>"
    )


def write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("root", help="output directory")
    parser.add_argument("--api", default=SITE)
    parser.add_argument("--assets", default="", help="optional HTML snippet with SPA asset tags")
    parser.add_argument("--shell", default="", help="existing prerender or SPA HTML whose asset tags should be reused")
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

    sold_slugs = {str(p.get("slug") or "") for p in products}
    sold_category_ids = {p.get("category_id") for p in products}
    visible_categories = []
    for category in categories:
        slug = str(category.get("slug") or "")
        if slug in EMPTY_CATEGORY_SLUGS:
            continue
        if category.get("id") not in sold_category_ids:
            continue
        visible_categories.append(category)

    asset_tags = args.assets
    if not asset_tags and args.shell:
        shell = Path(args.shell).read_text(encoding="utf-8")
        start = shell.find("<script data-cfasync")
        end = shell.find("<!--prerender:head-->")
        if start >= 0 and end > start:
            asset_tags = shell[start:end].strip()
        else:
            head_start = shell.find("<head>")
            title_at = shell.find("<title>")
            if head_start >= 0 and title_at > head_start:
                asset_tags = shell[head_start + len("<head>"):title_at].strip()
    root = Path(args.root)
    home_desc = "0xSIM 流量卡：香港、英国及欧洲、美国实体 SIM，支持游客下单、可充值续费，支持 USDT 支付。"
    product_links = "".join(
        f'<li><a href="/products/{html.escape(str(p.get("slug") or ""))}">{html.escape(sanitize(localized(p.get("title"))))}</a></li>'
        for p in products
    )
    category_links = "".join(
        f'<li><a href="/categories/{html.escape(str(c.get("slug") or ""))}">{html.escape(category_name(c))}</a></li>'
        for c in visible_categories
    )
    cards = "".join(product_card(p) for p in products)
    home_body = (
        "<h1>0xSIM 全球流量卡</h1>"
        '<p class="lead">香港、英国及欧洲、美国实体 SIM，支持游客下单，可充值续费。</p>'
        f'<section><h2>商品中心</h2><ul class="link-list">{product_links}</ul>'
        '<p><a href="/products">查看全部商品 →</a></p></section>'
        f'<section><h2>商品分类</h2><ul class="link-list">{category_links}</ul></section>'
        f'<section><h2>热门商品</h2>{cards}</section>'
        "<section><h2>关于 0xSIM</h2><p>0xSIM 专注为跨境用户、AI 服务重度用户与 Web3 从业者提供香港、英国及欧洲、美国的实体 SIM 卡与 eSIM。"
        "支持游客下单，可充值续费与流量包加购。</p><p><a href=\"/about\">了解更多 →</a></p></section>"
    )
    write(root / "index.html", page("0xSIM · 全球流量卡一站购齐｜香港/英国/欧洲实体 SIM · 支持 USDT", home_desc, f"{SITE}/", home_body, asset_tags))

    about_body = (
        "<h1>关于 0xSIM</h1>"
        "<p>0xSIM 专注为跨境用户、AI 服务重度用户与 Web3 从业者提供香港、英国及欧洲、美国的实体 SIM 卡与 eSIM。"
        "支持游客直接下单，无需先注册账号；可充值续费与流量包加购。</p>"
        "<p>支付支持 USDT（TRC20 / BEP20）；中国大陆包邮，24–48 小时发出。</p>"
    )
    write(root / "about" / "index.html", page("关于 0xSIM", "关于 0xSIM：香港、英国及欧洲、美国流量卡，支持游客下单与 USDT 支付。", f"{SITE}/about", about_body, asset_tags))

    for category in visible_categories:
        slug = str(category.get("slug") or "")
        name = category_name(category)
        cat_products = [p for p in products if p.get("category_id") == category.get("id")]
        if not cat_products:
            continue
        body = (
            f"<h1>{html.escape(name)}</h1>"
            f'<p class="lead">{html.escape(name)}分类在售商品。</p>'
            f'<section><h2>商品列表</h2>{"".join(product_card(p) for p in cat_products)}</section>'
        )
        write(
            root / "categories" / slug / "index.html",
            page(f"{name} - 0xSIM", f"{name}分类在售商品。0xSIM 支持游客下单与 USDT 支付。", f"{SITE}/categories/{slug}", body, asset_tags),
        )

    for product in products:
        slug = str(product.get("slug") or "")
        if not slug or slug not in sold_slugs:
            continue
        title = sanitize(localized(product.get("title")))
        desc = sanitize(localized(product.get("description")))
        body = f"<h1>{html.escape(title)}</h1><p class=\"lead\">{html.escape(desc)}</p>{product_card(product)}"
        write(
            root / "products" / slug / "index.html",
            page(f"{title} - 0xSIM", desc, f"{SITE}/products/{slug}", body, asset_tags),
        )

    llms = ["# 0xSIM", "", "> 0xSIM 提供香港、英国及欧洲、美国流量卡。支持游客下单，可充值续费，支持 USDT 支付。", "", "## 商品", ""]
    for product in products:
        llms.append(f"- [{sanitize(localized(product.get('title')))}]({SITE}/products/{product.get('slug')}): {sanitize(localized(product.get('description')))}")
    llms.extend(["", "## 分类", ""])
    for category in visible_categories:
        llms.append(f"- [{category_name(category)}]({SITE}/categories/{category.get('slug')})")
    write(root / "llms.txt", "\n".join(llms) + "\n")


if __name__ == "__main__":
    main()
