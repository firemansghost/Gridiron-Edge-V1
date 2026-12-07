# CFBD Provider Orientation Reconciliation V1

**Status:** Incident-authorized contract (`productionAuthorization=incident_only`)  
**Capability:** `cfbd_provider_orientation_reconciliation_v1`  
**Contract:** `research/cfbd/CFBD_PROVIDER_ORIENTATION_RECONCILIATION_V1.json`  
**Initial incident:** W14 2026 Big Ten Championship Indiana–UCLA home/away flip (Bobby OPTION 2 ACCEPT 2026-12-07; CONDITIONAL ACCEPT gap-close same day)

## Purpose

When CFBD flips home/away on a **neutral-site** event after prospective assets were captured under a canonical Game id, guarded schedule/score writers must not invent a second Game id. This contract authorizes an **explicit** remap of a provider event onto the preserved canonical id/orientation.

## Non-goals

- No broad unordered team-pair fallback
- No Game id format change
- No SQL migration of bets/cohorts/closings/markets
- No silent expansion beyond listed incident entries

## Match fields (all required; fail closed)

Every field must be present and consistent before remap applies:

| Field | Rule |
| --- | --- |
| `provider` | Must be `cfbd` |
| `season` / `week` | Exact match on request + `providerGame` |
| `seasonType` | Exact (`regular` for the initial incident) |
| `providerEventId` | Exact CFBD event id |
| `kickoffUtc` | TZ-qualified ISO; provider kickoff parsed via `parseKickoffExplicit` |
| `venue` | Exact venue identity (not substring) |
| `neutralSite` | Exact boolean (incident requires `true`) |
| Orientation | Provider home/away must equal either `originalProviderOrientation` or `observedFlippedProviderOrientation` |
| Team pair | Exact canonical pair `{indiana,ucla}` for the initial entry |

Partial evidence that touches a contract entry (same event id **or** same season/week/team-set) **blocks**. Ordinary flipped ingestion is never used as a fall-through.

## Contract validation

Entries must include provider/seasonType/venue/neutralSite/TZ kickoff; snapshots must be present and consistent; duplicate entry ids, providerEventIds, and canonicalGameIds are rejected.

## Schedule behavior

Before ID-set compare, approved provider events rewrite the normalized row to the canonical Game id + canonical home/away. Existing canonical `Game` rows are validated for kickoff, venue, and neutralSite against the entry. Raw provider home/away **names** remain on the normalized row for audit. Existing DB home/away are never updated by this path.

## Scores behavior

Canonical `Game.homeScore` / `Game.awayScore` are filled by **team-identity mapping** from provider points (incident: UCLA home **21** / Indiana away **31**). Provider `homePoints`/`awayPoints` are retained as raw audit fields. Applied remap refuses double-transpose by validating **score-to-team associations** (not mere numerical equality vs raw provider home/away slots), so equal-score games cannot false-positive. Conflicting provider `startDate` vs `start_date` values are rejected (no silent field preference). Score-path DB reads select `date` / `venue` / `neutralSite`; PREVIEW planning, COMMIT plan, txn revalidation, and post-write reuse `validateExistingCanonicalGame` and fail closed with **zero mutation callbacks** on drift.

## CI enforcement (outside frozen 615/627)

The suite `apps/jobs/__tests__/cfbd-provider-orientation-reconciliation-v1.test.ts` is **not** part of the frozen ML-CAL-1 integrated-regression inventory (615/627 digests unchanged).

Mandatory PR check: `.github/workflows/test-cfbd-provider-orientation-reconciliation-v1.yml`  
Job: `cfbd-provider-orientation-reconciliation-v1`  
Runs on `pull_request` to `main` when orientation contract/lib/consumers/tests/workflow paths change (including `apps/jobs/write-cfbd-scores-2026.ts`) and via `workflow_dispatch`.

**Merge-required status (report only; branch protection not modified):** On PR #305 tip, GraphQL `CheckRun.isRequired(pullRequestId=…)` returned **`false`** for `cfbd-provider-orientation-reconciliation-v1` (same result for `integrated-regression` / `validate-schema` on that merged PR). Branch-protection REST returned **403** to the worker token; repository rulesets list was empty. Treat the workflow as a required path-filter CI surface; a human must confirm whether to add it to branch-protection required checks.

## Consumers

Team-game stats already match provider rows by unordered team pair against canonical Games. Official card / shadow / CLV remain keyed to the canonical Game id; UCLA HOME bets settle on original prices/lines.
