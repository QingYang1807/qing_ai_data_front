"""Offline checks for re3data import, including archive and metadata failure modes."""

import json
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch
from zipfile import ZIP_DEFLATED, ZipFile

if __package__:
    from . import atlas_research as registry
else:
    import atlas_research as registry


def sample(number=100000123, url="https://datasets.public.edu/", extra="", name="Archive", org=None):
    if org is None:
        org = """
        <institution><institutionName>Host</institutionName><responsibilityType>technical</responsibilityType></institution>
        <institution><institutionName>Example Research</institutionName>
            <institutionCountry>DEU</institutionCountry><responsibilityType>general</responsibilityType></institution>"""
    return f"""<re3data xmlns="http://www.re3data.org/schema/4-0">
      <repository><identifiers><re3data>r3d{number}</re3data></identifiers>
        <repositoryName>{name}</repositoryName>
        <repositoryUrl>{url}</repositoryUrl>
        <repositoryContact><repositoryContactInformation>internal@example.org</repositoryContactInformation></repositoryContact>
        <subject subjectScheme="DFG"><subjectId>3</subjectId><subjectName>Natural Sciences</subjectName></subject>
        <subject subjectScheme="DFG"><subjectId>341</subjectId><subjectName>Atmospheric Science, Oceanography and Climate Research</subjectName></subject>
        <keyword>climate change</keyword>{org}{extra}
      </repository></re3data>"""


def archive(*records):
    output = BytesIO()
    with ZipFile(output, "w", compression=ZIP_DEFLATED) as store:
        for key, xml in records:
            store.writestr(f"{key}.xml", xml)
    return output.getvalue()


def read(*records):
    return registry.convert(archive(*records), {"DEU": "德国"})


class ResearchRegistryTest(unittest.TestCase):
    def test_attribution_coverage_and_format(self):
        rows, stats = read((100000123, sample()))
        self.assertEqual(stats["kept"], 1)
        (row,) = rows
        self.assertEqual(
            row[:7],
            [
                "re3-100000123",
                "全球",
                "气候环境",
                "Archive",
                "Example Research",
                "https://datasets.public.edu/",
                "科研仓储",
            ],
        )
        self.assertIn("机构所在地 德国", row[7])
        self.assertIn("气候变化", row[7])
        self.assertIn("climate change", row[7])
        self.assertNotIn("internal@", str(row))
        self.assertNotIn("Natural Sciences", row[7])

    def test_specific_source_title_beats_broad_parent_subjects(self):
        rows, _ = read((100000123, sample(name="Open Energy Information")))
        self.assertEqual(rows[0][2], "能源资源")
        self.assertIn("气候变化", rows[0][7])

    def test_multidisciplinary_and_attribution_fallback(self):
        xml = sample(
            extra="<type>multidisciplinary</type>",
            org="""
          <institution><institutionName>Money</institutionName>
            <responsibilityType>funding</responsibilityType></institution>""",
        )
        rows, _ = read((100000123, xml))
        self.assertEqual(rows[0][2], "综合目录")
        self.assertEqual(rows[0][4], "Money（资助）")

    def test_offline_closed_and_restricted_are_distinct(self):
        flags = [
            "<endDate><offline>2020</offline></endDate>",
            "<dataAccess><dataAccessType>closed</dataAccessType></dataAccess>",
            "<databaseAccess><databaseAccessType>closed</databaseAccessType></databaseAccess>",
            "<endDate><closed>2010</closed></endDate>",
            "<databaseAccess><databaseAccessType>restricted</databaseAccessType></databaseAccess>",
            (
                "<dataAccess><dataAccessType>closed</dataAccessType></dataAccess>"
                "<dataAccess><dataAccessType>open</dataAccessType></dataAccess>"
            ),
        ]
        rows, stats = read(*[(i, sample(i, f"https://uni.edu/{i}", flag)) for i, flag in enumerate(flags)])
        self.assertEqual([r[0] for r in rows], ["re3-3", "re3-4", "re3-5"])
        self.assertIn("停止收录", rows[0][7])
        self.assertIn("访问受限", rows[1][7])
        self.assertEqual((stats["offline"], stats["closed_access"]), (1, 2))

    def test_duplicate_prefers_active_regardless_of_order(self):
        old = (80, sample(80, "https://uni.edu/data/", "<endDate><closed>2015</closed></endDate>"))
        current = (89, sample(89, "https://uni.edu/data"))
        self.assertEqual(read(old, current), read(current, old))
        rows, stats = read(old, current)
        self.assertEqual([r[0] for r in rows], ["re3-89"])
        self.assertEqual(stats["duplicate_url"], 1)

    def test_drop_unsafe_or_insecure_links_without_upgrading(self):
        urls = [
            "http://site.edu",
            "https://127.0.0.1/x",
            "https://secret@host.org/",
            "https://x.edu:99999/",
            "https://x.local",
            "https://x.internal",
            "https://x.test",
            "https://x.edu:9000/",
            "https://host.org/a b",
            "https://bad.org/?next=https%3A%2F%2Fsite.org",
            "https://host.org/?access_token=test",
            "https://host.org/\\x",
        ]
        for url in urls:
            with self.subTest(url=url):
                self.assertFalse(registry.valid_url(url))
        self.assertTrue(registry.valid_url("https://data.uni.edu/catalogue?lang=fr"))

    def test_unexpected_xml_and_zip_fail_closed(self):
        for filename, xml in [
            ("../100000123", sample()),
            ("111", sample()),
            ("100000123", "<!DOCTYPE a>" + sample()),
            ("100000123", sample().replace("/schema/4-0", "/schema/4-1")),
            ("100000123", sample().replace("<repository>", "<repository/><repository>")),
        ]:
            with self.subTest(filename=filename), self.assertRaises(ValueError):
                read((filename, xml))

    def test_license_not_inferred_from_footer(self):
        notice = b'<a href="/export/re3data-repositories.zip">Download</a>'
        footer = b'<footer><a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0</a></footer>'
        with patch.object(registry, "fetch", return_value=notice + footer) as get:
            with self.assertRaises(ValueError):
                registry.download()
            get.assert_called_once_with(registry.TERMS)

    def test_incomplete_refresh_keeps_previous_catalog(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "catalog.json"
            out.write_text('["previous"]')
            with self.assertRaisesRegex(ValueError, "incomplete"):
                registry.refresh(out, archive((100000123, sample())))
            self.assertEqual(json.loads(out.read_bytes()), ["previous"])


if __name__ == "__main__":
    unittest.main()
