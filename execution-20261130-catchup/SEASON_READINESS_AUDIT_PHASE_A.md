# Phase A — Season readiness audit (read-only)

**Status:** implemented — PR https://github.com/firemansghost/Gridiron-Edge-V1/pull/294  
**Branch:** `cursor/phase-a-season-readiness-audit-f998` @ `c0f1fec…`  
**Base:** `main` @ `d47332a…`  
**Independent ACCEPT:** ACCEPT / MERGE_OK (store: `internal/phase-a-season-readiness-audit-acceptance.md`)

## Deliverables
| Path | Role |
|---|---|
| `apps/jobs/src/ops/season-readiness-audit.ts` | Pure audit logic + statuses |
| `apps/jobs/audit-season-readiness-2026.ts` | SELECT-only CLI |
| `.github/workflows/audit-season-readiness-2026-manual.yml` | Manual `workflow_dispatch` only |
| `apps/jobs/__tests__/season-readiness-audit.test.ts` | Unit + W11–13 failure-mode fixtures |

## Finding statuses
`PASS` | `WARN` | `FAIL` | `MISSED` | `UNVERIFIED` — each finding carries `evidence`.

## Checks (Bobby list)
1. Missing scores / TeamGameStat / EPA on past or scored games  
2. Ungraded `official_flat_100` bets on scored games  
3. Stale Core V1 lifecycle ratings vs completed final week  
4. Missing schedules / next prospective slate  
5. Wrong or stale active-week config  
6. Missing allowlisted research shadow cohorts for active week with future games  
7. Stage C/D misses (elapsed T−30 in 7d lookback without closing coverage) → **MISSED**  
8. Stale markets (>1800s) or missing lines on active-week future games  
9. Integrity-held ledger visibility (W10 Elo/roster HOLD — never rewritten)  
10. Optional SHA mismatch vs `--expected-main-sha`  
11. Green no-op workflows (automation success while active week stale)

## Exit codes
- `0` — audit completed (flags may be FAIL/MISSED; loud in artifact)  
- `≠0` — tool/DB/config error only  

## Run (manual)
```bash
# GitHub Actions → Audit 2026 Season Readiness (Manual, Read Only)
# inputs: season=2026, optional as_of, optional expected_main_sha
```

Local (with DIRECT_URL):
```bash
npx tsx apps/jobs/audit-season-readiness-2026.ts --season 2026
# or
npm run audit:2026-season-readiness -- --season 2026
```

## Authorization
Phase A is **read-only**. No automated production mutations. Phase B playbook remains separately authorized.

## Vercel expected
**BUILD** — `.github/workflows/**`, `apps/jobs/**`, `package.json` are outside the safe-skip allowlist.
