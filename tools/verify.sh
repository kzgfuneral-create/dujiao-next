#!/usr/bin/env bash
# 0xSIM 上线前验收脚本
#
# 覆盖指令第 9 节「改完后的验收清单」中可自动化的部分。
# 用法：bash verify.sh [基线快照文件]
#   不带参数时与基线对比，带参数时对比指定快照。
#
# 退出码 0 = 全部通过；1 = 有失败项。

set -uo pipefail

BASE="${1:-/tmp/snapshot-before.txt}"
PASS=0
FAIL=0
FAILED_ITEMS=()

hr() { printf '%s\n' "------------------------------------------------------------"; }

# ok <描述> <期望> <实际>
ok() {
  local desc="$1" expect="$2" actual="$3"
  if [ "$expect" = "$actual" ]; then
    printf '  \033[32mPASS\033[0m %-52s %s\n' "$desc" "$actual"
    PASS=$((PASS+1))
  else
    printf '  \033[31mFAIL\033[0m %-52s 期望=%s 实际=%s\n' "$desc" "$expect" "$actual"
    FAIL=$((FAIL+1))
    FAILED_ITEMS+=("$desc")
  fi
}

code() { curl -s -o /dev/null -m 25 -w '%{http_code}' "$1"; }
loc()  { curl -sI -m 25 "$1" | tr -d '\r' | awk 'tolower($1)=="location:"{print $2}'; }
ctype(){ curl -sI -m 25 "$1" | tr -d '\r' | sed -n 's/^[Cc]ontent-[Tt]ype: *//p' | head -1; }

# get <url> —— 取页面正文。
# 验收脚本会在很短时间内连打几十个请求，nginx 的 taij_general 限流
# （40r/s, burst 120）偶尔会把某次请求挡成 429/空响应，
# 表现为同一套断言两次运行结果不一致（假失败）。
# 这里对非 200 响应和空正文重试，最多 3 次，每次间隔 1 秒。
get() {
  local url="$1" body="" code=""
  local i
  for i in 1 2 3; do
    body=$(curl -s -m 25 -w '\n%{http_code}' "$url")
    code=$(printf '%s' "$body" | tail -n 1)
    body=$(printf '%s' "$body" | sed '$d')
    if [ "$code" = "200" ] && [ -n "$body" ]; then
      printf '%s' "$body"
      return 0
    fi
    sleep 1
  done
  printf '%s' "$body"
}

hr; echo "== 1. HTTP 状态码 =="
ok "首页 200"                    200 "$(code https://0xsim.shop/)"
ok "商品中心 200"                200 "$(code https://0xsim.shop/products)"
ok "关于页 200"                  200 "$(code https://0xsim.shop/about)"
ok "购物车 200"                  200 "$(code https://0xsim.shop/cart)"
ok "结算页 200"                  200 "$(code https://0xsim.shop/checkout)"
ok "个人中心 200"                200 "$(code https://0xsim.shop/me)"
ok "博客列表 200"                200 "$(code https://0xsim.shop/blog)"
ok "公告列表 200"                200 "$(code https://0xsim.shop/notice)"
ok "条款 200"                    200 "$(code https://0xsim.shop/terms)"
ok "隐私 200"                    200 "$(code https://0xsim.shop/privacy)"
ok "香港卡 200"                  200 "$(code https://0xsim.shop/products/cmhk-ai-sim)"
ok "CTExcel 200"                 200 "$(code https://0xsim.shop/products/ctexcel-uk-europe)"
ok "美国卡 200"                  200 "$(code https://0xsim.shop/products/tmobile-us-sim)"
ok "香港卡分类 200"              200 "$(code https://0xsim.shop/categories/hongkong)"
ok "英国欧洲分类 200"            200 "$(code https://0xsim.shop/categories/us-eu)"
ok "美国分类 200"                200 "$(code https://0xsim.shop/categories/usa)"

