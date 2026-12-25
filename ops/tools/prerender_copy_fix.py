#!/usr/bin/env python3
"""Patch generated 0xSIM prerender HTML / llms.txt after prerender_0xsim.py.

This does not regenerate pages. It only corrects known stale copy:
homepage h1, unsold regions, 免实名 / 插卡即用, and us-eu category title.
"""
from __future__ import annotations

import argparse
from pathlib import Path

REPLACEMENTS = [
    ("<h1>美国 T-Mobile 原生实体卡 · 真实 +1 号码</h1>", "<h1>全球流量卡一站购齐</h1>"),
    ("<h1>欧洲</h1>", "<h1>英国及欧洲</h1>"),
    ("<title>欧洲 - ", "<title>英国及欧洲 - "),
    ("香港、日本、韩国、泰国、美国与欧洲", "香港、英国及欧洲、美国"),
    ("覆盖香港、日本、韩国、泰国、美国与欧洲", "覆盖香港、英国及欧洲、美国"),
    ("免实名注册、插卡即用", "支持游客下单"),
    ("免实名注册，插卡即用，无需提供身份信息", "支持游客直接下单，无需先注册账号"),
    ("免实名、可充值续费", "可充值续费"),
    ("免实名注册", "支持游客下单"),
    ("插卡即用", "收货后按说明启用"),
]


def patch_text(text: str) -> str:
    for old, new in REPLACEMENTS:
        text = text.replace(old, new)
    return text


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("root", help="prerender output directory")
    args = parser.parse_args()
    root = Path(args.root)
    changed = 0
    for path in list(root.rglob("*.html")) + list(root.glob("llms.txt")):
        original = path.read_text(encoding="utf-8")
        updated = patch_text(original)
        if updated != original:
            path.write_text(updated, encoding="utf-8")
            changed += 1
    print(f"patched {changed} files")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
