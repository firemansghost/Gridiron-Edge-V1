/**
 * Phase A+ — Independent missing-run / heartbeat detector.
 *
 * Distinguishes (never collapse these):
 *   - successful audit with unhealthy findings (ops health — not this module)
 *   - audit execution failure (workflow conclusion=failure)
 *   - missing audit execution (no success in window+slack)
 *   - notification delivery failure (separate notify status)
 *   - intentional offseason/postseason pause
 *   - unavailable workflow metadata (API failure ≠ proof no audit ran)
 *
 * ChatGPT Monday 7:00 a.m. America/Chicago oversight (from Dec 7, 2026) remains
 * independent — this watchdog does not replace it.
 *
 * Schedule remains DISABLED until enablement ACCEPT.
 */

import {
  championshipDailyWindowBounds,
  decideCadence,
  mondayWindowBounds,
  type CadenceKind,
} from './season-readiness-schedule';
import type { SeasonReadinessAuditReport } from './season-readiness-audit';
import type { AuditExecutionStatus, OpsHealthStatus } from './season-readiness-alerts';

export type WorkflowRunHint = {
  conclusion: 'success' | 'failure' | 'cancelled' | 'skipped' | 'unknown';
  completedAt: string;
  workflow?: string;
  runId?: string | number;
  htmlUrl?: string;
};

export type WorkflowMetadataStatus =
  | 'ok'
  | 'unavailable'
  | 'error'
  | 'empty';

export type MissingRunClass =
  | 'healthy_execution'
  | 'missing_execution'
  | 'audit_execution_failure'
  | 'window_open_unverified'
  | 'offseason_pause'
  | 'metadata_unavailable'
  | 'schedule_disabled_informational';

