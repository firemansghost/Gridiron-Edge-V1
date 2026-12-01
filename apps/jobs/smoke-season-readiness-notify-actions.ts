#!/usr/bin/env node
/**
 * Phase A+ — Actions GITHUB_TOKEN smoke for issue lifecycle.
 *
 * Modes:
 *   validate_lifecycle — comment/update/assign/ack-label attempt/recovery-close on smoke issues
 *   cleanup — close leftover smoke issues #300/#301
 *
 * Uses GH_TOKEN (= github.token in Actions). Does not expand PAT scopes.
 */

import {
  DEFAULT_OPS_ASSIGNEE,
  OPS_ACK_LABEL,
  OPS_HISTORICAL_GAP_LABEL,
  OPS_ISSUE_LABEL,
  fingerprintMarker,
  identityMarker,
} from './src/ops/season-readiness-alerts';
import { createGhCliIssueTransport } from './src/ops/season-readiness-notify';
import { ensureGhTokenFromGithubToken } from './notify-season-readiness-alerts';

function parseArgs(argv: string[]) {
  let mode: 'validate_lifecycle' | 'cleanup' = 'validate_lifecycle';
  let issuePrimary = 301;
  let issueSecondary = 300;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = argv[i + 1];
    if (a === '--mode' && next) {
      mode = next as typeof mode;
      i += 1;
    } else if (a === '--issue' && next) {
      issuePrimary = Number(next);
      i += 1;
    } else if (a === '--issue-secondary' && next) {
      issueSecondary = Number(next);
      i += 1;
    }
  }
  return { mode, issuePrimary, issueSecondary };
}

export async function runSmoke(options?: { argv?: string[] }) {
  ensureGhTokenFromGithubToken();
  const args = parseArgs(options?.argv || process.argv.slice(2));
  if (!process.env.GH_TOKEN && !process.env.GITHUB_TOKEN) {
    console.error('[smoke] GH_TOKEN/GITHUB_TOKEN missing');
    return { exitCode: 1 };
  }
  console.log('[smoke] GH_TOKEN present (value not printed)');
  console.log(`[smoke] mode=${args.mode}`);

  const gh = createGhCliIssueTransport();
  const evidence: Record<string, unknown> = {
    mode: args.mode,
    mutationsInvoked: false,
    scheduleEnabled: false,
    token: 'GITHUB_TOKEN→GH_TOKEN',
  };

  if (args.mode === 'cleanup') {
    for (const n of [args.issuePrimary, args.issueSecondary]) {
      try {
        await gh.commentOnIssue({
          number: n,
          body: 'Cleanup close after Phase A+ Actions smoke validation. Schedule remains DISABLED.',
        });
        await gh.closeIssue({ number: n });
        evidence[`closed_${n}`] = true;
        console.log(`[smoke] closed #${n}`);
      } catch (err) {
        evidence[`closed_${n}`] = false;
        evidence[`close_error_${n}`] =
          err instanceof Error ? err.message : 'unknown';
        console.warn(
          `[smoke] close #${n} failed: ${
            err instanceof Error ? err.message : 'unknown'
          }`
        );
      }
    }
    console.log(JSON.stringify(evidence, null, 2));
    return { exitCode: 0, evidence };
  }

  const identity = 'season-readiness/2026/w14/phase_a_plus_notify_smoke/FAIL';
  const fingerprint = 'phase_a_plus_notify_smoke|notify_smoke|FAIL|14|2026';

  try {
    await gh.commentOnIssue({
      number: args.issuePrimary,
      body: [
        '🔁 Actions GITHUB_TOKEN smoke: dedupe/update comment',
        identityMarker(identity),
        fingerprintMarker(fingerprint),
        `Assignee target: @${DEFAULT_OPS_ASSIGNEE}`,
        'Schedule remains DISABLED. No football-data mutations.',
      ].join('\n'),
    });
    evidence.comment = true;
    console.log(`[smoke] commented on #${args.issuePrimary}`);
  } catch (err) {
    evidence.comment = false;
    evidence.commentError = err instanceof Error ? err.message : 'unknown';
  }

  if (gh.assignIssue) {
    const a = await gh.assignIssue({
      number: args.issuePrimary,
      assignee: DEFAULT_OPS_ASSIGNEE,
    });
    evidence.assign = a;
    console.log(`[smoke] assign #${args.issuePrimary}: ${JSON.stringify(a)}`);
  }

  if (gh.addLabels) {
    const labels = await gh.addLabels({
      number: args.issuePrimary,
      labels: [OPS_ISSUE_LABEL, OPS_ACK_LABEL],
    });
    evidence.labels = labels;
    console.log(`[smoke] labels: ${JSON.stringify(labels)}`);
    if (!labels.ok) {
      evidence.labelCreateInstructions = {
        oneTimeAdminLabels: [
          OPS_ISSUE_LABEL,
          OPS_ACK_LABEL,
          OPS_HISTORICAL_GAP_LABEL,
        ],
        how: `GitHub → Issues → Labels → New label. Exact names: ${OPS_ISSUE_LABEL}, ${OPS_ACK_LABEL}, ${OPS_HISTORICAL_GAP_LABEL}`,
      };
    }
  }

  try {
    await gh.commentOnIssue({
      number: args.issuePrimary,
      body: `ACK smoke via Actions token (${OPS_ACK_LABEL}). Historical gaps use ${OPS_HISTORICAL_GAP_LABEL}.`,
    });
    evidence.ackComment = true;
  } catch (err) {
    evidence.ackComment = false;
    evidence.ackError = err instanceof Error ? err.message : 'unknown';
  }

  try {
    await gh.commentOnIssue({
      number: args.issuePrimary,
      body: '✅ Recovery smoke: closing operational smoke issue via GITHUB_TOKEN.',
    });
    await gh.closeIssue({ number: args.issuePrimary });
    evidence.recoveryClosePrimary = true;
    console.log(`[smoke] recovery-closed #${args.issuePrimary}`);
  } catch (err) {
    evidence.recoveryClosePrimary = false;
    evidence.recoveryError = err instanceof Error ? err.message : 'unknown';
  }

  try {
    await gh.commentOnIssue({
      number: args.issueSecondary,
      body: 'Cleanup after Actions smoke validation.',
    });
    await gh.closeIssue({ number: args.issueSecondary });
    evidence.cleanupSecondary = true;
  } catch (err) {
    evidence.cleanupSecondary = false;
    evidence.cleanupError = err instanceof Error ? err.message : 'unknown';
  }

  console.log(JSON.stringify(evidence, null, 2));
  const hardFail =
    evidence.comment === false && evidence.recoveryClosePrimary === false;
  return { exitCode: hardFail ? 1 : 0, evidence };
}

if (require.main === module) {
  runSmoke()
    .then((r) => process.exit(r.exitCode))
    .catch((err) => {
      console.error(
        `[smoke] fatal: ${err instanceof Error ? err.message : 'unknown'}`
      );
      process.exit(1);
    });
}
