/**
 * Phase A+ — Alert classification, dedupe, escalation, recovery.
 *
 * Separates:
 *   - auditExecutionStatus  (did the readiness audit run?)
 *   - opsHealthStatus       (loudest finding / missing-run health)
 *   - notificationDeliveryStatus (did paging/digest transport succeed?)
 *
 * Notification failure must never hide behind a successful audit.
 * No Prisma. No mutations. No provider calls.
 */

import type {
  Finding,
  FindingStatus,
  SeasonReadinessAuditReport,
} from './season-readiness-audit';

export const ALERT_STATE_SCHEMA_VERSION = 1 as const;
export const DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000;
export const ESCALATION_12H_MS = 12 * 60 * 60 * 1000;
export const ESCALATION_36H_MS = 36 * 60 * 60 * 1000;
export const OPS_ISSUE_LABEL = 'ops-season-readiness' as const;
export const OPS_ACK_LABEL = 'ops-ack' as const;
export const OPS_HISTORICAL_GAP_LABEL = 'ops-historical-gap' as const;
/** Embedded in issue bodies for durable cross-run identity (preferred over ephemeral artifacts). */
export const ISSUE_IDENTITY_MARKER_PREFIX =
  '<!-- season-readiness-identity:' as const;
export const DEFAULT_OPS_ASSIGNEE = 'firemansghost' as const;

export function identityMarker(identity: string): string {
  return `${ISSUE_IDENTITY_MARKER_PREFIX} ${identity} -->`;
}

export function parseIdentityMarker(body: string): string | null {
  const m = body.match(
    /<!--\s*season-readiness-identity:\s*([^\s]+)\s*-->/i
  );
  return m ? m[1] : null;
}

export function parseFingerprintMarker(body: string): string | null {
  const m = body.match(
    /<!--\s*season-readiness-fingerprint:\s*([^\s]+)\s*-->/i
  );
  return m ? m[1] : null;
}

export function fingerprintMarker(fingerprint: string): string {
  return `<!-- season-readiness-fingerprint: ${fingerprint} -->`;
}

/** Durable ISO timestamps in issue bodies — authoritative across runners (not issue.updatedAt). */
export type DurableTimestampKind =
  | 'first-seen-at'
  | 'last-paged-at'
  | 'acked-at'
  | 'escalated-12h-at'
  | 'escalated-36h-at';

export function durableTimestampMarker(
  kind: DurableTimestampKind,
  iso: string
): string {
  return `<!-- season-readiness-${kind}: ${iso} -->`;
}

export function parseDurableTimestamp(
  body: string,
  kind: DurableTimestampKind
): string | null {
  const re = new RegExp(
    `<!--\\s*season-readiness-${kind}:\\s*([^\\s]+)\\s*-->`,
    'i'
  );
  const m = body.match(re);
  if (!m) return null;
  const d = Date.parse(m[1]);
  return Number.isFinite(d) ? new Date(d).toISOString() : null;
}

export function renderDurableStateMarkers(input: {
  identity: string;
  fingerprint: string;
  firstSeenAt?: string | null;
  lastPagedAt?: string | null;
  acknowledgedAt?: string | null;
  escalated12hAt?: string | null;
  escalated36hAt?: string | null;
}): string {
  const lines = [
    identityMarker(input.identity),
    fingerprintMarker(input.fingerprint),
  ];
  if (input.firstSeenAt) {
    lines.push(durableTimestampMarker('first-seen-at', input.firstSeenAt));
  }
  if (input.lastPagedAt) {
    lines.push(durableTimestampMarker('last-paged-at', input.lastPagedAt));
  }
  if (input.acknowledgedAt) {
    lines.push(durableTimestampMarker('acked-at', input.acknowledgedAt));
  }
  if (input.escalated12hAt) {
    lines.push(
      durableTimestampMarker('escalated-12h-at', input.escalated12hAt)
    );
  }
  if (input.escalated36hAt) {
    lines.push(
      durableTimestampMarker('escalated-36h-at', input.escalated36hAt)
    );
  }
  return lines.join('\n');
}

