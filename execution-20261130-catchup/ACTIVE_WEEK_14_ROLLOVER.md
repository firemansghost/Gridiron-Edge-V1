# Active-week rollover 10 → 14 — 2026-11-30

## Prerequisites met
- W14 schedules/odds/official card present
- W14 shadow cohorts COMMITed (Core / roster / Elo) with verificationOk
- CI fixture pins updated alongside JSON (`generic-shadow-t30-active-week-2026.test.ts`, scheduled workflow test, betting-ticket test)

## Config change
`research/generic-shadow/GENERIC_SHADOW_T30_ACTIVE_WEEK_2026.json`:
- week **10 → 14**
- updatedDate **2026-11-03 → 2026-11-30**
- capability/authority/season unchanged

## Consumers
- Scheduled Generic Shadow T-30 automation (Stage C/D)
- Betting Ticket odds refresh

## Stage C/D windows for earliest kickoff
Earliest W14 kickoff: **2026-12-04 17:00 America/Chicago** (`2026-12-04T23:00:00.000Z`)

| Stage | Rule | America/Chicago window |
|---|---|---|
| Stage C market refresh | T−45 … T−35 | **16:15 – 16:25** on 2026-12-04 |
| Stage D closing | at/after T−30, before kickoff | from **16:30**, before **17:00** |

Do **not** claim in-window Stage C/D acceptance until those real windows occur. Missing a window = recorded missing coverage; no backfill after kickoff.

## W10 note
W10 Elo/roster cohorts remain integrity-held. This rollover does not reopen them.
