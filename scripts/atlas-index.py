"""Regenerate the public source index. Run from the frontend directory with Python 3.10+."""

import datetime
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit

OUT = Path("public/atlas")
BANK = "https://api.worldbank.org/v2/"
ODI = "https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/open-data-sources"
COAST = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson"
REGIONS = {
    "亚洲": "AF AE AM AZ BD BH BN BT CN CY GE HK ID IN IR IQ IL JO JP KZ KG KH KR KW LA LB LK MO MV MM MN MY NP OM PK PH KP PS QA SA SG SY TH TJ TM TR UZ VN YE TL TW",
    "欧洲": "AL AD AT BE BG BA BY CH CZ DE DK ES EE FI FR FO GB GI GR HR HU IM IE IS IT LI LT LU LV MC MD MK MT ME NL NO PL PT RO RU SM RS SK SI SE UA XK JG JE",
    "北美洲": "AW AG BS BZ BM BB CA CR CU CW KY DM DO GD GL GT HN HT JM KN LC MF MX NI PA PR SV TC TT US VC VG VI SX AI",
    "南美洲": "AR BO BR CL CO EC GY PE PY SR UY VE",
    "非洲": "AO BI BJ BF BW CF CI CM CD CG KM CV DJ DZ EG ER ET GA GH GN GM GW GQ KE LR LY LS MA MG ML MZ MR MU MW NA NE NG RW SD SN SL SO SS ST SZ SC TD TG TN TZ UG ZA ZM ZW",
    "大洋洲": "AS AU FJ FM GU KI MH MP NC NR NZ PW PG PF SB TO TV VU WS CK",
}
REGION = {c: region for region, codes in REGIONS.items() for c in codes.split()}
ALIASES = {
    "Asturias": "ES",
    "Bahamas": "BS",
    "Caribbean": "北美洲",
    "China, Hong Kong Special Administrative Region": "HK",
    "Congo": "CG",
    "Congo, Democratic Republic Of The": "CD",
    "Congo, Republic Of": "CG",
    "Czech Republic": "CZ",
    "Côte d'Ivoire": "CI",
    "East Timor": "TL",
    "Egypt": "EG",
    "European Union": "欧洲",
    "Gambia": "GM",
    "Iran": "IR",
    "Iran, Islamic Rep. of": "IR",
    "Ireland, Republic of": "IE",
    "Ivory Coast": "CI",
    "Korea, Republic of": "KR",
    "Kyrgyzstan": "KG",
    "Laos": "LA",
    "Macedonia": "MK",
    "Micronesia": "FM",
    "Moldova, Republic Of": "MD",
    "Palestine": "PS",
    "Puerto Rico": "PR",
    "Republic of North Macedonia": "MK",
    "Russia": "RU",
    "Saint Kitts and Nevis": "KN",
    "Saint Lucia": "LC",
    "Saint Vincent and The Grenadines": "VC",
    "Slovakia": "SK",
    "Somalia": "SO",
    "South Korea": "KR",
    "Swaziland": "SZ",
    "São Tomé and Príncipe": "ST",
    "Taiwan, Republic Of China": "TW",
    "Tanzania, United Republic Of": "TZ",
    "Turkey": "TR",
    "Uganda, Kenya, South Africa, Nigeria, Zambia, Ghana,": "非洲",
    "United Kingdom of Great Britain and Northern Ireland": "GB",
    "United Republic of Tanzania": "TZ",
    "United States of America": "US",
    "Venezuela": "VE",
    "Wales": "GB",
    "Yemen": "YE",
    "Taiwan": "TW",
}
# One primary topic for navigation. Secondary subjects remain searchable.
THEMES = {
    "Geospatial": "地理空间",
    "Geopatial": "地理空间",
    "Weather Forecast": "气候环境",
    "Environment": "气候环境",
    "Health": "医疗健康",
    "Business": "贸易企业",
    "Economy": "经济金融",
    "Media": "互联网与AI",
}
LEVEL = {
    "Public Sector, Local Level": "地方政府",
    "Public Sector, National Level": "政府部门",
    "Public Sector, International Level": "国际组织",
    "Business": "商业机构",
    "Others (Associations, Universities)": "高校与组织",
}
WDI = {
    "1": "农业食品",
    "3": "经济金融",
    "4": "科技教育",
    "5": "能源资源",
    "6": "气候环境",
    "7": "经济金融",
    "8": "医疗健康",
    "9": "交通物流",
    "10": "人口社会",
    "11": "人口社会",
    "12": "贸易企业",
    "14": "科技教育",
    "15": "人口社会",
    "16": "人口社会",
    "17": "人口社会",
    "19": "气候环境",
    "20": "经济金融",
    "21": "贸易企业",
}