export type NotifyClass =
  | 'PAGE'
  | 'SOFT_PAGE'
  | 'DIGEST'
  | 'HEARTBEAT'
  | 'RECOVERY'
  | 'SILENT';

export type AuditExecutionStatus =
  | 'SUCCESS'
  | 'FAILED'
  | 'MISSING'
  | 'SKIPPED_OFFSEASON';

export type OpsHealthStatus =
  | 'HEALTHY'
  | 'WARN_DIGEST'
  | 'ACTION_REQUIRED'
  | 'CRITICAL_UNVERIFIED'
  | 'MISSING_RUN'
  | 'INTENTIONALLY_PAUSED';

export type NotificationDeliveryStatus =
  | 'NOT_ATTEMPTED'
  | 'DELIVERED'
  | 'DRY_RUN'
  | 'FAILED'
  | 'DEDUPE_SUPPRESSED'
  | 'PARTIAL';

export interface AlertFingerprint {
  findingId: string;
  check: string;
  status: FindingStatus;
  activeWeek: number;
  season: number;
  key: string;
}

export interface OpenAlertRecord {
  fingerprint: string;
  findingId: string;
  check: string;
  status: FindingStatus;
  notifyClass: NotifyClass;
  firstSeenAt: string;
  lastSeenAt: string;
  lastPagedAt: string | null;
  sampleCount: number;
  acknowledgedAt: string | null;
  escalated12hAt: string | null;
  escalated36hAt: string | null;
  githubIssueNumber: number | null;
  historicalGap: boolean;
  lastMessage: string;
}

export interface AlertStateStore {
  schemaVersion: typeof ALERT_STATE_SCHEMA_VERSION;
  updatedAt: string;
  open: Record<string, OpenAlertRecord>;
  /** Fingerprints cleared with recovery notices (retained for history, not re-paged). */
  recovered: Array<{
    fingerprint: string;
    recoveredAt: string;
    findingId: string;
  }>;
  /** Acknowledged historical gaps — visible, no emergency spam. */
  historicalGaps: Array<{
    fingerprint: string;
    findingId: string;
    acknowledgedAt: string;
    note: string;
  }>;
}

export interface AlertAction {
  type:
    | 'page'
    | 'soft_page'
    | 'digest'
    | 'heartbeat'
    | 'recovery'
    | 'escalate_12h'
    | 'escalate_36h'
    | 'dedupe_update'
    | 'suppress_historical';
  fingerprint: string;
  notifyClass: NotifyClass;
  finding?: Finding;
  message: string;
  issueIdentity: string;
}

export interface AlertPlan {
  asOfUtc: string;
  season: number;
  activeWeek: number;
  loudest: FindingStatus;
  auditExecutionStatus: AuditExecutionStatus;
  opsHealthStatus: OpsHealthStatus;
  notificationDeliveryStatus: NotificationDeliveryStatus;
  mutationsInvoked: false;
  criticalUnverifiedIds: string[];
  pageable: AlertAction[];
  digest: AlertAction[];
  recoveries: AlertAction[];
  escalations: AlertAction[];
  suppressedHistorical: AlertAction[];
  heartbeat: AlertAction | null;
  nextState: AlertStateStore;
  summaryLines: string[];
}

export function emptyAlertState(asOf: Date = new Date()): AlertStateStore {
  return {
    schemaVersion: ALERT_STATE_SCHEMA_VERSION,
    updatedAt: asOf.toISOString(),
    open: {},
    recovered: [],
    historicalGaps: [],
  };
}

export function fingerprintFor(
  finding: Finding,
  activeWeek: number,
  season: number
): AlertFingerprint {
  const key = [
    finding.id,
    finding.check,
    finding.status,
    String(activeWeek),
    String(season),
  ].join('|');
  return {
    findingId: finding.id,
    check: finding.check,
    status: finding.status,
    activeWeek,
    season,
    key,
  };
}

export function issueIdentityFor(fp: AlertFingerprint): string {
  return `season-readiness/${fp.season}/w${fp.activeWeek}/${fp.findingId}/${fp.status}`;
}

