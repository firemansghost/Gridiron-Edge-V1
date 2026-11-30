# PREVIEW Review Checklists — Nov 30 Catchup

For **independent reviewers** (not the operator who dispatches). Green workflow ≠ acceptance.  
Catchup production writes: guarded GitHub workflows only — never SQL mutation via MCP.

**Fingerprint refresh:** 2026-11-30 ~09:45 America/Chicago (Supabase SELECT)

| Week | Games | Scores | Official bets | Ungraded | Stake | TeamGameStat |
|---|---:|---:|---:|---:|---:|---:|
| 12 | 66 | 0 | 113 | 113 | 11300 | 0 |
| 13 | 65 | 0 | 0 | 0 | 0 | 0 |
| 14 | **0** | — | — | — | — | — |
| 15 | 1 | 0 | 0 | 0 | 0 | 0 |

W12 bet ID range: `w12c0240fc1a0afa7d9f5611` … `w12cfee14c32be70a048bb24` (all `created_at=2026-11-17 19:07:39.732`). Preserve IDs/prices/timestamps through grade.

---

## 1) Phase 1 — W14 Schedules PREVIEW (FIRST)

**Dispatch (Bobby / Actions-capable token):**

| Field | Value |
|---|---|
| Workflow | `write-cfbd-schedules-2026-manual.yml` / *2026 CFBD Schedules (Manual, Guarded)* |
| season | `2026` |
| week | `14` |
| mode | `PREVIEW` |
| confirmation | *(blank)* |

**Independent acceptance checklist**

- [ ] Run on `main` (or authorized SHA); record run ID + artifact digest
- [ ] `mode=PREVIEW`, `mutationsInvoked=false`, `execution.commitSucceeded` false/absent
- [ ] `providerHttpStatus=200` (venues OK if present)
- [ ] `normalizedFbsVsFbsCount` > 0 and plausible for championship week (not empty)
- [ ] `resolutionCounts.missing=0`, no ambiguous/conflict blockers
- [ ] `blockers=[]`, `writeSafe=true`
- [ ] `providerKickoffRange.earliest` is still in the future (expect ~2026-12-04)
- [ ] Week classification matches conference championships (not W15 Army-Navy-only)
- [ ] `existingDbRowCount` consistent with pre-state (**0** expected)
- [ ] No protected/db-only surprises that imply wrong week

**COMMIT (only after acceptance):** confirmation `WRITE_2026_WEEK_14_SCHEDULES`  
Hold if empty, incomplete, or mis-week.

---

## 2) Phase 2a — W12 Scores PREVIEW

| Field | Value |
|---|---|
| Workflow | `cfbd-scores-2026-manual.yml` |
| season | `2026` |
| week | `12` |
| mode | `PREVIEW` |
| confirmation | blank |

**Checklist**

- [ ] Pre-state: 66 games, 0 scores (fingerprint above)
- [ ] PREVIEW proposes score/status updates for completed games; no schedule/bet/ratings mutations
- [ ] Coverage: planned updates ≈ games with CFBD finals; blockers explained for any miss
- [ ] `writeSafe` / no unexpected delete paths
- [ ] Artifact week=12 only

**COMMIT if accepted:** `WRITE_2026_WEEK_12_SCORES`  
**Post-write SELECT:** `with_scores` / `status_finalish` near 66.

---

## 3) Phase 2b — W12 TeamGameStat PREVIEW

| Field | Value |
|---|---|
| Workflow | `cfbd-team-game-stats-2026-manual.yml` |
| season | `2026` |
| week | `12` |
| mode | `PREVIEW` |
| confirmation | blank |

**Checklist**

- [ ] Scores already COMMITed and verified
- [ ] PREVIEW targets TeamGameStat only; expected ~132 participant rows with EPA when complete
- [ ] Pre-state tgs_rows=0
- [ ] `writeSafe`; no score/bet side effects

**COMMIT if accepted:** `WRITE_2026_WEEK_12_TEAM_GAME_STATS`

---

## 4) Phase 2c — W12 Grade Official PREVIEW

| Field | Value |
|---|---|
| Workflow | `grade-bets-2026-manual.yml` |
| season | `2026` |
| week | `12` |
| mode | `PREVIEW` |
| confirmation | blank |

**Checklist**

- [ ] Scores present for all bet games
- [ ] Pre-state: **113** ungraded `official_flat_100`, stake **11300**, ID range unchanged
- [ ] PREVIEW grades existing bets only — **no new bet creates**, no price rewrites
- [ ] Planned graded count = 113 (or documented pushes/voids)
- [ ] Confirm bet IDs in artifact ⊆ fingerprint range

**COMMIT if accepted:** `GRADE_2026_WEEK_12_OFFICIAL`  
**Post-write SELECT:** ungraded=0, graded=113; IDs/stake unchanged.

---

## 5) Phase 3a — W13 Scores PREVIEW

Same as 2a with week=`13`. Pre-state: 65 games, 0 scores, **0 official bets**.  
COMMIT: `WRITE_2026_WEEK_13_SCORES`

## 6) Phase 3b — W13 TeamGameStat PREVIEW

Same as 2b with week=`13`.  
COMMIT: `WRITE_2026_WEEK_13_TEAM_GAME_STATS`  
**No** official card; **no** retrospective shadow.

---

## Operator notes

1. Dispatch order: **W14 schedules → (independent accept/COMMIT) → W12 scores → stats → grade → W13 scores → stats**.  
2. If Actions still 403 for the agent, Bobby pastes run IDs here; operator pulls artifacts with `gh run download <id>`.  
3. Self-review by the dispatching catchup owner is **not** acceptance.