hr; echo "== 2. 不存在的页面返回 404 =="
ok "不存在的博客路径 404"        404 "$(code https://0xsim.shop/blog/does-not-exist)"
ok "不存在的商品路径 404"        404 "$(code https://0xsim.shop/products/does-not-exist)"
ok "不存在的页面 404"            404 "$(code https://0xsim.shop/this-page-does-not-exist)"
ok "不存在的分类 404"            404 "$(code https://0xsim.shop/categories/does-not-exist)"
ok "不存在的公告路径 404"        404 "$(code https://0xsim.shop/notice/does-not-exist)"

hr; echo "== 3. 尾斜杠规范化（301 到无尾斜杠）=="
ok "/blog/ 301"                  301 "$(code https://0xsim.shop/blog/)"
ok "/products/ 301"              301 "$(code https://0xsim.shop/products/)"
ok "/about/ 301"                 301 "$(code https://0xsim.shop/about/)"
ok "/cart/ 301"                  301 "$(code https://0xsim.shop/cart/)"
ok "/products/<slug>/ 301"       301 "$(code https://0xsim.shop/products/cmhk-ai-sim/)"
ok "/blog/ Location 指向无斜杠"  "https://0xsim.shop/blog" "$(loc https://0xsim.shop/blog/)"
ok "/products/<slug>/ Location"  "https://0xsim.shop/products/cmhk-ai-sim" "$(loc https://0xsim.shop/products/cmhk-ai-sim/)"

hr; echo "== 4. 跳转与静态资源 =="
ok "www 返回 301"                301 "$(code https://www.0xsim.shop/products)"
ok "www 指向主域"                "https://0xsim.shop/products" "$(loc https://www.0xsim.shop/products)"
ok "/api/v1/public/config 200"   200 "$(code https://0xsim.shop/api/v1/public/config)"
ok "/sitemap.xml 200"            200 "$(code https://0xsim.shop/sitemap.xml)"
ok "/robots.txt 200"             200 "$(code https://0xsim.shop/robots.txt)"
ok "/llms.txt 200"               200 "$(code https://0xsim.shop/llms.txt)"
ok "/health 200"                 200 "$(code https://0xsim.shop/health)"
ok "/llms.txt 是 text/plain"     "text/plain; charset=utf-8" "$(ctype https://0xsim.shop/llms.txt)"

