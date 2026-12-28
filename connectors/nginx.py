"""Add a product's optional DataOps viewer to its existing Nginx file on stdin."""

import argparse
import re
import sys
from pathlib import PurePosixPath

from build import FILES, SITES, TAG

REPORT_PAGE = (
    "location ~ ^/(reports(?:/.*)?|favorites|archive|publish|integrations|report-assets/.*|api/v1/.*)$ {"
)
MIME = {".html": "text/html", ".js": "application/javascript", ".css": "text/css"}
CSP = (
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
    "connect-src 'self' https://data.qingyang.ai; frame-ancestors 'self'; "
    "base-uri 'none'; form-action 'none'; object-src 'none'"
)


def locations(product, root, hsts):
    for name in FILES:
        asset = root / name
        entry = name == "index.html"
        path = "/s/dataops/" + ("" if entry else name)
        yield f"    location = {path} {{"
        if product == "slides":
            # Match the existing public /s/ exceptions only for these static assets.
            yield "        auth_request off;"
        if entry:
            # The static module declines a URI ending in '/'. Resolve the file in this
            # location so an internal index redirect cannot pick up a product route.
            yield f"        alias {root}/;"
            yield "        try_files index.html =404;"
        else:
            yield f"        alias {asset};"
        yield "        types { }"
        yield f"        default_type {MIME[asset.suffix]};"
        yield "        charset utf-8;"
        yield "        charset_types text/css application/javascript;"
        yield f"        {hsts}"
        # Only the standalone materials page embeds the same-origin authorization frame.
        policy = CSP + ("; frame-src 'self';" if name == "materials.html" else "")
        yield f'        add_header Content-Security-Policy "{policy}" always;'
        yield '        add_header X-Frame-Options "SAMEORIGIN" always;'
        yield '        add_header X-Content-Type-Options "nosniff" always;'
        yield '        add_header Referrer-Policy "no-referrer" always;'
        yield '        add_header Cache-Control "private, no-store" always;'
        yield "    }"


def render(product, bundles, original):
    root = PurePosixPath(bundles)
    if (
        not root.is_absolute()
        or root.anchor != "/"
        or not root.name
        or ".." in root.parts
        or not re.fullmatch(r"/[A-Za-z0-9_./-]+", bundles)
    ):
        raise ValueError("请提供绝对构建目录，仅允许字母、数字、点、短横线和下划线。")
    if "/s/dataops/" in original:
        raise ValueError("已存在 DataOps 入口，请基于原始配置生成。")

    host = "ppt" if product == "slides" else product
    lines = original.splitlines(keepends=True)
    names = [i for i, line in enumerate(lines) if line.rstrip() == f"    server_name {host}.qingyang.ai;"]
    if len(names) != 2:
        raise ValueError("站点与预期不符，需有 HTTP 和 HTTPS 两个 server_name。")
    start = names[1]
    left = next((i for i in reversed(range(start)) if lines[i].rstrip() == "server {"), None)
    end = next((i for i in range(start, len(lines)) if lines[i].rstrip() == "}"), None)
    if (
        left is None
        or end is None
        or left <= names[0]
        or not any(
            re.match(r"^\s*listen\s+(?:\S+:)?443\s+[^;]*\bssl\b", line) for line in lines[left:end]
        )
    ):
        raise ValueError("找不到目标 HTTPS 服务。")
    headers = [
        line.strip()
        for line in lines[left:end]
        if re.match(r"^    add_header\s+Strict-Transport-Security\s+", line, re.IGNORECASE)
    ]
    if len(headers) > 1 or (headers and not headers[0].endswith(";")):
        raise ValueError("HSTS 配置不明确。")
    hsts = headers[0] if headers else 'add_header Strict-Transport-Security "max-age=31536000" always;'
    title = f"<title>{SITES[product][2]}</title>"
    injection = f"        sub_filter '{title}' '{title}{TAG}';"
    targets = ("location = / {", REPORT_PAGE) if product == "report" else ("location / {",)
    for target in targets:
        matches = [i for i in range(start, end) if lines[i].rstrip() == "    " + target]
        if len(matches) != 1:
            raise ValueError("缺少唯一的产品页面入口。")
        lines[matches[0]] += injection + "\n"
    lines[start] += "\n".join(locations(product, root / product / "s/dataops", hsts)) + "\n"
    return "".join(lines)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("product", choices=SITES)
    parser.add_argument("bundles")
    args = parser.parse_args()
    try:
        sys.stdout.write(render(args.product, args.bundles, sys.stdin.read()))
    except ValueError as exc:
        parser.error(str(exc))
