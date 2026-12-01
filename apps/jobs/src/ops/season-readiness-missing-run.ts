/**
 * Phase A+ — Independent missing-run / heartbeat detector.
 *
 * Separate from audit findings: a green audit does not prove the scheduled
 * window was hit, and a missing audit execution must page even when the last
 * known ops health was PASS.
 *
 * Schedule remains DISABLED until enablement ACCEPT — this module still
 * evaluates expected windows so operators can dry-run the detector.
 */

import {
  championshipDailyWindowBounds,
  decideCadence,
  mondayWindowBounds,
  type CadenceKind,
} from './season-readiness-schedule';

export type WorkflowRunHint = {
  /** GitHub Actions run conclusion */
  conclusion: 'success' | 'failure' | 'cancelled' | 'skipped' | 'unknown';
  /** When the run completed (ISO) */
  completedAt: string;
  /** workflow file or name */
  workflow?: string;
  runId?: string | number;
  htmlUrl?: string;
};

export interface MissingRunEvaluation {
  asOfUtc: string;
  scheduleEnabled: false;
  expectedWindows: Array<{
    kind: CadenceKind;
    windowStartUtc: string;
    windowEndUtc: string;
    slackEndUtc: string;
    required: boolean;
  }>;
  observedRuns: WorkflowRunHint[];
  missing: boolean;
  missingKinds: CadenceKind[];
  heartbeatOk: boolean;
  message: string;
  /** Pageable finding-shaped object for notify layer */
  finding: {
    id: string;
    check: string;
    status: 'FAIL' | 'PASS' | 'UNVERIFIED';
    message: string;
    evidence: Record<string, unknown>;
  };
}

export function evaluateMissingRun(input: {
  asOf: Date;
  hasFutureKickoffsInActiveWeek: boolean;
  hasFriSatSlate?: boolean;
  activeWeek?: number;
  bowlWeeksAllowlist?: number[];
  /** Recent readiness audit workflow runs (success conclusions count) */
  recentRuns: WorkflowRunHint[];
  /** Workflow name/path filter */
  workflowNameIncludes?: string;
}): MissingRunEvaluation {
  const cadence = decideCadence({
    asOf: input.asOf,
    hasFutureKickoffsInActiveWeek: input.hasFutureKickoffsInActiveWeek,
    hasFriSatSlate: input.hasFriSatSlate,
    activeWeek: input.activeWeek,
    bowlWeeksAllowlist: input.bowlWeeksAllowlist,
  });

  const expectedWindows: MissingRunEvaluation['expectedWindows'] = [];
  if (cadence.offseasonPause) {
    expectedWindows.push({
      kind: 'offseason_pause',
      windowStartUtc: input.asOf.toISOString(),
      windowEndUtc: input.asOf.toISOString(),
      slackEndUtc: input.asOf.toISOString(),
      required: false,
    });
  } else {
    if (cadence.expectedCadences.includes('monday_weekly')) {
      const w = mondayWindowBounds(input.asOf);
      expectedWindows.push({
        kind: 'monday_weekly',
        ...w,
        required: true,
      });
    }
    if (cadence.championshipDailyActive) {
      const w = championshipDailyWindowBounds(input.asOf);
      expectedWindows.push({
        kind: 'championship_daily',
        ...w,
        required: true,
      });
    }
  }

  const filter = (input.workflowNameIncludes || 'season-readiness').toLowerCase();
  const runs = input.recentRuns.filter((r) =>
    (r.workflow || 'season-readiness').toLowerCase().includes(filter)
  );

  const asOfMs = input.asOf.getTime();
  const missingKinds: CadenceKind[] = [];

  for (const window of expectedWindows) {
    if (!window.required) continue;
    // Only evaluate after slack deadline has passed.
    if (asOfMs < Date.parse(window.slackEndUtc)) continue;
    const hit = runs.some((r) => {
      if (r.conclusion !== 'success') return false;
      const t = Date.parse(r.completedAt);
      return t >= Date.parse(window.windowStartUtc) && t <= Date.parse(window.slackEndUtc);
    });
    if (!hit) missingKinds.push(window.kind);
  }

  const missing = missingKinds.length > 0;
  const heartbeatOk =
    !cadence.offseasonPause &&
    !missing &&
    runs.some((r) => r.conclusion === 'success');

  const requiredWindows = expectedWindows.filter((w) => w.required);
  const minSlack = requiredWindows.length
    ? Math.min(...requiredWindows.map((w) => Date.parse(w.slackEndUtc)))
    : Number.POSITIVE_INFINITY;

  let message: string;
  let status: 'FAIL' | 'PASS' | 'UNVERIFIED';
  if (cadence.offseasonPause) {
    message =
      'Legitimate offseason pause — no readiness audit run required until season/bowl re-authorization';
    status = 'PASS';
  } else if (missing) {
    message = `Readiness audit missing-run for: ${missingKinds.join(', ')} (window + 2h slack)`;
    status = 'FAIL';
  } else if (asOfMs < minSlack) {
    message =
      'Expected window still open or within slack — missing-run not yet conclusive (UNVERIFIED)';
    status = 'UNVERIFIED';
  } else {
    message = 'Expected readiness audit execution observed within window+slack';
    status = 'PASS';
  }

  // While schedule is disabled, missing-run against cron windows is informational
  // unless operator explicitly evaluates a mandated manual window.
  const scheduleDisabledNote =
    'PHASE_A_PLUS_SCHEDULE_ENABLED=false — cron missing-run is dry-run/informational until enablement ACCEPT';

  return {
    asOfUtc: input.asOf.toISOString(),
    scheduleEnabled: false,
    expectedWindows,
    observedRuns: runs,
    missing: cadence.offseasonPause ? false : missing,
    missingKinds: cadence.offseasonPause ? [] : missingKinds,
    heartbeatOk: cadence.offseasonPause ? true : heartbeatOk,
    message: cadence.offseasonPause
      ? message
      : `${message}. ${scheduleDisabledNote}`,
    finding: {
      id: 'readiness_audit_missing_run',
      check: 'missing_run',
      status: cadence.offseasonPause ? 'PASS' : status,
      message: cadence.offseasonPause
        ? message
        : `${message}. ${scheduleDisabledNote}`,
      evidence: {
        scheduleEnabled: false,
        missingKinds,
        expectedWindows,
        observedSuccessCount: runs.filter((r) => r.conclusion === 'success')
          .length,
        offseasonPause: cadence.offseasonPause,
      },
    },
  };
}
