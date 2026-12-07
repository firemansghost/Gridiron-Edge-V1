/**
 * CFBD provider orientation reconciliation v1 — incident-authorized only.
 *
 * Maps an approved provider event that flipped home/away onto a preserved
 * canonical Game id/orientation. Not a broad unordered-pair fallback.
 * Fail closed unless every match field hits an explicit contract entry.
 */

import * as fs from 'fs';
import * as path from 'path';
import { buildGameId } from '../src/preseason/cfbd-schedule-ingest';
import type {
  CfbdProviderGame,
  NormalizedScheduleGame,
  TeamResolutionResult,
} from '../src/preseason/cfbd-schedule-ingest';

export const ORIENTATION_RECONCILIATION_CAPABILITY =
  'cfbd_provider_orientation_reconciliation_v1' as const;
export const ORIENTATION_RECONCILIATION_CONTRACT_RELATIVE_PATH =
  'research/cfbd/CFBD_PROVIDER_ORIENTATION_RECONCILIATION_V1.json' as const;

export type OrientationProductionAuthorization = 'incident_only';

export interface OrientationProviderSnapshot {
  homeTeamId: string;
  awayTeamId: string;
  evidenceRunId?: number;
  providerHomePoints?: number | null;
  providerAwayPoints?: number | null;
  canonicalHomeScore?: number | null;
  canonicalAwayScore?: number | null;
  evidenceNote?: string;
}

export interface OrientationReconciliationEntry {
  id: string;
  season: number;
  week: number;
  providerEventId: number;
  canonicalGameId: string;
  canonicalAwayTeamId: string;
  canonicalHomeTeamId: string;
  kickoffUtc: string;
  venueNeedle?: string;
  originalProviderOrientation?: OrientationProviderSnapshot;
  observedFlippedProviderOrientation?: OrientationProviderSnapshot;
  notes?: string;
}

export interface OrientationReconciliationContract {
  capability: string;
  version: number;
  authority: string;
  productionAuthorization: OrientationProductionAuthorization;
  description?: string;
  incidentAuthorization?: Record<string, unknown>;
  entries: OrientationReconciliationEntry[];
}

export interface OrientationApplyDiagnostic {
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
}

export interface ScheduleOrientationReconcileResult {
  normalized: NormalizedScheduleGame[];
  diagnostics: OrientationApplyDiagnostic[];
  blockers: string[];
}

