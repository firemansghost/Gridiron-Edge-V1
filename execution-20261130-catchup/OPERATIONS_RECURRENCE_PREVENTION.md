# OPERATIONS RECURRENCE PREVENTION — Design + implementation plan

## What happened
Active-week JSON stuck at week **10** (updated 2026-11-03) through 2026-11-30. T-30 / Betting Ticket clocks kept succeeding against a dead week. Manual closeout debt compounded (W12 ungraded bets, empty W14 slate).

## Root causes
1. Active week is a **manual version-controlled lever**, not derived from next future kickoff.
2. No loud read-only weekly readiness gate for stale active-week / missing scores / ungraded bets / missing schedules / missed capture windows.
3. Green scheduled workflows ≠ healthy ops.
4. `workflow_dispatch` auth gaps (ghs_ / PAT Actions read-only) blocked catchup until `GH_TOKEN` Actions R/W.

## Phase A — Read-only weekly audit (authorized to design/implement; no production writes)

### Deliverable
New manual (+ optional scheduled) workflow: `audit-season-readiness-2026-manual.yml`  
Job: `apps/jobs/audit-season-readiness-2026.ts` (SELECT + config only)

### Inputs
- `season` (default 2026)
- `as_of` (ISO timestamp; default now; interpret America/Chicago for operator receipts)

### Checks
1. Active-week config week vs max week with any **future** kickoff in DB  
2. Per week 1..N: games, finals, score completeness, TeamGameStat/EPA completeness, official bet count, graded/ungraded  
3. Ratings fingerprint: `team_season_ratings` max `updated_at` / completed-through vs max final week  
4. Flags:
   - `active_week_stale` — all active-week kickoffs past  
   - `next_slate_missing` — no DB games for next CFBD week with future kickoffs  
   - `ungraded_official_bets` — scores final but bets ungraded  
   - `stale_ratings` — ratings lag completed weeks  
   - `missing_shadow_cohort` — active week has future kickoffs but zero COMPLETE shadow runs for allowlisted models  
   - `green_noop_risk` — scheduled T-30 success while `active_week_stale` (detect via last automation report artifact if available; else note limitation)
5. Missed capture windows: earliest kickoff within last 7d with no Stage D closing coverage (report only; never invent closings)

### Outputs
- `reports/season-readiness-2026-<as_of>.json` + `.md`
- Exit 0 on successful audit even when flags present (loud flags in artifact)
- Exit ≠0 only on tool/DB errors (fail open to “unknown” rather than silent skip)

### Authorization boundary
- Phase A merges with independent acceptance; **no mutations**
- Notifications (Slack/issue) optional and separate — never auto-COMMIT

## Phase B — Human-gated playbook (separate authorization)
Artifact lists exact PREVIEW commands for each flag. Still no auto-write.

## Immediate operator rule (until Phase A ships)
Every Monday America/Chicago in-season:
1. Run inventory SELECT / future audit workflow  
2. Confirm active-week JSON matches next prospective slate  
3. Close prior week scores/stats/grade before advancing clocks  
4. Keep Cloud Agents `GH_TOKEN` with Actions R/W for guarded dispatch  
5. Never treat scheduled T-30 success as proof active week is correct

## Independent acceptance plan for Phase A impl
1. PREVIEW-equivalent dry run in CI with fixture DB or recorded SELECT mocks  
2. Independent review of workflow (dispatch-only, no secrets in logs, no writes)  
3. Merge → one manual production audit run → independent review of artifact flags vs known state  
4. Only then optional schedule enablement
