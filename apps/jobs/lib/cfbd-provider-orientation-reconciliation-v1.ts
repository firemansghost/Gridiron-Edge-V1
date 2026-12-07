/**
 * CFBD provider orientation reconciliation (incident-only, v1).
 *
 * When CFBD flips home/away on an already-committed canonical Game while keeping
 * the same provider event id, authorized contract entries may rewrite schedule /
 * score identity onto the preserved canonical away-home gameId and map scores by
 * team identity.
 *
 * Fail-closed: partial/inconsistent evidence that touches a contract entry MUST
 * block (never fall through to ordinary flipped ingestion).
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  buildGameId,
  parseKickoffExplicit,
  type NormalizedScheduleGame as IngestNormalizedScheduleGame,
  type TeamResolutionResult as IngestTeamResolutionResult,
  type CfbdProviderGame as IngestCfbdProviderGame,
} from '../src/preseason/cfbd-schedule-ingest';

export const ORIENTATION_RECONCILIATION_CAPABILITY =
  'cfbd_provider_orientation_reconciliation_v1' as const;

export const ORIENTATION_RECONCILIATION_CONTRACT_RELATIVE_PATH =
  'research/cfbd/CFBD_PROVIDER_ORIENTATION_RECONCILIATION_V1.json';

export type OrientationSnapshot = {
  homeTeamId: string;
  awayTeamId: string;
  evidenceRunId?: number;
  providerHomePoints?: number | null;
  providerAwayPoints?: number | null;
  canonicalHomeScore?: number | null;
  canonicalAwayScore?: number | null;
  evidenceNote?: string;
};

export type OrientationReconciliationEntry = {
  id: string;
  provider: 'cfbd';
  season: number;
  week: number;
  seasonType: string;
  providerEventId: number;
  canonicalGameId: string;
  canonicalAwayTeamId: string;
  canonicalHomeTeamId: string;
  kickoffUtc: string;
  venue: string;
  neutralSite: boolean;
  originalProviderOrientation: OrientationSnapshot;
  observedFlippedProviderOrientation: OrientationSnapshot;
  notes?: string;
};

export type OrientationReconciliationContract = {
  capability: typeof ORIENTATION_RECONCILIATION_CAPABILITY;
  version: 1;
  authority: string;
  productionAuthorization: 'incident_only';
  description?: string;
  incidentAuthorization?: Record<string, unknown>;
  entries: OrientationReconciliationEntry[];
};

export type CfbdProviderGame = IngestCfbdProviderGame & {
  season_type?: string | null;
  start_date?: string | null;
  neutral_site?: boolean | null;
};

export type TeamResolutionResult = IngestTeamResolutionResult;

export type NormalizedScheduleGame = IngestNormalizedScheduleGame;

export type ExistingCanonicalGameRow = {
  id: string;
  homeTeamId: string;
  awayTeamId: string;
  season: number;
  week: number;
  date: Date | string;
  venue: string | null;
  city?: string | null;
  neutralSite: boolean | null;
};

export type OrientationApplyDiagnostic = {
  mappingId: string;
  providerEventId: number;
  providerBuiltGameId: string;
  canonicalGameId: string;
  rawProviderHomeTeamId: string;
  rawProviderAwayTeamId: string;
  rawProviderHomePoints: number | null;
  rawProviderAwayPoints: number | null;
  canonicalHomeTeamId: string;
  canonicalAwayTeamId: string;
  canonicalHomePoints: number | null;
  canonicalAwayPoints: number | null;
  applied: boolean;
  reason: string;
};

export type ScheduleOrientationReconcileResult<
  T extends Pick<
    NormalizedScheduleGame,
    'id' | 'homeTeamId' | 'awayTeamId'
  > = NormalizedScheduleGame,
> = {
  normalized: T[];
  diagnostics: OrientationApplyDiagnostic[];
  blockers: string[];
};

export type ScoreOrientationProjection = {
  gameId: string;
  homeTeamId: string;
  awayTeamId: string;
  homePoints: number | null;
  awayPoints: number | null;
  rawProviderHomeTeamId: string;
  rawProviderAwayTeamId: string;
  rawProviderHomePoints: number | null;
  rawProviderAwayPoints: number | null;
  diagnostic: OrientationApplyDiagnostic;
};

export type OrientationClassifyResult =
  | { kind: 'none' }
  | {
      kind: 'apply' | 'already_canonical';
      entry: OrientationReconciliationEntry;
      reasons: string[];
    }
  | {
      kind: 'blocked';
      entry: OrientationReconciliationEntry | null;
      reasons: string[];
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const t = value.trim();
  return t.length ? t : null;
}

function asInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return null;
}

function asBool(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  return null;
}

function parseSnapshot(raw: unknown): OrientationSnapshot {
  if (!isRecord(raw)) {
    throw new Error('orientation snapshot must be an object');
  }
  const homeTeamId = asString(raw.homeTeamId);
  const awayTeamId = asString(raw.awayTeamId);
  if (!homeTeamId || !awayTeamId) {
    throw new Error('orientation snapshot requires homeTeamId and awayTeamId');
  }
  if (homeTeamId === awayTeamId) {
    throw new Error('orientation snapshot home/away team ids must differ');
  }
  return {
    homeTeamId,
    awayTeamId,
    evidenceRunId: asInt(raw.evidenceRunId) ?? undefined,
    providerHomePoints:
      typeof raw.providerHomePoints === 'number' ? raw.providerHomePoints : null,
    providerAwayPoints:
      typeof raw.providerAwayPoints === 'number' ? raw.providerAwayPoints : null,
    canonicalHomeScore:
      typeof raw.canonicalHomeScore === 'number' ? raw.canonicalHomeScore : null,
    canonicalAwayScore:
      typeof raw.canonicalAwayScore === 'number' ? raw.canonicalAwayScore : null,
    evidenceNote: asString(raw.evidenceNote) ?? undefined,
  };
}

function teamSetKey(a: string, b: string): string {
  return [a, b].sort().join('|');
}

function providerSeasonType(game: CfbdProviderGame): string | null {
  const raw = game.seasonType ?? game.season_type ?? null;
  if (raw == null || typeof raw !== 'string') return null;
  const t = raw.trim().toLowerCase();
  return t.length ? t : null;
}

function providerNeutralSite(game: CfbdProviderGame): boolean | null {
  if (typeof game.neutralSite === 'boolean') return game.neutralSite;
  if (typeof game.neutral_site === 'boolean') return game.neutral_site;
  return null;
}

function providerEventId(game: CfbdProviderGame): number | null {
  const id = game.id;
  if (id === null || id === undefined || !Number.isInteger(id)) return null;
  return id;
}

function finiteScore(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) return null;
  return n;
}

function utcIsoFromDate(value: Date | string): string | null {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export function parseOrientationReconciliationContract(
  raw: unknown
): { ok: true; contract: OrientationReconciliationContract } | { ok: false; reasons: string[] } {
  const reasons: string[] = [];
  if (!isRecord(raw)) {
    return { ok: false, reasons: ['contract root must be an object'] };
  }
  if (raw.capability !== ORIENTATION_RECONCILIATION_CAPABILITY) {
    reasons.push(`capability must equal ${ORIENTATION_RECONCILIATION_CAPABILITY}`);
  }
  if (raw.version !== 1) {
    reasons.push('version must equal 1');
  }
  if (raw.productionAuthorization !== 'incident_only') {
    reasons.push('productionAuthorization must equal incident_only');
  }
  if (!Array.isArray(raw.entries)) {
    reasons.push('entries must be an array');
    return { ok: false, reasons };
  }

  const entries: OrientationReconciliationEntry[] = [];
  const seenIds = new Set<string>();
  const seenEvents = new Set<string>();
  const seenCanonical = new Set<string>();

  for (const item of raw.entries) {
    if (!isRecord(item)) {
      reasons.push('entry must be an object');
      continue;
    }
    const id = asString(item.id);
    const provider = asString(item.provider);
    const season = asInt(item.season);
    const week = asInt(item.week);
    const seasonType = asString(item.seasonType)?.toLowerCase() ?? null;
    const providerEventId = asInt(item.providerEventId);
    const canonicalGameId = asString(item.canonicalGameId);
    const canonicalAwayTeamId = asString(item.canonicalAwayTeamId);
    const canonicalHomeTeamId = asString(item.canonicalHomeTeamId);
    const kickoffUtcRaw = asString(item.kickoffUtc);
    const venue = asString(item.venue);
    const neutralSite = asBool(item.neutralSite);

    if (
      !id ||
      provider !== 'cfbd' ||
      season === null ||
      week === null ||
      !seasonType ||
      providerEventId === null ||
      !canonicalGameId ||
      !canonicalAwayTeamId ||
      !canonicalHomeTeamId ||
      !kickoffUtcRaw ||
      !venue ||
      neutralSite === null
    ) {
      reasons.push(
        `entry missing required fields (id/provider/season/week/seasonType/providerEventId/canonical*/kickoffUtc/venue/neutralSite) (${String(id ?? 'unknown')})`
      );
      continue;
    }

    const kickoffParsed = parseKickoffExplicit(kickoffUtcRaw);
    if (kickoffParsed.ok === false) {
      reasons.push(
        `entry ${id} kickoffUtc rejected: ${kickoffParsed.reason} (raw=${kickoffParsed.raw})`
      );
      continue;
    }
    if (kickoffParsed.utcIso !== kickoffUtcRaw) {
      reasons.push(
        `entry ${id} kickoffUtc must be canonical UTC ISO with explicit zone; got ${kickoffUtcRaw} normalized ${kickoffParsed.utcIso}`
      );
      continue;
    }

    if (canonicalAwayTeamId === canonicalHomeTeamId) {
      reasons.push(`entry ${id} has identical home/away team ids`);
      continue;
    }

    let original: OrientationSnapshot;
    let flipped: OrientationSnapshot;
    try {
      original = parseSnapshot(item.originalProviderOrientation);
      flipped = parseSnapshot(item.observedFlippedProviderOrientation);
    } catch (err) {
      reasons.push(
        `entry ${id} snapshot invalid: ${err instanceof Error ? err.message : String(err)}`
      );
      continue;
    }

    if (
      original.homeTeamId !== canonicalHomeTeamId ||
      original.awayTeamId !== canonicalAwayTeamId
    ) {
      reasons.push(
        `entry ${id} originalProviderOrientation must equal canonical home/away`
      );
      continue;
    }
    if (
      teamSetKey(flipped.homeTeamId, flipped.awayTeamId) !==
      teamSetKey(canonicalHomeTeamId, canonicalAwayTeamId)
    ) {
      reasons.push(
        `entry ${id} observedFlippedProviderOrientation team set must equal canonical pair`
      );
      continue;
    }
    if (
      flipped.homeTeamId === original.homeTeamId &&
      flipped.awayTeamId === original.awayTeamId
    ) {
      reasons.push(
        `entry ${id} observedFlippedProviderOrientation must differ from original`
      );
      continue;
    }

    const expectedId = buildGameId(
      season,
      week,
      canonicalAwayTeamId,
      canonicalHomeTeamId
    );
    if (canonicalGameId !== expectedId) {
      reasons.push(
        `entry ${id} canonicalGameId ${canonicalGameId} != buildGameId ${expectedId}`
      );
      continue;
    }
    if (seenIds.has(id)) {
      reasons.push(`duplicate entry id ${id}`);
      continue;
    }
    const eventKey = `${season}:${week}:${providerEventId}`;
    if (seenEvents.has(eventKey)) {
      reasons.push(`duplicate providerEventId mapping ${eventKey}`);
      continue;
    }
    if (seenCanonical.has(canonicalGameId)) {
      reasons.push(`duplicate canonicalGameId mapping ${canonicalGameId}`);
      continue;
    }
    seenIds.add(id);
    seenEvents.add(eventKey);
    seenCanonical.add(canonicalGameId);
    entries.push({
      id,
      provider: 'cfbd',
      season,
      week,
      seasonType,
      providerEventId,
      canonicalGameId,
      canonicalAwayTeamId,
      canonicalHomeTeamId,
      kickoffUtc: kickoffUtcRaw,
      venue,
      neutralSite,
      originalProviderOrientation: original,
      observedFlippedProviderOrientation: flipped,
      notes: asString(item.notes) ?? undefined,
    });
  }

  if (reasons.length) return { ok: false, reasons };
  return {
    ok: true,
    contract: {
      capability: ORIENTATION_RECONCILIATION_CAPABILITY,
      version: 1,
      authority: asString(raw.authority) ?? 'version_controlled_incident_mapping',
      productionAuthorization: 'incident_only',
      description: asString(raw.description) ?? undefined,
      incidentAuthorization: isRecord(raw.incidentAuthorization)
        ? raw.incidentAuthorization
        : undefined,
      entries,
    },
  };
}

export function loadOrientationReconciliationContractFromRepoRoot(
  repoRoot: string = process.cwd()
): OrientationReconciliationContract {
  const filePath = path.join(
    repoRoot,
    ORIENTATION_RECONCILIATION_CONTRACT_RELATIVE_PATH
  );
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
  const parsed = parseOrientationReconciliationContract(raw);
  if (parsed.ok === false) {
    throw new Error(
      `invalid orientation reconciliation contract: ${parsed.reasons.join('; ')}`
    );
  }
  return parsed.contract;
}

function evidenceFailures(options: {
  entry: OrientationReconciliationEntry;
  season: number;
  week: number;
  providerGame: CfbdProviderGame;
  providerHomeTeamId: string;
  providerAwayTeamId: string;
}): string[] {
  const failures: string[] = [];
  const { entry, providerGame } = options;
  const eventId = providerEventId(providerGame);
  const seasonType = providerSeasonType(providerGame);
  const neutral = providerNeutralSite(providerGame);
  const kickoffField = resolveProviderKickoffRaw(providerGame);
  const kickoff = kickoffField.ok
    ? parseKickoffExplicit(kickoffField.raw)
    : ({
        ok: false as const,
        raw: '',
        reason: kickoffField.ok === false ? kickoffField.reason : 'provider kickoff missing',
      });
  const venue = asString(providerGame.venue);

  if (entry.provider !== 'cfbd') {
    failures.push(`provider must be cfbd (entry=${entry.id})`);
  }
  if (options.season !== entry.season || options.week !== entry.week) {
    failures.push(
      `requested season/week ${options.season}/${options.week} != entry ${entry.season}/${entry.week}`
    );
  }
  if (providerGame.season !== entry.season) {
    failures.push(
      `providerGame.season ${String(providerGame.season)} != entry.season ${entry.season}`
    );
  }
  if (providerGame.week !== entry.week) {
    failures.push(
      `providerGame.week ${String(providerGame.week)} != entry.week ${entry.week}`
    );
  }
  if (eventId !== entry.providerEventId) {
    failures.push(
      `providerEventId ${String(eventId)} != entry ${entry.providerEventId}`
    );
  }
  if (!seasonType) {
    failures.push('provider seasonType missing');
  } else if (seasonType !== entry.seasonType) {
    failures.push(
      `provider seasonType ${seasonType} != entry ${entry.seasonType}`
    );
  }
  if (neutral === null) {
    failures.push('provider neutralSite missing');
  } else if (neutral !== entry.neutralSite) {
    failures.push(
      `provider neutralSite ${String(neutral)} != entry ${String(entry.neutralSite)}`
    );
  }
  if (kickoff.ok === false) {
    failures.push(`provider kickoff rejected: ${kickoff.reason}`);
  } else if (kickoff.utcIso !== entry.kickoffUtc) {
    failures.push(
      `provider kickoff ${kickoff.utcIso} != entry ${entry.kickoffUtc}`
    );
  }
  if (!venue) {
    failures.push('provider venue missing');
  } else if (venue !== entry.venue) {
    failures.push(`provider venue "${venue}" != entry "${entry.venue}" (exact identity required)`);
  }
  if (
    teamSetKey(options.providerHomeTeamId, options.providerAwayTeamId) !==
    teamSetKey(entry.canonicalHomeTeamId, entry.canonicalAwayTeamId)
  ) {
    failures.push(
      `provider team pair ${options.providerAwayTeamId}-${options.providerHomeTeamId} != entry pair ${entry.canonicalAwayTeamId}-${entry.canonicalHomeTeamId}`
    );
  }

  const isFlipped =
    options.providerHomeTeamId ===
      entry.observedFlippedProviderOrientation.homeTeamId &&
    options.providerAwayTeamId ===
      entry.observedFlippedProviderOrientation.awayTeamId;
  const isOriginal =
    options.providerHomeTeamId === entry.originalProviderOrientation.homeTeamId &&
    options.providerAwayTeamId === entry.originalProviderOrientation.awayTeamId;
  if (!isFlipped && !isOriginal) {
    failures.push(
      `provider orientation ${options.providerAwayTeamId}-${options.providerHomeTeamId} matches neither original nor observedFlipped for ${entry.id}`
    );
  }

  return failures;
}

function relevantEntries(options: {
  contract: OrientationReconciliationContract;
  season: number;
  week: number;
  providerGame: CfbdProviderGame;
  providerHomeTeamId: string;
  providerAwayTeamId: string;
}): OrientationReconciliationEntry[] {
  const eventId = providerEventId(options.providerGame);
  const teamKey = teamSetKey(
    options.providerHomeTeamId,
    options.providerAwayTeamId
  );
  const out: OrientationReconciliationEntry[] = [];
  const seen = new Set<string>();
  for (const entry of options.contract.entries) {
    if (entry.season !== options.season || entry.week !== options.week) continue;
    const byEvent = eventId !== null && entry.providerEventId === eventId;
    const byTeams =
      teamSetKey(entry.canonicalHomeTeamId, entry.canonicalAwayTeamId) ===
      teamKey;
    if (!byEvent && !byTeams) continue;
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    out.push(entry);
  }
  return out;
}

/**
 * Classify a provider game against the incident contract.
 * - none: ordinary path allowed
 * - apply / already_canonical: full evidence match
 * - blocked: contract-touching evidence that is incomplete/inconsistent (fail closed)
 */
export function classifyProviderOrientation(options: {
  contract: OrientationReconciliationContract;
  season: number;
  week: number;
  providerGame: CfbdProviderGame;
  providerHomeTeamId: string;
  providerAwayTeamId: string;
}): OrientationClassifyResult {
  const relevant = relevantEntries(options);
  if (relevant.length === 0) return { kind: 'none' };
  if (relevant.length > 1) {
    return {
      kind: 'blocked',
      entry: null,
      reasons: [
        `ambiguous/duplicate orientation mappings for provider event ${String(
          providerEventId(options.providerGame)
        )}: ${relevant.map((e) => e.id).join(',')}`,
      ],
    };
  }

  const entry = relevant[0];
  const failures = evidenceFailures({ ...options, entry });
  if (failures.length) {
    return {
      kind: 'blocked',
      entry,
      reasons: failures.map((f) => `orientation mapping ${entry.id}: ${f}`),
    };
  }

  const isOriginal =
    options.providerHomeTeamId === entry.originalProviderOrientation.homeTeamId &&
    options.providerAwayTeamId === entry.originalProviderOrientation.awayTeamId;
  return {
    kind: isOriginal ? 'already_canonical' : 'apply',
    entry,
    reasons: [],
  };
}

/** @deprecated Prefer classifyProviderOrientation — kept for call-site clarity. */
export function findOrientationEntryForProviderGame(options: {
  contract: OrientationReconciliationContract;
  season: number;
  week: number;
  providerGame: CfbdProviderGame;
  providerHomeTeamId: string;
  providerAwayTeamId: string;
}): OrientationReconciliationEntry | null {
  const classified = classifyProviderOrientation(options);
  if (classified.kind === 'apply' || classified.kind === 'already_canonical') {
    return classified.entry;
  }
  if (classified.kind === 'blocked') {
    throw new Error(classified.reasons.join('; '));
  }
  return null;
}

function mapScoresByTeamIdentity(options: {
  providerHomeTeamId: string;
  providerAwayTeamId: string;
  providerHomePoints: number | null;
  providerAwayPoints: number | null;
  canonicalHomeTeamId: string;
  canonicalAwayTeamId: string;
}): { homePoints: number | null; awayPoints: number | null } {
  const byTeam = new Map<string, number | null>([
    [options.providerHomeTeamId, options.providerHomePoints],
    [options.providerAwayTeamId, options.providerAwayPoints],
  ]);
  if (!byTeam.has(options.canonicalHomeTeamId) || !byTeam.has(options.canonicalAwayTeamId)) {
    return { homePoints: null, awayPoints: null };
  }
  return {
    homePoints: byTeam.get(options.canonicalHomeTeamId) ?? null,
    awayPoints: byTeam.get(options.canonicalAwayTeamId) ?? null,
  };
}

/**
 * Resolve provider kickoff raw string. Rejects conflicting startDate/start_date
 * values (never silently prefer one field).
 */
export function resolveProviderKickoffRaw(
  providerGame: CfbdProviderGame
): { ok: true; raw: string } | { ok: false; reason: string } {
  const camel =
    typeof providerGame.startDate === 'string' ? providerGame.startDate.trim() : '';
  const snake =
    typeof providerGame.start_date === 'string'
      ? providerGame.start_date.trim()
      : '';
  const camelPresent = camel.length > 0;
  const snakePresent = snake.length > 0;
  if (camelPresent && snakePresent && camel !== snake) {
    return {
      ok: false,
      reason: `conflicting provider kickoff fields startDate=${camel} start_date=${snake}`,
    };
  }
  if (camelPresent) return { ok: true, raw: camel };
  if (snakePresent) return { ok: true, raw: snake };
  return { ok: false, reason: 'provider kickoff missing' };
}

/**
 * Guard remapped scores by exact team→score association (not mere numerical
 * equality vs provider home/away slots). Equal scores (e.g. 21–21) must still
 * validate by team identity and must not false-positive as double-transpose.
 */
export function assertNoDoubleTranspose(options: {
  entry: OrientationReconciliationEntry;
  applied: boolean;
  providerHomeTeamId: string;
  providerAwayTeamId: string;
  providerHomePoints: number | null;
  providerAwayPoints: number | null;
  canonicalHomePoints: number | null;
  canonicalAwayPoints: number | null;
}): string | null {
  if (
    options.providerHomePoints === null ||
    options.providerAwayPoints === null ||
    options.canonicalHomePoints === null ||
    options.canonicalAwayPoints === null
  ) {
    return null;
  }

  const byTeam = new Map<string, number>([
    [options.providerHomeTeamId, options.providerHomePoints],
    [options.providerAwayTeamId, options.providerAwayPoints],
  ]);
  const expectedHome = byTeam.get(options.entry.canonicalHomeTeamId);
  const expectedAway = byTeam.get(options.entry.canonicalAwayTeamId);
  if (expectedHome === undefined || expectedAway === undefined) {
    return `orientation mapping ${options.entry.id} missing team→score association for canonical pair`;
  }
  if (
    options.canonicalHomePoints !== expectedHome ||
    options.canonicalAwayPoints !== expectedAway
  ) {
    return (
      `orientation mapping ${options.entry.id} score-to-team association mismatch: ` +
      `expected ${options.entry.canonicalAwayTeamId}=${expectedAway} @ ${options.entry.canonicalHomeTeamId}=${expectedHome} ` +
      `got away=${options.canonicalAwayPoints} home=${options.canonicalHomePoints}`
    );
  }

  if (!options.applied) return null;

  // Snapshot contract (when present) must agree with team-identity mapping.
  const snapHome =
    options.entry.observedFlippedProviderOrientation.canonicalHomeScore ?? null;
  const snapAway =
    options.entry.observedFlippedProviderOrientation.canonicalAwayScore ?? null;
  if (
    snapHome !== null &&
    snapAway !== null &&
    options.providerHomeTeamId ===
      options.entry.observedFlippedProviderOrientation.homeTeamId &&
    options.providerAwayTeamId ===
      options.entry.observedFlippedProviderOrientation.awayTeamId &&
    options.providerHomePoints ===
      (options.entry.observedFlippedProviderOrientation.providerHomePoints ??
        null) &&
    options.providerAwayPoints ===
      (options.entry.observedFlippedProviderOrientation.providerAwayPoints ??
        null) &&
    (options.canonicalHomePoints !== snapHome ||
      options.canonicalAwayPoints !== snapAway)
  ) {
    return `orientation mapping ${options.entry.id} score identity mismatch vs contract snapshot: expected home=${snapHome} away=${snapAway} got home=${options.canonicalHomePoints} away=${options.canonicalAwayPoints}`;
  }
  return null;
}

export function projectScoreOrientation(options: {
  contract: OrientationReconciliationContract;
  season: number;
  week: number;
  providerGame: CfbdProviderGame;
  providerHomeTeamId: string;
  providerAwayTeamId: string;
  providerHomePoints: number | null;
  providerAwayPoints: number | null;
}):
  | { kind: 'none' }
  | { kind: 'projected'; projection: ScoreOrientationProjection }
  | { kind: 'blocked'; reasons: string[] } {
  const classified = classifyProviderOrientation({
    contract: options.contract,
    season: options.season,
    week: options.week,
    providerGame: options.providerGame,
    providerHomeTeamId: options.providerHomeTeamId,
    providerAwayTeamId: options.providerAwayTeamId,
  });
  if (classified.kind === 'none') return { kind: 'none' };
  if (classified.kind === 'blocked') {
    return { kind: 'blocked', reasons: classified.reasons };
  }

  const entry = classified.entry;
  const providerBuiltGameId = buildGameId(
    options.season,
    options.week,
    options.providerAwayTeamId,
    options.providerHomeTeamId
  );
  const mapped = mapScoresByTeamIdentity({
    providerHomeTeamId: options.providerHomeTeamId,
    providerAwayTeamId: options.providerAwayTeamId,
    providerHomePoints: options.providerHomePoints,
    providerAwayPoints: options.providerAwayPoints,
    canonicalHomeTeamId: entry.canonicalHomeTeamId,
    canonicalAwayTeamId: entry.canonicalAwayTeamId,
  });

  const alreadyCanonical = classified.kind === 'already_canonical';
  const transposeGuard = assertNoDoubleTranspose({
    entry,
    applied: !alreadyCanonical,
    providerHomeTeamId: options.providerHomeTeamId,
    providerAwayTeamId: options.providerAwayTeamId,
    providerHomePoints: options.providerHomePoints,
    providerAwayPoints: options.providerAwayPoints,
    canonicalHomePoints: mapped.homePoints,
    canonicalAwayPoints: mapped.awayPoints,
  });
  if (transposeGuard) {
    return { kind: 'blocked', reasons: [transposeGuard] };
  }

  const diagnostic: OrientationApplyDiagnostic = {
    mappingId: entry.id,
    providerEventId: entry.providerEventId,
    providerBuiltGameId,
    canonicalGameId: entry.canonicalGameId,
    rawProviderHomeTeamId: options.providerHomeTeamId,
    rawProviderAwayTeamId: options.providerAwayTeamId,
    rawProviderHomePoints: options.providerHomePoints,
    rawProviderAwayPoints: options.providerAwayPoints,
    canonicalHomeTeamId: entry.canonicalHomeTeamId,
    canonicalAwayTeamId: entry.canonicalAwayTeamId,
    canonicalHomePoints: mapped.homePoints,
    canonicalAwayPoints: mapped.awayPoints,
    applied: !alreadyCanonical,
    reason: alreadyCanonical
      ? 'provider_orientation_already_canonical'
      : 'provider_orientation_flipped_to_canonical',
  };

  return {
    kind: 'projected',
    projection: {
      gameId: entry.canonicalGameId,
      homeTeamId: entry.canonicalHomeTeamId,
      awayTeamId: entry.canonicalAwayTeamId,
      homePoints: mapped.homePoints,
      awayPoints: mapped.awayPoints,
      rawProviderHomeTeamId: options.providerHomeTeamId,
      rawProviderAwayTeamId: options.providerAwayTeamId,
      rawProviderHomePoints: options.providerHomePoints,
      rawProviderAwayPoints: options.providerAwayPoints,
      diagnostic,
    },
  };
}

export function validateExistingCanonicalGame(
  entry: OrientationReconciliationEntry,
  existing: ExistingCanonicalGameRow
): string[] {
  const blockers: string[] = [];
  if (
    existing.homeTeamId !== entry.canonicalHomeTeamId ||
    existing.awayTeamId !== entry.canonicalAwayTeamId ||
    existing.season !== entry.season ||
    existing.week !== entry.week
  ) {
    blockers.push(
      `orientation mapping ${entry.id} canonical identity drift on ${entry.canonicalGameId}`
    );
  }
  const existingKickoff = utcIsoFromDate(existing.date);
  if (!existingKickoff) {
    blockers.push(
      `orientation mapping ${entry.id} existing Game.date unparseable on ${entry.canonicalGameId}`
    );
  } else if (existingKickoff !== entry.kickoffUtc) {
    blockers.push(
      `orientation mapping ${entry.id} existing Game.date ${existingKickoff} != entry kickoff ${entry.kickoffUtc}`
    );
  }
  const existingVenue = asString(existing.venue);
  if (!existingVenue) {
    blockers.push(
      `orientation mapping ${entry.id} existing Game.venue missing on ${entry.canonicalGameId}`
    );
  } else if (existingVenue !== entry.venue) {
    blockers.push(
      `orientation mapping ${entry.id} existing Game.venue "${existingVenue}" != entry "${entry.venue}"`
    );
  }
  if (existing.neutralSite === null || existing.neutralSite === undefined) {
    blockers.push(
      `orientation mapping ${entry.id} existing Game.neutralSite missing on ${entry.canonicalGameId}`
    );
  } else if (existing.neutralSite !== entry.neutralSite) {
    blockers.push(
      `orientation mapping ${entry.id} existing Game.neutralSite ${String(existing.neutralSite)} != entry ${String(entry.neutralSite)}`
    );
  }
  return blockers;
}

export function reconcileScheduleOrientation<
  T extends Pick<NormalizedScheduleGame, 'id' | 'homeTeamId' | 'awayTeamId'>,
>(options: {
  contract: OrientationReconciliationContract;
  season: number;
  week: number;
  providerGames: CfbdProviderGame[];
  teamResolutions: Map<string, TeamResolutionResult>;
  normalized: T[];
  existingGameIds: Set<string>;
  existingById: Map<string, ExistingCanonicalGameRow>;
}): ScheduleOrientationReconcileResult<T> {
  const blockers: string[] = [];
  const diagnostics: OrientationApplyDiagnostic[] = [];
  const rewritten = options.normalized.map((g) => ({ ...g }));
  const byProviderBuiltId = new Map(rewritten.map((g) => [g.id, g]));

  for (const providerGame of options.providerGames) {
    const homeRes = options.teamResolutions.get(providerGame.homeTeam);
    const awayRes = options.teamResolutions.get(providerGame.awayTeam);
    if (!homeRes?.resolvedId || !awayRes?.resolvedId) continue;

    const classified = classifyProviderOrientation({
      contract: options.contract,
      season: options.season,
      week: options.week,
      providerGame,
      providerHomeTeamId: homeRes.resolvedId,
      providerAwayTeamId: awayRes.resolvedId,
    });
    if (classified.kind === 'none') continue;
    if (classified.kind === 'blocked') {
      blockers.push(...classified.reasons);
      continue;
    }

    const entry = classified.entry;
    const providerBuiltGameId = buildGameId(
      options.season,
      options.week,
      awayRes.resolvedId,
      homeRes.resolvedId
    );
    const existing = options.existingById.get(entry.canonicalGameId);
    if (!existing) {
      blockers.push(
        `orientation mapping ${entry.id} requires existing canonical game ${entry.canonicalGameId}`
      );
      continue;
    }
    const existingBlockers = validateExistingCanonicalGame(entry, existing);
    if (existingBlockers.length) {
      blockers.push(...existingBlockers);
      continue;
    }

    const row = byProviderBuiltId.get(providerBuiltGameId);
    if (!row) {
      blockers.push(
        `orientation mapping ${entry.id} matched provider event but normalized row ${providerBuiltGameId} missing`
      );
      continue;
    }

    const alreadyCanonical = classified.kind === 'already_canonical';
    const diagnostic: OrientationApplyDiagnostic = {
      mappingId: entry.id,
      providerEventId: entry.providerEventId,
      providerBuiltGameId,
      canonicalGameId: entry.canonicalGameId,
      rawProviderHomeTeamId: homeRes.resolvedId,
      rawProviderAwayTeamId: awayRes.resolvedId,
      rawProviderHomePoints: finiteScore(providerGame.homePoints),
      rawProviderAwayPoints: finiteScore(providerGame.awayPoints),
      canonicalHomeTeamId: entry.canonicalHomeTeamId,
      canonicalAwayTeamId: entry.canonicalAwayTeamId,
      canonicalHomePoints: null,
      canonicalAwayPoints: null,
      applied: !alreadyCanonical,
      reason: alreadyCanonical
        ? 'provider_orientation_already_canonical'
        : 'provider_orientation_flipped_to_canonical',
    };
    diagnostics.push(diagnostic);

    if (alreadyCanonical) continue;

    byProviderBuiltId.delete(providerBuiltGameId);
    row.id = entry.canonicalGameId;
    row.homeTeamId = entry.canonicalHomeTeamId;
    row.awayTeamId = entry.canonicalAwayTeamId;
    // Keep venue/neutral/date from provider only when they already matched entry.
    if (byProviderBuiltId.has(entry.canonicalGameId)) {
      blockers.push(
        `orientation mapping ${entry.id} would duplicate canonical id ${entry.canonicalGameId}`
      );
      continue;
    }
    byProviderBuiltId.set(entry.canonicalGameId, row);
  }

  for (const d of diagnostics) {
    if (!d.applied) continue;
    if (!options.existingGameIds.has(d.canonicalGameId)) {
      blockers.push(
        `orientation mapping ${d.mappingId} applied without DB canonical ${d.canonicalGameId}`
      );
    }
  }

  return {
    normalized: rewritten,
    diagnostics,
    blockers,
  };
}
