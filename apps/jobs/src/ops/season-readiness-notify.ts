/**
 * Phase A+ — Notification delivery for season readiness alerts.
 *
 * Selected transport (this PR):
 *   1) GitHub Issues (label ops-season-readiness) — actionable PAGE/SOFT_PAGE
 *   2) Machine-readable notification audit JSON + workflow job summary
 *   3) Optional GitHub Actions annotations
 *
 * Explicitly NOT selected without separate approval:
 *   - Slack webhook/bot (new credential surface)
 *   - New paid email SaaS
 *
 * Delivery failure is recorded separately and must not fail the audit job.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  DEFAULT_OPS_ASSIGNEE,
  OPS_ACK_LABEL,
  OPS_HISTORICAL_GAP_LABEL,
  OPS_ISSUE_LABEL,
  commitSuccessfulDeliveries,
  formatAlertPlanMarkdown,
  type AlertAction,
  type AlertPlan,
  type AlertStateStore,
  type NotificationDeliveryStatus,
} from './season-readiness-alerts';
import { buildIssueBodyExtras } from './season-readiness-issue-state';

export type NotifyTransport = 'github_issue' | 'artifact_summary' | 'stdout';

export interface NotifyDeliveryResult {
  transport: NotifyTransport;
  ok: boolean;
  dryRun: boolean;
  actionType: AlertAction['type'];
  fingerprint: string;
  issueIdentity: string;
  detail: string;
  githubIssueNumber?: number | null;
  githubIssueUrl?: string | null;
}

export interface NotifyRunResult {
  plan: AlertPlan;
  deliveryStatus: NotificationDeliveryStatus;
  deliveries: NotifyDeliveryResult[];
  artifactPaths: string[];
  jobSummaryMarkdown: string;
  /** Always false — notify never mutates football data. */
  mutationsInvoked: false;
}

export interface GitHubIssueTransport {
  createOrUpdateIssue(input: {
    title: string;
    body: string;
    labels: string[];
    identity: string;
    fingerprint: string;
    assignee?: string | null;
    existingIssueNumber?: number | null;
  }): Promise<{ number: number; url: string; created: boolean }>;
  commentOnIssue(input: {
    number: number;
    body: string;
  }): Promise<{ ok: boolean }>;
  closeIssue(input: { number: number; body?: string }): Promise<{ ok: boolean }>;
  assignIssue?(input: {
    number: number;
    assignee: string;
  }): Promise<{ ok: boolean; detail?: string }>;
  addLabels?(input: {
    number: number;
    labels: string[];
  }): Promise<{ ok: boolean; detail?: string }>;
}

export interface NotifyOptions {
  plan: AlertPlan;
  stateDir: string;
  dryRun?: boolean;
  github?: GitHubIssueTransport | null;
  runUrl?: string | null;
  artifactUrl?: string | null;
  /** When true, write $GITHUB_STEP_SUMMARY if present */
  writeGithubStepSummary?: boolean;
  assignee?: string | null;
}

function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
}

export function loadAlertState(stateDir: string): AlertStateStore | null {
  const file = path.join(stateDir, 'season-readiness-alert-state.json');
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8')) as AlertStateStore;
}

export function saveAlertState(stateDir: string, state: AlertStateStore): string {
  ensureDir(stateDir);
  const file = path.join(stateDir, 'season-readiness-alert-state.json');
  fs.writeFileSync(file, JSON.stringify(state, null, 2));
  return file;
}

function pageTitle(action: AlertAction, plan: AlertPlan): string {
  const prefix =
    action.notifyClass === 'SOFT_PAGE'
      ? '[SOFT PAGE]'
      : action.type.startsWith('escalate')
        ? '[ESCALATION]'
        : '[PAGE]';
  return `${prefix} Season readiness ${plan.season} W${plan.activeWeek}: ${action.issueIdentity}`;
}

