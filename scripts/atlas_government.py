"""Import catalog metadata, not individual portal data, from Common Data Index.

Dateno / Common Data Index, dataportals-registry (2026), CC BY 4.0
https://github.com/datenoio/dataportals-registry
https://creativecommons.org/licenses/by/4.0/
Adapted: filter, translate types, group topics/regions and project to atlas rows.
"""

import argparse
import collections
import hashlib
import io
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import parse_qsl, unquote, urlsplit

REPO = "datenoio/dataportals-registry"
LATEST = f"https://api.github.com/repos/{REPO}/releases/latest"
SOURCE = f"https://raw.githubusercontent.com/{REPO}"
INDEX = Path(__file__).resolve().parents[1] / "public/atlas/index.json"
KNOWN = {"v1.28.0": "ab8e93c787f0fd892b35800acfa81dffebd56257747880d1bdbd98a6da628a29"}

TYPES = {
    "Open data portal": "开放数据门户",
    "Geoportal": "地理数据门户",
    "Indicators catalog": "统计指标库",
    "Microdata catalog": "微观调查库",
    "General research repository": "研究资料库",
    "Scientific data repository": "科研数据库",
    "Data search engine": "数据搜索引擎",
    "Machine learning catalog": "机器学习目录",
    "API Catalog": "接口目录",
    "Metadata catalog": "元数据目录",
    "Data marketplace": "数据交易平台",
    "Datasets list": "数据集清单",
    "Other": "数据门户",
}
OWNERS = {
    "Local government": "地方政府",
    "Central government": "中央政府",
    "Regional government": "地区政府",
    "Federal government": "联邦政府",
    "Academy": "高校与研究机构",
    "Business": "商业机构",
    "Civil society": "社会组织",
    "International": "国际组织",
    "Community": "社区",
}
# Geographic scope refers to coverage, not the publisher's headquarters.
REGIONS = {
    "EU": "欧洲",
    "Africa": "非洲",
    "Oceania": "大洋洲",
    "ASEAN": "亚洲",
    "Caribbean": "北美洲",
    "MS": "北美洲",
    "FK": "南美洲",
    "NU": "大洋洲",
    "SH": "非洲",
    "EH": "非洲",
    "RE": "非洲",
    "WF": "大洋洲",
}
# Upstream uses both EU data themes and ISO 19115. Keep secondary themes for search.
THEMES = {
    "农业食品": {"AGRI", "Farming", "Agriculture"},
    "经济金融": {"ECON", "Economy"},
    "医疗健康": {"HEAL", "HEALTH", "Health"},
    "气候环境": {
        "ENVI",
        "ENV",
        "Environment",
        "Biota",
        "Inland Waters",
        "Oceans",
        "Climatology / Meteorology / Atmosphere",
    },
    "科技教育": {"TECH", "EDUC", "Science and technology", "Education"},
    "文化体育": {"CULT", "Culture"},
    "交通物流": {"TRAN", "Transport", "Transportation", "TRANSPORT"},
    "能源资源": {"ENER", "Energy"},
    "人口社会": {"SOCI", "SOC", "Society", "HOUS"},
    "地理空间": {
        "GEOS",
        "GEOG",
        "Location",
        "Boundaries",
        "Elevation",
        "Geoscientific Information",
        "Planning / Cadastre",
        "Imagery / Base Maps / Earth Cover",
    },
}
TOPICS = {code: topic for topic, codes in THEMES.items() for code in codes}
DEFAULTS = {
    "Geoportal": "地理空间",
    "Microdata catalog": "人口社会",
    "Scientific data repository": "科技教育",
    "General research repository": "科技教育",
}
SPECIFIC = {
    "国际贸易": "贸易企业",
    "trade": "贸易企业",
    "business register": "贸易企业",
    "companies": "贸易企业",
    "business registry": "贸易企业",
    "business directory": "贸易企业",
    "sport": "文化体育",
    "sports": "文化体育",
    "museum": "文化体育",
    "cultural heritage": "文化体育",
    "electricity": "能源资源",
    "machine learning": "互联网与AI",
    "artificial intelligence": "互联网与AI",
}
HOST = re.compile(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}")
RESERVED = re.compile(
    r"(^|\.)(localhost|internal|local|lan|home|intranet|private|invalid|onion|arpa|"
    r"example|test|dev|demo|staging|corp|token|login|tmp|sandbox|localhost\.localdomain|nip\.io|sslip\.io)(\.|$)"
)
# Only short navigation parameters. Drop ambiguous links instead of removing their parameters.
NAV_KEYS = set(
    "id idcliente lang language site project map mapname client name page type "
    "a app m c p application config viewer niscode portal_id portal idpage "
    "appId configId view version scope category search q f".lower().split()
)
UNSAFE = re.compile(
    r"(?:^|[^a-z0-9])(?:admin|internal|private|login|logout|signin|signup|session|sso|oauth|auth|"
    r"account|register|reset|activate|revoke|upload|subscribe|unsubscribe|bulk|export|downloads?|"
    r"create|edit|save|submit|update|delete|remove|destroy|modify|import|publish|post|put|"
    r"password|passwd|token|signature|sig|secret|jwt|api[_-]?key|access[_-]?key|key|credential|"
    r"authorization|redirect|callback|returnurl|next|action|cmd)(?:[^a-z0-9]|$)|"
    r"\.(?:zip|gz|bz2|xz|7z|tar|rar|zst|parquet|nc|tiff?|shp|exe|dmg|pkg|pdf|csv|tsv|xlsx?|jsonl?|xml|ndjson|sql|db|mp4|bin)\b|"
    r'[a-z0-9_-]{32,}|[a-f0-9]{24,}|[a-z]+:|//|[\x00-\x20\x7f\\@<>"{}\[\]]|(?:^|/)\.\.(?:/|$)',
    re.IGNORECASE,
)
BAD_TEXT = re.compile(
    r"[<>@\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|https?://|"
    r"^(?:[=+\-]|404 not found|access denied|unable to extract|I could not access|unknown\b|"
    r"government of unknown|no (?:data|information) extracted|no direct extraction|"
    r"extract(?:ed)? (?:data output|catalog|metadata)|url information extraction|"
    r"not (?:explicitly|publicly|specified|available|provided) |no (?:match found|raw data|"
    r"explicit catalog|information available|schema|extraction performed|result found))|"
    r"not explicitly stated|\(extracted\)|metadata extraction|"
    r"(?:password|token|api[_-]?key|signature)\s*=",
    re.IGNORECASE,
)


