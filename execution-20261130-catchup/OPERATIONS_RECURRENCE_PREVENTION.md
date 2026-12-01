# OPERATIONS RECURRENCE PREVENTION — Design + implementation plan

## What happened
Active-week JSON stuck at week **10** (updated 2026-11-03) through 2026-11-30. T-30 / Betting Ticket clocks kept succeeding against a dead week. Manual closeout debt compounded (W12 ungraded bets, empty W14 slate).

## Root causes
1. Active week is a **manual version-controlled lever**, not derived from next future kickoff.
2. No loud read-only weekly readiness gate for stale active-week / missing scores / ungraded bets / missing schedules / missed capture windows.
3. Green scheduled workflows ≠ healthy ops.
4. `workflow_dispatch` auth gaps (ghs_ / PAT Actions read-only) blocked catchup until `GH_TOKEN` Actions R/W.

## Phase A — Read-only weekly audit — **IMPLEMENTED** (v2 harden in flight)

### Deliverable
| Path | Role |
|---|---|
| `apps/jobs/src/ops/season-readiness-audit.ts` | Pure audit v2 (PASS/WARN/FAIL/MISSED/UNVERIFIED + evidence) |
| `apps/jobs/audit-season-readiness-2026.ts` | Prisma **SELECT-only** CLI (+ optional read snapshot txn) |
| `.github/workflows/audit-season-readiness-2026-manual.yml` | `workflow_dispatch` only |
| `apps/jobs/__tests__/season-readiness-audit.test.ts` | Unit + W11–13 stall + Bobby harden fixtures |
| `execution-20261130-catchup/SEASON_READINESS_AUDIT_PHASE_A.md` | Operator receipt |
| `execution-20261130-catchup/SEASON_READINESS_AUDIT_HARDEN_V2.md` | Harden receipt + baseline run 46553060733 |
| `execution-20261130-catchup/PHASE_A_PLUS_SCHEDULE_ALERT_DESIGN.md` | Schedule/alert **design only** (no enable) |

### Inputs
- `season` (default 2026; must equal 2026)
- `as_of` (ISO timestamp; default now; America/Chicago label on receipts)
- `expected_main_sha` (optional shadow SHA compare)

### Checks (Bobby list)
1. Active-week config week vs next week with **future** kickoffs  
2. Per-week inventory: games, finals, scores, TeamGameStat/EPA, official bets graded/ungraded  
3. Ratings fingerprint: `team_season_ratings` (`v1` / `core_v1_lifecycle`) max `updated_at` vs completed final week  
4. Flags with evidence:
   - `active_week_stale` / `active_week_mismatch` / `active_week_missing_schedules`
   - `next_slate_missing` / `next_slate_present`
   - `missing_scores` / `missing_team_game_stats_epa`
   - `ungraded_official_bets` (on scored games)
   - `stale_ratings`
   - `missing_research_cohorts` (allowlisted COMPLETE shadows when active week has futures)
   - `stage_cd_misses` → **MISSED** (T−30 elapsed in 7d lookback without closing coverage; report-only)
   - `stale_markets` (≤1800s freshness on active-week futures)
   - `integrity_held` (W10 Elo/roster HOLD ledger visible; never rewritten)
   - `sha_mismatch` (optional `--expected-main-sha`)
   - `green_noop_risk` (automation success while active week stale)
5. Status vocabulary: `PASS` | `WARN` | `FAIL` | `MISSED` | `UNVERIFIED`

### Outputs
- `reports/season-readiness-2026-<as_of>.json` + `.md`
- Exit 0 on successful audit even when flags present (loud flags in artifact)
- Exit ≠0 only on tool/DB/config errors

### Authorization boundary
- Phase A merges with independent acceptance; **no mutations**
- No CFBD / Odds API; no ratings/odds/bets/scores/shadow writes; no migrations
- Notifications (Slack/issue) optional and separate — never auto-COMMIT
- Schedule enablement is **out of scope** until after one production manual run + review

## Phase B — Human-gated playbook (separate authorization)
Artifact lists exact PREVIEW commands for each flag. Still no auto-write.

## Immediate operator rule
Every Monday America/Chicago in-season:
1. Run `Audit 2026 Season Readiness (Manual, Read Only)` (or inventory SELECT)  
2. Confirm active-week JSON matches next prospective slate  
3. Close prior week scores/stats/grade before advancing clocks  
4. Keep Cloud Agents `GH_TOKEN` with Actions R/W for guarded dispatch  
5. Never treat scheduled T-30 success as proof active week is correct

## Independent acceptance plan for Phase A impl
1. PREVIEW-equivalent dry run via unit fixtures (incl. W11–13 failure mode) — no DB writes  
2. Independent review of workflow (dispatch-only, no secrets in logs, no writes)  
3. Merge → one manual production audit run → independent review of artifact flags vs known state  
4. Only then optional schedule enablement
