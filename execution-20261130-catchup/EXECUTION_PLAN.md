# EXECUTION PLAN — 2026-11-30 Catchup

**Authority:** `/cursor/stores/self/internal/gridiron-nov30-catchup-brief.md`  
**Hard gates:** Fresh PREVIEW → independent acceptance → guarded COMMIT → post-write verify. Never self-accept. No `sources/` edits. No W10 integrity reopen. No retrospective official/shadow manufacture.

## Hard blockers before any production write

| Blocker | Owner action | Unblocks |
|---|---|---|
| GitHub `workflow_dispatch` 403 for this agent | Bobby: grant Actions write to the agent token **or** manually dispatch PREVIEW runs and share run IDs | All Phase 1–5 PREVIEWs/COMMITs + read-only inventory audit |
| Supabase MCP `Unrecognized client_id` | Bobby: fix MCP OAuth client **or** provide alternate SELECT-only path (dispatch `audit-2026-schedule-inventory.yml`, or bind read-only DB URL to agent env without pasting secrets in chat) | Fresh inventory vs baseline |
| Vercel team scope | Bobby: approve `authorize_team_access` consent for `team_JO2ZAvYecko8whYCDiV7CVsX` | Prod deployment SHA re-verify |
| Independent reviewer | Coordinator: assign a separate reviewer agent for each COMMIT | Production COMMITs |

## Priority sequence (do not reorder)

### Phase 0 — Refresh (this receipt) — IN PROGRESS / PARTIAL

- [x] Repo/branch/SHA reconcile  
- [x] Active-week + T-30 consumer confirm stuck at 10  
- [x] Workflow COMMIT/PREVIEW trail reconcile  
- [ ] Fresh SELECT inventory (blocked)  
- [ ] Fresh Vercel prod fingerprint (blocked on team approve)  
- Deliverables: `CURRENT_STATE_AUDIT.md`, this plan  

### Phase 1 — Next slate (FIRST ops priority) — HELD on dispatch

1. Dispatch `write-cfbd-schedules-2026-manual.yml`  
   - season `2026`, week `14`, mode `PREVIEW`, confirmation blank  
2. Reconcile CFBD week 14 vs championship calendar (earliest kickoff ~**2026-12-04 17:00–18:00 America/Chicago**).  
3. Independent review of PREVIEW artifact (`writeSafe`, create/update counts, blockers, kickoff range).  
4. If accepted and non-empty/complete: COMMIT with `WRITE_2026_WEEK_14_SCHEDULES` (or exact week if PREVIEW proves different).  
5. Update `NEXT_SLATE_READINESS.md`.  

**Do not COMMIT** empty, incomplete, or misclassified weeks.

### Phase 2 — Week 12 closeout — HELD

Order: scores → stats → grade. Confirmations:

- `WRITE_2026_WEEK_12_SCORES`  
- `WRITE_2026_WEEK_12_TEAM_GAME_STATS`  
- `GRADE_2026_WEEK_12_OFFICIAL`  

**Precondition dispute:** Nov 17 W12 card PREVIEW showed `existingOfficial=0` / 113 *planned*. Before grading, SELECT must prove whether 113 bets exist. If bets never COMMITed, **do not invent retrospective card**; closeout may be scores/stats only + evidence-gap note.

Preserve any original bet IDs/prices/timestamps if they exist.

### Phase 3 — Week 13 closeout — HELD

- Scores `WRITE_2026_WEEK_13_SCORES`  
- Stats `WRITE_2026_WEEK_13_TEAM_GAME_STATS`  
- **No** official card; **no** retrospective research captures  
- First need schedule presence proof (baseline 65 games unverified in recent schedule trail)

### Phase 4 — Core V1 ratings through week 13 — HELD

- Workflow: `write-core-v1-lifecycle-ratings.yml`  
- Target: `completed_through_week: 13` after W12/W13 scores+stats verified  
- COMMIT confirm: `WRITE_2026_CORE_V1_THROUGH_WEEK_13`  
- Note: last COMMIT was **through week 10** only; W11 PREVIEW existed but was not COMMITed  

### Phase 5 — Restore prospective ops — AFTER slate + ratings prerequisites

Only for games **not yet kicked off**:

1. Live odds PREVIEW/COMMIT for active prospective week  
2. Official Core card PREVIEW/COMMIT (`official_flat_100` only unless contracts authorize more)  
3. Shadow captures per merged allowlist — **W10 Core-only disposition does not authorize Elo/roster**  
4. Active-week JSON bump (week 10 → prospective week) via PR + independent acceptance  

### Phase 6 — Prospective evidence gap — SAFE NOW (read-only)

Classify W10–W13 genuine prospective vs missing vs retrospective using workflow trail + artifacts. No DB mutation. → `PROSPECTIVE_EVIDENCE_GAP_AUDIT.md`

### Phase 7 — Recurrence prevention — SAFE NOW (read-only)

Root cause: active-week config frozen at 10 since 2026-11-03 while clocks keep ticking. Propose weekly readiness/closeout audit (read-only first). → `OPERATIONS_RECURRENCE_PREVENTION.md`

## Parallel safe work while writes are held

1. Finish evidence-gap + recurrence-prevention docs from artifacts.  
2. Prepare PREVIEW input matrix (exact workflow file, inputs, expected confirmation strings).  
3. Wire independent reviewer assignment with coordinator.  
4. After Bobby unblocks dispatch: run Phase 1 PREVIEW immediately; hold COMMIT for independent acceptance.  
5. Copy user-facing summaries to Project store `docs/execution-20261130-catchup/`.

## Confirmation cheat-sheet (COMMIT only after independent acceptance)

| Action | Confirmation |
|---|---|
| W14 schedules | `WRITE_2026_WEEK_14_SCHEDULES` |
| W12 scores | `WRITE_2026_WEEK_12_SCORES` |
| W12 team game stats | `WRITE_2026_WEEK_12_TEAM_GAME_STATS` |
| W12 grade official | `GRADE_2026_WEEK_12_OFFICIAL` |
| W13 scores | `WRITE_2026_WEEK_13_SCORES` |
| W13 team game stats | `WRITE_2026_WEEK_13_TEAM_GAME_STATS` |
| Ratings through 13 | `WRITE_2026_CORE_V1_THROUGH_WEEK_13` |

## Vercel expectation for this docs branch

Changed paths under `execution-20261130-catchup/**` and optionally `docs/**` — if only those + `.cursor` bookkeeping: treat as **docs/receipts**. Prefer keeping receipts under `execution-20261130-catchup/` (not in the Initial Gridiron Edge safe-skip allowlist as currently written).  

**Vercel expected: BUILD** until/unless path is proven non-runtime and allowlist updated via separate review — fail open to BUILD per deployment hygiene. Runtime code not intentionally changed in Phase 0 docs commit.
