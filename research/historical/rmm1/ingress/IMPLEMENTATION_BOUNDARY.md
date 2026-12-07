# Fit-free ingress implementation boundary

Base: `71b619fe6622b9eb794f9ce6d3e3f892a63ee89f`. Design accept: store docs `RMM1_FITFREE_INGRESS_PROPOSAL_20261207.md`.

## Implemented now

Authenticated synthetic qualification only:

1. Lease validation with single authorized raw-read attempt.
2. Verify+consume same authenticated byte buffer (memory or path-once).
3. Exact identity / population / schema / order validation via unchanged `fold_kernel.ingest`.
4. Immutable in-memory projection + `prepare_experiment` (predictor-only).
5. Exclusive fresh output root; closed runner boundaries.
6. Complete ledgers; synthetic positive + refusal tests.

## Not implemented / not authorized

- Real raw-f14 open of `8abe972f…` / 19168570 bytes.
- Target reads, estimator fits, threshold search, promotion.
- Sealed 2025 / Final Holdout clearing.
- Archive ZIP reopen / provider / DB / network.
- Fabricated HFA fallback numerics (status `HFA_FALLBACK_UNSEEN_STATE` only).
- Amendment of freeze members `850a7371…` / `4167ce0f…`.

## Lease refine (operative)

| Rule | Behavior |
|---|---|
| Bound | `maxAuthorizedRawReads=1` |
| Buffer | Hash and parse the same in-memory bytes; path API reads once, never reopens |
| Fail/block | Lease → `STOPPED` (or `CONSUMED` after successful single use) |
| Retries | None; new lease required |

## Scientific pins (unchanged)

2236 games (734/750/752); matrix widths 141/101/11; budgets 66+4 unspent; 2025 sealed; predictions `NOT_RUN`; estimator fits 0.
