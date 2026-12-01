# 2026 Season Postmortem Plan

**Status:** PLAN ONLY — do not execute analysis until remaining eligible games settle  
**Operator timezone:** America/Chicago  
**Authored:** 2026-11-30 evening CT  
**Repo baseline (main/prod):** `d47332ab30db11d86cd2a582110b3bd6c8a2a6f7`  
**Official strategy:** `official_flat_100` (Core V1 Card, Flat $100)  
**Related catchup:** `docs/execution-20261130-catchup/`, `docs/NOV30_FINAL_REPORT.md`

This document organizes the end-of-season postmortem. It is not the postmortem itself, not a retune proposal, and not authorization to touch sealed holdouts or frozen model math.

---

## 1. Hard gates (non-negotiable)

| Gate | Rule |
|---|---|
| Timing | Run the postmortem **after** remaining **eligible** official bets settle (see §2). Draft prep / inventory OK now; conclusions wait. |
| No retune | Do **not** change Core V1 math, edge floors, HFA, lifecycle blend, or official-card selection policy as part of this work. |
| No sealed holdout | Do **not** open, score against, or “peek” the sealed **2025** final holdout (or any sealed historical holdout corpus). |
| No manufacture | Do **not** reconstruct missing official cards, shadow cohorts, or T−30 closings after kickoff. |
| No W10 reopen | Week 10 Elo/roster integrity disposition stays immutable; Core-only eval only if separately authorized. |
| Evidence grade | Separate **prospective** vs **closeout-only** vs **missing** vs **integrity-held** (see catchup `PROSPECTIVE_EVIDENCE_GAP_AUDIT.md`). |
| Independent ACCEPT | Any merge of this plan (and later of the postmortem report) needs a separate reviewer — self-review is not acceptance. |

---

## 2. “Remaining eligible games” — trigger to start

Eligible = already-authorized prospective Official Card bets that have not yet graded, plus any **future** Official Card COMMITs that land before kickoff under normal guarded ops.

### Known open official book (as of 2026-11-30 SELECT)

| Week | Official bets | State |
|---:|---:|---|
| 14 | 19 / $1900 | Prospective card live; **ungraded**; first kickoff **2026-12-04 17:00 CT** |

### Not eligible for manufacture

- Weeks **2, 3, 8, 11, 13** — missing (or by-design absent) Official Cards → **leave at zero**; never backfill for the postmortem ledger.
- Weeks with scores/stats but no card → closeout ops only; not retrospective research manufacture.
- Bowl / W15+ Official Cards — only if a real pre-kickoff COMMIT occurs; otherwise record as **missing coverage**, not as a planned population.

### Start criteria

Postmortem **execution** may begin when:

1. All currently persisted `official_flat_100` bets with `result IS NULL` are graded (or voided by policy), **and**
2. Operator confirms no further 2026 Official Card COMMITs are planned for remaining FBS/postseason slates, **or** those later cards (if any) have also settled.

Until then: keep this plan current; refresh the settled baseline after each grade COMMIT.

---

## 3. Settled official baseline (freeze for narrative; refresh at kickoff)

**SELECT-verified 2026-11-30** — `strategy_tag = official_flat_100`, `result IS NOT NULL`:

| Metric | Value |
|---|---:|
| Settled bets | **823** |
| Settled stake | **$82,300** |
| Settled P&L | **−$10,548.02** |
| Settled ROI | **−12.82%** (−12.8165% raw) |

### By week (settled + open)

| Week | Bets | W–L–P | Stake | P&L | Notes |
|---:|---:|---|---:|---:|---|
| 1 | 98 | 29–67–2 | 9800 | −1175.01 | |
| **2** | **0** | — | — | — | **Missing Official Card** |
| **3** | **0** | — | — | — | **Missing Official Card** |
| 4 | 107 | 34–70–3 | 10700 | −3330.14 | |
| 5 | 96 | 49–47–0 | 9600 | +340.99 | |
| 6 | 96 | 37–57–2 | 9600 | −2612.52 | |
| 7 | 102 | 47–55–0 | 10200 | −1774.39 | |
| **8** | **0** | — | — | — | **Missing Official Card** |
| 9 | 102 | 56–45–1 | 10200 | −704.08 | |
| 10 | 109 | 59–50–0 | 10900 | −804.61 | |
| **11** | **0** | — | — | — | **Missing Official Card** |
| 12 | 113 | 66–45–2 | 11300 | −488.25 | Graded Nov 30 catchup |
| **13** | **0** | — | — | — | **No card (by design)** |
| 14 | 19 | ungraded | 1900 | 0 | Open — not in settled ROI |