/**
 * Critical UNVERIFIED only when absence of evidence blocks a safety claim
 * that would otherwise be FAIL.
 */
export function isCriticalUnverified(finding: Finding): boolean {
  if (finding.status !== 'UNVERIFIED') return false;
  const ev = finding.evidence || {};
  if (finding.check === 'green_noop_risk') {
    const activeWeekStaleUnknown =
      ev.activeWeekStaleUnknown === true ||
      ev.activeWeekHealth === 'unknown' ||
      ev.blocksSafetyClaim === true;
    const missingAutomation =
      ev.automationReportsMissing === true ||
      ev.automationReportsSource == null ||
      ev.missingAutomationArtifactsHours != null;
    if (activeWeekStaleUnknown && missingAutomation) return true;
    if (ev.critical === true) return true;
  }
  if (finding.check === 'stale_ratings' || finding.check === 'ratings_lifecycle') {
    if (
      ev.lifecycleReceiptMissing === true &&
      ev.heuristicInconclusive === true
    ) {
      return true;
    }
    if (ev.blocksSafetyClaim === true) return true;
  }
  if (ev.blocksSafetyClaim === true && ev.wouldOtherwiseFail === true) {
    return true;
  }
  return false;
}

export function classifyFindingNotifyClass(finding: Finding): NotifyClass {
  if (finding.status === 'FAIL' || finding.status === 'MISSED') return 'PAGE';
  if (finding.status === 'UNVERIFIED' && isCriticalUnverified(finding)) {
    return 'SOFT_PAGE';
  }
  if (finding.status === 'WARN' || finding.status === 'UNVERIFIED') {
    return 'DIGEST';
  }
  return 'SILENT';
}

function opsHealthFromFindings(
  findings: Finding[],
  loudest: FindingStatus,
  opts?: { missingRun?: boolean; offseasonPause?: boolean }
): OpsHealthStatus {
  if (opts?.offseasonPause) return 'INTENTIONALLY_PAUSED';
  if (opts?.missingRun) return 'MISSING_RUN';
  if (findings.some((f) => isCriticalUnverified(f))) {
    return 'CRITICAL_UNVERIFIED';
  }
  if (loudest === 'FAIL' || loudest === 'MISSED') return 'ACTION_REQUIRED';
  if (loudest === 'WARN' || loudest === 'UNVERIFIED') return 'WARN_DIGEST';
  return 'HEALTHY';
}

