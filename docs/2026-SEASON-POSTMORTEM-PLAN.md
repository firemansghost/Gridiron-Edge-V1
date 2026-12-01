# 2026 Season Postmortem Plan

**Status:** PLAN ONLY — do not execute analysis until remaining eligible games settle  
**Operator timezone:** America/Chicago  
**Authored:** 2026-11-30 evening CT  
**Revised:** 2026-11-30 evening CT (Priority 6 methodology)  
**Repo baseline at first draft:** `d47332ab30db11d86cd2a582110b3bd6c8a2a6f7`  
**Main observed at Priority 6 revise:** `44a07beefcce1931219ae7031cca2ab360c7d8ec` (refresh live at execution)  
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
| Pre-registration | Freeze populations, primary metrics, and bin edges **before** execution (§5.0). Anything decided after seeing outcomes is labeled **exploratory**. |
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

### 5.0 Methodology freeze (Priority 6) — do before any outcome tables

Lock the following in a short “pre-execution freeze receipt” (date, main SHA, SELECT fingerprint) **before** computing any 2026 outcome summaries beyond the already-published settled baseline in §3:

| Freeze item | Rule |
|---|---|
| Populations | Official settled card-weeks; full-game Core V1 universe (§5.1b); challenger comparable intersections (§5.10). Missing weeks stay empty. |
| Primary metrics | Settled stake/P&L/ROI; ATS W/(W+L); ML W/(W+L); correct EV (§5.4); CLV with provenance class (§5.7); research flat −110 ROI under `CORE_EVAL_V1`. |
| Bin edges | Absolute-edge bins: `[0,1), [1,2), [2,3), [3,5), [5,∞)` pts. ML American-price bins: `(−∞,−200], (−200,−150], (−150,−120], (−120,−110], (−110,−100), [+100,+150), [+150,+200), [+200,+∞)`. Do not re-cut after seeing results. |
| Ledger streams | Keep **three distinct** streams forever: (A) Official **spread** realized P&L, (B) Official **moneyline** realized P&L, (C) Research flat **−110** shadow ROI. Never pool into one “overall edge” number. |
| Exploratory label | Any metric, bin, filter, or join invented after freeze → mark **exploratory** in the report; cannot drive promotion/retune claims. |

### 5.0a Uncertainty, dependence, multiple comparisons

Required in every primary table / chart:

- **n** (bets or games), and for rates also W+L denominator.
- Prefer **game-clustered** uncertainty (same `game_id` / slate week) over bet-iid standard errors. Same-game **spread and ML are not independent** — never treat 823 bets as 823 independent trials; report unique-game counts alongside bet counts.
- When many bins/slices are shown, state that slice ranks are descriptive; do not claim “significant” without a pre-declared contrast and multiplicity plan. Default: **no p-hacking** — exploratory slices stay unlabeled as confirmatory.
- Small-n bins (e.g. n < 30 graded decisions, or championship W14) get a separate table and no pooled skill claim.

### 5.1 Core V1 accuracy — selected betting subset (ATS)

**Population A (selected):** Settled `official_flat_100` **spread** bets only. Report ML in §5.2–5.3 / stream B.

**Metrics:**

- W / L / P counts; win rate = W / (W+L)
- Mean / median cover margin (side margin + price) where reconstructible from final scores + bet line
- By week; cumulative drawdown of flat-$100 P&L (stream A only)
- Against a null of −110 vig (break-even ~52.4% ATS) — descriptive only for **spread** stream; do not apply this null to ML stream B

**Do not:** retune HFA, rating blend, or edge floor from these residuals.

### 5.1b Full-game accuracy vs selected betting subset

**Population B (full-game):** All gradeable FBS games in Official Card weeks (and, separately labeled, weeks with ratings but **no** Official Card) where Core V1 could produce a model spread vs market — **including NO_SELECTION / below-floor games**.

Report side-by-side:

| Frame | Question answered |
|---|---|
| Full-game | “How accurate is Core V1 as a margin/cover model?” |
| Selected subset (§5.1) | “How did the Official Card selection policy perform as a book?” |

Rules:

- Selection-policy ROI must **not** be presented as model skill without the full-game companion.
- Full-game metrics use model-vs-market cover (or predicted margin error), not only bet P&L.
- Weeks without Official Cards may appear in full-game diagnostics if ratings+markets exist, but must be labeled **non-ledger** and never mixed into stream A/B stake totals.
- No reconstruction of missing cards to “complete” Population A.

### 5.2 Spread / moneyline calibration

**Keep streams distinct** — never one pooled calibration plot.

**Spread (stream A / full-game where applicable):**

- Reliability-style bins of model-implied **cover** probability vs observed cover rate using **frozen** absolute-edge bins (§5.0)
- Calibration slope / intercept of predicted margin vs actual margin — **report only**; no refit

**Moneyline (stream B):**

- Separate calibration of model (or price-implied) **win** probability vs observed win rate
- Price-bucket reliability using **frozen** American-price bins (§5.0)

**Rule:** Never pool spread and ML into one calibration chart. Dual panels only, with separate n and clustered uncertainty.

### 5.3 Market type

Required breakdown table for settled official (streams A and B separate rows; no blended ROI as a headline):

| Slice | n | unique games | stake | P&L | ROI | win rate | stream |
|---|---:|---:|---:|---:|---:|---:|---|
| spread | | | | | | | A |
| moneyline | | | | | | | B |
| total (expect 0) | | | | | | | — |
| research flat −110 (challengers) | | | | | | | C — separate chapter |

Call out that 2026 Official Card is spread+ML only; totals are out of scope for production claims. Same-game spread+ML pairs: report paired counts; dependence noted per §5.0a.

### 5.4 Price / correct EV

**Forbidden:** “EV ≈ edge × stake” (or |edge| × stake) as expected value. That is a **fake EV** and must not appear as a primary metric.

**Correct EV (per bet, then sum):**

Use model probability of the **priced outcome**, payout odds, and push probability when applicable:

**Spread (typical −110):**

```
EV = p_cover * win_payout + p_push * 0 + p_lose * (−stake)
```

where `win_payout` is the cash profit on a win at the taken price (e.g. +90.90 on $100 at −110), and `p_cover + p_push + p_lose = 1` under the model (or a stated push model). If push probability is not modeled, state the assumption explicitly (e.g. push≈0 for half-point lines) and keep it in the freeze receipt.

**Moneyline:**

```
EV = p_win * win_payout + (1 − p_win) * (−stake)
```

with `win_payout` from the **taken American price** (not a forced −110).

Also report:

- Distribution of taken American prices (ML) and spread prices (−110 assumed vs actual if stored)
- Realized ROI by **frozen** price bucket (stream B) / edge bucket (stream A)
- Sum of correct EV vs realized P&L by bucket — descriptive calibration of EV, **no** new staking function

Stream C research comparisons continue to use flat **−110** research ROI only (`CORE_EVAL_V1`) and must not reuse official ML prices.

### 5.5 Favorite / underdog

Define from **market** at bet time (not model):

- Spread: favorite = side laying points; dog = receiving
- ML: favorite = negative American; dog = positive

Report W–L–P, ROI, CLV (with provenance class) for fav vs dog **within each stream**. Flag small-n buckets. Do not merge spread-fav and ML-fav into one fav ledger without a dual-stream note.

### 5.6 Edge / confidence

- Reconstruct absolute edge from persisted model vs market fields used by the Official Card writer (same definitions as card COMMIT — do not invent a new edge).
- Bin by |edge| using **frozen** edges (§5.0); report ROI and ATS rate per bin (stream A).
- If `edgeConfidence` / matchup confidence exists on related outputs for the same game IDs, join carefully and mark join incompleteness; post-freeze joins → **exploratory**.
- Confidence tiers are **diagnostic**; do not promote a new Super-Tier from 2026 alone.

### 5.7 CLV — stored ledger vs certified closing provenance

Treat CLV as two **different** evidence classes. Never present them as one “valid CLV” number.

