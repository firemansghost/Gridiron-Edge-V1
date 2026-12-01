/**
 * Phase A season readiness audit — pure unit tests (no DB/network).
 * Includes W11–13 failure-mode fixture + Bobby hardenings (v2).
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  ACTIVE_WEEK_CONFIG_RELATIVE_PATH,
  SCORE_GRACE_HOURS,
  MARKET_FRESHNESS_ENFORCE_HOURS,
  auditSeasonReadiness,
  formatSeasonReadinessMarkdown,
  loadAutomationReportHintsFromDisk,
  parseActiveWeekConfig,
  parseSeasonReadinessArgs,
  type ActiveWeekConfig,
  type SeasonReadinessReadStore,
  type ReadinessGameRow,
  type ReadinessBetRow,
  type ReadinessTeamGameStatRow,
  type ReadinessShadowCaptureRun,
  type ReadinessShadowPredictionRow,
  type ReadinessMarketFreshnessRow,
  type ReadinessClosingCoverageRow,
  type ReadinessRatingsFingerprint,
} from '../src/ops/season-readiness-audit';

const ROOT = path.resolve(__dirname, '../../..');

function activeWeek(week: number, updatedDate = '2026-11-03'): ActiveWeekConfig {
  return {
    capability: 'generic_shadow_t30_active_week_2026',
    season: 2026,
    week,
    updatedDate,
    authority: 'version_controlled_active_week',
  };
}

function game(
  partial: Partial<ReadinessGameRow> & Pick<ReadinessGameRow, 'id' | 'week' | 'date'>
): ReadinessGameRow {
  return {
    season: 2026,
    status: partial.homeScore != null ? 'final' : 'scheduled',
    homeScore: null,
    awayScore: null,
    homeTeamId: partial.homeTeamId ?? `${partial.id}-home`,
    awayTeamId: partial.awayTeamId ?? `${partial.id}-away`,
    ...partial,
  };
}

function tgsBoth(
  gameId: string,
  week: number,
  opts?: { epaOff?: number; epaDef?: number }
): ReadinessTeamGameStatRow[] {
  const epaOff = opts?.epaOff ?? 0.1;
  const epaDef = opts?.epaDef ?? -0.1;
  return [
    {
      gameId,
      season: 2026,
      week,
      teamId: `${gameId}-home`,
      epaOff,
      epaDef,
    },
    {
      gameId,
      season: 2026,
      week,
      teamId: `${gameId}-away`,
      epaOff: -epaOff,
      epaDef: -epaDef,
    },
  ];
}

function memoryStore(input: {
  games: ReadinessGameRow[];
  tgs?: ReadinessTeamGameStatRow[];
  bets?: ReadinessBetRow[];
  ratings?: ReadinessRatingsFingerprint | null;
  shadows?: ReadinessShadowCaptureRun[];
  preds?: ReadinessShadowPredictionRow[];
  closings?: ReadinessClosingCoverageRow[];
  markets?: ReadinessMarketFreshnessRow[];
}): SeasonReadinessReadStore {
  return {
    async loadGames() {
      return input.games;
    },
    async loadTeamGameStats() {
      return input.tgs || [];
    },
    async loadOfficialBets() {
      return input.bets || [];
    },
    async loadCoreRatingsFingerprint() {
      return input.ratings === undefined ? null : input.ratings;
    },
    async loadShadowCaptureRuns() {
      return input.shadows || [];
    },
    async loadShadowPredictions() {
      return input.preds || [];
    },
    async loadClosingCoverageForGames(gameIds) {
      return (input.closings || []).filter((c) => gameIds.includes(c.gameId));
    },
    async loadMarketFreshness() {
      return input.markets || [];
    },
  };
}

function completeShadow(
  partial: Partial<ReadinessShadowCaptureRun> &
    Pick<ReadinessShadowCaptureRun, 'id' | 'week' | 'modelDefinitionId'>
): ReadinessShadowCaptureRun {
  return {
    season: 2026,
    captureContext: 'test',
    status: 'COMPLETE',
    repoCommitSha: 'deadbeef',
    totalGames: 1,
    availableCount: 1,
    unavailableCount: 0,
    ...partial,
  };
}

/** Nov 30 pre-catchup stall: active week stuck at 10; W12 unscored+ungraded; W13 empty closeout; W14 absent. */
function buildW11W13FailureFixture(asOf: Date) {
  const games: ReadinessGameRow[] = [
    game({
      id: '2026-wk10-a-b',
      week: 10,
      date: '2026-11-08T17:00:00.000Z',
      status: 'final',
      homeScore: 21,
      awayScore: 17,
    }),
    game({
      id: '2026-wk11-c-d',
      week: 11,
      date: '2026-11-15T17:00:00.000Z',
      status: 'final',
      homeScore: 28,
      awayScore: 14,
    }),
    game({
      id: '2026-wk12-e-f',
      week: 12,
      date: '2026-11-22T17:00:00.000Z',
      status: 'scheduled',
      homeScore: null,
      awayScore: null,
    }),
    game({
      id: '2026-wk12-g-h',
      week: 12,
      date: '2026-11-22T20:00:00.000Z',
      status: 'scheduled',
      homeScore: null,
      awayScore: null,
    }),
    game({
      id: '2026-wk13-i-j',
      week: 13,
      date: '2026-11-29T17:00:00.000Z',
      status: 'scheduled',
      homeScore: null,
      awayScore: null,
    }),
    game({
      id: '2026-wk15-navy-army',
      week: 15,
      date: '2026-12-12T20:00:00.000Z',
      status: 'scheduled',
    }),
  ];

  const tgs: ReadinessTeamGameStatRow[] = [
    ...tgsBoth('2026-wk10-a-b', 10),
    ...tgsBoth('2026-wk11-c-d', 11, { epaOff: 0.2 }),
  ];

  const bets: ReadinessBetRow[] = [
    {
      id: 'bet-w12-1',
      season: 2026,
      week: 12,
      gameId: '2026-wk12-e-f',
      strategyTag: 'official_flat_100',
      result: null,
      stake: 100,
    },
    {
      id: 'bet-w12-2',
      season: 2026,
      week: 12,
      gameId: '2026-wk12-g-h',
      strategyTag: 'official_flat_100',
      result: null,
      stake: 100,
    },
  ];

  const ratings: ReadinessRatingsFingerprint = {
    season: 2026,
    modelVersion: 'v1',
    dataSource: 'core_v1_lifecycle',
    rowCount: 138,
    maxUpdatedAt: '2026-11-10T12:00:00.000Z',
  };

  const shadows: ReadinessShadowCaptureRun[] = [
    completeShadow({
      id: 'w10-core',
      week: 10,
      modelDefinitionId: 'core_v1_shadow_baseline_v1',
      repoCommitSha: 'aaaaaaaa',
    }),
  ];

  // Shadow predictions for W12/W13 so Stage D is scoped (not all FBS games)
  const preds: ReadinessShadowPredictionRow[] = [
    {
      gameId: '2026-wk12-e-f',
      week: 12,
      kickoffTimestamp: '2026-11-22T17:00:00.000Z',
      captureRunId: 'w10-core',
      modelDefinitionId: 'core_v1_shadow_baseline_v1',
    },
    {
      gameId: '2026-wk13-i-j',
      week: 13,
      kickoffTimestamp: '2026-11-29T17:00:00.000Z',
      captureRunId: 'w10-core',
      modelDefinitionId: 'core_v1_shadow_baseline_v1',
    },
  ];

  return {
    asOf,
    store: memoryStore({
      games,
      tgs,
      bets,
      ratings,
      shadows,
      preds,
      markets: [],
    }),
    config: activeWeek(10, '2026-11-03'),
  };
}

