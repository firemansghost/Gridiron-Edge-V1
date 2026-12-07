"""Offline boundary tests for cfbd_postseason_calendar_probe_v1. No network."""

from __future__ import annotations

import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import cfbd_postseason_calendar_probe_v1 as probe


SOURCE = "0" * 40


class PostseasonCalendarProbeTests(unittest.TestCase):
    def test_plan_is_deterministic_and_has_no_postseason_week_ints(self):
        p = probe.plan()
        self.assertEqual(p["version"], probe.VERSION)
        self.assertFalse(p["databaseWrites"])
        self.assertFalse(p["assumesPostseasonWeekIntegers"])
        self.assertEqual(p["maximumProviderCalls"], 4)
        for req in p["requests"]:
            q = req["query"]
            if q.get("seasonType") == "postseason":
                self.assertNotIn("week", q)
        self.assertEqual(probe.plan_sha(), probe.digest(probe.canonical(p)))

    def test_plan_mode_writes_artifacts_without_provider(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = str(Path(tmp) / "plan-out")
            report = probe.execute("PLAN", out, SOURCE)
            self.assertEqual(report["outcome"], "PLAN_ONLY")
            self.assertEqual(report["providerCallsAttempted"], 0)
            self.assertTrue((Path(out) / "request-plan.json").is_file())
            self.assertTrue((Path(out) / "report.json").is_file())

    def test_fetch_requires_confirmation_and_plan_sha(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = str(Path(tmp) / "bad")
            with self.assertRaises(ValueError):
                probe.execute(
                    "FETCH",
                    out,
                    SOURCE,
                    expected_plan="deadbeef",
                    confirmation="nope",
                    key="k",
                )

    def test_fetch_happy_path_summarizes_without_logging_secret(self):
        calendar_body = json.dumps(
            [
                {
                    "season": 2026,
                    "week": 1,
                    "seasonType": "regular",
                    "startDate": "2026-08-29T00:00:00.000Z",
                    "endDate": "2026-09-07T00:00:00.000Z",
                },
                {
                    "season": 2026,
                    "week": 1,
                    "seasonType": "postseason",
                    "startDate": "2026-12-13T00:00:00.000Z",
                    "endDate": "2026-12-20T00:00:00.000Z",
                },
            ]
        ).encode("utf-8")
        postseason_body = json.dumps(
            [
                {
                    "id": 401900001,
                    "season": 2026,
                    "week": 1,
                    "seasonType": "postseason",
                    "homeTeam": "TeamA",
                    "awayTeam": "TeamB",
                    "startDate": "2026-12-20T00:00:00.000Z",
                    "venue": "Neutral Dome",
                    "neutralSite": True,
                    "completed": False,
                    "playoff": {
                        "competition": "cfp",
                        "round": "first_round",
                        "bowlName": "Example Bowl",
                    },
                }
            ]
        ).encode("utf-8")
        cfp_body = postseason_body
        w15_body = json.dumps(
            [
                {
                    "id": 401869999,
                    "season": 2026,
                    "week": 15,
                    "seasonType": "regular",
                    "homeTeam": "Army",
                    "awayTeam": "Navy",
                    "startDate": "2026-12-12T20:00:00.000Z",
                    "venue": "MetLife Stadium",
                    "neutralSite": True,
                    "completed": False,
                }
            ]
        ).encode("utf-8")
        bodies = [calendar_body, postseason_body, cfp_body, w15_body]

        def fake_fetch(url: str, key: str):
            self.assertEqual(key, "secret-key")
            self.assertNotIn("secret-key", url)
            body = bodies.pop(0)
            return 200, body, "application/json"

        with tempfile.TemporaryDirectory() as tmp:
            out = str(Path(tmp) / "fetch-out")
            report = probe.execute(
                "FETCH",
                out,
                SOURCE,
                expected_plan=probe.plan_sha(),
                confirmation=probe.CONFIRMATION,
                key="secret-key",
                fetch=fake_fetch,
            )
            self.assertEqual(report["outcome"], "COMPLETE")
            self.assertEqual(report["providerCallsAttempted"], 4)
            self.assertEqual(report["derived"]["localOperationalWeekMapping"], None)
            raw = Path(out) / "raw" / "games-2026-postseason-fbs.body"
            self.assertTrue(raw.is_file())
            text = (Path(out) / "report.json").read_text(encoding="utf-8")
            self.assertNotIn("secret-key", text)
            events = report["requests"][1]["summary"]["events"]
            self.assertEqual(events[0]["providerEventId"], 401900001)
            self.assertEqual(events[0]["competition"], "cfp")
            self.assertEqual(events[0]["round"], "first_round")

    def test_secret_reflection_rejected(self):
        def fake_fetch(url: str, key: str):
            return 200, b'[{"leak":"secret-key"}]', "application/json"

        with tempfile.TemporaryDirectory() as tmp:
            out = str(Path(tmp) / "leak")
            report = probe.execute(
                "FETCH",
                out,
                SOURCE,
                expected_plan=probe.plan_sha(),
                confirmation=probe.CONFIRMATION,
                key="secret-key",
                fetch=fake_fetch,
            )
            self.assertEqual(report["outcome"], "FETCH_FAILED")
            self.assertEqual(
                report["requests"][0]["error"], "SECRET_REFLECTION_REJECTED"
            )

    def test_source_guard_rejects_non_main(self):
        with mock.patch.dict(
            os.environ,
            {
                "GITHUB_REPOSITORY": "firemansghost/Gridiron-Edge-V1",
                "GITHUB_REF": "refs/heads/feature",
                "GITHUB_EVENT_NAME": "workflow_dispatch",
            },
            clear=False,
        ):
            with self.assertRaises(ValueError):
                probe.source_guard(SOURCE)


if __name__ == "__main__":
    unittest.main()