function pageBody(action: AlertAction, plan: AlertPlan, opts: NotifyOptions): string {
  const lines = [
    `## Season readiness alert`,
    '',
    `- identity: \`${action.issueIdentity}\``,
    `- type: \`${action.type}\``,
    `- notifyClass: **${action.notifyClass}**`,
    `- season: ${plan.season}`,
    `- activeWeek: ${plan.activeWeek}`,
    `- asOf (UTC): \`${plan.asOfUtc}\``,
    `- loudest: **${plan.loudest}**`,
    `- auditExecutionStatus: **${plan.auditExecutionStatus}**`,
    `- opsHealthStatus: **${plan.opsHealthStatus}**`,
    `- mutationsInvoked: \`false\``,
    '',
    action.message,
    '',
  ];
  if (action.finding) {
    lines.push('### Finding');
    lines.push('');
    lines.push('```json');
    lines.push(JSON.stringify(action.finding, null, 2));
    lines.push('```');
    lines.push('');
  }
  if (opts.runUrl) lines.push(`- run: ${opts.runUrl}`);
  if (opts.artifactUrl) lines.push(`- artifact: ${opts.artifactUrl}`);
  lines.push('');
  lines.push(
    `Labels: \`${OPS_ISSUE_LABEL}\`. ACK with \`${OPS_ACK_LABEL}\`. Historical gap: \`${OPS_HISTORICAL_GAP_LABEL}\`.`
  );
  lines.push(
    `Route to Bobby: assign @${opts.assignee || DEFAULT_OPS_ASSIGNEE} (GitHub notification / watching).`
  );
  lines.push('');
  if (action.fingerprint) {
    lines.push(
      buildIssueBodyExtras({
        identity: action.issueIdentity,
        fingerprint: action.fingerprint,
      })
    );
    lines.push('');
  }
  lines.push(
    '_Phase A+ notify only — no production writes / auto-COMMIT. Phase B remains human-gated._'
  );
  return lines.join('\n');
}

async function deliverGithub(
  action: AlertAction,
  plan: AlertPlan,
  opts: NotifyOptions,
  existingIssueNumber: number | null
): Promise<NotifyDeliveryResult> {
  const base = {
    transport: 'github_issue' as const,
    actionType: action.type,
    fingerprint: action.fingerprint,
    issueIdentity: action.issueIdentity,
  };
  if (!opts.github) {
    return {
      ...base,
      ok: false,
      dryRun: !!opts.dryRun,
      detail: 'GitHub transport not configured',
      githubIssueNumber: null,
      githubIssueUrl: null,
    };
  }
  if (opts.dryRun) {
    return {
      ...base,
      ok: true,
      dryRun: true,
      detail: `dry-run would ${action.type} issue for ${action.issueIdentity}`,
      githubIssueNumber: existingIssueNumber,
      githubIssueUrl: null,
    };
  }

  try {
    if (action.type === 'recovery' && existingIssueNumber) {
      await opts.github.commentOnIssue({
        number: existingIssueNumber,
        body: `✅ Recovery: ${action.message}\n\nClosing operational issue.`,
      });
      await opts.github.closeIssue({ number: existingIssueNumber });
      return {
        ...base,
        ok: true,
        dryRun: false,
        detail: `closed issue #${existingIssueNumber}`,
        githubIssueNumber: existingIssueNumber,
        githubIssueUrl: null,
      };
    }

    if (
      (action.type === 'dedupe_update' ||
        action.type === 'escalate_12h' ||
        action.type === 'escalate_36h') &&
      existingIssueNumber
    ) {
      await opts.github.commentOnIssue({
        number: existingIssueNumber,
        body: `🔁 ${action.type}: ${action.message}\n\nasOf: \`${plan.asOfUtc}\``,
      });
      return {
        ...base,
        ok: true,
        dryRun: false,
        detail: `commented on issue #${existingIssueNumber}`,
        githubIssueNumber: existingIssueNumber,
        githubIssueUrl: null,
      };
    }

    if (action.type === 'page' || action.type === 'soft_page') {
      const assignee = opts.assignee || DEFAULT_OPS_ASSIGNEE;
      const result = await opts.github.createOrUpdateIssue({
        title: pageTitle(action, plan),
        body: pageBody(action, plan, opts),
        labels: [OPS_ISSUE_LABEL],
        identity: action.issueIdentity,
        fingerprint: action.fingerprint,
        assignee,
        existingIssueNumber,
      });
      if (opts.github.assignIssue) {
        await opts.github.assignIssue({
          number: result.number,
          assignee,
        });
      }
      return {
        ...base,
        ok: true,
        dryRun: false,
        detail: result.created
          ? `created issue #${result.number} (assignee=${assignee})`
          : `updated issue #${result.number}`,
        githubIssueNumber: result.number,
        githubIssueUrl: result.url,
      };
    }

    return {
      ...base,
      ok: true,
      dryRun: false,
      detail: `no github issue action for type=${action.type}`,
      githubIssueNumber: existingIssueNumber,
      githubIssueUrl: null,
    };
  } catch (err) {
    return {
      ...base,
      ok: false,
      dryRun: false,
      detail: `github delivery failed: ${
        err instanceof Error ? err.message : 'unknown'
      }`,
      githubIssueNumber: existingIssueNumber,
      githubIssueUrl: null,
    };
  }
}

