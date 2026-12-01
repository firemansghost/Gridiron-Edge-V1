/**
 * Phase A — Read-only 2026 operational season readiness audit (pure logic).
 *
 * Version 2 hardenings (Bobby 12):
 * 1) schedule expectations  2) ratings lifecycle receipt
 * 3) Stage C vs D separate  4) in-window ≠ MISSED
 * 5) SHA checks separate    6) automationReports wire or UNVERIFIED
 * 7) official-card absence classes  8) shadow integrity beyond COMPLETE
 * 9) post-kickoff score grace  10) both team sides/fields
 * 11) market freshness vs deadline  12) --as-of honesty
 *
 * No Prisma import. No mutations. No provider calls.
 * Findings use PASS | WARN | FAIL | MISSED | UNVERIFIED with evidence.
 */

import * as fs from 'fs';
import * as path from 'path';

export const SEASON_READINESS_AUDIT_VERSION = 2 as const;
export const SEASON_READINESS_AUDIT_SEASON = 2026 as const;
export const OFFICIAL_STRATEGY_TAG = 'official_flat_100' as const;
export const CORE_RATINGS_MODEL = 'v1' as const;
export const CORE_RATINGS_SOURCE = 'core_v1_lifecycle' as const;
export const MARKET_STALE_SECONDS = 1800 as const;
/** Enforce 1800s market freshness only inside this many hours of earliest active kickoff. */
export const MARKET_FRESHNESS_ENFORCE_HOURS = 6 as const;
export const STAGE_C_OPEN_MINUTES = 45 as const;
export const STAGE_C_CLOSE_MINUTES = 35 as const;
export const STAGE_D_MINUTES = 30 as const;
export const STAGE_D_LOOKBACK_DAYS = 7 as const;
/** Scores missing within this many hours of kickoff → WARN; after → FAIL. */
export const SCORE_GRACE_HOURS = 6 as const;

export const SHADOW_ALLOWLIST = [
  'core_v1_shadow_baseline_v1',
  'candidate_b_roster_prior_v1',
  'candidate_b_elo_prior_v1',
] as const;

export const ACTIVE_WEEK_CONFIG_RELATIVE_PATH =
  'research/generic-shadow/GENERIC_SHADOW_T30_ACTIVE_WEEK_2026.json' as const;
export const W10_INTEGRITY_LEDGER_RELATIVE_PATH =
  'research/generic-shadow/GENERIC_SHADOW_W10_INTEGRITY_DISPOSITION_20261103.json' as const;

export type FindingStatus = 'PASS' | 'WARN' | 'FAIL' | 'MISSED' | 'UNVERIFIED';
export type AsOfSource = 'operator' | 'wall_clock';

export interface Finding {
  id: string;
  check: string;
  status: FindingStatus;
  message: string;
  evidence: Record<string, unknown>;
}

export interface ActiveWeekConfig {
  capability: string;
  season: number;
  week: number;
  updatedDate: string;
  authority: string;
}

export interface ReadinessGameRow {
  id: string;
  season: number;
  week: number;
  date: Date | string;
  status: string;
  homeScore: number | null;
  awayScore: number | null;
  homeTeamId?: string | null;
  awayTeamId?: string | null;
}

export interface ReadinessTeamGameStatRow {
  gameId: string;
  season: number;
  week: number;
  teamId: string;
  epaOff: number | null;
  epaDef?: number | null;
}

export interface ReadinessBetRow {
  id: string;
  season: number;
  week: number;
  gameId: string;
  strategyTag: string;
  result: string | null;
  stake: number | string;
}

export interface ReadinessRatingsFingerprint {
  season: number;
  modelVersion: string;
  dataSource: string | null;
  rowCount: number;
  maxUpdatedAt: Date | string | null;
}

export interface RatingsLifecycleReceipt {
  completedThroughWeek: number;
  sourcePath?: string | null;
  committedAt?: Date | string | null;
}

export interface ReadinessShadowCaptureRun {
  id: string;
  season: number;
  week: number;
  modelDefinitionId: string;
  captureContext: string;
  status: string;
  repoCommitSha: string;
  totalGames: number;
  availableCount: number;
  unavailableCount?: number;
}

/** Shadow predictions used to scope Stage C/D (not every FBS game). */
export interface ReadinessShadowPredictionRow {
  gameId: string;
  week: number;
  kickoffTimestamp: Date | string;
  captureRunId: string;
  modelDefinitionId: string;
  predictionStatus?: string;
}

export interface ReadinessClosingCoverageRow {
  gameId: string;
  predictionId: string;
  status: string;
  targetTimestamp: Date | string;
  capturedAt: Date | string;
}

export interface ReadinessMarketFreshnessRow {
  gameId: string;
  week: number;
  latestMarketTimestamp: Date | string | null;
  lineCount: number;
}

export interface AutomationReportHint {
  observedAt: Date | string;
  outcome: string;
  activeWeek: number;
  providerCalls?: number;
  mutationsInvoked?: boolean;
  source?: string;
}

export interface SeasonReadinessReadStore {
  loadGames(season: number): Promise<ReadinessGameRow[]>;
  loadTeamGameStats(season: number): Promise<ReadinessTeamGameStatRow[]>;
  loadOfficialBets(season: number): Promise<ReadinessBetRow[]>;
  loadCoreRatingsFingerprint(season: number): Promise<ReadinessRatingsFingerprint | null>;
  loadShadowCaptureRuns(season: number): Promise<ReadinessShadowCaptureRun[]>;
  loadShadowPredictions(season: number): Promise<ReadinessShadowPredictionRow[]>;
  loadClosingCoverageForGames(gameIds: string[]): Promise<ReadinessClosingCoverageRow[]>;
  loadMarketFreshness(season: number, week: number): Promise<ReadinessMarketFreshnessRow[]>;
}

export interface SeasonReadinessAuditInput {
  season: number;
  asOf: Date;
  /** Honesty: operator-supplied --as-of vs wall clock default. */
  asOfSource: AsOfSource;
  activeWeekConfig: ActiveWeekConfig;
  integrityLedgerPresent: boolean;
  integrityHeldModelIds: string[];
  expectedMainSha?: string | null;
  automationReports?: AutomationReportHint[];
  /** How automation reports were obtained (or null if none). */
  automationReportsSource?: string | null;
  lifecycleReceipt?: RatingsLifecycleReceipt | null;
  repoRoot?: string;
}

export interface WeekInventory {
  week: number;
  games: number;
  scored: number;
  final: number;
  tgsRows: number;
  epaRows: number;
  officialBets: number;
  ungradedOfficial: number;
  earliestKickoff: string | null;
  latestKickoff: string | null;
  futureGames: number;
  pastKickoffsUnscored: number;
}