| Class | Source | What it is | Allowed use |
|---|---|---|---|
| **Stored ledger CLV** | `bets.clv` / `close_price` filled by grading / close-price selection rules | Operational field on Official Card rows | Descriptive bookkeeping; coverage = non-null rate |
| **Certified closing CLV** | Generic T−30 (or other contract-frozen) closing snapshot with `AVAILABLE` status + `CORE_EVAL_V1` semantics | Prospectively captured close with known definition/hash | Research CLV claims; challenger CLV |

Rules:

- “Valid CLV” in headlines must name the class. Default: report **both** coverage rates.
- Stored ledger CLV is **not** automatically certified closing provenance — document close-price selection assumptions; do **not** backfill from providers to “fix” nulls.
- Certified closing: UNAVAILABLE / missing rows stay missing — **never reconstruct** after kickoff.
- Official stream A/B may show stored ledger CLV; stream C challenger CLV uses certified Generic closes only.
- If stored and certified disagree on the same game, report the disagreement count; do not silently prefer one.

### 5.8 Selection policy

Document what the Official Card actually selected in 2026:

- Edge floor / NO_SELECTION behavior (Core V1 policy as frozen at card write time)
- Coherent book / freshness gates (OddsAPI FanDuel pair, ≤1800s, etc.)
- Spread vs ML pairing rules on the same game (dependence → §5.0a / §5.1b)
- Count: games with 0 / 1 / 2 official bets; NO_SELECTION analogues if inferable

**Output:** “Policy as executed” appendix + any weeks where policy could not run (missing odds, missing card). **No policy change in this postmortem.**

### 5.9 Data / ops reliability

Primary sources: Nov 30 catchup pack + Phase A design in `OPERATIONS_RECURRENCE_PREVENTION.md` (and Phase A audit if merged).

Required topics:

- Active-week stuck at 10 (2026-11-03 → 2026-11-30) and consequence (missed W11–13 prospective research; W12 grade debt; W14 slate late restore)
- Green scheduled T−30 ≠ healthy active week
- `workflow_dispatch` / `GH_TOKEN` Actions R/W dependency
- Independent ACCEPT discipline (PREVIEW → review → COMMIT → verify)
- Float8 shadow verify incident (PRs #287/#288) — ops/tooling, not model skill
- Score/stats/grade closeout lag vs kickoff
- Provider/market freshness (`stale_market`) and roster `team_feature_vector_unavailable`
- Closing provenance gaps (stored ledger vs certified T−30 coverage)

**Deliverable:** ops incident timeline + Phase A readiness audit status.

### 5.10 Challengers on comparable populations

Challengers (research-only): `core_v1_shadow_baseline_v1`, `candidate_b_elo_prior_v1`, `candidate_b_roster_prior_v1`, and any other Generic allowlisted cohorts with genuine prospective captures. Hybrid remains SHADOW/HELD — report separately if needed; do not promote.

**Comparable population rules:**

1. Same season/week Game ID set intersection where **all** compared models have `AVAILABLE` predictions (or explicitly report AVAILABILITY-adjusted metrics).
2. Same evaluation protocol: `CORE_EVAL_V1` read-only (**stream C**: flat $100 / **−110** research ROI — distinct from official ML prices).
3. Same **certified** closing definition when CLV is compared (Generic T−30 only).
4. Exclude integrity-held W10 Elo/roster from challenger leaderboards unless a separately authorized Core-only eval is run.
5. Do **not** compare a model’s week-8 shadow week to Official Card (Official Card missing that week).
6. Do **not** mix Hybrid Snapshot tables with Generic Shadow tables in one denominator without an explicit dual-ledger note.
7. Small-n weeks (e.g. W14 championship slate) get a **separate** table — never averaged silently into regular-season skill claims.
8. Freeze the comparable-pop week/model matrix in the pre-execution receipt (§5.0); late additions → exploratory.

**Outputs:** side-by-side ATS / research ROI / certified CLV coverage on intersecting AVAILABLE selections only; plus a coverage matrix of which weeks each challenger can legally enter.

---

## 6. Work sequence (after trigger)

| Step | Work | Output |
|---:|---|---|
| 0 | Refresh SELECT baseline (settled + open = 0) at live main SHA | Fingerprint appendix |
| 0b | Write pre-execution freeze receipt (§5.0) — populations, metrics, bins, streams | Freeze receipt (immutable for primary claims) |
| 1 | Official streams A/B + full-game §5.1–5.8 | Draft postmortem §A |
| 2 | Ops reliability §5.9 | Draft §B |
| 3 | Challenger stream C comparable-pop §5.10 | Draft §C |
| 4 | Missing-evidence register (§4) + CLV provenance coverage | Front-matter flags |
| 5 | Label any post-freeze cuts **exploratory** | Draft hygiene pass |
| 6 | Independent review of draft | ACCEPT / revise |
| 7 | Publish final report to Project `docs/` + repo `docs/`; PR if repo | Merged only after independent ACCEPT |

No step may unlock holdouts, retune Core V1, or write production bets/shadows.

---

## 7. Deliverables

| Artifact | Location |
|---|---|
| This plan | Project store `docs/2026-SEASON-POSTMORTEM-PLAN.md` + repo `docs/2026-SEASON-POSTMORTEM-PLAN.md` |
| Pre-execution freeze receipt (later) | Alongside final postmortem or `artifacts/season-postmortem-2026/` |
| Final postmortem (later) | `docs/2026-SEASON-POSTMORTEM.md` (name locked at publish time) |
| Optional SELECT/CSV fingerprints | `artifacts/season-postmortem-2026/` (repo) or Project `artifacts/` — read-only exports only |
| Ops follow-ups | Link Phase A readiness audit; do not bury inside model chapters |

---

## 8. Acceptance criteria for this plan merge

Independent reviewer confirms:

1. Plan is **plan-only** (no retune, no holdout access, no backfill / reconstruct).
2. Missing Official Card weeks **2, 3, 8, 11, 13** are explicit.
3. Missing prospective research (esp. W11–13; W10 integrity-held; uneven challenger coverage) is explicit.
4. Settled baseline **823 / $82300 / −$10548.02 / −12.82%** is cited (Nov 30 inventory; refresh SHA at execution).
5. Challenger comparisons require **comparable populations**.
6. Execution waits on remaining eligible (W14+) settlement.
7. **Priority 6 methodology present:**
   - Stored ledger CLV vs **certified** closing provenance are distinct (§5.7)
   - Correct EV formula; **no** edge×stake fake EV (§5.4)
   - Uncertainty / n / clustering / multiple comparisons; same-game spread/ML not independent (§5.0a)
   - Full-game accuracy vs selected betting subset (§5.1b)
   - Populations / metrics / bins frozen before execution; exploratory labeled (§5.0)
   - Spread / ML / research flat −110 kept as **distinct streams** (§5.0, §5.3)

---

## 9. Vercel expectation (this plan PR)

Paths: `docs/2026-SEASON-POSTMORTEM-PLAN.md` only (plus identical Project-store copy outside the repo).

`docs/**` is on the Initial Gridiron Edge safe-skip allowlist → **Vercel expected: SKIP** if the PR touches only that path. If the ignore-build path fails open or Preview still builds, treat as fail-open **BUILD** — do not broaden allowlists here. If any non-allowlisted path is added, fail open to **BUILD**.

---

## 10. References

- `/cursor/stores/self/docs/NOV30_FINAL_REPORT.md`
- `/cursor/stores/self/docs/execution-20261130-catchup/PROSPECTIVE_EVIDENCE_GAP_AUDIT.md`
- `/cursor/stores/self/docs/execution-20261130-catchup/OPERATIONS_RECURRENCE_PREVENTION.md`
- `/cursor/stores/self/docs/execution-20261130-catchup/CURRENT_STATE_AUDIT.md`
- `/cursor/stores/self/internal/gridiron-priority-continue-20261130.md`
- Repo: `research/generic-shadow/GENERIC_SHADOW_CORE_EVAL_V1_READONLY_CONTRACT.md`
- Repo: `docs/SHADOW_MODEL_CAPTURE_V1.md`, `SEASON_STATUS.md` (operator doc may be stale; prefer SELECT + catchup receipts)
