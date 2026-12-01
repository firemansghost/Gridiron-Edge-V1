/**
 * Phase A+ — Durable alert state via GitHub Issues (preferred over ephemeral artifacts).
 *
 * Identity / ACK / historical-gap / recovery all live on the issue:
 *   - body markers: season-readiness-identity + fingerprint
 *   - labels: ops-season-readiness, ops-ack, ops-historical-gap
 *   - assignee: firemansghost (Bobby)
 *
 * Local artifact state is a cache only; hydrate from Issues when available.
 */

import type { FindingStatus } from './season-readiness-audit';
import {
  DEFAULT_OPS_ASSIGNEE,
  OPS_ACK_LABEL,
  OPS_HISTORICAL_GAP_LABEL,
  OPS_ISSUE_LABEL,
  emptyAlertState,
  fingerprintMarker,
  identityMarker,
  parseDurableTimestamp,
  parseFingerprintMarker,
  parseIdentityMarker,
  renderDurableStateMarkers,
  tryLoadAlertStateJson,
  type AlertStateStore,
  type OpenAlertRecord,
  type NotifyClass,
} from './season-readiness-alerts';

export interface OpsIssueSnapshot {
  number: number;
  title: string;
  body: string;
  state: 'open' | 'closed';
  labels: string[];
  assignees: string[];
  updatedAt?: string;
  createdAt?: string;
  url?: string;
}

export interface IssueStateHydrator {
  listOpsIssues(input?: {
    state?: 'open' | 'closed' | 'all';
    limit?: number;
  }): Promise<OpsIssueSnapshot[]>;
}

export interface HydrateResult {
  state: AlertStateStore;
  source: 'github_issues' | 'local_artifact' | 'empty';
  corruptLocal: boolean;
  corruptReason?: string;
  issueCount: number;
  warnings: string[];
}

export function classifyIssueNotifyClass(
  title: string,
  status: FindingStatus
): NotifyClass {
  if (/SOFT PAGE/i.test(title)) return 'SOFT_PAGE';
  if (status === 'FAIL' || status === 'MISSED') return 'PAGE';
  if (status === 'UNVERIFIED') return 'SOFT_PAGE';
  return 'DIGEST';
}