def safe_url(url):
    if not isinstance(url, str) or not url.startswith("https://") or len(url) > 450:
        return False
    if re.search(r"[\s\\@\x00-\x1f\x7f]|%(?![a-fA-F0-9]{2})", url):
        return False
    try:
        dst = urlsplit(url)
        host = dst.hostname or ""
        if (
            len(host) > 253
            or re.search(r"internal|intranet|private|localhost|[0-9a-f]{24,}", host)
            or re.search(r"(^|[.-])(?:intern|development|login)([.-]|$)", host)
            or re.match(r"(?:admin|auth|sso|oauth)\.", host)
            or not HOST.fullmatch(host)
            or RESERVED.search(host)
            or dst.port not in (None, 443)
            or dst.username is not None
        ):
            return False
        tail = unquote(url[8 + len(dst.netloc) :], errors="strict")
        if (
            "%" in tail
            or UNSAFE.search(tail)
            or re.search(
                r"login|logout|private|resetpassword|changepassword|delete|unlock|^/logout|"
                r"api[_-]?key|jsessionid|[&;?]\w*(?:token|secret|signature|password)=",
                tail,
                re.IGNORECASE,
            )
        ):
            return False
        for query in [dst.query, dst.fragment.partition("?")[2]]:
            for key, value in parse_qsl(query, keep_blank_values=True, strict_parsing=True, max_num_fields=10):
                if key.lower() not in NAV_KEYS or len(value) > 24 or re.search(r"[&;=?#]", value):
                    return False
        if "=" in dst.fragment.partition("?")[0]:
            return False
    except (ValueError, UnicodeError):
        return False
    return True


def location(record, places):
    codes, tags = set(), []
    for item in record["coverage"]:
        area = item["location"]
        geo = area.get("country") or area.get("macroregion") or {}
        code = geo.get("id")
        if code in places:
            codes.add(code)
        else:
            codes.add(REGIONS.get(code, "全球"))
        if (code not in places and code != "World") or len(record["coverage"]) > 1:
            tags.append(geo.get("name"))
    if len(codes) == 1:
        return codes.pop(), tags
    regions = {places.get(code, {}).get("region", code) for code in codes}
    return (regions.pop() if len(regions) == 1 else "全球"), tags


