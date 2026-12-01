# Season readiness audit 2026

- mode: **READ_ONLY**
- asOf (UTC): `2026-12-01T01:25:09.411Z`
- asOf: 11/30/2026, 19:25:09 CST (America/Chicago)
- activeWeek: **14** (updated 2026-11-30)
- summary: PASS=8 WARN=1 FAIL=0 MISSED=1 UNVERIFIED=2 (loudest **MISSED**)
- mutationsInvoked: `false`
- providerCalls: `0`

## Findings

### PASS — active_week_aligned

- check: `wrong_active_week`
- Active week 14 aligns with next prospective slate

```json
{
  "activeWeek": 14,
  "futureGames": 10,
  "nextProspectiveWeek": 14
}
```

### PASS — next_slate_present

- check: `missing_schedules`
- Next prospective week 14 has 10 games

```json
{
  "nextProspectiveWeek": 14,
  "inventory": {
    "week": 14,
    "games": 10,
    "scored": 0,
    "final": 0,
    "tgsRows": 0,
    "epaRows": 0,
    "officialBets": 19,
    "ungradedOfficial": 19,
    "earliestKickoff": "2026-12-04T23:00:00.000Z",
    "latestKickoff": "2026-12-06T01:00:00.000Z",
    "futureGames": 10,
    "pastKickoffsUnscored": 0
  }
}
```

### PASS — missing_scores

- check: `missing_scores`
- All past kickoffs have scores

```json
{
  "count": 0,
  "byWeek": [],
  "sampleGameIds": []
}
```

### PASS — missing_team_game_stats_epa

- check: `missing_stats_epa`
- Scored games have TeamGameStat rows with epa_off

```json
{
  "scoredGames": 764,
  "missingTgsCount": 0,
  "missingEpaCount": 0,
  "sampleMissingTgs": [],
  "sampleMissingEpa": []
}
```

### PASS — ungraded_official_bets

- check: `ungraded_bets`
- No ungraded official bets on scored games

```json
{
  "ungradedTotal": 0,
  "gamesAffected": 0,
  "byWeek": [],
  "sample": []
}
```

### PASS — stale_ratings

- check: `stale_ratings`
- Ratings fingerprint present for completed-through week 13

```json
{
  "maxFinalWeek": 13,
  "completeFinal": true,
  "ratingsRowCount": 138,
  "ratingsMaxUpdatedAt": "2026-11-30T21:34:13.125Z",
  "weekEarliestKickoff": "2026-11-25T00:00:00.000Z",
  "modelVersion": "v1",
  "dataSource": "core_v1_lifecycle"
}
```

### PASS — missing_research_cohorts

- check: `missing_research_cohorts`
- Active week 14 has COMPLETE shadow cohorts for allowlisted models

```json
{
  "activeWeek": 14,
  "futureGames": 10,
  "allowlist": [
    "core_v1_shadow_baseline_v1",
    "candidate_b_roster_prior_v1",
    "candidate_b_elo_prior_v1"
  ],
  "present": {
    "core_v1_shadow_baseline_v1": [
      "f3bb9abf-3367-4c55-a005-21c41fd289ce"
    ],
    "candidate_b_roster_prior_v1": [
      "5758caa5-e5dc-45da-9817-13887fa58d66"
    ],
    "candidate_b_elo_prior_v1": [
      "9917284c-3121-4b84-9540-8dbb854578e5"
    ]
  },
  "missingModels": []
}
```

### MISSED — stage_cd_misses

- check: `stage_cd_misses`
- 69/69 games missed Stage D closing coverage after T-30

