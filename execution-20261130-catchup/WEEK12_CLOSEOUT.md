# WEEK 12 CLOSEOUT — 2026-11-30

## Pre-state
66 games, 0 scores, 0 TeamGameStat, **113** ungraded `official_flat_100` bets / stake **11300**.

## Executed (guarded workflows + independent acceptance)

| Step | PREVIEW run | Independent | COMMIT run | Confirmation | COMMIT conclusion |
|---|---|---|---|---|---|
| Scores | `46512129846` | ACCEPT | `46513177103` | `WRITE_2026_WEEK_12_SCORES` | success @ main `3f2d9e5` |
| TeamGameStat | `46514026870` (fresh after scores) | ACCEPT | `46514780594` | `WRITE_2026_WEEK_12_TEAM_GAME_STATS` | success @ main `3f2d9e5` |
| Grade official | `46515034754` | ACCEPT | `46515568454` | `GRADE_2026_WEEK_12_OFFICIAL` | success @ main `3f2d9e5` |

## Post-state (SELECT re-verify 2026-11-30)
- Games: **66/66** with scores
- TeamGameStat: **132/132** with `epa_off` (0 missing / 0 provider exceptions observed)
- Official bets: **113 graded / 0 ungraded**, stake **11300** intact (IDs/prices/stakes preserved)

## Settlement metrics (`official_flat_100`)

| Result | N | Stake | P&L |
|---|---:|---:|---:|
| win | 66 | 6600 | +4011.7477 |
| loss | 45 | 4500 | −4500.0000 |
| push | 2 | 200 | 0 |
| void | 0 | 0 | 0 |
| **Total** | **113** | **11300** | **−488.2523** |

- Win rate (excl. push/void): **66 / 111 = 59.46%**
- ROI (P&L / stake): **−4.32%**