export interface SeasonReadinessAuditReport {
  version: typeof SEASON_READINESS_AUDIT_VERSION;
  mode: 'READ_ONLY';
  season: number;
  asOf: string;
  asOfSource: AsOfSource;
  asOfAmericaChicagoLabel: string;
  activeWeek: ActiveWeekConfig;
  weekInventories: WeekInventory[];
  findings: Finding[];
  summary: {
    pass: number;
    warn: number;
    fail: number;
    missed: number;
    unverified: number;
    loudest: FindingStatus;
  };
  mutationsInvoked: false;
  providerCalls: 0;
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function iso(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  const d = toDate(value);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

/** Operator-facing America/Chicago label without depending on host TZ. */
export function formatAmericaChicagoLabel(asOf: Date): string {
  return (
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Chicago',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZoneName: 'short',
    }).format(asOf) + ' (America/Chicago)'
  );
}

export function parseActiveWeekConfig(raw: unknown, season: number): ActiveWeekConfig {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Active-week config must be a JSON object');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.capability !== 'generic_shadow_t30_active_week_2026') {
    throw new Error('Active-week config capability mismatch');
  }
  if (obj.authority !== 'version_controlled_active_week') {
    throw new Error('Active-week config authority mismatch');
  }
  if (typeof obj.season !== 'number' || obj.season !== season) {
    throw new Error('Active-week config season mismatch');
  }
  if (typeof obj.week !== 'number' || !Number.isInteger(obj.week) || obj.week < 1) {
    throw new Error('Active-week config week must be a positive integer');
  }
  if (typeof obj.updatedDate !== 'string' || !obj.updatedDate.trim()) {
    throw new Error('Active-week config updatedDate required');
  }
  return {
    capability: obj.capability,
    season: obj.season,
    week: obj.week,
    updatedDate: obj.updatedDate,
    authority: obj.authority,
  };
}

export function loadActiveWeekConfigFromDisk(
  repoRoot: string,
  season: number = SEASON_READINESS_AUDIT_SEASON
): ActiveWeekConfig {
  const filePath = path.join(repoRoot, ACTIVE_WEEK_CONFIG_RELATIVE_PATH);
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  return parseActiveWeekConfig(raw, season);
}

export function integrityLedgerExists(repoRoot: string): boolean {
  return fs.existsSync(path.join(repoRoot, W10_INTEGRITY_LEDGER_RELATIVE_PATH));
}

export function loadIntegrityHeldModelIds(repoRoot: string): string[] {
  const filePath = path.join(repoRoot, W10_INTEGRITY_LEDGER_RELATIVE_PATH);
  if (!fs.existsSync(filePath)) return [];
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
    cohorts?: Array<{ modelDefinitionId?: string; decision?: string }>;
  };
  const held = new Set<string>();
  for (const c of raw.cohorts || []) {
    if (c.decision === 'HOLD' && typeof c.modelDefinitionId === 'string') {
      held.add(c.modelDefinitionId);
    }
  }
  return [...held].sort();
}

/**
 * Best-effort load of Core V1 lifecycle COMMIT receipt from reports/.
 * Returns null when absent (ratings check stays heuristic + UNVERIFIED receipt).
 */
export function loadRatingsLifecycleReceiptFromDisk(
  repoRoot: string
): RatingsLifecycleReceipt | null {
  const reportsDir = path.join(repoRoot, 'reports');
  if (!fs.existsSync(reportsDir)) return null;
  const files = fs
    .readdirSync(reportsDir)
    .filter(
      (f) =>
        /^core-v1-lifecycle-2026-through-week-\d+-commit\.json$/i.test(f) ||
        /^core-v1-lifecycle-2026-through-week-\d+-COMMIT\.json$/.test(f)
    )
    .sort();
  if (files.length === 0) return null;
  const latest = files[files.length - 1];
  const full = path.join(reportsDir, latest);
  try {
    const raw = JSON.parse(fs.readFileSync(full, 'utf8')) as Record<string, unknown>;
    const week = Number(raw.completedThroughWeek);
    if (!Number.isInteger(week) || week < 0) return null;
    return {
      completedThroughWeek: week,
      sourcePath: path.join('reports', latest),
      committedAt:
        typeof raw.committedAt === 'string'
          ? raw.committedAt
          : typeof raw.generatedAt === 'string'
            ? raw.generatedAt
            : null,
    };
  } catch {
    return null;
  }
}

/**
 * Best-effort load of recent T-30 automation report hints from reports/.
 */
export function loadAutomationReportHintsFromDisk(
  repoRoot: string
): { reports: AutomationReportHint[]; source: string } | null {
  const reportsDir = path.join(repoRoot, 'reports');
  if (!fs.existsSync(reportsDir)) return null;
  const files = fs
    .readdirSync(reportsDir)
    .filter((f) => /^generic-shadow-t30-automation-v1-2026-.*\.json$/i.test(f))
    .sort();
  if (files.length === 0) return null;
  const hints: AutomationReportHint[] = [];
  for (const f of files.slice(-5)) {
    try {
      const raw = JSON.parse(
        fs.readFileSync(path.join(reportsDir, f), 'utf8')
      ) as Record<string, unknown>;
      const week = Number(raw.activeWeek ?? raw.week);
      const outcome = String(
        raw.outcome ?? raw.status ?? raw.result ?? 'unknown'
      );
      // Scheduled-cycle receipts use observedTimestamp; PLAN/COMMIT often use generatedAt.
      const observedAt =
        (typeof raw.generatedAt === 'string' && raw.generatedAt) ||
        (typeof raw.observedAt === 'string' && raw.observedAt) ||
        (typeof raw.observedTimestamp === 'string' && raw.observedTimestamp) ||
        (typeof raw.asOf === 'string' && raw.asOf) ||
        null;
      if (!Number.isInteger(week) || !observedAt) continue;
      const providerCalls =
        typeof raw.providerCalls === 'number'
          ? raw.providerCalls
          : typeof raw.providerCallsAttempted === 'number'
            ? raw.providerCallsAttempted
            : undefined;
      let mutationsInvoked: boolean | undefined =
        typeof raw.mutationsInvoked === 'boolean'
          ? raw.mutationsInvoked
          : undefined;
      if (
        mutationsInvoked === undefined &&
        Array.isArray(raw.mutationTargetsInvoked)
      ) {
        mutationsInvoked = raw.mutationTargetsInvoked.length > 0;
      }
      hints.push({
        observedAt,
        outcome,
        activeWeek: week,
        providerCalls,
        mutationsInvoked,
        source: path.join('reports', f),
      });
    } catch {
      // skip unreadable
    }
  }
  if (hints.length === 0) return null;
  return {
    reports: hints,
    source: 'reports/generic-shadow-t30-automation-v1-2026-*.json',
  };
}

function scored(g: ReadinessGameRow): boolean {
  return g.homeScore != null && g.awayScore != null;
}

function isFinal(g: ReadinessGameRow): boolean {
  return String(g.status).toLowerCase() === 'final' || scored(g);
}

function kickoffMs(g: ReadinessGameRow): number {
  return toDate(g.date).getTime();
}

