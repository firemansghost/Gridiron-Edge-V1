# Independent Engineering Audit — Shadow float8 verify gate (#287 / #288)

**Auditor:** Cloud Agent `bc-a75d72ae-cf08-5bcd-a35e-2731ca8c7899` (independent of #287/#288 implementers)  
**Date:** 2026-11-30 (America/Chicago)  
**Main / prod tip confirmed:** `d47332ab30db11d86cd2a582110b3bd6c8a2a6f7`  
**Subject file:** `apps/jobs/src/shadow-model-exact-json-persistence.ts`  
**PRs:** [#287](https://github.com/firemansghost/gridiron-edge-v1/pull/287) (`c8c6345`, 16×`Number.EPSILON`) → [#288](https://github.com/firemansghost/gridiron-edge-v1/pull/288) (`a36742d`, 32×)  
**Method:** Production PostgreSQL 17 (Supabase project `tccqmxcaledmlkybjqef`) SELECT-only + source review. No mocks as primary evidence. No tolerance widen. No cohort mutation/recapture. No contract code change in this audit.

**Vercel expected: SKIP** — docs-only paths (`execution-20261130-catchup/**` within approved docs tree? → this path is under `execution-20261130-catchup/`, which is **not** on the Initial Gridiron Edge safe-skip allowlist). Treat as **BUILD** if the ignore script does not classify this tree; if Vercel path filtering is docs-only elsewhere, still report: **Vercel expected: BUILD** (unknown/`execution-*` path → fail open).

---

## Verdict

1. **Source of drift is real and pinned:** PostgreSQL `row_to_json` decimal *display* of stored `float8`, when re-parsed in Node via `JSON.parse`, does not always recover the stored IEEE bits. Observed W14 roster `edgeValue` needs ~16.85×`EPSILON`·scale (~22 ULPs). Storage itself is stable; this is not float8 bit corruption after insert.
2. **#287/#288 tolerance is a verify-path band-aid**, not a proof of lossless float8 transport. It correctly unblocked W14 COMMIT and still rejects material numeric drift in unit tests and by magnitude. It is **not** the preferred long-term contract.
3. **Prefer exact binary float8 (or other lossless round-trip) over tolerance** for the exact-JSON persistence contract. Concrete proposal below — **do not implement until independent review ACCEPT**.
4. **W14 input + manifest hashes independently recomputed: all pass** (3 runs × 3 manifests; 30/30 input hashes).
5. **W10 integrity cohorts untouched:** disposition file SHA pins match; live `to_jsonb` run + sample prediction digests match ledger; counts/IDs/`repo_commit_sha` match.
6. **Material mismatches still fail and roll back** the full Serializable transaction (verify throws inside `$transaction` before commit; observed Core COMMIT failure left leftover run count 0).

---

## 1. Drift characterization (real Postgres)

### Insert / verify path

```
planned JS Number
  → JSON.stringify (ECMAScript round-trips in JS)
  → text::jsonb
  → jsonb_populate_recordset(... float8 columns ...)
  → stored float8 bits
  → verify: row_to_json(row)::text → JSON.parse → Number
  → assertPlannedFields number↔number via float8RoundTripEqual
```

### Conversion vs storage vs `row_to_json`

On production PG 17, for representative W14 literals:

| literal | `text::float8` hex | `numeric::float8` hex | jsonb-numeric→text→float8 hex | `row_to_json` decimal | reparse hex |
|---|---|---|---|---|---|
| `17.85776555206062` | `4031db9685f1bc5a` | same | same | `17.8577655520606` | `4031db9685f1bc54` (≠ stored) |
| `-10.444187012774961` | `c024e36c7aea5a50` | same | same | `-10.444187012775` | `c024e36c7aea5a66` (≠ stored) |
| `7.172166204211389` | `401cb04c566241eb` | same | same | `7.17216620421139` | `401cb04c566241ec` |
| `0.5` / `10` | exact | exact | exact | exact | exact |

**Conclusions:**

- **Storage conversion** (`jsonb` numeric / text → `float8`) is consistent across PG cast paths for these literals; bits match `lit::float8`.
- **Live W14 rows** show `encode(float8send(col),'hex')` equal to the planned IEEE value for known Core/Roster cases (e.g. Core model `4031db9685f1bc5a` = JS `17.85776555206062`; Roster edge `c024e36c7aea5a50` = JS `-10.444187012774961`), while MCP/`row_to_json` **displays** the shorter decimal.
- **Drift under audit is therefore verify readback via `row_to_json` decimalization**, not silent mutation of stored float8 after insert.
- Separately, JS `Number` bits and PG’s parse of the *same* decimal string can disagree in general; for the W14 failing literals above, planned JS bits matched PG storage. The gate failure mode that #287/#288 addressed was **planned JS Number ≠ JSON.parse(row_to_json decimal)**.

### ULP / tolerance sizing (planned vs display)

| pair | abs Δ | ULPs | needed ×EPSILON·scale | 16× | 32× |
|---|---|---|---|---|---|
| Core model `…062` vs `…06` | 2.13e-14 | 6 | ~5.38 | pass | pass |
| `23.928…358` vs `…4` | 4.26e-14 | 12 | ~8.02 | pass | pass |
| Roster edge `…74961` vs `…775` | 3.91e-14 | **22** | **~16.85** | **fail** | pass |
| `0.5` vs `0.6` | 0.1 | huge | ~4.5e14 | fail | fail |

This matches the merge history: #287 (16×) fixed Core; Roster still failed; #288 (32×) cleared Roster.

---

## 2. Gate design review

### What #287/#288 changed

`assertPlannedFields` now, for `typeof value === 'number' && typeof actual === 'number'`, uses `float8RoundTripEqual` (`Number.EPSILON * 32 * scale`) instead of exact `canonicalJsonString` equality.

JSON payload columns (`inputPayload`, manifests, `featureProvenance`, `modelOutput`, `marketProvenance`) remain exact via `canonicalJsonString`. Hash fields remain exact string compares. DateTimes normalize to ISO then exact-compare.

### Prefer exact binary / lossless vs tolerance?

**Prefer exact binary float8 (or lossless round-trip).** Rationale:

- The module’s name and PR #277 heritage (`Preserve shadow JSON precision…`) imply bit-stable evidence, not ε-neighborhoods.
- Candidate B already ships `float8send` hex ↔ `Buffer.readDoubleBE` (`candidate-b-v1-exact-float8-reader.ts` / writer) — a proven in-repo pattern.
- Tolerance papers over a **read transport** defect (`row_to_json` text) while claiming “exact” verify.
- Widening 16→32 to pass one more cohort is the wrong knob; **do not widen further to pass tests**.

Tolerance at 32× is an acceptable **interim production unblock** only if a follow-up exact-binary contract is accepted before relying on this gate as the permanent shadow integrity story.

### Why all top-level numerics vs Float allowlist?

`assertPlannedFields` is key-generic. After #287, **any** number↔number pair (including `Int` fields such as `season`, `week`, `totalGames`, `marketAgeSeconds`, team-count fields) enters `float8RoundTripEqual`.

**Mitigation today:** `if (a === b) return true` runs first, so exact integers and exact floats still require identity. Material int drift (`2026` vs `2027`) still throws.

**Design preference:** restrict ε-compare (or binary compare) to Prisma `Float?` prediction columns only:

- `selectedMarketLineValue`, `canonicalMarketValue`, `modelValue`, `edgeValue`, `absEdgeValue`, `predictionPickValue`

Keep `Int` / boolean / enum / string / Date on exact equality. An allowlist avoids accidentally ε-accepting a future non-float numeric that should be exact.

### Exactness inventory (still exact)

| class | path | still exact? |
|---|---|---|
| Integers / IDs / counts | `a === b` or canonical JSON string | **Yes** (identity first; mismatch throws) |
| Timestamps | Date → ISO string exact | **Yes** |
| JSON payloads | `canonicalJsonString` | **Yes** |
| Crypto hashes (`*Hash`, `inputHash`, `repoCommitSha`) | string exact / hash recompute | **Yes** (W14 recomputed below) |
| Scalar Float columns | ε-gate 32× | **Not bit-exact on verify readback**; storage bits observed intact for sampled W14 values |

---

## 3. Independent W14 hash recompute

Source: live SELECT of three W14 capture runs + 30 predictions. Canonicalization = sorted-key JSON + SHA-256 (same as `sha256CanonicalJson`).

| model | run id | model/feature/policy manifest hashes | input hashes |
|---|---|---|---|
| `core_v1_shadow_baseline_v1` | `f3bb9abf-3367-4c55-a005-21c41fd289ce` | 3/3 match | 10/10 match |
| `candidate_b_roster_prior_v1` | `5758caa5-e5dc-45da-9817-13887fa58d66` | 3/3 match | 10/10 match |
| `candidate_b_elo_prior_v1` | `9917284c-3121-4b84-9540-8dbb854578e5` | 3/3 match | 10/10 match |

Live inventory: Core `repo_commit_sha=c8c6345…` (#287); Roster+Elo `repo_commit_sha=a36742d…` (#288). Counts COMPLETE; pred_count=10 each. **No cohort rows were modified by this audit.**

---

## 4. W10 integrity cohorts untouched

Ledger: `research/generic-shadow/GENERIC_SHADOW_W10_INTEGRITY_DISPOSITION_20261103.json`

| pin | expected | observed |
|---|---|---|
| file SHA-256 | `008d6ff24e039fd14809e5149a250d9ab9dc500c92b63a221117476ba9ef24ee` | match |
| canonical SHA-256 | `04bcce864cbe085ac1b2054669534efa2639685b0193d8fab37d926cca78be75` | match |

| cohort id | model | `runRowSha256` via `digest(to_jsonb(r)::text)` | counts / `repo_commit_sha` |
|---|---|---|---|
| `072ee3c0-…535b` | roster HOLD | **match** `921af21f…49fb2` | 62/36/26/36/0; `ace5bc3…` |
| `781dff25-…f214` | elo HOLD | **match** `6a0db67c…ca63c` | 62/62/0/60/2; `ace5bc3…` |
| `b9cc06d6-…c541` | core ELIGIBLE | **match** `2611d2d8…ede0` | 62/62/0/60/2; `ace5bc3…` |

Spot-check prediction `rowSha256` pins (3 roster rows): **all match** live `digest(to_jsonb(p)::text)`.

**Conclusion:** W10 trio present, byte-stable vs disposition; audit performed zero writes.

---

## 5. Material mismatch → full transaction rollback

Code path (`capture-shadow-model-predictions-2026.ts` + `shadow-model-capture-v1.ts`):

1. `prisma.$transaction(..., { isolationLevel: Serializable })`
2. `createRun` → `insertExactShadowRun`
3. `createPredictions` → `insertExactShadowPredictions` then **`verifyExactShadowWrite` on the same tx client**
4. Any throw → transaction aborts; orchestration sets `rolledBack: true`, `persistenceCommitted: false`

Evidence:

- Unit: `float8RoundTripEqual(0.5, 0.6) === false`; `assertPlannedFields` throws `stored_planned_field_mismatch:modelValue` for `18.0` vs planned Core value; int/hash mismatches throw.
- Production incident (pre-#287): Core COMMIT `46528501748` failed `stored_planned_field_mismatch:modelValue` → `rolledBack`; `insertedPredictionCount=0`; leftover runs for that id = 0 (`execution-20261130-catchup/W14_SHADOW_FLOAT8_FIX.md`).

ε-gate does **not** accept tenth-scale or integer-scale errors.

---

## 6. Contract proposal (review before implement)

**Status:** Proposal only. **No implementation in this audit.**

### Problem

Verify compares planned IEEE values to `JSON.parse(row_to_json(...))` decimals. That is not a lossless float8 read. Tolerance hides the defect.

### Proposed contract (Candidate B–aligned)

1. **Write path (optional hardening):** keep jsonb populate **or** bind float8 via exact hex/`float8recv` (Candidate B writer). If jsonb path is retained, treat planned `JSON.stringify` decimal → PG float8 as the **definition** of stored bits and verify against those bits — not against `row_to_json` text.
2. **Verify path (required):** for Float columns only, SELECT `encode(float8send(col), 'hex')` (null-safe) and compare to `Buffer.alloc(8).writeDoubleBE(planned).toString('hex')` (or shared helper from Candidate B reader). Reject on any hex mismatch.
3. **Non-float fields:** unchanged exact canonical / ISO / string compares.
4. **Remove** `float8RoundTripEqual` from shadow exact-JSON persistence once binary verify ships (team-game-stats may keep its own 16× gate — out of scope unless separately audited).
5. **Tests:** replace ε acceptance cases with hex equality; keep material-mismatch + rollback tests; add a fixture where `row_to_json` display ≠ stored hex to prove binary verify still passes.
6. **Cohorts:** **no recapture**; W14 already stored correct bits for sampled values. Gate change is verify-only.
7. **Process:** independent ACCEPT of this proposal required before code; no further ε widen.

### Why not “lossless decimal string” alone?

PG `float8_out` / `row_to_json` is not guaranteed to emit a decimal that re-parses to the same float8 in every consumer. Binary `float8send` is the unambiguous bit witness.

---

## 7. Explicit non-actions (this audit)

- Did **not** widen tolerance.
- Did **not** modify/delete/replace/recapture any shadow cohort.
- Did **not** change `sources/`, sealed holdouts, or W10 disposition contents.
- Did **not** implement the binary verify proposal.
- Supabase/Vercel: SELECT-only for evidence; no MCP writes / deploy changes.

---

## 8. References

- `apps/jobs/src/shadow-model-exact-json-persistence.ts` (`float8RoundTripEqual`, `verifyExactShadowWrite`)
- `apps/jobs/__tests__/shadow-model-exact-json-persistence.test.ts`
- `apps/jobs/src/research/candidate-b/candidate-b-v1-exact-float8-reader.ts`
- `apps/jobs/src/stats/cfbd-team-game-stats-2026.ts` (16× precedent)
- `apps/web/lib/shadow-model-capture-v1.ts` (Serializable + `rolledBack`)
- `apps/jobs/src/generic-shadow-integrity-disposition.ts` (W10 `to_jsonb` digests)
- `execution-20261130-catchup/W14_SHADOW_FLOAT8_FIX.md`