export interface ScoreOrientationProjection {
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
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function asInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

function parseSnapshot(raw: unknown): OrientationProviderSnapshot | undefined {
  if (!isRecord(raw)) return undefined;
  const homeTeamId = asString(raw.homeTeamId);
  const awayTeamId = asString(raw.awayTeamId);
  if (!homeTeamId || !awayTeamId) return undefined;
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

  for (const item of raw.entries) {
    if (!isRecord(item)) {
      reasons.push('entry must be an object');
      continue;
    }
    const id = asString(item.id);
    const season = asInt(item.season);
    const week = asInt(item.week);
    const providerEventId = asInt(item.providerEventId);
    const canonicalGameId = asString(item.canonicalGameId);
    const canonicalAwayTeamId = asString(item.canonicalAwayTeamId);
    const canonicalHomeTeamId = asString(item.canonicalHomeTeamId);
    const kickoffUtc = asString(item.kickoffUtc);
    if (
      !id ||
      season === null ||
      week === null ||
      providerEventId === null ||
      !canonicalGameId ||
      !canonicalAwayTeamId ||
      !canonicalHomeTeamId ||
      !kickoffUtc
    ) {
      reasons.push(`entry missing required fields (${String(id ?? 'unknown')})`);
      continue;
    }
    if (canonicalAwayTeamId === canonicalHomeTeamId) {
      reasons.push(`entry ${id} has identical home/away team ids`);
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
    seenIds.add(id);
    seenEvents.add(eventKey);
    entries.push({
      id,
      season,
      week,
      providerEventId,
      canonicalGameId,
      canonicalAwayTeamId,
      canonicalHomeTeamId,
      kickoffUtc,
      venueNeedle: asString(item.venueNeedle) ?? undefined,
      originalProviderOrientation: parseSnapshot(item.originalProviderOrientation),
      observedFlippedProviderOrientation: parseSnapshot(
        item.observedFlippedProviderOrientation
      ),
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

function providerKickoffIso(game: CfbdProviderGame): string | null {
  const raw = game.startDate ?? game.start_date ?? null;
  if (!raw || typeof raw !== 'string') return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function finiteScore(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) return null;
  return n;
}

function teamSetKey(a: string, b: string): string {
  return [a, b].sort().join('|');
}

export function findOrientationEntryForProviderGame(options: {
  contract: OrientationReconciliationContract;
  season: number;
  week: number;
  providerGame: CfbdProviderGame;
  providerHomeTeamId: string;
  providerAwayTeamId: string;
}): OrientationReconciliationEntry | null {
  const eventId = options.providerGame.id;
  if (eventId === null || eventId === undefined || !Number.isInteger(eventId)) {
    return null;
  }
  const kickoff = providerKickoffIso(options.providerGame);
  if (!kickoff) return null;

  const matches = options.contract.entries.filter((entry) => {
    if (entry.season !== options.season || entry.week !== options.week) {
      return false;
    }
    if (entry.providerEventId !== eventId) return false;
    if (entry.kickoffUtc !== kickoff) return false;
    if (
      teamSetKey(entry.canonicalHomeTeamId, entry.canonicalAwayTeamId) !==
      teamSetKey(options.providerHomeTeamId, options.providerAwayTeamId)
    ) {
      return false;
    }
    if (entry.venueNeedle) {
      const venue = String(options.providerGame.venue ?? '');
      if (!venue.toLowerCase().includes(entry.venueNeedle.toLowerCase())) {
        return false;
      }
    }
    return true;
  });

  if (matches.length === 0) return null;
  if (matches.length > 1) {
    throw new Error(
      `ambiguous orientation mapping for provider event ${eventId}: ${matches
        .map((m) => m.id)
        .join(',')}`
    );
  }
  return matches[0];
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

export function projectScoreOrientation(options: {
  contract: OrientationReconciliationContract;
  season: number;
  week: number;
  providerGame: CfbdProviderGame;
  providerHomeTeamId: string;
  providerAwayTeamId: string;
  providerHomePoints: number | null;
  providerAwayPoints: number | null;
}): ScoreOrientationProjection | null {
  const entry = findOrientationEntryForProviderGame({
    contract: options.contract,
    season: options.season,
    week: options.week,
    providerGame: options.providerGame,
    providerHomeTeamId: options.providerHomeTeamId,
    providerAwayTeamId: options.providerAwayTeamId,
  });
  if (!entry) return null;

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

  const alreadyCanonical =
    providerBuiltGameId === entry.canonicalGameId &&
    options.providerHomeTeamId === entry.canonicalHomeTeamId &&
    options.providerAwayTeamId === entry.canonicalAwayTeamId;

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
  };
}

export function reconcileScheduleOrientation(options: {
  contract: OrientationReconciliationContract;
  season: number;
  week: number;
  providerGames: CfbdProviderGame[];
  teamResolutions: Map<string, TeamResolutionResult>;
  normalized: NormalizedScheduleGame[];
  existingGameIds: Set<string>;
  existingById: Map<
    string,
    { id: string; homeTeamId: string; awayTeamId: string; season: number; week: number }
  >;
}): ScheduleOrientationReconcileResult {
  const blockers: string[] = [];
  const diagnostics: OrientationApplyDiagnostic[] = [];
  const rewritten = options.normalized.map((g) => ({ ...g }));
  const byProviderBuiltId = new Map(rewritten.map((g) => [g.id, g]));

  for (const providerGame of options.providerGames) {
    const homeRes = options.teamResolutions.get(providerGame.homeTeam);
    const awayRes = options.teamResolutions.get(providerGame.awayTeam);
    if (!homeRes?.resolvedId || !awayRes?.resolvedId) continue;

    let entry: OrientationReconciliationEntry | null = null;
    try {
      entry = findOrientationEntryForProviderGame({
        contract: options.contract,
        season: options.season,
        week: options.week,
        providerGame,
        providerHomeTeamId: homeRes.resolvedId,
        providerAwayTeamId: awayRes.resolvedId,
      });
    } catch (err) {
      blockers.push(err instanceof Error ? err.message : String(err));
      continue;
    }
    if (!entry) continue;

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
    if (
      existing.homeTeamId !== entry.canonicalHomeTeamId ||
      existing.awayTeamId !== entry.canonicalAwayTeamId ||
      existing.season !== entry.season ||
      existing.week !== entry.week
    ) {
      blockers.push(
        `orientation mapping ${entry.id} canonical identity drift on ${entry.canonicalGameId}`
      );
      continue;
    }

    const row = byProviderBuiltId.get(providerBuiltGameId);
    if (!row) {
      blockers.push(
        `orientation mapping ${entry.id} matched provider event but normalized row ${providerBuiltGameId} missing`
      );
      continue;
    }

    const alreadyCanonical =
      providerBuiltGameId === entry.canonicalGameId &&
      row.homeTeamId === entry.canonicalHomeTeamId &&
      row.awayTeamId === entry.canonicalAwayTeamId;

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

    // Rewrite normalized identity to canonical; retain raw provider names.
    byProviderBuiltId.delete(providerBuiltGameId);
    row.id = entry.canonicalGameId;
    row.homeTeamId = entry.canonicalHomeTeamId;
    row.awayTeamId = entry.canonicalAwayTeamId;
    if (byProviderBuiltId.has(entry.canonicalGameId)) {
      blockers.push(
        `orientation mapping ${entry.id} would duplicate canonical id ${entry.canonicalGameId}`
      );
      continue;
    }
    byProviderBuiltId.set(entry.canonicalGameId, row);
  }

  // Fail closed: never invent creates for a mapped flipped id after rewrite.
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
