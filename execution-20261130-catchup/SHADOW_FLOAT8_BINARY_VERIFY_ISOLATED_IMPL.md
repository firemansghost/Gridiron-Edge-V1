# Isolated exact-binary float8 verify — development receipt

**Branch:** `cursor/shadow-float8-binary-verify-7899`  
**Status:** **DRAFT — requalified against main `0fa44f26…` (2026-12-07). STOP before merge; separate coordinator ACCEPT required.**  
**Does not authorize:** production deploy, tolerance widen, cohort mutate/recapture, W10 disposition edits.

## What changed

`apps/jobs/src/shadow-model-exact-json-persistence.ts`:

- Float allowlist: `selectedMarketLineValue`, `canonicalMarketValue`, `modelValue`, `edgeValue`, `absEdgeValue`, `predictionPickValue`
- Verify reads `encode(float8send(col),'hex')` and compares to `Buffer.writeDoubleBE(planned)` hex
- Non-float fields: exact `Object.is` / `canonicalJsonString` (no ε)
- `float8RoundTripEqual` in this module is now exact-only deprecated shim (team-game-stats 16× gate untouched)

## Tests run

```
npx jest apps/jobs/__tests__/shadow-model-exact-json-persistence.test.ts
# 7 passed — allowlist, null/±0/nonfinite, hex match/mismatch, int/hash exact, rollback error shape
```

Prisma/PG integration (loopback `gridiron_integrity_fixture` only) re-run 2026-12-07:

```
npx prisma db push --schema=prisma/schema.prisma --skip-generate
npx tsx apps/jobs/integration/shadow-model-exact-json.integration.ts
# fixtureOnly=true; rowsTested=6; scalar/payload/provenance/manifest corruption → atomic rollback
# Planned JS Number bits vs encode(float8send(...),'hex'): 36/36 match (incl. nulls)
```

Uses Prisma 6.17.0 + PostgreSQL 16.15. Binary verify still throws
`stored_planned_field_mismatch` on float mismatch (`fault-scalar-*`), so the rollback
contract holds. No production DB writes.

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
