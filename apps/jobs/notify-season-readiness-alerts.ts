#!/usr/bin/env node
/**
 * Phase A+ — Build + deliver season readiness alert plan from an audit JSON.
 *
 * Prefers durable GitHub Issues state (hydrate) over ephemeral local artifacts.
 * Maps Actions GITHUB_TOKEN via GH_TOKEN env (do not expand PAT scopes).
 *
 * Delivery failure exits 0 with deliveryStatus=FAILED so audit can stay green.
 */

import * as fs from 'fs';
import * as path from 'path';
import type { SeasonReadinessAuditReport } from './src/ops/season-readiness-audit';
import {
  DEFAULT_OPS_ASSIGNEE,
  planAlerts,
} from './src/ops/season-readiness-alerts';
import {
  createGhCliIssueTransport,
  deliverAlertPlan,
} from './src/ops/season-readiness-notify';
import {
  createGhIssueStateHydrator,
  hydrateAlertState,
} from './src/ops/season-readiness-issue-state';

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
  let assignee: string = DEFAULT_OPS_ASSIGNEE;
  let auditExecutionStatus:
    | 'SUCCESS'
    | 'FAILED'
    | 'MISSING'
    | 'SKIPPED_OFFSEASON' = 'SUCCESS';
  let hydrateIssues = true;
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
    } else if (a === '--assignee' && next) {
      assignee = next;
      i += 1;
    } else if (a === '--audit-execution-status' && next) {
      auditExecutionStatus = next as typeof auditExecutionStatus;
      i += 1;
    } else if (a === '--no-hydrate-issues') {
      hydrateIssues = false;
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
    assignee,
    auditExecutionStatus,
    hydrateIssues,
  };
}

/** Ensure Actions GITHUB_TOKEN is visible to `gh` as GH_TOKEN when needed. */
export function ensureGhTokenFromGithubToken(): void {
  if (!process.env.GH_TOKEN && process.env.GITHUB_TOKEN) {
    process.env.GH_TOKEN = process.env.GITHUB_TOKEN;
  }
}

export async function runNotifySeasonReadinessAlerts(options?: {
  argv?: string[];
}): Promise<{ exitCode: number; deliveryStatus?: string }> {
  ensureGhTokenFromGithubToken();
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

  const stateDir = path.resolve(args.stateDir);
  fs.mkdirSync(stateDir, { recursive: true });
  const localPath = path.join(stateDir, 'season-readiness-alert-state.json');
  const localRaw = fs.existsSync(localPath)
    ? fs.readFileSync(localPath, 'utf8')
    : null;

  const hydrator =
    args.hydrateIssues && (args.deliverGithub || process.env.GH_TOKEN)
      ? createGhIssueStateHydrator()
      : null;
  const hydrated = await hydrateAlertState({
    localStateRaw: localRaw,
    hydrator,
  });
  for (const w of hydrated.warnings) {
    console.warn(`[season-readiness-notify] ${w}`);
  }
  console.log(
    `[season-readiness-notify] stateSource=${hydrated.source} issues=${hydrated.issueCount} corruptLocal=${hydrated.corruptLocal}`
  );

  const plan = planAlerts({
    report,
    priorState: hydrated.state,
    allowHeartbeat: args.allowHeartbeat,
    missingRun: args.missingRun,
    offseasonPause: args.offseasonPause,
    auditExecutionStatus: args.auditExecutionStatus,
  });

  const result = await deliverAlertPlan({
    plan,
    stateDir,
    dryRun: args.dryRun || !args.deliverGithub,
    github: args.deliverGithub ? createGhCliIssueTransport() : null,
    runUrl: args.runUrl,
    artifactUrl: args.artifactUrl,
    writeGithubStepSummary: true,
    assignee: args.assignee,
  });

  console.log(
    `[season-readiness-notify] deliveryStatus=${result.deliveryStatus} artifacts=${result.artifactPaths.length}`
  );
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