function buildWeekInventories(
  games: ReadinessGameRow[],
  tgs: ReadinessTeamGameStatRow[],
  bets: ReadinessBetRow[],
  asOf: Date
): WeekInventory[] {
  const asOfMs = asOf.getTime();
  const weeks = new Set<number>();
  for (const g of games) weeks.add(g.week);
  for (const b of bets) weeks.add(b.week);
  const sorted = [...weeks].sort((a, b) => a - b);
  return sorted.map((week) => {
    const wg = games.filter((g) => g.week === week);
    const wt = tgs.filter((t) => t.week === week);
    const wb = bets.filter(
      (b) => b.week === week && b.strategyTag === OFFICIAL_STRATEGY_TAG
    );
    const kickoffs = wg.map((g) => iso(g.date)).filter(Boolean) as string[];
    kickoffs.sort();
    return {
      week,
      games: wg.length,
      scored: wg.filter(scored).length,
      final: wg.filter(isFinal).length,
      tgsRows: wt.length,
      epaRows: wt.filter((t) => t.epaOff != null).length,
      officialBets: wb.length,
      ungradedOfficial: wb.filter((b) => b.result == null).length,
      earliestKickoff: kickoffs[0] || null,
      latestKickoff: kickoffs[kickoffs.length - 1] || null,
      futureGames: wg.filter((g) => kickoffMs(g) > asOfMs).length,
      pastKickoffsUnscored: wg.filter(
        (g) => kickoffMs(g) <= asOfMs && !scored(g)
      ).length,
    };
  });
}

function loudestStatus(findings: Finding[]): FindingStatus {
  const rank: Record<FindingStatus, number> = {
    PASS: 0,
    UNVERIFIED: 1,
    WARN: 2,
    MISSED: 3,
    FAIL: 4,
  };
  let best: FindingStatus = 'PASS';
  for (const f of findings) {
    if (rank[f.status] > rank[best]) best = f.status;
  }
  return best;
}

function summarize(findings: Finding[]) {
  const summary = {
    pass: 0,
    warn: 0,
    fail: 0,
    missed: 0,
    unverified: 0,
    loudest: 'PASS' as FindingStatus,
  };
  for (const f of findings) {
    if (f.status === 'PASS') summary.pass += 1;
    else if (f.status === 'WARN') summary.warn += 1;
    else if (f.status === 'FAIL') summary.fail += 1;
    else if (f.status === 'MISSED') summary.missed += 1;
    else summary.unverified += 1;
  }
  summary.loudest = loudestStatus(findings);
  return summary;
}

export function parseSeasonReadinessArgs(argv: string[]): {
  season: number;
  asOf: Date | null;
  asOfProvided: boolean;
  expectedMainSha: string | null;
  reportDir: string;
  automationReportsPath: string | null;
} {
  let season: number = SEASON_READINESS_AUDIT_SEASON;
  let asOf: Date | null = null;
  let asOfProvided = false;
  let expectedMainSha: string | null = null;
  let reportDir = 'reports';
  let automationReportsPath: string | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = argv[i + 1];
    if (a === '--season' && next) {
      season = Number(next);
      i += 1;
    } else if (a === '--as-of' && next) {
      asOf = new Date(next);
      asOfProvided = true;
      i += 1;
    } else if (a === '--expected-main-sha' && next) {
      expectedMainSha = next;
      i += 1;
    } else if (a === '--report-dir' && next) {
      reportDir = next;
      i += 1;
    } else if (a === '--automation-reports' && next) {
      automationReportsPath = next;
      i += 1;
    }
  }
  return {
    season,
    asOf,
    asOfProvided,
    expectedMainSha,
    reportDir,
    automationReportsPath,
  };
}

function stageWindows(kickoff: Date | string) {
  const k = toDate(kickoff).getTime();
  return {
    kickoffMs: k,
    stageCOpen: k - STAGE_C_OPEN_MINUTES * 60_000,
    stageCClose: k - STAGE_C_CLOSE_MINUTES * 60_000,
    stageDAt: k - STAGE_D_MINUTES * 60_000,
  };
}

/**
 * Pure audit. Callers supply SELECT rows via SeasonReadinessReadStore.
 */
