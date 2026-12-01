# Championship Weekend Execution Plan — Week 14 (2026)

**Prepared:** 2026-11-30 America/Chicago  
**Main SHA (authorized tip):** `d47332ab30db11d86cd2a582110b3bd6c8a2a6f7`  
**Active week config:** `research/generic-shadow/GENERIC_SHADOW_T30_ACTIVE_WEEK_2026.json` → **week 14**  
**Earliest kickoff:** **2026-12-04 17:00 America/Chicago** (`2026-12-04T23:00:00.000Z`) — Jacksonville State @ Liberty  

**Status:** PRE-WINDOW preparation only. **Do not claim Stage C/D in-window acceptance until the real windows below.**

---

## 1) Intent

Protect championship-weekend prospective evidence already captured:

- Official `official_flat_100` card (19 bets / $1900) — **preserve; do not rewrite**
- Research shadow cohorts (Core / roster / Elo) — **preserve; do not recapture**
- Run Stage C market refresh + Stage D Generic T−30 closings via external clock (or manual fallback) **inside legitimate windows only**
- No post-kickoff backfill; no Hybrid Stage E (week ≠ 4)

---

## 2) Frozen timing (contracts)

| Gate | Rule |
|---|---|
| External clock dispatch | Kickoff in **20–55 minutes** (Supabase cron → GitHub `workflow_dispatch` on `main`) |
| Stage C market refresh | Kickoff **−45m … −35m**; at most one Live Odds board refresh per cycle |
| Stage D closing | At/after **T−30**, before kickoff; `providerCalls=0`; append-only `ShadowModelClosingMarketSnapshot` |
| Missed window | Record **MISSED**; **no** fall-forward / post-kickoff reconstruction |

Coordinator workflow: `.github/workflows/run-generic-shadow-t30-automation-v1-scheduled-2026.yml`  
Enable gate: repo var `GENERIC_SHADOW_T30_AUTOMATION_V1_ENABLED=true` (operator verify — PAT cannot read Actions variables)

---

## 3) Model eligibility (Week 14)

| model_id | Capture run | Status | Closing allowlisted | Notes |
|---|---|---|---|---|
| `core_v1_shadow_baseline_v1` | `f3bb9abf-3367-4c55-a005-21c41fd289ce` | COMPLETE 10/10/0/10/0 | **Yes** | Prospective capture 2026-11-30 |
| `candidate_b_roster_prior_v1` | `5758caa5-e5dc-45da-9817-13887fa58d66` | COMPLETE 10/6/4/5/1 | **Yes** | 4× `team_feature_vector_unavailable`; 1 NO_SELECTION — preserve as-is |
| `candidate_b_elo_prior_v1` | `9917284c-3121-4b84-9540-8dbb854578e5` | COMPLETE 10/10/0/10/0 | **Yes** | Prospective capture 2026-11-30 |

- Supported IDs for Stage D: `GENERIC_SHADOW_T30_SUPPORTED_MODEL_IDS` in `shadow-model-t30-closing-v1.ts` (Core + roster + Elo).
- W10 integrity HOLD ledger applies **only** when `season=2026 && week=10` — **does not** hold these W14 runs.
- Hybrid Stage E: workflow requires `active_week == 4` → **disabled** for week 14.
- Closing snapshots for W14 today: **0** (expected pre-window).

---

## 4) Preserve inventory (do not mutate)

| Asset | Fingerprint | Action |
|---|---|---|
| Official bets | 19 ungraded / stake **1900** / 10 games | Preserve IDs, prices, stakes, timestamps |
| Core predictions | 10 rows, run `f3bb9abf-…` | No recapture |
| Roster predictions | 10 rows, run `5758caa5-…` | No recapture |
| Elo predictions | 10 rows, run `9917284c-…` | No recapture |
| Schedules | 10 FBS games, all `scheduled` | No schedule rewrite unless CFBD correction + independent ACCEPT |

---

## 5) Per-game Stage C / D / clock windows (America/Chicago)

Times are **local America/Chicago**. December 2026 is CST (UTC−6).

