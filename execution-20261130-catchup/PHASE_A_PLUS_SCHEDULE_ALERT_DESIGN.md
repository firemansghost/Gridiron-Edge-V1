# Phase A+ — Scheduling / alerting design (NO enablement)

**Status:** design only. **Do not** add `schedule:` to the readiness workflow, Slack auto-posts, or auto-COMMIT without a separate independent ACCEPT.

## Goals
1. Loud weekly (or daily in-season) detection of the Nov 30 stall class without mutating production.
2. Separate human notification from write authority.
3. Fail open to UNVERIFIED when evidence is missing — never invent closings/grades.

## Proposed cadence (America/Chicago)
| Job | Cadence | Mode |
|---|---|---|
| Season readiness audit | Mon 09:00 CT in-season; optional daily 08:00 CT during championship weeks | `workflow_dispatch` first; schedule only after ACCEPT |
| Optional mid-week pulse | Thu 12:00 CT when active week has Fri–Sat kickoffs | same workflow, read-only |

## Inputs
- `season=2026`
- wall-clock `asOf` (honesty: `wall_clock`)
- optional `expected_main_sha` = current `main` tip (operator or bot-resolved)
- automation reports: download last N T-30 automation artifacts into workspace **or** keep UNVERIFIED

## Alerting (separate from merge/COMMIT)
| Loudest | Suggested alert |
|---|---|
| FAIL | Slack #ops + GitHub issue (human triage) |
| MISSED | Slack #ops (Stage C/D miss) — never auto-backfill |
| WARN | Slack thread / digest |
| UNVERIFIED | silent or weekly digest only |
| PASS | no page |

**Never:** auto-COMMIT scores/stats/grades/shadows/ratings from an alert. Phase B playbook lists exact PREVIEW commands per finding.

## Workflow change (future PR after ACCEPT)
```yaml
# NOT in this PR — illustration only
on:
  workflow_dispatch: ...
  # schedule:
  #   - cron: '0 15 * * 1'  # Mon 09:00 CT ≈ 15:00 UTC (CST) — confirm DST
```
Enable schedule only after:
1. Hardened audit validated on production (manual run)
2. Independent ACCEPT of schedule enable PR
3. Alert routing smoke-tested without write paths

## Secrets / least privilege
- Continue `DIRECT_URL` SELECT-only application boundary
- Prefer DB role with SELECT grants if/when credential rotation is authorized (out of scope here)
- No CFBD/Odds keys on this workflow

## Non-goals
- Auto-advance active-week JSON
- Auto-grade / auto-close Stage D
- Treating green T-30 success as readiness proof without this audit
