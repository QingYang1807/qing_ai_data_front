"""Build a data-only edition from HTTPS landing pages and public registry metadata."""

import argparse
import collections
import datetime as dt
import gzip
import json
import re
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

import atlas_health as probe

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / "public/atlas/index.json"
SUCCESS = {"data", "file", "page"}
SAME_SITE_SKIP = {
    "github.com",
    "data.world",
    "arcgis.com",
    "opendata.arcgis.com",
    "hub.arcgis.com",
    "sites.google.com",
    "drive.google.com",
    "docs.google.com",
    "facebook.com",
}
DEFAULTS = {
    "综合目录": ["wdi", "owid", "un-data", "world-bank", "microdata"],
    "地理空间": ["overture", "geonames", "natural-earth", "copernicus"],
    "经济金融": ["imf", "fred", "bis"],
    "气候环境": ["era5", "copernicus", "earthdata"],
    "贸易企业": ["comtrade", "opencorporates", "wb-enterprise"],
    "医疗健康": ["who", "dhs"],
    "互联网与AI": ["kaggle", "commoncrawl", "wikimedia"],
    "人口社会": ["microdata", "undp", "worldpop"],
    "能源资源": ["gem", "irena"],
    "农业食品": ["faostat", "wfp", "openfoodfacts"],
    "科技教育": ["openalex", "crossref", "arxiv"],
    "交通物流": ["mobility", "airports", "flight"],
    "文化体育": ["imdb", "wikimedia", "openlibrary"],
}
SPECIAL = [
    ("air quality|pollution", ["openaq"]),
    ("company register|business register|companies register", ["gleif", "opencorporates"]),
    ("weather|meteorolog|forecast|climat", ["open-meteo", "era5"]),
    ("earthquake|seismic", ["usgs-earthquakes"]),
    ("water quality", ["gov-75c5d811ba295dce"]),
    ("budget|expenditure|government spending|finance", ["govfin", "imf", "obudget", "gov-ccc2dff17e2471b2"]),
    ("national statistics|census", ["wdi", "stat"]),
    (
        "administrative boundaries|geospatial|national maps",
        ["gov-61f21bba92ecadf9", "boundaries", "overture"],
    ),
    ("zip codes|postal codes|locations", ["geonames"]),
    ("legislation|national laws", ["legal", "worldlii", "natlex"]),
    ("procurement|contracting", ["gov-a515f2d6d1f2ff9b", "procure"]),
    ("land ownership", ["gov-fc54a5a0bba294e8", "re3-100012708"]),
    ("election|vote", ["idea"]),
    ("population|census", ["worldpop", "microdata"]),
]


def load(p):
    return json.loads(p.read_bytes())


def curated():
    names = ("id", "scope", "topic", "name", "publisher", "url")
    return [
        [s[k] for k in names] + ["精选", ""]
        for file in ("topics", "local")
        for s in load(ROOT / f"src/components/atlas/{file}.json")
    ]


def key(url):
    return re.sub(r"^(?:https://)(?:www\.)?([^/?#:]+)(?::443)?", r"\1", url).removesuffix("/")


def host(r):
    return urlsplit(r[5]).hostname.removeprefix("www.")


def clean(row):
    if len(row) != 8 or not all(isinstance(s, str) and len(s) <= 4096 for s in row) or not row[3]:
        raise ValueError("Invalid source shape")
    probe.hostof(row[5])
    if not re.fullmatch(r"[a-zA-Z0-9_.-]+", row[0]):
        raise ValueError("Invalid source ID")
    return row


def combine(snapshot, government, research):
    # Keep the original cohort and canonical IDs searchable, even after a site disappears.
    old = [r for r in snapshot["portals"] if r[0].startswith("odi-")]
    seen = {key(r[5]) for r in curated()}
    seen.update("data.worldbank.org/indicator/" + r[0] for r in snapshot["indicators"])
    result = []
    for row in [*old, *research, *government]:
        url = key(clean(row)[5])
        if url in seen:
            continue
        result.append(row)
        seen.add(url)
    if (
        len(old) != 3666
        or result[:3666] != old
        or len(result) < 40000
        or len({r[0] for r in result}) != len(result)
    ):
        raise ValueError("Coverage or uniqueness check failed")
    return result


def observe(before, obs):
    state = obs["state"]
    if state not in probe.LABELS or state == "error":
        raise ValueError("Unexpected probe failure")
    if state == "missing" and (before or {}).get("state") not in ("missing", "suspect"):
        state = "suspect"
    return {"state": state, "at": obs["time"], "code": obs["status"]}


def apply(rows, previous, logs):
    prev = {r[0]: r[5] for r in previous.get("portals", []) + previous.get("support", [])}
    urls = {r[0]: r[5] for r in rows}
    # A reused id does not transfer a check to a new URL.
    health = {
        i: {k: v[k] for k in ("state", "at", "code")}
        for i, v in previous.get("health", {}).items()
        if i in urls and prev.get(i) == urls[i]
    }
    for p in logs:
        for line in p.read_text().splitlines():
            obs = json.loads(line)
            i = obs["id"]
            if urls.get(i) != obs["url"]:
                continue
            if i in health and obs["time"] <= health[i]["at"]:
                continue
            health[i] = observe(health.get(i), obs)
    return health


