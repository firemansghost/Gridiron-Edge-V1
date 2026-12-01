#!/usr/bin/env node
/**
 * Phase A — Read-only 2026 operational season readiness audit CLI.
 *
 * Usage:
 *   npx tsx apps/jobs/audit-season-readiness-2026.ts --season 2026 [--as-of ISO] [--expected-main-sha SHA]
 *
 * SELECT-only via Prisma (prefer interactive read snapshot transaction).
 * No mutations. No provider calls.
 */

import * as fs from 'fs';
import * as path from 'path';
import { PrismaClient } from '@prisma/client';
import {
  SEASON_READINESS_AUDIT_SEASON,
  OFFICIAL_STRATEGY_TAG,
  CORE_RATINGS_MODEL,
  CORE_RATINGS_SOURCE,
  SHADOW_ALLOWLIST,
  auditSeasonReadiness,
  formatSeasonReadinessMarkdown,
  integrityLedgerExists,
  loadActiveWeekConfigFromDisk,
  loadAutomationReportHintsFromDisk,
  loadIntegrityHeldModelIds,
  loadRatingsLifecycleReceiptFromDisk,
  parseSeasonReadinessArgs,
  type AutomationReportHint,
  type SeasonReadinessReadStore,
} from './src/ops/season-readiness-audit';

export function sanitizeSeasonReadinessRuntimeError(_err?: unknown): string {
  return 'Database read failed; connection details suppressed';
}

function createPrismaReadStore(prisma: PrismaClient): SeasonReadinessReadStore {
  return {
    async loadGames(season) {
      return prisma.game.findMany({
        where: { season },
        select: {
          id: true,
          season: true,
          week: true,
          date: true,
          status: true,
          homeScore: true,
          awayScore: true,
          homeTeamId: true,
          awayTeamId: true,
        },
        orderBy: [{ week: 'asc' }, { date: 'asc' }, { id: 'asc' }],
      });
    },
    async loadTeamGameStats(season) {
      return prisma.teamGameStat.findMany({
        where: { season },
        select: {
          gameId: true,
          season: true,
          week: true,
          teamId: true,
          epaOff: true,
          epaDef: true,
        },
      });
    },
    async loadOfficialBets(season) {
      const rows = await prisma.bet.findMany({
        where: { season, strategyTag: OFFICIAL_STRATEGY_TAG },
        select: {
          id: true,
          season: true,
          week: true,
          gameId: true,
          strategyTag: true,
          result: true,
          stake: true,
        },
      });
      return rows.map((r) => ({
        ...r,
        result: r.result == null ? null : String(r.result),
        stake: r.stake == null ? 0 : Number(r.stake),
      }));
    },
    async loadCoreRatingsFingerprint(season) {
      const rows = await prisma.teamSeasonRating.findMany({
        where: {
          season,
          modelVersion: CORE_RATINGS_MODEL,
          dataSource: CORE_RATINGS_SOURCE,
        },
        select: { updatedAt: true },
      });
      if (rows.length === 0) return null;
      let maxUpdatedAt: Date | null = null;
      for (const r of rows) {
        if (!maxUpdatedAt || r.updatedAt > maxUpdatedAt) maxUpdatedAt = r.updatedAt;
      }
      return {
        season,
        modelVersion: CORE_RATINGS_MODEL,
        dataSource: CORE_RATINGS_SOURCE,
        rowCount: rows.length,
        maxUpdatedAt,
      };
    },
    async loadShadowCaptureRuns(season) {
      return prisma.shadowModelCaptureRun.findMany({
        where: { season },
        select: {
          id: true,
          season: true,
          week: true,
          modelDefinitionId: true,
          captureContext: true,
          status: true,
          repoCommitSha: true,
          totalGames: true,
          availableCount: true,
          unavailableCount: true,
        },
        orderBy: [{ week: 'asc' }, { modelDefinitionId: 'asc' }],
      });
    },
    async loadShadowPredictions(season) {
      const runs = await prisma.shadowModelCaptureRun.findMany({
        where: {
          season,
          modelDefinitionId: { in: [...SHADOW_ALLOWLIST] },
          status: 'COMPLETE',
        },
        select: { id: true, modelDefinitionId: true },
      });
      if (runs.length === 0) return [];
      const runById = new Map(runs.map((r) => [r.id, r.modelDefinitionId]));
      const preds = await prisma.shadowModelPrediction.findMany({
        where: { captureRunId: { in: runs.map((r) => r.id) } },
        select: {
          gameId: true,
          week: true,
          kickoffTimestamp: true,
          captureRunId: true,
          predictionStatus: true,
        },
      });
      return preds.map((p) => ({
        gameId: p.gameId,
        week: p.week,
        kickoffTimestamp: p.kickoffTimestamp,
        captureRunId: p.captureRunId,
        modelDefinitionId: runById.get(p.captureRunId) || 'unknown',
        predictionStatus: String(p.predictionStatus),
      }));
    },
    async loadClosingCoverageForGames(gameIds) {
      if (gameIds.length === 0) return [];
      return prisma.shadowModelClosingMarketSnapshot.findMany({
        where: { gameId: { in: gameIds } },
        select: {
          gameId: true,
          predictionId: true,
          status: true,
          targetTimestamp: true,
          capturedAt: true,
        },
      });
    },
    async loadMarketFreshness(season, week) {
      const lines = await prisma.marketLine.findMany({
        where: { season, week },
        select: { gameId: true, timestamp: true },
      });
      const byGame = new Map<
        string,
        { latest: Date | null; count: number }
      >();
      for (const line of lines) {
        const cur = byGame.get(line.gameId) || { latest: null, count: 0 };
        cur.count += 1;
        if (!cur.latest || line.timestamp > cur.latest) cur.latest = line.timestamp;
        byGame.set(line.gameId, cur);
      }
      return [...byGame.entries()].map(([gameId, v]) => ({
        gameId,
        week,
        latestMarketTimestamp: v.latest,
        lineCount: v.count,
      }));
    },
  };
}

