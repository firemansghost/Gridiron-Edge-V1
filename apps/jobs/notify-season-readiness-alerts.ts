#!/usr/bin/env node
/**
 * Phase A+ — Build + deliver season readiness alert plan from an audit JSON.
 *
 * Usage:
 *   npx tsx apps/jobs/notify-season-readiness-alerts.ts \
 *     --report reports/season-readiness-2026-....json \
 *     --state-dir reports/ops-alerts \
 *     [--dry-run|--deliver-github] [--allow-heartbeat]
 *
 * Never mutates football data. Delivery failure exits 0 with deliveryStatus=FAILED
 * so the parent audit job can stay green while notify failure stays loud in artifacts.
 */

import * as fs from 'fs';
import * as path from 'path';
import type { SeasonReadinessAuditReport } from './src/ops/season-readiness-audit';
import { planAlerts } from './src/ops/season-readiness-alerts';
import {
  createGhCliIssueTransport,
  deliverAlertPlan,
  loadAlertState,
} from './src/ops/season-readiness-notify';

function parseArgs(argv: string[]) {
  let report: string | null = null;
  let stateDir = 'reports/ops-alerts';
  let dryRun = true;
  let deliverGithub = false;
  let allowHeartbeat = false;
  let runUrl: string | null = null;
  let artifactUrl: string | null = null;
  let missingRun = false;
  let offseasonPause = false;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = argv[i + 1];
    if (a === '--report' && next) {
      report = next;
      i += 1;
    } else if (a === '--state-dir' && next) {
      stateDir = next;
      i += 1;
    } else if (a === '--dry-run') {
      dryRun = true;
    } else if (a === '--deliver-github') {
      deliverGithub = true;
      dryRun = false;
    } else if (a === '--allow-heartbeat') {
      allowHeartbeat = true;
    } else if (a === '--run-url' && next) {
      runUrl = next;
      i += 1;
    } else if (a === '--artifact-url' && next) {
      artifactUrl = next;
      i += 1;
    } else if (a === '--missing-run') {
      missingRun = true;
    } else if (a === '--offseason-pause') {
      offseasonPause = true;
    }
  }
  return {
    report,
    stateDir,
    dryRun,
    deliverGithub,
    allowHeartbeat,
    runUrl,
    artifactUrl,
    missingRun,
    offseasonPause,
  };
}

export async function runNotifySeasonReadinessAlerts(options?: {
  argv?: string[];
}): Promise<{ exitCode: number; deliveryStatus?: string }> {
  const args = parseArgs(options?.argv || process.argv.slice(2));
  if (!args.report) {
    console.error('[season-readiness-notify] --report is required');
    return { exitCode: 1 };
  }
  const reportPath = path.resolve(args.report);
  if (!fs.existsSync(reportPath)) {
    console.error(`[season-readiness-notify] report not found: ${reportPath}`);
    return { exitCode: 1 };
  }

  const report = JSON.parse(
    fs.readFileSync(reportPath, 'utf8')
  ) as SeasonReadinessAuditReport;
  if (report.mutationsInvoked !== false) {
    console.error(
      '[season-readiness-notify] refusing report without mutationsInvoked=false'
    );
    return { exitCode: 1 };
  }

  const priorState = loadAlertState(path.resolve(args.stateDir));
  const plan = planAlerts({
    report,
    priorState,
    allowHeartbeat: args.allowHeartbeat,
    missingRun: args.missingRun,
    offseasonPause: args.offseasonPause,
    auditExecutionStatus: 'SUCCESS',
  });

  const result = await deliverAlertPlan({
    plan,
    stateDir: path.resolve(args.stateDir),
    dryRun: args.dryRun || !args.deliverGithub,
    github: args.deliverGithub ? createGhCliIssueTransport() : null,
    runUrl: args.runUrl,
    artifactUrl: args.artifactUrl,
    writeGithubStepSummary: true,
  });

  console.log(
    `[season-readiness-notify] deliveryStatus=${result.deliveryStatus} artifacts=${result.artifactPaths.length}`
  );
  // Tool/config errors → exit 1. Delivery failure → exit 0 (loud in artifact).
  return { exitCode: 0, deliveryStatus: result.deliveryStatus };
}

if (require.main === module) {
  runNotifySeasonReadinessAlerts()
    .then((r) => process.exit(r.exitCode))
    .catch((err) => {
      console.error(
        `[season-readiness-notify] fatal: ${
          err instanceof Error ? err.message : 'unknown'
        }`
      );
      process.exit(1);
    });
}