export async function auditSeasonReadiness(
  store: SeasonReadinessReadStore,
  input: SeasonReadinessAuditInput
): Promise<SeasonReadinessAuditReport> {
  const { season, asOf, activeWeekConfig } = input;
  if (season !== SEASON_READINESS_AUDIT_SEASON) {
    throw new Error(`season must be ${SEASON_READINESS_AUDIT_SEASON}`);
  }

  const [games, tgs, bets, ratings, shadowRuns, shadowPredictions] =
    await Promise.all([
      store.loadGames(season),
      store.loadTeamGameStats(season),
      store.loadOfficialBets(season),
      store.loadCoreRatingsFingerprint(season),
      store.loadShadowCaptureRuns(season),
      store.loadShadowPredictions(season),
    ]);

  const weekInventories = buildWeekInventories(games, tgs, bets, asOf);
  const findings: Finding[] = [];
  const asOfMs = asOf.getTime();
  const activeWeek = activeWeekConfig.week;

  // 12) --as-of honesty (always emit)
  findings.push({
    id: 'as_of_honesty',
    check: 'as_of_honesty',
    status: 'PASS',
    message:
      input.asOfSource === 'operator'
        ? `asOf is operator-supplied (--as-of); not wall clock`
        : `asOf is wall-clock default at audit start`,
    evidence: {
      asOfSource: input.asOfSource,
      asOf: asOf.toISOString(),
      asOfAmericaChicagoLabel: formatAmericaChicagoLabel(asOf),
    },
  });

  const activeWeekGames = games.filter((g) => g.week === activeWeek);
  const activeFuture = activeWeekGames.filter((g) => kickoffMs(g) > asOfMs);
  const activePast = activeWeekGames.filter((g) => kickoffMs(g) <= asOfMs);
  const activeWeekStale =
    activeWeekGames.length > 0 && activeFuture.length === 0;

  const weeksWithFuture = [
    ...new Set(
      games.filter((g) => kickoffMs(g) > asOfMs).map((g) => g.week)
    ),
  ].sort((a, b) => a - b);
  const nextProspectiveWeek = weeksWithFuture[0] ?? null;

  // 1) Wrong / stale active week
  if (activeWeekGames.length === 0) {
    findings.push({
      id: 'active_week_missing_schedules',
      check: 'wrong_active_week',
      status: 'FAIL',
      message: `Active-week config points at week ${activeWeek} but DB has 0 games for that week`,
      evidence: {
        activeWeek,
        nextProspectiveWeek,
        weeksWithFuture,
      },
    });
  } else if (activeWeekStale) {
    findings.push({
      id: 'active_week_stale',
      check: 'wrong_active_week',
      status: 'FAIL',
      message: `Active week ${activeWeek} has no future kickoffs as of audit time`,
      evidence: {
        activeWeek,
        activeWeekGames: activeWeekGames.length,
        activePast: activePast.length,
        nextProspectiveWeek,
        earliestActiveKickoff: iso(
          activeWeekGames
            .slice()
            .sort((a, b) => kickoffMs(a) - kickoffMs(b))[0]?.date
        ),
      },
    });
  } else if (
    nextProspectiveWeek != null &&
    nextProspectiveWeek !== activeWeek
  ) {
    findings.push({
      id: 'active_week_mismatch',
      check: 'wrong_active_week',
      status: 'FAIL',
      message: `Active week ${activeWeek} != next prospective week ${nextProspectiveWeek} with future kickoffs`,
      evidence: { activeWeek, nextProspectiveWeek, weeksWithFuture },
    });
  } else {
    findings.push({
      id: 'active_week_aligned',
      check: 'wrong_active_week',
      status: 'PASS',
      message: `Active week ${activeWeek} aligns with next prospective slate`,
      evidence: {
        activeWeek,
        futureGames: activeFuture.length,
        nextProspectiveWeek,
      },
    });
  }

  // 1b) Schedule expectations — only active/next prospective required
  const expectedWeeks = new Set<number>();
  expectedWeeks.add(activeWeek);
  if (nextProspectiveWeek != null) expectedWeeks.add(nextProspectiveWeek);
  const beyondHorizon = weeksWithFuture.filter((w) => !expectedWeeks.has(w));
  if (nextProspectiveWeek == null) {
    findings.push({
      id: 'next_slate_missing',
      check: 'missing_schedules',
      status: 'FAIL',
      message: 'No future kickoffs found in DB for any week',
      evidence: {
        asOf: asOf.toISOString(),
        weeksPresent: weekInventories.map((w) => w.week),
        expectedWeeks: [...expectedWeeks],
      },
    });
  } else {
    const nextInv = weekInventories.find((w) => w.week === nextProspectiveWeek);
    findings.push({
      id: 'next_slate_present',
      check: 'missing_schedules',
      status: nextInv && nextInv.games > 0 ? 'PASS' : 'FAIL',
      message:
        nextInv && nextInv.games > 0
          ? `Next prospective week ${nextProspectiveWeek} has ${nextInv.games} games (expected slate)`
          : `Next prospective week ${nextProspectiveWeek} missing games`,
      evidence: {
        nextProspectiveWeek,
        expectedWeeks: [...expectedWeeks],
        beyondHorizonWeeks: beyondHorizon,
        inventory: nextInv || null,
        note: 'Weeks beyond next prospective are out of schedule-expectation scope',
      },
    });
    if (beyondHorizon.length > 0) {
      findings.push({
        id: 'schedule_beyond_horizon',
        check: 'schedule_expectations',
        status: 'PASS',
        message: `Future weeks beyond expected slate noted but not required: ${beyondHorizon.join(', ')}`,
        evidence: { beyondHorizon, expectedWeeks: [...expectedWeeks] },
      });
    }
  }

  // 9) Missing scores with post-kickoff grace
  const graceMs = SCORE_GRACE_HOURS * 60 * 60 * 1000;
  const unscoredPast = games.filter(
    (g) => kickoffMs(g) <= asOfMs && !scored(g)
  );
  const unscoredPastGrace = unscoredPast.filter(
    (g) => asOfMs - kickoffMs(g) <= graceMs
  );
  const unscoredPastLate = unscoredPast.filter(
    (g) => asOfMs - kickoffMs(g) > graceMs
  );
  const scoreStatus: FindingStatus =
    unscoredPastLate.length > 0
      ? 'FAIL'
      : unscoredPastGrace.length > 0
        ? 'WARN'
        : 'PASS';
  findings.push({
    id: 'missing_scores',
    check: 'missing_scores',
    status: scoreStatus,
    message:
      scoreStatus === 'PASS'
        ? 'All past kickoffs have scores (or none past)'
        : scoreStatus === 'WARN'
          ? `${unscoredPastGrace.length} past kickoffs unscored within ${SCORE_GRACE_HOURS}h grace`
          : `${unscoredPastLate.length} past kickoffs missing scores after ${SCORE_GRACE_HOURS}h grace`,
    evidence: {
      graceHours: SCORE_GRACE_HOURS,
      withinGraceCount: unscoredPastGrace.length,
      pastGraceCount: unscoredPastLate.length,
      byWeek: weekInventories
        .filter((w) => w.pastKickoffsUnscored > 0)
        .map((w) => ({ week: w.week, unscored: w.pastKickoffsUnscored })),
      samplePastGrace: unscoredPastLate.slice(0, 10).map((g) => g.id),
      sampleWithinGrace: unscoredPastGrace.slice(0, 10).map((g) => g.id),
    },
  });

  // 10) Missing TeamGameStat / EPA — both team sides + fields
  const tgsByGame = new Map<string, ReadinessTeamGameStatRow[]>();
  for (const row of tgs) {
    const list = tgsByGame.get(row.gameId) || [];
    list.push(row);
    tgsByGame.set(row.gameId, list);
  }
  const scoredGames = games.filter(scored);
  const missingHome: string[] = [];
  const missingAway: string[] = [];
  const missingEpaOff: string[] = [];
  const missingEpaDef: string[] = [];
  const missingTeamIds: string[] = [];
  for (const g of scoredGames) {
    const rows = tgsByGame.get(g.id) || [];
    const byTeam = new Map(rows.map((r) => [r.teamId, r]));
    if (g.homeTeamId) {
      const home = byTeam.get(g.homeTeamId);
      if (!home) missingHome.push(g.id);
      else {
        if (home.epaOff == null) missingEpaOff.push(`${g.id}:home`);
        if (home.epaDef == null) missingEpaDef.push(`${g.id}:home`);
      }
    } else {
      missingTeamIds.push(g.id);
      if (rows.length < 2) missingHome.push(g.id);
    }
    if (g.awayTeamId) {
      const away = byTeam.get(g.awayTeamId);
      if (!away) missingAway.push(g.id);
      else {
        if (away.epaOff == null) missingEpaOff.push(`${g.id}:away`);
        if (away.epaDef == null) missingEpaDef.push(`${g.id}:away`);
      }
    } else if (!g.homeTeamId) {
      // already counted above for row-count fallback
    } else {
      missingTeamIds.push(g.id);
      if (rows.length < 2) missingAway.push(g.id);
    }
  }
  const tgsFail =
    missingHome.length +
      missingAway.length +
      missingEpaOff.length +
      missingEpaDef.length >
    0;
  findings.push({
    id: 'missing_team_game_stats_epa',
    check: 'missing_stats_epa',
    status: tgsFail ? 'FAIL' : 'PASS',
    message: tgsFail
      ? `TGS/EPA incomplete: missingHome=${missingHome.length} missingAway=${missingAway.length} missingEpaOff=${missingEpaOff.length} missingEpaDef=${missingEpaDef.length}`
      : 'Scored games have home+away TeamGameStat rows with epa_off and epa_def',
    evidence: {
      scoredGames: scoredGames.length,
      missingHomeCount: missingHome.length,
      missingAwayCount: missingAway.length,
      missingEpaOffCount: missingEpaOff.length,
      missingEpaDefCount: missingEpaDef.length,
      gamesMissingTeamIds: missingTeamIds.slice(0, 10),
      sampleMissingHome: missingHome.slice(0, 10),
      sampleMissingAway: missingAway.slice(0, 10),
      sampleMissingEpaOff: missingEpaOff.slice(0, 10),
      sampleMissingEpaDef: missingEpaDef.slice(0, 10),
    },
  });

  // 5+7) Ungraded official bets + official-card absence classes
  const betsByGame = new Map<string, ReadinessBetRow[]>();
  for (const b of bets.filter((x) => x.strategyTag === OFFICIAL_STRATEGY_TAG)) {
    const list = betsByGame.get(b.gameId) || [];
    list.push(b);
    betsByGame.set(b.gameId, list);
  }
  const ungradedReady: Array<{ gameId: string; week: number; ungraded: number }> =
    [];
  for (const g of scoredGames) {
    const gb = betsByGame.get(g.id) || [];
    const ungraded = gb.filter((b) => b.result == null);
    if (ungraded.length > 0) {
      ungradedReady.push({
        gameId: g.id,
        week: g.week,
        ungraded: ungraded.length,
      });
    }
  }
  const ungradedTotal = ungradedReady.reduce((n, x) => n + x.ungraded, 0);
  findings.push({
    id: 'ungraded_official_bets',
    check: 'ungraded_bets',
    status: ungradedTotal === 0 ? 'PASS' : 'FAIL',
    message:
      ungradedTotal === 0
        ? 'No ungraded official bets on scored games'
        : `${ungradedTotal} ungraded official_flat_100 bets on scored games`,
    evidence: {
      ungradedTotal,
      gamesAffected: ungradedReady.length,
      byWeek: weekInventories
        .filter((w) => w.ungradedOfficial > 0 && w.scored > 0)
        .map((w) => ({
          week: w.week,
          ungraded: w.ungradedOfficial,
          scored: w.scored,
        })),
      sample: ungradedReady.slice(0, 10),
    },
  });

  // Official-card absence classes for completed weeks
  const completedWeeks = weekInventories.filter(
    (w) => w.games > 0 && w.futureGames === 0 && w.scored === w.games
  );
  const weeksWithCards = new Set(
    weekInventories.filter((w) => w.officialBets > 0).map((w) => w.week)
  );
  const absentClasses: Array<Record<string, unknown>> = [];
  for (const w of completedWeeks) {
    if (w.officialBets > 0) continue;
    const neighborsHaveCards =
      weeksWithCards.has(w.week - 1) || weeksWithCards.has(w.week + 1);
    const klass = neighborsHaveCards
      ? 'official_card_gap'
      : 'official_card_absent_no_neighbors';
    absentClasses.push({
      week: w.week,
      class: klass,
      scored: w.scored,
      officialBets: w.officialBets,
    });
  }
  // Active week with futures and zero official bets → expected-card missing
  const activeInv = weekInventories.find((w) => w.week === activeWeek);
  if (activeInv && activeInv.futureGames > 0 && activeInv.officialBets === 0) {
    absentClasses.push({
      week: activeWeek,
      class: 'official_card_missing_active_slate',
      futureGames: activeInv.futureGames,
      officialBets: 0,
    });
  }
  const gapCount = absentClasses.filter(
    (c) =>
      c.class === 'official_card_gap' ||
      c.class === 'official_card_missing_active_slate'
  ).length;
  findings.push({
    id: 'official_card_absence_classes',
    check: 'official_card_absence',
    status:
      gapCount > 0 ? 'WARN' : absentClasses.length > 0 ? 'PASS' : 'PASS',
    message:
      gapCount > 0
        ? `${gapCount} official-card absence class(es) need operator attention`
        : absentClasses.length > 0
          ? 'Official-card absences classified; no neighbor-gap/active-slate misses'
          : 'No official-card absence classes to report',
    evidence: { classes: absentClasses },
  });

  // 2) Stale ratings + lifecycle receipt
  const finalWeeks = [
    ...new Set(games.filter(isFinal).map((g) => g.week)),
  ].sort((a, b) => a - b);
  const maxFinalWeek = finalWeeks.length ? finalWeeks[finalWeeks.length - 1] : null;
  const receipt = input.lifecycleReceipt || null;
  if (receipt) {
    const lag =
      maxFinalWeek != null && receipt.completedThroughWeek < maxFinalWeek;
    findings.push({
      id: 'ratings_lifecycle_receipt',
      check: 'stale_ratings',
      status: lag ? 'FAIL' : 'PASS',
      message: lag
        ? `Lifecycle receipt completedThroughWeek=${receipt.completedThroughWeek} lags maxFinalWeek=${maxFinalWeek}`
        : `Lifecycle receipt completedThroughWeek=${receipt.completedThroughWeek} covers maxFinalWeek=${maxFinalWeek}`,
      evidence: {
        receipt,
        maxFinalWeek,
      },
    });
  } else {
    findings.push({
      id: 'ratings_lifecycle_receipt_missing',
      check: 'stale_ratings',
      status: 'UNVERIFIED',
      message:
        'No Core V1 lifecycle COMMIT receipt in reports/; using updatedAt heuristic only',
      evidence: {
        maxFinalWeek,
        lookedFor: 'reports/core-v1-lifecycle-2026-through-week-*-COMMIT.json',
        actionableLookup: {
          workflow: 'write-core-v1-lifecycle-ratings.yml',
          artifactNamePattern: 'core-v1-lifecycle-2026-through-w{N}-COMMIT',
          reportMemberPattern:
            'core-v1-lifecycle-2026-through-week-{N}-COMMIT.json',
          note: 'Do not regenerate ratings solely to produce a new receipt; download the accepted COMMIT artifact and drop the report JSON into reports/ (or pass an equivalent receipt input).',
        },
      },
    });
  }

  if (!ratings || ratings.rowCount === 0) {
    findings.push({
      id: 'ratings_missing',
      check: 'stale_ratings',
      status: 'FAIL',
      message: 'No core_v1_lifecycle / v1 ratings rows found',
      evidence: { maxFinalWeek },
    });
  } else if (maxFinalWeek == null) {
    findings.push({
      id: 'ratings_no_final_week',
      check: 'stale_ratings',
      status: 'UNVERIFIED',
      message: 'Ratings present but no final/scored weeks to compare',
      evidence: { ratings },
    });
  } else if (!receipt) {
    const maxFinalInv = weekInventories.find((w) => w.week === maxFinalWeek);
    const ratingsUpdated = ratings.maxUpdatedAt
      ? toDate(ratings.maxUpdatedAt).getTime()
      : 0;
    const weekEarliest = maxFinalInv?.earliestKickoff
      ? new Date(maxFinalInv.earliestKickoff).getTime()
      : 0;
    const completeFinal =
      !!maxFinalInv &&
      maxFinalInv.games > 0 &&
      maxFinalInv.scored === maxFinalInv.games &&
      maxFinalInv.epaRows >= maxFinalInv.games * 2;
    const stale =
      completeFinal && weekEarliest > 0 && ratingsUpdated < weekEarliest;
    findings.push({
      id: 'stale_ratings',
      check: 'stale_ratings',
      status: stale ? 'FAIL' : 'PASS',
      message: stale
        ? `Ratings appear stale vs completed final week ${maxFinalWeek} (heuristic)`
        : `Ratings fingerprint present for completed-through week ${maxFinalWeek} (heuristic)`,
      evidence: {
        maxFinalWeek,
        completeFinal,
        ratingsRowCount: ratings.rowCount,
        ratingsMaxUpdatedAt: iso(ratings.maxUpdatedAt),
        weekEarliestKickoff: maxFinalInv?.earliestKickoff || null,
        modelVersion: ratings.modelVersion,
        dataSource: ratings.dataSource,
        heuristic: true,
      },
    });
  }

  // 8) Research cohorts + shadow integrity beyond COMPLETE
  const allowlistRuns = shadowRuns.filter((r) =>
    (SHADOW_ALLOWLIST as readonly string[]).includes(r.modelDefinitionId)
  );
  if (activeFuture.length > 0) {
    const missingModels: string[] = [];
    const present: Record<string, string[]> = {};
    const integrityIssues: Array<Record<string, unknown>> = [];
    for (const modelId of SHADOW_ALLOWLIST) {
      const runs = allowlistRuns.filter(
        (r) =>
          r.week === activeWeek &&
          r.modelDefinitionId === modelId &&
          r.status === 'COMPLETE'
      );
      present[modelId] = runs.map((r) => r.id);
      if (runs.length === 0) missingModels.push(modelId);
      for (const r of runs) {
        const unavailable =
          r.unavailableCount != null
            ? r.unavailableCount
            : Math.max(0, r.totalGames - r.availableCount);
        if (r.availableCount <= 0) {
          integrityIssues.push({
            id: r.id,
            modelDefinitionId: modelId,
            issue: 'complete_but_zero_available',
            totalGames: r.totalGames,
            availableCount: r.availableCount,
            unavailableCount: unavailable,
          });
        } else if (unavailable > 0 && r.availableCount < r.totalGames) {
          integrityIssues.push({
            id: r.id,
            modelDefinitionId: modelId,
            issue: 'partial_availability',
            totalGames: r.totalGames,
            availableCount: r.availableCount,
            unavailableCount: unavailable,
          });
        }
      }
    }
    findings.push({
      id: 'missing_research_cohorts',
      check: 'missing_research_cohorts',
      status: missingModels.length === 0 ? 'PASS' : 'FAIL',
      message:
        missingModels.length === 0
          ? `Active week ${activeWeek} has COMPLETE shadow cohorts for allowlisted models`
          : `Active week ${activeWeek} missing COMPLETE cohorts: ${missingModels.join(', ')}`,
      evidence: {
        activeWeek,
        futureGames: activeFuture.length,
        allowlist: [...SHADOW_ALLOWLIST],
        present,
        missingModels,
      },
    });
    const zeroAvail = integrityIssues.filter(
      (i) => i.issue === 'complete_but_zero_available'
    );
    findings.push({
      id: 'shadow_integrity_beyond_complete',
      check: 'shadow_integrity',
      status:
        zeroAvail.length > 0
          ? 'FAIL'
          : integrityIssues.length > 0
            ? 'WARN'
            : 'PASS',
      message:
        zeroAvail.length > 0
          ? `${zeroAvail.length} COMPLETE shadow run(s) have zero available predictions`
          : integrityIssues.length > 0
            ? `${integrityIssues.length} COMPLETE shadow run(s) have partial availability`
            : 'COMPLETE shadow cohorts have available predictions',
      evidence: { integrityIssues },
    });
  } else {
    findings.push({
      id: 'research_cohorts_not_applicable',
      check: 'missing_research_cohorts',
      status: 'UNVERIFIED',
      message:
        'No future active-week games; research cohort gate not applicable at as_of',
      evidence: { activeWeek, activeFuture: 0 },
    });
    findings.push({
      id: 'shadow_integrity_not_applicable',
      check: 'shadow_integrity',
      status: 'UNVERIFIED',
      message: 'No future active-week games; shadow integrity gate not applicable',
      evidence: { activeWeek },
    });
  }

  // 3+4) Stage C vs D — scoped to shadow predictions; in-window ≠ MISSED
  const lookbackMs = STAGE_D_LOOKBACK_DAYS * 24 * 60 * 60 * 1000;
  const allowlistPreds = shadowPredictions.filter((p) =>
    (SHADOW_ALLOWLIST as readonly string[]).includes(p.modelDefinitionId)
  );
  const predByGame = new Map<string, ReadinessShadowPredictionRow>();
  for (const p of allowlistPreds) {
    if (!predByGame.has(p.gameId)) predByGame.set(p.gameId, p);
  }
  // Candidate once Stage C has opened (not only after Stage D), within lookback of kickoff.
  const stageCandidates = [...predByGame.values()].filter((p) => {
    const w = stageWindows(p.kickoffTimestamp);
    return w.stageCOpen <= asOfMs && w.kickoffMs >= asOfMs - lookbackMs;
  });
  const closing = await store.loadClosingCoverageForGames(
    stageCandidates.map((p) => p.gameId)
  );
  const closingByGame = new Set(closing.map((c) => c.gameId));

  type StageBucket = {
    inWindow: Array<Record<string, unknown>>;
    missed: Array<Record<string, unknown>>;
    covered: number;
  };
  const stageC: StageBucket = { inWindow: [], missed: [], covered: 0 };
  const stageD: StageBucket = { inWindow: [], missed: [], covered: 0 };

  for (const p of stageCandidates) {
    const w = stageWindows(p.kickoffTimestamp);
    const covered = closingByGame.has(p.gameId);
    const base = {
      gameId: p.gameId,
      week: p.week,
      kickoff: iso(p.kickoffTimestamp),
      modelDefinitionId: p.modelDefinitionId,
      stageCWindowStart: iso(new Date(w.stageCOpen)),
      stageCWindowEnd: iso(new Date(w.stageCClose)),
      stageDAt: iso(new Date(w.stageDAt)),
    };
    // Stage C
    if (asOfMs >= w.stageCOpen && asOfMs <= w.stageCClose) {
      if (!covered) stageC.inWindow.push(base);
      else stageC.covered += 1;
    } else if (asOfMs > w.stageCClose) {
      if (covered) stageC.covered += 1;
      else stageC.missed.push(base);
    }
    // Stage D — "in window" = within 5 minutes after T-30 before treating as MISSED
    const stageDGraceEnd = w.stageDAt + 5 * 60_000;
    if (asOfMs >= w.stageDAt && asOfMs <= stageDGraceEnd) {
      if (!covered) stageD.inWindow.push({ ...base, note: 'within_stage_d_grace' });
      else stageD.covered += 1;
    } else if (asOfMs > stageDGraceEnd) {
      if (covered) stageD.covered += 1;
      else stageD.missed.push(base);
    }
  }

  function emitStage(
    stage: 'C' | 'D',
    bucket: StageBucket,
    check: string
  ) {
    if (stageCandidates.length === 0) {
      findings.push({
        id: `stage_${stage.toLowerCase()}_no_candidates`,
        check,
        status: 'PASS',
        message: `No allowlisted shadow predictions with elapsed Stage ${stage} in prior ${STAGE_D_LOOKBACK_DAYS}d`,
        evidence: {
          lookbackDays: STAGE_D_LOOKBACK_DAYS,
          scopedTo: 'allowlisted_shadow_predictions',
        },
      });
      return;
    }
    if (bucket.missed.length > 0) {
      findings.push({
        id: `stage_${stage.toLowerCase()}_misses`,
        check,
        status: 'MISSED',
        message: `${bucket.missed.length} shadow-scoped games missed Stage ${stage} after window close`,
        evidence: {
          candidates: stageCandidates.length,
          covered: bucket.covered,
          missed: bucket.missed.slice(0, 20),
          inWindow: bucket.inWindow.slice(0, 10),
          note: 'Report-only; never invent closings; scoped to allowlisted shadow predictions',
        },
      });
    } else if (bucket.inWindow.length > 0) {
      findings.push({
        id: `stage_${stage.toLowerCase()}_in_window`,
        check,
        status: 'UNVERIFIED',
        message: `${bucket.inWindow.length} games currently in Stage ${stage} window (not MISSED)`,
        evidence: {
          inWindow: bucket.inWindow.slice(0, 20),
          covered: bucket.covered,
        },
      });
    } else {
      findings.push({
        id: `stage_${stage.toLowerCase()}_ok`,
        check,
        status: 'PASS',
        message: `Stage ${stage} closing coverage present for shadow-scoped lookback candidates`,
        evidence: {
          candidates: stageCandidates.length,
          covered: bucket.covered,
        },
      });
    }
  }
  emitStage('C', stageC, 'stage_c_misses');
  emitStage('D', stageD, 'stage_d_misses');

  // 11) Market freshness vs deadline
  if (activeFuture.length > 0) {
    const freshness = await store.loadMarketFreshness(season, activeWeek);
    const byGame = new Map(freshness.map((f) => [f.gameId, f]));
    const earliestActive = Math.min(...activeFuture.map((g) => kickoffMs(g)));
    const hoursToKickoff =
      (earliestActive - asOfMs) / (60 * 60 * 1000);
    const enforceFreshness = hoursToKickoff <= MARKET_FRESHNESS_ENFORCE_HOURS;
    const stale: Array<Record<string, unknown>> = [];
    const missingMarkets: string[] = [];
    const preDeadlineStale: Array<Record<string, unknown>> = [];
    for (const g of activeFuture) {
      const f = byGame.get(g.id);
      if (!f || !f.latestMarketTimestamp || f.lineCount === 0) {
        missingMarkets.push(g.id);
        continue;
      }
      const ageSec = Math.floor(
        (asOfMs - toDate(f.latestMarketTimestamp).getTime()) / 1000
      );
      if (ageSec > MARKET_STALE_SECONDS) {
        const row = {
          gameId: g.id,
          ageSeconds: ageSec,
          latestMarketTimestamp: iso(f.latestMarketTimestamp),
          lineCount: f.lineCount,
        };
        if (enforceFreshness) stale.push(row);
        else preDeadlineStale.push(row);
      }
    }
    let status: FindingStatus = 'PASS';
    if (missingMarkets.length > 0) status = 'FAIL';
    else if (stale.length > 0) status = 'WARN';
    else if (preDeadlineStale.length > 0) status = 'PASS';
    findings.push({
      id: 'stale_markets',
      check: 'stale_markets',
      status,
      message:
        missingMarkets.length > 0
          ? `${missingMarkets.length} active-week futures missing market lines`
          : enforceFreshness
            ? stale.length > 0
              ? `${stale.length} stale-market games within ${MARKET_FRESHNESS_ENFORCE_HOURS}h of kickoff`
              : 'Active-week markets fresh within deadline window'
            : preDeadlineStale.length > 0
              ? `Markets older than ${MARKET_STALE_SECONDS}s but outside ${MARKET_FRESHNESS_ENFORCE_HOURS}h deadline window (expected pre-window)`
              : 'Active-week future games have market lines',
      evidence: {
        activeWeek,
        ceilingSeconds: MARKET_STALE_SECONDS,
        enforceFreshness,
        hoursToEarliestKickoff: Number(hoursToKickoff.toFixed(2)),
        enforceWithinHours: MARKET_FRESHNESS_ENFORCE_HOURS,
        staleCount: stale.length,
        preDeadlineStaleCount: preDeadlineStale.length,
        missingMarketsCount: missingMarkets.length,
        sampleStale: stale.slice(0, 10),
        samplePreDeadlineStale: preDeadlineStale.slice(0, 10),
        sampleMissing: missingMarkets.slice(0, 10),
      },
    });
  } else {
    findings.push({
      id: 'stale_markets_not_applicable',
      check: 'stale_markets',
      status: 'UNVERIFIED',
      message: 'No future active-week games to evaluate market freshness',
      evidence: { activeWeek },
    });
  }

  // Integrity-held ledger visibility
  if (!input.integrityLedgerPresent) {
    findings.push({
      id: 'integrity_ledger_missing',
      check: 'integrity_held',
      status: 'WARN',
      message: 'W10 integrity disposition ledger file missing from repo checkout',
      evidence: { path: W10_INTEGRITY_LEDGER_RELATIVE_PATH },
    });
  } else {
    findings.push({
      id: 'integrity_held_visible',
      check: 'integrity_held',
      status: 'PASS',
      message:
        'W10 integrity-held cohorts recorded; audit does not reopen or rewrite them',
      evidence: {
        path: W10_INTEGRITY_LEDGER_RELATIVE_PATH,
        heldModelIds: input.integrityHeldModelIds,
      },
    });
  }

  // 5) SHA mismatch — separate check only (never folded into cohort presence)
  // Cohort repoCommitSha values are immutable capture-source SHAs, not live
  // production deployment health. Docs-only merges may legitimately leave an
  // earlier runtime-equivalent SHA on Vercel (safe-skip); never treat a
  // historical capture SHA as a "stale deployment" solely because tip advanced.
  const expectedSha = input.expectedMainSha?.trim() || null;
  const cohortCaptureShas = allowlistRuns
    .filter((r) => r.week === activeWeek && r.status === 'COMPLETE')
    .map((r) => ({
      modelDefinitionId: r.modelDefinitionId,
      id: r.id,
      repoCommitSha: r.repoCommitSha,
      role: 'immutable_cohort_capture_source_sha' as const,
    }));
  if (!expectedSha) {
    findings.push({
      id: 'sha_mismatch_unverified',
      check: 'sha_mismatch',
      status: 'UNVERIFIED',
      message:
        'No --expected-main-sha provided; listing immutable cohort capture SHAs for operator compare (not production deployment health)',
      evidence: {
        cohortCaptureShas,
        activeWeekShadowShas: cohortCaptureShas,
        separateFrom: 'missing_research_cohorts',
        productionDeploymentNote:
          'Verify current main tip and Vercel/GitHub Production deployment SHA separately. Cohort capture SHAs are frozen at capture time and must not be labeled stale deployments when tip advances (including docs-only / safe-skip merges).',
      },
    });
  } else {
    const mismatches = allowlistRuns.filter(
      (r) =>
        r.week === activeWeek &&
        r.status === 'COMPLETE' &&
        r.repoCommitSha !== expectedSha
    );
    findings.push({
      id: 'sha_mismatch',
      check: 'sha_mismatch',
      status: mismatches.length === 0 ? 'PASS' : 'WARN',
      message:
        mismatches.length === 0
          ? 'Active-week COMPLETE shadow cohorts match expected main SHA'
          : `${mismatches.length} active-week shadow cohorts were captured on a different SHA (immutable capture sources; compare separately from current production deploy)`,
      evidence: {
        expectedMainSha: expectedSha,
        cohortCaptureShas,
        mismatches: mismatches.map((r) => ({
          id: r.id,
          modelDefinitionId: r.modelDefinitionId,
          repoCommitSha: r.repoCommitSha,
          role: 'immutable_cohort_capture_source_sha' as const,
        })),
        separateFrom: 'missing_research_cohorts',
        productionDeploymentNote:
          'WARN means capture SHA ≠ supplied expectedMainSha. Confirm production deploy health via GitHub/Vercel Production separately; do not equate capture-source mismatch with a stale production deployment.',
      },
    });
  }

  // 6) Green no-op — wired automationReports or explicit UNVERIFIED
  const reports = input.automationReports || [];
  if (reports.length === 0) {
    findings.push({
      id: 'green_noop_unverified',
      check: 'green_noop_workflows',
      status: 'UNVERIFIED',
      message:
        'No automation report hints loaded; cannot prove/disprove green no-op risk from DB alone',
      evidence: {
        activeWeekStale,
        automationReportsSource: input.automationReportsSource || null,
        limitation:
          'Pass --automation-reports or drop reports/generic-shadow-t30-automation-v1-2026-*.json into checkout (prefer SCHEDULED-CYCLE receipts; parse outcome/providerCalls/mutationTargets — workflow conclusion=success alone is insufficient)',
        actionableLookup: {
          workflow: 'run-generic-shadow-t30-automation-v1-scheduled-2026.yml',
          artifactNamePattern:
            'generic-shadow-t30-automation-v1-2026-w{N}-scheduled-cycle',
          reportMemberPattern:
            'generic-shadow-t30-automation-v1-2026-2026-week-{N}-SCHEDULED-CYCLE.json',
          requiredFields: [
            'outcome',
            'week',
            'observedTimestamp',
            'providerCallsAttempted',
            'mutationTargetsInvoked',
            'closingRowsInserted',
          ],
          note: 'External-clock cron may succeed with 0 rows outside the 20–55m kickoff band; that silence is intentional, not a green no-op proof.',
        },
      },
    });
  } else if (activeWeekStale) {
    const green = reports.filter((r) =>
      /success|pass|ok|complete/i.test(String(r.outcome))
    );
    findings.push({
      id: 'green_noop_risk',
      check: 'green_noop_workflows',
      status: green.length > 0 ? 'FAIL' : 'WARN',
      message:
        green.length > 0
          ? 'Automation reported success while active week is stale (green no-op risk)'
          : 'Active week stale; recent automation reports did not claim success',
      evidence: {
        activeWeekStale,
        reports: reports.slice(0, 10),
        greenCount: green.length,
        automationReportsSource: input.automationReportsSource || 'input',
      },
    });
  } else {
    findings.push({
      id: 'green_noop_clear',
      check: 'green_noop_workflows',
      status: 'PASS',
      message: 'Active week not stale; green no-op risk gate clear',
      evidence: {
        activeWeekStale,
        reportCount: reports.length,
        automationReportsSource: input.automationReportsSource || 'input',
      },
    });
  }

  return {
    version: SEASON_READINESS_AUDIT_VERSION,
    mode: 'READ_ONLY',
    season,
    asOf: asOf.toISOString(),
    asOfSource: input.asOfSource,
    asOfAmericaChicagoLabel: formatAmericaChicagoLabel(asOf),
    activeWeek: activeWeekConfig,
    weekInventories,
    findings,
    summary: summarize(findings),
    mutationsInvoked: false,
    providerCalls: 0,
  };
}