def suggestions(data):
    health = data["health"]
    now = dt.datetime.fromisoformat(data["updated"])
    bysite = collections.defaultdict(list)
    byname = collections.defaultdict(list)
    byorg = collections.defaultdict(list)
    national = collections.defaultdict(list)
    available = {}

    def norm(s):
        return " ".join(re.findall(r"\w+", s.casefold()))

    def usable(r):
        check = health.get(r[0], {})
        return check.get("state") in SUCCESS and (now - dt.datetime.fromisoformat(check["at"])).days <= 40

    for row in data["portals"] + data["support"]:
        if not usable(row):
            continue
        i, c, topic, name, org, _, kind, tags = row
        available[i] = row
        bysite[host(row)].append(row)
        if kind in ("原站主页", "专题参考"):
            continue
        if c != "全球":
            if len(norm(name)) >= 9 and norm(name) not in {
                "national maps",
                "national statistics",
                "government spending",
                "national laws",
                "draft legislation",
                "water quality",
                "administrative boundaries",
                "land ownership",
                "locations zip codes",
            }:
                byname[c, norm(name)].append(row)
            if len(norm(org)) >= 8 and norm(org) not in {
                "international organizations",
                "international organisations",
                "government",
                "open data",
                norm(data["places"].get(c, {}).get("en", "")),
            }:
                byorg[c, norm(org)].append(row)
            if kind == "精选" or (
                tags.startswith("中央政府,")
                and kind in ("统计指标库", "开放数据门户", "地理数据门户")
                and (
                    topic == "综合目录"
                    or re.search(
                        r"statisti|national|nacion|federal|\bstate\b|国立|政府|全国|国家",
                        name + " " + org,
                        re.IGNORECASE,
                    )
                )
            ):
                national[c].append(row)

    def offer(row):
        i, c, topic, name, org, url, kind, _ = row
        h = host(row)

        def valid(n):
            return bool(n) and key(n[5]) != key(url)

        def pick(options, reason):
            candidates = [n for n in options if valid(n)]
            if candidates:

                def rank(n):
                    return (
                        norm(name) != norm(n[3]),
                        n[6] != "原站主页",
                        n[2] != topic,
                        n[6] != "精选",
                        health[n[0]]["state"] == "page",
                        len(n[5]),
                    )

                n = min(candidates, key=rank)
                return [n[3], n[5], reason]

        if h not in SAME_SITE_SKIP and h not in {
            "data.gouv.fr",
            "data.gov.uk",
            "data.gov",
            "opendatasoft.com",
            "data.gov.tw",
        }:
            found = pick(
                [
                    n
                    for n in bysite[h]
                    if n[6] == "原站主页"
                    or (
                        n[1] == c
                        and (
                            norm(n[3]) == norm(name)
                            or not urlsplit(n[5]).path.strip("/")
                            or (n[2] == topic and n[4] == org and bool(org) and topic != "综合目录")
                        )
                    )
                ],
                "同站其他入口",
            )
            if found:
                return found
        linked = available.get(data.get("migrations", {}).get(i))
        if valid(linked):
            return [linked[3], linked[5], "同机构迁移线索"]
        found = pick(
            [
                n
                for n in byorg.get((c, norm(org)), [])
                if norm(n[3]) == norm(name)
                or (n[2] == topic and topic != "综合目录" and n[6] not in ("政府部门", "地方政府"))
                or n[6] in ("精选", "开放数据门户", "统计指标库")
            ],
            "同地区同名机构",
        )
        if found:
            return found
        found = pick(
            [
                n
                for n in byname.get((c, norm(name)), [])
                if n[2] == topic
                and norm(name)
                not in {
                    "government budget",
                    "weather forecast",
                    "air quality",
                    "company register",
                    "open data portal",
                    "election results",
                }
            ],
            "同地区同名目录",
        )
        if found:
            return found
        # Several institutions in the same country can share a broad subject.
        # Only use national catalogs for regional matches, never a random city.
        for regex, ids in SPECIAL:
            if re.search(regex, name, re.IGNORECASE):
                for other in ids:
                    n = available.get(other)
                    if valid(n):
                        return [n[3], n[5], "全球专题参考"]
        if topic != "综合目录":
            found = pick([n for n in national.get(c, []) if n[2] == topic], "同地区同领域")
            if found:
                return found
        if topic == "综合目录":
            found = pick([n for n in national.get(c, []) if n[2] == topic], "同地区综合目录")
            if found:
                return found
            found = pick(
                [n for n in national.get(c, []) if n[6] in ["统计指标库", "开放数据门户"]], "同地区国家级目录"
            )
            if found:
                return found
        if kind in ("地方政府", "政府部门"):
            found = pick(
                [
                    n
                    for n in national.get(c, [])
                    if n[2] == "综合目录" and (n[6] in ("开放数据门户", "统计指标库") or n[6] == "精选")
                ],
                "同地区综合目录",
            )
            if found:
                return found
        for other in DEFAULTS.get(topic, []):
            n = available.get(other)
            if valid(n):
                return [n[3], n[5], "全球综合参考" if topic == "综合目录" else "全球领域参考"]

    for row in data["portals"]:
        v = health.get(row[0])
        if not v:
            continue
        v.pop("alt", None)
        if v["state"] not in ("data", "file", "page"):
            alt = offer(row)
            if alt:
                v["alt"] = alt


