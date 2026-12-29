"""Discover repositories from the CC0 re3data registry, without visiting their sites.

Usage from frontend: python3 scripts/atlas_research.py OUTFILE [--archive LOCAL_ZIP]
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import subprocess
import tempfile
from collections import Counter
from pathlib import Path
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree as ET
from zipfile import ZipFile

TERMS = "https://www.re3data.org/data"
EXPORT = "https://www.re3data.org/export/re3data-repositories.zip"
NS = "{http://www.re3data.org/schema/4-0}"
INDEX = Path(__file__).resolve().parents[1] / "public/atlas/index.json"
MAX_BYTES = 32 * 1024 * 1024

# A navigation topic is a local approximation. Keep source subject names and keywords as well.
DFG = {
    "1": ("人口社会", "人文社会科学"),
    "11": ("文化体育", "人文学科"),
    "111": ("文化体育", "古代文化"),
    "112": ("文化体育", "历史"),
    "113": ("文化体育", "艺术史 音乐 戏剧 媒体研究"),
    "114": ("文化体育", "语言学"),
    "115": ("文化体育", "文学"),
    "116": ("文化体育", "人类学 文化研究"),
    "117": ("文化体育", "神学"),
    "118": ("文化体育", "哲学"),
    "12": ("人口社会", "社会与行为科学"),
    "121": ("科技教育", "教育研究"),
    "122": ("人口社会", "心理学"),
    "123": ("人口社会", "社会科学"),
    "12304": ("人口社会", "政治学"),
    "124": ("经济金融", "经济学"),
    "12403": ("经济金融", "会计 金融"),
    "12404": ("贸易企业", "管理 营销"),
    "12406": ("经济金融", "统计学 计量经济学"),
    "125": ("人口社会", "法学"),
    "2": ("科技教育", "生命科学"),
    "21": ("科技教育", "生物学"),
    "211": ("科技教育", "生物医学基础研究"),
    "212": ("科技教育", "植物学"),
    "213": ("科技教育", "动物学"),
    "22": ("医疗健康", "医学"),
    "223": ("医疗健康", "神经科学"),
    "23": ("农业食品", "农业 林业 兽医学"),
    "23101": ("农业食品", "土壤学"),
    "23106": ("农业食品", "林业"),
    "3": ("科技教育", "自然科学"),
    "31": ("科技教育", "化学"),
    "32": ("科技教育", "物理学"),
    "325": ("科技教育", "天体物理 天文学"),
    "33": ("科技教育", "数学"),
    "34": ("地理空间", "地球科学"),
    "341": ("气候环境", "大气 海洋 气候研究"),
    "342": ("地理空间", "地质 古生物"),
    "343": ("地理空间", "地球物理 大地测量"),
    "34302": ("地理空间", "遥感 测绘 地理信息"),
    "344": ("地理空间", "矿物 岩石 地球化学"),
    "345": ("地理空间", "地理学"),
    "346": ("气候环境", "水资源"),
    "4": ("科技教育", "工程科学"),
    "41": ("科技教育", "机械与工业工程"),
    "42": ("科技教育", "热能与过程工程"),
    "422": ("能源资源", "流体与热能工程"),
    "43": ("科技教育", "材料科学"),
    "44": ("科技教育", "计算机 系统与电气工程"),
    "44104": ("交通物流", "交通运输系统"),
    "44203": ("能源资源", "电力系统"),
    "443": ("互联网与AI", "计算机科学"),
    "44304": ("互联网与AI", "人工智能 机器学习"),
    "45": ("科技教育", "建筑 土木工程"),
}
# Only translate exact metadata keywords, never infer dataset coverage from an institution.
KEYWORDS = {
    "agriculture": "农业",
    "archaeology": "考古",
    "astronomy": "天文学",
    "atmosphere": "大气",
    "biodiversity": "生物多样性",
    "business": "商业",
    "cancer": "癌症",
    "census": "人口普查",
    "climate": "气候",
    "climate change": "气候变化",
    "corpora": "语料库",
    "demography": "人口学",
    "earthquake": "地震",
    "ecology": "生态",
    "economics": "经济学",
    "ecosystem": "生态系统",
    "education": "教育",
    "energy": "能源",
    "environment": "环境",
    "geology": "地质",
    "health": "健康",
    "history": "历史",
    "hydrology": "水文",
    "maps": "地图",
    "meteorology": "气象",
    "microdata": "微观数据",
    "multidisciplinary": "跨学科",
    "oceanography": "海洋学",
    "population": "人口",
    "remote sensing": "遥感",
    "satellite": "卫星",
    "statistics": "统计",
    "survey": "调查",
    "temperature": "温度",
    "transportation": "交通运输",
    "water": "水",
    "weather": "天气",
    "artificial intelligence": "人工智能",
    "machine learning": "机器学习",
    "natural language processing": "自然语言处理",
    "neuroscience": "神经科学",
    "archaeological data": "考古资料",
    "census data": "人口普查",
    "finance": "金融",
    "earth sciences": "地球科学",
    "environmental science": "环境科学",
    "ocean": "海洋",
    "solar energy": "太阳能",
    "solar radiation": "太阳辐射",
    "seismology": "地震学",
    "precipitation": "降水",
    "ecological data": "生态数据",
    "air quality": "空气质量",
}
TITLE_TOPICS = {
    "气候环境": r"climate|environmental|meteorolog\w+|biodiversity|ecolog\w+|oceanograph\w*|weather",
    "地理空间": r"geospatial|geographic\w*|cartograph\w*|earth observation|remote sensing|gis|satellite imagery",
    "能源资源": r"(?<!high )(?<!dark )energy(?! physics)|electricity|renewables",
    "交通物流": r"transportation|traffic|transit|aviation|railway|maritime",
    "经济金融": r"economics|finance|financial|banking",
    "贸易企业": r"international trade|business|trade statistics|corporate",
    "人口社会": r"population|census|social science[s]?|public opinion|social survey",
    "医疗健康": r"clinical|health|medical|epidemiolog\w+|cancer|disease",
    "农业食品": r"agricultur\w+|forestry|food|fisheries",
    "文化体育": r"archaeolog\w+|linguistic\w*|heritage|historical|sports|arts",
    "互联网与AI": r"artificial intelligence|machine learning|internet|social media",
}


def fetch(url: str) -> bytes:
    return subprocess.check_output(
        [
            "curl",
            "-q",
            "-fsSL",
            "--proto",
            "=https",
            "--max-redirs",
            "3",
            "--connect-timeout",
            "10",
            "--max-time",
            "90",
            "--retry",
            "2",
            "--max-filesize",
            str(MAX_BYTES),
            url,
        ]
    )


def download() -> bytes:
    terms = fetch(TERMS).decode()
    # A CC0 badge also appears in the footer. Only trust the entry-specific notice.
    license_block = terms.partition("<h2>Data license</h2>")[2].partition("</p>")[0]
    if (
        'href="https://creativecommons.org/publicdomain/zero/1.0/"' not in license_block
        or "the database entries of re3data.org" not in license_block
        or 'href="/export/re3data-repositories.zip"' not in terms
    ):
        raise ValueError("Review the re3data export and license before updating")
    return fetch(EXPORT)


def valid_url(url: str) -> bool:
    try:
        parsed = urlsplit(url)
        host = parsed.hostname or ""
        return (
            url.startswith("https://")
            and len(url) <= 450
            and parsed.username is None
            and parsed.port in (None, 443)
            and not host.endswith(
                (
                    ".localhost",
                    ".local",
                    ".internal",
                    ".onion",
                    ".home",
                    ".lan",
                    ".invalid",
                    ".test",
                    ".example",
                    ".arpa",
                )
            )
            and bool(re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", host))
            and not re.search(r"[\s\\\x00-\x1f\x7f]", url)
            and not re.search(
                r"https?:/|[?&](?:password|token|access_token|api_?key)=", unquote(url[8:]), re.IGNORECASE
            )
        )
    except ValueError:
        return False


def clean(value: str) -> str:
    return " ".join(value.split())


def values(node: ET.Element, path: str) -> list[str]:
    return [clean(e.text) for e in node.findall(path) if e.text and e.text.strip()]


def institution(repo: ET.Element, countries: dict[str, str]) -> tuple[str, str]:
    # The technical host or funder is not necessarily the publisher.
    for role, note in [
        ("general", ""),
        ("technical", "（技术支持）"),
        ("funding", "（资助）"),
        ("sponsoring", "（赞助）"),
    ]:
        for org in repo.findall("institution"):
            name = clean(org.findtext("institutionName", ""))
            if name and role in values(org, "responsibilityType"):
                country = countries.get(org.findtext("institutionCountry", ""))
                return name + note, "机构所在地 " + country if country else ""
    return "", ""


def topics(repo: ET.Element) -> tuple[str, list[str]]:
    subjects = []
    for field in repo.findall("subject"):
        code = field.findtext("subjectId", "") if field.get("subjectScheme") == "DFG" else ""
        name = clean(field.findtext("subjectName", ""))
        if name:
            subjects.append((code, name))
    # re3data includes ancestor subjects, e.g. 341 also carries 34 and 3.
    leaves = [
        (code, name)
        for code, name in subjects
        if not code or not any(other != code and other.startswith(code) for other, _ in subjects)
    ]
    labels = [next((DFG[c[:i]] for i in range(len(c), 0, -1) if c[:i] in DFG), ("", "")) for c, _ in leaves]
    keywords = values(repo, "keyword")
    votes = Counter(label for label, _ in labels if label)
    topic = votes.most_common(1)[0][0] if votes else "综合目录"
    titles = [repo.findtext("repositoryName", ""), *values(repo, "additionalName")]
    # A title can be more specific than a broad subject such as "Engineering Sciences".
    title_topic = next(
        (
            name
            for title in titles
            for name, expression in TITLE_TOPICS.items()
            if re.search(r"\b(?:" + expression + r")\b", title, re.IGNORECASE)
        ),
        "",
    )
    if (
        "multidisciplinary" in values(repo, "type")
        or "multidisciplinary" in map(str.lower, keywords)
        or len({c[0] for c, _ in leaves if c}) >= 3
    ):
        topic = "综合目录"
    elif title_topic:
        topic = title_topic
    translated = [KEYWORDS.get(k.casefold(), "") for k in keywords]
    tags = [zh for _, zh in labels] + translated + [name for _, name in leaves] + keywords
    return topic, tags


def record(repo: ET.Element, countries: dict[str, str], stats: Counter) -> list[str] | None:
    url = repo.findtext("repositoryUrl", "").strip()
    if repo.find("endDate/offline") is not None:
        stats["offline"] += 1
        return None
    if repo.findtext("databaseAccess/databaseAccessType") == "closed" or set(
        values(repo, "dataAccess/dataAccessType")
    ) == {"closed"}:
        stats["closed_access"] += 1
        return None
    if not valid_url(url):
        stats["http" if url.startswith("http://") else "invalid_url"] += 1
        return None
    name = clean(repo.findtext("repositoryName", ""))
    org, location = institution(repo, countries)
    if not name or not org:
        stats["incomplete"] += 1
        return None
    topic, tags = topics(repo)
    if repo.find("endDate/closed") is not None:
        tags.insert(0, "登记有停止收录日期")
    if repo.findtext("databaseAccess/databaseAccessType") == "restricted":
        tags.insert(0, "目录访问受限")
    tags = [location, *values(repo, "additionalName"), *tags]
    words = ", ".join(dict.fromkeys(t for t in tags if t))
    identifier = repo.findtext("identifiers/re3data", "").removeprefix("r3d")
    return ["re3-" + identifier, "全球", topic, name, org, url, "科研仓储", words]


def convert(blob: bytes, countries: dict[str, str]) -> tuple[list[list[str]], Counter]:
    if len(blob) > MAX_BYTES:
        raise ValueError("Unexpected archive size")
    stats = Counter()
    rows = []
    with ZipFile(io.BytesIO(blob)) as archive:
        files = archive.infolist()
        names = {item.filename for item in files}
        if (
            not files
            or len(names) != len(files)
            or len(files) > 20_000
            or sum(item.file_size for item in files) > 128 * 1024 * 1024
        ):
            raise ValueError("Bad or oversized repository list")
        stats["records"] = len(files)
        for item in sorted(files, key=lambda info: info.filename):
            if not re.fullmatch(r"[0-9]+\.xml", item.filename) or item.file_size > 1_048_576:
                raise ValueError("Unexpected archive entry")
            xml = archive.read(item)
            if b"<!DOCTYPE" in xml or b"\x00" in xml:
                raise ValueError("Unexpected XML encoding or DTD")
            root = ET.fromstring(xml)
            if root.tag != NS + "re3data" or len(root) != 1 or root[0].tag != NS + "repository":
                raise ValueError("Expected one re3data schema 4.0 record per file")
            for element in root.iter():
                element.tag = element.tag.removeprefix(NS)
            repo = root[0]
            if repo.findtext("identifiers/re3data") != "r3d" + Path(item.filename).stem:
                raise ValueError("Repository ID does not match file name")
            row = record(repo, countries, stats)
            if row:
                rows.append(row)
    # Prefer an operating repository if several records lead to the same page.
    rows.sort(key=lambda row: ("登记有停止收录日期" in row[-1], row[0]))
    unique = {}
    for row in rows:
        unique.setdefault(row[5].rstrip("/"), row)
    stats["duplicate_url"] = len(rows) - len(unique)
    stats["kept"] = len(unique)
    return sorted(unique.values(), key=lambda row: row[0]), stats


def refresh(output: Path, blob: bytes) -> dict:
    places = json.loads(INDEX.read_bytes())["places"]
    countries = {info["iso"]: info["name"] for info in places.values() if info["iso"]}
    countries["TWN"] = places["TW"]["name"]
    rows, stats = convert(blob, countries)
    # The official export has no independent count. Reject grossly truncated responses.
    if stats["records"] < 3000 or len(rows) < 2500:
        raise ValueError(f"Check incomplete export before replacing catalog: {stats}")
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as folder:
        pending = Path(folder) / "catalog.json"
        pending.write_text(
            json.dumps(rows, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8"
        )
        pending.replace(output)
    return {**stats, "sha256": hashlib.sha256(blob).hexdigest(), "source": EXPORT}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--archive", type=Path, help="Replay a previously downloaded re3data ZIP locally")
    args = parser.parse_args()
    print(json.dumps(refresh(args.output, args.archive.read_bytes() if args.archive else download())))
