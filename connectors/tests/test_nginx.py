"""Exercise the CLI against local mock servers. No Nginx installation needed."""

import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))
from build import SITES, TAG, build


def fixture(product):
    host = "ppt" if product == "slides" else product
    header = '    add_header Strict-Transport-Security "max-age=321" always;'
    target = "    location / {"
    if product != "chatbi":
        header = "    include /etc/nginx/snippets/qy-entry.inc;"
    if product == "slides":
        header += """
    include /etc/nginx/snippets/qy-required.inc;
    location ~ ^/(static|s)/ {
        auth_request off;
        proxy_pass http://studio;
    }"""
    if product == "report":
        target = """    location = / {
        auth_request /_report-auth;
        proxy_pass http://report;
    }
    location ~ ^/(reports(?:/.*)?|favorites|archive|publish|integrations|report-assets/.*|api/v1/.*)$ {"""
    return f"""server {{
    server_name {host}.qingyang.ai;
    listen 80;
    location / {{
        return 301 https://$host$request_uri;
    }}
}}
server {{
    listen 443 ssl http2;
    server_name {host}.qingyang.ai;
{header}
{target}
        auth_request /_login;
        proxy_set_header Host $host;
        proxy_pass http://app;
    }}
}}
"""


def invoke(product, root, content):
    return subprocess.run(
        [sys.executable, "-B", HERE / "nginx.py", product, root],
        input=content,
        check=False,
        capture_output=True,
        text=True,
        timeout=10,
    )


class NginxTests(unittest.TestCase):
    def test_each_site(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            build(root)
            for product, (_, _, title) in SITES.items():
                with self.subTest(product=product):
                    original = fixture(product)
                    result = invoke(product, root, original)
                    self.assertEqual(result.returncode, 0, result.stderr)
                    out = result.stdout
                    before, tls = out.split("    listen 443 ssl http2;")
                    self.assertNotIn("/s/dataops/", before)
                    matcher = re.compile(
                        r"^    location = /s/dataops/([^ ]*) \{\n(.*?)^    \}\n", re.MULTILINE | re.DOTALL
                    )
                    assets = matcher.findall(tls)
                    expected = {
                        "",
                        "shell.css",
                        "view.css",
                        "native.css",
                        "view.js",
                        "library.js",
                        "native.js",
                        "materials.html",
                        "materials.css",
                        "materials.js",
                        "material.js",
                        "material.css",
                        "gateway.html",
                        "gateway.js",
                    }
                    self.assertEqual(len(assets), len(expected))
                    self.assertEqual({asset for asset, _ in assets}, expected)
                    for asset, content in assets:
                        header = next(line for line in content.splitlines() if 'Content-Security-Policy' in line)
                        directives = [s.strip() for s in header.split('"')[1].split(';')]
                        self.assertIn("object-src 'none'", directives)
                        self.assertEqual("frame-src 'self'" in directives, asset == "materials.html")
                        path = root / product / "s/dataops" / asset
                        self.assertTrue((path if asset else path / "index.html").is_file())
                        self.assertIn(f"alias {path}{'' if asset else '/'};", content)
                        self.assertEqual("try_files index.html =404;" in content, not asset)
                        kind = (
                            "application/javascript"
                            if asset.endswith(".js")
                            else "text/css"
                            if asset and not asset.endswith(".html")
                            else "text/html"
                        )
                        self.assertIn(f"default_type {kind};", content)
                        self.assertIn("charset utf-8;", content)
                        self.assertEqual("auth_request off;" in content, product == "slides")
                        age = "321" if product == "chatbi" else "31536000"
                        for part in [
                            f'Strict-Transport-Security "max-age={age}" always;',
                            "private, no-store",
                            "frame-ancestors 'self'",
                            "script-src 'self';",
                            "style-src 'self';",
                            "connect-src 'self' https://data.qingyang.ai;",
                            "img-src 'self' data:;",
                            "no-referrer",
                            "nosniff",
                            "SAMEORIGIN",
                        ]:
                            self.assertIn(part, content)
                        self.assertNotIn("unsafe-inline", content)
                    marker = f"<title>{title}</title>"
                    inject = f"        sub_filter '{marker}' '{marker}{TAG}';\n"
                    self.assertEqual(tls.count(inject), 2 if product == "report" else 1)
                    self.assertEqual(matcher.sub("", out).replace(inject, ""), original)
                    self.assertNotEqual(invoke(product, root, out).returncode, 0)

    def test_reject_ambiguous_targets_and_unsafe_paths(self):
        src = fixture("report")
        for text in [
            src + src,
            src.replace("443 ssl", "80"),
            src.replace("    location = / {", ""),
            src.replace("    location = / {", "    location = / {\n    location = / {"),
            src.replace("archive", "search"),
            src.replace("report.qingyang.ai", "chatbi.qingyang.ai"),
        ]:
            result = invoke("report", "/opt/views", text)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(result.stdout, "")
        for path in [
            "../other",
            "/opt/../other",
            "/opt/evil;return 200",
            "/opt/$host",
            "/",
            "/opt/\ntest",
        ]:
            result = invoke("report", path, src)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(result.stdout, "")


if __name__ == "__main__":
    unittest.main()
