/**
 * Phase A season readiness audit — pure unit tests (no DB/network).
 * Includes W11–13 failure-mode fixture matching the Nov 30 pre-catchup stall.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  ACTIVE_WEEK_CONFIG_RELATIVE_PATH,
  auditSeasonReadiness,
  formatSeasonReadinessMarkdown,
  parseActiveWeekConfig,
  parseSeasonReadinessArgs,
  type ActiveWeekConfig,
  type SeasonReadinessReadStore,
  type ReadinessGameRow,
  type ReadinessBetRow,
  type ReadinessTeamGameStatRow,
  type ReadinessShadowCaptureRun,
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
    ...partial,
  };
}

function memoryStore(input: {
  games: ReadinessGameRow[];
  tgs?: ReadinessTeamGameStatRow[];
  bets?: ReadinessBetRow[];
  ratings?: ReadinessRatingsFingerprint | null;
  shadows?: ReadinessShadowCaptureRun[];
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
    async loadClosingCoverageForGames(gameIds) {
      return (input.closings || []).filter((c) => gameIds.includes(c.gameId));
    },
    async loadMarketFreshness() {
      return input.markets || [];
    },
  };
}

/** Nov 30 pre-catchup stall: active week stuck at 10; W12 unscored+ungraded; W13 empty closeout; W14 absent. */
function buildW11W13FailureFixture(asOf: Date) {
  const games: ReadinessGameRow[] = [
    // Week 10 complete
    game({
      id: '2026-wk10-a-b',
      week: 10,
      date: '2026-11-08T17:00:00.000Z',
      status: 'final',
      homeScore: 21,
      awayScore: 17,
    }),
    // Week 11 scored, no official bets
    game({
      id: '2026-wk11-c-d',
      week: 11,
      date: '2026-11-15T17:00:00.000Z',
      status: 'final',
      homeScore: 28,
      awayScore: 14,
    }),
    // Week 12: kickoffs past, missing scores, ungraded official bets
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
    // Week 13: games present, past, no scores/stats
    game({
      id: '2026-wk13-i-j',
      week: 13,
      date: '2026-11-29T17:00:00.000Z',
      status: 'scheduled',
      homeScore: null,
      awayScore: null,
    }),
    // Week 15 only future game (W14 missing) — championship slate absent
    game({
      id: '2026-wk15-navy-army',
      week: 15,
      date: '2026-12-12T20:00:00.000Z',
      status: 'scheduled',
    }),
  ];

  const tgs: ReadinessTeamGameStatRow[] = [
    {
      gameId: '2026-wk10-a-b',
      season: 2026,
      week: 10,
      teamId: 'a',
      epaOff: 0.1,
    },
    {
      gameId: '2026-wk10-a-b',
      season: 2026,
      week: 10,
      teamId: 'b',
      epaOff: -0.1,
    },
    {
      gameId: '2026-wk11-c-d',
      season: 2026,
      week: 11,
      teamId: 'c',
      epaOff: 0.2,
    },
    {
      gameId: '2026-wk11-c-d',
      season: 2026,
      week: 11,
      teamId: 'd',
      epaOff: -0.2,
    },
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
    // Stale vs completed week 11
    maxUpdatedAt: '2026-11-10T12:00:00.000Z',
  };

  const shadows: ReadinessShadowCaptureRun[] = [
    {
      id: 'w10-core',
      season: 2026,
      week: 10,
      modelDefinitionId: 'core_v1_shadow_baseline_v1',
      captureContext: 'week10_core',
      status: 'COMPLETE',
      repoCommitSha: 'aaaaaaaa',
      totalGames: 1,
      availableCount: 1,
    },
  ];

  return {
    asOf,
    store: memoryStore({ games, tgs, bets, ratings, shadows, markets: [] }),
    config: activeWeek(10, '2026-11-03'),
  };
}

describe('season-readiness-audit helpers', () => {
  it('parses CLI args', () => {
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
    expect(parsed.expectedMainSha).toBe('abc123');
    expect(parsed.reportDir).toBe('tmp-reports');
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
      tgs: [
        {
          gameId: '2026-wk13-done',
          season: 2026,
          week: 13,
          teamId: 'x',
          epaOff: 0.1,
        },
        {
          gameId: '2026-wk13-done',
          season: 2026,
          week: 13,
          teamId: 'y',
          epaOff: -0.1,
        },
      ],
      bets: [],
      ratings: {
        season: 2026,
        modelVersion: 'v1',
        dataSource: 'core_v1_lifecycle',
        rowCount: 138,
        maxUpdatedAt: '2026-11-30T20:00:00.000Z',
      },
      shadows: [
        {
          id: 'c',
          season: 2026,
          week: 14,
          modelDefinitionId: 'core_v1_shadow_baseline_v1',
          captureContext: 'w14',
          status: 'COMPLETE',
          repoCommitSha: 'deadbeef',
          totalGames: 1,
          availableCount: 1,
        },
        {
          id: 'r',
          season: 2026,
          week: 14,
          modelDefinitionId: 'candidate_b_roster_prior_v1',
          captureContext: 'w14',
          status: 'COMPLETE',
          repoCommitSha: 'deadbeef',
          totalGames: 1,
          availableCount: 1,
        },
        {
          id: 'e',
          season: 2026,
          week: 14,
          modelDefinitionId: 'candidate_b_elo_prior_v1',
          captureContext: 'w14',
          status: 'COMPLETE',
          repoCommitSha: 'deadbeef',
          totalGames: 1,
          availableCount: 1,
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
      activeWeekConfig: activeWeek(14, '2026-11-30'),
      integrityLedgerPresent: true,
      integrityHeldModelIds: [
        'candidate_b_elo_prior_v1',
        'candidate_b_roster_prior_v1',
      ],
      expectedMainSha: 'deadbeef',
      automationReports: [
        {
          observedAt: '2026-11-30T17:00:00.000Z',
          outcome: 'success',
          activeWeek: 14,
          providerCalls: 0,
          mutationsInvoked: false,
        },
      ],
    });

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
    expect(formatSeasonReadinessMarkdown(report)).toContain('Season readiness audit 2026');
  });
});