describe('season-readiness-audit helpers', () => {
  it('parses CLI args including as-of honesty flag', () => {
    const parsed = parseSeasonReadinessArgs([
      '--season',
      '2026',
      '--as-of',
      '2026-11-30T21:00:00.000Z',
      '--expected-main-sha',
      'abc123',
      '--report-dir',
      'tmp-reports',
    ]);
    expect(parsed.season).toBe(2026);
    expect(parsed.asOf?.toISOString()).toBe('2026-11-30T21:00:00.000Z');
    expect(parsed.asOfProvided).toBe(true);
    expect(parsed.expectedMainSha).toBe('abc123');
    expect(parsed.reportDir).toBe('tmp-reports');
    expect(parseSeasonReadinessArgs(['--season', '2026']).asOfProvided).toBe(
      false
    );
  });

  it('parses committed active-week config from disk', () => {
    const raw = JSON.parse(
      fs.readFileSync(path.join(ROOT, ACTIVE_WEEK_CONFIG_RELATIVE_PATH), 'utf8')
    );
    const cfg = parseActiveWeekConfig(raw, 2026);
    expect(cfg.season).toBe(2026);
    expect(cfg.week).toBeGreaterThanOrEqual(1);
    expect(cfg.authority).toBe('version_controlled_active_week');
  });
});

