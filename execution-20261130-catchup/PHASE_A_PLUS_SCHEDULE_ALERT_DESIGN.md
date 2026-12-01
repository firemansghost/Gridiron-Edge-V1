# Phase A+ — Scheduling / alerting design (NO enablement)

**Status:** design complete for independent ACCEPT. **Do not** add `schedule:`, Slack auto-posts that imply write authority, or auto-COMMIT without a **separate** independent ACCEPT of an enablement PR.

**Timezone for all operator clocks:** America/Chicago (CST/CDT). Cron examples below use UTC approximations — confirm DST before enablement.

## Goals
1. Loud detection of the Nov 30 stall class (stale active-week, missing scores/stats, ungraded bets, missed Stage C/D, green no-ops) without mutating production.
2. Separate **notification delivery** from **write authority** (Phase B playbook remains human-gated PREVIEW→ACCEPT→COMMIT).
3. Fail open to `UNVERIFIED` when evidence is missing — never invent closings/grades/markets.
4. Low-noise: actionable FAIL/MISSED/critical UNVERIFIED only; suppress expected pre-window WARN noise.

## Cadence (proposed)

| Trigger | When (America/Chicago) | Purpose |
|---|---|---|
| **Monday weekly** | Mon 09:00 CT in-season | Full readiness gate after weekend closeout debt window |
| **Daily championship** | Daily 08:00 CT during weeks with Fri–Sat slate (e.g. W14) | Catch overnight score/grade/market drift |
| **Pre-kickoff pulse** | T−90m relative to earliest active-week kickoff (optional second workflow or same job with `as_of=now`) | Confirm markets + Stage C readiness before window |
| **Post-kickoff pulse** | T+score-grace (e.g. T+6h) for that day’s earliest kickoff | Score grace → FAIL transition visibility |
| **Manual** | Always available | Operator / agent catchup |

**Enablement rule:** keep `workflow_dispatch` only until enablement ACCEPT. Then add `schedule:` in a dedicated PR.

## Inputs
- `season=2026`
- wall-clock `asOf` (`asOfSource=wall_clock`) unless operator forces `--as-of`
- optional `expected_main_sha` = current `main` tip
- automation reports: download last N T-30 automation artifacts into checkout **or** accept UNVERIFIED green-noop

## Alert classes

| Loudest / finding class | Notify? | Channel (proposed) | Notes |
|---|---|---|---|
| **FAIL** | Yes — page | Slack `#ops` + optional GitHub issue | Human triage; Phase B PREVIEW only |
| **MISSED** (Stage C/D) | Yes — page | Slack `#ops` | Never auto-backfill / invent closings |
| **Critical UNVERIFIED** | Yes — soft page | Slack `#ops` thread | e.g. green_noop unverified while active_week_stale unknown + missing automation artifacts for >24h; ratings receipt missing across 2 Monday runs |
| **WARN** | Digest | Slack daily/weekly digest | e.g. official_card_gap, pre-deadline market age (should be quiet after harden) |
| **UNVERIFIED** (routine) | Digest only | Weekly digest | sha_mismatch without expected SHA; green_noop when active week healthy |
| **PASS** | No | — | Heartbeat covers liveness |

### Critical UNVERIFIED definition (explicit)
Treat as critical only when **both**:
1. Finding status is `UNVERIFIED`, and
2. Absence of evidence blocks a safety claim that would otherwise be FAIL (examples: cannot load automation reports while active week appears stale from inventory; lifecycle receipt missing **and** heuristic also inconclusive for ≥1 completed final week).

Routine UNVERIFIED (SHA list-only, healthy-week green_noop) is **not** critical.

## Deduping / escalation / recovery

| Concern | Design |
|---|---|
| **Dedupe** | Fingerprint = `(finding.id, check, status, activeWeek, season)` within rolling 24h. Same fingerprint → update thread, do not new-page. |
| **Escalation** | FAIL/MISSED open >12h without human ACK → escalate to Bobby (DM or secondary channel). Second escalation at 36h. |
| **Recovery** | Next audit that clears fingerprint posts ✅ recovery reply on same thread and closes GitHub issue if opened. |
| **Flap guard** | Require 2 consecutive FAIL/MISSED samples (e.g. Monday + optional mid-week) before GitHub issue create for WARN-promoted items; FAIL/MISSED page on first sample. |

## Heartbeat / missing-run
- Expected: at least one successful audit workflow conclusion per Monday window (and per championship daily window once enabled).
- **Missing-run detector** (separate tiny scheduled checker or external monitor): if no `audit-season-readiness-2026-manual` (or future scheduled name) success in expected window + 2h slack → alert “readiness audit missing-run”.
- Heartbeat message (optional, low frequency): Monday PASS-only runs may post a single ✅ heartbeat to `#ops-heartbeats` (not `#ops`) so silence ≠ death.

## Season-end / postseason
- After last regular-season / championship slate completes and active week advances past final prospective week with no futures: pause daily cadence; keep Monday until bowl policy decided.
- Bowl / postseason: re-authorize schedule with explicit weeks allowlist — do not assume W15+ clocks match regular T-30 playbook.
- Season-end closeout: one final manual audit + archive artifacts under `execution-*/` before disabling schedules.

## Notification delivery (explicit)
1. **Producer:** GitHub Actions step after audit artifact upload — reads summary JSON `loudest` + finding ids (no secrets in logs).
2. **Transport options (pick in enablement PR):**
   - Slack Incoming Webhook or Slack Bot token scoped to `#ops` / `#ops-heartbeats` only
   - Optional GitHub Issue create via `issues: write` on a dedicated workflow identity
3. **Payload:** season, asOf (UTC + America/Chicago label), activeWeek, loudest, top FAIL/MISSED ids, artifact URL, run URL, `mutationsInvoked=false` assertion.
4. **Non-delivery:** if Slack fails, workflow stays green for the audit itself (detection succeeded); notification failure is a separate WARN annotation / missing-run class — never retry into a write job.

## Workflow change (future enablement PR only)
```yaml
# NOT enabled in repo today — illustration only
on:
  workflow_dispatch: ...
  # schedule:
  #   - cron: '0 15 * * 1'   # Mon 09:00 CT ≈ 15:00 UTC (CST)
  #   - cron: '0 14 * * *'   # daily 08:00 CT championship — gated by env/flag
```

Enable schedule only after:
1. Hardened audit validated on production (post-#297 manual run)
2. Independent ACCEPT of **this design** (design-only)
3. Separate independent ACCEPT of an **enablement** PR that adds `schedule:` + notification delivery
4. Alert routing smoke-tested without write paths

## Secrets / least privilege
- Continue `DIRECT_URL` SELECT-only application boundary
- Prefer DB role with SELECT grants if/when credential rotation is authorized (out of scope here)
- No CFBD/Odds keys on this workflow
- Notification secrets separate from production write secrets

## Non-goals
- Auto-advance active-week JSON
- Auto-grade / auto-close Stage D
- Treating green T-30 success as readiness proof without this audit
- Merging enablement into the harden PR
