# W14 Shadow COMMIT float8 verify fix

## Failure
- Core COMMIT `46528501748` → `stored_planned_field_mismatch:modelValue`
- Rolled back; `insertedPredictionCount=0`; leftover runs for run id = 0
- Markets were fresh; counts 10/10 AVAILABLE; confirmation valid

## Root cause
PostgreSQL float8 round-trip via `jsonb_populate_recordset` → Float column → `row_to_json` changes IEEE display for some values (e.g. `17.85776555206062` → `17.8577655520606`). Strict `canonicalJsonString` equality on scalar Float columns rejects machine-precision drift. JSON payload columns were already exact-text safe.

## Fix
`apps/jobs/src/shadow-model-exact-json-persistence.ts`: number↔number compares use `float8RoundTripEqual` (same `Number.EPSILON * 16 * scale` gate as team-game-stats). Independent ACCEPT: `bc-9fa7ba65-d2c6-564d-bcc3-9d84ff435b42`.

## Not changed
Core math, official card policies, sealed holdouts, sources/, W10 cohorts.
