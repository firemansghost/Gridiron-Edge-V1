#!/usr/bin/env node
/**
 * Phase A+ — Evaluate missing-run / heartbeat for season readiness audits.
 *
 * Usage:
 *   npx tsx apps/jobs/check-season-readiness-missing-run.ts \
 *     --as-of ISO \
 *     [--has-future-kickoffs true|false] \
 *     [--fri-sat-slate true|false] \
 *     [--runs-json path] \
 *     [--report-dir reports]
 *
 * Does not enable schedules. Writes a JSON evaluation artifact only.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  evaluateMissingRun,
  type WorkflowRunHint,
} from './src/ops/season-readiness-missing-run';
import { formatAmericaChicagoLabel } from './src/ops/season-readiness-audit';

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
    }
  }
  return { asOf, hasFuture, friSat, activeWeek, runsJson, reportDir };
}

export function runCheckSeasonReadinessMissingRun(options?: {
  argv?: string[];
}): { exitCode: number; evaluationPath?: string } {
  const args = parseArgs(options?.argv || process.argv.slice(2));
  const asOf =
    args.asOf && Number.isFinite(args.asOf.getTime()) ? args.asOf : new Date();

  let recentRuns: WorkflowRunHint[] = [];
  if (args.runsJson) {
    const raw = JSON.parse(fs.readFileSync(path.resolve(args.runsJson), 'utf8'));
    recentRuns = Array.isArray(raw) ? raw : raw.runs || [];
  }

  const evaluation = evaluateMissingRun({
    asOf,
    hasFutureKickoffsInActiveWeek: args.hasFuture,
    hasFriSatSlate: args.friSat,
    activeWeek: args.activeWeek,
    recentRuns,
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
        asOfAmericaChicagoLabel: formatAmericaChicagoLabel(asOf),
        mutationsInvoked: false,
      },
      null,
      2
    )
  );

  console.log(
    `[season-readiness-missing-run] missing=${evaluation.missing} status=${evaluation.finding.status}`
  );
  console.log(`[season-readiness-missing-run] ${evaluation.message}`);
  console.log(`[season-readiness-missing-run] wrote ${evaluationPath}`);
  return { exitCode: 0, evaluationPath };
}

if (require.main === module) {
  try {
    const r = runCheckSeasonReadinessMissingRun();
    process.exit(r.exitCode);
  } catch (err) {
    console.error(
      `[season-readiness-missing-run] fatal: ${
        err instanceof Error ? err.message : 'unknown'
      }`
    );
    process.exit(1);
  }
}
