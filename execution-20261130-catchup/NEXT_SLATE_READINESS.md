# NEXT SLATE READINESS — partial (Phase 1 blocked)

**Updated:** 2026-11-30 America/Chicago  
**Status:** PREVIEW not yet runnable from this worker (GitHub Actions dispatch 403)

## Target slate

- Intended provider week: **14** (conference championships)
- External earliest kickoff: **2026-12-04 ~17:00–18:00 America/Chicago** (CUSA Liberty vs Jacksonville State; confirm via CFBD PREVIEW)
- DB games for W14: **0** (SELECT 2026-11-30 confirmed). Next DB future kickoff is W15 `2026-12-12 20:00` only.

## Required PREVIEW (held)

Workflow: `.github/workflows/write-cfbd-schedules-2026-manual.yml`  
Inputs: `season=2026`, `week=14`, `mode=PREVIEW`, `confirmation=` (blank)

Acceptance checklist for independent reviewer:

- [ ] `providerHttpStatus=200`
- [ ] `normalizedFbsVsFbsCount` > 0 and matches championship slate expectations
- [ ] `resolutionCounts.missing=0` (and no ambiguous/conflict blockers)
- [ ] `writeSafe=true`, `blockers=[]`
- [ ] Kickoff range entirely in the future (or only future games proposed for create)
- [ ] Not empty / not mis-week vs calendar

COMMIT (only after independent acceptance): `WRITE_2026_WEEK_14_SCHEDULES`

## Prospective restore (Phase 5) — not started

Blocked until: W14 schedules present, ratings posture decided, kickoffs still future.

Model eligibility: Core V1 / `official_flat_100` only unless merged contracts say otherwise. W10 Elo/roster remain integrity-held.