| Game | Kickoff CT | Clock dispatch (T−55…T−20) | Stage C (T−45…T−35) | Stage D (T−30…kickoff) |
|---|---|---|---|---|
| jacksonville-state @ liberty | **Fri 12/4 17:00** | 16:05–16:40 | **16:15–16:25** | **16:30–17:00** |
| louisiana-tech @ georgia-southern | Fri 12/4 18:00 | 17:05–17:40 | 17:15–17:25 | 17:30–18:00 |
| san-diego-state @ boise-state | Fri 12/4 19:00 | 18:05–18:40 | 18:15–18:25 | 18:30–19:00 |
| texas-tech @ utah | Fri 12/4 19:00 | 18:05–18:40 | 18:15–18:25 | 18:30–19:00 |
| north-dakota-state @ new-mexico | Fri 12/4 20:00 | 19:05–19:40 | 19:15–19:25 | 19:30–20:00 |
| toledo @ buffalo | Sat 12/5 11:00 | 10:05–10:40 | 10:15–10:25 | 10:30–11:00 |
| wake-forest @ miami | Sat 12/5 11:00 | 10:05–10:40 | 10:15–10:25 | 10:30–11:00 |
| texas @ georgia | Sat 12/5 15:00 | 14:05–14:40 | 14:15–14:25 | 14:30–15:00 |
| indiana @ ucla | Sat 12/5 19:00 | 18:05–18:40 | 18:15–18:25 | 18:30–19:00 |
| north-texas @ utsa | Sat 12/5 19:00 | 18:05–18:40 | 18:15–18:25 | 18:30–19:00 |

First critical window: **Fri Dec 4 16:15 CT** (Stage C for Liberty).

---

## 6) External-clock scheduling checklist

1. Confirm Supabase cron job `generic-shadow-t30-github-dispatch-v1` is **active** (project `tccqmxcaledmlkybjqef`).
2. Confirm Vault secret `generic_shadow_t30_github_dispatch_token` has Actions R/W.
3. Confirm GitHub repo var `GENERIC_SHADOW_T30_AUTOMATION_V1_ENABLED=true`.
4. Confirm active-week JSON on **main** reads week **14** at SHA `d47332a…` (or later tip that still contains week 14).
5. Out-of-window: cron succeeds with **0 rows** / no GitHub coordinator run (historical proof: cron run 1689).
6. In-window: expect `workflow_dispatch` of `run-generic-shadow-t30-automation-v1-scheduled-2026.yml` on `ref=main`.
7. Every cycle must upload machine-readable Stage C/D + `SCHEDULED-CYCLE.json` — green without artifacts ≠ acceptance.

**Recent signal:** external clock was dispatching successfully through 2026-11-29 (e.g. run `46211996763`) while active week was still 10 — proves clock path; does **not** prove Week 14 in-window behavior.

---

## 7) Operator playbook (championship weekend)

### Before Fri 16:00 CT
- [ ] Re-verify main SHA + active week 14  
- [ ] Re-SELECT: 19 official bets; three COMPLETE shadow runs; 0 closing rows  
- [ ] Confirm ENABLE + cron active  
- [ ] Manual fallback workflows identified (below)

### During each Stage C window
- [ ] Watch for coordinator run on `main`  
- [ ] Expect at most one Live Odds refresh if board stale in T−45…T−35  
- [ ] Confirm official bets **unchanged** after cycle  

### During each Stage D window
- [ ] Expect closing COMMIT/no-op for **eligible** W14 capture runs (Core + roster + Elo)  
- [ ] `providerCalls=0` on Stage D  
- [ ] Idempotent on repeated 5-minute ticks  
- [ ] Independent review of scheduled-cycle artifact before treating as accepted  

### If automation fails inside window
Manual fallback (still window-bound; independent ACCEPT before COMMIT):

- Stage C: existing guarded live-odds / market-refresh manual path with confirmation `REFRESH_2026_WEEK_14_GENERIC_SHADOW_T30_MARKET`  
- Stage D: existing guarded Generic closing path with confirmation `CAPTURE_2026_WEEK_14_GENERIC_SHADOW_T30_AUTOMATED_CLOSINGS`  

**Never** reconstruct after kickoff.

---

## 8) Explicit non-claims (now)

- No Stage C in-window acceptance  
- No Stage D in-window acceptance  
- No “championship weekend closed” claim  
- No authorization to rewrite official card or shadow predictions  

After real windows: append evidence to `CHAMPIONSHIP_WEEKEND_PRE_WINDOW_RECEIPT.md` → post-window receipt (new section or follow-on file) with run IDs + artifact digests + independent ACCEPT.