```json
{
  "candidates": 69,
  "covered": 0,
  "missed": [
    {
      "gameId": "2026-wk13-kent-state-eastern-michigan",
      "week": 13,
      "kickoff": "2026-11-25T00:00:00.000Z",
      "stageCWindowStart": "2026-11-24T23:15:00.000Z",
      "stageCWindowEnd": "2026-11-24T23:25:00.000Z",
      "stageDAt": "2026-11-24T23:30:00.000Z"
    },
    {
      "gameId": "2026-wk13-miami-oh-western-michigan",
      "week": 13,
      "kickoff": "2026-11-25T00:00:00.000Z",
      "stageCWindowStart": "2026-11-24T23:15:00.000Z",
      "stageCWindowEnd": "2026-11-24T23:25:00.000Z",
      "stageDAt": "2026-11-24T23:30:00.000Z"
    },
    {
      "gameId": "2026-wk13-tcu-texas-tech",
      "week": 13,
      "kickoff": "2026-11-27T01:00:00.000Z",
      "stageCWindowStart": "2026-11-27T00:15:00.000Z",
      "stageCWindowEnd": "2026-11-27T00:25:00.000Z",
      "stageDAt": "2026-11-27T00:30:00.000Z"
    },
    {
      "gameId": "2026-wk13-buffalo-akron",
      "week": 13,
      "kickoff": "2026-11-27T17:00:00.000Z",
      "stageCWindowStart": "2026-11-27T16:15:00.000Z",
      "stageCWindowEnd": "2026-11-27T16:25:00.000Z",
      "stageDAt": "2026-11-27T16:30:00.000Z"
    },
    {
      "gameId": "2026-wk13-mississippi-state-ole-miss",
      "week": 13,
      "kickoff": "2026-11-27T17:00:00.000Z",
      "stageCWindowStart": "2026-11-27T16:15:00.000Z",
      "stageCWindowEnd": "2026-11-27T16:25:00.000Z",
      "stageDAt": "2026-11-27T16:30:00.000Z"
    },
    {
      "gameId": "2026-wk13-toledo-ohio",
      "week": 13,
      "kickoff": "2026-11-27T17:00:00.000Z",
      "stageCWindowStart": "2026-11-27T16:15:00.000Z",
      "stageCWindowEnd": "2026-11-27T16:25:00.000Z",
      "stageDAt": "2026-11-27T16:30:00.000Z"
    },
    {
      "gameId": "2026-wk13-tulsa-utsa",
      "week": 13,
      "kickoff": "2026-11-27T17:00:00.000Z",
      "stageCWindowStart": "2026-11-27T16:15:00.000Z",
      "stageCWindowEnd": "2026-11-27T16:25:00.000Z",
      "stageDAt": "2026-11-27T16:30:00.000Z"
    },
    {
      "gameId": "2026-wk13-nebraska-iowa",
      "week": 13,
      "kickoff": "2026-11-27T17:08:00.000Z",
      "stageCWindowStart": "2026-11-27T16:23:00.000Z",
      "stageCWindowEnd": "2026-11-27T16:33:00.000Z",
      "stageDAt": "2026-11-27T16:38:00.000Z"
    },
    {
      "gameId": "2026-wk13-app-state-south-alabama",
      "week": 13,
      "kickoff": "2026-11-27T20:00:00.000Z",
      "stageCWindowStart": "2026-11-27T19:15:00.000Z",
      "stageCWindowEnd": "2026-11-27T19:25:00.000Z",
      "stageDAt": "2026-11-27T19:30:00.000Z"
    },
    {
      "gameId": "2026-wk13-florida-florida-state",
      "week": 13,
      "kickoff": "2026-11-27T20:30:00.000Z",
      "stageCWindowStart": "2026-11-27T19:45:00.000Z",
      "stageCWindowEnd": "2026-11-27T19:55:00.000Z",
      "stageDAt": "2026-11-27T20:00:00.000Z"
    },
    {
      "gameId": "2026-wk13-north-dakota-state-san-jos-state",
      "week": 13,
      "kickoff": "2026-11-27T20:30:00.000Z",
      "stageCWindowStart": "2026-11-27T19:45:00.000Z",
      "stageCWindowEnd": "2026-11-27T19:55:00.000Z",
      "stageDAt": "2026-11-27T20:00:00.000Z"
    },
    {
      "gameId": "2026-wk13-temple-memphis",
      "week": 13,
      "kickoff": "2026-11-27T20:30:00.000Z",
      "stageCWindowStart": "2026-11-27T19:45:00.000Z",
      "stageCWindowEnd": "2026-11-27T19:55:00.000Z",
      "stageDAt": "2026-11-27T20:00:00.000Z"
    },
    {
      "gameId": "2026-wk13-air-force-new-mexico",
      "week": 13,
      "kickoff": "2026-11-27T21:30:00.000Z",
      "stageCWindowStart": "2026-11-27T20:45:00.000Z",
      "stageCWindowEnd": "2026-11-27T20:55:00.000Z",
      "stageDAt": "2026-11-27T21:00:00.000Z"
    },
    {
      "gameId": "2026-wk13-minnesota-wisconsin",
      "week": 13,
      "kickoff": "2026-11-28T00:30:00.000Z",
      "stageCWindowStart": "2026-11-27T23:45:00.000Z",
      "stageCWindowEnd": "2026-11-27T23:55:00.000Z",
      "stageDAt": "2026-11-28T00:00:00.000Z"
    },
    {
      "gameId": "2026-wk13-texas-texas-a-m",
      "week": 13,
      "kickoff": "2026-11-28T00:30:00.000Z",
      "stageCWindowStart": "2026-11-27T23:45:00.000Z",
      "stageCWindowEnd": "2026-11-27T23:55:00.000Z",
      "stageDAt": "2026-11-28T00:00:00.000Z"
    },
    {
      "gameId": "2026-wk13-west-virginia-utah",
      "week": 13,
      "kickoff": "2026-11-28T02:00:00.000Z",
      "stageCWindowStart": "2026-11-28T01:15:00.000Z",
      "stageCWindowEnd": "2026-11-28T01:25:00.000Z",
      "stageDAt": "2026-11-28T01:30:00.000Z"
    },
    {
      "gameId": "2026-wk13-boston-college-miami",
      "week": 13,
      "kickoff": "2026-11-28T17:00:00.000Z",
      "stageCWindowStart": "2026-11-28T16:15:00.000Z",
      "stageCWindowEnd": "2026-11-28T16:25:00.000Z",
      "stageDAt": "2026-11-28T16:30:00.000Z"
    },
    {
      "gameId": "2026-wk13-central-michigan-ball-state",
      "week": 13,
      "kickoff": "2026-11-28T17:00:00.000Z",
      "stageCWindowStart": "2026-11-28T16:15:00.000Z",
      "stageCWindowEnd": "2026-11-28T16:25:00.000Z",
      "stageDAt": "2026-11-28T16:30:00.000Z"
    },
    {
      "gameId": "2026-wk13-louisiana-tech-georgia-southern",
      "week": 13,
      "kickoff": "2026-11-28T17:00:00.000Z",
      "stageCWindowStart": "2026-11-28T16:15:00.000Z",
      "stageCWindowEnd": "2026-11-28T16:25:00.000Z",
      "stageDAt": "2026-11-28T16:30:00.000Z"
    },
    {
      "gameId": "2026-wk13-louisville-kentucky",
      "week": 13,
      "kickoff": "2026-11-28T17:00:00.000Z",
      "stageCWindowStart": "2026-11-28T16:15:00.000Z",
      "stageCWindowEnd": "2026-11-28T16:25:00.000Z",
      "stageDAt": "2026-11-28T16:30:00.000Z"
    }
  ],
  "note": "Report-only; never invent closings"
}
```

