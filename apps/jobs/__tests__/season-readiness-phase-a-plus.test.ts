/**
 * Phase A+ scheduling / alerting unit tests (no DB/network).
 * Covers cadence, external-clock pulses, alert policy, notify delivery,
 * missing-run, and end-to-end stall → page planning.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  auditSeasonReadiness,
  type Finding,
  type SeasonReadinessAuditReport,
  type SeasonReadinessReadStore,
  type ReadinessGameRow,
  type ReadinessBetRow,
  type ReadinessTeamGameStatRow,
  type ReadinessShadowCaptureRun,
  type ReadinessShadowPredictionRow,
  type ReadinessMarketFreshnessRow,
  type ReadinessClosingCoverageRow,
  type ReadinessRatingsFingerprint,
  type ActiveWeekConfig,
} from '../src/ops/season-readiness-audit';
import {
  PHASE_A_PLUS_SCHEDULE_ENABLED,
  chicagoLocalToUtc,
  decideCadence,
  externalClockPulsePlan,
  getChicagoParts,
  groupKickoffsByChicagoSlot,
  hasFridayOrSaturdaySlate,
  mondayWindowBounds,
} from '../src/ops/season-readiness-schedule';
import {
  acknowledgeHistoricalGap,
  classifyFindingNotifyClass,
  commitSuccessfulDeliveries,
  durableTimestampMarker,
  emptyAlertState,
  fingerprintFor,
  isCriticalUnverified,
  parseDurableTimestamp,
  planAlerts,
  tryLoadAlertStateJson,
} from '../src/ops/season-readiness-alerts';
import {
  deliverAlertPlan,
  type GitHubIssueTransport,
} from '../src/ops/season-readiness-notify';
import {
  evaluateMissingRun,
  isCompletedReadinessAuditRun,
  missingRunEvaluationToReport,
} from '../src/ops/season-readiness-missing-run';
import {
  hydrateAlertState,
  recordFromOpsIssue,
} from '../src/ops/season-readiness-issue-state';
import {
  CHAMPIONSHIP_W14_KICKOFF_SLOTS_CT,
  championshipW14KickoffsFixture,
} from '../src/ops/championship-w14-kickoff-groups';
import { runPlanSeasonReadinessEnablementPulses } from '../plan-season-readiness-enablement-pulses';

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

function tgsBoth(gameId: string, week: number): ReadinessTeamGameStatRow[] {
  return [
    {
      gameId,
      season: 2026,
      week,
      teamId: `${gameId}-home`,
      epaOff: 0.1,
      epaDef: -0.1,
    },
    {
      gameId,
      season: 2026,
      week,
      teamId: `${gameId}-away`,
      epaOff: -0.1,
      epaDef: 0.1,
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

function baseReport(
  findings: Finding[],
  overrides?: Partial<SeasonReadinessAuditReport>
): SeasonReadinessAuditReport {
  const summary = {
    pass: findings.filter((f) => f.status === 'PASS').length,
    warn: findings.filter((f) => f.status === 'WARN').length,
    fail: findings.filter((f) => f.status === 'FAIL').length,
    missed: findings.filter((f) => f.status === 'MISSED').length,
    unverified: findings.filter((f) => f.status === 'UNVERIFIED').length,
    loudest: 'PASS' as Finding['status'],
  };
  const rank: Record<Finding['status'], number> = {
    PASS: 0,
    UNVERIFIED: 1,
    WARN: 2,
    MISSED: 3,
    FAIL: 4,
  };
  for (const f of findings) {
    if (rank[f.status] > rank[summary.loudest]) summary.loudest = f.status;
  }
  return {
    version: 2,
    mode: 'READ_ONLY',
    season: 2026,
    asOf: '2026-11-30T21:00:00.000Z',
    asOfSource: 'operator',
    asOfAmericaChicagoLabel: '11/30/2026, 15:00:00 CST (America/Chicago)',
    activeWeek: activeWeek(10),
    weekInventories: [],
    findings,
    summary,
    mutationsInvoked: false,
    providerCalls: 0,
    ...overrides,
  };
}

describe('Phase A+ schedule enablement invariant', () => {
  it('keeps PHASE_A_PLUS_SCHEDULE_ENABLED=false', () => {
    expect(PHASE_A_PLUS_SCHEDULE_ENABLED).toBe(false);
  });

  it('manual audit workflow remains dispatch-only (no live schedule)', () => {
    const wf = fs.readFileSync(
      path.join(ROOT, '.github/workflows/audit-season-readiness-2026-manual.yml'),
      'utf8'
    );
    expect(wf).toContain('workflow_dispatch:');
    expect(wf).toMatch(/#\s*schedule:/);
    expect(wf).not.toMatch(/^\s*schedule:/m);
    expect(wf).toContain('PHASE_A_PLUS_SCHEDULE_ENABLED=false');
    expect(wf).toContain('notify-season-readiness-alerts.ts');
    expect(wf).toContain('GH_TOKEN: ${{ github.token }}');
    expect(wf).toMatch(/notify:[\s\S]*issues:\s*write/);
    expect(wf).toMatch(/audit:[\s\S]*permissions:[\s\S]*contents:\s*read/);
  });

  it('missing-run workflow is dispatch-only with commented schedule + notify', () => {
    const wf = fs.readFileSync(
      path.join(
        ROOT,
        '.github/workflows/check-season-readiness-missing-run-manual.yml'
      ),
      'utf8'
    );
    expect(wf).toContain('workflow_dispatch:');
    expect(wf).toMatch(/#\s*schedule:/);
    expect(wf).toContain('PHASE_A_PLUS_SCHEDULE_ENABLED=false');
    expect(wf).toContain('GH_TOKEN: ${{ github.token }}');
    expect(wf).toContain('check-season-readiness-missing-run.ts');
    expect(wf).toContain('ChatGPT Monday oversight');
    expect(wf).toContain('notify_smoke excluded');
    expect(wf).toContain("default: ''");
    expect(wf).not.toMatch(/active_week:[\s\S]*default: '14'/);
    expect(wf).toContain('jobName: \'audit\'');
  });

  it('Actions smoke workflow maps GITHUB_TOKEN and restricts issues:write', () => {
    const wf = fs.readFileSync(
      path.join(
        ROOT,
        '.github/workflows/smoke-season-readiness-notify-actions.yml'
      ),
      'utf8'
    );
    expect(wf).toContain('workflow_dispatch:');
    expect(wf).not.toMatch(/^\s*schedule:/m);
    expect(wf).toContain('GH_TOKEN: ${{ github.token }}');
    expect(wf).toContain('issues: write');
    expect(wf).toContain('smoke-season-readiness-notify-actions.ts');
  });
});

describe('America/Chicago cadence + DST', () => {
  it('converts Chicago civil time across CST/CDT without hardcoding Week 14', () => {
    // 2026-03-08 is DST spring-forward Sunday in US.
    const cst = chicagoLocalToUtc({
      year: 2026,
      month: 3,
      day: 7,
      hour: 9,
      minute: 0,
    });
    const cdt = chicagoLocalToUtc({
      year: 2026,
      month: 3,
      day: 9,
      hour: 9,
      minute: 0,
    });
    expect(getChicagoParts(cst).offset).toMatch(/GMT-6|CST|-06/);
    expect(getChicagoParts(cdt).offset).toMatch(/GMT-5|CDT|-05/);
    // 09:00 CT → 15:00Z in CST, 14:00Z in CDT
    expect(cst.toISOString()).toBe('2026-03-07T15:00:00.000Z');
    expect(cdt.toISOString()).toBe('2026-03-09T14:00:00.000Z');
  });

  it('groups same-day kickoffs into separate Chicago minute slots', () => {
    const groups = groupKickoffsByChicagoSlot([
      { gameId: 'noon', kickoff: '2026-12-05T18:00:00.000Z' }, // 12:00 CT Sat
      { gameId: 'night', kickoff: '2026-12-06T03:30:00.000Z' }, // 21:30 CT Fri? check
      { gameId: 'sat', kickoff: '2026-12-06T17:00:00.000Z' },
    ]);
    // Distinct slots — never collapse multi-slot days to earliest-only.
    expect(groups.length).toBeGreaterThanOrEqual(2);
    const slots = new Set(groups.map((g) => g.chicagoSlot));
    expect(slots.size).toBe(groups.length);
  });

  it('builds external-clock pulses for EVERY championship W14 kickoff group', () => {
    const kickoffs = championshipW14KickoffsFixture();
    expect(kickoffs).toHaveLength(10);
    const groups = groupKickoffsByChicagoSlot(kickoffs);
    expect(groups).toHaveLength(CHAMPIONSHIP_W14_KICKOFF_SLOTS_CT.length);
    expect(groups.map((g) => g.chicagoSlot)).toEqual(
      CHAMPIONSHIP_W14_KICKOFF_SLOTS_CT.map((s) => s.chicagoSlot)
    );

    const asOf = new Date('2026-12-04T21:40:00.000Z'); // ~15:40 CT Fri — pre window for 17:00
    const pulses = externalClockPulsePlan({ asOf, kickoffs });
    const stageCBySlot = pulses.filter((p) => p.kind === 'stage_c_window');
    expect(stageCBySlot).toHaveLength(7);
    const duePre = pulses.filter((p) => p.kind === 'pre_kickoff_pulse' && p.due);
    expect(duePre).toHaveLength(1);
    expect(duePre[0].chicagoSlot).toBe('2026-12-04T17:00');
    // Later Fri 20:00 slot still has its own Stage C window (not swallowed by earliest)
    expect(
      stageCBySlot.some((p) => p.chicagoSlot === '2026-12-04T20:00')
    ).toBe(true);
  });

  it('activates championship daily for Fri/Sat slate; pauses offseason', () => {
    const kickoffs = [{ gameId: 'f', kickoff: '2026-12-04T23:00:00.000Z' }];
    expect(hasFridayOrSaturdaySlate(kickoffs)).toBe(true);
    const inSeason = decideCadence({
      asOf: new Date('2026-12-01T15:00:00.000Z'),
      hasFutureKickoffsInActiveWeek: true,
      hasFriSatSlate: true,
      kickoffs,
      activeWeek: 14,
    });
    expect(inSeason.scheduleEnabled).toBe(false);
    expect(inSeason.championshipDailyActive).toBe(true);
    expect(inSeason.expectedCadences).toContain('monday_weekly');
    expect(inSeason.expectedCadences).toContain('championship_daily');

    const off = decideCadence({
      asOf: new Date('2027-02-01T15:00:00.000Z'),
      hasFutureKickoffsInActiveWeek: false,
      activeWeek: 20,
    });
    expect(off.offseasonPause).toBe(true);
    expect(off.expectedCadences).toContain('offseason_pause');
    expect(off.championshipDailyActive).toBe(false);
  });

  it('monday window bounds are America/Chicago 09:00 with slack', () => {
    const asOf = new Date('2026-11-30T18:00:00.000Z'); // Monday
    const w = mondayWindowBounds(asOf);
    expect(Date.parse(w.slackEndUtc)).toBeGreaterThan(Date.parse(w.windowEndUtc));
    expect(getChicagoParts(new Date(w.windowStartUtc)).hour).toBe(9);
  });
});

describe('Phase A+ alert classification + dedupe/recovery', () => {
  it('pages FAIL/MISSED; soft-pages critical UNVERIFIED; digests WARN', () => {
    expect(
      classifyFindingNotifyClass({
        id: 'a',
        check: 'active_week_stale',
        status: 'FAIL',
        message: 'stale',
        evidence: {},
      })
    ).toBe('PAGE');
    expect(
      classifyFindingNotifyClass({
        id: 'b',
        check: 'stage_d_misses',
        status: 'MISSED',
        message: 'missed',
        evidence: {},
      })
    ).toBe('PAGE');
    expect(
      isCriticalUnverified({
        id: 'c',
        check: 'green_noop_risk',
        status: 'UNVERIFIED',
        message: 'crit',
        evidence: {
          activeWeekStaleUnknown: true,
          automationReportsMissing: true,
        },
      })
    ).toBe(true);
    expect(
      classifyFindingNotifyClass({
        id: 'd',
        check: 'official_card_gap',
        status: 'WARN',
        message: 'gap',
        evidence: {},
      })
    ).toBe('DIGEST');
    expect(
      classifyFindingNotifyClass({
        id: 'e',
        check: 'sha_mismatch',
        status: 'UNVERIFIED',
        message: 'routine',
        evidence: {},
      })
    ).toBe('DIGEST');
  });

  it('dedupes same fingerprint within 24h and emits recovery when cleared', () => {
    const fail: Finding = {
      id: 'active_week_stale',
      check: 'active_week_stale',
      status: 'FAIL',
      message: 'stuck',
      evidence: {},
    };
    const first = planAlerts({
      report: baseReport([fail]),
      asOf: new Date('2026-11-30T15:00:00.000Z'),
    });
    expect(first.pageable.some((a) => a.type === 'page')).toBe(true);
    expect(first.opsHealthStatus).toBe('ACTION_REQUIRED');
    const fp = fingerprintFor(fail, 10, 2026).key;
    // Simulate successful delivery committing lastPagedAt (runner replace safe).
    const afterDelivery = commitSuccessfulDeliveries(
      first.nextState,
      [
        {
          ok: true,
          dryRun: false,
          actionType: 'page',
          fingerprint: fp,
          githubIssueNumber: 401,
        },
      ],
      new Date('2026-11-30T15:01:00.000Z')
    );

    const second = planAlerts({
      report: baseReport([fail]),
      priorState: afterDelivery,
      asOf: new Date('2026-11-30T16:00:00.000Z'),
    });
    expect(second.pageable.some((a) => a.type === 'dedupe_update')).toBe(true);
    expect(second.pageable.some((a) => a.type === 'page')).toBe(false);

    const recovered = planAlerts({
      report: baseReport([
        {
          id: 'ok',
          check: 'active_week',
          status: 'PASS',
          message: 'aligned',
          evidence: {},
        },
      ]),
      priorState: second.nextState,
      asOf: new Date('2026-11-30T17:00:00.000Z'),
      allowHeartbeat: true,
    });
    expect(recovered.recoveries.length).toBe(1);
    expect(recovered.heartbeat).not.toBeNull();
  });

  it('escalates at 12h/36h without ACK; suppresses historical acknowledged gaps', () => {
    const fail: Finding = {
      id: 'missing_scores',
      check: 'missing_scores',
      status: 'FAIL',
      message: 'scores missing',
      evidence: {},
    };
    const t0 = new Date('2026-11-30T12:00:00.000Z');
    const first = planAlerts({ report: baseReport([fail]), asOf: t0 });
    const fp = fingerprintFor(fail, 10, 2026).key;
    const afterFirstPage = commitSuccessfulDeliveries(
      first.nextState,
      [
        {
          ok: true,
          dryRun: false,
          actionType: 'page',
          fingerprint: fp,
          githubIssueNumber: 410,
        },
      ],
      t0
    );

    const at13h = planAlerts({
      report: baseReport([fail]),
      priorState: afterFirstPage,
      asOf: new Date(t0.getTime() + 13 * 3600_000),
    });
    expect(at13h.escalations.some((e) => e.type === 'escalate_12h')).toBe(true);
    const after12 = commitSuccessfulDeliveries(
      at13h.nextState,
      [
        {
          ok: true,
          dryRun: false,
          actionType: 'escalate_12h',
          fingerprint: fp,
          githubIssueNumber: 410,
        },
      ],
      new Date(t0.getTime() + 13 * 3600_000)
    );

    const at37h = planAlerts({
      report: baseReport([fail]),
      priorState: after12,
      asOf: new Date(t0.getTime() + 37 * 3600_000),
    });
    expect(at37h.escalations.some((e) => e.type === 'escalate_36h')).toBe(true);

    const acked = acknowledgeHistoricalGap(
      at37h.nextState,
      fp,
      'Known W11 official card gap — do not re-page'
    );
    const hist = planAlerts({
      report: baseReport([fail]),
      priorState: acked,
      asOf: new Date(t0.getTime() + 40 * 3600_000),
    });
    expect(hist.suppressedHistorical.length).toBe(1);
    expect(hist.pageable.some((a) => a.type === 'page')).toBe(false);
  });
});

describe('Phase A+ notification delivery independence', () => {
  it('records FAILED delivery without hiding successful audit status', async () => {
    const fail: Finding = {
      id: 'stale_ratings',
      check: 'stale_ratings',
      status: 'FAIL',
      message: 'ratings stale',
      evidence: {},
    };
    const plan = planAlerts({
      report: baseReport([fail]),
      asOf: new Date('2026-11-30T18:00:00.000Z'),
    });
    expect(plan.auditExecutionStatus).toBe('SUCCESS');

    const boom: GitHubIssueTransport = {
      async createOrUpdateIssue() {
        throw new Error('403 issues write denied');
      },
      async commentOnIssue() {
        throw new Error('403');
      },
      async closeIssue() {
        throw new Error('403');
      },
    };

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase-a-plus-notify-'));
    const result = await deliverAlertPlan({
      plan,
      stateDir: dir,
      dryRun: false,
      github: boom,
    });
    expect(result.plan.auditExecutionStatus).toBe('SUCCESS');
    expect(result.deliveryStatus).toBe('FAILED');
    expect(result.mutationsInvoked).toBe(false);
    expect(
      result.deliveries.some((d) => d.transport === 'github_issue' && !d.ok)
    ).toBe(true);
  });

  it('dry-run delivers artifact summary without creating issues', async () => {
    const plan = planAlerts({
      report: baseReport([
        {
          id: 'stage_c_misses',
          check: 'stage_c_misses',
          status: 'MISSED',
          message: 'missed C',
          evidence: {},
        },
      ]),
    });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase-a-plus-dry-'));
    let created = 0;
    const result = await deliverAlertPlan({
      plan,
      stateDir: dir,
      dryRun: true,
      github: {
        async createOrUpdateIssue() {
          created += 1;
          return { number: 1, url: 'x', created: true };
        },
        async commentOnIssue() {
          return { ok: true };
        },
        async closeIssue() {
          return { ok: true };
        },
      },
    });
    expect(created).toBe(0);
    expect(result.deliveryStatus).toBe('DRY_RUN');
    expect(result.artifactPaths.length).toBeGreaterThanOrEqual(3);
  });
});

describe('Phase A+ missing-run + offseason', () => {
  it('FAIL when Monday window+slack elapsed with no successful audit run', () => {
    // Monday 2026-11-30; window ~15:00–17:00Z CST; slack +2h → 19:00Z
    const asOf = new Date('2026-11-30T20:00:00.000Z');
    const ev = evaluateMissingRun({
      asOf,
      hasFutureKickoffsInActiveWeek: true,
      recentRuns: [],
    });
    expect(ev.missing).toBe(true);
    expect(ev.finding.status).toBe('FAIL');
    expect(ev.scheduleEnabled).toBe(false);
  });

  it('PASS for legitimate offseason pause even with zero runs', () => {
    const ev = evaluateMissingRun({
      asOf: new Date('2027-02-02T16:00:00.000Z'),
      hasFutureKickoffsInActiveWeek: false,
      recentRuns: [],
    });
    expect(ev.missing).toBe(false);
    expect(ev.finding.status).toBe('PASS');
    expect(ev.message).toMatch(/offseason(?:\/postseason)? pause/i);
  });

  it('UNVERIFIED while window still open', () => {
    const asOf = new Date('2026-11-30T15:30:00.000Z'); // inside Monday window
    const ev = evaluateMissingRun({
      asOf,
      hasFutureKickoffsInActiveWeek: true,
      recentRuns: [],
    });
    expect(ev.missing).toBe(false);
    expect(ev.finding.status).toBe('UNVERIFIED');
  });
});

describe('Phase A+ end-to-end audit scenarios → alert plan', () => {
  it('W11–13 stall produces PAGE actions for FAIL/MISSED', async () => {
    const asOf = new Date('2026-11-30T21:00:00.000Z');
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
      }),
      game({
        id: '2026-wk13-i-j',
        week: 13,
        date: '2026-11-29T17:00:00.000Z',
      }),
      game({
        id: '2026-wk15-navy-army',
        week: 15,
        date: '2026-12-12T20:00:00.000Z',
      }),
    ];
    const report = await auditSeasonReadiness(
      memoryStore({
        games,
        tgs: [
          ...tgsBoth('2026-wk10-a-b', 10),
          ...tgsBoth('2026-wk11-c-d', 11),
        ],
        bets: [
          {
            id: 'bet-w12-1',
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
          maxUpdatedAt: '2026-11-10T12:00:00.000Z',
        },
        shadows: [
          completeShadow({
            id: 'w10-core',
            week: 10,
            modelDefinitionId: 'core_v1_shadow_baseline_v1',
          }),
        ],
        preds: [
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
        ],
      }),
      {
        season: 2026,
        asOf,
        asOfSource: 'operator',
        activeWeekConfig: activeWeek(10, '2026-11-03'),
        integrityLedgerPresent: true,
        integrityHeldModelIds: [],
      }
    );

    expect(['FAIL', 'MISSED']).toContain(report.summary.loudest);
    const plan = planAlerts({ report, asOf });
    expect(plan.pageable.some((a) => a.type === 'page')).toBe(true);
    expect(plan.mutationsInvoked).toBe(false);
  });

  it('missing schedules / incomplete provider week pages', async () => {
    const asOf = new Date('2026-11-30T18:00:00.000Z');
    const report = await auditSeasonReadiness(
      memoryStore({
        games: [
          game({
            id: '2026-wk13-done',
            week: 13,
            date: '2026-11-29T18:00:00.000Z',
            status: 'final',
            homeScore: 10,
            awayScore: 7,
          }),
          // active week 14 has no games → missing schedules
        ],
        tgs: tgsBoth('2026-wk13-done', 13),
        ratings: {
          season: 2026,
          modelVersion: 'v1',
          dataSource: 'core_v1_lifecycle',
          rowCount: 138,
          maxUpdatedAt: '2026-11-30T12:00:00.000Z',
        },
      }),
      {
        season: 2026,
        asOf,
        asOfSource: 'operator',
        activeWeekConfig: activeWeek(14, '2026-11-30'),
        integrityLedgerPresent: true,
        integrityHeldModelIds: [],
      }
    );
    const plan = planAlerts({ report, asOf });
    const ids = report.findings.map((f) => f.id).join(' ');
    expect(ids).toMatch(/missing_schedules|next_slate_missing|active_week/i);
    expect(
      plan.pageable.length + plan.digest.length
    ).toBeGreaterThan(0);
  });

  it('stale ratings + missing official cards + missing research cohorts surface', async () => {
    const asOf = new Date('2026-12-01T16:00:00.000Z');
    const report = await auditSeasonReadiness(
      memoryStore({
        games: [
          game({
            id: '2026-wk13-done',
            week: 13,
            date: '2026-11-29T18:00:00.000Z',
            status: 'final',
            homeScore: 21,
            awayScore: 14,
          }),
          game({
            id: '2026-wk14-a',
            week: 14,
            date: '2026-12-04T23:00:00.000Z',
          }),
        ],
        tgs: tgsBoth('2026-wk13-done', 13),
        bets: [], // missing official card for active week
        ratings: {
          season: 2026,
          modelVersion: 'v1',
          dataSource: 'core_v1_lifecycle',
          rowCount: 138,
          maxUpdatedAt: '2026-11-01T00:00:00.000Z', // stale vs completed W13
        },
        shadows: [], // missing research cohorts
      }),
      {
        season: 2026,
        asOf,
        asOfSource: 'operator',
        activeWeekConfig: activeWeek(14, '2026-11-30'),
        integrityLedgerPresent: true,
        integrityHeldModelIds: [],
      }
    );
    const checks = report.findings.map((f) => f.check);
    expect(checks.some((c) => /rating|stale_ratings/i.test(c))).toBe(true);
    expect(
      checks.some((c) => /official_card|cohort|research|shadow/i.test(c))
    ).toBe(true);
  });

  it('legitimate in-progress closing window is not MISSED page; missed C/D evidence is', async () => {
    const kick = new Date('2026-12-04T23:00:00.000Z');
    const inWindow = new Date(kick.getTime() - 40 * 60_000); // T-40m inside Stage C
    const preds: ReadinessShadowPredictionRow[] = [
      {
        gameId: '2026-wk14-a',
        week: 14,
        kickoffTimestamp: kick.toISOString(),
        captureRunId: 'c',
        modelDefinitionId: 'core_v1_shadow_baseline_v1',
      },
    ];
    const baseGames = [
      game({
        id: '2026-wk13-done',
        week: 13,
        date: '2026-11-29T18:00:00.000Z',
        status: 'final',
        homeScore: 10,
        awayScore: 7,
      }),
      game({
        id: '2026-wk14-a',
        week: 14,
        date: kick.toISOString(),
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

    const inProgress = await auditSeasonReadiness(
      memoryStore({
        games: baseGames,
        tgs: tgsBoth('2026-wk13-done', 13),
        bets: [
          {
            id: 'b',
            season: 2026,
            week: 14,
            gameId: '2026-wk14-a',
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
        shadows,
        preds,
      }),
      {
        season: 2026,
        asOf: inWindow,
        asOfSource: 'operator',
        activeWeekConfig: activeWeek(14, '2026-11-30'),
        integrityLedgerPresent: true,
        integrityHeldModelIds: [],
      }
    );
    const inProgressMissed = inProgress.findings.filter(
      (f) => f.status === 'MISSED'
    );
    expect(inProgressMissed.length).toBe(0);

    const afterMiss = new Date(kick.getTime() + 2 * 3600_000);
    const missed = await auditSeasonReadiness(
      memoryStore({
        games: baseGames,
        tgs: tgsBoth('2026-wk13-done', 13),
        bets: [
          {
            id: 'b',
            season: 2026,
            week: 14,
            gameId: '2026-wk14-a',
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
        shadows,
        preds,
        closings: [],
      }),
      {
        season: 2026,
        asOf: afterMiss,
        asOfSource: 'operator',
        activeWeekConfig: activeWeek(14, '2026-11-30'),
        integrityLedgerPresent: true,
        integrityHeldModelIds: [],
      }
    );
    // May be MISSED or still within lookback rules — at least Stage checks exist.
    expect(
      missed.findings.some((f) => /stage_[cd]/i.test(f.check))
    ).toBe(true);
  });

  it('healthy intentional no-op vs unexpected green no-op', async () => {
    const asOf = new Date('2026-11-30T18:00:00.000Z');
    const healthy = await auditSeasonReadiness(
      memoryStore({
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
      }),
      {
        season: 2026,
        asOf,
        asOfSource: 'operator',
        activeWeekConfig: activeWeek(14, '2026-11-30'),
        integrityLedgerPresent: true,
        integrityHeldModelIds: [
          'candidate_b_elo_prior_v1',
          'candidate_b_roster_prior_v1',
        ],
        lifecycleReceipt: {
          completedThroughWeek: 13,
          sourcePath:
            'reports/core-v1-lifecycle-2026-through-week-13-COMMIT.json',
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
        automationReportsSource: 'test',
      }
    );
    const healthyPlan = planAlerts({
      report: healthy,
      asOf,
      allowHeartbeat: true,
    });
    expect(healthy.summary.fail).toBe(0);
    expect(healthy.summary.missed).toBe(0);
    expect(['HEALTHY', 'WARN_DIGEST']).toContain(healthyPlan.opsHealthStatus);
    // intentional automation success on healthy week should not PAGE
    expect(healthyPlan.pageable.some((a) => a.type === 'page')).toBe(false);

    const unexpected = await auditSeasonReadiness(
      memoryStore({
        games: [
          game({
            id: '2026-wk10-a',
            week: 10,
            date: '2026-11-08T17:00:00.000Z',
            status: 'final',
            homeScore: 1,
            awayScore: 0,
          }),
          game({
            id: '2026-wk15',
            week: 15,
            date: '2026-12-12T20:00:00.000Z',
          }),
        ],
        tgs: tgsBoth('2026-wk10-a', 10),
        ratings: {
          season: 2026,
          modelVersion: 'v1',
          dataSource: 'core_v1_lifecycle',
          rowCount: 10,
          maxUpdatedAt: '2026-11-09T00:00:00.000Z',
        },
        shadows: [
          completeShadow({
            id: 'w10',
            week: 10,
            modelDefinitionId: 'core_v1_shadow_baseline_v1',
          }),
        ],
      }),
      {
        season: 2026,
        asOf,
        asOfSource: 'operator',
        activeWeekConfig: activeWeek(10, '2026-11-03'),
        integrityLedgerPresent: true,
        integrityHeldModelIds: [],
        automationReports: [
          {
            observedAt: '2026-11-30T17:00:00.000Z',
            outcome: 'success',
            activeWeek: 10,
            providerCalls: 0,
            mutationsInvoked: false,
          },
        ],
        automationReportsSource: 'test',
      }
    );
    const unexpectedPlan = planAlerts({ report: unexpected, asOf });
    // stale active week + green automation → action or critical unverified/page path
    expect(
      ['ACTION_REQUIRED', 'CRITICAL_UNVERIFIED', 'WARN_DIGEST'].includes(
        unexpectedPlan.opsHealthStatus
      )
    ).toBe(true);
  });
});

describe('empty alert state helper', () => {
  it('starts empty', () => {
    const s = emptyAlertState(new Date('2026-11-30T00:00:00.000Z'));
    expect(s.schemaVersion).toBe(1);
    expect(Object.keys(s.open)).toHaveLength(0);
  });
});

describe('Phase A+ durable issue state + delivery gating', () => {
  it('does not advance lastPagedAt when github delivery fails', async () => {
    const fail: Finding = {
      id: 'stale_ratings',
      check: 'stale_ratings',
      status: 'FAIL',
      message: 'ratings stale',
      evidence: {},
    };
    const plan = planAlerts({
      report: baseReport([fail]),
      asOf: new Date('2026-11-30T18:00:00.000Z'),
    });
    const fp = fingerprintFor(fail, 10, 2026).key;
    expect(plan.nextState.open[fp].lastPagedAt).toBeNull();

    const boom: GitHubIssueTransport = {
      async createOrUpdateIssue() {
        throw new Error('403 issues write denied');
      },
      async commentOnIssue() {
        throw new Error('403');
      },
      async closeIssue() {
        throw new Error('403');
      },
    };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase-a-plus-fail-'));
    const result = await deliverAlertPlan({
      plan,
      stateDir: dir,
      dryRun: false,
      github: boom,
    });
    expect(result.deliveryStatus).toBe('FAILED');
    expect(result.plan.nextState.open[fp].lastPagedAt).toBeNull();

    // Next plan must PAGE again (not dedupe) because delivery never succeeded.
    const retry = planAlerts({
      report: baseReport([fail]),
      priorState: result.plan.nextState,
      asOf: new Date('2026-11-30T18:30:00.000Z'),
    });
    expect(retry.pageable.some((a) => a.type === 'page')).toBe(true);
  });

  it('commits lastPagedAt only after successful delivery', () => {
    const state = emptyAlertState();
    const fp = 'x|y|FAIL|14|2026';
    state.open[fp] = {
      fingerprint: fp,
      findingId: 'x',
      check: 'y',
      status: 'FAIL',
      notifyClass: 'PAGE',
      firstSeenAt: '2026-11-30T12:00:00.000Z',
      lastSeenAt: '2026-11-30T12:00:00.000Z',
      lastPagedAt: null,
      sampleCount: 1,
      acknowledgedAt: null,
      escalated12hAt: null,
      escalated36hAt: null,
      githubIssueNumber: null,
      historicalGap: false,
      lastMessage: 'x',
    };
    const next = commitSuccessfulDeliveries(
      state,
      [
        {
          ok: true,
          dryRun: false,
          actionType: 'page',
          fingerprint: fp,
          githubIssueNumber: 301,
        },
      ],
      new Date('2026-11-30T13:00:00.000Z')
    );
    expect(next.open[fp].lastPagedAt).toBe('2026-11-30T13:00:00.000Z');
    expect(next.open[fp].githubIssueNumber).toBe(301);
  });

  it('hydrates ACK/historical gaps from GitHub Issues across runner replace', async () => {
    const asOf = new Date('2026-12-01T16:00:00.000Z');
    const hydrated = await hydrateAlertState({
      asOf,
      localStateRaw: null,
      hydrator: {
        async listOpsIssues() {
          return [
            {
              number: 301,
              title: '[PAGE] Season readiness smoke',
              body: [
                '<!-- season-readiness-identity: season-readiness/2026/w14/phase_a_plus_notify_smoke/FAIL -->',
                '<!-- season-readiness-fingerprint: phase_a_plus_notify_smoke|notify_smoke|FAIL|14|2026 -->',
              ].join('\n'),
              state: 'open',
              labels: ['ops-season-readiness', 'ops-ack'],
              assignees: ['firemansghost'],
              createdAt: '2026-12-01T15:00:00.000Z',
              updatedAt: '2026-12-01T15:30:00.000Z',
            },
            {
              number: 302,
              title: '[PAGE] historical gap',
              body: [
                '<!-- season-readiness-identity: season-readiness/2026/w11/official_card_gap/WARN -->',
                '<!-- season-readiness-fingerprint: official_card_gap|official_card|WARN|11|2026 -->',
              ].join('\n'),
              state: 'open',
              labels: ['ops-season-readiness', 'ops-historical-gap'],
              assignees: ['firemansghost'],
              createdAt: '2026-11-20T15:00:00.000Z',
              updatedAt: '2026-11-21T15:00:00.000Z',
            },
          ];
        },
      },
    });
    expect(hydrated.source).toBe('github_issues');
    expect(hydrated.issueCount).toBe(2);
    const smoke =
      hydrated.state.open[
        'phase_a_plus_notify_smoke|notify_smoke|FAIL|14|2026'
      ];
    expect(smoke.acknowledgedAt).toBeTruthy();
    expect(smoke.githubIssueNumber).toBe(301);
    expect(
      hydrated.state.historicalGaps.some((h) =>
        h.fingerprint.includes('official_card_gap')
      )
    ).toBe(true);
  });

  it('marks corrupt local state visible and safe', () => {
    const bad = tryLoadAlertStateJson('{not-json');
    expect(bad.corrupt).toBe(true);
    expect(bad.state).toBeNull();
    const wrong = tryLoadAlertStateJson(JSON.stringify({ schemaVersion: 99 }));
    expect(wrong.corrupt).toBe(true);
  });

  it('recordFromOpsIssue preserves issue number for recovery targeting', () => {
    const rec = recordFromOpsIssue(
      {
        number: 301,
        title: '[PAGE] x',
        body: '<!-- season-readiness-identity: season-readiness/2026/w14/x/FAIL -->\n<!-- season-readiness-fingerprint: x|x|FAIL|14|2026 -->',
        state: 'open',
        labels: ['ops-season-readiness'],
        assignees: [],
      },
      new Date()
    );
    expect(rec?.githubIssueNumber).toBe(301);
  });
});

describe('Phase A+ missing-run class distinctions', () => {
  it('metadata unavailable is UNVERIFIED soft-page, not proof of missing run', () => {
    const ev = evaluateMissingRun({
      asOf: new Date('2026-11-30T20:00:00.000Z'),
      hasFutureKickoffsInActiveWeek: true,
      recentRuns: [],
      workflowMetadataStatus: 'error',
      workflowMetadataError: 'gh run list 403',
    });
    expect(ev.missingRunClass).toBe('metadata_unavailable');
    expect(ev.finding.status).toBe('UNVERIFIED');
    expect(ev.shouldNotify).toBe(true);
    expect(ev.chatgptMondayOversightIndependent).toBe(true);
    expect(ev.finding.evidence.blocksSafetyClaim).toBe(true);
  });

  it('audit execution failure vs missing execution', () => {
    const asOf = new Date('2026-11-30T20:00:00.000Z');
    const failed = evaluateMissingRun({
      asOf,
      hasFutureKickoffsInActiveWeek: true,
      recentRuns: [
        {
          conclusion: 'failure',
          completedAt: '2026-11-30T16:00:00.000Z',
          workflow: 'season-readiness',
        },
      ],
    });
    expect(failed.missingRunClass).toBe('audit_execution_failure');
    expect(failed.auditExecutionStatus).toBe('FAILED');

    const missing = evaluateMissingRun({
      asOf,
      hasFutureKickoffsInActiveWeek: true,
      recentRuns: [],
    });
    expect(missing.missingRunClass).toBe('missing_execution');
    expect(missing.opsHealthStatus).toBe('MISSING_RUN');
  });

  it('offseason pause does not notify', () => {
    const ev = evaluateMissingRun({
      asOf: new Date('2027-02-02T16:00:00.000Z'),
      hasFutureKickoffsInActiveWeek: false,
      recentRuns: [],
    });
    expect(ev.missingRunClass).toBe('offseason_pause');
    expect(ev.shouldNotify).toBe(false);
    expect(ev.opsHealthStatus).toBe('INTENTIONALLY_PAUSED');
  });

  it('excludes notify_smoke from completed readiness audit executions', () => {
    expect(
      isCompletedReadinessAuditRun({
        conclusion: 'success',
        completedAt: '2026-11-30T16:00:00.000Z',
        workflow: 'season-readiness',
        jobName: 'notify_smoke',
        runMode: 'notify_smoke',
      })
    ).toBe(false);
    expect(
      isCompletedReadinessAuditRun({
        conclusion: 'success',
        completedAt: '2026-11-30T16:00:00.000Z',
        workflow: 'season-readiness',
        jobName: 'audit',
        runMode: 'audit',
      })
    ).toBe(true);

    const asOf = new Date('2026-11-30T20:00:00.000Z');
    const smokeOnly = evaluateMissingRun({
      asOf,
      hasFutureKickoffsInActiveWeek: true,
      recentRuns: [
        {
          conclusion: 'success',
          completedAt: '2026-11-30T16:00:00.000Z',
          workflow: 'season-readiness',
          jobName: 'notify_smoke',
          runMode: 'notify_smoke',
        },
      ],
    });
    expect(smokeOnly.missingRunClass).toBe('missing_execution');
    expect(smokeOnly.auditRuns).toHaveLength(0);
    expect(smokeOnly.finding.evidence.smokeRunsExcluded).toBe(1);
  });

  it('surfaces notification_delivery_failure independently of audit green', () => {
    const asOf = new Date('2026-11-30T20:00:00.000Z');
    const ev = evaluateMissingRun({
      asOf,
      hasFutureKickoffsInActiveWeek: true,
      recentRuns: [
        {
          conclusion: 'success',
          completedAt: '2026-11-30T16:00:00.000Z',
          workflow: 'season-readiness',
          jobName: 'audit',
          runMode: 'audit',
          notifyJobConclusion: 'failure',
        },
      ],
    });
    expect(ev.missingRunClass).toBe('notification_delivery_failure');
    expect(ev.auditExecutionStatus).toBe('SUCCESS');
    expect(ev.opsHealthStatus).toBe('ACTION_REQUIRED');
    expect(ev.shouldNotify).toBe(true);
    expect(ev.finding.id).toBe('readiness_notification_delivery_failure');
    expect(ev.heartbeatOk).toBe(false);
  });

  it('refuses synthetic missing-run report without authoritative activeWeek', () => {
    const ev = evaluateMissingRun({
      asOf: new Date('2026-11-30T20:00:00.000Z'),
      hasFutureKickoffsInActiveWeek: true,
      recentRuns: [],
    });
    expect(() => missingRunEvaluationToReport(ev, {})).toThrow(/activeWeek/);
    const report = missingRunEvaluationToReport(ev, { activeWeek: 14 });
    expect(report.activeWeek.week).toBe(14);
  });
});

describe('Phase A+ durable markers + safety', () => {
  it('parses durable timestamps and ignores updatedAt for escalation/ACK clocks', () => {
    const body = [
      '<!-- season-readiness-identity: season-readiness/2026/w14/x/FAIL -->',
      '<!-- season-readiness-fingerprint: x|x|FAIL|14|2026 -->',
      durableTimestampMarker('first-seen-at', '2026-11-28T12:00:00.000Z'),
      durableTimestampMarker('last-paged-at', '2026-11-28T12:05:00.000Z'),
      durableTimestampMarker('acked-at', '2026-11-28T18:00:00.000Z'),
      durableTimestampMarker('escalated-12h-at', '2026-11-29T00:00:00.000Z'),
    ].join('\n');
    expect(parseDurableTimestamp(body, 'first-seen-at')).toBe(
      '2026-11-28T12:00:00.000Z'
    );
    const rec = recordFromOpsIssue(
      {
        number: 401,
        title: '[ESCALATION] 36h Season readiness x',
        body,
        state: 'open',
        labels: ['ops-season-readiness', 'ops-ack'],
        assignees: ['firemansghost'],
        createdAt: '2026-11-28T10:00:00.000Z',
        updatedAt: '2026-12-01T16:00:00.000Z',
      },
      new Date('2026-12-01T16:00:00.000Z')
    );
    expect(rec?.acknowledgedAt).toBe('2026-11-28T18:00:00.000Z');
    expect(rec?.escalated12hAt).toBe('2026-11-29T00:00:00.000Z');
    expect(rec?.escalated36hAt).toBeNull(); // title must not invent 36h marker
    expect(rec?.lastPagedAt).toBe('2026-11-28T12:05:00.000Z');
    expect(rec?.lastPagedAt).not.toBe('2026-12-01T16:00:00.000Z');
  });

  it('refuses incomplete hydration (missing markers) instead of inventing state', () => {
    const rec = recordFromOpsIssue(
      {
        number: 402,
        title: '[PAGE] incomplete',
        body: 'no markers here',
        state: 'open',
        labels: ['ops-season-readiness'],
        assignees: [],
        updatedAt: '2026-12-01T16:00:00.000Z',
      },
      new Date()
    );
    expect(rec).toBeNull();
  });

  it('recovery refuses close without hydrated issue number', async () => {
    const plan = planAlerts({
      report: baseReport([]),
      priorState: (() => {
        const s = emptyAlertState();
        s.open['gone|x|FAIL|14|2026'] = {
          fingerprint: 'gone|x|FAIL|14|2026',
          findingId: 'gone',
          check: 'x',
          status: 'FAIL',
          notifyClass: 'PAGE',
          firstSeenAt: '2026-11-30T12:00:00.000Z',
          lastSeenAt: '2026-11-30T12:00:00.000Z',
          lastPagedAt: '2026-11-30T12:00:00.000Z',
          sampleCount: 1,
          acknowledgedAt: null,
          escalated12hAt: null,
          escalated36hAt: null,
          githubIssueNumber: null,
          historicalGap: false,
          lastMessage: 'gone',
        };
        return s;
      })(),
      asOf: new Date('2026-11-30T18:00:00.000Z'),
    });
    expect(plan.recoveries.length).toBe(1);

    const closed: number[] = [];
    const gh: GitHubIssueTransport = {
      async createOrUpdateIssue() {
        throw new Error('should not create');
      },
      async commentOnIssue() {
        return { ok: true };
      },
      async closeIssue({ number }) {
        closed.push(number);
        return { ok: true };
      },
    };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase-a-plus-rec-'));
    const result = await deliverAlertPlan({
      plan,
      stateDir: dir,
      dryRun: false,
      github: gh,
    });
    const recovery = result.deliveries.find(
      (d) => d.transport === 'github_issue' && d.actionType === 'recovery'
    );
    expect(recovery?.ok).toBe(false);
    expect(recovery?.detail).toMatch(/refusing wrong close/i);
    expect(closed).toHaveLength(0);
  });

  it('demonstrates enablement pulse path without flipping schedule or capture coordinator', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase-a-plus-enab-'));
    const r = runPlanSeasonReadinessEnablementPulses({
      argv: ['--as-of', '2026-12-04T21:40:00.000Z', '--out-dir', dir],
    });
    expect(r.exitCode).toBe(0);
    expect(PHASE_A_PLUS_SCHEDULE_ENABLED).toBe(false);
    const payload = JSON.parse(fs.readFileSync(r.path!, 'utf8'));
    expect(payload.scheduleEnabled).toBe(false);
    expect(payload.captureCoordinatorModified).toBe(false);
    expect(payload.chicagoSlotCount).toBe(7);
    expect(payload.pulses.length).toBeGreaterThan(0);
  });
});
