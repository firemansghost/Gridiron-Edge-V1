# CFBD Provider Orientation Reconciliation V1

**Status:** Incident-authorized contract (`productionAuthorization=incident_only`)  
**Capability:** `cfbd_provider_orientation_reconciliation_v1`  
**Contract:** `research/cfbd/CFBD_PROVIDER_ORIENTATION_RECONCILIATION_V1.json`  
**Initial incident:** W14 2026 Big Ten Championship Indiana–UCLA home/away flip (Bobby OPTION 2 ACCEPT 2026-12-07)

## Purpose

When CFBD flips home/away on a **neutral-site** event after prospective assets were captured under a canonical Game id, guarded schedule/score writers must not invent a second Game id. This contract authorizes an **explicit** remap of a provider event onto the preserved canonical id/orientation.

## Non-goals

- No broad unordered team-pair fallback
- No Game id format change
- No SQL migration of bets/cohorts/closings/markets
- No silent expansion beyond listed incident entries

## Match fields (all required)

Season, week, `providerEventId`, kickoff UTC, unordered team-id pair, optional venue needle.

## Schedule behavior

Before ID-set compare, approved provider events rewrite the normalized row to the canonical Game id + canonical home/away. Raw provider home/away **names** remain on the normalized row for audit. Existing DB home/away are never updated by this path.

## Scores behavior

Canonical `Game.homeScore` / `Game.awayScore` are filled by **team-identity mapping** from provider points. Provider `homePoints`/`awayPoints` are retained as raw audit fields and are never copied into DB fields when orientation differs.

## Consumers

Team-game stats already match provider rows by unordered team pair against canonical Games. Official card / shadow / CLV remain keyed to the canonical Game id; UCLA HOME bets settle on original prices/lines.