function buildJobSummary(
  plan: AlertPlan,
  deliveries: NotifyDeliveryResult[],
  deliveryStatus: NotificationDeliveryStatus
): string {
  const lines = [
    formatAlertPlanMarkdown({ ...plan, notificationDeliveryStatus: deliveryStatus }),
    '## Delivery',
    '',
  ];
  for (const d of deliveries) {
    lines.push(
      `- ${d.ok ? 'OK' : 'FAIL'} \`${d.transport}\` ${d.actionType} ${d.issueIdentity}: ${d.detail}`
    );
  }
  if (deliveries.length === 0) lines.push('- (no deliveries attempted)');
  lines.push('');
  return lines.join('\n');
}

export async function deliverAlertPlan(
  opts: NotifyOptions
): Promise<NotifyRunResult> {
  const plan = opts.plan;
  // Default dry-run unless explicitly disabled. Missing github transport forces dry-run.
  const dryRun = opts.dryRun === false && opts.github ? false : true;
  const deliveries: NotifyDeliveryResult[] = [];
  const artifactPaths: string[] = [];
  let nextState = plan.nextState;

  const actionable = [
    ...plan.pageable,
    ...plan.escalations,
    ...plan.recoveries,
  ];

  for (const action of actionable) {
    const existing =
      nextState.open[action.fingerprint]?.githubIssueNumber ??
      plan.nextState.open[action.fingerprint]?.githubIssueNumber ??
      null;

    // Always record artifact/stdout delivery
    deliveries.push({
      transport: 'artifact_summary',
      ok: true,
      dryRun,
      actionType: action.type,
      fingerprint: action.fingerprint,
      issueIdentity: action.issueIdentity,
      detail: action.message,
    });

    if (
      action.type === 'page' ||
      action.type === 'soft_page' ||
      action.type === 'dedupe_update' ||
      action.type === 'escalate_12h' ||
      action.type === 'escalate_36h' ||
      action.type === 'recovery'
    ) {
      const gh = await deliverGithub(
        action,
        plan,
        {
          ...opts,
          dryRun: dryRun || opts.dryRun,
          assignee: opts.assignee || DEFAULT_OPS_ASSIGNEE,
        },
        existing
      );
      deliveries.push(gh);
    }
  }

  // Digest + heartbeat go to artifact / summary only (low noise)
  for (const action of plan.digest) {
    deliveries.push({
      transport: 'artifact_summary',
      ok: true,
      dryRun,
      actionType: action.type,
      fingerprint: action.fingerprint,
      issueIdentity: action.issueIdentity,
      detail: action.message,
    });
  }
  if (plan.heartbeat) {
    deliveries.push({
      transport: 'artifact_summary',
      ok: true,
      dryRun,
      actionType: 'heartbeat',
      fingerprint: plan.heartbeat.fingerprint,
      issueIdentity: plan.heartbeat.issueIdentity,
      detail: plan.heartbeat.message,
    });
  }

  // Commit success markers only for successful non-dry-run github deliveries.
  nextState = commitSuccessfulDeliveries(
    nextState,
    deliveries
      .filter((d) => d.transport === 'github_issue')
      .map((d) => ({
        ok: d.ok,
        dryRun: d.dryRun,
        actionType: d.actionType,
        fingerprint: d.fingerprint,
        githubIssueNumber: d.githubIssueNumber,
      })),
    new Date(plan.asOfUtc)
  );

  ensureDir(opts.stateDir);
  const planPath = path.join(
    opts.stateDir,
    `season-readiness-alert-plan-${plan.asOfUtc.replace(/[:.]/g, '-')}.json`
  );
  const mdPath = planPath.replace(/\.json$/, '.md');
  const deliveryPath = path.join(
    opts.stateDir,
    `season-readiness-notify-delivery-${plan.asOfUtc.replace(/[:.]/g, '-')}.json`
  );

  const ghAttempted = deliveries.some((d) => d.transport === 'github_issue');
  const ghFailed = deliveries.some(
    (d) => d.transport === 'github_issue' && !d.ok
  );
  const ghDelivered = deliveries.some(
    (d) => d.transport === 'github_issue' && d.ok && !d.dryRun
  );
  const anyDedupeOnly =
    actionable.length > 0 &&
    actionable.every((a) => a.type === 'dedupe_update') &&
    !plan.escalations.length &&
    !plan.recoveries.length;

  let deliveryStatus: NotificationDeliveryStatus = 'NOT_ATTEMPTED';
  if (dryRun && !ghDelivered) deliveryStatus = 'DRY_RUN';
  else if (ghFailed && ghDelivered) deliveryStatus = 'PARTIAL';
  else if (ghFailed) deliveryStatus = 'FAILED';
  else if (anyDedupeOnly && !plan.escalations.length) {
    deliveryStatus = 'DEDUPE_SUPPRESSED';
  } else if (ghDelivered || deliveries.some((d) => d.transport === 'artifact_summary')) {
    deliveryStatus = ghAttempted && ghDelivered ? 'DELIVERED' : 'DELIVERED';
  }

  const updatedPlan: AlertPlan = {
    ...plan,
    notificationDeliveryStatus: deliveryStatus,
    nextState,
    summaryLines: plan.summaryLines.map((l) =>
      l.startsWith('notificationDeliveryStatus=')
        ? `notificationDeliveryStatus=${deliveryStatus}`
        : l
    ),
  };

  fs.writeFileSync(planPath, JSON.stringify(updatedPlan, null, 2));
  fs.writeFileSync(mdPath, formatAlertPlanMarkdown(updatedPlan));
  fs.writeFileSync(
    deliveryPath,
    JSON.stringify(
      {
        deliveryStatus,
        mutationsInvoked: false,
        deliveries,
        auditExecutionStatus: plan.auditExecutionStatus,
        opsHealthStatus: plan.opsHealthStatus,
      },
      null,
      2
    )
  );
  const statePath = saveAlertState(opts.stateDir, nextState);
  artifactPaths.push(planPath, mdPath, deliveryPath, statePath);

  const jobSummaryMarkdown = buildJobSummary(
    updatedPlan,
    deliveries,
    deliveryStatus
  );
  if (opts.writeGithubStepSummary && process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, jobSummaryMarkdown);
  }

  // stdout summary (always)
  for (const line of updatedPlan.summaryLines) {
    console.log(`[season-readiness-notify] ${line}`);
  }
  if (ghFailed) {
    console.warn(
      '[season-readiness-notify] NOTIFICATION_DELIVERY_FAILED — audit execution status is independent'
    );
  }

  return {
    plan: updatedPlan,
    deliveryStatus,
    deliveries,
    artifactPaths,
    jobSummaryMarkdown,
    mutationsInvoked: false,
  };
}