def validate(data):
    rows = data["portals"]
    health = data["health"]
    ids = {r[0] for r in rows}
    if len(rows) < 40000 or len(ids) != len(rows) or len(data["indicators"]) < 1400:
        raise ValueError("Incomplete snapshot")
    if len([i for i in ids if i.startswith("odi-") and i in health]) != 3666:
        raise ValueError("Incomplete baseline")
    addresses = {
        key(clean(r)[5]): r[0] for r in rows + data["support"] if health.get(r[0], {}).get("state") in SUCCESS
    }
    for v in health.values():
        if "alt" in v and key(v["alt"][1]) not in addresses:
            raise ValueError("Unverified alternative")
    print(
        "edition",
        data["updated"],
        "portals",
        len(rows),
        "checked",
        len(ids & health.keys()),
        "alternatives",
        sum("alt" in v for v in health.values()),
    )


def encode(data):
    validate(data)
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()


def rotation(rows, health, limit):
    return sorted(rows, key=lambda r: (health.get(r[0], {}).get("at", ""), r[0]))[:limit]


def refresh(feed, quick=False, discover=False):
    baked = load(SNAPSHOT)
    previous = baked
    if feed.exists():
        prior = json.loads(gzip.decompress(feed.read_bytes()))
        validate(prior)
        if prior["updated"] > previous["updated"]:
            previous = prior
    data = {
        **previous,
        "places": baked["places"],
        "indicators": baked["indicators"],
        "support": curated() + [r for r in previous["support"] if r[6] != "精选"],
    }
    warnings = []
    with tempfile.TemporaryDirectory() as wd:
        wd = Path(wd)
        if discover:
            import atlas_government
            import atlas_research

            def discover_source(prefix, fetch):
                old = [r for r in previous["portals"] if r[0].startswith(prefix + "-")]
                try:
                    dest = wd / (prefix + ".json")
                    stats = fetch(dest)
                    fresh = load(dest)
                    if len(fresh) < len(old) * 0.95:
                        raise ValueError("Incomplete registry")
                    for r in fresh:
                        clean(r)
                    print(prefix, stats)
                    data.setdefault("discovery", {})[prefix] = probe.stamp()
                    return fresh
                except Exception as exc:  # noqa: BLE001 - one registry must not interrupt the other
                    print("::warning::Registry retained", prefix, type(exc).__name__)
                    warnings.append(prefix)
                    return old

            gov = discover_source("gov", atlas_government.refresh)
            research = discover_source("re3", lambda p: atlas_research.refresh(p, atlas_research.download()))
            data["portals"] = combine(baked, gov, research)
            old = {r[0]: r[5] for r in previous["portals"]}
            current = {r[0]: r[5] for r in data["portals"]}
            if len(old.keys() - current.keys()) > 0.05 * len(old):
                raise ValueError("Excessive removals, review upstream")
            print(
                "added",
                len(current.keys() - old.keys()),
                "removed",
                len(old.keys() - current.keys()),
                "changed",
                sum(old[k] != current[k] for k in old.keys() & current.keys()),
            )
        rows = data["portals"] + data["support"]
        h = apply(rows, previous, [])
        batch = []
        for group, limit in [
            (data["portals"][:3666], 550),
            (data["portals"][3666:], 1500),
            (data["support"], 90),
        ]:
            batch.extend(rotation(group, h, 8 if quick else limit))
        probe.run(batch, wd / "checks.jsonl", 16, 12)
        data["health"] = apply(rows, previous, [wd / "checks.jsonl"])
        good = sum(data["health"][r[0]]["state"] in SUCCESS | {"review", "auth", "blocked"} for r in batch)
        if good < max(1, len(batch) * 0.12):
            raise ValueError("Check network failure, retaining previous edition")
    data["updated"] = probe.stamp()
    data["asOf"] = data["updated"][:10]
    suggestions(data)
    blob = gzip.compress(encode(data), compresslevel=7, mtime=0)
    if len(blob) > 7_500_000:
        raise ValueError("Feed size requires review")
    feed.parent.mkdir(parents=True, exist_ok=True)
    feed.write_bytes(blob)
    if warnings:
        print("::warning::Last known good registry retained for " + ",".join(warnings))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("feed", type=Path)
    p.add_argument("--quick", action="store_true")
    p.add_argument("--discover", action="store_true")
    args = p.parse_args()
    refresh(args.feed, args.quick, args.discover)