export function planAlerts(input: {
  report: SeasonReadinessAuditReport;
  priorState?: AlertStateStore | null;
  asOf?: Date;
  auditExecutionStatus?: AuditExecutionStatus;
  missingRun?: boolean;
  offseasonPause?: boolean;
  /** Intentional healthy no-op (PASS-only Monday) may emit heartbeat */
  allowHeartbeat?: boolean;
}): AlertPlan {
  const asOf = input.asOf || new Date(input.report.asOf);
  const asOfMs = asOf.getTime();
  const prior = input.priorState || emptyAlertState(asOf);
  const season = input.report.season;
  const activeWeek = input.report.activeWeek.week;
  const findings = input.report.findings;
  const loudest = input.report.summary.loudest;

  const auditExecutionStatus = input.auditExecutionStatus || 'SUCCESS';
  const opsHealthStatus = opsHealthFromFindings(findings, loudest, {
    missingRun: input.missingRun,
    offseasonPause: input.offseasonPause,
  });

  const historicalFp = new Set(prior.historicalGaps.map((h) => h.fingerprint));
  const nextState = emptyAlertState(asOf);
  nextState.historicalGaps = [...prior.historicalGaps];
  nextState.recovered = [...prior.recovered].slice(-200);

  const pageable: AlertAction[] = [];
  const digest: AlertAction[] = [];
  const recoveries: AlertAction[] = [];
  const escalations: AlertAction[] = [];
  const suppressedHistorical: AlertAction[] = [];
  const criticalUnverifiedIds: string[] = [];
  const seenKeys = new Set<string>();

  for (const finding of findings) {
    const cls = classifyFindingNotifyClass(finding);
    if (cls === 'SILENT') continue;
    if (isCriticalUnverified(finding)) criticalUnverifiedIds.push(finding.id);

    const fp = fingerprintFor(finding, activeWeek, season);
    seenKeys.add(fp.key);
    const identity = issueIdentityFor(fp);

    if (historicalFp.has(fp.key)) {
      suppressedHistorical.push({
        type: 'suppress_historical',
        fingerprint: fp.key,
        notifyClass: 'SILENT',
        finding,
        message: `Historical acknowledged gap ${finding.id} — visible, no emergency page`,
        issueIdentity: identity,
      });
      const prev = prior.open[fp.key];
      nextState.open[fp.key] = {
        fingerprint: fp.key,
        findingId: finding.id,
        check: finding.check,
        status: finding.status,
        notifyClass: cls,
        firstSeenAt: prev?.firstSeenAt || asOf.toISOString(),
        lastSeenAt: asOf.toISOString(),
        lastPagedAt: prev?.lastPagedAt || null,
        sampleCount: (prev?.sampleCount || 0) + 1,
        acknowledgedAt:
          prev?.acknowledgedAt ||
          prior.historicalGaps.find((h) => h.fingerprint === fp.key)
            ?.acknowledgedAt ||
          null,
        escalated12hAt: prev?.escalated12hAt || null,
        escalated36hAt: prev?.escalated36hAt || null,
        githubIssueNumber: prev?.githubIssueNumber || null,
        historicalGap: true,
        lastMessage: finding.message,
      };
      continue;
    }

    const prev = prior.open[fp.key];
    const firstSeenAt = prev?.firstSeenAt || asOf.toISOString();
    const sampleCount = (prev?.sampleCount || 0) + 1;
    const openMs = asOfMs - Date.parse(firstSeenAt);
    const withinDedupe =
      prev != null &&
      asOfMs - Date.parse(prev.lastSeenAt) <= DEDUPE_WINDOW_MS &&
      prev.lastPagedAt != null;

    const record: OpenAlertRecord = {
      fingerprint: fp.key,
      findingId: finding.id,
      check: finding.check,
      status: finding.status,
      notifyClass: cls,
      firstSeenAt,
      lastSeenAt: asOf.toISOString(),
      lastPagedAt: prev?.lastPagedAt || null,
      sampleCount,
      acknowledgedAt: prev?.acknowledgedAt || null,
      escalated12hAt: prev?.escalated12hAt || null,
      escalated36hAt: prev?.escalated36hAt || null,
      githubIssueNumber: prev?.githubIssueNumber || null,
      historicalGap: false,
      lastMessage: finding.message,
    };

    if (cls === 'PAGE' || cls === 'SOFT_PAGE') {
      if (withinDedupe) {
        pageable.push({
          type: 'dedupe_update',
          fingerprint: fp.key,
          notifyClass: cls,
          finding,
          message: `Dedupe update for ${finding.id} (${finding.status})`,
          issueIdentity: identity,
        });
      } else {
        pageable.push({
          type: cls === 'PAGE' ? 'page' : 'soft_page',
          fingerprint: fp.key,
          notifyClass: cls,
          finding,
          message: finding.message,
          issueIdentity: identity,
        });
        // lastPagedAt advances ONLY after successful notification delivery
      }

      // Escalation only when not ACK'd. Timestamps commit only after delivery success.
      if (!record.acknowledgedAt && (cls === 'PAGE' || cls === 'SOFT_PAGE')) {
        if (openMs >= ESCALATION_36H_MS && !record.escalated36hAt) {
          escalations.push({
            type: 'escalate_36h',
            fingerprint: fp.key,
            notifyClass: cls,
            finding,
            message: `36h escalation: ${finding.id} still open`,
            issueIdentity: identity,
          });
        } else if (openMs >= ESCALATION_12H_MS && !record.escalated12hAt) {
          escalations.push({
            type: 'escalate_12h',
            fingerprint: fp.key,
            notifyClass: cls,
            finding,
            message: `12h escalation: ${finding.id} still open without ACK`,
            issueIdentity: identity,
          });
        }
      }
    } else if (cls === 'DIGEST') {
      // Flap guard: WARN-promoted GitHub issue needs 2 consecutive samples;
      // digest entry still emitted every time.
      digest.push({
        type: 'digest',
        fingerprint: fp.key,
        notifyClass: 'DIGEST',
        finding,
        message: finding.message,
        issueIdentity: identity,
      });
    }

    nextState.open[fp.key] = record;
  }

  // Recoveries: prior open fingerprints not seen this run and not historical
  for (const [key, prev] of Object.entries(prior.open)) {
    if (seenKeys.has(key)) continue;
    if (prev.historicalGap || historicalFp.has(key)) {
      nextState.open[key] = prev; // keep historical visible
      continue;
    }
    recoveries.push({
      type: 'recovery',
      fingerprint: key,
      notifyClass: 'RECOVERY',
      message: `Recovered: ${prev.findingId} (${prev.status}) cleared`,
      issueIdentity: `season-readiness/${season}/w${activeWeek}/${prev.findingId}/${prev.status}`,
    });
    nextState.recovered.push({
      fingerprint: key,
      recoveredAt: asOf.toISOString(),
      findingId: prev.findingId,
    });
  }

  let heartbeat: AlertAction | null = null;
  if (
    input.allowHeartbeat &&
    opsHealthStatus === 'HEALTHY' &&
    auditExecutionStatus === 'SUCCESS' &&
    pageable.length === 0 &&
    digest.every((d) => d.finding?.status !== 'WARN')
  ) {
    heartbeat = {
      type: 'heartbeat',
      fingerprint: `heartbeat|${season}|${activeWeek}|${asOf.toISOString().slice(0, 10)}`,
      notifyClass: 'HEARTBEAT',
      message: `Season readiness heartbeat OK (season=${season} activeWeek=${activeWeek})`,
      issueIdentity: `season-readiness/${season}/heartbeat`,
    };
  }

  const summaryLines = [
    `auditExecutionStatus=${auditExecutionStatus}`,
    `opsHealthStatus=${opsHealthStatus}`,
    `notificationDeliveryStatus=NOT_ATTEMPTED`,
    `loudest=${loudest}`,
    `pageable=${pageable.filter((a) => a.type === 'page' || a.type === 'soft_page').length}`,
    `digest=${digest.length}`,
    `recoveries=${recoveries.length}`,
    `escalations=${escalations.length}`,
    `criticalUnverified=${criticalUnverifiedIds.length}`,
    `mutationsInvoked=false`,
  ];

  return {
    asOfUtc: asOf.toISOString(),
    season,
    activeWeek,
    loudest,
    auditExecutionStatus,
    opsHealthStatus,
    notificationDeliveryStatus: 'NOT_ATTEMPTED',
    mutationsInvoked: false,
    criticalUnverifiedIds,
    pageable,
    digest,
    recoveries,
    escalations,
    suppressedHistorical,
    heartbeat,
    nextState,
    summaryLines,
  };
}

