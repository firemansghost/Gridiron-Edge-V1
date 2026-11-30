# PROSPECTIVE EVIDENCE GAP AUDIT — Weeks 10–13 (2026)

**Method:** Guarded workflow COMMIT/PREVIEW trail + downloaded PREVIEW artifacts. No DB SELECT (blocked). No retrospective manufacture.

## Classification key

- **Genuine prospective:** production COMMIT of card/odds/shadow **before** first kickoff of that week’s slate  
- **Missing:** authorized path never COMMITed  
- **Integrity-held:** captured but disposition forbids use/recapture  
- **Retrospective risk:** any post-kickoff “catch-up” card/shadow — **forbidden** by brief

## Week 10

| Track | Classification | Evidence |
|---|---|---|
| Schedules / scores / stats / grade | Closed via COMMIT trail | Scores COMMIT `42843557430`; stats `43109187645`; grade `43188668164`; ratings through 10 `43112404877` |
| Official Core card | Prospective COMMIT present | Card COMMIT `41457538226` (2026-11-02) |
| Live odds | Prospective COMMIT present | Multiple W10 odds COMMITs 2026-11-02 |
| Generic shadow Core | Integrity disposition: Core-only eval path authorized; do not reopen cohorts | `GENERIC_SHADOW_W10_INTEGRITY_DISPOSITION_20261103.json` |
| Elo / roster shadow | **Integrity-held** | Same disposition; **do not recapture / repair-in-place** |

## Week 11

| Track | Classification | Evidence |
|---|---|---|
| Official Core card | **Missing** (no COMMIT after W10) | Card runs are PREVIEW only (`43316208906`, `43352494771`) |
| Live odds | **Missing** COMMIT in sampled window | PREVIEW only after W10 |
| Scores / stats | **Unclear provenance** | Ratings PREVIEW 2026-11-16 saw finals through week 11; no W11 scores/stats COMMIT in sampled trail — SELECT required |
| Grade | N/A if 0 official bets | Baseline claimed 0 official bets — consistent with no card COMMIT |
| Generic / research shadow | **Missing** prospective | Active week stuck at 10; T-30 still targeting week 10 |

## Week 12

| Track | Classification | Evidence |
|---|---|---|
| Schedules in DB | Present per PREVIEW `existingDbRowCount=66` | Run `43899396965` |
| Official Core card | **Persisted bets exist** (113 ungraded) though sampled workflow trail lacked a post-PREVIEW COMMIT id | SELECT 2026-11-30; earlier PREVIEW `44153121154` showed planned 113 / existing 0 — write occurred afterward or via unsampled path |
| “113 ungraded bets” | **Confirmed** | Fresh SELECT: 113 ungraded / stake 11300 — preserve; grade after scores (do not rewrite card) |
| Scores / stats / grade | **Missing** | No W12 COMMIT in scores/stats/grade workflows |
| Shadow / T-30 | **Missing** prospective | Active week still 10 |

**Policy:** Do **not** manufacture a retrospective W12 official card after kickoffs (W12 earliest kickoff in PREVIEW was `2026-11-17T23:00:00.000Z` — already past as of 2026-11-30).

## Week 13

| Track | Classification | Evidence |
|---|---|---|
| Schedules | **Unverified** | No W13 schedule PREVIEW/COMMIT in recent trail; baseline claimed 65 games |
| Official card | **Must remain absent** | Brief: no official card for W13 closeout |
| Scores / stats | **Missing** (closeout Phase 3) | No COMMIT found |
| Research shadow | **Must not backfill retrospectively** | Brief forbids |

## Week 14+ (prospective window)

Still recoverable if schedules/odds/card land **before** 2026-12-04 kickoffs. This is the only remaining near-term prospective slate before championship weekend.

## Authorized eval gap (W10)

Only missing authorized eval under W10 Core-only disposition should be pursued later — **not** Elo/roster repair. Out of band for catchup COMMITs unless separately authorized.
