# OPERATIONS RECURRENCE PREVENTION — Active week stuck at 10

## What happened

`research/generic-shadow/GENERIC_SHADOW_T30_ACTIVE_WEEK_2026.json` was last updated **2026-11-03** to week **10**.  

As of 2026-11-30:

- Config still says week 10  
- Scheduled T-30 automation (e.g. run `46211996763`) still loads `active_week=10` from that file  
- Betting Ticket external clock still runs successfully on main SHA `3f2d9e5`  
- Manual guarded COMMITs for cards/odds/scores largely stopped advancing after **week 10** (see `CURRENT_STATE_AUDIT.md`)

Result: clocks keep ticking against a frozen prospective week → silent operational stall without a hard failure.

## Root causes (engineering)

1. **Active week is a manual version-controlled lever**, not derived from DB max scheduled week or “next future kickoff.”  
2. **No read-only weekly readiness gate** that fails loudly when: active week’s games are all kicked off / final, or next week has zero DB games, or ratings lag completed weeks.  
3. **Green scheduled workflows ≠ healthy ops** — T-30 and odds clocks can succeed while targeting a dead week.  
4. **Catchup debt compounded** — without W11+ card COMMITs and without advancing active week, prospective evidence stopped.

## Proposal — Weekly readiness / closeout audit (read-only first)

Add a **manual + optional scheduled read-only** workflow (no mutations) that emits a single artifact:

### Inputs

- season (2026)  
- “as of” timestamp (default now, America/Chicago)

### Checks (SELECT + config only)

1. Active-week config week vs max week with any future kickoff in DB  
2. Per week 1..N: game count, final count, score completeness, TeamGameStat completeness, official bet count, graded count  
3. Ratings `completed_through` fingerprint vs max final week  
4. Flag: `active_week_stale` if all active-week kickoffs are in the past  
5. Flag: `next_slate_missing` if no games for next CFBD week with future kickoffs  
6. Flag: `ungraded_official_bets` when scores final but bets ungraded  

### Outputs

- Markdown + JSON receipt under `reports/`  
- Non-zero exit **only** for tool/DB errors (fail open on unknown)  
- Optional: open a tracking issue / notify Slack when `active_week_stale` or `next_slate_missing` — **notification only**, never auto-COMMIT  

### Authorization boundary

- Phase A: read-only audit only (mergeable with independent review)  
- Phase B (separate authorization): human-gated playbook that lists exact PREVIEW commands for the flagged gaps — still no auto-write  

## Immediate operator rule (until automation exists)

Every Monday America/Chicago during season:

1. Run read-only schedule inventory audit  
2. Confirm active-week JSON matches the next prospective slate with future kickoffs  
3. Close prior week scores/stats/grade before advancing clocks  
4. Never treat scheduled T-30 success as proof the active week is correct