/**
 * Apply successful delivery side-effects to nextState.
 * Failed deliveries must NOT advance lastPagedAt / escalation markers.
 */
export function commitSuccessfulDeliveries(
  state: AlertStateStore,
  deliveries: Array<{
    ok: boolean;
    dryRun: boolean;
    actionType: string;
    fingerprint: string;
    githubIssueNumber?: number | null;
  }>,
  asOf: Date
): AlertStateStore {
  const next: AlertStateStore = {
    ...state,
    updatedAt: asOf.toISOString(),
    open: { ...state.open },
  };
  for (const d of deliveries) {
    if (!d.ok || d.dryRun || !d.fingerprint) continue;
    if (d.actionType === 'recovery') {
      delete next.open[d.fingerprint];
      continue;
    }
    if (!next.open[d.fingerprint]) continue;
    const rec = { ...next.open[d.fingerprint] };
    if (d.githubIssueNumber) rec.githubIssueNumber = d.githubIssueNumber;
    if (
      d.actionType === 'page' ||
      d.actionType === 'soft_page' ||
      d.actionType === 'dedupe_update'
    ) {
      rec.lastPagedAt = asOf.toISOString();
    }
    if (d.actionType === 'escalate_12h') {
      rec.escalated12hAt = asOf.toISOString();
      rec.lastPagedAt = asOf.toISOString();
    }
    if (d.actionType === 'escalate_36h') {
      rec.escalated36hAt = asOf.toISOString();
      rec.lastPagedAt = asOf.toISOString();
    }
    next.open[d.fingerprint] = rec;
  }
  return next;
}

