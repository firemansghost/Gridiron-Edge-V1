# CURRENT STATE AUDIT — 2026-11-30 Catchup

**Operator timezone:** America/Chicago  
**Audit started:** 2026-11-30 ~07:43 America/Chicago  
**Repo working tree:** clean on `main` at audit start; no unrelated local edits  
**Branch for receipts:** `cursor/nov30-catchup-phase0-6624`

## Phase 0 checklist vs Nov 30 baseline

| Check | Result | vs baseline |
|---|---|---|
| GitHub `main` SHA | `3f2d9e58b43416f4f3d49128ddfd8180b7e26677` | **MATCH** |
| Local HEAD / `origin/main` | Same SHA; clean porcelain | MATCH |
| Vercel prod `dpl_6x5TqXwpoHH4Zqa5KnXUvQXyZUft` | **NOT RE-VERIFIED** via API (team scope grant still needed); PR #286 Preview READY confirms Vercel project linkage | UNVERIFIED prod SHA; Preview works |
| Active week config | `research/generic-shadow/GENERIC_SHADOW_T30_ACTIVE_WEEK_2026.json` → season 2026, **week 10**, updatedDate 2026-11-03 | **MATCH** (stuck at 10) |
| T-30 scheduled consumer | Run `46211996763` (2026-11-28/29 America/Chicago window) loaded `active_week=10` from version-controlled config | MATCH / confirms stuck clock |
| Betting Ticket odds clock | Still succeeding on SHA `3f2d9e5` through 2026-11-28 America/Chicago evening | Running (against stale active week context for shadow) |
| SELECT-only DB inventory | **VERIFIED 2026-11-30** via Supabase MCP (`project_ref=tccqmxcaledmlkybjqef`, ACTIVE_HEALTHY) | See fresh inventory below |
| Supabase MCP | Project `.cursor/mcp.json` server `supabase-gridiron`; OAuth connected (cloud surface may show as `Supabase`) | Connected |
| Fresh guarded PREVIEW dispatch | **BLOCKED** — `gh workflow run` → HTTP 403 Resource not accessible by integration | Cannot start Phase 1 PREVIEW |
| Working tree / unrelated work | Clean; nothing to preserve beyond normal clone | OK |
| `sources/` / sealed holdouts / W10 integrity | Untouched; W10 disposition file present and not modified | OK |

## Earliest future kickoff (external, not DB)

Championship week (CFBD week **14** / conference championships):

- **Earliest public kickoff:** Friday **2026-12-04 ~17:00–18:00 America/Chicago** (CUSA: Liberty vs Jacksonville State; sources disagree 6pm vs 7pm ET → treat as **~5–6pm CT** until CFBD PREVIEW confirms).
- **Deadline pressure:** ~4.5 days from audit morning. Phase 1 (W14 schedules + prospective restore) is time-critical.
- **Not from production DB** — no fresh SELECT; treat as external calendar until schedule PREVIEW artifact confirms providerKickoffRange.

## Inventory reconciliation (evidence-graded)

Baseline inventory cannot be re-SELECTed today. Below is **workflow COMMIT trail + PREVIEW artifacts** vs baseline claims.

### What COMMIT history actually shows (recent manual guarded runs)

| Op | Last COMMIT week | Last PREVIEW week | Notes |
|---|---|---|---|
| Schedules | **W10** (2026-11-02, run `41455913041`) | W12 PREVIEW 2026-11-16 (`43899396965`) | W11/W12 PREVIEW saw `existingDbRowCount` 67/66 — rows exist somehow; no W11+ schedule COMMIT in last 20 runs |
| Scores | **W10** (2026-11-10, `42843557430`) | W11 PREVIEW 2026-11-16 | No W11/W12/W13 scores COMMIT found |
| TeamGameStat | **W10** (2026-11-11, `43109187645`) | W11 PREVIEW 2026-11-16 | No W11+ stats COMMIT found |
| Grade official | **W10** (2026-11-12, `43188668164`) | — | No W11/W12 grade COMMIT |
| Official Core card | **W10** (2026-11-02, `41457538226`) | W12 PREVIEW 2026-11-17 (`44153121154`) | **No W11 or W12 card COMMIT** |
| Live odds | **W10** (2026-11-02) | W12 PREVIEW 2026-11-17 | No W11/W12 odds COMMIT in sampled window after W10 |
| Core V1 lifecycle ratings | **W10** (2026-11-11, `43112404877`, confirm `WRITE_2026_CORE_V1_THROUGH_WEEK_10`) | W11 PREVIEW 2026-11-16 (`43937733385`) | Baseline “~Nov 16 W11 closeout” was a **PREVIEW**, not a COMMIT |

### Artifact fingerprints (downloaded)