/** Wrap store loads in one interactive transaction for a consistent read snapshot. */
function createTransactionalReadStore(
  prisma: PrismaClient
): SeasonReadinessReadStore {
  const inner = createPrismaReadStore(prisma);
  let cached: {
    games?: Awaited<ReturnType<SeasonReadinessReadStore['loadGames']>>;
    tgs?: Awaited<ReturnType<SeasonReadinessReadStore['loadTeamGameStats']>>;
    bets?: Awaited<ReturnType<SeasonReadinessReadStore['loadOfficialBets']>>;
    ratings?: Awaited<
      ReturnType<SeasonReadinessReadStore['loadCoreRatingsFingerprint']>
    >;
    shadows?: Awaited<
      ReturnType<SeasonReadinessReadStore['loadShadowCaptureRuns']>
    >;
    preds?: Awaited<
      ReturnType<SeasonReadinessReadStore['loadShadowPredictions']>
    >;
  } | null = null;

  async function hydrate(season: number) {
    if (cached) return cached;
    // Prefer a single interactive transaction so all SELECTs share one snapshot.
    // Prisma does not expose SET TRANSACTION READ ONLY portably; we never write.
    cached = await prisma.$transaction(async (tx) => {
      const txStore = createPrismaReadStore(tx as unknown as PrismaClient);
      const [games, tgs, bets, ratings, shadows, preds] = await Promise.all([
        txStore.loadGames(season),
        txStore.loadTeamGameStats(season),
        txStore.loadOfficialBets(season),
        txStore.loadCoreRatingsFingerprint(season),
        txStore.loadShadowCaptureRuns(season),
        txStore.loadShadowPredictions(season),
      ]);
      return { games, tgs, bets, ratings, shadows, preds };
    });
    return cached;
  }

  return {
    async loadGames(season) {
      return (await hydrate(season)).games!;
    },
    async loadTeamGameStats(season) {
      return (await hydrate(season)).tgs!;
    },
    async loadOfficialBets(season) {
      return (await hydrate(season)).bets!;
    },
    async loadCoreRatingsFingerprint(season) {
      return (await hydrate(season)).ratings!;
    },
    async loadShadowCaptureRuns(season) {
      return (await hydrate(season)).shadows!;
    },
    async loadShadowPredictions(season) {
      return (await hydrate(season)).preds!;
    },
    async loadClosingCoverageForGames(gameIds) {
      // Closing coverage depends on candidate game IDs from predictions; load after hydrate.
      return inner.loadClosingCoverageForGames(gameIds);
    },
    async loadMarketFreshness(season, week) {
      return inner.loadMarketFreshness(season, week);
    },
  };
}

function loadAutomationReportsFromPath(
  filePath: string
): AutomationReportHint[] {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (Array.isArray(raw)) return raw as AutomationReportHint[];
  if (raw && typeof raw === 'object' && Array.isArray(raw.reports)) {
    return raw.reports as AutomationReportHint[];
  }
  return [
    {
      observedAt: String(
        raw.generatedAt || raw.observedAt || raw.asOf || new Date().toISOString()
      ),
      outcome: String(raw.outcome || raw.status || 'unknown'),
      activeWeek: Number(raw.activeWeek ?? raw.week ?? 0),
      providerCalls:
        typeof raw.providerCalls === 'number' ? raw.providerCalls : undefined,
      mutationsInvoked:
        typeof raw.mutationsInvoked === 'boolean'
          ? raw.mutationsInvoked
          : undefined,
      source: filePath,
    },
  ];
}