def load(key, url):
    if len(sys.argv) == 2:
        return json.loads((Path(sys.argv[1]) / key).read_bytes())
    return json.loads(
        subprocess.check_output(["curl", "-fsSL", "--compressed", "--retry", "2", "--max-time", "90", url])
    )


def bank(key, lang, kind):
    params = "source=2&format=json&per_page=3000" if kind == "indicator" else "format=json&per_page=400"
    meta, rows = load(key, BANK + lang + "/" + kind + "?" + params)
    if len(rows) != meta["total"] or meta["pages"] != 1:
        raise ValueError("Truncated World Bank response")
    return {r["id"]: r for r in rows}


def economies():
    zh = bank("country", "zh", "country")
    data = {}
    short = {
        "KR": "韩国",
        "JP": "日本",
        "HK": "中国香港",
        "MO": "中国澳门",
        "EG": "埃及",
        "CZ": "捷克",
        "RU": "俄罗斯",
        "KP": "朝鲜",
        "IR": "伊朗",
        "SK": "斯洛伐克",
        "VE": "委内瑞拉",
        "BN": "文莱",
        "SY": "叙利亚",
        "PS": "巴勒斯坦（约旦河西岸和加沙）",
    }
    for iso, r in bank("country-en", "en", "country").items():
        if r["region"]["id"] == "NA":
            continue
        code = r["iso2Code"]
        data[code] = {
            "iso": iso,
            "name": short.get(code, zh[iso]["name"].strip()),
            "en": r["name"],
            "region": REGION[code],
        }
    for code, name, en in [
        ("TW", "中国台湾", "Taiwan"),
        ("AI", "安圭拉", "Anguilla"),
        ("JE", "泽西岛", "Jersey"),
        ("CK", "库克群岛", "Cook Islands"),
    ]:
        data.setdefault(code, {"iso": "", "name": name, "en": en, "region": REGION[code]})
    return data


def portals(places):
    codes = {r["en"].lower(): c for c, r in places.items()}
    codes.update({k.lower(): v for k, v in ALIASES.items()})
    meta = load("meta", ODI)["metas"]["default"]
    rows = load("list", ODI + "/exports/json")
    if meta["license"] != "Public domain" or len(rows) != meta["records_count"]:
        raise ValueError("Check Open Data Inception terms and row count")
    out = {}
    for r in rows:
        url = r["url"].strip()
        dest = urlsplit(url)
        if (
            r["has_issue"] == "TRUE"
            or not r["name"]
            or dest.scheme != "https"
            or dest.username
            or dest.port not in (None, 443)
            or not re.fullmatch(r"[a-z0-9.-]+[.][a-z]{2,}", dest.hostname or "")
            or re.search(r"[\s\\]|https?:/", url[8:])
            or len(url) > 450
        ):
            continue
        scope = codes.get(r["country"].lower())
        if scope == "CN" and "Hong Kong" in r["organisation"]:
            scope = "HK"
        if scope == "CN" and "Macao" in r["organisation"]:
            scope = "MO"
        if r["country"] == "British Crown Dependencies":
            scope = "IM" if "Man" in r["name"] else "JE"
        if not scope:
            raise ValueError("Map new territory: " + r["country"])
        subjects = r["thematic"] or []
        topic = next((v for k, v in THEMES.items() if k in subjects), "综合目录")
        key = hashlib.sha256(url.rstrip("/").encode()).hexdigest()[:16]
        out[key] = [
            "odi-" + key,
            scope,
            topic,
            r["name"].strip(),
            (r["organisation"] or "").strip(),
            url,
            LEVEL.get(r["portal_typology"], "数据门户"),
            ", ".join(subjects),
        ]
    return list(out.values()), meta["modified"][:10]


