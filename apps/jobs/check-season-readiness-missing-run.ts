#!/usr/bin/env node
/**
 * Phase A+ — Evaluate missing-run / heartbeat and optionally notify.
 *
 * Distinguishes metadata-unavailable vs missing vs execution-failure vs
 * notification-delivery-failure vs offseason.
 * ChatGPT Monday oversight remains independent.
 *
 * Active week MUST come from version-controlled config (or explicit CLI) —
 * no permanent Week 14 hardcode.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  evaluateMissingRun,
  missingRunEvaluationToReport,
  type WorkflowMetadataStatus,
  type WorkflowRunHint,
} from './src/ops/season-readiness-missing-run';
import {
  formatAmericaChicagoLabel,
  loadActiveWeekConfigFromDisk,
} from './src/ops/season-readiness-audit';
import { runNotifySeasonReadinessAlerts } from './notify-season-readiness-alerts';

function parseBool(v: string | undefined, defaultValue: boolean): boolean {
  if (v == null || v === '') return defaultValue;
  return v === '1' || v.toLowerCase() === 'true' || v.toLowerCase() === 'yes';
}

function parseArgs(argv: string[]) {
  let asOf: Date | null = null;
  let hasFuture = true;
  let friSat = false;
  let activeWeek: number | undefined;
  let runsJson: string | null = null;
  let reportDir = 'reports';
  let metadataStatus: WorkflowMetadataStatus = 'ok';
  let metadataError: string | null = null;
  let notifyMode: 'dry_run' | 'deliver_github' | 'none' = 'dry_run';
  let repoRoot: string | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = argv[i + 1];
    if (a === '--as-of' && next) {
      asOf = new Date(next);
      i += 1;
    } else if (a === '--has-future-kickoffs' && next) {
      hasFuture = parseBool(next, true);
      i += 1;
    } else if (a === '--fri-sat-slate' && next) {
      friSat = parseBool(next, false);
      i += 1;
    } else if (a === '--active-week' && next) {
      activeWeek = Number(next);
      i += 1;
    } else if (a === '--runs-json' && next) {
      runsJson = next;
      i += 1;
    } else if (a === '--report-dir' && next) {
      reportDir = next;
      i += 1;
    } else if (a === '--metadata-status' && next) {
      metadataStatus = next as WorkflowMetadataStatus;
      i += 1;
    } else if (a === '--metadata-error' && next) {
      metadataError = next;
      i += 1;
    } else if (a === '--notify-mode' && next) {
      notifyMode = next as typeof notifyMode;
      i += 1;
    } else if (a === '--repo-root' && next) {
      repoRoot = next;
      i += 1;
    }
  }
  return {
    asOf,
    hasFuture,
    friSat,
    activeWeek,
    runsJson,
    reportDir,
    metadataStatus,
    metadataError,
    notifyMode,
    repoRoot,
  };
}

function resolveActiveWeek(
  explicit: number | undefined,
  repoRoot: string
): number {
  if (explicit != null && Number.isFinite(explicit) && explicit > 0) {
    return explicit;
  }
  const cfg = loadActiveWeekConfigFromDisk(repoRoot);
  return cfg.week;
}

export async function runCheckSeasonReadinessMissingRun(options?: {
  argv?: string[];
}): Promise<{ exitCode: number; evaluationPath?: string }> {
  const args = parseArgs(options?.argv || process.argv.slice(2));
  const asOf =
    args.asOf && Number.isFinite(args.asOf.getTime()) ? args.asOf : new Date();
  const repoRoot = path.resolve(args.repoRoot || process.cwd());

  let recentRuns: WorkflowRunHint[] = [];
  if (args.runsJson) {
    try {
      const raw = JSON.parse(
        fs.readFileSync(path.resolve(args.runsJson), 'utf8')
      );
      recentRuns = Array.isArray(raw) ? raw : raw.runs || [];
    } catch (err) {
      args.metadataStatus = 'error';
      args.metadataError =
        err instanceof Error ? err.message : 'runs-json parse failed';
      recentRuns = [];
    }
  }

  let activeWeek: number;
  try {
    activeWeek = resolveActiveWeek(args.activeWeek, repoRoot);
  } catch (err) {
    console.error(
      `[season-readiness-missing-run] active week resolve failed: ${
        err instanceof Error ? err.message : 'unknown'
      }`
    );
    return { exitCode: 1 };
  }

  const evaluation = evaluateMissingRun({
    asOf,
    hasFutureKickoffsInActiveWeek: args.hasFuture,
    hasFriSatSlate: args.friSat,
    activeWeek,
    recentRuns,
    workflowMetadataStatus: args.metadataStatus,
    workflowMetadataError: args.metadataError,
  });

  fs.mkdirSync(args.reportDir, { recursive: true });
  const stamp = asOf.toISOString().replace(/[:.]/g, '-');
  const evaluationPath = path.join(
    args.reportDir,
    `season-readiness-missing-run-${stamp}.json`
  );
  fs.writeFileSync(
    evaluationPath,
    JSON.stringify(
      {
        ...evaluation,
        activeWeek,
        asOfAmericaChicagoLabel: formatAmericaChicagoLabel(asOf),
        mutationsInvoked: false,
      },
      null,
      2
    )
  );

  const syntheticReport = missingRunEvaluationToReport(evaluation, {
    activeWeek,
  });
  const reportPath = path.join(
    args.reportDir,
    `season-readiness-missing-run-report-${stamp}.json`
  );
  fs.writeFileSync(reportPath, JSON.stringify(syntheticReport, null, 2));

  console.log(
    `[season-readiness-missing-run] class=${evaluation.missingRunClass} missing=${evaluation.missing} shouldNotify=${evaluation.shouldNotify} status=${evaluation.finding.status} activeWeek=${activeWeek}`
  );
  console.log(`[season-readiness-missing-run] ${evaluation.message}`);
  console.log(`[season-readiness-missing-run] wrote ${evaluationPath}`);

  if (args.notifyMode !== 'none' && evaluation.shouldNotify) {
    const notifyArgs = [
      '--report',
      reportPath,
      '--state-dir',
      path.join(args.reportDir, 'ops-alerts'),
      '--missing-run',
      '--audit-execution-status',
      evaluation.auditExecutionStatus,
    ];
    if (args.notifyMode === 'deliver_github') {
      notifyArgs.push('--deliver-github');
    } else {
      notifyArgs.push('--dry-run');
    }
    if (evaluation.opsHealthStatus === 'INTENTIONALLY_PAUSED') {
      notifyArgs.push('--offseason-pause');
    }
    await runNotifySeasonReadinessAlerts({ argv: notifyArgs });
  }

  return { exitCode: 0, evaluationPath };
}

if (require.main === module) {
  runCheckSeasonReadinessMissingRun()
    .then((r) => process.exit(r.exitCode))
    .catch((err) => {
      console.error(
        `[season-readiness-missing-run] fatal: ${
          err instanceof Error ? err.message : 'unknown'
        }`
      );
      process.exit(1);
    });
}
