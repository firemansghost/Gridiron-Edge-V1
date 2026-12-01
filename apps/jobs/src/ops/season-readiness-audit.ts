/**
 * Phase A — Read-only 2026 operational season readiness audit (pure logic).
 *
 * No Prisma import. No mutations. No provider calls.
 * Findings use PASS | WARN | FAIL | MISSED | UNVERIFIED with evidence.
 */

import * as fs from 'fs';
import * as path from 'path';

export const SEASON_READINESS_AUDIT_VERSION = 1 as const;
export const SEASON_READINESS_AUDIT_SEASON = 2026 as const;
export const OFFICIAL_STRATEGY_TAG = 'official_flat_100' as const;
export const CORE_RATINGS_MODEL = 'v1' as const;
export const CORE_RATINGS_SOURCE = 'core_v1_lifecycle' as const;
export const MARKET_STALE_SECONDS = 1800 as const;
export const STAGE_C_OPEN_MINUTES = 45 as const;
export const STAGE_C_CLOSE_MINUTES = 35 as const;
export const STAGE_D_MINUTES = 30 as const;
export const STAGE_D_LOOKBACK_DAYS = 7 as const;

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
}

export interface ReadinessTeamGameStatRow {
  gameId: string;
  season: number;
  week: number;
  teamId: string;
  epaOff: number | null;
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
  loadClosingCoverageForGames(gameIds: string[]): Promise<ReadinessClosingCoverageRow[]>;
  loadMarketFreshness(season: number, week: number): Promise<ReadinessMarketFreshnessRow[]>;
}