export async function runSeasonReadinessAudit(options?: {
  argv?: string[];
  store?: SeasonReadinessReadStore;
  prisma?: PrismaClient;
  repoRoot?: string;
}): Promise<{ exitCode: number; reportPath?: string; markdownPath?: string }> {
  const args = parseSeasonReadinessArgs(options?.argv || process.argv.slice(2));
  if (args.season !== SEASON_READINESS_AUDIT_SEASON) {
    console.error(
      `[season-readiness-audit] season must be ${SEASON_READINESS_AUDIT_SEASON}`
    );
    return { exitCode: 1 };
  }

  const asOfSource = args.asOfProvided ? 'operator' : 'wall_clock';
  const asOf =
    args.asOf && Number.isFinite(args.asOf.getTime())
      ? args.asOf
      : new Date();
  if (args.asOfProvided && args.asOf && !Number.isFinite(args.asOf.getTime())) {
    console.error('[season-readiness-audit] invalid --as-of timestamp');
    return { exitCode: 1 };
  }

  const repoRoot = options?.repoRoot || process.cwd();
  console.log('[season-readiness-audit] mode=READ_ONLY');
  console.log(`[season-readiness-audit] season=${args.season}`);
  console.log(`[season-readiness-audit] asOf=${asOf.toISOString()}`);
  console.log(`[season-readiness-audit] asOfSource=${asOfSource}`);
  console.log(
    '[season-readiness-audit] providers/ratings-writes/odds-writes/bets/scores/migrations: not invoked'
  );

  let activeWeekConfig;
  try {
    activeWeekConfig = loadActiveWeekConfigFromDisk(repoRoot, args.season);
  } catch (err) {
    console.error(
      `[season-readiness-audit] active-week config load failed: ${
        err instanceof Error ? err.message : 'unknown'
      }`
    );
    return { exitCode: 1 };
  }

  let automationReports: AutomationReportHint[] | undefined;
  let automationReportsSource: string | null = null;
  if (args.automationReportsPath) {
    try {
      automationReports = loadAutomationReportsFromPath(
        path.resolve(repoRoot, args.automationReportsPath)
      );
      automationReportsSource = args.automationReportsPath;
    } catch (err) {
      console.error(
        `[season-readiness-audit] automation reports load failed: ${
          err instanceof Error ? err.message : 'unknown'
        }`
      );
      return { exitCode: 1 };
    }
  } else {
    const loaded = loadAutomationReportHintsFromDisk(repoRoot);
    if (loaded) {
      automationReports = loaded.reports;
      automationReportsSource = loaded.source;
    }
  }

  const lifecycleReceipt = loadRatingsLifecycleReceiptFromDisk(repoRoot);

  const ownsPrisma = !options?.prisma && !options?.store;
  const prisma = options?.store
    ? null
    : options?.prisma || new PrismaClient();
  const store =
    options?.store ||
    createTransactionalReadStore(prisma as PrismaClient);

  try {
    const report = await auditSeasonReadiness(store, {
      season: args.season,
      asOf,
      asOfSource,
      activeWeekConfig,
      integrityLedgerPresent: integrityLedgerExists(repoRoot),
      integrityHeldModelIds: loadIntegrityHeldModelIds(repoRoot),
      expectedMainSha: args.expectedMainSha,
      automationReports,
      automationReportsSource,
      lifecycleReceipt,
    });

    const stamp = asOf.toISOString().replace(/[:.]/g, '-');
    const reportDir = path.resolve(repoRoot, args.reportDir);
    fs.mkdirSync(reportDir, { recursive: true });
    const reportPath = path.join(
      reportDir,
      `season-readiness-2026-${stamp}.json`
    );
    const markdownPath = path.join(
      reportDir,
      `season-readiness-2026-${stamp}.md`
    );
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    fs.writeFileSync(markdownPath, formatSeasonReadinessMarkdown(report));

    console.log(
      `[season-readiness-audit] loudest=${report.summary.loudest} fail=${report.summary.fail} warn=${report.summary.warn} missed=${report.summary.missed} unverified=${report.summary.unverified} pass=${report.summary.pass}`
    );
    console.log(`[season-readiness-audit] wrote ${reportPath}`);
    console.log(`[season-readiness-audit] wrote ${markdownPath}`);
    // Successful audit always exits 0 even with FAIL flags (loud in artifact).
    return { exitCode: 0, reportPath, markdownPath };
  } catch (err) {
    console.error(
      `[season-readiness-audit] ${sanitizeSeasonReadinessRuntimeError(err)}`
    );
    return { exitCode: 1 };
  } finally {
    if (ownsPrisma && prisma) {
      await prisma.$disconnect().catch(() => undefined);
    }
  }
}

if (require.main === module) {
  runSeasonReadinessAudit()
    .then((r) => process.exit(r.exitCode))
    .catch(() => {
      console.error(
        `[season-readiness-audit] ${sanitizeSeasonReadinessRuntimeError()}`
      );
      process.exit(1);
    });
}