export interface MissingRunEvaluation {
  asOfUtc: string;
  scheduleEnabled: false;
  missingRunClass: MissingRunClass;
  workflowMetadataStatus: WorkflowMetadataStatus;
  auditExecutionStatus: AuditExecutionStatus;
  opsHealthStatus: OpsHealthStatus;
  /** Independent of ChatGPT Monday oversight */
  chatgptMondayOversightIndependent: true;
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
  shouldNotify: boolean;
  message: string;
  finding: {
    id: string;
    check: string;
    status: 'FAIL' | 'PASS' | 'UNVERIFIED' | 'WARN';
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
  recentRuns: WorkflowRunHint[];
  workflowNameIncludes?: string;
  /** When listing runs failed — must NOT be treated as proof of missing-run */
  workflowMetadataStatus?: WorkflowMetadataStatus;
  workflowMetadataError?: string | null;
}): MissingRunEvaluation {
  const cadence = decideCadence({
    asOf: input.asOf,
    hasFutureKickoffsInActiveWeek: input.hasFutureKickoffsInActiveWeek,
    hasFriSatSlate: input.hasFriSatSlate,
    activeWeek: input.activeWeek,
    bowlWeeksAllowlist: input.bowlWeeksAllowlist,
  });

  const metadataStatus: WorkflowMetadataStatus =
    input.workflowMetadataStatus || 'ok';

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
      expectedWindows.push({ kind: 'monday_weekly', ...w, required: true });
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
  let sawFailureInWindow = false;

  for (const window of expectedWindows) {
    if (!window.required) continue;
    if (asOfMs < Date.parse(window.slackEndUtc)) continue;
    const inWindow = runs.filter((r) => {
      const t = Date.parse(r.completedAt);
      return (
        t >= Date.parse(window.windowStartUtc) &&
        t <= Date.parse(window.slackEndUtc)
      );
    });
    const hit = inWindow.some((r) => r.conclusion === 'success');
    if (!hit) missingKinds.push(window.kind);
    if (inWindow.some((r) => r.conclusion === 'failure')) {
      sawFailureInWindow = true;
    }
  }

  const requiredWindows = expectedWindows.filter((w) => w.required);
  const minSlack = requiredWindows.length
    ? Math.min(...requiredWindows.map((w) => Date.parse(w.slackEndUtc)))
    : Number.POSITIVE_INFINITY;

  const scheduleDisabledNote =
    'PHASE_A_PLUS_SCHEDULE_ENABLED=false — cron missing-run is informational until enablement ACCEPT. ChatGPT Monday oversight remains independent.';

  let missingRunClass: MissingRunClass;
  let message: string;
  let status: 'FAIL' | 'PASS' | 'UNVERIFIED' | 'WARN';
  let auditExecutionStatus: AuditExecutionStatus;
  let opsHealthStatus: OpsHealthStatus;
  let missing = false;
  let shouldNotify = false;

  if (cadence.offseasonPause) {
    missingRunClass = 'offseason_pause';
    message =
      'Legitimate offseason/postseason pause — no readiness audit run required until season/bowl re-authorization';
    status = 'PASS';
    auditExecutionStatus = 'SKIPPED_OFFSEASON';
    opsHealthStatus = 'INTENTIONALLY_PAUSED';
  } else if (
    metadataStatus === 'unavailable' ||
    metadataStatus === 'error'
  ) {
    missingRunClass = 'metadata_unavailable';
    message = `Workflow metadata ${metadataStatus}${
      input.workflowMetadataError ? `: ${input.workflowMetadataError}` : ''
    }. API failure ≠ proof no audit ran — UNVERIFIED, soft page.`;
    status = 'UNVERIFIED';
    // Metadata API failure ≠ proof the audit never ran.
    auditExecutionStatus = 'MISSING';
    opsHealthStatus = 'CRITICAL_UNVERIFIED';
    shouldNotify = true;
  } else if (asOfMs < minSlack) {
    missingRunClass = 'window_open_unverified';
    message =
      'Expected window still open or within slack — missing-run not yet conclusive (UNVERIFIED)';
    status = 'UNVERIFIED';
    auditExecutionStatus = 'MISSING';
    opsHealthStatus = 'WARN_DIGEST';
  } else if (missingKinds.length > 0 && sawFailureInWindow) {
    missingRunClass = 'audit_execution_failure';
    message = `Readiness audit execution FAILURE in window for: ${missingKinds.join(
      ', '
    )} (no successful conclusion)`;
    status = 'FAIL';
    auditExecutionStatus = 'FAILED';
    opsHealthStatus = 'ACTION_REQUIRED';
    missing = true;
    shouldNotify = true;
  } else if (missingKinds.length > 0) {
    missingRunClass = 'missing_execution';
    message = `Readiness audit missing-run for: ${missingKinds.join(
      ', '
    )} (window + 2h slack; no successful execution observed)`;
    status = 'FAIL';
    auditExecutionStatus = 'MISSING';
    opsHealthStatus = 'MISSING_RUN';
    missing = true;
    shouldNotify = true;
  } else {
    missingRunClass = 'healthy_execution';
    message =
      'Expected readiness audit execution observed within window+slack';
    status = 'PASS';
    auditExecutionStatus = 'SUCCESS';
    opsHealthStatus = 'HEALTHY';
  }

  if (!cadence.offseasonPause) {
    message = `${message}. ${scheduleDisabledNote}`;
    if (missingRunClass === 'healthy_execution') {
      missingRunClass = 'schedule_disabled_informational';
    }
  }

  // While schedule disabled, do not emergency-page cron missing-run unless
  // operator explicitly evaluates a mandated manual window (shouldNotify stays
  // true for metadata_unavailable / real FAIL classes so smoke/manual can page).
  if (
    !cadence.offseasonPause &&
    (missingRunClass === 'missing_execution' ||
      missingRunClass === 'audit_execution_failure')
  ) {
    // Keep shouldNotify true — missing-run watchdog must notify — but evidence
    // records scheduleEnabled=false so operators know enablement is still gated.
    shouldNotify = true;
  }

  return {
    asOfUtc: input.asOf.toISOString(),
    scheduleEnabled: false,
    missingRunClass,
    workflowMetadataStatus: metadataStatus,
    auditExecutionStatus,
    opsHealthStatus,
    chatgptMondayOversightIndependent: true,
    expectedWindows,
    observedRuns: runs,
    missing,
    missingKinds: cadence.offseasonPause ? [] : missingKinds,
    heartbeatOk: cadence.offseasonPause
      ? true
      : !missing && runs.some((r) => r.conclusion === 'success'),
    shouldNotify,
    message,
    finding: {
      id:
        missingRunClass === 'audit_execution_failure'
          ? 'readiness_audit_execution_failure'
          : missingRunClass === 'metadata_unavailable'
            ? 'readiness_audit_metadata_unavailable'
            : 'readiness_audit_missing_run',
      check: 'missing_run',
      status: cadence.offseasonPause ? 'PASS' : status,
      message,
      evidence: {
        scheduleEnabled: false,
        missingRunClass,
        workflowMetadataStatus: metadataStatus,
        missingKinds,
        expectedWindows,
        observedSuccessCount: runs.filter((r) => r.conclusion === 'success')
          .length,
        observedFailureCount: runs.filter((r) => r.conclusion === 'failure')
          .length,
        offseasonPause: cadence.offseasonPause,
        chatgptMondayOversightIndependent: true,
        blocksSafetyClaim: metadataStatus !== 'ok',
        wouldOtherwiseFail: metadataStatus !== 'ok',
      },
    },
  };
}

/** Build a minimal SeasonReadinessAuditReport for the notify CLI. */
export function missingRunEvaluationToReport(
  evaluation: MissingRunEvaluation,
  input: { season?: number; activeWeek?: number } = {}
): SeasonReadinessAuditReport {
  const season = input.season ?? 2026;
  const activeWeek = input.activeWeek ?? 0;
  const findings = [evaluation.finding];
  const summary = {
    pass: findings.filter((f) => f.status === 'PASS').length,
    warn: findings.filter((f) => f.status === 'WARN').length,
    fail: findings.filter((f) => f.status === 'FAIL').length,
    missed: 0,
    unverified: findings.filter((f) => f.status === 'UNVERIFIED').length,
    loudest: evaluation.finding.status as
      | 'PASS'
      | 'WARN'
      | 'FAIL'
      | 'MISSED'
      | 'UNVERIFIED',
  };
  return {
    version: 2,
    mode: 'READ_ONLY',
    season,
    asOf: evaluation.asOfUtc,
    asOfSource: 'operator',
    asOfAmericaChicagoLabel: evaluation.asOfUtc,
    activeWeek: {
      capability: 'generic_shadow_t30_active_week_2026',
      season,
      week: activeWeek || 1,
      updatedDate: evaluation.asOfUtc.slice(0, 10),
      authority: 'version_controlled_active_week',
    },
    weekInventories: [],
    findings: findings as SeasonReadinessAuditReport['findings'],
    summary,
    mutationsInvoked: false,
    providerCalls: 0,
  };
}
