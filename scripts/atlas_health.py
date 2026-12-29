"""Read-only HTTPS landing-page checks. No browser state, cookies, proxy or private routes."""

import argparse
import collections
import concurrent.futures
import datetime as dt
import email.parser
import hashlib
import html
import ipaddress
import json
import re
import socket
import subprocess
import threading
import time
from pathlib import Path
from urllib.parse import quote, urljoin, urlsplit, urlunsplit

LOCK = threading.Lock()
HOSTS = {}
RESERVED = re.compile(
    r"(?:^|\.)(?:localhost|local|lan|home|internal|example|invalid|test|onion|arpa)$", re.IGNORECASE
)
BLOCKS = re.compile(
    r"captcha|verify (?:that )?you are human|just a moment|checking your browser|access denied|request rejected|security check|attention required|robot check|challenge-platform|请完成验证|访问受限|安全验证|人机验证|拒绝访问",
    re.IGNORECASE,
)
MISSING = re.compile(
    r"\b404\b|page (?:was )?not found|not found|page introuvable|page non trouvée|seite nicht gefunden|página no encontrada|página não encontrada|pagina non trovata|ページが見つかりません|页面不存在|找不到网页|找不到页面|已停止服务",
    re.IGNORECASE,
)
PARKED = re.compile(
    r"domain (?:name )?(?:is )?for sale|buy this domain|domain (?:has )?expired|域名出售|域名已过期|sedoparking|hugedomains\.com|parked domain|domain parking",
    re.IGNORECASE,
)
DATA = re.compile(
    r"open ?data|datasets?|data ?portal|download data|databank|statistics|statisti(?:k|que)|geodata|gis portal|geoportal|catalogue|catalog|dados abertos|datos abiertos|dati aperti|données ouvertes|offene daten|datensätze|opendatasoft|socrata|ckan|arcgis|气象|数据|統計|資料|데이터|データ|статист|данных|بيانات|estad[ií]stica|statistiek|meteorologi|geospatial|cartographie|cartograf[ií]a|weather|data.gov|information system|geoserver|dataverse|data repository|publicaciones|geonetwork",
    re.IGNORECASE,
)
LOGIN = re.compile(
    r"^\s*(log ?in|sign ?in|identification|authentication|authentification|connexion|登录|登入|anmelden|acceso|iniciar sesi[oó]n)(\b|\s|$)",
    re.IGNORECASE,
)
MEDIA = re.compile(
    r"(?:^text/(?:csv|tab-separated-values)|^application/(?:[\w.+-]*json|pdf|[\w.+-]*excel|[\w.+-]*spreadsheetml.sheet|zip|x-netcdf|[\w.+-]*xml)$)"
)
LABELS = {
    "data": "发现数据入口",
    "file": "文件或接口响应",
    "page": "网页可达",
    "review": "内容待核验",
    "redirect": "跳转待核验",
    "auth": "需要登录",
    "blocked": "访问受限",
    "rate": "限流",
    "missing": "链接不存在",
    "soft404": "疑似错误页",
    "parked": "疑似停放域名",
    "server": "服务异常",
    "timeout": "请求超时",
    "dns": "域名解析异常",
    "tls": "证书或连接异常",
    "network": "网络异常",
    "other": "其他响应",
    "unsafe": "地址不符合安全要求",
    "error": "检查程序异常",
}


def stamp():
    return dt.datetime.now(dt.UTC).isoformat(timespec="seconds")


def hostof(url):
    if re.search(r"[\x00-\x20\\\x7f]", url) or len(url) > 1800:
        raise ValueError("url")
    p = urlsplit(url)
    h = (p.hostname or "").encode("idna").decode().lower()
    if (
        p.scheme != "https"
        or p.username is not None
        or p.password is not None
        or p.port not in (None, 443)
        or RESERVED.search(h)
        or not re.fullmatch(r"(?:[a-z0-9-]+\.)+[a-z]{2,63}", h)
    ):
        raise ValueError("host")
    return h


def resolve(h):
    addrs = [v[4][0] for v in socket.getaddrinfo(h, 443, 0, socket.SOCK_STREAM)]
    if not addrs or not all(
        ipaddress.ip_address(ip).is_global and not ipaddress.ip_address(ip).is_multicast for ip in addrs
    ):
        raise ValueError("non-public route")
    return next((ip for ip in addrs if ":" not in ip), addrs[0])


def request(url, seconds):
    h = hostof(url)
    with LOCK:
        mutex = HOSTS.setdefault(h, threading.Lock())
    with mutex:
        ip = resolve(h)
        if ":" in ip:
            ip = "[" + ip + "]"
        u = urlsplit(url)
        target = urlunsplit(
            (
                "https",
                h,
                quote(u.path or "/", safe="/%=:;@,+$&!~*'()-._"),
                quote(u.query, safe="!$&'()*+,;=:@/?%-._~"),
                "",
            )
        )
        # No redirects in curl. Validate each destination separately, pin DNS, read a small prefix only.
        args = [
            "curl",
            "-q",
            "-sS",
            "--noproxy",
            "*",
            "--proto",
            "=https",
            "--connect-timeout",
            str(min(seconds, 6)),
            "--max-time",
            str(seconds),
            "--resolve",
            h + ":443:" + ip,
            "-A",
            "QingyangDataAtlas/1.0 (+https://data.qingyang.ai/atlas)",
            "-H",
            "Accept: text/html, application/json, */*;q=0.8",
            "-i",
            "--",
            target,
        ]
        with subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as proc:
            raw = proc.stdout.read(131072)
            proc.stdout.close()
            code = proc.wait()
        time.sleep(0.35)
    if code and not (code == 56 and len(raw) >= 131072) and not (code == 23 and len(raw) >= 131072):
        return (
            {6: "dns", 28: "timeout", 35: "tls", 51: "tls", 60: "tls", 77: "tls"}.get(code, "network"),
            {},
            b"",
        )
    for _ in range(4):
        head, sep, raw = raw.partition(b"\r\n\r\n")
        if not sep or not head.startswith(b"HTTP/"):
            return "network", {}, b""
        line, _, headers = head.partition(b"\r\n")
        status = int(line.split()[1])
        if status >= 200:
            return status, email.parser.BytesParser().parsebytes(headers), raw
    return "network", {}, b""