describe('season-readiness-audit W11–13 failure mode (Nov 30 stall)', () => {
  it('FAIL/MISSED on stuck active-week 10, missing W14 slate, unscored W12/W13, ungraded bets, stale ratings', async () => {
    const asOf = new Date('2026-11-30T18:00:00.000Z');
    const fixture = buildW11W13FailureFixture(asOf);
    const report = await auditSeasonReadiness(fixture.store, {
      season: 2026,
      asOf,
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

    // Wrong active week (stale at 10 while only future is W15)
    expect(byCheck.wrong_active_week).toContain('FAIL');
    // W14 championship slate missing — next prospective is W15 only
    expect(
      report.findings.find((f) => f.id === 'next_slate_present')?.evidence
    ).toMatchObject({ nextProspectiveWeek: 15 });
    // Missing scores on W12/W13
    expect(byCheck.missing_scores).toContain('FAIL');
    const missingScores = report.findings.find((f) => f.id === 'missing_scores');
    expect(missingScores?.evidence).toMatchObject({
      byWeek: expect.arrayContaining([
        expect.objectContaining({ week: 12 }),
        expect.objectContaining({ week: 13 }),
      ]),
    });
    // W12 ungraded official bets exist; scores missing so ungraded-on-scored may be 0.
    // Still surface W12 inventory ungraded in week inventory.
    const w12 = report.weekInventories.find((w) => w.week === 12);
    expect(w12?.ungradedOfficial).toBe(2);
    expect(w12?.pastKickoffsUnscored).toBe(2);
    const w13 = report.weekInventories.find((w) => w.week === 13);
    expect(w13?.pastKickoffsUnscored).toBe(1);
    expect(w13?.officialBets).toBe(0);
    // W11 had scores/EPA but 0 official bets — inventory records absence
    const w11 = report.weekInventories.find((w) => w.week === 11);
    expect(w11?.scored).toBe(1);
    expect(w11?.officialBets).toBe(0);
    // Stale ratings vs completed week 11
    expect(byCheck.stale_ratings).toContain('FAIL');
    // Green no-op while active week stale
    expect(byCheck.green_noop_workflows).toContain('FAIL');
    // Integrity held visible
    expect(byCheck.integrity_held).toContain('PASS');
    // Research cohorts N/A or fail because active week has no future games
    expect(
      report.findings.some((f) => f.check === 'missing_research_cohorts')
    ).toBe(true);

    // Stage D lookback includes W12/W13 past T-30 → MISSED closings
    expect(byCheck.stage_cd_misses).toContain('MISSED');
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
      tgs: [
        {
          gameId: '2026-wk12-e-f',
          season: 2026,
          week: 12,
          teamId: 'e',
          epaOff: 0.1,
        },
        {
          gameId: '2026-wk12-e-f',
          season: 2026,
          week: 12,
          teamId: 'f',
          epaOff: -0.1,
        },
      ],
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
        {
          id: 'c',
          season: 2026,
          week: 14,
          modelDefinitionId: 'core_v1_shadow_baseline_v1',
          captureContext: 'w14',
          status: 'COMPLETE',
          repoCommitSha: 'x',
          totalGames: 1,
          availableCount: 1,
        },
        {
          id: 'r',
          season: 2026,
          week: 14,
          modelDefinitionId: 'candidate_b_roster_prior_v1',
          captureContext: 'w14',
          status: 'COMPLETE',
          repoCommitSha: 'x',
          totalGames: 1,
          availableCount: 1,
        },
        {
          id: 'e',
          season: 2026,
          week: 14,
          modelDefinitionId: 'candidate_b_elo_prior_v1',
          captureContext: 'w14',
          status: 'COMPLETE',
          repoCommitSha: 'x',
          totalGames: 1,
          availableCount: 1,
        },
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
      activeWeekConfig: activeWeek(14, '2026-11-30'),
      integrityLedgerPresent: true,
      integrityHeldModelIds: [],
    });
    const ungraded = report.findings.find((f) => f.id === 'ungraded_official_bets');
    expect(ungraded?.status).toBe('FAIL');
    expect(ungraded?.evidence).toMatchObject({ ungradedTotal: 1 });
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
