/**
 * Incident-authorized CFBD provider orientation reconciliation v1.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  ORIENTATION_RECONCILIATION_CAPABILITY,
  ORIENTATION_RECONCILIATION_CONTRACT_RELATIVE_PATH,
  findOrientationEntryForProviderGame,
  loadOrientationReconciliationContractFromRepoRoot,
  parseOrientationReconciliationContract,
  projectScoreOrientation,
  reconcileScheduleOrientation,
  type OrientationReconciliationContract,
} from '../lib/cfbd-provider-orientation-reconciliation-v1';
import { buildGameId } from '../src/preseason/cfbd-schedule-ingest';
import type {
  CfbdProviderGame,
  NormalizedScheduleGame,
  TeamResolutionResult,
} from '../src/preseason/cfbd-schedule-ingest';
import { planScheduleRollover } from '../src/preseason/cfbd-schedule-rollover-2026';
import { EXPECTED_2026_FBS_COUNT } from '../src/preseason/cfbd-schedule-rollover-2026';
import {
  normalizeProviderScoreGames,
  planScoreUpdates,
} from '../lib/cfbd-scores-2026';
import type { TeamLookup, TeamRecord } from '../src/preseason/cfbd-schedule-ingest';

const ROOT = path.join(__dirname, '../../..');
const CONTRACT_PATH = path.join(
  ROOT,
  ORIENTATION_RECONCILIATION_CONTRACT_RELATIVE_PATH
);

const KICKOFF = '2026-12-06T01:00:00.000Z';
const EVENT_ID = 401869534;
const CANONICAL_ID = '2026-wk14-indiana-ucla';

function incidentContract(): OrientationReconciliationContract {
  return loadOrientationReconciliationContractFromRepoRoot(ROOT);
}

function resolved(name: string, id: string): TeamResolutionResult {
  return {
    providerName: name,
    slugCandidate: name.toLowerCase(),
    kind: 'exact_canonical',
    resolvedId: id,
  };
}

function buildFbsIds(...required: string[]): string[] {
  const ids = [...required];
  for (let i = 0; ids.length < EXPECTED_2026_FBS_COUNT; i++) {
    const pad = `fbs-pad-${i}`;
    if (!ids.includes(pad)) ids.push(pad);
  }
  return ids.slice(0, EXPECTED_2026_FBS_COUNT);
}

function flippedProvider(): CfbdProviderGame {
  return {
    id: EVENT_ID,
    season: 2026,
    week: 14,
    homeTeam: 'Indiana',
    awayTeam: 'UCLA',
    homeClassification: 'fbs',
    awayClassification: 'fbs',
    startDate: KICKOFF,
    venue: 'Lucas Oil Stadium',
    neutralSite: true,
    conferenceGame: false,
    completed: true,
    homePoints: 31,
    awayPoints: 21,
  };
}

function originalProvider(): CfbdProviderGame {
  return {
    ...flippedProvider(),
    homeTeam: 'UCLA',
    awayTeam: 'Indiana',
    completed: false,
    homePoints: null,
    awayPoints: null,
  };
}

function resolutions(): Map<string, TeamResolutionResult> {
  return new Map([
    ['Indiana', resolved('Indiana', 'indiana')],
    ['UCLA', resolved('UCLA', 'ucla')],
  ]);
}

function fakeLookup(teams: TeamRecord[]): TeamLookup {
  return {
    async findById(id: string) {
      return teams.find((t) => t.id === id) ?? null;
    },
    async findByNameInsensitive(name: string) {
      const n = name.toLowerCase();
      return teams.filter((t) => t.name.toLowerCase() === n);
    },
  };
}

describe('CFBD_PROVIDER_ORIENTATION_RECONCILIATION_V1 contract', () => {
  it('loads and validates the committed incident-only contract', () => {
    expect(fs.existsSync(CONTRACT_PATH)).toBe(true);
    const contract = incidentContract();
    expect(contract.capability).toBe(ORIENTATION_RECONCILIATION_CAPABILITY);
    expect(contract.productionAuthorization).toBe('incident_only');
    expect(contract.entries).toHaveLength(1);
    expect(contract.entries[0].canonicalGameId).toBe(CANONICAL_ID);
    expect(contract.entries[0].providerEventId).toBe(EVENT_ID);
  });

  it('rejects broad or malformed contracts fail-closed', () => {
    const bad = parseOrientationReconciliationContract({
      capability: ORIENTATION_RECONCILIATION_CAPABILITY,
      version: 1,
      productionAuthorization: 'always_on',
      entries: [],
    });
    expect(bad.ok).toBe(false);

    const badId = parseOrientationReconciliationContract({
      capability: ORIENTATION_RECONCILIATION_CAPABILITY,
      version: 1,
      authority: 'x',
      productionAuthorization: 'incident_only',
      entries: [
        {
          id: 'bad',
          season: 2026,
          week: 14,
          providerEventId: 1,
          canonicalGameId: '2026-wk14-wrong',
          canonicalAwayTeamId: 'indiana',
          canonicalHomeTeamId: 'ucla',
          kickoffUtc: KICKOFF,
        },
      ],
    });
    expect(badId.ok).toBe(false);
  });
});

describe('orientation matching + score projection', () => {
  it('matches the flipped B1G championship provider event and maps scores by team id', () => {
    const contract = incidentContract();
    const entry = findOrientationEntryForProviderGame({
      contract,
      season: 2026,
      week: 14,
      providerGame: flippedProvider(),
      providerHomeTeamId: 'indiana',
      providerAwayTeamId: 'ucla',
    });
    expect(entry?.id).toBe('w14-2026-b1g-indiana-ucla-401869534');

    const projected = projectScoreOrientation({
      contract,
      season: 2026,
      week: 14,
      providerGame: flippedProvider(),
      providerHomeTeamId: 'indiana',
      providerAwayTeamId: 'ucla',
      providerHomePoints: 31,
      providerAwayPoints: 21,
    });
    expect(projected).not.toBeNull();
    expect(projected!.gameId).toBe(CANONICAL_ID);
    expect(projected!.homeTeamId).toBe('ucla');
    expect(projected!.awayTeamId).toBe('indiana');
    expect(projected!.homePoints).toBe(21);
    expect(projected!.awayPoints).toBe(31);
    expect(projected!.rawProviderHomePoints).toBe(31);
    expect(projected!.rawProviderAwayPoints).toBe(21);
    expect(projected!.diagnostic.applied).toBe(true);
  });

  it('does not match without providerEventId / kickoff / venue needle', () => {
    const contract = incidentContract();
    expect(
      findOrientationEntryForProviderGame({
        contract,
        season: 2026,
        week: 14,
        providerGame: { ...flippedProvider(), id: undefined },
        providerHomeTeamId: 'indiana',
        providerAwayTeamId: 'ucla',
      })
    ).toBeNull();
    expect(
      findOrientationEntryForProviderGame({
        contract,
        season: 2026,
        week: 14,
        providerGame: { ...flippedProvider(), startDate: '2026-12-06T02:00:00.000Z' },
        providerHomeTeamId: 'indiana',
        providerAwayTeamId: 'ucla',
      })
    ).toBeNull();
    expect(
      findOrientationEntryForProviderGame({
        contract,
        season: 2026,
        week: 14,
        providerGame: { ...flippedProvider(), venue: 'Other Stadium' },
        providerHomeTeamId: 'indiana',
        providerAwayTeamId: 'ucla',
      })
    ).toBeNull();
  });

  it('is a no-op diagnostic when provider already matches canonical orientation', () => {
    const projected = projectScoreOrientation({
      contract: incidentContract(),
      season: 2026,
      week: 14,
      providerGame: originalProvider(),
      providerHomeTeamId: 'ucla',
      providerAwayTeamId: 'indiana',
      providerHomePoints: null,
      providerAwayPoints: null,
    });
    expect(projected!.diagnostic.applied).toBe(false);
    expect(projected!.gameId).toBe(CANONICAL_ID);
  });
});

describe('schedule planner incident reconcile', () => {
  it('writeSafe no-op: flipped provider maps to existing canonical id without creates/updates/db-only', () => {
    const flippedId = buildGameId(2026, 14, 'ucla', 'indiana');
    expect(flippedId).toBe('2026-wk14-ucla-indiana');

    const otherGames: Array<{
      away: string;
      home: string;
      kickoff: string;
      venue: string;
    }> = [
      {
        away: 'jacksonville-state',
        home: 'liberty',
        kickoff: '2026-12-04T23:00:00.000Z',
        venue: 'Williams Stadium (VA)',
      },
    ];

    // Minimal single-game week still exercises the mapping path.
    const plan = planScheduleRollover({
      season: 2026,
      week: 14,
      mode: 'PREVIEW',
      confirmation: '',
      providerGames: [flippedProvider()],
      venueCityByName: new Map([['lucas oil stadium', 'Indianapolis']]),
      providerHttpStatus: 200,
      providerVenueHttpStatus: 200,
      providerCalls: 2,
      fbsTeamIds: buildFbsIds('indiana', 'ucla'),
      existingGames: [
        {
          id: CANONICAL_ID,
          season: 2026,
          week: 14,
          homeTeamId: 'ucla',
          awayTeamId: 'indiana',
          date: new Date(KICKOFF),
          venue: 'Lucas Oil Stadium',
          city: 'Indianapolis',
          neutralSite: true,
          conferenceGame: false,
          homeScore: null,
          awayScore: null,
          status: 'scheduled',
        },
      ],
      teamResolutions: resolutions(),
      orientationContract: incidentContract(),
      generatedAt: '2026-12-07T00:00:00.000Z',
    });

    expect(plan.blockers).toEqual([]);
    expect(plan.writeSafe).toBe(true);
    expect(plan.proposedCreates).toBe(0);
    expect(plan.proposedMetadataUpdates).toBe(0);
    expect(plan.dbOnlyRowCount).toBe(0);
    expect(plan.unchangedIds).toEqual([CANONICAL_ID]);
    expect(plan.orientationReconciliation).toHaveLength(1);
    expect(plan.orientationReconciliation[0].applied).toBe(true);
    expect(plan.orientationReconciliation[0].providerBuiltGameId).toBe(
      flippedId
    );
    expect(plan.normalizedGames[0].id).toBe(CANONICAL_ID);
    expect(plan.normalizedGames[0].homeTeamId).toBe('ucla');
    expect(plan.normalizedGames[0].awayTeamId).toBe('indiana');
    // Raw provider names retained for audit.
    expect(plan.normalizedGames[0].providerHomeName).toBe('Indiana');
    expect(plan.normalizedGames[0].providerAwayName).toBe('UCLA');
    void otherGames;
  });

  it('fails closed if mapping hits but canonical DB row is missing', () => {
    const normalized: NormalizedScheduleGame[] = [
      {
        id: '2026-wk14-ucla-indiana',
        season: 2026,
        week: 14,
        homeTeamId: 'indiana',
        awayTeamId: 'ucla',
        date: new Date(KICKOFF),
        rawKickoff: KICKOFF,
        providerWeek: 14,
        venue: 'Lucas Oil Stadium',
        city: 'Indianapolis',
        neutralSite: true,
        conferenceGame: false,
        providerHomeName: 'Indiana',
        providerAwayName: 'UCLA',
      },
    ];
    const result = reconcileScheduleOrientation({
      contract: incidentContract(),
      season: 2026,
      week: 14,
      providerGames: [flippedProvider()],
      teamResolutions: resolutions(),
      normalized,
      existingGameIds: new Set(),
      existingById: new Map(),
    });
    expect(result.blockers.some((b) => /requires existing canonical/.test(b))).toBe(
      true
    );
  });
});

describe('scores planner incident reconcile', () => {
  it('plans update_to_final with canonical home=21 away=31 and raw provider audit 31/21', async () => {
    const teams: TeamRecord[] = [
      { id: 'indiana', name: 'Indiana' },
      { id: 'ucla', name: 'UCLA' },
    ];
    const normalized = await normalizeProviderScoreGames({
      season: 2026,
      week: 14,
      providerGames: [flippedProvider()],
      teamLookup: fakeLookup(teams),
      aliases: new Map(),
      orientationContract: incidentContract(),
    });
    expect(normalized.blockers).toEqual([]);
    expect(normalized.normalized).toHaveLength(1);
    expect(normalized.normalized[0].gameId).toBe(CANONICAL_ID);
    expect(normalized.normalized[0].homeTeamId).toBe('ucla');
    expect(normalized.normalized[0].awayTeamId).toBe('indiana');
    expect(normalized.normalized[0].homePoints).toBe(21);
    expect(normalized.normalized[0].awayPoints).toBe(31);
    expect(normalized.normalized[0].rawProviderHomePoints).toBe(31);
    expect(normalized.normalized[0].rawProviderAwayPoints).toBe(21);

    const plan = planScoreUpdates({
      season: 2026,
      week: 14,
      mode: 'PREVIEW',
      confirmation: '',
      normalized: normalized.normalized,
      dbGames: [
        {
          id: CANONICAL_ID,
          season: 2026,
          week: 14,
          homeTeamId: 'ucla',
          awayTeamId: 'indiana',
          status: 'scheduled',
          homeScore: null,
          awayScore: null,
        },
      ],
      providerRows: 1,
      providerHttpStatus: 200,
      providerCalls: 1,
      unresolvedTeams: 0,
      duplicateGames: 0,
    });

    expect(plan.writeSafe).toBe(true);
    expect(plan.counts.missingDbGames).toBe(0);
    expect(plan.counts.dbOnlyGames).toBe(0);
    expect(plan.counts.plannedUpdates).toBe(1);
    expect(plan.plannedMutations[0]).toEqual({
      gameId: CANONICAL_ID,
      homeScore: 21,
      awayScore: 31,
      status: 'final',
    });
    expect(plan.games[0].providerHomeScore).toBe(31);
    expect(plan.games[0].providerAwayScore).toBe(21);
    expect(plan.games[0].plannedHomeScore).toBe(21);
    expect(plan.games[0].plannedAwayScore).toBe(31);
    expect(plan.counts.orientationReconciled).toBe(1);
  });

  it('idempotent already_final_same after canonical scores landed', async () => {
    const teams: TeamRecord[] = [
      { id: 'indiana', name: 'Indiana' },
      { id: 'ucla', name: 'UCLA' },
    ];
    const normalized = await normalizeProviderScoreGames({
      season: 2026,
      week: 14,
      providerGames: [flippedProvider()],
      teamLookup: fakeLookup(teams),
      aliases: new Map(),
      orientationContract: incidentContract(),
    });
    const plan = planScoreUpdates({
      season: 2026,
      week: 14,
      mode: 'PREVIEW',
      confirmation: '',
      normalized: normalized.normalized,
      dbGames: [
        {
          id: CANONICAL_ID,
          season: 2026,
          week: 14,
          homeTeamId: 'ucla',
          awayTeamId: 'indiana',
          status: 'final',
          homeScore: 21,
          awayScore: 31,
        },
      ],
      providerRows: 1,
      providerHttpStatus: 200,
      providerCalls: 1,
      unresolvedTeams: 0,
      duplicateGames: 0,
    });
    expect(plan.writeSafe).toBe(true);
    expect(plan.counts.plannedUpdates).toBe(0);
    expect(plan.games[0].action).toBe('already_final_same');
  });
});