### WARN — stale_markets

- check: `stale_markets`
- 10 stale-market games; 0 missing market lines

```json
{
  "activeWeek": 14,
  "ceilingSeconds": 1800,
  "staleCount": 10,
  "missingMarketsCount": 0,
  "sampleStale": [
    {
      "gameId": "2026-wk14-jacksonville-state-liberty",
      "ageSeconds": 9655,
      "latestMarketTimestamp": "2026-11-30T22:44:14.000Z",
      "lineCount": 180
    },
    {
      "gameId": "2026-wk14-louisiana-tech-georgia-southern",
      "ageSeconds": 9655,
      "latestMarketTimestamp": "2026-11-30T22:44:14.000Z",
      "lineCount": 180
    },
    {
      "gameId": "2026-wk14-san-diego-state-boise-state",
      "ageSeconds": 9655,
      "latestMarketTimestamp": "2026-11-30T22:44:14.000Z",
      "lineCount": 180
    },
    {
      "gameId": "2026-wk14-texas-tech-utah",
      "ageSeconds": 9656,
      "latestMarketTimestamp": "2026-11-30T22:44:13.000Z",
      "lineCount": 165
    },
    {
      "gameId": "2026-wk14-north-dakota-state-new-mexico",
      "ageSeconds": 9655,
      "latestMarketTimestamp": "2026-11-30T22:44:14.000Z",
      "lineCount": 165
    },
    {
      "gameId": "2026-wk14-toledo-buffalo",
      "ageSeconds": 9655,
      "latestMarketTimestamp": "2026-11-30T22:44:14.000Z",
      "lineCount": 180
    },
    {
      "gameId": "2026-wk14-wake-forest-miami",
      "ageSeconds": 9655,
      "latestMarketTimestamp": "2026-11-30T22:44:14.000Z",
      "lineCount": 180
    },
    {
      "gameId": "2026-wk14-texas-georgia",
      "ageSeconds": 9655,
      "latestMarketTimestamp": "2026-11-30T22:44:14.000Z",
      "lineCount": 180
    },
    {
      "gameId": "2026-wk14-indiana-ucla",
      "ageSeconds": 9655,
      "latestMarketTimestamp": "2026-11-30T22:44:14.000Z",
      "lineCount": 180
    },
    {
      "gameId": "2026-wk14-north-texas-utsa",
      "ageSeconds": 9655,
      "latestMarketTimestamp": "2026-11-30T22:44:14.000Z",
      "lineCount": 180
    }
  ],
  "sampleMissing": []
}
```