hr; echo "== 5. 预渲染 SEO 标签 =="
home_html=$(get https://0xsim.shop/)
ok "首页有非空 title"            "yes" "$([ -n "$(printf '%s' "$home_html" | grep -oE '<title>[^<]+' | head -1)" ] && echo yes || echo no)"
ok "首页有 meta description"     "yes" "$(printf '%s' "$home_html" | grep -qE 'name="description" content="[^"]+"' && echo yes || echo no)"
ok "首页有 canonical"            "yes" "$(printf '%s' "$home_html" | grep -qE 'rel="canonical" href="https://0xsim.shop/"' && echo yes || echo no)"
ok "首页 html lang=zh-CN"        "yes" "$(printf '%s' "$home_html" | grep -qE '<html[^>]*lang="zh-CN"' && echo yes || echo no)"
ok "首页有 h1"                   "yes" "$(printf '%s' "$home_html" | grep -qE '<h1[^>]*>.+</h1>' && echo yes || echo no)"
ok "首页 h1 不是轮播文案"        "yes" "$(printf '%s' "$home_html" | grep -oE '<h1[^>]*>[^<]*' | head -1 | grep -qE 'T-Mobile 原生实体卡' && echo no || echo yes)"
ok "首页有 JSON-LD"              "yes" "$(printf '%s' "$home_html" | grep -qE 'application/ld\+json' && echo yes || echo no)"
ok "首页正文在 #app 内"          "yes" "$(printf '%s' "$home_html" | grep -qE '<div id="app">.*<h1' && echo yes || echo no)"

for slug in cmhk-ai-sim ctexcel-uk-europe tmobile-us-sim; do
  ph=$(get "https://0xsim.shop/products/$slug")
  ok "$slug 有 title"            "yes" "$(printf '%s' "$ph" | grep -qE '<title>[^<]+' && echo yes || echo no)"
  ok "$slug 有 description"       "yes" "$(printf '%s' "$ph" | grep -qE 'name="description" content="[^"]+"' && echo yes || echo no)"
  ok "$slug 有 canonical"        "yes" "$(printf '%s' "$ph" | grep -qE "rel=\"canonical\" href=\"https://0xsim.shop/products/$slug\"" && echo yes || echo no)"
  ok "$slug 有 h1"               "yes" "$(printf '%s' "$ph" | grep -qE '<h1[^>]*>.+</h1>' && echo yes || echo no)"
  ok "$slug 有 Product JSON-LD"  "yes" "$(printf '%s' "$ph" | grep -qE '"@type":\s*"Product"' && echo yes || echo no)"
done

hr; echo "== 6. sitemap 只含有内容的地址 =="
sm=$(get https://0xsim.shop/sitemap.xml | grep -oE '<loc>[^<]*' | sed 's|<loc>||')
ok "sitemap 无 /blog"            "yes" "$(printf '%s' "$sm" | grep -q '/blog' && echo no || echo yes)"
ok "sitemap 无 /notice"          "yes" "$(printf '%s' "$sm" | grep -q '/notice' && echo no || echo yes)"
ok "sitemap 无泰国分类"         "yes" "$(printf '%s' "$sm" | grep -q 'thailand' && echo no || echo yes)"
ok "sitemap 无韩国分类"         "yes" "$(printf '%s' "$sm" | grep -q 'korea' && echo no || echo yes)"
ok "sitemap 无日本分类"         "yes" "$(printf '%s' "$sm" | grep -q 'japan' && echo no || echo yes)"
ok "sitemap 仍含三个商品"        "yes" "$(printf '%s' "$sm" | grep -q 'cmhk-ai-sim' && printf '%s' "$sm" | grep -q 'ctexcel-uk-europe' && printf '%s' "$sm" | grep -q 'tmobile-us-sim' && echo yes || echo no)"
ok "sitemap 地址数"              "11" "$(printf '%s\n' "$sm" | grep -c .)"

hr; echo "== 7. 公开接口：SKU 与手工表单 =="
for slug in cmhk-ai-sim ctexcel-uk-europe tmobile-us-sim; do
  echo "  -- $slug"
  curl -s -m 25 "https://0xsim.shop/api/v1/public/products/$slug" | python3 -c "
import sys,json
d=(json.load(sys.stdin) or {}).get('data') or {}
skus=d.get('skus') or []
print('    SKU 数:', len(skus), '->', [x.get('sku_code') for x in skus])
fields=((d.get('manual_form_schema') or {}).get('fields') or [])
print('    表单字段:', [(f.get('key'), f.get('type'), bool(f.get('required'))) for f in fields])
" 2>/dev/null || echo "    解析失败"
done

hr; echo "== 8. facet 取值（不应有 0 商品的取值在前台可见）=="
curl -s -m 25 https://0xsim.shop/api/v1/public/facets | python3 -c "
import sys,json
d=(json.load(sys.stdin) or {}).get('data') or {}
for f in (d.get('facets') or []):
    vals=[(v.get('slug'), v.get('product_count')) for v in (f.get('values') or [])]
    print('   ', f.get('slug'), vals)
" 2>/dev/null

hr; echo "== 9. 关于页不宣传无商品的地区 =="
about=$(get https://0xsim.shop/about)
ok "关于页不提日本"              "yes" "$(printf '%s' "$about" | grep -q '日本' && echo no || echo yes)"
ok "关于页不提韩国"              "yes" "$(printf '%s' "$about" | grep -q '韩国' && echo no || echo yes)"
ok "关于页不提泰国"              "yes" "$(printf '%s' "$about" | grep -q '泰国' && echo no || echo yes)"

hr; echo "== 10. 美国卡页面不得出现香港卡内容 =="
us=$(get https://0xsim.shop/products/tmobile-us-sim)
ok "美国卡无 20GB"               "yes" "$(printf '%s' "$us" | grep -q '20GB' && echo no || echo yes)"
ok "美国卡无 365天/365 天"       "yes" "$(printf '%s' "$us" | grep -qE '365 ?天' && echo no || echo yes)"
ok "美国卡无香港卡专有教程"      "yes" "$(printf '%s' "$us" | grep -q '香港' && echo no || echo yes)"
ok "美国卡不含 eSIM"             "yes" "$(printf '%s' "$us" | grep -q 'eSIM' && echo no || echo yes)"

hr; echo "== 11. 支付页语言（BEpusdt 收银台）=="
PAYTID=$(python3 - <<'PY'
import sqlite3, shutil
try:
    shutil.copy2('/opt/bepusdt/data/sqlite.db','/var/backups/taij/tmp-inspect/v.db')
    con=sqlite3.connect('/var/backups/taij/tmp-inspect/v.db')
    r=con.execute("SELECT trade_id FROM bep_order ORDER BY id DESC LIMIT 1").fetchone()
    print(r[0] if r else "")
except Exception:
    print("")
PY
)
if [ -n "$PAYTID" ]; then
  ok "支付页 zh 可访问"           200 "$(code "https://pay.0xsim.shop/pay/checkout/$PAYTID?lang=zh")"
  ok "支付页 zh-Hant 可访问"      200 "$(code "https://pay.0xsim.shop/pay/checkout/$PAYTID?lang=zh-Hant")"
  ok "支付页 en 可访问"           200 "$(code "https://pay.0xsim.shop/pay/checkout/$PAYTID?lang=en")"
  ok "pay.js 可访问"              200 "$(code https://0xsim.shop/_wl/pay.js)"
else
  echo "  （未能取得 trade_id，跳过）"
fi

hr; echo "== 12. 站长拍板的硬性验收点 =="

# 12.1 美国卡续费：不得出现任何具体价目表，统一为「续费价格以客服报价为准」
ok "美国卡无 3 美元"           "yes" "$(printf '%s' "$us" | grep -q '3 美元' && echo no || echo yes)"
ok "美国卡无 5 美元"           "yes" "$(printf '%s' "$us" | grep -q '5 美元' && echo no || echo yes)"
ok "美国卡无 8 美元"           "yes" "$(printf '%s' "$us" | grep -q '8 美元' && echo no || echo yes)"
ok "美国卡无 美元 价目表"      "yes" "$(printf '%s' "$us" | grep -qE '\$[0-9]' && echo no || echo yes)"
ok "美国卡含客服报价为准"      "yes" "$(printf '%s' "$us" | grep -q '客服报价' && echo yes || echo no)"

# 12.2 多套餐规格必须在公开接口里可选
for slug in ctexcel-uk-europe tmobile-us-sim; do
  skus=$(curl -s -m 25 "https://0xsim.shop/api/v1/public/products/$slug" | python3 -c "
import sys,json
d=(json.load(sys.stdin) or {}).get('data') or {}
print(len([s for s in (d.get('skus') or []) if s.get('is_active')]))
" 2>/dev/null || echo 0)
  ok "$slug 有多个可选 SKU"    "yes" "$([ "${skus:-0}" -ge 2 ] && echo yes || echo no)"
done

# 12.3 本站只卖实体 SIM 卡：美国卡表单不应再提供「卡片类型」选择
cardtype=$(curl -s -m 25 "https://0xsim.shop/api/v1/public/products/tmobile-us-sim" | python3 -c "
import sys,json
d=(json.load(sys.stdin) or {}).get('data') or {}
fs=(d.get('manual_form_schema') or {}).get('fields') or []
f=next((x for x in fs if x.get('key')=='card_type'), None)
print('yes' if f is None else 'no')
" 2>/dev/null || echo no)
ok "美国卡无 card_type 选择"      "yes" "$cardtype"

# 12.4 全站不得出现 eSIM 文案
for path in / /products /about /products/tmobile-us-sim /categories/usa; do
  body=$(get "https://0xsim.shop$path")
  ok "$path 无 eSIM"              "yes" "$(printf '%s' "$body" | grep -qiE 'e-?sim' && echo no || echo yes)"
done

# 12.4 香港卡寄送字段必须齐全
hkfields=$(curl -s -m 25 "https://0xsim.shop/api/v1/public/products/cmhk-ai-sim" | python3 -c "
import sys,json
d=(json.load(sys.stdin) or {}).get('data') or {}
fs=(d.get('manual_form_schema') or {}).get('fields') or []
req={f.get('key') for f in fs if f.get('required')}
need={'receiver_name','receiver_phone','shipping_address'}
print('yes' if need <= req else 'no')
" 2>/dev/null || echo no)
ok "香港卡三个寄送字段必填"     "yes" "$hkfields"

# 12.5 游客凭「订单号 + 手机号后四位」查单必须真的能查到
LOOKUP=$(python3 - <<'PY'
import sqlite3, json, re, urllib.request
try:
    con=sqlite3.connect('file:/opt/dujiao-next/db/dujiao.db?mode=ro', uri=True)
    con.row_factory=sqlite3.Row
    row=con.execute("""select o.order_no, i.manual_form_submission_json from orders o
        join order_items i on i.order_id=o.id
        where o.deleted_at is null and i.deleted_at is null
          and i.manual_form_submission_json like '%receiver_phone%'
        order by o.id desc limit 1""").fetchone()
    if not row:
        print('no-data'); raise SystemExit
    m=json.loads(row['manual_form_submission_json'] or '{}')
    digits=re.sub(r'\D','',str(m.get('receiver_phone') or ''))
    if not digits:
        print('no-phone'); raise SystemExit
    last4=digits[-4:]
    url='https://0xsim.shop/api/v1/guest/lookup?order_no=%s&last4=%s' % (row['order_no'], last4)
    with urllib.request.urlopen(url, timeout=20) as resp:
        body=json.loads(resp.read().decode())
    okflag = body.get('status_code')==0 and (body.get('data') or {}).get('order_no')
    print('yes' if okflag else 'no')
except Exception:
    print('error')
PY
)
ok "游客手机号后四位可查单"     "yes" "$LOOKUP"

hr; echo "== 13. 与基线快照的状态码差异 =="
if [ -f "$BASE" ]; then
  diffout=$(diff <(grep -A 40 "## HTTP 状态码" "$BASE" | sed -n '2,40p' | awk '{print $1, $2}') \
                 <(for u in https://0xsim.shop/ https://0xsim.shop/products https://0xsim.shop/about https://0xsim.shop/cart https://0xsim.shop/products/cmhk-ai-sim https://0xsim.shop/products/ctexcel-uk-europe https://0xsim.shop/products/tmobile-us-sim https://0xsim.shop/blog/does-not-exist https://0xsim.shop/products/does-not-exist https://0xsim.shop/this-page-does-not-exist https://0xsim.shop/products/ https://0xsim.shop/about/ https://0xsim.shop/cart/ https://0xsim.shop/api/v1/public/config https://0xsim.shop/api/v1/public/facets https://0xsim.shop/api/v1/public/categories https://0xsim.shop/sitemap.xml https://0xsim.shop/robots.txt https://0xsim.shop/llms.txt https://0xsim.shop/health https://pay.0xsim.shop/; do printf '%s %s\n' "$u" "$(code "$u")"; done) 2>/dev/null)
  if [ -n "$diffout" ]; then
    echo "  状态码变化（< 基线  > 当前）："
    printf '%s\n' "$diffout" | sed 's/^/    /'
  else
    echo "  与基线一致"
  fi
else
  echo "  未找到基线快照 $BASE"
fi

hr
echo "通过 $PASS 项，失败 $FAIL 项"
if [ "$FAIL" -gt 0 ]; then
  echo "失败项："
  for i in "${FAILED_ITEMS[@]}"; do echo "  - $i"; done
  exit 1
fi
exit 0