### Settled by market type (open W14 excluded)

| Market | Settled bets | Stake | P&L |
|---|---:|---:|---:|
| spread | 461 | 46100 | −5201.90 |
| moneyline | 362 | 36200 | −5346.12 |
| total | 0 | — | — |

---

## 4. Explicit missing-evidence flags

Call these out in every postmortem summary table and in any ROI headline.

### 4.1 Missing Official Card weeks

| Week | Classification | Postmortem treatment |
|---:|---|---|
| **2** | Missing Official Card (do not reconstruct) | Coverage gap; exclude from “full-season cards” claims |
| **3** | Missing Official Card | Same |
| **8** | Missing Official Card | Same |
| **11** | Missing Official Card (PREVIEW-only trail; active week stuck) | Same; cite catchup evidence-gap audit |
| **13** | No card **by design** | Same ledger gap; label “by design,” not ops miss of the same class as 11 |

**Implication:** Settled ROI is **card-weeks only**, not “every FBS week.” Never annualize as if weeks 2/3/8/11/13 existed.

### 4.2 Missing prospective research (shadow / T−30)

Inventory from production `shadow_model_capture_runs` (2026) + catchup audit:

| Week | Official card | Core shadow | Elo shadow | Roster shadow | Notes |
|---:|---|---|---|---|---|
| 1 | Yes | — | — | — | Pre-generic-shadow era for Core |
| 2 | **Missing** | Hybrid-era evidence exists (separate tables); Generic Core not the Official Card | — | — | Do not conflate Hybrid shadow with official |
| 3 | **Missing** | Core + Roster present | — | Roster present | No official ledger |
| 4 | Yes | Core (+ duplicate Core run) + V4 | — | Roster | Challenger weeks start here for some models |
| 5–7 | Yes | Core (7); Elo (5–7) | Elo | Roster (7) | Uneven model coverage |
| **8** | **Missing** | Core + Elo + Roster **present** | Yes | Yes | Research without official card |
| 9–10 | Yes | Core + Elo + Roster | Yes | Yes | W10 Elo/roster **integrity-held** |
| 11–13 | No / by design | **Missing prospective** (active week frozen at 10) | Missing | Missing | Do not backfill |
| 14 | Yes (open) | Core + Elo + Roster prospective 2026-11-30 | Yes | Partial UNAVAILABLE | Stage C/D still pending window |

**Missing prospective research to flag explicitly:**

- No Generic Shadow / T−30 prospective coverage for weeks **11, 12, 13** (ops clock stuck).
- Official Card absent for **2, 3, 8, 11, 13** while some of those weeks have (or lack) unrelated research evidence — never paper over the mismatch.
- W10 Elo/roster: captured but **integrity-held** — not a repair candidate; Core-only eval path only if authorized later.
- Roster feature-vector gaps recur (UNAVAILABLE counts); treat as data reliability, not model skill.

---

## 5. Analysis modules (required chapters)

Execute as **read-only** reports against persisted bets / shadow rows / ops receipts. No fitting. No parameter search. No holdout unlock.

### 5.1 Core V1 accuracy (ATS)

**Population:** Settled `official_flat_100` **spread** bets only (primary). Report ML separately (§5.2–5.3).

**Metrics:**

- W / L / P counts; win rate = W / (W+L)
- Mean / median cover margin (side margin + price) where reconstructible from final scores + bet line
- By week; cumulative drawdown of flat-$100 P&L
- Against a null of −110 vig (break-even ~52.4% ATS) — descriptive only

**Do not:** retune HFA, rating blend, or edge floor from these residuals.

### 5.2 Spread / moneyline calibration

**Spread:**

