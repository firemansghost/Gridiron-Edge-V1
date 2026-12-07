# Isolated exact-binary float8 verify — development receipt

**Branch:** `cursor/shadow-float8-binary-verify-7899`  
**Status:** **DRAFT — conditional ACCEPT gaps closed against main `0fa44f26…` (2026-12-07). STOP before merge; separate merge ACCEPT required.**  
**Does not authorize:** production deploy, tolerance widen, cohort mutate/recapture, W10 disposition edits.

## What changed

`apps/jobs/src/shadow-model-exact-json-persistence.ts`:

- Float allowlist: `selectedMarketLineValue`, `canonicalMarketValue`, `modelValue`, `edgeValue`, `absEdgeValue`, `predictionPickValue`
- Verify reads `encode(float8send(col),'hex')` and compares to `Buffer.writeDoubleBE(planned)` hex
- Non-float fields: exact `Object.is` / `canonicalJsonString` (no ε)
- `float8RoundTripEqual` in this module is now exact-only deprecated shim (team-game-stats 16× gate untouched)
- **Signed-zero policy:** fail-closed reject `Object.is(v,-0)` before INSERT (`planned_float8_signed_zero_unsupported`) — `JSON.stringify`/`jsonb_populate_recordset` cannot preserve −0 bits; no silent normalize
- Nonfinite planned floats rejected before INSERT (`planned_float8_nonfinite`) — transport would otherwise emit JSON null
- `assertPlannedFloat8Hex` distinguishes missing/undefined stored hex from SQL NULL (`stored_planned_float8_missing_evidence`)

## Tests run

```
npx jest apps/jobs/__tests__/shadow-model-exact-json-persistence.test.ts --runInBand
# 9 passed — allowlist, null/±0/ULP, missing evidence, transport reject, int/hash exact
```

Prisma/PG integration via `createPrismaPersistence` txn (loopback only):

```
npx tsx apps/jobs/integration/shadow-model-exact-json.integration.ts
# exact float8 bits; +0/NULL/W14 boundaries; −0 + nonfinite fail-closed rollback;
# scalar + 1-ULP + payload/provenance/manifest rollback; zero official-card rows
```

CI workflow `check-shadow-model-exact-json.yml` now runs both `unit` and `isolated-postgres` jobs.

## SELECT-only W14 scalar evidence (prod read, no writes)

Pinned samples where audit known planned IEEE bits match live `float8send`:

| cohort | game | field | planned | stored hex | match |
|---|---|---|---|---|---|
| Core | jacksonville-state-liberty | modelValue | `17.85776555206062` | `4031db9685f1bc5a` | yes |
| Roster | jacksonville-state-liberty | edgeValue | `-10.444187012774961` | `c024e36c7aea5a50` | yes |
| Roster | jacksonville-state-liberty | absEdgeValue | `10.444187012774961` | `4024e36c7aea5a50` | yes |

`row_to_json` display reparse does **not** match stored hex (e.g. Core model display → `4031db9685f1bc54`), which is why binary verify replaces ε.

Additional live hex snapshot (2026-11-30 America/Chicago SELECT): Elo/Roster/Core indiana-ucla + jacksonville-state-liberty floats readable via `float8send` for all six allowlist columns; null pick only where UNAVAILABLE (not in this 2-game AVAILABLE sample).

## W10

Disposition file and cohorts untouched. No SQL writes.

## Merge gate

Championship freeze cleared by post-W14 transition auth §4. Independent coordinator
ACCEPT of the final PR head is still required before merge. This receipt does **not**
authorize merge or production cutover.
