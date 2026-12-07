/**
 * 2C-2J-6B — Pure helpers for guarded 2026 CFBD score PREVIEW/COMMIT.
 * Finals-only Game.homeScore / Game.awayScore / Game.status updates.
 */

import {
  MAX_REGULAR_SEASON_WEEK,
  assertProviderWeeksMatch,
  buildCfbdWeekGamesUrl,
  buildGameId,
  collectProviderTeamNames,
  isFbsMatchup,
  redactSecretLike,
  resolveAllTeams,
  type CfbdProviderGame,
  type TeamLookup,
  type TeamResolutionResult,
} from '../src/preseason/cfbd-schedule-ingest';
import {
  loadOrientationReconciliationContractFromRepoRoot,
  projectScoreOrientation,
  validateExistingCanonicalGame,
  type OrientationApplyDiagnostic,
  type OrientationReconciliationContract,
  type OrientationReconciliationEntry,
} from './cfbd-provider-orientation-reconciliation-v1';

export const SCORES_SEASON = 2026;
export const WEEK1_GAME_COUNT = 51;
export const PHASE = '2C-2J-6B';

export type ScoreMode = 'PREVIEW' | 'COMMIT';

export type ScoreAction =
  | 'pending'
  | 'update_to_final'
  | 'finalize_existing_scores'
  | 'already_final_same'
  | 'conflict'
  | 'missing_db'
  | 'db_only'
  | 'invalid_provider_scores'
  | 'invalid_db_final'
  | 'identity_mismatch'
  | 'unexpected_status';

export const ALLOWED_DB_STATUSES = new Set([
  'scheduled',
  'in_progress',
  'final',
]);

export const CFBD_SCORES_FETCH_TIMEOUT_MS = 20_000;

export interface ScoreCliArgs {
  season: number;
  week: number;
  mode: ScoreMode;
  confirmation: string;
  reportPath?: string;
}

export interface DbScoreGameRow {
  id: string;
  season: number;
  week: number;
  homeTeamId: string;
  awayTeamId: string;
  status: string;
  homeScore: number | null;
  awayScore: number | null;
  /** Required for incident orientation canonical metadata checks. */
  date: Date | string;
  venue: string | null;
  neutralSite: boolean | null;
}

export interface NormalizedScoreGame {
  gameId: string;
  season: number;
  week: number;
  homeTeamId: string;
  awayTeamId: string;
  homeTeamName: string;
  awayTeamName: string;
  completed: boolean;
  /** Scores oriented to canonical Game.homeTeamId / awayTeamId (mutation fields). */
  homePoints: number | null;
  awayPoints: number | null;
  /** Raw CFBD provider orientation retained for audit; never copied into DB as-is when remapped. */
  rawProviderHomeTeamId?: string;
  rawProviderAwayTeamId?: string;
  rawProviderHomePoints?: number | null;
  rawProviderAwayPoints?: number | null;
  orientationReconciliation?: OrientationApplyDiagnostic;
}

export interface PlannedScoreRow {
  gameId: string;
  awayTeam: string;
  homeTeam: string;
  providerCompleted: boolean;
  /** Raw provider away/home points (provider orientation). */
  providerAwayScore: number | null;
  providerHomeScore: number | null;
  dbStatus: string | null;
  dbAwayScore: number | null;
  dbHomeScore: number | null;
  action: ScoreAction;
  plannedHomeScore?: number;
  plannedAwayScore?: number;
  plannedStatus?: 'final';
  orientationReconciliation?: OrientationApplyDiagnostic;
}

export interface ScorePlan {
  phase: typeof PHASE;
  season: number;
  week: number;
  mode: ScoreMode;
  generatedAt: string;
  providerCalls: number;
  providerHttpStatus: number | null;
  writeSafe: boolean;
  confirmationValid: boolean;
  expectedConfirmation: string;
  blockers: string[];
  counts: {
    providerRows: number;
    providerFbsGames: number;
    dbGames: number;
    completedProviderGames: number;
    incompleteProviderGames: number;
    plannedUpdates: number;
    alreadyFinalSame: number;
    scoreConflicts: number;
    missingDbGames: number;
    dbOnlyGames: number;
    unresolvedTeams: number;
    duplicateGames: number;
    orientationReconciled: number;
  };
  orientationReconciliation: OrientationApplyDiagnostic[];
  games: PlannedScoreRow[];
  plannedMutations: Array<{
    gameId: string;
    homeScore: number;
    awayScore: number;
    status: 'final';
  }>;
}

export interface ScoreExecutionState {
  mode: ScoreMode;
  commitAttempted: boolean;
  transactionStarted: boolean;
  gameMutationsInvoked: boolean;
  /** Persisted Game updates after a successful transaction; null on rollback. */
  gameUpdateCount: number | null;
  /** Attempted tx.game.update() calls (including those rolled back). */
  gameMutationAttempts: number | null;
  commitSucceeded: boolean;
  postWriteVerificationSucceeded: boolean | null;
  error: string | null;
  providerCalls: number;
}

export interface ScorePostWriteVerification {
  ok: boolean;
  reasons: string[];
  dbGamesAfter: number;
  completedVerified: number;
}

export function expectedScoreConfirmation(week: number): string {
  return `WRITE_2026_WEEK_${week}_SCORES`;
}

