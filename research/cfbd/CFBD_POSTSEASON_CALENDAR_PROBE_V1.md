# CFBD Postseason Calendar Probe V1

**Status:** DRAFT — scope + independent verdict required before merge / PLAN / FETCH  
**Capability:** `cfbd_postseason_calendar_probe_v1`  
**Script:** `scripts/research/cfbd_postseason_calendar_probe_v1.py`  
**Workflow:** `.github/workflows/research-cfbd-postseason-calendar-probe-v1.yml`

## Purpose

Obtain read-only CFBD evidence for 2026 calendar windows and postseason games using GitHub Actions `secrets.CFBD_API_KEY`, without any production database access.

Collects: calendar seasonType/week windows; postseason games’ provider week, seasonType, competition/round (when present), stable event IDs, participants, kickoff, venue, neutralSite.

## Non-goals

- No `DATABASE_URL` / `DIRECT_URL` / Prisma
- No Game create/update, scores, TGS, odds, card, shadow, or lifecycle writes
- No assumed postseason week integers in the request plan
- No credential logging or secret reflection in artifacts
- Not an ingest or activation path; not a side ledger substitute

## Modes

| Mode | Credential | Behavior |
|---|---|---|
| `PLAN` | none | Writes deterministic `request-plan.json` + `report.json`; 0 provider calls |
| `FETCH` | `CFBD_API_KEY` | Requires exact plan SHA + confirmation `FETCH_CFBD_POSTSEASON_CALENDAR_PROBE_V1`; ≤4 GETs |

## Approved queries (fixed)

1. `GET /calendar?year=2026`
2. `GET /games?year=2026&seasonType=postseason&classification=fbs`
3. `GET /games?year=2026&seasonType=postseason&competition=cfp`
4. `GET /games?year=2026&week=15&seasonType=regular&classification=fbs` — Army–Navy reconcile only (regular W15 already evidenced in prod DB)

Postseason requests intentionally omit `week`.

## Guards

- `workflow_dispatch` on `main` only; exact `expected_main_sha`
- Offline unit tests before PLAN/FETCH
- Fail closed on non-200, identity mismatch, secret reflection
- `derived.localOperationalWeekMapping` remains `null` until separate ACCEPT

## Execution authorization

Merge of this workflow ≠ FETCH authorization. Sequence after merge ACCEPT:

1. PLAN on exact main SHA → independent plan SHA ACCEPT  
2. Separate FETCH ACCEPT with confirmation string  
3. Copy artifacts into project evidence store; then calendar mapping ACCEPT  

## Vercel

`Vercel expected: SKIP` if only this probe + docs under research/scripts/workflows change?  
**No — fail open BUILD:** workflows and scripts are outside the approved safe-skip allowlist (`docs/**`, `README.md`, `SEASON_STATUS.md`, `WORKFLOW_DISABLE_REPORT.md`, `.cursor/rules/**`). Report **BUILD**.