describe('season-readiness-audit healthy prospective slate', () => {
  it('PASS/UNVERIFIED only when inventories are healthy and active week aligned', async () => {
    const asOf = new Date('2026-11-30T18:00:00.000Z');
    const store = memoryStore({
      games: [
        game({
          id: '2026-wk13-done',
          week: 13,
          date: '2026-11-29T18:00:00.000Z',
          status: 'final',
          homeScore: 10,
          awayScore: 7,
        }),
        game({
          id: '2026-wk14-future',
          week: 14,
          date: '2026-12-04T23:00:00.000Z',
          status: 'scheduled',
        }),
      ],
      tgs: tgsBoth('2026-wk13-done', 13),
      bets: [
        {
          id: 'b14',
          season: 2026,
          week: 14,
          gameId: '2026-wk14-future',
          strategyTag: 'official_flat_100',
          result: null,
          stake: 100,
        },
      ],
      ratings: {
        season: 2026,
        modelVersion: 'v1',
        dataSource: 'core_v1_lifecycle',
        rowCount: 138,
        maxUpdatedAt: '2026-11-30T20:00:00.000Z',
      },
      shadows: [
        completeShadow({
          id: 'c',
          week: 14,
          modelDefinitionId: 'core_v1_shadow_baseline_v1',
        }),
        completeShadow({
          id: 'r',
          week: 14,
          modelDefinitionId: 'candidate_b_roster_prior_v1',
        }),
        completeShadow({
          id: 'e',
          week: 14,
          modelDefinitionId: 'candidate_b_elo_prior_v1',
        }),
      ],
      preds: [
        {
          gameId: '2026-wk13-done',
          week: 13,
          kickoffTimestamp: '2026-11-29T18:00:00.000Z',
          captureRunId: 'c',
          modelDefinitionId: 'core_v1_shadow_baseline_v1',
        },
      ],
      markets: [
        {
          gameId: '2026-wk14-future',
          week: 14,
          latestMarketTimestamp: '2026-11-30T17:50:00.000Z',
          lineCount: 10,
        },
      ],
      closings: [
        {
          gameId: '2026-wk13-done',
          predictionId: 'p1',
          status: 'AVAILABLE',
          targetTimestamp: '2026-11-29T17:30:00.000Z',
          capturedAt: '2026-11-29T17:31:00.000Z',
        },
      ],
    });

    const report = await auditSeasonReadiness(store, {
      season: 2026,
      asOf,
      asOfSource: 'operator',
      activeWeekConfig: activeWeek(14, '2026-11-30'),
      integrityLedgerPresent: true,
      integrityHeldModelIds: [
        'candidate_b_elo_prior_v1',
        'candidate_b_roster_prior_v1',
      ],
      expectedMainSha: 'deadbeef',
      lifecycleReceipt: {
        completedThroughWeek: 13,
        sourcePath: 'reports/core-v1-lifecycle-2026-through-week-13-COMMIT.json',
      },
      automationReports: [
        {
          observedAt: '2026-11-30T17:00:00.000Z',
          outcome: 'success',
          activeWeek: 14,
          providerCalls: 0,
          mutationsInvoked: false,
        },
      ],
      automationReportsSource: 'input',
    });

    expect(report.version).toBe(2);
    expect(report.asOfSource).toBe('operator');
    expect(report.mutationsInvoked).toBe(false);
    expect(report.providerCalls).toBe(0);
    expect(report.summary.fail).toBe(0);
    expect(report.summary.missed).toBe(0);
    expect(['PASS', 'WARN', 'UNVERIFIED']).toContain(report.summary.loudest);
    const byId = Object.fromEntries(report.findings.map((f) => [f.id, f]));
    expect(byId.active_week_aligned.status).toBe('PASS');
    expect(byId.missing_scores.status).toBe('PASS');
    expect(byId.ungraded_official_bets.status).toBe('PASS');
    expect(byId.missing_research_cohorts.status).toBe('PASS');
    expect(byId.as_of_honesty.status).toBe('PASS');
    expect(byId.as_of_honesty.evidence.asOfSource).toBe('operator');
    expect(byId.ratings_lifecycle_receipt.status).toBe('PASS');
    expect(byId.stale_markets.status).toBe('PASS'); // outside enforce window
    expect(formatSeasonReadinessMarkdown(report)).toContain(
      'Season readiness audit 2026'
    );
  });
});