export function parseScoreCliArgs(argv: string[]): {
  ok: boolean;
  args: ScoreCliArgs | null;
  errors: string[];
} {
  const errors: string[] = [];
  let season: number | null = null;
  let week: number | null = null;
  let mode: ScoreMode = 'PREVIEW';
  let confirmation = '';
  let reportPath: string | undefined;
  const known = new Set([
    '--season',
    '--week',
    '--mode',
    '--confirm',
    '--confirmation',
    '--report',
  ]);

  const takeValue = (flag: string, idx: number): string | null => {
    const next = argv[idx + 1];
    if (next === undefined || next.startsWith('-')) {
      errors.push(`missing value for ${flag}`);
      return null;
    }
    return next;
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (known.has(a)) {
      const v = takeValue(a, i);
      if (v === null) continue;
      i += 1;
      if (a === '--season') season = Number(v);
      else if (a === '--week') {
        if (/current/i.test(v) || /[.,]/.test(v) || /-/.test(v)) {
          errors.push(
            'week must be a single positive integer (no current/ranges)'
          );
        } else {
          week = Number(v);
        }
      } else if (a === '--mode') {
        const m = String(v).toUpperCase();
        if (m !== 'PREVIEW' && m !== 'COMMIT') {
          errors.push('mode must be PREVIEW or COMMIT');
        } else mode = m as ScoreMode;
      } else if (a === '--confirm' || a === '--confirmation') {
        confirmation = v;
      } else if (a === '--report') {
        reportPath = v;
      }
      continue;
    }
    if (a.startsWith('-')) {
      errors.push(`unknown argument: ${a}`);
      continue;
    }
    errors.push(`unexpected positional argument: ${a}`);
  }

  if (season !== SCORES_SEASON) {
    errors.push(`season must equal ${SCORES_SEASON}`);
  }
  if (
    week == null ||
    !Number.isInteger(week) ||
    week < 1 ||
    week > MAX_REGULAR_SEASON_WEEK
  ) {
    errors.push(
      `week must be an integer 1..${MAX_REGULAR_SEASON_WEEK} (week 0 rejected)`
    );
  }

  const expected = week != null ? expectedScoreConfirmation(week) : '';
  if (mode === 'COMMIT' && confirmation !== expected) {
    errors.push(`COMMIT requires confirmation=${expected}`);
  }

  if (errors.length || season == null || week == null) {
    return { ok: false, args: null, errors };
  }

  return {
    ok: true,
    args: { season, week, mode, confirmation, reportPath },
    errors: [],
  };
}

export function isFiniteNonNegInt(v: unknown): v is number {
  return (
    typeof v === 'number' &&
    Number.isFinite(v) &&
    Number.isInteger(v) &&
    v >= 0
  );
}

