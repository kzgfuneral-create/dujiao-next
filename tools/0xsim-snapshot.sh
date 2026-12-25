#!/usr/bin/env bash
# 0xSIM 验收基线快照
# 用途：整改前后逐项对照，输出可直接贴进验收报告。
# 用法：bash snapshot.sh <输出文件>

set -uo pipefail
OUT="${1:-/tmp/0xsim-snapshot.txt}"

urls=(
  "https://0xsim.shop/"
  "https://0xsim.shop/products"
  "https://0xsim.shop/about"
  "https://0xsim.shop/cart"
  "https://0xsim.shop/products/cmhk-ai-sim"
  "https://0xsim.shop/products/ctexcel-uk-europe"
  "https://0xsim.shop/products/tmobile-us-sim"
  "https://0xsim.shop/blog/does-not-exist"
  "https://0xsim.shop/products/does-not-exist"
  "https://0xsim.shop/this-page-does-not-exist"
  "https://0xsim.shop/products/"
  "https://0xsim.shop/about/"
  "https://0xsim.shop/cart/"
  "https://0xsim.shop/api/v1/public/config"
  "https://0xsim.shop/api/v1/public/facets"
  "https://0xsim.shop/api/v1/public/categories"
  "https://0xsim.shop/sitemap.xml"
  "https://0xsim.shop/robots.txt"
  "https://0xsim.shop/llms.txt"
  "https://0xsim.shop/health"
  "https://pay.0xsim.shop/"
)

{
  echo "=== 生成时间: $(date '+%F %T %Z') ==="
  echo
  echo "## HTTP 状态码"
  for u in "${urls[@]}"; do
    code=$(curl -s -o /dev/null -m 20 -w '%{http_code}' "$u")
    printf '%-52s %s\n' "$u" "$code"
  done

  echo
  echo "## www 跳转"
  curl -sI -m 20 "https://www.0xsim.shop/products" | grep -iE '^(HTTP|location)' | sed 's/^/  /'

  echo
  echo "## llms.txt 类型"
  curl -sI -m 20 "https://0xsim.shop/llms.txt" | grep -iE '^(HTTP|content-type)' | sed 's/^/  /'

  echo
  echo "## 首页 SEO 标签"
  curl -s -m 20 "https://0xsim.shop/" | grep -oE '<html lang="[^"]*"|<title>[^<]*|name="description" content="[^"]*|rel="canonical" href="[^"]*|<h1[^>]*>[^<]*' | sed 's/^/  /'

  echo
  echo "## 商品页 SEO 标签"
  for s in cmhk-ai-sim ctexcel-uk-europe tmobile-us-sim; do
    echo "  -- $s"
    curl -s -m 20 "https://0xsim.shop/products/$s" | grep -oE '<title>[^<]*|rel="canonical" href="[^"]*|<h1[^>]*>[^<]*|"brand"|"sku"' | head -6 | sed 's/^/    /'
  done

  echo
  echo "## sitemap 地址数"
  curl -s -m 20 "https://0xsim.shop/sitemap.xml" | grep -oE '<loc>[^<]*' | wc -l | sed 's/^/  /'

  echo
  echo "## sitemap 地址列表"
  curl -s -m 20 "https://0xsim.shop/sitemap.xml" | grep -oE '<loc>[^<]*' | sed 's/<loc>//' | sed 's/^/  /'

  echo
  echo "## 公开商品接口：SKU 与手工表单字段"
  for s in cmhk-ai-sim ctexcel-uk-europe tmobile-us-sim; do
    echo "  -- $s"
    curl -s -m 20 "https://0xsim.shop/api/v1/public/products/$s" | python3 -c "
import sys,json
d=(json.load(sys.stdin) or {}).get('data') or {}
print('    skus:', [(x.get('sku_code'), x.get('price_amount')) for x in (d.get('skus') or [])])
fields=((d.get('manual_form_schema') or {}).get('fields') or [])
print('    form:', [(f.get('key'), f.get('type'), f.get('required'), f.get('options')) for f in fields])
print('    stock:', d.get('stock_status'), d.get('stock_display_mode'))
"
  done

  echo
  echo "## facet 取值 product_count"
  curl -s -m 20 "https://0xsim.shop/api/v1/public/facets" | python3 -c "
import sys,json
d=(json.load(sys.stdin) or {}).get('data') or {}
for f in (d.get('facets') or []):
    print('  ', f.get('slug'), [(v.get('slug'), v.get('product_count')) for v in (f.get('values') or [])])
"

  echo
  echo "## 分类列表"
  curl -s -m 20 "https://0xsim.shop/api/v1/public/categories" | python3 -c "
import sys,json
d=(json.load(sys.stdin) or {}).get('data') or []
if isinstance(d, dict): d = d.get('categories') or d.get('items') or []
for c in d:
    print('  ', c.get('slug'), (c.get('name') or {}).get('zh-CN'), (c.get('name') or {}).get('en-US'))
"
} > "$OUT" 2>&1

echo "快照已写入: $OUT"