def project(record, places):
    kind = record["catalog_type"]
    scope, area_tags = location(record, places)
    names = [t["name"] for t in record["topics"]]
    labels = [TOPICS[t["id"]] for t in record["topics"] if t["id"] in TOPICS]
    tags = [t for t in record["tags"] if t != "has_api"]
    if kind == "Machine learning catalog":
        topic = "互联网与AI"
    elif kind == "Geoportal":
        topic = "地理空间"
    else:
        fallback = labels[0] if labels else DEFAULTS.get(kind, "综合目录")
        if kind == "Open data portal" and len(set(labels)) > 1:
            fallback = "综合目录"
        topic = next((SPECIFIC[t.lower()] for t in tags if t.lower() in SPECIFIC), fallback)
    access = record["access_mode"]
    terms = [
        *area_tags,
        OWNERS.get(record["owner"]["type"]),
        kind,
        *labels,
        record["software"]["name"],
        *names,
        *tags,
    ]
    if "restricted" in access:
        terms.insert(0, "部分受限" if "open" in access else "访问受限")
    keywords = []
    for term in terms:
        if not term or term.lower() in ("unknown", "other") or len(term) > 70 or BAD_TEXT.search(term.strip()):
            continue
        term = term.strip().replace(", ", " / ")
        if term and term not in keywords:
            keywords.append(term)
        if len(keywords) >= 12:
            break
    owner = record["owner"]["name"].strip()
    if owner.lower() in ("unknown", "not provided") or BAD_TEXT.search(owner):
        owner = ""
    # The registry documented recycled uids in v1.28.0. Preserve the source slug's
    # identity across uid repairs and URL changes. Do not conflate distinct slugs.
    key = hashlib.sha256(record["id"].encode()).hexdigest()[:16]
    return [
        "gov-" + key,
        scope,
        topic,
        record["name"].strip(),
        owner,
        record["link"],
        TYPES[kind],
        ", ".join(keywords),
    ]


def convert(lines, places):
    rows, counts, ids = {}, collections.Counter(), set()
    for line in lines:
        record = json.loads(line)
        counts["input"] += 1
        if record["status"] != "active":
            counts["not_active"] += 1
            continue
        slug = record["id"]
        if not re.fullmatch(r"[A-Za-z0-9-]+", slug) or slug in ids:
            raise ValueError("Invalid or duplicate registry id")
        ids.add(slug)
        name = record["name"].strip()
        if (record.get("properties") or {}).get("unfinished") or not name or BAD_TEXT.search(name):
            counts["incomplete"] += 1
            continue
        if not record["link"].startswith("https://"):
            counts["not_https"] += 1
            continue
        if not safe_url(record["link"]):
            counts["unsafe_or_non_landing"] += 1
            continue
        row = project(record, places)
        dest = urlsplit(row[5])
        key = (dest.hostname, dest.path.rstrip("/"), dest.query, dest.fragment)
        if key in rows:
            counts["duplicates"] += 1
            if rows[key][0] < row[0]:
                continue
        rows[key] = row
    if len({row[0] for row in rows.values()}) != len(rows):
        raise ValueError("Atlas key collision")
    counts["output"] = len(rows)
    return sorted(rows.values(), key=lambda r: r[0]), counts


def fetch(url):
    # Never fetch a catalog-provided link. Only the repository metadata and release
    # snapshot are required. Disable .curlrc and reject redirects.
    return subprocess.check_output(
        [
            "curl",
            "-q",
            "--proto",
            "=https",
            "--compressed",
            "--retry",
            "2",
            "--fail",
            "--silent",
            "--show-error",
            "--connect-timeout",
            "12",
            "--max-time",
            "150",
            "--max-filesize",
            "140000000",
            "--",
            url,
        ]
    )


def read_count(readme):
    if not ("**Data:** CC BY 4.0" in readme and "https://creativecommons.org/licenses/by/4.0/" in readme):
        raise ValueError("Review upstream license before refreshing")
    count = re.search(r"`data/datasets/full\.jsonl`.*?\*\*([0-9,]+)\*\*", readme)
    if not count:
        raise ValueError("No release row count in README")
    return int(count[1].replace(",", ""))


def refresh(outfile, version=None):
    version = version or json.loads(fetch(LATEST))["tag_name"]
    if not re.fullmatch(r"v\d+\.\d+\.\d+", version):
        raise ValueError("Expected a published release tag")
    base = f"{SOURCE}/{version}"
    expected = read_count(fetch(base + "/README.md").decode())
    url = base + "/data/datasets/full.jsonl"
    payload = fetch(url)
    digest = hashlib.sha256(payload).hexdigest()
    if version in KNOWN and digest != KNOWN[version]:
        raise ValueError("Release checksum changed")
    places = json.loads(INDEX.read_bytes())["places"]
    rows, counts = convert(io.BytesIO(payload), places)
    if counts["input"] != expected or not rows:
        raise ValueError("Incomplete or empty snapshot")
    outfile.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=outfile.parent, delete=False) as dest:
        pending = Path(dest.name)
        try:
            json.dump(rows, dest, ensure_ascii=False, separators=(",", ":"))
            dest.write("\n")
            dest.close()
            os.replace(pending, outfile)
        finally:
            pending.unlink(missing_ok=True)
    return {"version": version, "source": url, "sha256": digest, "counts": counts}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("outfile", type=Path)
    parser.add_argument("--version", help="Lock to a release such as v1.28.0. Default: latest.")
    args = parser.parse_args()
    print(json.dumps(refresh(args.outfile, args.version), ensure_ascii=False))