- Reliability-style bins of model-implied cover probability vs observed cover rate (use only pre-declared bin edges; freeze bins before looking at 2026 outcomes if a prior contract exists; otherwise use fixed absolute-edge bins: e.g. 0–1, 1–2, 2–3, 3–5, 5+ pts and label as post-hoc descriptive)
- Calibration slope / intercept of predicted margin vs actual margin — **report only**; no refit

**Moneyline:**

- Separate calibration of implied win probability vs observed win rate
- Price-bucket reliability (e.g. −200 to −150, −150 to −120, −120 to −110, +100 to +150, …) using **American price at bet**

**Rule:** Never pool spread and ML into one calibration chart without an explicit dual-axis disclaimer.

### 5.3 Market type

Required breakdown table for settled official:

| Slice | n | stake | P&L | ROI | win rate |
|---|---:|---:|---:|---:|---:|
| spread | | | | | |
| moneyline | | | | | |
| total (expect 0) | | | | | |

Call out that 2026 Official Card is spread+ML only; totals are out of scope for production claims.

### 5.4 Price / EV

- Distribution of taken American prices (ML) and spread prices (−110 assumed vs actual if stored)
- Realized ROI by price bucket
- Descriptive EV: model edge × stake vs realized P&L by bucket — **no** new staking function

### 5.5 Favorite / underdog

Define from **market** at bet time (not model):

- Spread: favorite = side laying points; dog = receiving
- ML: favorite = negative American; dog = positive

Report W–L–P, ROI, CLV availability for fav vs dog. Flag small-n buckets.

### 5.6 Edge / confidence

- Reconstruct absolute edge from persisted model vs market fields used by the Official Card writer (same definitions as card COMMIT — do not invent a new edge).
- Bin by |edge|; report ROI and ATS rate per bin.
- If `edgeConfidence` / matchup confidence exists on related outputs for the same game IDs, join carefully and mark join incompleteness.
- Confidence tiers are **diagnostic**; do not promote a new Super-Tier from 2026 alone.

### 5.7 Valid CLV

**Official ledger CLV:**

- Count settled bets with non-null `clv` vs null
- Report mean/median CLV overall and by market type / fav-dog / edge bin
- Define “valid CLV” = finite stored CLV computed under existing grading/close-price rules — **do not** backfill closes from providers

**Shadow / research CLV (separate chapter):**

- Use Generic T−30 closing snapshots + `CORE_EVAL_V1` read-only semantics only where AVAILABLE
- CLV UNAVAILABLE rows stay UNAVAILABLE — never reconstruct
- Report CLV coverage rates as a first-class reliability metric

### 5.8 Selection policy

Document what the Official Card actually selected in 2026:

- Edge floor / NO_SELECTION behavior (Core V1 policy as frozen at card write time)
- Coherent book / freshness gates (OddsAPI FanDuel pair, ≤1800s, etc.)
- Spread vs ML pairing rules on the same game
- Count: games with 0 / 1 / 2 official bets; NO_SELECTION analogues if inferable

**Output:** “Policy as executed” appendix + any weeks where policy could not run (missing odds, missing card). **No policy change in this postmortem.**

### 5.9 Data / ops reliability

Primary sources: Nov 30 catchup pack + Phase A design in `OPERATIONS_RECURRENCE_PREVENTION.md`.

Required topics:

- Active-week stuck at 10 (2026-11-03 → 2026-11-30) and consequence (missed W11–13 prospective research; W12 grade debt; W14 slate late restore)
- Green scheduled T−30 ≠ healthy active week
- `workflow_dispatch` / `GH_TOKEN` Actions R/W dependency
- Independent ACCEPT discipline (PREVIEW → review → COMMIT → verify)
- Float8 shadow verify incident (PRs #287/#288) — ops/tooling, not model skill
- Score/stats/grade closeout lag vs kickoff
- Provider/market freshness (`stale_market`) and roster `team_feature_vector_unavailable`

**Deliverable:** ops incident timeline + recommended Phase A readiness audit ship status (plan only if not yet implemented).

### 5.10 Challengers on comparable populations

Challengers (research-only): `core_v1_shadow_baseline_v1`, `candidate_b_elo_prior_v1`, `candidate_b_roster_prior_v1`, and any other Generic allowlisted cohorts with genuine prospective captures. Hybrid remains SHADOW/HELD — report separately if needed; do not promote.

**Comparable population rules:**

1. Same season/week Game ID set intersection where **all** compared models have `AVAILABLE` predictions (or explicitly report AVAILABILITY-adjusted metrics).
2. Same evaluation protocol: `CORE_EVAL_V1` read-only (flat $100 / −110 research ROI).
3. Same closing definition when CLV is compared (Generic T−30 only).
4. Exclude integrity-held W10 Elo/roster from challenger leaderboards unless a separately authorized Core-only eval is run.
5. Do **not** compare a model’s week-8 shadow week to Official Card (Official Card missing that week).
6. Do **not** mix Hybrid Snapshot tables with Generic Shadow tables in one denominator without an explicit dual-ledger note.
7. Small-n weeks (e.g. W14 championship slate) get a **separate** table — never averaged silently into regular-season skill claims.

**Outputs:** side-by-side ATS / research ROI / CLV coverage on intersecting AVAILABLE selections only; plus a coverage matrix of which weeks each challenger can legally enter.

---

## 6. Work sequence (after trigger)

| Step | Work | Output |
|---:|---|---|
| 0 | Refresh SELECT baseline (settled + open = 0) at main SHA noted in receipt | `artifacts/` or report appendix fingerprint |
| 1 | Official ledger chapters §5.1–5.8 | Draft postmortem §A |
| 2 | Ops reliability §5.9 | Draft §B |
| 3 | Challenger comparable-pop §5.10 | Draft §C |
| 4 | Missing-evidence register (§4) cross-check | Front-matter flags |
| 5 | Independent review of draft | ACCEPT / revise |
| 6 | Publish final report to Project `docs/` + repo `docs/`; PR if repo | Merged only after independent ACCEPT |

No step may unlock holdouts, retune Core V1, or write production bets/shadows.

---

## 7. Deliverables

| Artifact | Location |
|---|---|
| This plan | Project store `docs/2026-SEASON-POSTMORTEM-PLAN.md` + repo `docs/2026-SEASON-POSTMORTEM-PLAN.md` |
| Final postmortem (later) | `docs/2026-SEASON-POSTMORTEM.md` (name locked at publish time) |
| Optional SELECT/CSV fingerprints | `artifacts/season-postmortem-2026/` (repo) or Project `artifacts/` — read-only exports only |
| Ops follow-ups | Link Phase A readiness audit; do not bury inside model chapters |

---

## 8. Acceptance criteria for this plan merge

Independent reviewer confirms:

1. Plan is **plan-only** (no retune, no holdout access, no backfill).
2. Missing Official Card weeks **2, 3, 8, 11, 13** are explicit.
3. Missing prospective research (esp. W11–13; W10 integrity-held; uneven challenger coverage) is explicit.
4. Settled baseline **823 / $82300 / −$10548.02 / −12.82%** is cited as of main `d47332ab30db11d86cd2a582110b3bd6c8a2a6f7` / Nov 30 inventory.
5. Challenger comparisons require **comparable populations**.
6. Execution waits on remaining eligible (W14+) settlement.

---

## 9. Vercel expectation (this plan PR)

Paths: `docs/2026-SEASON-POSTMORTEM-PLAN.md` only (plus identical Project-store copy outside the repo).

`docs/**` is on the Initial Gridiron Edge safe-skip allowlist → **Vercel expected: SKIP** if the PR touches only that path. If any non-allowlisted path is added, fail open to **BUILD**.

---

## 10. References

- `/cursor/stores/self/docs/NOV30_FINAL_REPORT.md`
- `/cursor/stores/self/docs/execution-20261130-catchup/PROSPECTIVE_EVIDENCE_GAP_AUDIT.md`
- `/cursor/stores/self/docs/execution-20261130-catchup/OPERATIONS_RECURRENCE_PREVENTION.md`
- `/cursor/stores/self/docs/execution-20261130-catchup/CURRENT_STATE_AUDIT.md`
- Repo: `research/generic-shadow/GENERIC_SHADOW_CORE_EVAL_V1_READONLY_CONTRACT.md`
- Repo: `docs/SHADOW_MODEL_CAPTURE_V1.md`, `SEASON_STATUS.md` (operator doc may be stale; prefer SELECT + catchup receipts)