/** Safe load of local state file; corrupt JSON → null + visible reason. */
export function tryLoadAlertStateJson(
  raw: string
): { state: AlertStateStore | null; corrupt: boolean; reason?: string } {
  try {
    const parsed = JSON.parse(raw) as AlertStateStore;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.schemaVersion !== ALERT_STATE_SCHEMA_VERSION ||
      typeof parsed.open !== 'object'
    ) {
      return {
        state: null,
        corrupt: true,
        reason: 'schema/open missing or mismatched',
      };
    }
    return { state: parsed, corrupt: false };
  } catch (err) {
    return {
      state: null,
      corrupt: true,
      reason: err instanceof Error ? err.message : 'invalid JSON',
    };
  }
}

export function acknowledgeHistoricalGap(
  state: AlertStateStore,
  fingerprint: string,
  note: string,
  asOf: Date = new Date()
): AlertStateStore {
  const next: AlertStateStore = {
    ...state,
    updatedAt: asOf.toISOString(),
    historicalGaps: [
      ...state.historicalGaps.filter((h) => h.fingerprint !== fingerprint),
      {
        fingerprint,
        findingId: fingerprint.split('|')[0] || fingerprint,
        acknowledgedAt: asOf.toISOString(),
        note,
      },
    ],
    open: { ...state.open },
  };
  if (next.open[fingerprint]) {
    next.open[fingerprint] = {
      ...next.open[fingerprint],
      historicalGap: true,
      acknowledgedAt: asOf.toISOString(),
    };
  }
  return next;
}

export function formatAlertPlanMarkdown(plan: AlertPlan): string {
  const lines: string[] = [];
  lines.push('# Season readiness alert plan');
  lines.push('');
  lines.push(`- asOf: \`${plan.asOfUtc}\``);
  lines.push(`- season: **${plan.season}** activeWeek: **${plan.activeWeek}**`);
  lines.push(`- loudest: **${plan.loudest}**`);
  lines.push(`- auditExecutionStatus: **${plan.auditExecutionStatus}**`);
  lines.push(`- opsHealthStatus: **${plan.opsHealthStatus}**`);
  lines.push(
    `- notificationDeliveryStatus: **${plan.notificationDeliveryStatus}**`
  );
  lines.push(`- mutationsInvoked: \`${plan.mutationsInvoked}\``);
  lines.push('');
  lines.push('## Pageable');
  lines.push('');
  for (const a of plan.pageable) {
    lines.push(`- \`${a.type}\` ${a.issueIdentity}: ${a.message}`);
  }
  if (plan.pageable.length === 0) lines.push('- (none)');
  lines.push('');
  lines.push('## Digest');
  lines.push('');
  for (const a of plan.digest) {
    lines.push(`- ${a.issueIdentity}: ${a.message}`);
  }
  if (plan.digest.length === 0) lines.push('- (none)');
  lines.push('');
  lines.push('## Recoveries / escalations');
  lines.push('');
  for (const a of [...plan.recoveries, ...plan.escalations]) {
    lines.push(`- \`${a.type}\` ${a.issueIdentity}: ${a.message}`);
  }
  if (plan.recoveries.length + plan.escalations.length === 0) {
    lines.push('- (none)');
  }
  lines.push('');
  return lines.join('\n');
}