def classify(status, mime, body):
    if not isinstance(status, int):
        return status
    if status in (404, 410):
        return "missing"
    if status == 429:
        return "rate"
    if status in (401, 407):
        return "auth"
    if status in (403, 405, 406, 418, 423, 451):
        return "blocked"
    if status >= 500:
        return "server"
    if status < 200 or status >= 300:
        return "other"
    if not body.strip():
        return "review"
    if MEDIA.search(mime) and not re.search(rb"(?i)<(?:!doctype html|html|head|title)\b", body[:500]):
        return "file"
    if mime and not re.search(r"html|text/plain", mime):
        return "review"
    text = body.decode("utf-8", "replace")
    m = re.search(r"<title[^>]*>([^<]{0,500})", text, re.IGNORECASE)
    title = html.unescape(m[1]).strip() if m else ""
    text = re.sub(r"(?is)<(?:style|script|noscript)\b[^>]*>.*?(?:</(?:style|script|noscript)>|$)", " ", text)
    visible = " ".join(html.unescape(re.sub(r"<[^>]*>", " ", text)).split())
    intro = title + " " + visible[:420]
    if BLOCKS.search(intro):
        return "blocked"
    if PARKED.search(intro):
        return "parked"
    if MISSING.search(title) or MISSING.search(visible[:120]):
        return "soft404"
    if LOGIN.search(title) or re.search(r"""type\s*=\s*['"]password""", text[:50000], re.IGNORECASE):
        return "auth"
    if DATA.search(visible) and len(visible) > 45:
        return "data"
    if len(visible) < 85 or re.search(
        r"under construction|maintenance|coming soon|default web site|welcome to nginx|apache2 .*default|iis windows server",
        intro,
        re.IGNORECASE,
    ):
        return "review"
    return "page"


def check(row, seconds=10):
    start = time.monotonic()
    id, url = row[0], row[5]
    current = url
    record = {"id": id, "url": url, "time": stamp(), "status": 0, "bytes": 0, "hops": 0}
    try:
        for hop in range(6):
            record["hops"] = hop
            code, headers, body = request(current, seconds)
            if isinstance(code, int) and code in (301, 302, 303, 307, 308):
                if not headers.get("location"):
                    record["state"] = "redirect"
                    break
                current = urljoin(current, headers["location"].strip())
                if urlsplit(current).scheme != "https":
                    record["state"] = "redirect"
                    record["status"] = code
                    break
                continue
            mime = headers.get("Content-Type", "").split(";")[0].lower()
            record.update(
                status=code if isinstance(code, int) else 0, bytes=len(body), state=classify(code, mime, body)
            )
            if body:
                record["sample"] = hashlib.sha256(body).hexdigest()[:16]
            if (
                hop
                and urlsplit(url).path.strip("/")
                and not urlsplit(current).path.strip("/")
                and record["state"] in ("data", "page")
            ):
                record["state"] = "redirect"
            break
        else:
            record["state"] = "redirect"
    except socket.gaierror:
        record["state"] = "dns"
    except (UnicodeError, ValueError):
        record["state"] = "unsafe"
    except OSError:
        record["state"] = "network"
    except Exception as exc:  # noqa: BLE001 - preserve all results, then fail the batch
        record.update(state="error", exception=type(exc).__name__)
    record["ms"] = int((time.monotonic() - start) * 1000)
    return record


def run(rows, out, workers, seconds):
    done = {}
    if out.exists():
        for line in out.read_text().splitlines():
            if line.strip():
                rec = json.loads(line)
                done[(rec["id"], rec["url"])] = rec
    pending = [r for r in rows if (r[0], r[5]) not in done]
    # Interleave sites to avoid bursts against catalog providers.
    groups = collections.defaultdict(list)
    for r in pending:
        groups[urlsplit(r[5]).hostname].append(r)
    pending = [
        group[i]
        for i in range(max(map(len, groups.values()), default=0))
        for group in groups.values()
        if i < len(group)
    ]
    counts = collections.Counter()
    print(stamp(), "queued", len(pending), "resumed", len(done), flush=True)
    with (
        out.open("a", encoding="utf-8") as f,
        concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool,
    ):
        tasks = [pool.submit(check, row, seconds) for row in pending]
        for i, x in enumerate(concurrent.futures.as_completed(tasks), 1):
            r = x.result()
            counts.update([r["state"]])
            print(json.dumps(r, ensure_ascii=False), file=f, flush=True)
            if i % 100 == 0 or i == len(tasks):
                print(stamp(), i, dict(counts), flush=True)
    if counts["error"]:
        raise RuntimeError("Checker exceptions")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("source", type=Path)
    p.add_argument("out", type=Path)
    p.add_argument("--workers", type=int, default=20)
    p.add_argument("--seconds", type=int, default=10)
    args = p.parse_args()
    run(
        json.loads(args.source.read_text()),
        args.out,
        max(1, min(36, args.workers)),
        max(2, min(25, args.seconds)),
    )