export function recordFromOpsIssue(
  issue: OpsIssueSnapshot,
  asOf: Date
): OpenAlertRecord | null {
  const body = issue.body || '';
  const identity = parseIdentityMarker(body);
  const fingerprint =
    parseFingerprintMarker(body) ||
    (identity ? identity.replace(/\//g, '|') : null);
  // Incomplete hydration: missing identity markers → do not invent state
  // (prevents wrong recovery close / silent duplicate identity).
  if (!fingerprint || !identity) return null;

  const parts = identity.split('/');
  // season-readiness/{season}/w{week}/{findingId}/{status}
  const findingId = parts[3] || `issue-${issue.number}`;
  const statusRaw = (parts[4] || 'FAIL') as FindingStatus;
  const status: FindingStatus = [
    'PASS',
    'WARN',
    'FAIL',
    'MISSED',
    'UNVERIFIED',
  ].includes(statusRaw)
    ? statusRaw
    : 'FAIL';
  const labels = new Set(issue.labels.map((l) => l.toLowerCase()));
  const historicalGap = labels.has(OPS_HISTORICAL_GAP_LABEL.toLowerCase());

  // Authoritative durable markers — never infer escalation/ACK solely from updatedAt.
  const firstSeenAt =
    parseDurableTimestamp(body, 'first-seen-at') ||
    issue.createdAt ||
    asOf.toISOString();
  const lastPagedAt = parseDurableTimestamp(body, 'last-paged-at');
  const ackedAtMarker = parseDurableTimestamp(body, 'acked-at');
  const hasAckLabel = labels.has(OPS_ACK_LABEL.toLowerCase());
  // ACK: durable marker wins; label-only ACK is truthy via stable firstSeenAt (not updatedAt).
  const acknowledgedAt =
    ackedAtMarker || (hasAckLabel ? firstSeenAt : null);
  // Escalation markers ONLY from body — never title regex / updatedAt.
  const escalated12hAt = parseDurableTimestamp(body, 'escalated-12h-at');
  const escalated36hAt = parseDurableTimestamp(body, 'escalated-36h-at');

  return {
    fingerprint,
    findingId,
    check: findingId,
    status,
    notifyClass: classifyIssueNotifyClass(issue.title, status),
    firstSeenAt,
    lastSeenAt: issue.updatedAt || asOf.toISOString(),
    lastPagedAt,
    sampleCount: 1,
    acknowledgedAt,
    escalated12hAt,
    escalated36hAt,
    githubIssueNumber: issue.number,
    historicalGap,
    lastMessage: issue.title,
  };
}

export async function hydrateAlertState(input: {
  asOf?: Date;
  localStateRaw?: string | null;
  hydrator?: IssueStateHydrator | null;
}): Promise<HydrateResult> {
  const asOf = input.asOf || new Date();
  const warnings: string[] = [];
  let corruptLocal = false;
  let corruptReason: string | undefined;
  let local: AlertStateStore | null = null;

  if (input.localStateRaw != null && input.localStateRaw !== '') {
    const loaded = tryLoadAlertStateJson(input.localStateRaw);
    corruptLocal = loaded.corrupt;
    corruptReason = loaded.reason;
    local = loaded.state;
    if (corruptLocal) {
      warnings.push(
        `local alert state corrupt/unusable (${corruptReason}) — falling back to GitHub Issues / empty`
      );
    }
  }

  if (input.hydrator) {
    try {
      const issues = await input.hydrator.listOpsIssues({
        state: 'open',
        limit: 100,
      });
      const state = emptyAlertState(asOf);
      for (const issue of issues) {
        const rec = recordFromOpsIssue(issue, asOf);
        if (!rec) {
          warnings.push(
            `open ops issue #${issue.number} missing identity markers — visible but not hydrated`
          );
          continue;
        }
        state.open[rec.fingerprint] = rec;
        if (rec.historicalGap) {
          state.historicalGaps.push({
            fingerprint: rec.fingerprint,
            findingId: rec.findingId,
            acknowledgedAt: rec.acknowledgedAt || asOf.toISOString(),
            note: 'hydrated from ops-historical-gap label',
          });
        }
      }
      // Merge any non-conflicting local sample counts if local was valid
      if (local) {
        for (const [k, rec] of Object.entries(local.open)) {
          if (state.open[k]) {
            state.open[k] = {
              ...state.open[k],
              sampleCount: Math.max(state.open[k].sampleCount, rec.sampleCount),
              firstSeenAt:
                Date.parse(rec.firstSeenAt) < Date.parse(state.open[k].firstSeenAt)
                  ? rec.firstSeenAt
                  : state.open[k].firstSeenAt,
              // Prefer issue-body durable markers; fill gaps from local cache only.
              lastPagedAt: state.open[k].lastPagedAt || rec.lastPagedAt,
              acknowledgedAt:
                state.open[k].acknowledgedAt || rec.acknowledgedAt,
              escalated12hAt:
                state.open[k].escalated12hAt || rec.escalated12hAt,
              escalated36hAt:
                state.open[k].escalated36hAt || rec.escalated36hAt,
            };
          }
        }
        state.recovered = [...local.recovered];
      }
      return {
        state,
        source: 'github_issues',
        corruptLocal,
        corruptReason,
        issueCount: issues.length,
        warnings,
      };
    } catch (err) {
      warnings.push(
        `GitHub Issues hydrate failed: ${
          err instanceof Error ? err.message : 'unknown'
        } — API failure ≠ proof of missing alerts; using local/empty`
      );
    }
  }

  if (local) {
    return {
      state: local,
      source: 'local_artifact',
      corruptLocal: false,
      issueCount: 0,
      warnings,
    };
  }

  warnings.push('no durable issue state and no local state — starting empty');
  return {
    state: emptyAlertState(asOf),
    source: 'empty',
    corruptLocal,
    corruptReason,
    issueCount: 0,
    warnings,
  };
}

export function buildIssueBodyExtras(input: {
  identity: string;
  fingerprint: string;
  firstSeenAt?: string | null;
  lastPagedAt?: string | null;
  acknowledgedAt?: string | null;
  escalated12hAt?: string | null;
  escalated36hAt?: string | null;
}): string {
  return [
    renderDurableStateMarkers(input),
    `Assignee target: @${DEFAULT_OPS_ASSIGNEE}`,
  ].join('\n');
}

/** Used when Issues list hydrate fails — search before creating a duplicate page. */
export function findIssueNumberByIdentity(
  issues: OpsIssueSnapshot[],
  identity: string
): number | null {
  for (const issue of issues) {
    if (issue.state !== 'open') continue;
    if (parseIdentityMarker(issue.body || '') === identity) return issue.number;
  }
  return null;
}

export function createGhIssueStateHydrator(input?: {
  repo?: string;
  execFileSync?: (
    file: string,
    args: string[],
    opts?: { encoding?: string; env?: NodeJS.ProcessEnv }
  ) => string;
}): IssueStateHydrator {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const child = require('child_process') as typeof import('child_process');
  const execFile = input?.execFileSync || child.execFileSync;
  const repoArgs = input?.repo ? (['-R', input.repo] as string[]) : [];

  return {
    async listOpsIssues({ state = 'open', limit = 50 } = {}) {
      // Prefer label filter; fall back to search if label missing.
      let raw: string;
      try {
        raw = execFile(
          'gh',
          [
            'issue',
            'list',
            ...repoArgs,
            '--state',
            state,
            '--label',
            OPS_ISSUE_LABEL,
            '--limit',
            String(limit),
            '--json',
            'number,title,body,state,labels,assignees,updatedAt,createdAt,url',
          ],
          { encoding: 'utf8', env: process.env }
        );
      } catch {
        raw = execFile(
          'gh',
          [
            'issue',
            'list',
            ...repoArgs,
            '--state',
            state,
            '--search',
            'season-readiness-identity in:body',
            '--limit',
            String(limit),
            '--json',
            'number,title,body,state,labels,assignees,updatedAt,createdAt,url',
          ],
          { encoding: 'utf8', env: process.env }
        );
      }
      const parsed = JSON.parse(raw) as Array<{
        number: number;
        title: string;
        body: string;
        state: string;
        labels: Array<{ name: string }>;
        assignees: Array<{ login: string }>;
        updatedAt?: string;
        createdAt?: string;
        url?: string;
      }>;
      return parsed.map((i) => ({
        number: i.number,
        title: i.title,
        body: i.body || '',
        state: i.state === 'OPEN' || i.state === 'open' ? 'open' : 'closed',
        labels: (i.labels || []).map((l) => l.name),
        assignees: (i.assignees || []).map((a) => a.login),
        updatedAt: i.updatedAt,
        createdAt: i.createdAt,
        url: i.url,
      }));
    },
  };
}
