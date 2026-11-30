# W14 Shadow Capture Eligibility — 2026-11-30

## Contracts consulted
- `docs/SHADOW_MODEL_CAPTURE_V1.md` — PREVIEW/COMMIT allowlist
- `.github/workflows/capture-shadow-model-predictions-2026-manual.yml` — model_id choices
- `research/generic-shadow/GENERIC_SHADOW_W10_INTEGRITY_DISPOSITION_20261103.json` + addendum — **Week 10 only**

## Model decisions for Week 14 prospective capture

| model_id | Allowlisted | W10 disposition impact | W14 eligibility |
|---|---|---|---|
| `core_v1_shadow_baseline_v1` | PREVIEW + COMMIT | W10 Core cohort eval-only; does **not** block new weeks | **QUALIFIED** |
| `candidate_b_roster_prior_v1` | PREVIEW + COMMIT | W10 roster cohort **HOLD/immutable** for week 10 only | **QUALIFIED** for new W14 cohort (not a W10 rewrite) |
| `candidate_b_elo_prior_v1` | PREVIEW + COMMIT (Week 5+) | W10 Elo cohort **HOLD/immutable** for week 10 only | **QUALIFIED** for new W14 cohort (week ≥ 5; not a W10 rewrite) |
| `v4_prospective_v1` | workflow choice only | out of Nov 30 catchup brief models | **OUT OF SCOPE** |

W10 HOLD does **not** permanently disqualify Elo/roster. It forbids mutating/recapturing the sealed W10 cohorts. Fresh W14 captures are new prospective evidence before first kickoff (2026-12-04 17:00 CT).

## Capture contexts (declared)
- Core: `week14_core_20261130_before_first_kickoff`
- Roster: `week14_roster_20261130_before_first_kickoff`
- Elo: `week14_elo_20261130_before_first_kickoff`

## expected_main_sha
`1b35422ad7c3b7a5cf6e1400b0141d8ab8a2476e` (post-merge PR #286 on `main`)

## Authorization
Bobby authorized remaining Nov 30 phases including W14 shadow captures (`gridiron-nov30-remaining-phases.md`). Each COMMIT still requires independent ACCEPT of that PREVIEW artifact.
