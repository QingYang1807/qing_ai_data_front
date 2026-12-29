"""Production feed invariants and offline HTTP fixtures."""

import unittest
from collections import Counter
from unittest.mock import patch

import atlas_health as http
import atlas_refresh as feed


class LandingChecks(unittest.TestCase):
    def test_not_every_success_is_a_dataset(self):
        for body, expected in [
            (b"", "review"),
            (b"<title>404 not found</title> open data", "soft404"),
            (b"<title>Just a moment</title>open data", "blocked"),
            (b"<title>Sign in</title> open data", "auth"),
            (b"<title>Domain for sale</title>", "parked"),
            (b"<script>var title='datasets';</script><p>short</p>", "review"),
            (b"<title>The national open data catalog</title> Download datasets here", "data"),
            (b"An ordinary website with no links." * 5, "page"),
        ]:
            self.assertEqual(http.classify(200, "text/html", body), expected)
        self.assertEqual(http.classify(200, "text/csv", b"year,gdp"), "file")
        self.assertEqual(http.classify(429, "text/html", b"wait"), "rate")
        self.assertEqual(http.classify(403, "text/html", b"blocked"), "blocked")

    def test_private_destinations_and_downgrades(self):
        for url in (
            "http://public.org",
            "https://127.0.0.1",
            "https://admin@public.org",
            "https://a.test",
            "https://public.org:88",
        ):
            with self.assertRaises(ValueError):
                http.hostof(url)
        with (
            patch.object(http.socket, "getaddrinfo", return_value=[(0, 0, 0, "", ("10.0.0.2", 443))]),
            self.assertRaises(ValueError),
        ):
            http.resolve("public.org")
        row = ["i", "", "", "", "", "https://public.org"]
        with patch.object(
            http, "request", return_value=(302, {"location": "http://external.org/"}, b"")
        ) as req:
            self.assertEqual(http.check(row)["state"], "redirect")
            self.assertEqual(req.call_count, 1)

    def test_two_observations_required(self):
        missing = {"state": "missing", "status": 404, "time": "2026-12-01T01:00:00+00:00"}
        first = feed.observe(None, missing)
        self.assertEqual(first["state"], "suspect")
        second = feed.observe(first, {**missing, "status": 410, "time": "2026-12-02T01:00:00+00:00"})
        self.assertEqual(second["state"], "missing")
        self.assertEqual(feed.observe(second, {**missing, "state": "data", "status": 200})["state"], "data")

    def test_rotation_and_changed_address(self):
        rows = [[i, "", "", "", "", "https://source.org/" + i] for i in ["old", "new", "never"]]
        health = {
            "old": {"at": "2025", "code": 200, "state": "page"},
            "new": {"at": "2026", "code": 200, "state": "data"},
        }
        self.assertEqual([r[0] for r in feed.rotation(rows, health, 2)], ["never", "old"])
        previous = {"portals": rows, "health": health}
        self.assertFalse(feed.apply([["new", "", "", "", "", "https://other.org"]], previous, []))

    def test_stale_or_blocked_links_are_not_alternatives(self):
        base = [
            "odi-1",
            "US",
            "综合目录",
            "City info",
            "Example city",
            "https://data.city.gov/old",
            "地方政府",
            "",
        ]
        other = [*base[:5], "https://data.city.gov/", "地方政府", ""]
        other[0] = "gov-1"
        data = {
            "updated": "2026-12-28T01:00:00+00:00",
            "places": {},
            "support": [],
            "portals": [base, other],
            "health": {
                "odi-1": {"state": "missing"},
                "gov-1": {"state": "page", "at": "2026-12-01T01:00:00+00:00"},
            },
        }
        feed.suggestions(data)
        self.assertEqual(data["health"]["odi-1"]["alt"][1], other[5])
        for state in ["blocked", "page"]:
            data["health"]["gov-1"] = {"state": state, "at": "2025-01-01T00:00:00+00:00"}
            feed.suggestions(data)
            self.assertNotIn("alt", data["health"]["odi-1"])

    def test_all_baseline_rows_have_a_probe_and_verified_fallback_targets(self):
        data = feed.load(feed.SNAPSHOT)
        feed.validate(data)
        rows = data["portals"]
        names = Counter(r[0].split("-")[0] for r in rows)
        self.assertEqual(names["odi"], 3666)
        self.assertGreater(names["gov"], 34000)
        self.assertGreater(names["re3"], 2700)
        self.assertEqual(len({feed.key(r[5]) for r in rows}), len(rows))
        self.assertTrue(all(r[0].startswith("odi-") for r in rows[:3666]))
        for row in rows:
            feed.clean(row)
            result = data["health"].get(row[0])
            if not result:
                continue
            self.assertIn(result["state"], set(http.LABELS) | {"suspect"})
            if "alt" in result:
                self.assertNotEqual(feed.key(row[5]), feed.key(result["alt"][1]))
            if result["state"] == "missing":
                self.assertIn(result["code"], (404, 410))