/**
 * Minimal GitHub CLI-backed transport using `gh`.
 * Bodies go through temp files to avoid shell-escaping pitfalls.
 */
export function createGhCliIssueTransport(input?: {
  repo?: string;
  execFileSync?: (
    file: string,
    args: string[],
    opts?: { encoding?: string; env?: NodeJS.ProcessEnv }
  ) => string;
}): GitHubIssueTransport {
  // Lazy require to keep unit tests free of child_process when unused.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const child = require('child_process') as typeof import('child_process');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const os = require('os') as typeof import('os');
  const execFile = input?.execFileSync || child.execFileSync;
  const repoArgs = input?.repo ? (['-R', input.repo] as string[]) : [];

  function writeTemp(content: string): string {
    const file = path.join(
      os.tmpdir(),
      `season-readiness-notify-${Date.now()}-${Math.random().toString(16).slice(2)}.md`
    );
    fs.writeFileSync(file, content);
    return file;
  }

  return {
    async createOrUpdateIssue({
      title,
      body,
      labels,
      assignee,
      existingIssueNumber,
    }) {
      if (existingIssueNumber) {
        const bodyFile = writeTemp(body);
        try {
          execFile(
            'gh',
            [
              'api',
              ...repoArgs,
              `repos/{owner}/{repo}/issues/${existingIssueNumber}/comments`,
              '-F',
              `body=@${bodyFile}`,
            ],
            { encoding: 'utf8', env: process.env }
          );
        } finally {
          fs.unlinkSync(bodyFile);
        }
        return {
          number: existingIssueNumber,
          url: '',
          created: false,
        };
      }
      const bodyFile = writeTemp(body);
      try {
        const args = [
          'issue',
          'create',
          ...repoArgs,
          '--title',
          title,
          '--body-file',
          bodyFile,
        ];
        for (const label of labels) {
          args.push('--label', label);
        }
        if (assignee) {
          args.push('--assignee', assignee);
        }
        let out: string;
        try {
          out = execFile('gh', args, {
            encoding: 'utf8',
            env: process.env,
          }).trim();
        } catch (err) {
          // Labels/assignee may fail — retry without them so paging still works.
          const msg = err instanceof Error ? err.message : String(err);
          if (!/label|assignee/i.test(msg)) throw err;
          const fallbackArgs = [
            'issue',
            'create',
            ...repoArgs,
            '--title',
            title,
            '--body-file',
            bodyFile,
          ];
          out = execFile('gh', fallbackArgs, {
            encoding: 'utf8',
            env: process.env,
          }).trim();
        }
        const m = out.match(/\/issues\/(\d+)/);
        const number = m ? Number(m[1]) : 0;
        return { number, url: out, created: true };
      } finally {
        fs.unlinkSync(bodyFile);
      }
    },
    async commentOnIssue({ number, body }) {
      const bodyFile = writeTemp(body);
      try {
        execFile(
          'gh',
          [
            'api',
            ...repoArgs,
            `repos/{owner}/{repo}/issues/${number}/comments`,
            '-F',
            `body=@${bodyFile}`,
          ],
          { encoding: 'utf8', env: process.env }
        );
      } finally {
        fs.unlinkSync(bodyFile);
      }
      return { ok: true };
    },
    async closeIssue({ number, body }) {
      if (body) {
        const bodyFile = writeTemp(body);
        try {
          execFile(
            'gh',
            [
              'api',
              ...repoArgs,
              `repos/{owner}/{repo}/issues/${number}/comments`,
              '-F',
              `body=@${bodyFile}`,
            ],
            { encoding: 'utf8', env: process.env }
          );
        } finally {
          fs.unlinkSync(bodyFile);
        }
      }
      execFile('gh', ['issue', 'close', ...repoArgs, String(number)], {
        encoding: 'utf8',
        env: process.env,
      });
      return { ok: true };
    },
    async assignIssue({ number, assignee }) {
      try {
        execFile(
          'gh',
          ['issue', 'edit', ...repoArgs, String(number), '--add-assignee', assignee],
          { encoding: 'utf8', env: process.env }
        );
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          detail: err instanceof Error ? err.message : 'assign failed',
        };
      }
    },
    async addLabels({ number, labels }) {
      try {
        const args = ['issue', 'edit', ...repoArgs, String(number)];
        for (const label of labels) {
          args.push('--add-label', label);
        }
        execFile('gh', args, { encoding: 'utf8', env: process.env });
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          detail: err instanceof Error ? err.message : 'label add failed',
        };
      }
    },
  };
}