export function formatSeasonReadinessMarkdown(
  report: SeasonReadinessAuditReport
): string {
  const lines: string[] = [];
  lines.push(`# Season readiness audit ${report.season}`);
  lines.push('');
  lines.push(`- mode: **${report.mode}**`);
  lines.push(`- version: \`${report.version}\``);
  lines.push(`- asOf (UTC): \`${report.asOf}\``);
  lines.push(`- asOfSource: **${report.asOfSource}**`);
  lines.push(`- asOf: ${report.asOfAmericaChicagoLabel}`);
  lines.push(
    `- activeWeek: **${report.activeWeek.week}** (updated ${report.activeWeek.updatedDate})`
  );
  lines.push(
    `- summary: PASS=${report.summary.pass} WARN=${report.summary.warn} FAIL=${report.summary.fail} MISSED=${report.summary.missed} UNVERIFIED=${report.summary.unverified} (loudest **${report.summary.loudest}**)`
  );
  lines.push(`- mutationsInvoked: \`${report.mutationsInvoked}\``);
  lines.push(`- providerCalls: \`${report.providerCalls}\``);
  lines.push('');
  lines.push('## Findings');
  lines.push('');
  for (const f of report.findings) {
    lines.push(`### ${f.status} — ${f.id}`);
    lines.push('');
    lines.push(`- check: \`${f.check}\``);
    lines.push(`- ${f.message}`);
    lines.push('');
    lines.push('```json');
    lines.push(JSON.stringify(f.evidence, null, 2));
    lines.push('```');
    lines.push('');
  }
  lines.push('## Week inventory');
  lines.push('');
  lines.push(
    '| Week | Games | Scored | Final | TGS | EPA | Official | Ungraded | Future | Past unscored |'
  );
  lines.push('|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const w of report.weekInventories) {
    lines.push(
      `| ${w.week} | ${w.games} | ${w.scored} | ${w.final} | ${w.tgsRows} | ${w.epaRows} | ${w.officialBets} | ${w.ungradedOfficial} | ${w.futureGames} | ${w.pastKickoffsUnscored} |`
    );
  }
  lines.push('');
  return lines.join('\n');
}
