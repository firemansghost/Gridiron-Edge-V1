# Phase A harden v2 — Bobby 12 limitations

**Branch:** `cursor/phase-a-readiness-harden-9db4`  
**Base:** `main` @ `44a07be…` (post-#294)

## Baseline production manual run (pre-harden)
| Field | Value |
|---|---|
| Workflow | `audit-season-readiness-2026-manual.yml` |
| Run | [46553060733](https://github.com/firemansghost/Gridiron-Edge-V1/actions/runs/46553060733) |
| asOf | `2026-12-01T01:25:09.411Z` → 11/30/2026 19:25:09 CST |
| Active week | **14** aligned |
| Loudest | **MISSED** (false-positive Stage D on all 69 W13 FBS games) |
| Also | WARN stale markets (pre-deadline), UNVERIFIED sha + green_noop |
| Mutations | `false` / providers `0` |

Store copy: `/cursor/stores/self/docs/season-readiness-baseline-run46553060733.{json,md}`

### Artifact vs receipts
| Signal | Artifact | Receipt / known state |
|---|---|---|
| Active week 14 | PASS aligned, 10 futures | ACTIVE_WEEK_14_ROLLOVER / main JSON week 14 |
| W12/W13 scores+TGS | PASS (764 scored complete) | Nov 30 closeout complete |
| W14 official 19 ungraded | inventory only (not FAIL — unscored) | Betting ticket present |
| W11/W13 official 0 | inventory | Official-card absence (gap weeks) |
| Stage D MISSED 69/69 | **over-scoped** | Harden: shadow-prediction scope only |
| Markets WARN age ~9.6ks | absolute 1800s | Harden: enforce only ≤6h to kickoff |

## Hardenings shipped (audit version **2**)
1. **Schedule expectations** — only active/next prospective required; beyond-horizon PASS note  
2. **Ratings lifecycle receipt** — load `reports/core-v1-lifecycle-*-COMMIT.json` when present; else UNVERIFIED + heuristic  
3. **Stage C vs D** — separate checks `stage_c_misses` / `stage_d_misses`  
4. **In-window ≠ MISSED** — Stage C open→close (and Stage D 5m grace) → UNVERIFIED  
5. **SHA checks separate** — never folded into cohort presence; `separateFrom` evidence  
6. **automationReports** — load from `--automation-reports` or `reports/generic-shadow-t30-automation-v1-2026-*.json`; else UNVERIFIED  
7. **Official-card absence classes** — gap / absent / missing-active-slate  
8. **Shadow integrity beyond COMPLETE** — zero/partial availableCount  
9. **Score grace** — 6h WARN then FAIL  
10. **Both team sides/fields** — home+away TGS with epa_off + epa_def  
11. **Market freshness vs deadline** — 1800s enforced only within 6h of earliest active kickoff  
12. **--as-of honesty** — `asOfSource: operator | wall_clock` on report + finding  

Also: CLI wraps primary SELECTs in an interactive Prisma `$transaction` snapshot (no writes).

## Tests
`npx jest apps/jobs/__tests__/season-readiness-audit.test.ts --no-coverage` → **14/14** (keeps W11–13 stall + new harden cases).

## Authorization
Still **read-only**. No schedule enablement in this PR.
