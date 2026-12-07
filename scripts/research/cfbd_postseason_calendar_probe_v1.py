"""Read-only CFBD calendar + postseason evidence probe.

Artifact-only. No database credentials, Prisma, or production writes.
Does not assume postseason week integers: calendar + unfiltered postseason
games list first; regular week 15 included only as an already-evidenced
Army–Navy reconcile query (DB ingest path), not as a bowl-week guess.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import subprocess
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

VERSION = "cfbd_postseason_calendar_probe_v1"
CONFIRMATION = "FETCH_CFBD_POSTSEASON_CALENDAR_PROBE_V1"
BASE = "https://api.collegefootballdata.com"
MAXIMUM_PROVIDER_CALLS = 4

# Fixed request plan. No postseason week integers are hardcoded.
REQUESTS: tuple[dict[str, Any], ...] = (
    {
        "id": "calendar-2026",
        "path": "/calendar",
        "query": {"year": 2026},
        "purpose": "Provider seasonType/week windows for 2026 (regular + postseason)",
    },
    {
        "id": "games-2026-postseason-fbs",
        "path": "/games",
        "query": {
            "year": 2026,
            "seasonType": "postseason",
            "classification": "fbs",
        },
        "purpose": "All FBS postseason games; collect week/seasonType/competition/round/ids",
    },
    {
        "id": "games-2026-postseason-cfp",
        "path": "/games",
        "query": {
            "year": 2026,
            "seasonType": "postseason",
            "competition": "cfp",
        },
        "purpose": "CFP-filtered subset for competition/round metadata completeness",
    },
    {
        "id": "games-2026-regular-week15-fbs",
        "path": "/games",
        "query": {
            "year": 2026,
            "week": 15,
            "seasonType": "regular",
            "classification": "fbs",
        },
        "purpose": "Army–Navy population reconcile (regular W15 already evidenced in prod DB)",
    },
)


def utc() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat()


def canonical(value: Any) -> bytes:
    return json.dumps(
        value, sort_keys=True, separators=(",", ":"), ensure_ascii=False
    ).encode("utf-8")


def digest(body: bytes) -> str:
    return hashlib.sha256(body).hexdigest()


def plan() -> dict[str, Any]:
    return {
        "version": VERSION,
        "baseUrl": BASE,
        "requests": list(REQUESTS),
        "maximumProviderCalls": MAXIMUM_PROVIDER_CALLS,
        "automaticRetries": 0,
        "redirectsAllowed": False,
        "databaseAccess": False,
        "databaseReads": False,
        "databaseWrites": False,
        "productionIngest": False,
        "assumesPostseasonWeekIntegers": False,
        "credentialLogging": False,
        "originalEvidenceOverwrite": False,
    }


def plan_sha() -> str:
    return digest(canonical(plan()))


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: ANN001
        return None


def transport(url: str, key: str) -> tuple[int, bytes, str]:
    req = urllib.request.Request(
        url,
        headers={
            "Authorization": "Bearer " + key,
            "Accept": "application/json",
            "User-Agent": VERSION,
        },
        method="GET",
    )
    opener = urllib.request.build_opener(NoRedirect())
    try:
        with opener.open(req, timeout=60) as response:
            return response.status, response.read(), response.headers.get("Content-Type", "")
    except urllib.error.HTTPError as error:
        return error.code, error.read(), error.headers.get("Content-Type", "")


def write_json(path: Path, value: Any) -> None:
    with path.open("x", encoding="utf-8", newline="\n") as stream:
        stream.write(json.dumps(value, indent=2, ensure_ascii=False, allow_nan=False) + "\n")


def redact_url(url: str) -> str:
    return re.sub(r"(apiKey=)[^&\s]+", r"\1[REDACTED]", url, flags=re.I)


def _as_list(data: Any) -> list[Any]:
    if not isinstance(data, list):
        raise ValueError("RESPONSE_NOT_ARRAY")
    return data


def summarize_calendar(rows: list[Any]) -> dict[str, Any]:
    windows: list[dict[str, Any]] = []
    season_types: set[str] = set()
    weeks_by_type: dict[str, set[int]] = {}
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("CALENDAR_ROW_NOT_OBJECT")
        st = row.get("seasonType")
        week = row.get("week")
        if isinstance(st, str):
            season_types.add(st)
            weeks_by_type.setdefault(st, set())
            if isinstance(week, int):
                weeks_by_type[st].add(week)
        windows.append(
            {
                "season": row.get("season"),
                "week": week,
                "seasonType": st,
                "startDate": row.get("startDate") or row.get("firstGameStart"),
                "endDate": row.get("endDate") or row.get("lastGameStart"),
            }
        )
    return {
        "rowCount": len(rows),
        "seasonTypes": sorted(season_types),
        "weeksBySeasonType": {
            k: sorted(v) for k, v in sorted(weeks_by_type.items())
        },
        "windows": windows,
    }


def _playoff_meta(row: dict[str, Any]) -> dict[str, Any]:
    playoff = row.get("playoff")
    if isinstance(playoff, dict):
        return {
            "competition": playoff.get("competition") or row.get("competition"),
            "round": playoff.get("round") or row.get("round"),
            "roundName": playoff.get("roundName"),
            "bowlName": playoff.get("bowlName") or row.get("notes"),
            "homeSeed": playoff.get("homeSeed"),
            "awaySeed": playoff.get("awaySeed"),
        }
    return {
        "competition": row.get("competition"),
        "round": row.get("round"),
        "roundName": None,
        "bowlName": row.get("notes"),
        "homeSeed": None,
        "awaySeed": None,
    }


def summarize_games(rows: list[Any], expected: dict[str, Any]) -> dict[str, Any]:
    events: list[dict[str, Any]] = []
    weeks: set[int] = set()
    season_types: set[str] = set()
    competitions: set[str] = set()
    rounds: set[str] = set()
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("GAME_ROW_NOT_OBJECT")
        if row.get("season") != expected.get("year"):
            raise ValueError("RESPONSE_QUERY_IDENTITY_MISMATCH")
        st = row.get("seasonType")
        if "seasonType" in expected and st != expected["seasonType"]:
            raise ValueError("RESPONSE_QUERY_IDENTITY_MISMATCH")
        if "week" in expected and row.get("week") != expected["week"]:
            raise ValueError("RESPONSE_QUERY_IDENTITY_MISMATCH")
        if isinstance(st, str):
            season_types.add(st)
        week = row.get("week")
        if isinstance(week, int):
            weeks.add(week)
        meta = _playoff_meta(row)
        if isinstance(meta.get("competition"), str):
            competitions.add(meta["competition"])
        if isinstance(meta.get("round"), str):
            rounds.add(meta["round"])
        events.append(
            {
                "providerEventId": row.get("id"),
                "season": row.get("season"),
                "week": week,
                "seasonType": st,
                "homeTeam": row.get("homeTeam"),
                "awayTeam": row.get("awayTeam"),
                "homeId": row.get("homeId"),
                "awayId": row.get("awayId"),
                "kickoff": row.get("startDate") or row.get("start_date"),
                "venue": row.get("venue"),
                "neutralSite": row.get("neutralSite"),
                "completed": row.get("completed"),
                "competition": meta.get("competition"),
                "round": meta.get("round"),
                "roundName": meta.get("roundName"),
                "bowlName": meta.get("bowlName"),
                "homeSeed": meta.get("homeSeed"),
                "awaySeed": meta.get("awaySeed"),
            }
        )
    return {
        "rowCount": len(rows),
        "weeksObserved": sorted(weeks),
        "seasonTypesObserved": sorted(season_types),
        "competitionsObserved": sorted(competitions),
        "roundsObserved": sorted(rounds),
        "events": events,
    }


def inspect_response(spec: dict[str, Any], data: Any) -> dict[str, Any]:
    rows = _as_list(data)
    path = spec["path"]
    if path == "/calendar":
        return {"summary": summarize_calendar(rows)}
    if path == "/games":
        return {"summary": summarize_games(rows, spec["query"])}
    raise ValueError("UNSUPPORTED_PATH")


def execute(
    mode: str,
    out: str,
    source_sha: str,
    expected_plan: str = "",
    confirmation: str = "",
    key: str = "",
    fetch=transport,
) -> dict[str, Any]:
    if mode not in ["PLAN", "FETCH"]:
        raise ValueError("MODE_INVALID")
    if not re.fullmatch(r"[0-9a-f]{40}", source_sha):
        raise ValueError("SOURCE_SHA_INVALID")
    if mode == "FETCH":
        if expected_plan != plan_sha():
            raise ValueError("PLAN_SHA_MISMATCH")
        if confirmation != CONFIRMATION:
            raise ValueError("CONFIRMATION_MISMATCH")
        if not key or key.strip() != key:
            raise ValueError("PROVIDER_KEY_MISSING_OR_INVALID")

    out_path = Path(out)
    out_path.mkdir(parents=True, exist_ok=False)
    write_json(out_path / "request-plan.json", plan())
    report: dict[str, Any] = {
        "version": VERSION,
        "mode": mode,
        "sourceSha": source_sha,
        "planSha256": plan_sha(),
        "startedAt": utc(),
        "providerCallsAttempted": 0,
        "providerResponsesReceived": 0,
        "requests": [],
        "outcome": "PLAN_ONLY" if mode == "PLAN" else "IN_PROGRESS",
        "databaseReads": False,
        "databaseWrites": False,
        "productionIngest": False,
        "assumesPostseasonWeekIntegers": False,
        "credentialPresent": False,
        "originalEvidenceOverwrite": False,
    }
    if mode == "PLAN":
        report["finishedAt"] = utc()
        write_json(out_path / "report.json", report)
        return report

    report["credentialPresent"] = True
    raw_dir = out_path / "raw"
    raw_dir.mkdir()

    def journal(event: dict[str, Any]) -> None:
        with (out_path / "progress.jsonl").open("a", encoding="utf-8", newline="\n") as stream:
            stream.write(json.dumps(event, allow_nan=False) + "\n")
            stream.flush()
            os.fsync(stream.fileno())

    for spec in REQUESTS:
        query_items = sorted(spec["query"].items())
        url = BASE + spec["path"] + "?" + urllib.parse.urlencode(query_items)
        record: dict[str, Any] = {
            "id": spec["id"],
            "purpose": spec["purpose"],
            "urlRedacted": redact_url(url),
            "requestStartedAt": utc(),
            "httpStatus": None,
            "rawFile": None,
            "error": None,
        }
        report["providerCallsAttempted"] += 1
        journal({"event": "REQUEST_STARTED", "id": spec["id"], "at": record["requestStartedAt"]})
        try:
            status, body, content_type = fetch(url, key)
            record.update(
                {
                    "responseReceivedAt": utc(),
                    "httpStatus": status,
                    "contentType": content_type,
                }
            )
            report["providerResponsesReceived"] += 1
            if not isinstance(body, bytes):
                raise ValueError("RESPONSE_BYTES_REQUIRED")
            if key.encode("utf-8") in body:
                raise ValueError("SECRET_REFLECTION_REJECTED")
            relative = "raw/" + spec["id"] + ".body"
            with (out_path / relative).open("xb") as stream:
                stream.write(body)
            record.update(
                {
                    "rawFile": relative,
                    "rawBytes": len(body),
                    "rawSha256": digest(body),
                }
            )
            if status != 200:
                raise ValueError("HTTP_NON_200")
            data = json.loads(
                body.decode("utf-8"),
                parse_constant=lambda _: (_ for _ in ()).throw(ValueError("NONFINITE_JSON")),
            )
            record.update(inspect_response(spec, data))
        except Exception as error:
            allowed = {
                "RESPONSE_NOT_ARRAY",
                "CALENDAR_ROW_NOT_OBJECT",
                "GAME_ROW_NOT_OBJECT",
                "RESPONSE_QUERY_IDENTITY_MISMATCH",
                "RESPONSE_BYTES_REQUIRED",
                "SECRET_REFLECTION_REJECTED",
                "HTTP_NON_200",
                "NONFINITE_JSON",
                "UNSUPPORTED_PATH",
            }
            record["error"] = (
                str(error)
                if isinstance(error, ValueError) and str(error) in allowed
                else "TRANSPORT_OR_RESPONSE_PARSE_FAILURE"
            )
            report["outcome"] = "FETCH_FAILED"
        report["requests"].append(record)
        journal({"event": "REQUEST_FINISHED", "id": spec["id"], "error": record["error"]})
        if record["error"]:
            break

    if report["outcome"] != "FETCH_FAILED":
        report["outcome"] = "COMPLETE"
        report["derived"] = derive_mapping_hints(report)
    report["finishedAt"] = utc()
    report["notAttemptedRequestIds"] = [
        s["id"] for s in REQUESTS[len(report["requests"]) :]
    ]
    assert report["providerCallsAttempted"] <= MAXIMUM_PROVIDER_CALLS
    write_json(out_path / "report.json", report)
    return report


def derive_mapping_hints(report: dict[str, Any]) -> dict[str, Any]:
    """Non-authoritative hints from FETCH summaries. No invented week integers."""
    calendar = None
    postseason = None
    cfp = None
    regular_w15 = None
    for req in report.get("requests", []):
        summary = req.get("summary")
        if not isinstance(summary, dict):
            continue
        if req.get("id") == "calendar-2026":
            calendar = {
                "seasonTypes": summary.get("seasonTypes"),
                "weeksBySeasonType": summary.get("weeksBySeasonType"),
            }
        elif req.get("id") == "games-2026-postseason-fbs":
            postseason = {
                "rowCount": summary.get("rowCount"),
                "weeksObserved": summary.get("weeksObserved"),
                "competitionsObserved": summary.get("competitionsObserved"),
                "roundsObserved": summary.get("roundsObserved"),
            }
        elif req.get("id") == "games-2026-postseason-cfp":
            cfp = {
                "rowCount": summary.get("rowCount"),
                "weeksObserved": summary.get("weeksObserved"),
                "roundsObserved": summary.get("roundsObserved"),
            }
        elif req.get("id") == "games-2026-regular-week15-fbs":
            regular_w15 = {
                "rowCount": summary.get("rowCount"),
                "providerEventIds": [
                    e.get("providerEventId")
                    for e in summary.get("events", [])
                    if isinstance(e, dict)
                ],
                "matchups": [
                    {
                        "providerEventId": e.get("providerEventId"),
                        "awayTeam": e.get("awayTeam"),
                        "homeTeam": e.get("homeTeam"),
                        "kickoff": e.get("kickoff"),
                        "venue": e.get("venue"),
                        "neutralSite": e.get("neutralSite"),
                    }
                    for e in summary.get("events", [])
                    if isinstance(e, dict)
                ],
            }
    return {
        "status": "hints_only_pending_independent_accept",
        "calendar": calendar,
        "postseasonFbs": postseason,
        "cfp": cfp,
        "regularWeek15": regular_w15,
        "localOperationalWeekMapping": None,
        "note": (
            "localOperationalWeekMapping stays null until an operator ACCEPTs "
            "a map derived from these artifacts; do not invent local week ints."
        ),
    }


def source_guard(expected: str) -> str:
    if (
        os.environ.get("GITHUB_REPOSITORY") != "firemansghost/Gridiron-Edge-V1"
        or os.environ.get("GITHUB_REF") != "refs/heads/main"
        or os.environ.get("GITHUB_EVENT_NAME") != "workflow_dispatch"
    ):
        raise ValueError("REPOSITORY_REF_EVENT_GUARD_FAILED")
    actual = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    if not re.fullmatch(r"[0-9a-f]{40}", expected) or actual != expected:
        raise ValueError("SOURCE_SHA_GUARD_FAILED")
    return actual


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=["PLAN", "FETCH"], required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--expected-source-sha", required=True)
    parser.add_argument("--expected-plan-sha", default="")
    parser.add_argument("--confirm", default="")
    parser.add_argument(
        "--skip-source-guard",
        action="store_true",
        help="Offline/unit only; workflow must never pass this",
    )
    args = parser.parse_args()
    try:
        if args.skip_source_guard:
            if not re.fullmatch(r"[0-9a-f]{40}", args.expected_source_sha):
                raise ValueError("SOURCE_SHA_INVALID")
            actual = args.expected_source_sha
        else:
            actual = source_guard(args.expected_source_sha)
        result = execute(
            args.mode,
            args.out,
            actual,
            args.expected_plan_sha,
            args.confirm,
            os.environ.get("CFBD_API_KEY", "") if args.mode == "FETCH" else "",
        )
    except Exception:
        print(
            "Probe refused or failed before a complete report; "
            "inspect only saved nonsecret artifacts."
        )
        return 1
    print(
        json.dumps(
            {
                k: result[k]
                for k in [
                    "mode",
                    "sourceSha",
                    "planSha256",
                    "outcome",
                    "providerCallsAttempted",
                    "providerResponsesReceived",
                ]
            }
        )
    )
    return 1 if result["outcome"] == "FETCH_FAILED" else 0


if __name__ == "__main__":
    raise SystemExit(main())
