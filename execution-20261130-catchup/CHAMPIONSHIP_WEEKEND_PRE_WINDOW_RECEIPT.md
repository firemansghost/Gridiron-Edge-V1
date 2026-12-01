# Championship Weekend Pre-Window Receipt — 2026-11-30

**Timezone:** America/Chicago  
**Main tip verified:** `d47332ab30db11d86cd2a582110b3bd6c8a2a6f7`  
**Plan:** `CHAMPIONSHIP_WEEKEND_EXECUTION_PLAN.md`  
**In-window acceptance:** **NONE** (pre-window only)

---

## Verified state (SELECT + git)

### Active week
```json
{"capability":"generic_shadow_t30_active_week_2026","season":2026,"week":14,"updatedDate":"2026-11-30","authority":"version_controlled_active_week"}
```

### Earliest kickoff
- Game: `2026-wk14-jacksonville-state-liberty`
- UTC: `2026-12-04T23:00:00Z`
- America/Chicago: **2026-12-04 17:00**
- First Stage C: **16:15–16:25 CT**
- First Stage D: **16:30–17:00 CT**
- First clock dispatch band: **16:05–16:40 CT**

### Official card (preserve)
| Metric | Value |
|---|---|
| strategy | `official_flat_100` |
| bets | **19** |
| ungraded | **19** |
| stake | **1900.00** |
| games covered | 10 |

### Research shadow cohorts (preserve)

| Model | Run ID | preds | A/U/Sel/NS | repo SHA |
|---|---|---:|---|---|
| Core | `f3bb9abf-3367-4c55-a005-21c41fd289ce` | 10 | 10/0/10/0 | `c8c6345…` |
| Roster | `5758caa5-e5dc-45da-9817-13887fa58d66` | 10 | 6/4/5/1 | `a36742d…` |
| Elo | `9917284c-3121-4b84-9540-8dbb854578e5` | 10 | 10/0/10/0 | `a36742d…` |

W14 Generic closing snapshots: **0** (expected before T−30 windows).

### Schedules
10/10 games `scheduled`; no scores yet. Kickoffs Fri Dec 4 17:00–20:00 CT and Sat Dec 5 11:00–19:00 CT (see plan table).

---

## Eligibility conclusion

- **Stage C/D automation:** Eligible to *attempt* for week 14 once ENABLE+cron confirmed and windows open.  
- **Models for Stage D:** Core + roster + Elo capture runs are COMPLETE and allowlisted.  
- **Hybrid Stage E:** Not eligible (active week ≠ 4).  
- **W10 HOLD:** Does not apply to these W14 runs.  
- **Recapture / official rewrite:** Not authorized; preserve all selections.

---

## External clock

| Check | Result |
|---|---|
| Dispatch workflow | `run-generic-shadow-t30-automation-v1-scheduled-2026.yml` |
| Clock predicate | games with `date` in now+20m … now+55m |
| Historical out-of-window suppression | Proven (cron 1689) |
| Recent dispatches | Seen 2026-11-29 (e.g. `46211996763`) while week was 10 |
| ENABLE var readable via fine-grained PAT | **No** (403) — Bobby/operator must confirm `GENERIC_SHADOW_T30_AUTOMATION_V1_ENABLED=true` in repo settings |
| Week 14 in-window proof | **Pending** first Fri Dec 4 window |

---

## Operator confirmations still required before Fri 16:00 CT

1. Repo variable ENABLE = true  
2. Supabase cron `generic-shadow-t30-github-dispatch-v1` active  
3. Vault dispatch token still valid (Actions R/W)  
4. Optional: dry PREVIEW of Stage C/D planners **outside** write path if desired — still not in-window acceptance  

---

## Post-window evidence (to fill later — not now)

| Window | Coordinator run ID | Artifact | Independent ACCEPT | Official bets unchanged? | Closings written |
|---|---|---|---|---|---|
| Fri 16:15 C / 16:30 D (Liberty) | _pending_ | | | | |
| … | | | | | |

**Do not mark championship weekend complete until all due games have EXISTING or documented MISSED closings with independent review.**
