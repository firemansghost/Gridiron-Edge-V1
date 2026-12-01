# Proposal — Exact binary float8 verify for shadow exact-JSON persistence

**Status:** Proposal ACCEPTed with audit docs (#293). Isolated implementation on branch `cursor/shadow-float8-binary-verify-7899` — **defer production merge until after championship weekend.**  
**Parent audit:** `execution-20261130-catchup/SHADOW_FLOAT8_VERIFY_GATE_AUDIT.md`  
**Does not authorize:** tolerance widen, cohort recapture, or pre-championship production cutover.

## Intent

Replace the #287/#288 `Number.EPSILON * 32 * scale` verify gate in `shadow-model-exact-json-persistence.ts` with bit-exact float8 verification using `encode(float8send(col),'hex')` compared to planned `Buffer.writeDoubleBE` hex (Candidate B reader pattern).

## Scope

- Float columns only: `selectedMarketLineValue`, `canonicalMarketValue`, `modelValue`, `edgeValue`, `absEdgeValue`, `predictionPickValue`
- Leave Int/ID/timestamp/JSON/hash paths on exact equality
- No W10/W14 cohort mutation
- Remove shadow ε helper after binary verify lands; do not touch team-game-stats 16× gate in the same change unless separately approved

## Acceptance criteria (for a future implementation PR)

1. Independent review ACCEPT of this proposal recorded before merge of code.
2. Unit tests: hex mismatch fails; `row_to_json` display drift no longer requires ε; material `0.5` vs `0.6` still fails.
3. Integration/COMMIT path: verify still inside Serializable transaction; failure rolls back full run+predictions.
4. W14 live rows: SELECT-only hex check vs recomputed planned bits for a sample (optional evidence in review) — no rewrite.

## Non-goals

- Widening ε further
- Changing Core/Candidate B model math
- Reopening W10 integrity disposition
