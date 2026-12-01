#!/usr/bin/env node
/**
 * Phase A+ — Read-only enablement pulse planner (future schedule ACCEPT).
 *
 * Demonstrates the Stage C/D external-clock path for EVERY kickoff group
 * without modifying the championship capture coordinator / prediction pipeline.
 *
 * Default fixture: championship W14 pre-window inventory (10 games / 7 CT slots).
 * Output is advisory only — PHASE_A_PLUS_SCHEDULE_ENABLED remains false.
 */

import * as fs from 'fs';
import * as path from 'path';
import { championshipW14KickoffsFixture } from './src/ops/championship-w14-kickoff-groups';
import {
  externalClockPulsePlan,
  groupKickoffsByChicagoSlot,
  PHASE_A_PLUS_SCHEDULE_ENABLED,
} from './src/ops/season-readiness-schedule';
import { formatAmericaChicagoLabel } from './src/ops/season-readiness-audit';

function parseArgs(argv: string[]) {
  let asOf: Date | null = null;
  let outDir = 'reports';
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = argv[i + 1];
    if (a === '--as-of' && next) {
      asOf = new Date(next);
      i += 1;
    } else if (a === '--out-dir' && next) {
      outDir = next;
      i += 1;
    }
  }
  return { asOf, outDir };
}

export function runPlanSeasonReadinessEnablementPulses(options?: {
  argv?: string[];
}): { exitCode: number; path?: string } {
  const args = parseArgs(options?.argv || process.argv.slice(2));
  const asOf =
    args.asOf && Number.isFinite(args.asOf.getTime()) ? args.asOf : new Date();
  const kickoffs = championshipW14KickoffsFixture();
  const groups = groupKickoffsByChicagoSlot(kickoffs);
  const pulses = externalClockPulsePlan({ asOf, kickoffs });

  const payload = {
    scheduleEnabled: PHASE_A_PLUS_SCHEDULE_ENABLED,
    asOfUtc: asOf.toISOString(),
    asOfAmericaChicagoLabel: formatAmericaChicagoLabel(asOf),
    mutationsInvoked: false,
    captureCoordinatorModified: false,
    kickoffCount: kickoffs.length,
    chicagoSlotCount: groups.length,
    chicagoSlots: groups.map((g) => ({
      chicagoSlot: g.chicagoSlot,
      gameCount: g.gameIds.length,
    })),
    pulses,
    note:
      'Advisory enablement path only. Narrow Stage C/D pulses must use external-clock workflow_dispatch — never exact GHA cron. Do not flip PHASE_A_PLUS_SCHEDULE_ENABLED here.',
  };

  fs.mkdirSync(args.outDir, { recursive: true });
  const stamp = asOf.toISOString().replace(/[:.]/g, '-');
  const outPath = path.join(
    args.outDir,
    `season-readiness-enablement-pulses-${stamp}.json`
  );
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2));
  console.log(
    `[season-readiness-enablement-pulses] scheduleEnabled=${PHASE_A_PLUS_SCHEDULE_ENABLED} slots=${groups.length} pulses=${pulses.length}`
  );
  console.log(`[season-readiness-enablement-pulses] wrote ${outPath}`);
  return { exitCode: 0, path: outPath };
}

if (require.main === module) {
  const r = runPlanSeasonReadinessEnablementPulses();
  process.exit(r.exitCode);
}
