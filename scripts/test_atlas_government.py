"""Run: python3 -B -m unittest discover -s scripts -p test_atlas_government.py"""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import atlas_government as gov

PLACES = {"PL": {"region": "欧洲"}, "FR": {"region": "欧洲"}, "CN": {"region": "亚洲"}}
README = b"""**Data:** CC BY 4.0
https://creativecommons.org/licenses/by/4.0/
| `data/datasets/full.jsonl` | Entities + scheduled (**1**) |"""


def sample(**updates):
    record = {
        "id": "municipalportal",
        "uid": "cdi00000017",
        "name": "Municipal Data Portal",
        "status": "active",
        "catalog_type": "Open data portal",
        "link": "https://data.city.gov/portal",
        "access_mode": ["open"],
        "owner": {"name": "Municipality", "type": "Local government"},
        "software": {"name": "CKAN"},
        "tags": ["hospital", "has_api"],
        "coverage": [{"location": {"country": {"id": "PL", "name": "Poland"}}}],
        "topics": [{"id": "HEAL", "name": "Health"}],
    }
    record.update(updates)
    return record


def rows(*items):
    return gov.convert(map(json.dumps, items), PLACES)[0]


class GovernmentTest(unittest.TestCase):
    def test_layout_and_stable_key(self):
        (record,) = rows(sample())
        self.assertRegex(record[0], "^gov-[0-9a-f]{16}$")
        self.assertEqual(
            record[1:7],
            [
                "PL",
                "医疗健康",
                "Municipal Data Portal",
                "Municipality",
                "https://data.city.gov/portal",
                "开放数据门户",
            ],
        )
        self.assertIn("地方政府", record[7])
        self.assertIn("hospital", record[7])
        self.assertNotIn("has_api", record[7])
        self.assertEqual(record[0], rows(sample(uid="cdi00000018", name="New name"))[0][0])
        self.assertNotEqual(record[0], rows(sample(id="different"))[0][0])

    def test_regions_and_restricted_portals(self):
        for countries, region in [
            (["EU"], "欧洲"),
            (["FR", "PL"], "欧洲"),
            (["CN", "PL"], "全球"),
            (["MS"], "北美洲"),
            (["CN", "CN"], "CN"),
        ]:
            with self.subTest(countries=countries):
                coverage = [{"location": {"country": {"id": code, "name": code}}} for code in countries]
                (record,) = rows(sample(coverage=coverage, access_mode=["restricted"]))
                self.assertEqual(record[1], region)
                self.assertIn("访问受限", record[7])

    def test_unsafe_or_non_landing_urls(self):
        bad = [
            "http://www.city.gov",
            "https://10.0.0.1",
            "https://localhost",
            "https://[::1]/",
            "https://city.local",
            "https://portal.intranet.gov",
            "https://123.nip.io",
            "https://data.gov:5001/",
            "https://a:b@data.gov",
            "https://untrusted.test",
            "https://data.gov/dir/#/list?token=fake",
            "https://data.gov/?X-Amz-Signature=fake",
            "https://data.gov/?api%5Fkey=x",
            "https://data.gov/?api%255Fkey=x",
            "https://data.gov/?id=1%26password%3Dfake",
            "https://data.gov/?q=https://data.city.gov",
            "https://data.gov/?site=" + "a" * 30,
            "https://data.gov/a.tar.gz",
            "https://data.gov/submit",
            "https://data.gov/catalog/%64elete",
            "https://data.gov/signin",
            "https://data.gov/do?m=export",
            "https://data.gov/\npath",
            "https://data.gov/login.aspx",
            "https://data.gov/changePassword",
            "https://data.gov/%2e%2e/portal",
        ]
        for link in bad:
            with self.subTest(link=link):
                self.assertEqual(rows(sample(link=link)), [])
        for link in [
            "https://catalog.data.gov/",
            "https://data.city.gov/map?lang=en&id=5",
            "https://data.city.gov/#/open-data",
            "https://data.geo.admin.ch/",
        ]:
            self.assertTrue(gov.safe_url(link), link)

    def test_ignore_inactive_unfinished_and_placeholders(self):
        for fields in [
            {"status": "deprecated"},
            {"status": "scheduled"},
            {"status": "inactive"},
            {"properties": {"unfinished": True}},
            {"name": "404 Not Found"},
            {"name": "No result found: cannot extract"},
            {"name": "=1+2"},
        ]:
            self.assertFalse(rows(sample(**fields)))

    def test_identity_and_distinct_views(self):
        first = sample()
        second = sample(id="second", link="https://DATA.city.gov:443/portal/")
        self.assertEqual(rows(first, second), rows(second, first))
        self.assertEqual(len(rows(first, second)), 1)
        self.assertEqual(len(rows(first, sample(id="other", link=first["link"] + "?id=12"))), 2)
        self.assertRaises(ValueError, rows, first, first)

    def test_fail_closed_and_preserve_last_good_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "catalog.json"
            output.write_text("previous")
            invalid = [
                ([README.replace(b"CC BY 4.0", b"Review needed")], "v1.1.0"),
                ([README.replace(b"**1**", b"**5**"), json.dumps(sample()).encode()], "v1.1.0"),
                ([README, b"altered"], "v1.28.0"),
            ]
            for replies, version in invalid:
                with patch.object(gov, "fetch", side_effect=replies):
                    self.assertRaises(ValueError, gov.refresh, output, version)
                self.assertEqual(output.read_text(), "previous")
            with patch.object(
                gov, "fetch", side_effect=[b'{"tag_name":"v1.1.0"}', README, json.dumps(sample()).encode()]
            ) as fetch:
                self.assertEqual(gov.refresh(output)["counts"]["output"], 1)
                self.assertEqual(fetch.call_count, 3)
                self.assertTrue(all("github" in call.args[0] for call in fetch.call_args_list))
            self.assertEqual(json.loads(output.read_text()), rows(sample()))


if __name__ == "__main__":
    unittest.main()