def indicators():
    en = bank("eng", "en", "indicator")
    zh = bank("chn", "zh", "indicator")
    if en.keys() != zh.keys():
        raise ValueError("Indicator editions differ")
    out = []
    for code, row in en.items():
        if not re.fullmatch(r"[A-Za-z0-9_.-]+", code):
            raise ValueError(code)
        topics = [i["id"] for i in row["topics"]]
        topic = next((WDI[i] for i in topics if i in WDI), "经济金融")
        if code.startswith(("SP.", "SM.", "SL.", "SG.", "SI.", "per_", "VC.")):
            topic = "人口社会"
        if code.startswith(
            (
                "NY.",
                "NE.",
                "GC.",
                "DT.",
                "FI.",
                "FP.",
                "FR.",
                "FM.",
                "CM.",
                "PA.",
                "FS.",
                "BX.",
                "BM.",
                "BN.",
                "FB.",
                "NV.",
            )
        ):
            topic = "经济金融"
        if code.startswith(("SH.", "SH_")):
            topic = "医疗健康"
        if code.startswith(("SE.", "IP.", "GB.")):
            topic = "科技教育"
        if code.startswith(("TX.", "TM.", "IC.", "TG.", "TT.")):
            topic = "贸易企业"
        if code.startswith("EG."):
            topic = "能源资源"
        if code.startswith("IT."):
            topic = "互联网与AI"
        if code.startswith("IS."):
            topic = "交通物流"
        if code.startswith("EN."):
            topic = "气候环境"
        if code.startswith("AG."):
            topic = "农业食品"
        out.append([code, topic, zh[code]["name"].strip() or row["name"], row["name"]])
    return out


def land():
    # Use coastlines only. Render a regular lattice in the land silhouette.
    shapes = []
    for r in load("geo", COAST)["features"]:
        geo = r["geometry"]
        if r["properties"]["CONTINENT"] == "Antarctica":
            continue
        for polygon in geo["coordinates"] if geo["type"] == "MultiPolygon" else [geo["coordinates"]]:
            points = []
            for x, y in polygon[0]:
                point = f"{round(450 + x * 2.5 * (1 - 0.17 * (y / 90) ** 2))},{round((85 - y) * 2.48)}"
                if not points or point != points[-1]:
                    points.append(point)
            shapes.append("M" + " ".join(points) + "Z")
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 360"><defs>'
        '<pattern id="dots" patternUnits="userSpaceOnUse" width="6" height="6">'
        '<circle cx="3" cy="3" r="2.18" fill="#75a9f5"/></pattern></defs>'
        '<path fill="url(#dots)" d="' + "".join(shapes) + '"/></svg>'
    )


if __name__ == "__main__":
    places = economies()
    records, modified = portals(places)
    series = indicators()
    if len(records) < 3000 or len(series) < 1200 or len(places) < 200:
        raise ValueError("Incomplete edition")
    data = {
        "asOf": datetime.date.today().isoformat(),
        "modified": modified,
        "places": places,
        "portals": records,
        "indicators": series,
    }
    svg = land()
    OUT.mkdir(exist_ok=True, parents=True)
    (OUT / "world.svg").write_text(svg)
    (OUT / "atlas-base.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    print(len(records), "portal records,", len(series), "indicators,", len(places), "territories")
