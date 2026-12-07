# RMM1 authenticated fit-free ingress (boundary qualification)

Additive authenticated binding + durable single-use lease around the **unchanged** fold kernel (`b5ffa929…`). This package qualifies **synthetic boundary** behavior only (A–G). It does **not** authorize publication merge or real raw-f14 execution.

## Run (fictional only)

```text
python -I -S -B scripts/research/rmm1/ingress/run_synthetic_ingress.py local-ingress-ag-01
```

Requires CPython 3.13.7 isolated (`-I -S -B`).

## Authorization layers

| Layer | Status |
|---|---|
| Synthetic boundary qualification | This package / CI |
| Publication / merge | Separate |
| Real raw execution | Separate coordinator ACCEPT + context manifest + durable lease |

## Hard stops

- No real raw open; Windows entry is disabled.
- Accepted context diagnostic bytes are **missing** in-repo — recovery required before real.
- Fold kernel / freeze members not amended.
