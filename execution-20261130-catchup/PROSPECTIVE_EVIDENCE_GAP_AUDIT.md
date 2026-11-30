# PROSPECTIVE EVIDENCE GAP AUDIT — Weeks 10–14 (2026-11-30 closeout)

**Method:** Guarded workflow trail + SELECT verification. No retrospective manufacture. No W10 Elo/roster rewrite.

## Classification key
- **Genuine prospective:** card/odds/shadow COMMIT before first kickoff of that week’s slate
- **Missing:** authorized path never COMMITed (do not backfill after kickoff)
- **Integrity-held:** captured but disposition forbids use/recapture
- **Closeout-only:** scores/stats/grade after kickoffs (operational, not prospective evidence)

## Week 10
| Track | Classification |
|---|---|
| Official card / odds / schedules / scores / grade | Genuine prospective + closed |
| Core shadow | Integrity disposition: Core-only eval path; do not reopen |
| Elo / roster shadow | **Integrity-held** — immutable; no repair-in-place |
| Core-only eval | Authorized eval gap may remain — out of band unless separately authorized |

## Week 11
| Track | Classification |
|---|---|
| Official card | **Missing** (0 official bets; PREVIEW-only trail) |
| Live odds COMMIT | **Missing** in sampled trail |
| Scores / stats | Present in DB (provenance historically unclear; not reopened) |
| Shadow / T-30 | **Missing** prospective (active week was stuck at 10) |

**Policy:** Do not manufacture retrospective W11 card/shadow after kickoffs.

## Week 12
| Track | Classification |
|---|---|
| Official card | Genuine prospective bets persisted (113 / $11300); graded 2026-11-30 closeout |
| Scores / TeamGameStat / grade | **Closeout-only** COMMITs 2026-11-30 (after kickoffs) |
| Shadow / T-30 | **Missing** prospective |

Settlement (closeout): W66 / L45 / P2 / V0; win rate 59.46%; P&L −488.25; ROI −4.32%.

## Week 13
| Track | Classification |
|---|---|
| Official card | **Must remain absent** (brief) |
| Schedules | Present (69 games after schedule fill) |
| Scores / TeamGameStat | **Closeout-only** COMMITs 2026-11-30 |
| Shadow | **Must not backfill retrospectively** |

## Week 14 (championships) — prospective restored 2026-11-30
| Track | Classification |
|---|---|
| Schedules | Prospective COMMIT `46512734096` (10 FBS) |
| Live odds | Prospective + refresh COMMITs |
| Official Core card | Prospective COMMIT `46519317517` (19 bets / $1900 ungraded) |
| Core shadow | Prospective COMMIT `46530913414` — 10/10 AVAILABLE |
| Roster shadow | Prospective COMMIT `46532312108` — 6 AVAILABLE / 4 `team_feature_vector_unavailable` / 1 NO_SELECTION |
| Elo shadow | Prospective COMMIT `46532454037` — 10/10 AVAILABLE |
| Active week | Rollover 10→14 prepared (separate PR); Stage C/D windows start 2026-12-04 16:15 CT |

## Market coverage notes
- W14 official card + shadow captures used OddsAPI FanDuel coherent spreads; refresh required before shadow to avoid `stale_market` (>1800s).
- Roster UNAVAILABLE×4 = `team_feature_vector_unavailable` only (legitimate).

## Explicit non-actions
- No reconstructed W11/W12/W13 shadow cohorts
- No W10 Elo/roster mutation
- No post-kickoff closing backfill
