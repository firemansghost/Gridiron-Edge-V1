# Post-merge hardened audit validation — run 46560945409

**Main tip:** `939b62567aee942bdb371cbdec72b4cdb605e014` (#297 merged)  
**Workflow:** `audit-season-readiness-2026-manual.yml`  
**Run:** https://github.com/firemansghost/Gridiron-Edge-V1/actions/runs/46560945409  
**asOf:** `2026-12-01T02:26:10.676Z` = **2026-11-30 20:26:10 CST** (`asOfSource=wall_clock`)  
**Compare-to baseline:** run [46553060733](https://github.com/firemansghost/Gridiron-Edge-V1/actions/runs/46553060733) (v1 pre-harden)

## Bobby criteria

| Criterion | Result | Evidence |
|---|---|---|
| No false Stage D MISSED | **PASS** | Baseline MISSED 69/69 W13 FBS → hardened `stage_c_no_candidates` + `stage_d_no_candidates` **PASS** (shadow-scoped; W14 Stage C not open yet; no premature C/D claim) |
| W11–13 gaps preserved | **PASS** | W11/W13 `officialBets=0` classified `official_card_gap`; W12 **113** official bets present (card existed) |
| Pending vs missing vs unavailable | **PASS** | Roster shadow WARN `partial_availability` available=6 unavailable=4 (not fake FAIL); W14 19 ungraded official = pending (unscored), not ungraded-on-scored FAIL |
| UNVERIFIED not fake PASS | **PASS** | sha_mismatch, green_noop, ratings_lifecycle_receipt_missing remain **UNVERIFIED** |
| No mutations | **PASS** | `mutationsInvoked=false`, `providerCalls=0` |
| Actionable low-noise | **PASS** | Loudest **WARN** (official_card_gap + roster partial). Pre-deadline market age → PASS (not WARN). No MISSED/FAIL |

## Summary delta

| | Baseline 46553060733 | Hardened 46560945409 |
|---|---|---|
| version | 1 | 2 |
| loudest | MISSED | WARN |
| FAIL | 0 | 0 |
| MISSED | 1 | 0 |
| WARN | 1 (stale markets) | 2 (card gaps, roster partial) |
| Active week | 14 PASS | 14 PASS |
| Mutations | false | false |

## Independent JSON/MD check
- JSON `summary.loudest=WARN`, 18 findings, `asOfSource=wall_clock`
- MD contains `asOfSource: **wall_clock**`, `mutationsInvoked: false`, no `### MISSED` headings

Store copies: `/cursor/stores/self/docs/season-readiness-hardened-run46560945409.{json,md}`