export async function fetchCfbdScoresWeek(options: {
  season: number;
  week: number;
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<{ games: CfbdProviderGame[]; httpStatus: number; providerCalls: 1 }> {
  if (!options.apiKey || !String(options.apiKey).trim()) {
    throw new Error('CFBD_API_KEY is missing or empty');
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? CFBD_SCORES_FETCH_TIMEOUT_MS;
  const url = buildCfbdWeekGamesUrl(
    options.season,
    options.week,
    options.baseUrl
  );
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetchImpl(url, {
      headers: {
        Authorization: `Bearer ${options.apiKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    const msg = err instanceof Error ? err.message : String(err);
    if (name === 'AbortError' || /aborted/i.test(msg)) {
      throw new Error(
        redactSecretLike(`CFBD games request timed out after ${timeoutMs}ms`)
      );
    }
    throw new Error(
      redactSecretLike(`CFBD games fetch failed: ${msg}`)
    );
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    throw new Error(`CFBD games HTTP ${res.status}`);
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new Error('CFBD games response was not valid JSON');
  }
  if (!Array.isArray(body)) {
    throw new Error('CFBD games response was not an array');
  }
  return {
    games: body as CfbdProviderGame[],
    httpStatus: res.status,
    providerCalls: 1,
  };
}

export async function normalizeProviderScoreGames(options: {
  season: number;
  week: number;
  providerGames: CfbdProviderGame[];
  teamLookup: TeamLookup;
  aliases: Map<string, string>;
  orientationContract?: OrientationReconciliationContract;
}): Promise<{
  normalized: NormalizedScoreGame[];
  blockers: string[];
  unresolvedTeams: number;
  duplicateGames: number;
  resolutions: Map<string, TeamResolutionResult>;
  orientationReconciliation: OrientationApplyDiagnostic[];
}> {
  const blockers: string[] = [];
  const orientationDiagnostics: OrientationApplyDiagnostic[] = [];
  const weekIssues = assertProviderWeeksMatch(
    options.providerGames,
    options.week
  );
  for (const issue of weekIssues) blockers.push(issue.message);

  // Provider season must match requested season before any canonical IDs are built.
  for (const g of options.providerGames) {
    if (
      g.season === null ||
      g.season === undefined ||
      !Number.isInteger(g.season)
    ) {
      blockers.push(
        `provider row missing/invalid season (got ${String(g.season)})`
      );
    } else if (g.season !== options.season) {
      blockers.push(
        `provider season mismatch: expected ${options.season} got ${g.season}`
      );
    }
  }

  const seasonOkRows = options.providerGames.filter(
    (g) => Number.isInteger(g.season) && g.season === options.season
  );
  const fbs = seasonOkRows.filter(isFbsMatchup);
  if (options.providerGames.length === 0) {
    blockers.push('provider returned zero games');
  }

  const names = collectProviderTeamNames(fbs);
  const resolutions = await resolveAllTeams(
    names,
    options.teamLookup,
    options.aliases
  );

  let unresolvedTeams = 0;
  for (const r of Array.from(resolutions.values())) {
    if (
      !r.resolvedId ||
      (r.kind !== 'exact_canonical' && r.kind !== 'alias')
    ) {
      unresolvedTeams += 1;
      blockers.push(
        `unresolved team "${r.providerName}" (${r.kind}${r.detail ? `: ${r.detail}` : ''})`
      );
    }
  }

  let orientationContract = options.orientationContract;
  if (!orientationContract) {
    try {
      orientationContract = loadOrientationReconciliationContractFromRepoRoot();
    } catch (err) {
      blockers.push(
        `orientation reconciliation contract load failed: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
      orientationContract = {
        capability: 'cfbd_provider_orientation_reconciliation_v1',
        version: 1,
        authority: 'version_controlled_incident_mapping',
        productionAuthorization: 'incident_only',
        entries: [],
      };
    }
  }

  const normalized: NormalizedScoreGame[] = [];
  const seenIds = new Set<string>();
  let duplicateGames = 0;

  for (const g of fbs) {
    const homeRes = resolutions.get(g.homeTeam);
    const awayRes = resolutions.get(g.awayTeam);
    if (!homeRes?.resolvedId || !awayRes?.resolvedId) continue;

    const completed = Boolean(g.completed);
    let rawHomePoints: number | null =
      g.homePoints === null || g.homePoints === undefined
        ? null
        : Number(g.homePoints);
    let rawAwayPoints: number | null =
      g.awayPoints === null || g.awayPoints === undefined
        ? null
        : Number(g.awayPoints);

    const providerBuiltGameId = buildGameId(
      options.season,
      options.week,
      awayRes.resolvedId,
      homeRes.resolvedId
    );

    if (completed) {
      if (!isFiniteNonNegInt(rawHomePoints) || !isFiniteNonNegInt(rawAwayPoints)) {
        blockers.push(
          `completed provider game ${providerBuiltGameId} has invalid scores home=${String(g.homePoints)} away=${String(g.awayPoints)}`
        );
        rawHomePoints = null;
        rawAwayPoints = null;
      }
    }

    const providerHomePoints =
      completed && isFiniteNonNegInt(rawHomePoints) ? rawHomePoints : null;
    const providerAwayPoints =
      completed && isFiniteNonNegInt(rawAwayPoints) ? rawAwayPoints : null;

    let gameId = providerBuiltGameId;
    let homeTeamId = homeRes.resolvedId;
    let awayTeamId = awayRes.resolvedId;
    let homePoints = providerHomePoints;
    let awayPoints = providerAwayPoints;
    let orientation: OrientationApplyDiagnostic | undefined;

    const projected = projectScoreOrientation({
      contract: orientationContract,
      season: options.season,
      week: options.week,
      providerGame: g,
      providerHomeTeamId: homeRes.resolvedId,
      providerAwayTeamId: awayRes.resolvedId,
      providerHomePoints,
      providerAwayPoints,
    });

    if (projected.kind === 'blocked') {
      // Fail closed: never fall through to ordinary flipped ingestion.
      blockers.push(...projected.reasons);
      continue;
    }

    if (projected.kind === 'projected') {
      orientation = projected.projection.diagnostic;
      orientationDiagnostics.push(projected.projection.diagnostic);
      gameId = projected.projection.gameId;
      homeTeamId = projected.projection.homeTeamId;
      awayTeamId = projected.projection.awayTeamId;
      // Canonical DB fields come from team-identity mapping — never a direct
      // copy of provider homePoints/awayPoints when orientation differs.
      homePoints = projected.projection.homePoints;
      awayPoints = projected.projection.awayPoints;
      if (
        completed &&
        (!isFiniteNonNegInt(homePoints) || !isFiniteNonNegInt(awayPoints))
      ) {
        blockers.push(
          `orientation mapping ${projected.projection.diagnostic.mappingId} produced invalid canonical scores for ${gameId}`
        );
        continue;
      }
    }

    if (seenIds.has(gameId)) {
      duplicateGames += 1;
      blockers.push(`duplicate canonical gameId ${gameId}`);
      continue;
    }
    seenIds.add(gameId);

    normalized.push({
      gameId,
      season: options.season,
      week: options.week,
      homeTeamId,
      awayTeamId,
      homeTeamName: g.homeTeam,
      awayTeamName: g.awayTeam,
      completed,
      homePoints,
      awayPoints,
      rawProviderHomeTeamId: homeRes.resolvedId,
      rawProviderAwayTeamId: awayRes.resolvedId,
      rawProviderHomePoints: providerHomePoints,
      rawProviderAwayPoints: providerAwayPoints,
      orientationReconciliation: orientation,
    });
  }

  return {
    normalized,
    blockers,
    unresolvedTeams,
    duplicateGames,
    resolutions,
    orientationReconciliation: orientationDiagnostics,
  };
}

function orientationEntryByMappingId(
  contract: OrientationReconciliationContract | undefined,
  mappingId: string
): OrientationReconciliationEntry | null {
  if (!contract) return null;
  return contract.entries.find((e) => e.id === mappingId) ?? null;
}

function scoreBelongsToTeam(options: {
  teamId: string;
  providerHomeTeamId: string | undefined;
  providerAwayTeamId: string | undefined;
  providerHomePoints: number | null | undefined;
  providerAwayPoints: number | null | undefined;
  candidatePoints: number;
}): boolean {
  if (
    options.providerHomeTeamId === options.teamId &&
    options.providerHomePoints === options.candidatePoints
  ) {
    return true;
  }
  if (
    options.providerAwayTeamId === options.teamId &&
    options.providerAwayPoints === options.candidatePoints
  ) {
    return true;
  }
  return false;
}

export function planScoreUpdates(options: {
  season: number;
  week: number;
  mode: ScoreMode;
  confirmation: string;
  normalized: NormalizedScoreGame[];
  dbGames: DbScoreGameRow[];
  providerRows: number;
  providerHttpStatus: number | null;
  providerCalls: number;
  unresolvedTeams: number;
  duplicateGames: number;
  extraBlockers?: string[];
  generatedAt?: string;
  orientationContract?: OrientationReconciliationContract;
}): ScorePlan {
  const blockers = [...(options.extraBlockers ?? [])];
  const expectedConfirmation = expectedScoreConfirmation(options.week);
  const confirmationValid =
    options.mode === 'PREVIEW' ||
    options.confirmation === expectedConfirmation;

  if (options.mode === 'COMMIT' && !confirmationValid) {
    blockers.push(`COMMIT requires confirmation=${expectedConfirmation}`);
  }

  let orientationContract = options.orientationContract;
  if (
    !orientationContract &&
    options.normalized.some((n) => n.orientationReconciliation)
  ) {
    try {
      orientationContract = loadOrientationReconciliationContractFromRepoRoot();
    } catch (err) {
      blockers.push(
        `orientation reconciliation contract load failed during score plan: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  }

  const dbById = new Map(options.dbGames.map((g) => [g.id, g]));
  const providerIds = new Set(options.normalized.map((g) => g.gameId));
  const dbIds = new Set(options.dbGames.map((g) => g.id));

  if (options.week === 1) {
    if (options.normalized.length !== WEEK1_GAME_COUNT) {
      blockers.push(
        `Week1 requires exactly ${WEEK1_GAME_COUNT} provider FBS games (got ${options.normalized.length})`
      );
    }
    if (options.dbGames.length !== WEEK1_GAME_COUNT) {
      blockers.push(
        `Week1 requires exactly ${WEEK1_GAME_COUNT} DB games (got ${options.dbGames.length})`
      );
    }
  }

  let missingDbGames = 0;
  let dbOnlyGames = 0;
  for (const id of Array.from(providerIds)) {
    if (!dbIds.has(id)) {
      missingDbGames += 1;
      blockers.push(`provider game missing from DB: ${id}`);
    }
  }
  for (const id of Array.from(dbIds)) {
    if (!providerIds.has(id)) {
      dbOnlyGames += 1;
      blockers.push(`DB game missing from provider FBS set: ${id}`);
    }
  }

  const games: PlannedScoreRow[] = [];
  const plannedMutations: ScorePlan['plannedMutations'] = [];
  let completedProviderGames = 0;
  let incompleteProviderGames = 0;
  let alreadyFinalSame = 0;
  let scoreConflicts = 0;

  const orientationReconciliation = options.normalized
    .map((n) => n.orientationReconciliation)
    .filter((d): d is OrientationApplyDiagnostic => Boolean(d));

  for (const n of options.normalized) {
    const db = dbById.get(n.gameId) ?? null;
    const row: PlannedScoreRow = {
      gameId: n.gameId,
      awayTeam: n.awayTeamName,
      homeTeam: n.homeTeamName,
      providerCompleted: n.completed,
      // Audit retains raw provider orientation scores when present.
      providerAwayScore:
        n.rawProviderAwayPoints !== undefined
          ? n.rawProviderAwayPoints
          : n.awayPoints,
      providerHomeScore:
        n.rawProviderHomePoints !== undefined
          ? n.rawProviderHomePoints
          : n.homePoints,
      dbStatus: db?.status ?? null,
      dbAwayScore: db?.awayScore ?? null,
      dbHomeScore: db?.homeScore ?? null,
      action: 'pending',
      orientationReconciliation: n.orientationReconciliation,
    };

    if (!db) {
      row.action = 'missing_db';
      games.push(row);
      continue;
    }

    if (
      db.homeTeamId !== n.homeTeamId ||
      db.awayTeamId !== n.awayTeamId ||
      db.season !== options.season ||
      db.week !== options.week
    ) {
      row.action = 'identity_mismatch';
      blockers.push(
        `canonical identity mismatch for ${n.gameId}: db home/away/season/week=` +
          `${db.homeTeamId}/${db.awayTeamId}/${db.season}/${db.week} ` +
          `expected ${n.homeTeamId}/${n.awayTeamId}/${options.season}/${options.week}`
      );
      games.push(row);
      continue;
    }

    const orient = n.orientationReconciliation;
    if (orient) {
      if (n.gameId !== orient.canonicalGameId) {
        row.action = 'identity_mismatch';
        blockers.push(
          `orientation mapping ${orient.mappingId} gameId ${n.gameId} != canonical ${orient.canonicalGameId}`
        );
        games.push(row);
        continue;
      }
      if (
        n.homeTeamId !== orient.canonicalHomeTeamId ||
        n.awayTeamId !== orient.canonicalAwayTeamId ||
        db.homeTeamId !== orient.canonicalHomeTeamId ||
        db.awayTeamId !== orient.canonicalAwayTeamId
      ) {
        row.action = 'identity_mismatch';
        blockers.push(
          `orientation mapping ${orient.mappingId} identity drift on ${n.gameId}`
        );
        games.push(row);
        continue;
      }
      if (orient.applied && n.gameId === orient.providerBuiltGameId) {
        row.action = 'identity_mismatch';
        blockers.push(
          `orientation mapping ${orient.mappingId} refused to mutate flipped provider id ${orient.providerBuiltGameId}`
        );
        games.push(row);
        continue;
      }

      const entry = orientationEntryByMappingId(
        orientationContract,
        orient.mappingId
      );
      if (!entry) {
        row.action = 'identity_mismatch';
        blockers.push(
          `orientation mapping ${orient.mappingId} missing from contract during score plan`
        );
        games.push(row);
        continue;
      }
      const metaBlockers = validateExistingCanonicalGame(entry, {
        id: db.id,
        homeTeamId: db.homeTeamId,
        awayTeamId: db.awayTeamId,
        season: db.season,
        week: db.week,
        date: db.date,
        venue: db.venue,
        neutralSite: db.neutralSite,
      });
      if (metaBlockers.length) {
        row.action = 'identity_mismatch';
        blockers.push(...metaBlockers);
        games.push(row);
        continue;
      }

      if (
        n.completed &&
        isFiniteNonNegInt(n.homePoints) &&
        isFiniteNonNegInt(n.awayPoints)
      ) {
        const homeAssoc = scoreBelongsToTeam({
          teamId: orient.canonicalHomeTeamId,
          providerHomeTeamId: n.rawProviderHomeTeamId,
          providerAwayTeamId: n.rawProviderAwayTeamId,
          providerHomePoints: n.rawProviderHomePoints,
          providerAwayPoints: n.rawProviderAwayPoints,
          candidatePoints: n.homePoints,
        });
        const awayAssoc = scoreBelongsToTeam({
          teamId: orient.canonicalAwayTeamId,
          providerHomeTeamId: n.rawProviderHomeTeamId,
          providerAwayTeamId: n.rawProviderAwayTeamId,
          providerHomePoints: n.rawProviderHomePoints,
          providerAwayPoints: n.rawProviderAwayPoints,
          candidatePoints: n.awayPoints,
        });
        if (!homeAssoc || !awayAssoc) {
          row.action = 'identity_mismatch';
          blockers.push(
            `orientation mapping ${orient.mappingId} refused score-to-team association failure on ${n.gameId}`
          );
          games.push(row);
          continue;
        }
      }
    }

    const status = String(db.status || '').toLowerCase();
    if (!ALLOWED_DB_STATUSES.has(status)) {
      row.action = 'unexpected_status';
      blockers.push(
        `unexpected DB status for ${n.gameId}: ${String(db.status)}`
      );
      games.push(row);
      continue;
    }

    if (!n.completed) {
      incompleteProviderGames += 1;
      row.action = 'pending';
      games.push(row);
      continue;
    }

    completedProviderGames += 1;
    if (!isFiniteNonNegInt(n.homePoints) || !isFiniteNonNegInt(n.awayPoints)) {
      row.action = 'invalid_provider_scores';
      blockers.push(
        `completed provider game ${n.gameId} has invalid scores`
      );
      scoreConflicts += 1;
      games.push(row);
      continue;
    }

    const dbHome = db.homeScore;
    const dbAway = db.awayScore;

    if (status === 'final') {
      if (dbHome === null || dbHome === undefined || dbAway === null || dbAway === undefined) {
        row.action = 'invalid_db_final';
        blockers.push(
          `DB final game ${n.gameId} has null score(s) home=${String(dbHome)} away=${String(dbAway)}`
        );
        scoreConflicts += 1;
        games.push(row);
        continue;
      }
      if (Number(dbHome) === n.homePoints && Number(dbAway) === n.awayPoints) {
        row.action = 'already_final_same';
        alreadyFinalSame += 1;
        games.push(row);
        continue;
      }
      row.action = 'conflict';
      blockers.push(
        `final score conflict ${n.gameId}: db=${dbHome}-${dbAway} provider=${n.homePoints}-${n.awayPoints}`
      );
      scoreConflicts += 1;
      games.push(row);
      continue;
    }

    // Only scheduled / in_progress remain writable non-final states.
    if (status !== 'scheduled' && status !== 'in_progress') {
      row.action = 'unexpected_status';
      blockers.push(
        `unexpected DB status for ${n.gameId}: ${String(db.status)}`
      );
      games.push(row);
      continue;
    }

    if (dbHome !== null && dbHome !== undefined && dbAway !== null && dbAway !== undefined) {
      if (Number(dbHome) === n.homePoints && Number(dbAway) === n.awayPoints) {
        row.action = 'finalize_existing_scores';
        row.plannedHomeScore = n.homePoints;
        row.plannedAwayScore = n.awayPoints;
        row.plannedStatus = 'final';
        plannedMutations.push({
          gameId: n.gameId,
          homeScore: n.homePoints,
          awayScore: n.awayPoints,
          status: 'final',
        });
        games.push(row);
        continue;
      }
      row.action = 'conflict';
      blockers.push(
        `non-final score conflict ${n.gameId}: db=${dbHome}-${dbAway} provider=${n.homePoints}-${n.awayPoints}`
      );
      scoreConflicts += 1;
      games.push(row);
      continue;
    }

    // null scores → write finals
    if (
      (dbHome !== null && dbHome !== undefined) ||
      (dbAway !== null && dbAway !== undefined)
    ) {
      // partial score present
      row.action = 'conflict';
      blockers.push(
        `partial existing scores conflict ${n.gameId}: db=${String(dbHome)}-${String(dbAway)}`
      );
      scoreConflicts += 1;
      games.push(row);
      continue;
    }

    row.action = 'update_to_final';
    row.plannedHomeScore = n.homePoints;
    row.plannedAwayScore = n.awayPoints;
    row.plannedStatus = 'final';
    plannedMutations.push({
      gameId: n.gameId,
      homeScore: n.homePoints,
      awayScore: n.awayPoints,
      status: 'final',
    });
    games.push(row);
  }

  // db-only already counted as blockers; still list them for report
  for (const db of options.dbGames) {
    if (!providerIds.has(db.id)) {
      games.push({
        gameId: db.id,
        awayTeam: db.awayTeamId,
        homeTeam: db.homeTeamId,
        providerCompleted: false,
        providerAwayScore: null,
        providerHomeScore: null,
        dbStatus: db.status,
        dbAwayScore: db.awayScore,
        dbHomeScore: db.homeScore,
        action: 'db_only',
      });
    }
  }

  const writeSafe = blockers.length === 0;

  return {
    phase: PHASE,
    season: options.season,
    week: options.week,
    mode: options.mode,
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    providerCalls: options.providerCalls,
    providerHttpStatus: options.providerHttpStatus,
    writeSafe,
    confirmationValid,
    expectedConfirmation,
    blockers,
    counts: {
      providerRows: options.providerRows,
      providerFbsGames: options.normalized.length,
      dbGames: options.dbGames.length,
      completedProviderGames,
      incompleteProviderGames,
      plannedUpdates: plannedMutations.length,
      alreadyFinalSame,
      scoreConflicts,
      missingDbGames,
      dbOnlyGames,
      unresolvedTeams: options.unresolvedTeams,
      duplicateGames: options.duplicateGames,
      orientationReconciled: orientationReconciliation.filter((d) => d.applied)
        .length,
    },
    orientationReconciliation,
    games,
    plannedMutations,
  };
}

export function commitEligible(plan: ScorePlan): boolean {
  return (
    plan.mode === 'COMMIT' &&
    plan.writeSafe &&
    plan.confirmationValid
  );
}

export function buildPreviewExecution(providerCalls: number): ScoreExecutionState {
  return {
    mode: 'PREVIEW',
    commitAttempted: false,
    transactionStarted: false,
    gameMutationsInvoked: false,
    gameUpdateCount: null,
    gameMutationAttempts: null,
    commitSucceeded: false,
    postWriteVerificationSucceeded: null,
    error: null,
    providerCalls,
  };
}

export function buildTransactionalIdempotentScoreExecution(
  providerCalls: number
): ScoreExecutionState {
  return {
    mode: 'COMMIT',
    commitAttempted: true,
    transactionStarted: true,
    gameMutationsInvoked: false,
    gameUpdateCount: 0,
    gameMutationAttempts: 0,
    commitSucceeded: true,
    postWriteVerificationSucceeded: true,
    error: null,
    providerCalls,
  };
}

export function buildSuccessfulScoreCommitExecution(options: {
  providerCalls: number;
  gameUpdateCount: number;
  postWriteVerificationSucceeded: boolean;
  error?: string | null;
}): ScoreExecutionState {
  return {
    mode: 'COMMIT',
    commitAttempted: true,
    transactionStarted: true,
    gameMutationsInvoked: options.gameUpdateCount > 0,
    gameUpdateCount: options.gameUpdateCount,
    gameMutationAttempts: options.gameUpdateCount,
    commitSucceeded: true,
    postWriteVerificationSucceeded: options.postWriteVerificationSucceeded,
    error: options.error ?? null,
    providerCalls: options.providerCalls,
  };
}

/**
 * Rollback audit contract:
 * - `gameUpdateCount` = null (persisted rows unknown / not committed; never report a false 0)
 * - `gameMutationAttempts` = attempted `tx.game.update()` calls before rollback
 * - `gameMutationsInvoked` = gameMutationAttempts > 0
 * - `postWriteVerificationSucceeded` = null (no success verification on rollback)
 */
export function buildRolledBackScoreExecution(options: {
  providerCalls: number;
  gameMutationAttempts: number;
  error: string;
}): ScoreExecutionState {
  const attempts = options.gameMutationAttempts;
  return {
    mode: 'COMMIT',
    commitAttempted: true,
    transactionStarted: true,
    gameMutationsInvoked: attempts > 0,
    gameUpdateCount: null,
    gameMutationAttempts: attempts,
    commitSucceeded: false,
    postWriteVerificationSucceeded: null,
    error: options.error,
    providerCalls: options.providerCalls,
  };
}

export function buildFailedScoreCommitExecution(options: {
  providerCalls: number;
  error: string;
}): ScoreExecutionState {
  return {
    mode: 'COMMIT',
    commitAttempted: true,
    transactionStarted: false,
    gameMutationsInvoked: false,
    gameUpdateCount: null,
    gameMutationAttempts: null,
    commitSucceeded: false,
    postWriteVerificationSucceeded: null,
    error: options.error,
    providerCalls: options.providerCalls,
  };
}

/**
 * Authoritative score COMMIT inside a transaction callback.
 * Re-reads DB, re-plans against the normalized provider snapshot, updates only planned rows.
 */
export async function executeAtomicScoreCommitWithNormalized(options: {
  plan: ScorePlan;
  normalized: NormalizedScoreGame[];
  reReadDbGames: () => Promise<DbScoreGameRow[]>;
  updateGameScores: (row: {
    gameId: string;
    homeScore: number;
    awayScore: number;
    status: 'final';
  }) => Promise<void>;
}): Promise<{
  updateCount: number;
  beforeDb: DbScoreGameRow[];
  rePlan: ScorePlan;
}> {
  const beforeDb = await options.reReadDbGames();
  const rePlan = planScoreUpdates({
    season: options.plan.season,
    week: options.plan.week,
    mode: 'COMMIT',
    confirmation: options.plan.expectedConfirmation,
    normalized: options.normalized,
    dbGames: beforeDb,
    providerRows: options.plan.counts.providerRows,
    providerHttpStatus: options.plan.providerHttpStatus,
    providerCalls: options.plan.providerCalls,
    unresolvedTeams: options.plan.counts.unresolvedTeams,
    duplicateGames: options.plan.counts.duplicateGames,
  });

  // Fail closed before any mutation callback: oriented rows must still validate
  // canonical Game date/venue/neutralSite on the txn re-read snapshot.
  if (!rePlan.writeSafe) {
    throw new Error(
      `transaction aborted: score safety failed: ${rePlan.blockers.join('; ')}`
    );
  }

  for (const m of rePlan.plannedMutations) {
    const n = options.normalized.find((row) => row.gameId === m.gameId);
    const orient = n?.orientationReconciliation;
    if (orient?.applied && m.gameId === orient.providerBuiltGameId) {
      throw new Error(
        `transaction aborted: orientation mapping ${orient.mappingId} refused mutate of flipped provider id ${orient.providerBuiltGameId}`
      );
    }
    if (
      orient &&
      (m.homeScore !== (n?.homePoints ?? null) ||
        m.awayScore !== (n?.awayPoints ?? null) ||
        m.gameId !== orient.canonicalGameId)
    ) {
      throw new Error(
        `transaction aborted: orientation mapping ${orient.mappingId} mutation identity mismatch on ${m.gameId}`
      );
    }
    if (
      orient &&
      n &&
      isFiniteNonNegInt(m.homeScore) &&
      isFiniteNonNegInt(m.awayScore)
    ) {
      const homeAssoc = scoreBelongsToTeam({
        teamId: orient.canonicalHomeTeamId,
        providerHomeTeamId: n.rawProviderHomeTeamId,
        providerAwayTeamId: n.rawProviderAwayTeamId,
        providerHomePoints: n.rawProviderHomePoints,
        providerAwayPoints: n.rawProviderAwayPoints,
        candidatePoints: m.homeScore,
      });
      const awayAssoc = scoreBelongsToTeam({
        teamId: orient.canonicalAwayTeamId,
        providerHomeTeamId: n.rawProviderHomeTeamId,
        providerAwayTeamId: n.rawProviderAwayTeamId,
        providerHomePoints: n.rawProviderHomePoints,
        providerAwayPoints: n.rawProviderAwayPoints,
        candidatePoints: m.awayScore,
      });
      if (!homeAssoc || !awayAssoc) {
        throw new Error(
          `transaction aborted: orientation mapping ${orient.mappingId} refused score-to-team association failure on ${m.gameId}`
        );
      }
    }
    await options.updateGameScores(m);
  }
  return {
    updateCount: rePlan.plannedMutations.length,
    beforeDb,
    rePlan,
  };
}

/**
 * Compare authoritative before/after DB state after COMMIT.
 * Incomplete provider games must not change status/scores (do not finalize if not
 * already final; do not unfinalize if already final). Completed games keep exact
 * final-score checks. All rows: count, ID set, and home/away FKs must be unchanged.
 */
export function verifyScorePostWrite(options: {
  normalized: NormalizedScoreGame[];
  dbGamesBefore: DbScoreGameRow[];
  dbGamesAfter: DbScoreGameRow[];
}): ScorePostWriteVerification {
  const reasons: string[] = [];
  const beforeById = new Map(options.dbGamesBefore.map((g) => [g.id, g]));
  const afterById = new Map(options.dbGamesAfter.map((g) => [g.id, g]));

  if (options.dbGamesAfter.length !== options.dbGamesBefore.length) {
    reasons.push(
      `db game count changed: before=${options.dbGamesBefore.length} after=${options.dbGamesAfter.length}`
    );
  }

  for (const id of Array.from(beforeById.keys())) {
    if (!afterById.has(id)) {
      reasons.push(`db ID set changed: missing after write: ${id}`);
    }
  }
  for (const id of Array.from(afterById.keys())) {
    if (!beforeById.has(id)) {
      reasons.push(`db ID set changed: unexpected after write: ${id}`);
    }
  }

  for (const before of options.dbGamesBefore) {
    const after = afterById.get(before.id);
    if (!after) continue;
    if (after.homeTeamId !== before.homeTeamId) {
      reasons.push(
        `homeTeamId changed for ${before.id}: ${before.homeTeamId} → ${after.homeTeamId}`
      );
    }
    if (after.awayTeamId !== before.awayTeamId) {
      reasons.push(
        `awayTeamId changed for ${before.id}: ${before.awayTeamId} → ${after.awayTeamId}`
      );
    }
  }

  let completedVerified = 0;
  for (const n of options.normalized) {
    const before = beforeById.get(n.gameId);
    const after = afterById.get(n.gameId);
    if (!after) {
      reasons.push(`missing DB game after write: ${n.gameId}`);
      continue;
    }

    if (!n.completed) {
      if (before) {
        const statusChanged = String(after.status) !== String(before.status);
        const homeChanged = after.homeScore !== before.homeScore;
        const awayChanged = after.awayScore !== before.awayScore;
        if (statusChanged || homeChanged || awayChanged) {
          const wasFinal = String(before.status).toLowerCase() === 'final';
          const isFinal = String(after.status).toLowerCase() === 'final';
          if (!wasFinal && isFinal) {
            reasons.push(`incomplete provider game was finalized: ${n.gameId}`);
          } else if (wasFinal && !isFinal) {
            reasons.push(
              `already-final incomplete provider game was unfinalized: ${n.gameId}`
            );
          } else {
            reasons.push(
              `incomplete provider game fields mutated: ${n.gameId}`
            );
          }
        }
      }
      continue;
    }

    completedVerified += 1;
    if (String(after.status).toLowerCase() !== 'final') {
      reasons.push(`completed game not final: ${n.gameId}`);
    }
    if (
      Number(after.homeScore) !== n.homePoints ||
      Number(after.awayScore) !== n.awayPoints
    ) {
      reasons.push(
        `score mismatch ${n.gameId}: db=${after.homeScore}-${after.awayScore} provider=${n.homePoints}-${n.awayPoints}`
      );
    }
    const orient = n.orientationReconciliation;
    if (orient) {
      if (
        after.homeTeamId !== orient.canonicalHomeTeamId ||
        after.awayTeamId !== orient.canonicalAwayTeamId ||
        n.gameId !== orient.canonicalGameId
      ) {
        reasons.push(
          `orientation post-write identity failure ${n.gameId}: expected ${orient.canonicalAwayTeamId}@${orient.canonicalHomeTeamId}`
        );
      }
      if (
        isFiniteNonNegInt(Number(after.homeScore)) &&
        isFiniteNonNegInt(Number(after.awayScore))
      ) {
        const homeAssoc = scoreBelongsToTeam({
          teamId: orient.canonicalHomeTeamId,
          providerHomeTeamId: n.rawProviderHomeTeamId,
          providerAwayTeamId: n.rawProviderAwayTeamId,
          providerHomePoints: n.rawProviderHomePoints,
          providerAwayPoints: n.rawProviderAwayPoints,
          candidatePoints: Number(after.homeScore),
        });
        const awayAssoc = scoreBelongsToTeam({
          teamId: orient.canonicalAwayTeamId,
          providerHomeTeamId: n.rawProviderHomeTeamId,
          providerAwayTeamId: n.rawProviderAwayTeamId,
          providerHomePoints: n.rawProviderHomePoints,
          providerAwayPoints: n.rawProviderAwayPoints,
          candidatePoints: Number(after.awayScore),
        });
        if (!homeAssoc || !awayAssoc) {
          reasons.push(
            `orientation post-write score-to-team association failure on ${n.gameId}`
          );
        }
      }
      // Canonical metadata must remain stable across the write.
      if (
        before &&
        (String(after.date) !== String(before.date) ||
          after.venue !== before.venue ||
          after.neutralSite !== before.neutralSite)
      ) {
        reasons.push(
          `orientation post-write canonical metadata mutated on ${n.gameId}`
        );
      }

      // Re-run schedule canonical metadata validator against post-write DB row.
      try {
        const contract =
          loadOrientationReconciliationContractFromRepoRoot();
        const entry = orientationEntryByMappingId(contract, orient.mappingId);
        if (entry) {
          const metaBlockers = validateExistingCanonicalGame(entry, {
            id: after.id,
            homeTeamId: after.homeTeamId,
            awayTeamId: after.awayTeamId,
            season: after.season,
            week: after.week,
            date: after.date,
            venue: after.venue,
            neutralSite: after.neutralSite,
          });
          for (const b of metaBlockers) {
            reasons.push(`orientation post-write metadata: ${b}`);
          }
        }
      } catch (err) {
        reasons.push(
          `orientation post-write contract load failed: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }
    }
  }

  return {
    ok: reasons.length === 0,
    reasons,
    dbGamesAfter: options.dbGamesAfter.length,
    completedVerified,
  };
}

export function finalizeScoreReport(options: {
  plan: ScorePlan;
  execution: ScoreExecutionState;
  verification: ScorePostWriteVerification | null;
  meta?: Record<string, unknown>;
}): Record<string, unknown> {
  return {
    phase: PHASE,
    season: options.plan.season,
    week: options.plan.week,
    mode: options.plan.mode,
    generatedAt: options.plan.generatedAt,
    providerCalls: options.execution.providerCalls,
    providerHttpStatus: options.plan.providerHttpStatus,
    writeSafe: options.plan.writeSafe,
    blockers: options.plan.blockers,
    counts: options.plan.counts,
    games: options.plan.games,
    plannedMutations: options.plan.plannedMutations,
    execution: options.execution,
    verification: options.verification,
    meta: {
      venuesCalled: false,
      grading: false,
      odds: false,
      ratings: false,
      betWrites: false,
      marketLineWrites: false,
      ...(options.meta ?? {}),
    },
  };
}

export function resolvePreviewExitCode(writeSafe: boolean): 0 | 1 {
  return writeSafe ? 0 : 1;
}