describe('season-readiness-audit W11–13 failure mode (Nov 30 stall)', () => {
  it('FAIL/MISSED on stuck active-week 10, missing W14 slate, unscored W12/W13, ungraded bets, stale ratings', async () => {
    const asOf = new Date('2026-11-30T18:00:00.000Z');
    const fixture = buildW11W13FailureFixture(asOf);
    const report = await auditSeasonReadiness(fixture.store, {
      season: 2026,
      asOf,
      asOfSource: 'operator',
      activeWeekConfig: fixture.config,
      integrityLedgerPresent: true,
      integrityHeldModelIds: [
        'candidate_b_elo_prior_v1',
        'candidate_b_roster_prior_v1',
      ],
      automationReports: [
        {
          observedAt: '2026-11-30T12:00:00.000Z',
          outcome: 'success',
          activeWeek: 10,
          providerCalls: 0,
          mutationsInvoked: false,
          source: 'scheduled-t30',
        },
      ],
      automationReportsSource: 'input',
    });

    const byCheck = report.findings.reduce<Record<string, string[]>>(
      (acc, f) => {
        acc[f.check] = acc[f.check] || [];
        acc[f.check].push(f.status);
        return acc;
      },
      {}
    );

    expect(report.summary.fail).toBeGreaterThan(0);
    expect(report.summary.loudest).toBe('FAIL');

    expect(byCheck.wrong_active_week).toContain('FAIL');
    expect(
      report.findings.find((f) => f.id === 'next_slate_present')?.evidence
    ).toMatchObject({ nextProspectiveWeek: 15 });
    expect(byCheck.missing_scores).toContain('FAIL');
    const missingScores = report.findings.find((f) => f.id === 'missing_scores');
    expect(missingScores?.evidence).toMatchObject({
      byWeek: expect.arrayContaining([
        expect.objectContaining({ week: 12 }),
        expect.objectContaining({ week: 13 }),
      ]),
    });
    const w12 = report.weekInventories.find((w) => w.week === 12);
    expect(w12?.ungradedOfficial).toBe(2);
    expect(w12?.pastKickoffsUnscored).toBe(2);
    const w13 = report.weekInventories.find((w) => w.week === 13);
    expect(w13?.pastKickoffsUnscored).toBe(1);
    expect(w13?.officialBets).toBe(0);
    const w11 = report.weekInventories.find((w) => w.week === 11);
    expect(w11?.scored).toBe(1);
    expect(w11?.officialBets).toBe(0);
    expect(byCheck.stale_ratings).toContain('FAIL');
    expect(byCheck.green_noop_workflows).toContain('FAIL');
    expect(byCheck.integrity_held).toContain('PASS');
    expect(
      report.findings.some((f) => f.check === 'missing_research_cohorts')
    ).toBe(true);

    // Stage D lookback includes shadow-scoped W12/W13 → MISSED closings
    expect(byCheck.stage_d_misses).toContain('MISSED');
  });

  it('flags ungraded official bets once scores exist (W12 closeout debt shape)', async () => {
    const asOf = new Date('2026-11-30T18:00:00.000Z');
    const store = memoryStore({
      games: [
        game({
          id: '2026-wk12-e-f',
          week: 12,
          date: '2026-11-22T17:00:00.000Z',
          status: 'final',
          homeScore: 24,
          awayScore: 17,
        }),
        game({
          id: '2026-wk14-future',
          week: 14,
          date: '2026-12-04T23:00:00.000Z',
        }),
      ],
      tgs: tgsBoth('2026-wk12-e-f', 12),
      bets: [
        {
          id: 'u1',
          season: 2026,
          week: 12,
          gameId: '2026-wk12-e-f',
          strategyTag: 'official_flat_100',
          result: null,
          stake: 100,
        },
      ],
      ratings: {
        season: 2026,
        modelVersion: 'v1',
        dataSource: 'core_v1_lifecycle',
        rowCount: 138,
        maxUpdatedAt: '2026-11-30T20:00:00.000Z',
      },
      shadows: [
        completeShadow({
          id: 'c',
          week: 14,
          modelDefinitionId: 'core_v1_shadow_baseline_v1',
        }),
        completeShadow({
          id: 'r',
          week: 14,
          modelDefinitionId: 'candidate_b_roster_prior_v1',
        }),
        completeShadow({
          id: 'e',
          week: 14,
          modelDefinitionId: 'candidate_b_elo_prior_v1',
        }),
      ],
      markets: [
        {
          gameId: '2026-wk14-future',
          week: 14,
          latestMarketTimestamp: '2026-11-30T17:55:00.000Z',
          lineCount: 5,
        },
      ],
    });

    const report = await auditSeasonReadiness(store, {
      season: 2026,
      asOf,
      asOfSource: 'wall_clock',
      activeWeekConfig: activeWeek(14, '2026-11-30'),
      integrityLedgerPresent: true,
      integrityHeldModelIds: [],
      lifecycleReceipt: { completedThroughWeek: 12 },
    });
    const ungraded = report.findings.find((f) => f.id === 'ungraded_official_bets');
    expect(ungraded?.status).toBe('FAIL');
    expect(ungraded?.evidence).toMatchObject({ ungradedTotal: 1 });
  });
});

