# CORE RATINGS RECONCILIATION — through week 13

## Pre-state
138 rows `v1` / `core_v1_lifecycle`; `max_updated` ~2026-11-16. Workflow COMMIT trail had last explicit COMMIT through week **10**; W11 PREVIEW existed.

## Path
Rebuild via guarded lifecycle writer `completed_through_week=13` (not sequential week-by-week).

| Step | Run | Result |
|---|---|---|
| PREVIEW (blocked) | `46516647207` | Failed: `missingEpaKeys=138` before W13 TGS COMMIT |
| PREVIEW (ready) | `46517460036` | writeSafe; epaCoverageExact 1528/1528; independent ACCEPT |
| COMMIT | `46517997372` | `WRITE_2026_CORE_V1_THROUGH_WEEK_13` success |

## Post-state
138 rows `v1`/`core_v1_lifecycle`; `max_updated=2026-11-30 21:34:13` UTC.
