#!/usr/bin/env python3
"""0xSIM 预渲染 slug 存在性检查服务（nginx auth_request 后端）。

用途
----
预渲染改造后，nginx 直接返回静态 HTML。但有一个时间窗口：
后台新上架的商品，在下一次预渲染生成之前还没有对应的静态文件。
如果此时按「map 里没有 slug 就 404」处理，新商品的页面会直接 404 ——
而列表页是预渲染的，顾客/爬虫点进来就报错。

本服务提供实时存在性判断：
    GET /check/products/<slug>   -> 商品存在返回 200，不存在返回 403
    GET /check/categories/<slug> -> 分类存在返回 200，不存在返回 403
    GET /check/posts/<slug>      -> 文章存在返回 200，不存在返回 403

nginx 侧用 auth_request 调用：
    403 -> 判定为不存在，交给 404 页面
    200 -> 判定为存在；若预渲染文件缺失，回退给 Dujiao-Next（SPA）
    5xx -> 判定为「服务不可用」，nginx 侧配置为放行（软依赖，
           检查服务挂了不影响商品页可访问，只是暂时失去 404 精度）

只读接口，不写任何数据。
"""

from __future__ import annotations

import json
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LISTEN_HOST = "127.0.0.1"
LISTEN_PORT = 8092
BACKEND = "http://127.0.0.1:8080"
CACHE_TTL = 60.0
UA = "Mozilla/5.0 (X11; Linux x86_64) 0xSIM-SlugCheck/1.0"

_lock = threading.Lock()
_cache: dict[str, tuple[float, bool]] = {}


def _fetch(url: str, timeout: int = 10):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", "ignore"))


def _cached(key: str, compute) -> bool:
    now = time.time()
    with _lock:
        hit = _cache.get(key)
        if hit and now - hit[0] < CACHE_TTL:
            return hit[1]
    try:
        value = bool(compute())
    except Exception:
        # 计算失败时不缓存，交由上层返回 5xx（nginx 侧放行）
        raise
    with _lock:
        _cache[key] = (now, value)
    return value


def product_exists(slug: str) -> bool:
    def compute() -> bool:
        payload = _fetch(f"{BACKEND}/api/v1/public/products/{slug}")
        data = payload.get("data")
        # 后端对不存在的商品返回 HTTP 200 + status_code 404
        return int(payload.get("status_code", 0)) == 0 and bool(data)
    return _cached(f"product:{slug}", compute)


def category_exists(slug: str) -> bool:
    def compute() -> bool:
        payload = _fetch(f"{BACKEND}/api/v1/public/categories")
        data = payload.get("data") or []
        return any(str(item.get("slug", "")) == slug for item in data)
    return _cached(f"category:{slug}", compute)


def post_exists(slug: str, post_type: str = "") -> bool:
    """文章（博客/公告）存在性。

    公开详情接口对不存在的 slug 返回 status_code=404，但此时 data 里仍有
    request_id 等错误载荷，所以不能只看 data 非空，必须确认返回的是文章对象
    （含 slug / title）。

    post_type 非空时额外要求文章类型匹配，避免把公告当成博客、或反之。
    """
    def compute() -> bool:
        payload = _fetch(f"{BACKEND}/api/v1/public/posts/{slug}")
        if int(payload.get("status_code", 0)) != 0:
            return False
        data = payload.get("data")
        if not isinstance(data, dict):
            return False
        if str(data.get("slug", "")) != slug:
            return False
        if post_type and str(data.get("type", "")) != post_type:
            return False
        return True
    return _cached(f"post:{slug}:{post_type}", compute)


class Handler(BaseHTTPRequestHandler):
    server_version = "0xsim-slugcheck/1.0"

    def log_message(self, fmt, *args):  # 保持安静
        pass

    def _respond(self, code: int, body: bytes = b"") -> None:
        self.send_response(code)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def _handle(self) -> None:
        path = self.path.split("?", 1)[0]
        parts = [p for p in path.split("/") if p]
        # /check/<kind>/<slug>
        if len(parts) == 3 and parts[0] == "check":
            kind, slug = parts[1], parts[2]
            try:
                if kind == "products":
                    ok = product_exists(slug)
                elif kind == "categories":
                    ok = category_exists(slug)
                elif kind == "posts":
                    ok = post_exists(slug)
                elif kind == "blog":
                    ok = post_exists(slug, "blog")
                else:
                    self._respond(404)
                    return
            except urllib.error.HTTPError as exc:
                self._respond(500 if exc.code >= 500 else 403)
                return
            except Exception:
                self._respond(500)
                return
            self._respond(200 if ok else 403)
            return
        self._respond(404)

    def do_GET(self):  # noqa: N802
        self._handle()

    def do_HEAD(self):  # noqa: N802
        self._handle()


def main() -> int:
    srv = ThreadingHTTPServer((LISTEN_HOST, LISTEN_PORT), Handler)
    srv.daemon_threads = True
    print(f"0xsim slugcheck listening on {LISTEN_HOST}:{LISTEN_PORT}", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
