#!/usr/bin/env node
/**
 * Phase A — Read-only 2026 operational season readiness audit CLI.
 *
 * Usage:
 *   npx tsx apps/jobs/audit-season-readiness-2026.ts --season 2026 [--as-of ISO] [--expected-main-sha SHA]
 *
 * SELECT-only via Prisma. No mutations. No provider calls.
 */

import * as fs from 'fs';
import * as path from 'path';
import { PrismaClient } from '@prisma/client';
import {
  SEASON_READINESS_AUDIT_SEASON,
  OFFICIAL_STRATEGY_TAG,
  CORE_RATINGS_MODEL,
  CORE_RATINGS_SOURCE,
  auditSeasonReadiness,
  formatSeasonReadinessMarkdown,
  integrityLedgerExists,
  loadActiveWeekConfigFromDisk,
  loadIntegrityHeldModelIds,
  parseSeasonReadinessArgs,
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
        },
        orderBy: [{ week: 'asc' }, { modelDefinitionId: 'asc' }],
      });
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

  const asOf =
    args.asOf && Number.isFinite(args.asOf.getTime())
      ? args.asOf
      : new Date();
  if (args.asOf && !Number.isFinite(args.asOf.getTime())) {
    console.error('[season-readiness-audit] invalid --as-of timestamp');
    return { exitCode: 1 };
  }

  const repoRoot = options?.repoRoot || process.cwd();
  console.log('[season-readiness-audit] mode=READ_ONLY');
  console.log(`[season-readiness-audit] season=${args.season}`);
  console.log(`[season-readiness-audit] asOf=${asOf.toISOString()}`);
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

  const ownsPrisma = !options?.prisma && !options?.store;
  const prisma = options?.store
    ? null
    : options?.prisma || new PrismaClient();
  const store =
    options?.store || createPrismaReadStore(prisma as PrismaClient);

  try {
    const report = await auditSeasonReadiness(store, {
      season: args.season,
      asOf,
      activeWeekConfig,
      integrityLedgerPresent: integrityLedgerExists(repoRoot),
      integrityHeldModelIds: loadIntegrityHeldModelIds(repoRoot),
      expectedMainSha: args.expectedMainSha,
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
