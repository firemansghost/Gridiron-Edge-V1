# Championship Weekend Pre-Window Receipt — 2026-12-01 refresh

**Timezone:** America/Chicago  
**Main tip verified:** `f5da8e1c11b507c79e428b86819adcf654892e36`  
**Prior tip at plan merge:** `44a07beefcce1931219ae7031cca2ab360c7d8ec`  
**Plan:** `CHAMPIONSHIP_WEEKEND_EXECUTION_PLAN.md` (merged via #291 → `69c51a307ae2`)  
**In-window acceptance:** **NONE** (pre-window only; no Stage C/D dispatch claimed)

---

## Priority 1 / #291

| Item | Result |
|---|---|
| Independent ACCEPT | `bc-418dee3f-2307-5046-8eac-e52bdf107e8f` — ACCEPT / MERGE_OK |
| CI | Green before merge |
| Merge | Squash `69c51a307ae23091bdd71eb2087802171558daec` on main (2026-12-01 01:25Z) |
| Parallel docs | #293 float8 audit also merged → tip `f5da8e1…` (unrelated work preserved) |

---

## Verified state (SELECT + git + GitHub Deployments)

### Main / Vercel production SHA
| Source | SHA | Note |
|---|---|---|
| `origin/main` | `f5da8e1c11b507c79e428b86819adcf654892e36` | Includes #291 + #293 |
| GitHub Production deployment `8183373212` | `f5da8e1…` | `success` at 2026-12-01 01:26:17Z |
| Vercel MCP `list_deployments` | **Blocked 403** | Team scope `robert-edwards-projects-b6c915d4` — operator re-auth if MCP needed; SHA confirmed via GitHub Deployments API |

### Active week
```json
{"capability":"generic_shadow_t30_active_week_2026","season":2026,"week":14,"updatedDate":"2026-11-30","authority":"version_controlled_active_week"}
```
Path: `research/generic-shadow/GENERIC_SHADOW_T30_ACTIVE_WEEK_2026.json` on main tip.

### Kickoff inventory — **10 games / 7 CT groups** (all `scheduled`)

| Kickoff (America/Chicago) | Games |
|---|---:|
| 2026-12-04 17:00 | 1 — Jacksonville State @ Liberty |
| 2026-12-04 18:00 | 1 |
| 2026-12-04 19:00 | 2 |
| 2026-12-04 20:00 | 1 |
| 2026-12-05 11:00 | 2 |
| 2026-12-05 15:00 | 1 |
| 2026-12-05 19:00 | 2 |

### Earliest window (Liberty)
- UTC: `2026-12-04T23:00:00Z`
- America/Chicago: **2026-12-04 17:00**
- First Stage C: **16:15–16:25 CT**
- First Stage D: **16:30–17:00 CT**
- First external-clock dispatch band (now+20m…now+55m): **16:05–16:40 CT**

### Official card (preserve — re-SELECTed)
| Metric | Value |
|---|---|
| strategy | `official_flat_100` |
| bets | **19** |
| ungraded | **19** |
| stake | **1900.00** |
| games covered | 10 |

### Research shadow cohorts (preserve — re-SELECTed COMPLETE)

| Model | Run ID | games | A/U/Sel/NS | repo SHA |
|---|---|---:|---|---|
| Core `core_v1_shadow_baseline_v1` | `f3bb9abf-3367-4c55-a005-21c41fd289ce` | 10 | 10/0/10/0 | `c8c6345` |
| Roster `candidate_b_roster_prior_v1` | `5758caa5-e5dc-45da-9817-13887fa58d66` | 10 | 6/4/5/1 | `a36742d` |
| Elo `candidate_b_elo_prior_v1` | `9917284c-3121-4b84-9540-8dbb854578e5` | 10 | 10/0/10/0 | `a36742d` |

W14 Generic closing snapshots for these runs: **0** (expected before T−30 windows).

---

## External clock / ENABLE

| Check | Result |
|---|---|
| Cron job | `generic-shadow-t30-github-dispatch-v1` |
| Cron schedule | `2-59/5 * * * *` |
| Cron active | **true** (SELECT `cron.job`) |
| 20–55m predicate in command | **true** |
| Targets T-30 workflow | **true** → `run-generic-shadow-t30-automation-v1-scheduled-2026.yml` |
| Recent cron runs | Succeeding with `0 rows` (e.g. runid `21116` at 2026-12-01 01:22Z) — out of window, no dispatch |
| T-30 Actions runs since Nov 30 23Z | **0** |
| Last T-30 success (historical) | `46211996763` 2026-11-29 01:37Z (week-10 era) |
| `vars.GENERIC_SHADOW_T30_AUTOMATION_V1_ENABLED` | **Not readable** — fine-grained PAT returns **403** on Actions Variables API |

### Exact operator ENABLE check (required before Fri 16:00 CT)

1. GitHub → **Settings → Secrets and variables → Actions → Variables**
2. Confirm variable name exactly: **`GENERIC_SHADOW_T30_AUTOMATION_V1_ENABLED`**
3. Confirm value exactly: **`true`** (string match used by workflow `if: ${{ vars.GENERIC_SHADOW_T30_AUTOMATION_V1_ENABLED == 'true' }}`)
4. Optional: confirm vault/dispatch token used by Supabase cron still has Actions `workflow` write

---

## Eligibility conclusion

- **Stage C/D automation:** Eligible to *attempt* for week 14 once ENABLE is operator-confirmed and real windows open. Cron is already active with correct 20–55m gate.
- **Models for Stage D:** Core + roster + Elo capture runs COMPLETE and allowlisted; IDs unchanged.
- **Hybrid Stage E:** Not eligible (`active_week` = 14 ≠ 4).
- **W10 HOLD:** Does not apply to these W14 runs.
- **Recapture / official rewrite:** Not authorized; preserve 19-bet card + three cohort IDs.
- **In-window claim:** **Forbidden until** first Fri Dec 4 window produces EXISTING or documented MISSED evidence with independent review.

---

## Blockers / open items

1. **ENABLE var** — agent cannot read; Bobby/operator must confirm `GENERIC_SHADOW_T30_AUTOMATION_V1_ENABLED=true` in repo Actions variables.
2. **Vercel MCP 403** — production SHA verified via GitHub Deployments instead; MCP team grant optional.
3. **Week 14 in-window proof** — pending first Fri Dec 4 16:05–16:40 CT band (do not dispatch early).

---

## Post-window evidence (to fill later — not now)

| Window | Coordinator run ID | Artifact | Independent ACCEPT | Official bets unchanged? | Closings written |
|---|---|---|---|---|---|
| Fri 16:15 C / 16:30 D (Liberty) | _pending_ | | | | |
| … | | | | | |

**Do not mark championship weekend complete until all due games have EXISTING or documented MISSED closings with independent review.**
