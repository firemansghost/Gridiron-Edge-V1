/**
 * Incident-authorized CFBD provider orientation reconciliation v1.
 * §5: W14 Indiana–UCLA incident regressions + prove other 9 W14 plans unchanged.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  ORIENTATION_RECONCILIATION_CAPABILITY,
  ORIENTATION_RECONCILIATION_CONTRACT_RELATIVE_PATH,
  assertNoDoubleTranspose,
  classifyProviderOrientation,
  findOrientationEntryForProviderGame,
  loadOrientationReconciliationContractFromRepoRoot,
  parseOrientationReconciliationContract,
  projectScoreOrientation,
  reconcileScheduleOrientation,
  resolveProviderKickoffRaw,
  type OrientationReconciliationContract,
} from '../lib/cfbd-provider-orientation-reconciliation-v1';
import { settleOfficialBet } from '../lib/grade-bets-2026';
import { buildGameId } from '../src/preseason/cfbd-schedule-ingest';
import type {
  CfbdProviderGame,
  NormalizedScheduleGame,
  TeamResolutionResult,
} from '../src/preseason/cfbd-schedule-ingest';
import { planScheduleRollover } from '../src/preseason/cfbd-schedule-rollover-2026';
import { EXPECTED_2026_FBS_COUNT } from '../src/preseason/cfbd-schedule-rollover-2026';
import {
  executeAtomicScoreCommitWithNormalized,
  normalizeProviderScoreGames,
  planScoreUpdates,
  verifyScorePostWrite,
} from '../lib/cfbd-scores-2026';
import type { TeamLookup, TeamRecord } from '../src/preseason/cfbd-schedule-ingest';
import {
  mapAdvancedStatsToManagedFields,
  naturalKey,
  planTeamGameStats,
  type CfbdAdvancedGameStatRow,
} from '../src/stats/cfbd-team-game-stats-2026';
import {
  filterEpaThroughCutoff,
  filterGamesThroughCutoff,
  type TransitionEpaRow,
  type TransitionGameRow,
} from '../src/preseason/balanced-v1-transition-timing-eval';
import {
  buildCoreV1LifecycleEvaluation,
  type CoreV1LifecycleInput,
} from '../src/ratings/core-v1-lifecycle';
import { buildBaseFbsFixture } from '../src/preseason/fbs-membership-init';

const ROOT = path.join(__dirname, '../../..');
const CONTRACT_PATH = path.join(
  ROOT,
  ORIENTATION_RECONCILIATION_CONTRACT_RELATIVE_PATH
);
const W14_FIXTURE_PATH = path.join(
  __dirname,
  'fixtures/cfbd-w14-2026-orientation-provider-rows.json'
);

const KICKOFF = '2026-12-06T01:00:00.000Z';
const EVENT_ID = 401869534;
const CANONICAL_ID = '2026-wk14-indiana-ucla';
const FLIPPED_ID = '2026-wk14-ucla-indiana';

function scoreDbRow(overrides: {
  id: string;
  homeTeamId: string;
  awayTeamId: string;
  status?: string;
  homeScore?: number | null;
  awayScore?: number | null;
  date?: Date;
  venue?: string | null;
  neutralSite?: boolean | null;
}) {
  return {
    id: overrides.id,
    season: 2026,
    week: 14,
    homeTeamId: overrides.homeTeamId,
    awayTeamId: overrides.awayTeamId,
    status: overrides.status ?? 'scheduled',
    homeScore: overrides.homeScore ?? null,
    awayScore: overrides.awayScore ?? null,
    date: overrides.date ?? new Date(KICKOFF),
    venue: overrides.venue === undefined ? 'Lucas Oil Stadium' : overrides.venue,
    neutralSite: overrides.neutralSite === undefined ? true : overrides.neutralSite,
  };
}


const TEAM_NAME_TO_ID: Record<string, string> = {
  Indiana: 'indiana',
  UCLA: 'ucla',
  Liberty: 'liberty',
  'Jacksonville State': 'jacksonville-state',
  'Georgia Southern': 'georgia-southern',
  'Louisiana Tech': 'louisiana-tech',
  'Boise State': 'boise-state',
  'San Diego State': 'san-diego-state',
  Utah: 'utah',
  'Texas Tech': 'texas-tech',
  'New Mexico': 'new-mexico',
  'North Dakota State': 'north-dakota-state',
  Buffalo: 'buffalo',
  Toledo: 'toledo',
  Miami: 'miami',
  'Wake Forest': 'wake-forest',
  Georgia: 'georgia',
  Texas: 'texas',
  UTSA: 'utsa',
  'North Texas': 'north-texas',
};

const OTHER_NINE_CANONICAL_IDS = [
  '2026-wk14-jacksonville-state-liberty',
  '2026-wk14-louisiana-tech-georgia-southern',
  '2026-wk14-san-diego-state-boise-state',
  '2026-wk14-texas-tech-utah',
  '2026-wk14-north-dakota-state-new-mexico',
  '2026-wk14-toledo-buffalo',
  '2026-wk14-wake-forest-miami',
  '2026-wk14-texas-georgia',
  '2026-wk14-north-texas-utsa',
] as const;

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

function loadW14ProviderGames(): CfbdProviderGame[] {
  const raw = JSON.parse(fs.readFileSync(W14_FIXTURE_PATH, 'utf8')) as CfbdProviderGame[];
  expect(raw).toHaveLength(10);
  return raw;
}

function flippedProvider(): CfbdProviderGame {
  return {
    id: EVENT_ID,
    season: 2026,
    week: 14,
    seasonType: 'regular',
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

function resolutionsFor(games: CfbdProviderGame[]): Map<string, TeamResolutionResult> {
  const map = new Map<string, TeamResolutionResult>();
  for (const g of games) {
    for (const name of [g.homeTeam, g.awayTeam]) {
      const id = TEAM_NAME_TO_ID[name];
      if (!id) throw new Error(`missing team id mapping for ${name}`);
      map.set(name, resolved(name, id));
    }
  }
  return map;
}

function allTeamRecords(): TeamRecord[] {
  return Object.entries(TEAM_NAME_TO_ID).map(([name, id]) => ({ id, name }));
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

function venueCityByName(games: CfbdProviderGame[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const g of games) {
    if (g.venue) map.set(String(g.venue).toLowerCase(), 'City');
  }
  map.set('lucas oil stadium', 'Indianapolis');
  return map;
}

function existingDbFromProvider(
  games: CfbdProviderGame[],
  resolutions: Map<string, TeamResolutionResult>
) {
  return games.map((g) => {
    const homeId = resolutions.get(g.homeTeam)!.resolvedId!;
    const awayId = resolutions.get(g.awayTeam)!.resolvedId!;
    // Canonical IU/UCLA is original orientation regardless of flipped provider.
    const isIncident =
      g.id === EVENT_ID ||
      (homeId === 'indiana' && awayId === 'ucla') ||
      (homeId === 'ucla' && awayId === 'indiana');
    const canonicalHome = isIncident ? 'ucla' : homeId;
    const canonicalAway = isIncident ? 'indiana' : awayId;
    return {
      id: buildGameId(2026, 14, canonicalAway, canonicalHome),
      season: 2026,
      week: 14,
      homeTeamId: canonicalHome,
      awayTeamId: canonicalAway,
      date: new Date(String(g.startDate)),
      venue: String(g.venue),
      city: g.venue === 'Lucas Oil Stadium' ? 'Indianapolis' : 'City',
      neutralSite: Boolean(g.neutralSite),
      conferenceGame: Boolean(g.conferenceGame),
      homeScore: null,
      awayScore: null,
      status: 'scheduled',
    };
  });
}

describe('CFBD_PROVIDER_ORIENTATION_RECONCILIATION_V1 contract', () => {
  it('loads and validates the committed incident-only contract', () => {
    expect(fs.existsSync(CONTRACT_PATH)).toBe(true);
    const contract = incidentContract();
    expect(contract.capability).toBe(ORIENTATION_RECONCILIATION_CAPABILITY);
    expect(contract.productionAuthorization).toBe('incident_only');
    expect(contract.entries).toHaveLength(1);
    const e = contract.entries[0];
    expect(e.canonicalGameId).toBe(CANONICAL_ID);
    expect(e.providerEventId).toBe(EVENT_ID);
    expect(e.provider).toBe('cfbd');
    expect(e.seasonType).toBe('regular');
    expect(e.venue).toBe('Lucas Oil Stadium');
    expect(e.neutralSite).toBe(true);
    expect(e.kickoffUtc).toBe(KICKOFF);
    expect(e.observedFlippedProviderOrientation.canonicalHomeScore).toBe(21);
    expect(e.observedFlippedProviderOrientation.canonicalAwayScore).toBe(31);
  });

  it('rejects broad, incomplete, or duplicate contracts fail-closed', () => {
    const badAuth = parseOrientationReconciliationContract({
      capability: ORIENTATION_RECONCILIATION_CAPABILITY,
      version: 1,
      productionAuthorization: 'always_on',
      entries: [],
    });
    expect(badAuth.ok).toBe(false);

    const missingVenue = parseOrientationReconciliationContract({
      capability: ORIENTATION_RECONCILIATION_CAPABILITY,
      version: 1,
      authority: 'x',
      productionAuthorization: 'incident_only',
      entries: [
        {
          id: 'bad',
          provider: 'cfbd',
          season: 2026,
          week: 14,
          seasonType: 'regular',
          providerEventId: EVENT_ID,
          canonicalGameId: CANONICAL_ID,
          canonicalAwayTeamId: 'indiana',
          canonicalHomeTeamId: 'ucla',
          kickoffUtc: KICKOFF,
          neutralSite: true,
          originalProviderOrientation: {
            homeTeamId: 'ucla',
            awayTeamId: 'indiana',
          },
          observedFlippedProviderOrientation: {
            homeTeamId: 'indiana',
            awayTeamId: 'ucla',
          },
        },
      ],
    });
    expect(missingVenue.ok).toBe(false);

    const tzLess = parseOrientationReconciliationContract({
      capability: ORIENTATION_RECONCILIATION_CAPABILITY,
      version: 1,
      authority: 'x',
      productionAuthorization: 'incident_only',
      entries: [
        {
          id: 'bad-tz',
          provider: 'cfbd',
          season: 2026,
          week: 14,
          seasonType: 'regular',
          providerEventId: 1,
          canonicalGameId: '2026-wk14-a-b',
          canonicalAwayTeamId: 'a',
          canonicalHomeTeamId: 'b',
          kickoffUtc: '2026-12-06T01:00:00.000',
          venue: 'X',
          neutralSite: true,
          originalProviderOrientation: { homeTeamId: 'b', awayTeamId: 'a' },
          observedFlippedProviderOrientation: {
            homeTeamId: 'a',
            awayTeamId: 'b',
          },
        },
      ],
    });
    expect(tzLess.ok).toBe(false);
  });
});

describe('orientation matching + score projection', () => {
  it('matches flipped B1G championship and maps UCLA home 21 / Indiana away 31', () => {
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
    expect(projected.kind).toBe('projected');
    if (projected.kind !== 'projected') return;
    expect(projected.projection.gameId).toBe(CANONICAL_ID);
    expect(projected.projection.homeTeamId).toBe('ucla');
    expect(projected.projection.awayTeamId).toBe('indiana');
    expect(projected.projection.homePoints).toBe(21);
    expect(projected.projection.awayPoints).toBe(31);
    expect(projected.projection.rawProviderHomePoints).toBe(31);
    expect(projected.projection.rawProviderAwayPoints).toBe(21);
    expect(projected.projection.diagnostic.applied).toBe(true);
  });

  it('fail-closes on missing/inconsistent evidence instead of ordinary match', () => {
    const contract = incidentContract();
    const cases: Array<{ label: string; game: CfbdProviderGame }> = [
      { label: 'missing event id', game: { ...flippedProvider(), id: undefined } },
      {
        label: 'wrong kickoff',
        game: { ...flippedProvider(), startDate: '2026-12-06T02:00:00.000Z' },
      },
      {
        label: 'wrong venue',
        game: { ...flippedProvider(), venue: 'Other Stadium' },
      },
      {
        label: 'missing neutralSite',
        game: { ...flippedProvider(), neutralSite: undefined },
      },
      {
        label: 'neutralSite false',
        game: { ...flippedProvider(), neutralSite: false },
      },
      {
        label: 'wrong seasonType',
        game: { ...flippedProvider(), seasonType: 'postseason' },
      },
      {
        label: 'timezone-less kickoff',
        game: { ...flippedProvider(), startDate: '2026-12-06T01:00:00.000' },
      },
    ];
    for (const c of cases) {
      const classified = classifyProviderOrientation({
        contract,
        season: 2026,
        week: 14,
        providerGame: c.game,
        providerHomeTeamId: 'indiana',
        providerAwayTeamId: 'ucla',
      });
      expect(classified.kind).toBe('blocked');
    }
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
    expect(projected.kind).toBe('projected');
    if (projected.kind !== 'projected') return;
    expect(projected.projection.diagnostic.applied).toBe(false);
    expect(projected.projection.gameId).toBe(CANONICAL_ID);
  });
});

describe('schedule planner incident reconcile', () => {
  it('writeSafe no-op: flipped provider maps to existing canonical id without creates/updates/db-only', () => {
    expect(FLIPPED_ID).toBe(buildGameId(2026, 14, 'ucla', 'indiana'));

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
      teamResolutions: resolutionsFor([flippedProvider()]),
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
    expect(plan.orientationReconciliation[0].providerBuiltGameId).toBe(FLIPPED_ID);
    expect(plan.normalizedGames[0].id).toBe(CANONICAL_ID);
    expect(plan.normalizedGames[0].homeTeamId).toBe('ucla');
    expect(plan.normalizedGames[0].awayTeamId).toBe('indiana');
    expect(plan.normalizedGames[0].providerHomeName).toBe('Indiana');
    expect(plan.normalizedGames[0].providerAwayName).toBe('UCLA');
  });

  it('fails closed if mapping hits but canonical DB row is missing', () => {
    const normalized: NormalizedScheduleGame[] = [
      {
        id: FLIPPED_ID,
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
      teamResolutions: resolutionsFor([flippedProvider()]),
      normalized,
      existingGameIds: new Set(),
      existingById: new Map(),
    });
    expect(result.blockers.some((b) => /requires existing canonical/.test(b))).toBe(
      true
    );
  });

  it('fails closed when existing canonical kickoff/venue/neutralSite drift', () => {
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
          date: new Date('2026-12-06T02:00:00.000Z'),
          venue: 'Wrong Venue',
          city: 'Indianapolis',
          neutralSite: false,
          conferenceGame: false,
          homeScore: null,
          awayScore: null,
          status: 'scheduled',
        },
      ],
      teamResolutions: resolutionsFor([flippedProvider()]),
      orientationContract: incidentContract(),
      generatedAt: '2026-12-07T00:00:00.000Z',
    });
    expect(plan.writeSafe).toBe(false);
    expect(plan.blockers.some((b) => /Game\.date|Game\.venue|Game\.neutralSite/.test(b))).toBe(
      true
    );
  });
});

describe('scores planner incident reconcile', () => {
  it('plans update_to_final with canonical home=21 away=31 and raw provider audit 31/21', async () => {
    const normalized = await normalizeProviderScoreGames({
      season: 2026,
      week: 14,
      providerGames: [flippedProvider()],
      teamLookup: fakeLookup(allTeamRecords()),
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
        scoreDbRow({
          id: CANONICAL_ID,
          homeTeamId: 'ucla',
          awayTeamId: 'indiana',
        }),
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

  it('blocks ordinary flipped ingestion when mapping evidence is incomplete', async () => {
    const normalized = await normalizeProviderScoreGames({
      season: 2026,
      week: 14,
      providerGames: [{ ...flippedProvider(), venue: 'Other Stadium' }],
      teamLookup: fakeLookup(allTeamRecords()),
      aliases: new Map(),
      orientationContract: incidentContract(),
    });
    expect(normalized.blockers.length).toBeGreaterThan(0);
    expect(normalized.normalized.find((g) => g.gameId === FLIPPED_ID)).toBeUndefined();
    expect(normalized.normalized.find((g) => g.gameId === CANONICAL_ID)).toBeUndefined();
  });

  it('txn + post-write identity checks reject flipped id / double transpose', async () => {
    const normalized = await normalizeProviderScoreGames({
      season: 2026,
      week: 14,
      providerGames: [flippedProvider()],
      teamLookup: fakeLookup(allTeamRecords()),
      aliases: new Map(),
      orientationContract: incidentContract(),
    });
    const plan = planScoreUpdates({
      season: 2026,
      week: 14,
      mode: 'COMMIT',
      confirmation: 'WRITE_2026_WEEK_14_SCORES',
      normalized: normalized.normalized,
      dbGames: [
        scoreDbRow({
          id: CANONICAL_ID,
          homeTeamId: 'ucla',
          awayTeamId: 'indiana',
        }),
      ],
      providerRows: 1,
      providerHttpStatus: 200,
      providerCalls: 1,
      unresolvedTeams: 0,
      duplicateGames: 0,
    });
    expect(plan.writeSafe).toBe(true);

    const written: Array<{
      gameId: string;
      homeScore: number;
      awayScore: number;
      status: 'final';
    }> = [];
    const result = await executeAtomicScoreCommitWithNormalized({
      plan,
      normalized: normalized.normalized,
      reReadDbGames: async () => [
        scoreDbRow({
          id: CANONICAL_ID,
          homeTeamId: 'ucla',
          awayTeamId: 'indiana',
        }),
      ],
      updateGameScores: async (row) => {
        written.push(row);
      },
    });
    expect(result.updateCount).toBe(1);
    expect(written[0]).toEqual({
      gameId: CANONICAL_ID,
      homeScore: 21,
      awayScore: 31,
      status: 'final',
    });

    const verification = verifyScorePostWrite({
      normalized: normalized.normalized,
      dbGamesBefore: [
        scoreDbRow({
          id: CANONICAL_ID,
          homeTeamId: 'ucla',
          awayTeamId: 'indiana',
        }),
      ],
      dbGamesAfter: [
        scoreDbRow({
          id: CANONICAL_ID,
          homeTeamId: 'ucla',
          awayTeamId: 'indiana',
          status: 'final',
          homeScore: 21,
          awayScore: 31,
        }),
      ],
    });
    expect(verification.ok).toBe(true);

    const badPost = verifyScorePostWrite({
      normalized: normalized.normalized,
      dbGamesBefore: [
        scoreDbRow({
          id: CANONICAL_ID,
          homeTeamId: 'ucla',
          awayTeamId: 'indiana',
        }),
      ],
      dbGamesAfter: [
        scoreDbRow({
          id: CANONICAL_ID,
          homeTeamId: 'ucla',
          awayTeamId: 'indiana',
          status: 'final',
          homeScore: 31,
          awayScore: 21,
        }),
      ],
    });
    expect(badPost.ok).toBe(false);
    expect(badPost.reasons.some((r) => /double-transpose|score mismatch/.test(r))).toBe(
      true
    );
  });

  it('idempotent already_final_same after canonical scores landed', async () => {
    const normalized = await normalizeProviderScoreGames({
      season: 2026,
      week: 14,
      providerGames: [flippedProvider()],
      teamLookup: fakeLookup(allTeamRecords()),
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
        scoreDbRow({
          id: CANONICAL_ID,
          homeTeamId: 'ucla',
          awayTeamId: 'indiana',
          status: 'final',
          homeScore: 21,
          awayScore: 31,
        }),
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

describe('§5 W14 full-slate regressions (incident + other 9 unchanged)', () => {
  it('schedules: remaps IU/UCLA only; other 9 remain unchanged no-ops', () => {
    const providerGames = loadW14ProviderGames();
    const teamResolutions = resolutionsFor(providerGames);
    const existingGames = existingDbFromProvider(providerGames, teamResolutions);
    const fbsIds = buildFbsIds(
      ...Array.from(new Set(Object.values(TEAM_NAME_TO_ID)))
    );

    const emptyContract: OrientationReconciliationContract = {
      capability: ORIENTATION_RECONCILIATION_CAPABILITY,
      version: 1,
      authority: 'version_controlled_incident_mapping',
      productionAuthorization: 'incident_only',
      entries: [],
    };

    const baseline = planScheduleRollover({
      season: 2026,
      week: 14,
      mode: 'PREVIEW',
      confirmation: '',
      providerGames,
      venueCityByName: venueCityByName(providerGames),
      providerHttpStatus: 200,
      providerVenueHttpStatus: 200,
      providerCalls: 2,
      fbsTeamIds: fbsIds,
      existingGames,
      teamResolutions,
      orientationContract: emptyContract,
      generatedAt: '2026-12-07T00:00:00.000Z',
    });
    // Without contract: flip invents create + db-only blocker.
    expect(baseline.writeSafe).toBe(false);
    expect(baseline.plannedCreateIds).toContain(FLIPPED_ID);
    expect(baseline.dbOnlyIds).toContain(CANONICAL_ID);

    const reconciled = planScheduleRollover({
      season: 2026,
      week: 14,
      mode: 'PREVIEW',
      confirmation: '',
      providerGames,
      venueCityByName: venueCityByName(providerGames),
      providerHttpStatus: 200,
      providerVenueHttpStatus: 200,
      providerCalls: 2,
      fbsTeamIds: fbsIds,
      existingGames,
      teamResolutions,
      orientationContract: incidentContract(),
      generatedAt: '2026-12-07T00:00:00.000Z',
    });

    expect(reconciled.blockers).toEqual([]);
    expect(reconciled.writeSafe).toBe(true);
    expect(reconciled.proposedCreates).toBe(0);
    expect(reconciled.proposedMetadataUpdates).toBe(0);
    expect(reconciled.dbOnlyRowCount).toBe(0);
    expect(reconciled.plannedCreateIds).toEqual([]);
    expect(new Set(reconciled.unchangedIds)).toEqual(
      new Set([...OTHER_NINE_CANONICAL_IDS, CANONICAL_ID])
    );
    expect(reconciled.orientationReconciliation).toHaveLength(1);
    expect(reconciled.orientationReconciliation[0].canonicalGameId).toBe(
      CANONICAL_ID
    );
    expect(reconciled.orientationReconciliation[0].applied).toBe(true);

    for (const id of OTHER_NINE_CANONICAL_IDS) {
      expect(baseline.unchangedIds).toContain(id);
      expect(reconciled.unchangedIds).toContain(id);
      expect(baseline.plannedCreateIds).not.toContain(id);
      expect(baseline.plannedUpdateIds).not.toContain(id);
      expect(reconciled.plannedCreateIds).not.toContain(id);
      expect(reconciled.plannedUpdateIds).not.toContain(id);
    }
  });

  it('scores: remaps IU/UCLA to 21/31; other 9 planned scores unchanged vs provider slots', async () => {
    const providerGames = loadW14ProviderGames();
    const teams = allTeamRecords();
    const teamResolutions = resolutionsFor(providerGames);
    const existingGames = existingDbFromProvider(providerGames, teamResolutions);

    const normalized = await normalizeProviderScoreGames({
      season: 2026,
      week: 14,
      providerGames,
      teamLookup: fakeLookup(teams),
      aliases: new Map(),
      orientationContract: incidentContract(),
    });
    expect(normalized.blockers).toEqual([]);
    expect(normalized.normalized).toHaveLength(10);
    expect(normalized.normalized.find((g) => g.gameId === FLIPPED_ID)).toBeUndefined();

    const incident = normalized.normalized.find((g) => g.gameId === CANONICAL_ID)!;
    expect(incident.homePoints).toBe(21);
    expect(incident.awayPoints).toBe(31);
    expect(incident.rawProviderHomePoints).toBe(31);
    expect(incident.rawProviderAwayPoints).toBe(21);

    const dbGames = existingGames.map((g) => ({
      id: g.id,
      season: g.season,
      week: g.week,
      homeTeamId: g.homeTeamId,
      awayTeamId: g.awayTeamId,
      status: 'scheduled' as const,
      homeScore: null,
      awayScore: null,
      date: g.date,
      venue: g.venue,
      neutralSite: g.neutralSite,
    }));

    const plan = planScoreUpdates({
      season: 2026,
      week: 14,
      mode: 'PREVIEW',
      confirmation: '',
      normalized: normalized.normalized,
      dbGames,
      providerRows: providerGames.length,
      providerHttpStatus: 200,
      providerCalls: 1,
      unresolvedTeams: 0,
      duplicateGames: 0,
    });

    expect(plan.writeSafe).toBe(true);
    expect(plan.counts.plannedUpdates).toBe(10);
    expect(plan.plannedMutations.find((m) => m.gameId === CANONICAL_ID)).toEqual({
      gameId: CANONICAL_ID,
      homeScore: 21,
      awayScore: 31,
      status: 'final',
    });
    expect(plan.plannedMutations.find((m) => m.gameId === FLIPPED_ID)).toBeUndefined();

    for (const g of providerGames) {
      if (g.id === EVENT_ID) continue;
      const homeId = TEAM_NAME_TO_ID[g.homeTeam];
      const awayId = TEAM_NAME_TO_ID[g.awayTeam];
      const gameId = buildGameId(2026, 14, awayId, homeId);
      expect(OTHER_NINE_CANONICAL_IDS).toContain(gameId as (typeof OTHER_NINE_CANONICAL_IDS)[number]);
      const mutation = plan.plannedMutations.find((m) => m.gameId === gameId);
      expect(mutation).toEqual({
        gameId,
        homeScore: g.homePoints,
        awayScore: g.awayPoints,
        status: 'final',
      });
    }
  });
});

describe('remaining CONDITIONAL ACCEPT score-path guards', () => {
  it('rejects conflicting startDate vs start_date (no silent preference)', () => {
    const resolved = resolveProviderKickoffRaw({
      ...flippedProvider(),
      startDate: KICKOFF,
      start_date: '2026-12-06T02:00:00.000Z',
    });
    expect(resolved.ok).toBe(false);
    if (resolved.ok === false) {
      expect(resolved.reason).toMatch(/conflicting provider kickoff/);
    }
    const classified = classifyProviderOrientation({
      contract: incidentContract(),
      season: 2026,
      week: 14,
      providerGame: {
        ...flippedProvider(),
        startDate: KICKOFF,
        start_date: '2026-12-06T02:00:00.000Z',
      },
      providerHomeTeamId: 'indiana',
      providerAwayTeamId: 'ucla',
    });
    expect(classified.kind).toBe('blocked');
  });

  it('equal-score flip still maps by team identity and does not false-positive double-transpose', () => {
    const entry = incidentContract().entries[0];
    const guard = assertNoDoubleTranspose({
      entry,
      applied: true,
      providerHomeTeamId: 'indiana',
      providerAwayTeamId: 'ucla',
      providerHomePoints: 21,
      providerAwayPoints: 21,
      canonicalHomePoints: 21,
      canonicalAwayPoints: 21,
    });
    expect(guard).toBeNull();

    const projected = projectScoreOrientation({
      contract: incidentContract(),
      season: 2026,
      week: 14,
      providerGame: {
        ...flippedProvider(),
        homePoints: 21,
        awayPoints: 21,
      },
      providerHomeTeamId: 'indiana',
      providerAwayTeamId: 'ucla',
      providerHomePoints: 21,
      providerAwayPoints: 21,
    });
    expect(projected.kind).toBe('projected');
    if (projected.kind !== 'projected') return;
    expect(projected.projection.homePoints).toBe(21);
    expect(projected.projection.awayPoints).toBe(21);
    expect(projected.projection.diagnostic.applied).toBe(true);
  });

  it('score PREVIEW/COMMIT plan fail-closes on canonical venue drift with zero planned mutations', async () => {
    const normalized = await normalizeProviderScoreGames({
      season: 2026,
      week: 14,
      providerGames: [flippedProvider()],
      teamLookup: fakeLookup(allTeamRecords()),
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
        scoreDbRow({
          id: CANONICAL_ID,
          homeTeamId: 'ucla',
          awayTeamId: 'indiana',
          venue: 'Wrong Venue',
        }),
      ],
      providerRows: 1,
      providerHttpStatus: 200,
      providerCalls: 1,
      unresolvedTeams: 0,
      duplicateGames: 0,
      orientationContract: incidentContract(),
    });
    expect(plan.writeSafe).toBe(false);
    expect(plan.plannedMutations).toEqual([]);
    expect(plan.blockers.some((b) => /Game\.venue/.test(b))).toBe(true);

    let mutateCalls = 0;
    await expect(
      executeAtomicScoreCommitWithNormalized({
        plan: {
          ...plan,
          mode: 'COMMIT',
          confirmationValid: true,
          expectedConfirmation: 'WRITE_2026_WEEK_14_SCORES',
        },
        normalized: normalized.normalized,
        reReadDbGames: async () => [
          scoreDbRow({
            id: CANONICAL_ID,
            homeTeamId: 'ucla',
            awayTeamId: 'indiana',
            venue: 'Wrong Venue',
          }),
        ],
        updateGameScores: async () => {
          mutateCalls += 1;
        },
      })
    ).rejects.toThrow(/score safety failed|Game\.venue/);
    expect(mutateCalls).toBe(0);
  });
});

describe('incident consumer regressions (grade / TGS / neutral lifecycle)', () => {
  it('grades UCLA HOME bets on preserved canonical scores home=21 away=31', () => {
    const ml = settleOfficialBet({
      id: 'w14-ucla-ml',
      season: 2026,
      week: 14,
      gameId: CANONICAL_ID,
      marketType: 'moneyline',
      side: 'home',
      modelPrice: -110,
      closePrice: -105,
      stake: 100,
      result: null,
      pnl: null,
      clv: null,
      strategyTag: 'official_flat_100',
      source: 'strategy_run',
      game: {
        id: CANONICAL_ID,
        season: 2026,
        week: 14,
        status: 'final',
        homeScore: 21,
        awayScore: 31,
      },
    });
    expect(ml.ok).toBe(true);
    if (ml.ok) {
      // margin = 21-31 = -10 → home moneyline loses
      expect(ml.result).toBe('loss');
    }

    const spread = settleOfficialBet({
      id: 'w14-ucla-spread',
      season: 2026,
      week: 14,
      gameId: CANONICAL_ID,
      marketType: 'spread',
      side: 'home',
      modelPrice: 3.5,
      closePrice: 3.5,
      stake: 100,
      result: null,
      pnl: null,
      clv: null,
      strategyTag: 'official_flat_100',
      source: 'strategy_run',
      game: {
        id: CANONICAL_ID,
        season: 2026,
        week: 14,
        status: 'final',
        homeScore: 21,
        awayScore: 31,
      },
    });
    expect(spread.ok).toBe(true);
    if (spread.ok) {
      // home +3.5 with margin -10 → loss
      expect(spread.result).toBe('loss');
    }
  });

  it('TGS planTeamGameStats unordered pair match lands flipped provider rows on canonical indiana-ucla', () => {
    const fbs = buildFbsIds('ucla', 'indiana');
    const dbGames = [
      {
        id: CANONICAL_ID,
        season: 2026,
        week: 14,
        homeTeamId: 'ucla',
        awayTeamId: 'indiana',
        status: 'final',
      },
    ];
    // Provider advanced rows follow the flipped CFBD orientation (Indiana home /
    // UCLA away labels) while omitting homeAway — planner must unordered-pair
    // match onto the preserved canonical Game id.
    const indianaRow: CfbdAdvancedGameStatRow = {
      season: 2026,
      week: 14,
      team: 'Indiana',
      opponent: 'UCLA',
      gameId: EVENT_ID,
      seasonType: 'regular',
      offense: {
        yardsPerPlay: 6.2,
        successRate: 0.48,
        ppa: 0.25,
        secondsPerPlay: 24,
        yardsPerPass: 8.0,
        yardsPerRush: 4.5,
      },
      defense: {
        yardsPerPlay: 5.0,
        successRate: 0.36,
        ppa: -0.1,
        yardsPerPass: 6.5,
        yardsPerRush: 3.8,
      },
    };
    const uclaRow: CfbdAdvancedGameStatRow = {
      season: 2026,
      week: 14,
      team: 'UCLA',
      opponent: 'Indiana',
      gameId: EVENT_ID,
      seasonType: 'regular',
      offense: {
        yardsPerPlay: 5.4,
        successRate: 0.41,
        ppa: 0.08,
        secondsPerPlay: 27,
        yardsPerPass: 7.2,
        yardsPerRush: 3.9,
      },
      defense: {
        yardsPerPlay: 5.8,
        successRate: 0.4,
        ppa: 0.05,
        yardsPerPass: 7.5,
        yardsPerRush: 4.1,
      },
    };
    const plan = planTeamGameStats({
      season: 2026,
      week: 14,
      mode: 'PREVIEW',
      confirmation: '',
      providerRows: [indianaRow, uclaRow],
      providerHttpStatus: 200,
      providerCalls: 1,
      dbGames,
      existingStats: [],
      fbsTeamIds: fbs,
      teamResolutions: new Map([
        ['Indiana', resolved('Indiana', 'indiana')],
        ['UCLA', resolved('UCLA', 'ucla')],
      ]),
    });
    expect(plan.writeSafe).toBe(true);
    expect(plan.counts.expectedFbsParticipantRows).toBe(2);
    expect(plan.counts.proposedCreates).toBe(2);
    expect(plan.counts.missingExpectedKeys).toBe(0);
    expect(plan.plannedCreates.map((m) => m.gameId).sort()).toEqual([
      CANONICAL_ID,
      CANONICAL_ID,
    ]);
    expect(plan.plannedCreates.map((m) => m.teamId).sort()).toEqual([
      'indiana',
      'ucla',
    ]);
    expect(
      plan.plannedCreates
        .map((m) => naturalKey(m.gameId, m.teamId))
        .sort()
    ).toEqual(
      [naturalKey(CANONICAL_ID, 'indiana'), naturalKey(CANONICAL_ID, 'ucla')].sort()
    );
    // Mapped managed fields come from the provider row for that team identity.
    const indianaCreate = plan.plannedCreates.find((m) => m.teamId === 'indiana');
    const uclaCreate = plan.plannedCreates.find((m) => m.teamId === 'ucla');
    expect(indianaCreate?.fields.epaOff).toBe(
      mapAdvancedStatsToManagedFields(indianaRow).epaOff
    );
    expect(uclaCreate?.fields.epaOff).toBe(
      mapAdvancedStatsToManagedFields(uclaRow).epaOff
    );
  });

  it('neutral-site championship stays in Core V1 lifecycle EPA-eligible finals through week 14', () => {
    // TransitionGameRow has no neutralSite field — Core V1 lifecycle eligibility
    // uses filterGamesThroughCutoff / filterEpaThroughCutoff keyed by Game.id.
    const championship: TransitionGameRow = {
      gameId: CANONICAL_ID,
      week: 14,
      date: KICKOFF,
      status: 'final',
      homeTeamId: 'ucla',
      awayTeamId: 'indiana',
      homeScore: 21,
      awayScore: 31,
    };
    const nonFinalNoise: TransitionGameRow = {
      gameId: '2026-wk14-noise-scheduled',
      week: 14,
      date: KICKOFF,
      status: 'scheduled',
      homeTeamId: 'ucla',
      awayTeamId: 'indiana',
      homeScore: 0,
      awayScore: 0,
    };
    const flippedIdNoise: TransitionGameRow = {
      gameId: FLIPPED_ID,
      week: 14,
      date: KICKOFF,
      status: 'final',
      homeTeamId: 'indiana',
      awayTeamId: 'ucla',
      homeScore: 31,
      awayScore: 21,
    };
    // Authoritative 2026 FBS set used by Core V1 lifecycle (includes NDSU/Sac State).
    const fbs = [
      'north-dakota-state',
      'sacramento-state',
      'ucla',
      'indiana',
      ...buildBaseFbsFixture(136).filter(
        (id) =>
          id !== 'ucla' &&
          id !== 'indiana' &&
          id !== 'north-dakota-state' &&
          id !== 'sacramento-state'
      ),
    ].slice(0, EXPECTED_2026_FBS_COUNT);
    const fbsSet = new Set(fbs.map((id) => id.toLowerCase()));

    const through14 = filterGamesThroughCutoff(
      [championship, nonFinalNoise, flippedIdNoise],
      14
    ).filter(
      (g) =>
        fbsSet.has(g.homeTeamId.toLowerCase()) ||
        fbsSet.has(g.awayTeamId.toLowerCase())
    );
    expect(through14.map((g) => g.gameId).sort()).toEqual(
      [CANONICAL_ID, FLIPPED_ID].sort()
    );
    expect(through14.some((g) => g.gameId === CANONICAL_ID)).toBe(true);

    const epaRows: TransitionEpaRow[] = [
      {
        gameId: CANONICAL_ID,
        week: 14,
        teamId: 'ucla',
        epaOff: 0.08,
        epaDef: 0.05,
      },
      {
        gameId: CANONICAL_ID,
        week: 14,
        teamId: 'indiana',
        epaOff: 0.25,
        epaDef: -0.1,
      },
      {
        gameId: FLIPPED_ID,
        week: 14,
        teamId: 'indiana',
        epaOff: 0.99,
        epaDef: 0.99,
      },
      {
        gameId: 'future-only',
        week: 15,
        teamId: 'ucla',
        epaOff: 1,
        epaDef: 1,
      },
    ];
    const epaThrough = filterEpaThroughCutoff(epaRows, through14, 14);
    expect(epaThrough.every((e) => e.gameId !== 'future-only')).toBe(true);
    expect(
      epaThrough
        .filter((e) => e.gameId === CANONICAL_ID)
        .map((e) => e.teamId)
        .sort()
    ).toEqual(['indiana', 'ucla']);

    // Evaluate lifecycle at completedThroughWeek=1 with the preserved championship
    // Game.id present among week-1 finals (neutralSite is not a lifecycle input field).
    const talentRows = fbs.map((teamId, i) => ({
      teamId,
      talentComposite: 400 + i * 2,
    }));
    const week1Games: TransitionGameRow[] = [];
    for (let i = 0; i + 1 < fbs.length; i += 2) {
      const a = fbs[i];
      const b = fbs[i + 1];
      const isIncidentPair =
        (a === 'ucla' && b === 'indiana') || (a === 'indiana' && b === 'ucla');
      week1Games.push({
        gameId: isIncidentPair ? CANONICAL_ID : `pad-w1-${a}-${b}`,
        week: 1,
        date: '2026-09-01T19:00:00.000Z',
        status: 'final',
        homeTeamId: isIncidentPair ? 'ucla' : a,
        awayTeamId: isIncidentPair ? 'indiana' : b,
        homeScore: isIncidentPair ? 21 : 24,
        awayScore: isIncidentPair ? 31 : 17,
      });
    }
    // Guarantee the championship identity is present even if pairing order changes.
    if (!week1Games.some((g) => g.gameId === CANONICAL_ID)) {
      week1Games.push({
        gameId: CANONICAL_ID,
        week: 1,
        date: '2026-09-01T19:00:00.000Z',
        status: 'final',
        homeTeamId: 'ucla',
        awayTeamId: 'indiana',
        homeScore: 21,
        awayScore: 31,
      });
    }
    const epaForEval: TransitionEpaRow[] = [];
    for (const g of week1Games) {
      epaForEval.push({
        gameId: g.gameId,
        week: g.week,
        teamId: g.homeTeamId,
        epaOff: 0.1,
        epaDef: -0.05,
      });
      epaForEval.push({
        gameId: g.gameId,
        week: g.week,
        teamId: g.awayTeamId,
        epaOff: 0.05,
        epaDef: 0.02,
      });
    }
    const input: CoreV1LifecycleInput = {
      season: 2026,
      completedThroughWeek: 1,
      mode: 'PREVIEW',
      confirmation: '',
      fbsIds: fbs,
      talentRows,
      games: week1Games,
      epaRows: epaForEval,
      existingV1FbsRows: 0,
      existingV1TeamIds: [],
    };
    const evalResult = buildCoreV1LifecycleEvaluation(input);
    expect(evalResult.blockers).toEqual([]);
    expect(evalResult.ok).toBe(true);
    const eligibleIds = filterGamesThroughCutoff(week1Games, 1)
      .filter(
        (g) =>
          fbsSet.has(g.homeTeamId.toLowerCase()) &&
          fbsSet.has(g.awayTeamId.toLowerCase())
      )
      .map((g) => g.gameId);
    expect(eligibleIds).toContain(CANONICAL_ID);
    expect(eligibleIds).not.toContain(FLIPPED_ID);
    expect(evalResult.epaEligibleGameCount).toBe(eligibleIds.length);
  });
});