describe('season-readiness-audit Bobby hardenings', () => {
  it('score grace → WARN within grace, FAIL after grace', async () => {
    const kickoff = new Date('2026-11-30T12:00:00.000Z');
    const withinGrace = new Date(
      kickoff.getTime() + (SCORE_GRACE_HOURS - 1) * 3600_000
    );
    const pastGrace = new Date(
      kickoff.getTime() + (SCORE_GRACE_HOURS + 1) * 3600_000
    );
    const baseGames = [
      game({
        id: 'g-live',
        week: 14,
        date: kickoff.toISOString(),
      }),
      game({
        id: 'g-future',
        week: 14,
        date: '2026-12-05T18:00:00.000Z',
      }),
    ];
    const shadows = [
      completeShadow({
        id: 'c',
        week: 14,
        modelDefinitionId: 'core_v1_shadow_baseline_v1',
      }),
      completeShadow({
        id: 'r',
        week: 14,
        modelDefinitionId: 'candidate_b_roster_prior_v1',
      }),
      completeShadow({
        id: 'e',
        week: 14,
        modelDefinitionId: 'candidate_b_elo_prior_v1',
      }),
    ];

    const warnReport = await auditSeasonReadiness(
      memoryStore({
        games: baseGames,
        shadows,
        ratings: {
          season: 2026,
          modelVersion: 'v1',
          dataSource: 'core_v1_lifecycle',
          rowCount: 1,
          maxUpdatedAt: pastGrace.toISOString(),
        },
        markets: [
          {
            gameId: 'g-future',
            week: 14,
            latestMarketTimestamp: withinGrace.toISOString(),
            lineCount: 1,
          },
        ],
      }),
      {
        season: 2026,
        asOf: withinGrace,
        asOfSource: 'operator',
        activeWeekConfig: activeWeek(14, '2026-11-30'),
        integrityLedgerPresent: true,
        integrityHeldModelIds: [],
        lifecycleReceipt: { completedThroughWeek: 13 },
      }
    );
    expect(
      warnReport.findings.find((f) => f.id === 'missing_scores')?.status
    ).toBe('WARN');

    const failReport = await auditSeasonReadiness(
      memoryStore({
        games: baseGames,
        shadows,
        ratings: {
          season: 2026,
          modelVersion: 'v1',
          dataSource: 'core_v1_lifecycle',
          rowCount: 1,
          maxUpdatedAt: pastGrace.toISOString(),
        },
        markets: [
          {
            gameId: 'g-future',
            week: 14,
            latestMarketTimestamp: pastGrace.toISOString(),
            lineCount: 1,
          },
        ],
      }),
      {
        season: 2026,
        asOf: pastGrace,
        asOfSource: 'operator',
        activeWeekConfig: activeWeek(14, '2026-11-30'),
        integrityLedgerPresent: true,
        integrityHeldModelIds: [],
        lifecycleReceipt: { completedThroughWeek: 13 },
      }
    );
    expect(
      failReport.findings.find((f) => f.id === 'missing_scores')?.status
    ).toBe('FAIL');
  });

  it('Stage C in-window is UNVERIFIED not MISSED; Stage C/D are separate checks', async () => {
    // Kickoff far enough that Stage C window contains asOf
    const kickoff = new Date('2026-12-01T18:00:00.000Z');
    const asOf = new Date(kickoff.getTime() - 40 * 60_000); // inside C (45–35)
    const gameId = '2026-wk14-inwindow';
    const report = await auditSeasonReadiness(
      memoryStore({
        games: [
          game({
            id: gameId,
            week: 14,
            date: kickoff.toISOString(),
          }),
        ],
        shadows: [
          completeShadow({
            id: 'c',
            week: 14,
            modelDefinitionId: 'core_v1_shadow_baseline_v1',
          }),
          completeShadow({
            id: 'r',
            week: 14,
            modelDefinitionId: 'candidate_b_roster_prior_v1',
          }),
          completeShadow({
            id: 'e',
            week: 14,
            modelDefinitionId: 'candidate_b_elo_prior_v1',
          }),
        ],
        preds: [
          {
            gameId,
            week: 14,
            kickoffTimestamp: kickoff.toISOString(),
            captureRunId: 'c',
            modelDefinitionId: 'core_v1_shadow_baseline_v1',
          },
        ],
        ratings: {
          season: 2026,
          modelVersion: 'v1',
          dataSource: 'core_v1_lifecycle',
          rowCount: 1,
          maxUpdatedAt: asOf.toISOString(),
        },
        markets: [
          {
            gameId,
            week: 14,
            latestMarketTimestamp: asOf.toISOString(),
            lineCount: 3,
          },
        ],
      }),
      {
        season: 2026,
        asOf,
        asOfSource: 'operator',
        activeWeekConfig: activeWeek(14, '2026-11-30'),
        integrityLedgerPresent: true,
        integrityHeldModelIds: [],
        lifecycleReceipt: { completedThroughWeek: 13 },
      }
    );
    const stageC = report.findings.find((f) => f.check === 'stage_c_misses');
    const stageD = report.findings.find((f) => f.check === 'stage_d_misses');
    expect(stageC?.status).toBe('UNVERIFIED');
    expect(stageC?.id).toBe('stage_c_in_window');
    expect(stageD).toBeTruthy();
    expect(stageD?.status).not.toBe('MISSED');
  });

  it('does not scope Stage D MISSED to non-shadow FBS games', async () => {
    const asOf = new Date('2026-11-30T18:00:00.000Z');
    const report = await auditSeasonReadiness(
      memoryStore({
        games: [
          game({
            id: 'fbs-only',
            week: 13,
            date: '2026-11-28T17:00:00.000Z',
            status: 'final',
            homeScore: 1,
            awayScore: 0,
          }),
          game({
            id: 'future',
            week: 14,
            date: '2026-12-04T23:00:00.000Z',
          }),
        ],
        tgs: tgsBoth('fbs-only', 13),
        shadows: [
          completeShadow({
            id: 'c',
            week: 14,
            modelDefinitionId: 'core_v1_shadow_baseline_v1',
          }),
          completeShadow({
            id: 'r',
            week: 14,
            modelDefinitionId: 'candidate_b_roster_prior_v1',
          }),
          completeShadow({
            id: 'e',
            week: 14,
            modelDefinitionId: 'candidate_b_elo_prior_v1',
          }),
        ],
        preds: [], // no shadow predictions → no Stage D candidates
        ratings: {
          season: 2026,
          modelVersion: 'v1',
          dataSource: 'core_v1_lifecycle',
          rowCount: 1,
          maxUpdatedAt: asOf.toISOString(),
        },
        markets: [
          {
            gameId: 'future',
            week: 14,
            latestMarketTimestamp: asOf.toISOString(),
            lineCount: 1,
          },
        ],
      }),
      {
        season: 2026,
        asOf,
        asOfSource: 'operator',
        activeWeekConfig: activeWeek(14, '2026-11-30'),
        integrityLedgerPresent: true,
        integrityHeldModelIds: [],
        lifecycleReceipt: { completedThroughWeek: 13 },
      }
    );
    expect(
      report.findings.find((f) => f.id === 'stage_d_no_candidates')?.status
    ).toBe('PASS');
    expect(report.summary.missed).toBe(0);
  });

  it('requires both home and away TGS/EPA fields', async () => {
    const asOf = new Date('2026-11-30T18:00:00.000Z');
    const g = game({
      id: 'sided',
      week: 13,
      date: '2026-11-28T17:00:00.000Z',
      status: 'final',
      homeScore: 10,
      awayScore: 3,
      homeTeamId: 'H',
      awayTeamId: 'A',
    });
    const report = await auditSeasonReadiness(
      memoryStore({
        games: [
          g,
          game({
            id: 'fut',
            week: 14,
            date: '2026-12-04T23:00:00.000Z',
          }),
        ],
        tgs: [
          {
            gameId: 'sided',
            season: 2026,
            week: 13,
            teamId: 'H',
            epaOff: 0.1,
            epaDef: null,
          },
          // missing away row entirely
        ],
        shadows: [
          completeShadow({
            id: 'c',
            week: 14,
            modelDefinitionId: 'core_v1_shadow_baseline_v1',
          }),
          completeShadow({
            id: 'r',
            week: 14,
            modelDefinitionId: 'candidate_b_roster_prior_v1',
          }),
          completeShadow({
            id: 'e',
            week: 14,
            modelDefinitionId: 'candidate_b_elo_prior_v1',
          }),
        ],
        ratings: {
          season: 2026,
          modelVersion: 'v1',
          dataSource: 'core_v1_lifecycle',
          rowCount: 1,
          maxUpdatedAt: asOf.toISOString(),
        },
        markets: [
          {
            gameId: 'fut',
            week: 14,
            latestMarketTimestamp: asOf.toISOString(),
            lineCount: 1,
          },
        ],
      }),
      {
        season: 2026,
        asOf,
        asOfSource: 'operator',
        activeWeekConfig: activeWeek(14, '2026-11-30'),
        integrityLedgerPresent: true,
        integrityHeldModelIds: [],
        lifecycleReceipt: { completedThroughWeek: 13 },
      }
    );
    const tgs = report.findings.find((f) => f.id === 'missing_team_game_stats_epa');
    expect(tgs?.status).toBe('FAIL');
    expect(tgs?.evidence).toMatchObject({
      missingAwayCount: 1,
      missingEpaDefCount: 1,
    });
  });

  it('market freshness only WARNs inside deadline window', async () => {
    const asOf = new Date('2026-11-30T18:00:00.000Z');
    // Kickoff ~5 days out → outside enforce window
    const farKickoff = '2026-12-05T18:00:00.000Z';
    const farReport = await auditSeasonReadiness(
      memoryStore({
        games: [
          game({ id: 'far', week: 14, date: farKickoff }),
        ],
        shadows: [
          completeShadow({
            id: 'c',
            week: 14,
            modelDefinitionId: 'core_v1_shadow_baseline_v1',
          }),
          completeShadow({
            id: 'r',
            week: 14,
            modelDefinitionId: 'candidate_b_roster_prior_v1',
          }),
          completeShadow({
            id: 'e',
            week: 14,
            modelDefinitionId: 'candidate_b_elo_prior_v1',
          }),
        ],
        markets: [
          {
            gameId: 'far',
            week: 14,
            latestMarketTimestamp: '2026-11-30T10:00:00.000Z', // stale vs 1800s
            lineCount: 5,
          },
        ],
        ratings: {
          season: 2026,
          modelVersion: 'v1',
          dataSource: 'core_v1_lifecycle',
          rowCount: 1,
          maxUpdatedAt: asOf.toISOString(),
        },
      }),
      {
        season: 2026,
        asOf,
        asOfSource: 'operator',
        activeWeekConfig: activeWeek(14, '2026-11-30'),
        integrityLedgerPresent: true,
        integrityHeldModelIds: [],
        lifecycleReceipt: { completedThroughWeek: 13 },
      }
    );
    const farMarkets = farReport.findings.find((f) => f.id === 'stale_markets');
    expect(farMarkets?.status).toBe('PASS');
    expect(farMarkets?.evidence.enforceFreshness).toBe(false);
    expect(farMarkets?.evidence.preDeadlineStaleCount).toBe(1);

    // Kickoff within enforce hours
    const nearKickoff = new Date(
      asOf.getTime() + (MARKET_FRESHNESS_ENFORCE_HOURS - 1) * 3600_000
    ).toISOString();
    const nearReport = await auditSeasonReadiness(
      memoryStore({
        games: [game({ id: 'near', week: 14, date: nearKickoff })],
        shadows: [
          completeShadow({
            id: 'c',
            week: 14,
            modelDefinitionId: 'core_v1_shadow_baseline_v1',
          }),
          completeShadow({
            id: 'r',
            week: 14,
            modelDefinitionId: 'candidate_b_roster_prior_v1',
          }),
          completeShadow({
            id: 'e',
            week: 14,
            modelDefinitionId: 'candidate_b_elo_prior_v1',
          }),
        ],
        markets: [
          {
            gameId: 'near',
            week: 14,
            latestMarketTimestamp: '2026-11-30T10:00:00.000Z',
            lineCount: 5,
          },
        ],
        ratings: {
          season: 2026,
          modelVersion: 'v1',
          dataSource: 'core_v1_lifecycle',
          rowCount: 1,
          maxUpdatedAt: asOf.toISOString(),
        },
      }),
      {
        season: 2026,
        asOf,
        asOfSource: 'operator',
        activeWeekConfig: activeWeek(14, '2026-11-30'),
        integrityLedgerPresent: true,
        integrityHeldModelIds: [],
        lifecycleReceipt: { completedThroughWeek: 13 },
      }
    );
    expect(
      nearReport.findings.find((f) => f.id === 'stale_markets')?.status
    ).toBe('WARN');
  });

  it('shadow integrity FAILs COMPLETE with zero available', async () => {
    const asOf = new Date('2026-11-30T18:00:00.000Z');
    const report = await auditSeasonReadiness(
      memoryStore({
        games: [
          game({
            id: 'fut',
            week: 14,
            date: '2026-12-04T23:00:00.000Z',
          }),
        ],
        shadows: [
          completeShadow({
            id: 'c',
            week: 14,
            modelDefinitionId: 'core_v1_shadow_baseline_v1',
            availableCount: 0,
            totalGames: 10,
            unavailableCount: 10,
          }),
          completeShadow({
            id: 'r',
            week: 14,
            modelDefinitionId: 'candidate_b_roster_prior_v1',
          }),
          completeShadow({
            id: 'e',
            week: 14,
            modelDefinitionId: 'candidate_b_elo_prior_v1',
          }),
        ],
        markets: [
          {
            gameId: 'fut',
            week: 14,
            latestMarketTimestamp: asOf.toISOString(),
            lineCount: 1,
          },
        ],
        ratings: {
          season: 2026,
          modelVersion: 'v1',
          dataSource: 'core_v1_lifecycle',
          rowCount: 1,
          maxUpdatedAt: asOf.toISOString(),
        },
      }),
      {
        season: 2026,
        asOf,
        asOfSource: 'operator',
        activeWeekConfig: activeWeek(14, '2026-11-30'),
        integrityLedgerPresent: true,
        integrityHeldModelIds: [],
        lifecycleReceipt: { completedThroughWeek: 13 },
      }
    );
    expect(
      report.findings.find((f) => f.id === 'shadow_integrity_beyond_complete')
        ?.status
    ).toBe('FAIL');
  });

  it('SHA mismatch stays a separate check from cohort presence', async () => {
    const asOf = new Date('2026-11-30T18:00:00.000Z');
    const report = await auditSeasonReadiness(
      memoryStore({
        games: [
          game({
            id: 'fut',
            week: 14,
            date: '2026-12-04T23:00:00.000Z',
          }),
        ],
        shadows: [
          completeShadow({
            id: 'c',
            week: 14,
            modelDefinitionId: 'core_v1_shadow_baseline_v1',
            repoCommitSha: 'aaa',
          }),
          completeShadow({
            id: 'r',
            week: 14,
            modelDefinitionId: 'candidate_b_roster_prior_v1',
            repoCommitSha: 'aaa',
          }),
          completeShadow({
            id: 'e',
            week: 14,
            modelDefinitionId: 'candidate_b_elo_prior_v1',
            repoCommitSha: 'aaa',
          }),
        ],
        markets: [
          {
            gameId: 'fut',
            week: 14,
            latestMarketTimestamp: asOf.toISOString(),
            lineCount: 1,
          },
        ],
        ratings: {
          season: 2026,
          modelVersion: 'v1',
          dataSource: 'core_v1_lifecycle',
          rowCount: 1,
          maxUpdatedAt: asOf.toISOString(),
        },
      }),
      {
        season: 2026,
        asOf,
        asOfSource: 'operator',
        activeWeekConfig: activeWeek(14, '2026-11-30'),
        integrityLedgerPresent: true,
        integrityHeldModelIds: [],
        expectedMainSha: 'bbb',
        lifecycleReceipt: { completedThroughWeek: 13 },
      }
    );
    expect(report.findings.find((f) => f.id === 'missing_research_cohorts')?.status).toBe(
      'PASS'
    );
    expect(report.findings.find((f) => f.id === 'sha_mismatch')?.status).toBe(
      'WARN'
    );
    expect(
      report.findings.find((f) => f.id === 'sha_mismatch')?.evidence.separateFrom
    ).toBe('missing_research_cohorts');
  });

  it('green_noop stays UNVERIFIED when automationReports absent', async () => {
    const asOf = new Date('2026-11-30T18:00:00.000Z');
    const report = await auditSeasonReadiness(
      memoryStore({
        games: [
          game({
            id: 'fut',
            week: 14,
            date: '2026-12-04T23:00:00.000Z',
          }),
        ],
        shadows: [
          completeShadow({
            id: 'c',
            week: 14,
            modelDefinitionId: 'core_v1_shadow_baseline_v1',
          }),
          completeShadow({
            id: 'r',
            week: 14,
            modelDefinitionId: 'candidate_b_roster_prior_v1',
          }),
          completeShadow({
            id: 'e',
            week: 14,
            modelDefinitionId: 'candidate_b_elo_prior_v1',
          }),
        ],
        markets: [
          {
            gameId: 'fut',
            week: 14,
            latestMarketTimestamp: asOf.toISOString(),
            lineCount: 1,
          },
        ],
        ratings: {
          season: 2026,
          modelVersion: 'v1',
          dataSource: 'core_v1_lifecycle',
          rowCount: 1,
          maxUpdatedAt: asOf.toISOString(),
        },
      }),
      {
        season: 2026,
        asOf,
        asOfSource: 'wall_clock',
        activeWeekConfig: activeWeek(14, '2026-11-30'),
        integrityLedgerPresent: true,
        integrityHeldModelIds: [],
        lifecycleReceipt: { completedThroughWeek: 13 },
      }
    );
    const unverified = report.findings.find(
      (f) => f.id === 'green_noop_unverified'
    );
    expect(unverified?.status).toBe('UNVERIFIED');
    expect(unverified?.evidence.actionableLookup).toMatchObject({
      workflow: 'run-generic-shadow-t30-automation-v1-scheduled-2026.yml',
    });
  });

  it('loads scheduled-cycle receipts that use observedTimestamp + mutationTargetsInvoked', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'season-readiness-hints-'));
    try {
      const reportsDir = path.join(tmp, 'reports');
      fs.mkdirSync(reportsDir);
      fs.writeFileSync(
        path.join(
          reportsDir,
          'generic-shadow-t30-automation-v1-2026-2026-week-10-SCHEDULED-CYCLE.json'
        ),
        JSON.stringify({
          week: 10,
          outcome: 'NO_ACTION',
          observedTimestamp: '2026-11-29T01:37:48.000Z',
          providerCallsAttempted: 0,
          mutationTargetsInvoked: [],
          closingRowsInserted: 0,
        })
      );
      const loaded = loadAutomationReportHintsFromDisk(tmp);
      expect(loaded).not.toBeNull();
      expect(loaded!.reports).toHaveLength(1);
      expect(loaded!.reports[0]).toMatchObject({
        activeWeek: 10,
        outcome: 'NO_ACTION',
        observedAt: '2026-11-29T01:37:48.000Z',
        providerCalls: 0,
        mutationsInvoked: false,
      });
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('season-readiness-audit workflow contract', () => {
  it('workflow is dispatch-only, read-only, and wires the audit CLI', () => {
    const wfPath = path.join(
      ROOT,
      '.github/workflows/audit-season-readiness-2026-manual.yml'
    );
    expect(fs.existsSync(wfPath)).toBe(true);
    const wf = fs.readFileSync(wfPath, 'utf8');
    expect(wf).toContain('workflow_dispatch');
    expect(wf).not.toMatch(/^\s*schedule:/m);
    expect(wf).not.toMatch(/^\s*push:/m);
    expect(wf).not.toMatch(/^\s*pull_request:/m);
    expect(wf).toContain('audit-season-readiness-2026.ts');
    expect(wf).toContain('READ_ONLY');
    expect(wf).toContain('DIRECT_URL');
    expect(wf).toMatch(/permissions:\s*\n\s*contents:\s*read/);
    expect(wf).not.toContain('prisma migrate');
    expect(wf).toContain('season-readiness-2026-');
  });
});