### PASS — integrity_held_visible

- check: `integrity_held`
- W10 integrity-held cohorts recorded; audit does not reopen or rewrite them

```json
{
  "path": "research/generic-shadow/GENERIC_SHADOW_W10_INTEGRITY_DISPOSITION_20261103.json",
  "heldModelIds": [
    "candidate_b_elo_prior_v1",
    "candidate_b_roster_prior_v1"
  ]
}
```

### UNVERIFIED — sha_mismatch_unverified

- check: `sha_mismatch`
- No --expected-main-sha provided; shadow capture SHAs listed for operator compare

```json
{
  "activeWeekShadowShas": [
    {
      "modelDefinitionId": "candidate_b_elo_prior_v1",
      "id": "9917284c-3121-4b84-9540-8dbb854578e5",
      "repoCommitSha": "a36742d6c9dd63067324c1cafb3b83750288d18c"
    },
    {
      "modelDefinitionId": "candidate_b_roster_prior_v1",
      "id": "5758caa5-e5dc-45da-9817-13887fa58d66",
      "repoCommitSha": "a36742d6c9dd63067324c1cafb3b83750288d18c"
    },
    {
      "modelDefinitionId": "core_v1_shadow_baseline_v1",
      "id": "f3bb9abf-3367-4c55-a005-21c41fd289ce",
      "repoCommitSha": "c8c63453a46ac3d5185323f699d2dc34d6ad1b3e"
    }
  ]
}
```

### UNVERIFIED — green_noop_unverified

- check: `green_noop_workflows`
- No automation report hints supplied; cannot prove/disprove green no-op risk from DB alone

```json
{
  "activeWeekStale": false,
  "limitation": "Pass recent T-30 automation report summaries via input when available"
}
```

## Week inventory

| Week | Games | Scored | Final | TGS | EPA | Official | Ungraded | Future | Past unscored |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 51 | 51 | 51 | 102 | 102 | 98 | 0 | 0 | 0 |
| 2 | 49 | 49 | 49 | 98 | 98 | 0 | 0 | 0 | 0 |
| 3 | 57 | 57 | 57 | 114 | 114 | 0 | 0 | 0 | 0 |
| 4 | 58 | 58 | 58 | 116 | 116 | 107 | 0 | 0 | 0 |
| 5 | 56 | 56 | 56 | 112 | 112 | 96 | 0 | 0 | 0 |
| 6 | 58 | 58 | 58 | 116 | 116 | 96 | 0 | 0 | 0 |
| 7 | 59 | 59 | 59 | 118 | 118 | 102 | 0 | 0 | 0 |
| 8 | 56 | 56 | 56 | 112 | 112 | 0 | 0 | 0 | 0 |
| 9 | 56 | 56 | 56 | 112 | 112 | 102 | 0 | 0 | 0 |
| 10 | 62 | 62 | 62 | 124 | 124 | 109 | 0 | 0 | 0 |
| 11 | 67 | 67 | 67 | 134 | 134 | 0 | 0 | 0 | 0 |
| 12 | 66 | 66 | 66 | 132 | 132 | 113 | 0 | 0 | 0 |
| 13 | 69 | 69 | 69 | 138 | 138 | 0 | 0 | 0 | 0 |
| 14 | 10 | 0 | 0 | 0 | 0 | 19 | 19 | 10 | 0 |
| 15 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 |