**W12 schedules PREVIEW** (`43899396965` / artifact week-12-preview):

- FBS vs FBS: **66**; `existingDbRowCount=66`; blockers empty; mutations not invoked
- Provider earliest kickoff: `2026-11-17T23:00:00.000Z`

**W12 Core card PREVIEW** (`44153121154`):

- tracked games **66**; `plannedBets` / `newPlannedBets` **113**; **`existingOfficial=0`**
- This **conflicts** with baseline claim “113 ungraded official bets” unless a later write occurred outside sampled workflows (none found). Treat baseline W12 bets as **UNCONFIRMED / likely planned-not-persisted** until SELECT.

**W11 ratings PREVIEW** (`43937733385`):

- `latestFinalFbsWeekPresent=11`; `relevantWeeksPresent=[1..11]`; `missingScores=0` through cutoff 11
- Suggests DB had final W11 scores by 2026-11-16 even without a W11 scores COMMIT in the sampled trail — **needs SELECT to explain provenance**

### Fresh SELECT inventory (2026-11-30, Supabase MCP `execute_sql`)

| Week | Games | Scores | Finalish | Official bets | Ungraded | Graded | Stake | TeamGameStat (EPA) | Earliest kickoff (UTC naive) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 9 | 56 | 56 | 56 | 102 | 0 | 102 | 10200 | 112 | 2026-10-27 23:00 |
| 10 | 62 | 62 | 62 | 109 | 0 | 109 | 10900 | 124 | 2026-11-04 00:00 |
| 11 | 67 | 67 | 67 | 0 | 0 | 0 | 0 | 134 | 2026-11-11 00:00 |
| 12 | 66 | 0 | 0 | **113** | **113** | 0 | **11300** | 0 | 2026-11-17 23:00 |
| 13 | 65 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 2026-11-24 05:00 |
| 14 | **0** | — | — | — | — | — | — | — | — |
| 15 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 2026-12-12 20:00 |

Ratings: **138** rows `model_version=v1` / `data_source=core_v1_lifecycle`; `max_updated=2026-11-16 21:09:41` UTC.  
Next future kickoff **in DB**: 2026-12-12 (W15 only) — championship W14 slate **not stored** yet.

### Baseline inventory table (status)

| Week | Baseline claim | Fresh status |
|---|---|---|
| W9 | complete/graded | **MATCH** |
| W10 | complete/graded; Elo/roster integrity-held | **MATCH**; disposition JSON present; **do not reopen** |
| W11 | scores/stats present; 0 official bets | **MATCH** |
| W12 | 66 games; 0 scores/stats; 113 ungraded bets | **MATCH** (earlier card PREVIEW `existingOfficial=0` was stale vs later write — bets **are** persisted) |
| W13 | 65 games; nothing else; kickoffs past | **MATCH** |
| W14 | no games stored | **MATCH** — Phase 1 target |
| W15 | 1 game Dec 12 | **MATCH** |
| Ratings | ~138 rows; last ~W11 | **138** rows; timestamp ~Nov 16; workflow COMMIT trail still shows last explicit COMMIT through W10 |

## Access / control blockers (must clear for any COMMIT)

1. ~~Supabase MCP~~ — **CLEARED 2026-11-30**: project `.cursor/mcp.json` + OAuth; SELECT verified against `tccqmxcaledmlkybjqef`.
2. **GitHub Actions dispatch:** worker `gh` token lacks `actions:write` → 403 on `workflow_dispatch`. Blocks all PREVIEW/COMMIT. Bobby must grant Actions write **or** manually dispatch W14 schedules PREVIEW.
3. **Vercel team grant:** still useful for prod deployment SHA re-verify via API (`authorize_team_access` for `team_JO2ZAvYecko8whYCDiV7CVsX`).
4. **Independent acceptance:** separate reviewer required before any production COMMIT.

## Protected state fingerprints (read-only)

- Active week JSON: week **10**, authority `version_controlled_active_week`, updatedDate **2026-11-03**
- W10 integrity disposition: `research/generic-shadow/GENERIC_SHADOW_W10_INTEGRITY_DISPOSITION_20261103.json` (Core-only eval path; Elo/roster HOLD) — **not modified**
- Official strategy remains `official_flat_100` / Core V1 per brief + SEASON_STATUS posture (SEASON_STATUS.md itself is stale 2026-09-29 operator doc)

## Immediate operational implication

**Cannot execute Phase 1 PREVIEW from this worker until GitHub workflow_dispatch is unblocked (Bobby PAT / repo Actions permission / Bobby manual dispatch).**  
Safe work without writes continues: planning docs, evidence-gap classification from artifacts, recurrence-prevention draft, Vercel re-verify after team approve.