export interface SeasonReadinessAuditInput {
  season: number;
  asOf: Date;
  activeWeekConfig: ActiveWeekConfig;
  integrityLedgerPresent: boolean;
  integrityHeldModelIds: string[];
  expectedMainSha?: string | null;
  automationReports?: AutomationReportHint[];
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
  expectedMainSha: string | null;
  reportDir: string;
} {
  let season: number = SEASON_READINESS_AUDIT_SEASON;
  let asOf: Date | null = null;
  let expectedMainSha: string | null = null;
  let reportDir = 'reports';
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = argv[i + 1];
    if (a === '--season' && next) {
      season = Number(next);
      i += 1;
    } else if (a === '--as-of' && next) {
      asOf = new Date(next);
      i += 1;
    } else if (a === '--expected-main-sha' && next) {
      expectedMainSha = next;
      i += 1;
    } else if (a === '--report-dir' && next) {
      reportDir = next;
      i += 1;
    }
  }
  return { season, asOf, expectedMainSha, reportDir };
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

  const [games, tgs, bets, ratings, shadowRuns] = await Promise.all([
    store.loadGames(season),
    store.loadTeamGameStats(season),
    store.loadOfficialBets(season),
    store.loadCoreRatingsFingerprint(season),
    store.loadShadowCaptureRuns(season),
  ]);

  const weekInventories = buildWeekInventories(games, tgs, bets, asOf);
  const findings: Finding[] = [];
  const asOfMs = asOf.getTime();
  const activeWeek = activeWeekConfig.week;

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

  // 2) Missing schedules for next slate
  if (nextProspectiveWeek == null) {
    findings.push({
      id: 'next_slate_missing',
      check: 'missing_schedules',
      status: 'FAIL',
      message: 'No future kickoffs found in DB for any week',
      evidence: { asOf: asOf.toISOString(), weeksPresent: weekInventories.map((w) => w.week) },
    });
  } else {
    const nextInv = weekInventories.find((w) => w.week === nextProspectiveWeek);
    findings.push({
      id: 'next_slate_present',
      check: 'missing_schedules',
      status: nextInv && nextInv.games > 0 ? 'PASS' : 'FAIL',
      message:
        nextInv && nextInv.games > 0
          ? `Next prospective week ${nextProspectiveWeek} has ${nextInv.games} games`
          : `Next prospective week ${nextProspectiveWeek} missing games`,
      evidence: { nextProspectiveWeek, inventory: nextInv || null },
    });
  }

  // 3) Missing scores for past kickoffs
  const unscoredPast = games.filter(
    (g) => kickoffMs(g) <= asOfMs && !scored(g)
  );
  findings.push({
    id: 'missing_scores',
    check: 'missing_scores',
    status: unscoredPast.length === 0 ? 'PASS' : 'FAIL',
    message:
      unscoredPast.length === 0
        ? 'All past kickoffs have scores'
        : `${unscoredPast.length} past kickoffs missing scores`,
    evidence: {
      count: unscoredPast.length,
      byWeek: weekInventories
        .filter((w) => w.pastKickoffsUnscored > 0)
        .map((w) => ({ week: w.week, unscored: w.pastKickoffsUnscored })),
      sampleGameIds: unscoredPast.slice(0, 10).map((g) => g.id),
    },
  });

  // 4) Missing TeamGameStat / EPA on scored games
  const tgsByGame = new Map<string, ReadinessTeamGameStatRow[]>();
  for (const row of tgs) {
    const list = tgsByGame.get(row.gameId) || [];
    list.push(row);
    tgsByGame.set(row.gameId, list);
  }
  const scoredGames = games.filter(scored);
  const missingTgs: string[] = [];
  const missingEpa: string[] = [];
  for (const g of scoredGames) {
    const rows = tgsByGame.get(g.id) || [];
    if (rows.length < 2) missingTgs.push(g.id);
    if (rows.filter((r) => r.epaOff != null).length < 2) missingEpa.push(g.id);
  }
  findings.push({
    id: 'missing_team_game_stats_epa',
    check: 'missing_stats_epa',
    status: missingTgs.length === 0 && missingEpa.length === 0 ? 'PASS' : 'FAIL',
    message:
      missingTgs.length === 0 && missingEpa.length === 0
        ? 'Scored games have TeamGameStat rows with epa_off'
        : `${missingTgs.length} scored games missing TGS completeness; ${missingEpa.length} missing epa_off`,
    evidence: {
      scoredGames: scoredGames.length,
      missingTgsCount: missingTgs.length,
      missingEpaCount: missingEpa.length,
      sampleMissingTgs: missingTgs.slice(0, 10),
      sampleMissingEpa: missingEpa.slice(0, 10),
    },
  });

  // 5) Ungraded official bets when scores present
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

  // 6) Stale ratings vs max final week
  const finalWeeks = [
    ...new Set(games.filter(isFinal).map((g) => g.week)),
  ].sort((a, b) => a - b);
  const maxFinalWeek = finalWeeks.length ? finalWeeks[finalWeeks.length - 1] : null;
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
  } else {
    // Heuristic: ratings updatedAt should be on/after the last final week's latest kickoff day.
    // Without an explicit completed_through field, lag is inferred when maxFinalWeek has
    // complete scores/EPA but ratings maxUpdatedAt precedes that week's earliest kickoff.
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
        ? `Ratings appear stale vs completed final week ${maxFinalWeek}`
        : `Ratings fingerprint present for completed-through week ${maxFinalWeek}`,
      evidence: {
        maxFinalWeek,
        completeFinal,
        ratingsRowCount: ratings.rowCount,
        ratingsMaxUpdatedAt: iso(ratings.maxUpdatedAt),
        weekEarliestKickoff: maxFinalInv?.earliestKickoff || null,
        modelVersion: ratings.modelVersion,
        dataSource: ratings.dataSource,
      },
    });
  }

  // 7) Missing research cohorts for active week with future games
  if (activeFuture.length > 0) {
    const missingModels: string[] = [];
    const present: Record<string, string[]> = {};
    for (const modelId of SHADOW_ALLOWLIST) {
      const runs = shadowRuns.filter(
        (r) =>
          r.week === activeWeek &&
          r.modelDefinitionId === modelId &&
          r.status === 'COMPLETE'
      );
      present[modelId] = runs.map((r) => r.id);
      if (runs.length === 0) missingModels.push(modelId);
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
  } else {
    findings.push({
      id: 'research_cohorts_not_applicable',
      check: 'missing_research_cohorts',
      status: 'UNVERIFIED',
      message:
        'No future active-week games; research cohort gate not applicable at as_of',
      evidence: { activeWeek, activeFuture: 0 },
    });
  }

  // 8) Stage C/D misses — past T-30 windows in lookback without closing coverage
  const lookbackMs = STAGE_D_LOOKBACK_DAYS * 24 * 60 * 60 * 1000;
  const stageCandidates = games.filter((g) => {
    const k = kickoffMs(g);
    const t30 = k - STAGE_D_MINUTES * 60_000;
    return t30 <= asOfMs && k >= asOfMs - lookbackMs;
  });
  const closing = await store.loadClosingCoverageForGames(
    stageCandidates.map((g) => g.id)
  );
  const closingByGame = new Set(closing.map((c) => c.gameId));
  const missedClosings = stageCandidates.filter((g) => !closingByGame.has(g.id));
  if (stageCandidates.length === 0) {
    findings.push({
      id: 'stage_cd_no_candidates',
      check: 'stage_cd_misses',
      status: 'PASS',
      message: `No kickoffs with elapsed T-30 window in prior ${STAGE_D_LOOKBACK_DAYS}d`,
      evidence: { lookbackDays: STAGE_D_LOOKBACK_DAYS },
    });
  } else {
    findings.push({
      id: 'stage_cd_misses',
      check: 'stage_cd_misses',
      status: missedClosings.length === 0 ? 'PASS' : 'MISSED',
      message:
        missedClosings.length === 0
          ? 'Stage D closing coverage present for lookback candidates'
          : `${missedClosings.length}/${stageCandidates.length} games missed Stage D closing coverage after T-30`,
      evidence: {
        candidates: stageCandidates.length,
        covered: stageCandidates.length - missedClosings.length,
        missed: missedClosings.slice(0, 20).map((g) => ({
          gameId: g.id,
          week: g.week,
          kickoff: iso(g.date),
          stageCWindowStart: iso(
            new Date(kickoffMs(g) - STAGE_C_OPEN_MINUTES * 60_000)
          ),
          stageCWindowEnd: iso(
            new Date(kickoffMs(g) - STAGE_C_CLOSE_MINUTES * 60_000)
          ),
          stageDAt: iso(new Date(kickoffMs(g) - STAGE_D_MINUTES * 60_000)),
        })),
        note: 'Report-only; never invent closings',
      },
    });
  }

  // 9) Stale markets on active-week future games
  if (activeFuture.length > 0) {
    const freshness = await store.loadMarketFreshness(season, activeWeek);
    const byGame = new Map(freshness.map((f) => [f.gameId, f]));
    const stale: Array<Record<string, unknown>> = [];
    const missingMarkets: string[] = [];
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
        stale.push({
          gameId: g.id,
          ageSeconds: ageSec,
          latestMarketTimestamp: iso(f.latestMarketTimestamp),
          lineCount: f.lineCount,
        });
      }
    }
    const status: FindingStatus =
      missingMarkets.length > 0
        ? 'FAIL'
        : stale.length > 0
          ? 'WARN'
          : 'PASS';
    findings.push({
      id: 'stale_markets',
      check: 'stale_markets',
      status,
      message:
        status === 'PASS'
          ? 'Active-week future games have fresh market lines (≤1800s)'
          : `${stale.length} stale-market games; ${missingMarkets.length} missing market lines`,
      evidence: {
        activeWeek,
        ceilingSeconds: MARKET_STALE_SECONDS,
        staleCount: stale.length,
        missingMarketsCount: missingMarkets.length,
        sampleStale: stale.slice(0, 10),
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

  // 10) Integrity-held ledger visibility (W10 Elo/roster HOLD)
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

  // 11) SHA mismatch (optional expected vs shadow capture SHAs on active week)
  const expectedSha = input.expectedMainSha?.trim() || null;
  if (!expectedSha) {
    findings.push({
      id: 'sha_mismatch_unverified',
      check: 'sha_mismatch',
      status: 'UNVERIFIED',
      message:
        'No --expected-main-sha provided; shadow capture SHAs listed for operator compare',
      evidence: {
        activeWeekShadowShas: shadowRuns
          .filter((r) => r.week === activeWeek && r.status === 'COMPLETE')
          .map((r) => ({
            modelDefinitionId: r.modelDefinitionId,
            id: r.id,
            repoCommitSha: r.repoCommitSha,
          })),
      },
    });
  } else {
    const mismatches = shadowRuns.filter(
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
          : `${mismatches.length} active-week shadow cohorts were captured on a different SHA`,
      evidence: {
        expectedMainSha: expectedSha,
        mismatches: mismatches.map((r) => ({
          id: r.id,
          modelDefinitionId: r.modelDefinitionId,
          repoCommitSha: r.repoCommitSha,
        })),
      },
    });
  }

  // 12) Green no-op risk — automation success while active week stale
  const reports = input.automationReports || [];
  if (reports.length === 0) {
    findings.push({
      id: 'green_noop_unverified',
      check: 'green_noop_workflows',
      status: 'UNVERIFIED',
      message:
        'No automation report hints supplied; cannot prove/disprove green no-op risk from DB alone',
      evidence: {
        activeWeekStale,
        limitation:
          'Pass recent T-30 automation report summaries via input when available',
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
      },
    });
  } else {
    findings.push({
      id: 'green_noop_clear',
      check: 'green_noop_workflows',
      status: 'PASS',
      message: 'Active week not stale; green no-op risk gate clear',
      evidence: { activeWeekStale, reportCount: reports.length },
    });
  }

  return {
    version: SEASON_READINESS_AUDIT_VERSION,
    mode: 'READ_ONLY',
    season,
    asOf: asOf.toISOString(),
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
  lines.push(`- asOf (UTC): \`${report.asOf}\``);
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
