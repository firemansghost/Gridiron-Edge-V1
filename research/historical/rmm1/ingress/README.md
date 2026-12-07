# RMM1 authenticated fit-free ingress (synthetic qualification)

Additive authenticated binding + single-use lease around the **unchanged** fold kernel (`b5ffa929…`). This package qualifies synthetic ingress only. It does **not** authorize real raw-f14 processing, targets, estimator fits, or sealed 2025 reads.

## What it adds

- Exact lease document with `maxAuthorizedRawReads=1`, no auto-retries.
- Authenticated buffer: one open, verify size/SHA, consume **the same** byte buffer (no hash-then-reopen race).
- Unauthorized / fail / block permanently stops or consumes the lease.
- Closed file / network / import runner boundaries and exclusive fresh output roots.
- Complete ledgers: source/read, population, support/route, matrix digests, refusal/blocked, budget (0/66 research, 0/4 synthetic).
- Synthetic positive + refusal tests; real execution remains package-gated.

## Run (fictional only)

```text
python -I -S -B scripts/research/rmm1/ingress/run_synthetic_ingress.py local-ingress-01
```

Use a fresh label. Requires CPython 3.13.7 isolated (`-I -S -B`).

## Hard stops

- Frozen RMM1 contract / SOURCE_SPECIFICATION / ADOPTION_RECORD are not amended.
- Accepted raw-f14 `8abe972f…` (19168570 bytes) is **not** opened.
- Real mode lease documents cannot set `real_execution_authorized=true` in this package.
- Separate coordinator execution ACCEPT is required before any real raw processing / matrix qualification on live bytes.
- No #308 / FETCH / postmortem work is included.
