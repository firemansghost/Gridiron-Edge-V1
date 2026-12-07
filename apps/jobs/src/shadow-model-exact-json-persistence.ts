/** Exact JSON transport for Prisma 6.17: bind JSON as TEXT, never numeric Json arguments. */
import { Prisma } from '@prisma/client';
import {
  canonicalJsonString, sha256CanonicalJson,
  type PlannedShadowModelCaptureRun, type PlannedShadowModelPrediction,
} from '../../web/lib/shadow-model-capture-v1';

type Db = Pick<Prisma.TransactionClient, '$executeRaw' | '$queryRaw'>;
const RUN_KEYS = ['id','season','week','captureContext','evaluationProtocol','modelFamily',
  'modelDefinitionId','modelDefinitionHash','modelDefinitionManifest','featureDefinitionId',
  'featureDefinitionVersion','featureDefinitionHash','featureDefinitionManifest','policyDefinitionId',
  'policyDefinitionHash','policyDefinitionManifest','repoCommitSha','captureTimestamp','expectedGameIds',
  'totalGames','availableCount','unavailableCount','selectionCount','noSelectionCount','status','failureReason'] as const;
const PREDICTION_KEYS = ['id','captureRunId','gameId','season','week','homeTeamId','awayTeamId',
  'kickoffTimestamp','neutralSite','predictionTimestamp','predictionStatus','unavailableReasons',
  'inputPayload','inputHash','featureProvenance','modelOutput','marketType','selectedMarketLineId',
  'selectedMarketTeamId','selectedMarketLineValue','canonicalMarketValue','marketBook','marketSource',
  'marketTimestamp','marketAgeSeconds','marketProvenance','modelValue','edgeValue','absEdgeValue',
  'selectedSide','selectedTeamId','predictionPickValue'] as const;
const RUN_JSON = ['modelDefinitionManifest','featureDefinitionManifest','policyDefinitionManifest','expectedGameIds'] as const;
const PREDICTION_JSON = ['inputPayload','featureProvenance','modelOutput','marketProvenance'] as const;

/** Prisma Float? prediction scalars verified via float8send hex, not row_to_json decimals. */
export const PREDICTION_FLOAT8_KEYS = [
  'selectedMarketLineValue',
  'canonicalMarketValue',
  'modelValue',
  'edgeValue',
  'absEdgeValue',
  'predictionPickValue',
] as const;
export type PredictionFloat8Key = (typeof PREDICTION_FLOAT8_KEYS)[number];
const PREDICTION_FLOAT8_KEY_SET = new Set<string>(PREDICTION_FLOAT8_KEYS);
export const PREDICTION_NON_FLOAT_KEYS = PREDICTION_KEYS.filter(
  (key) => !PREDICTION_FLOAT8_KEY_SET.has(key)
);

const snake = (key: string) => key.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`);
// Identifiers come exclusively from the closed constants above, never operator/model data.
const column = (key: string) => Prisma.raw(`"${snake(key)}"`);

async function insertRows(db: Db, table: 'shadow_model_capture_runs' | 'shadow_model_predictions',
  rows: object[], keys: readonly string[]): Promise<number> {
  if (!rows.length) return 0;
  const body = JSON.stringify(rows.map(row => Object.fromEntries(keys.map(key =>
    [snake(key), (row as Record<string, unknown>)[key]]))));
  const columns = Prisma.join(keys.map(column));
  const tableSql = Prisma.raw(table);
  return db.$executeRaw(Prisma.sql`INSERT INTO ${tableSql} (${columns})
    SELECT ${columns} FROM jsonb_populate_recordset(NULL::${tableSql}, ${body}::text::jsonb)`);
}

export async function insertExactShadowRun(db: Db, run: PlannedShadowModelCaptureRun): Promise<void> {
  for (const prefix of ['model','feature','policy'] as const) {
    if (sha256CanonicalJson(run[`${prefix}DefinitionManifest`]) !== run[`${prefix}DefinitionHash`])
      throw new Error(`planned_${prefix}_manifest_hash_mismatch`);
  }
  const count = await insertRows(db, 'shadow_model_capture_runs', [run], RUN_KEYS);
  if (count !== 1) throw new Error('exact_run_insert_count_mismatch');
}

/**
 * Signed-zero / nonfinite transport policy for approved float8 columns.
 *
 * The insert path serializes planned rows with JSON.stringify then
 * jsonb_populate_recordset. That transport cannot preserve IEEE-754 −0
 * (JSON.stringify(-0) emits 0) and turns NaN/±Infinity into JSON null.
 * Silent normalization is forbidden: reject before INSERT so the surrounding
 * capture transaction rolls back. +0 and finite non-zero values are allowed.
 */
export function assertPlannedFloat8Transportable(
  planned: object,
  keys: readonly PredictionFloat8Key[] = PREDICTION_FLOAT8_KEYS
): void {
  for (const key of keys) {
    const value = (planned as Record<string, unknown>)[key];
    if (value === undefined) {
      throw new Error(`planned_float8_missing:${key}`);
    }
    if (value === null) continue;
    if (typeof value !== 'number') {
      throw new Error(`planned_float8_type:${key}`);
    }
    if (!Number.isFinite(value)) {
      throw new Error(`planned_float8_nonfinite:${key}`);
    }
    if (Object.is(value, -0)) {
      throw new Error(`planned_float8_signed_zero_unsupported:${key}`);
    }
  }
}

export async function insertExactShadowPredictions(db: Db, rows: PlannedShadowModelPrediction[]): Promise<number> {
  for (const row of rows) {
    if (sha256CanonicalJson(row.inputPayload) !== row.inputHash)
      throw new Error(`planned_input_hash_mismatch:${row.id}`);
    assertPlannedFloat8Transportable(row);
  }
  return insertRows(db, 'shadow_model_predictions', rows, PREDICTION_KEYS);
}

function jsonTextColumns(keys: readonly string[]) {
  return Prisma.join(keys.map(key => Prisma.sql`${column(key)}::text AS ${Prisma.raw(`"${key}"`)}`));
}

function float8HexColumns(keys: readonly PredictionFloat8Key[]) {
  return Prisma.join(
    keys.map(
      (key) =>
        Prisma.sql`CASE WHEN ${column(key)} IS NULL THEN NULL ELSE encode(float8send(${column(key)}), 'hex') END AS ${Prisma.raw(`"${key}"`)}`
    )
  );
}

type TextRow = Record<string, string>;
type Float8HexRow = { id: string } & Partial<Record<PredictionFloat8Key, string | null>>;

async function storedEvidence(db: Db, runId: string) {
  const runs = await db.$queryRaw<TextRow[]>(Prisma.sql`SELECT id, row_to_json(r)::text AS whole,
    model_definition_hash AS "modelDefinitionHash", feature_definition_hash AS "featureDefinitionHash",
    policy_definition_hash AS "policyDefinitionHash", ${jsonTextColumns(RUN_JSON)}
    FROM shadow_model_capture_runs r WHERE id=${runId}`);
  const predictions = await db.$queryRaw<TextRow[]>(Prisma.sql`SELECT id, row_to_json(p)::text AS whole,
    input_hash AS "inputHash", ${jsonTextColumns(PREDICTION_JSON)}
    FROM shadow_model_predictions p WHERE capture_run_id=${runId}`);
  return {run:runs[0], predictions};
}

async function storedPredictionFloat8Hex(db: Db, runId: string): Promise<Float8HexRow[]> {
  return db.$queryRaw<Float8HexRow[]>(Prisma.sql`SELECT id, ${float8HexColumns(PREDICTION_FLOAT8_KEYS)}
    FROM shadow_model_predictions WHERE capture_run_id=${runId}`);
}

/** Used before an existing cohort can be called an accepted idempotent no-op. SELECTs only. */
export async function assertStoredShadowHashes(db: Db, runId: string): Promise<void> {
  const stored = await storedEvidence(db, runId);
  if (!stored.run) throw new Error('stored_run_missing');
  for (const prefix of ['model','feature','policy'] as const) {
    if (sha256CanonicalJson(JSON.parse(stored.run[`${prefix}DefinitionManifest`])) !== stored.run[`${prefix}DefinitionHash`])
      throw new Error(`stored_${prefix}_manifest_hash_mismatch:${runId}`);
  }
  for (const row of stored.predictions) if (sha256CanonicalJson(JSON.parse(row.inputPayload)) !== row.inputHash)
    throw new Error(`stored_input_hash_mismatch:${row.id}`);
}

/**
 * Planned IEEE-754 binary64 → lowercase 16-char big-endian hex (float8send wire form).
 * Rejects non-finite values; preserves ±0 sign bit.
 */
export function float8SendHexFromNumber(value: number): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error('float8_hex_nonfinite');
  }
  const buf = Buffer.alloc(8);
  buf.writeDoubleBE(value, 0);
  return buf.toString('hex');
}

/**
 * Null-safe planned↔stored float8 hex equality.
 * Callers must distinguish missing evidence before treating storedHex as null.
 * Non-finite planned values never match. ±0 are bit-distinct.
 */
export function float8SendHexEqual(
  planned: number | null | undefined,
  storedHex: string | null | undefined
): boolean {
  if (planned === undefined) return false;
  if (planned === null) return storedHex === null;
  if (storedHex === null || storedHex === undefined) return false;
  if (!Number.isFinite(planned)) return false;
  if (!/^[0-9a-f]{16}$/.test(storedHex)) return false;
  return float8SendHexFromNumber(planned) === storedHex;
}

export function assertPlannedFloat8Hex(
  storedHexByKey: Partial<Record<PredictionFloat8Key, string | null>>,
  planned: object,
  keys: readonly PredictionFloat8Key[] = PREDICTION_FLOAT8_KEYS
): void {
  for (const key of keys) {
    const plannedValue = (planned as Record<string, unknown>)[key];
    if (plannedValue === undefined) {
      throw new Error(`stored_planned_float8_missing_planned:${key}`);
    }
    if (plannedValue !== null && typeof plannedValue !== 'number') {
      throw new Error(`stored_planned_float8_type:${key}`);
    }
    // Missing/undefined evidence ≠ SQL NULL. Fail closed even when planned is null.
    if (!Object.prototype.hasOwnProperty.call(storedHexByKey, key)) {
      throw new Error(`stored_planned_float8_missing_evidence:${key}`);
    }
    const storedHex = storedHexByKey[key];
    if (storedHex === undefined) {
      throw new Error(`stored_planned_float8_missing_evidence:${key}`);
    }
    if (!float8SendHexEqual(plannedValue as number | null, storedHex)) {
      throw new Error(`stored_planned_field_mismatch:${key}`);
    }
  }
}

/** Must run on the same transaction connection as the INSERTs, before transaction resolution. */
export async function verifyExactShadowWrite(db: Db, run: PlannedShadowModelCaptureRun,
  predictions: PlannedShadowModelPrediction[]): Promise<void> {
  await assertStoredShadowHashes(db, run.id);
  const stored = await storedEvidence(db, run.id);
  assertPlannedFields(JSON.parse(stored.run.whole), run, RUN_KEYS);
  for (const key of RUN_JSON) {
    if (canonicalJsonString(JSON.parse(stored.run[key])) !== canonicalJsonString(run[key]))
      throw new Error(`stored_run_json_mismatch:${key}`);
  }
  if (stored.predictions.length !== predictions.length) throw new Error('stored_prediction_count_mismatch');
  const byId = new Map(stored.predictions.map(row => [row.id,row]));
  const float8ById = new Map(
    (await storedPredictionFloat8Hex(db, run.id)).map((row) => [row.id, row])
  );
  for (const planned of predictions) {
    const row = byId.get(planned.id);
    if (!row) throw new Error(`stored_prediction_missing:${planned.id}`);
    // Non-float fields stay exact via row_to_json; Float columns use float8send hex.
    assertPlannedFields(JSON.parse(row.whole), planned, PREDICTION_NON_FLOAT_KEYS);
    const hexRow = float8ById.get(planned.id);
    if (!hexRow) throw new Error(`stored_prediction_float8_missing:${planned.id}`);
    assertPlannedFloat8Hex(hexRow, planned);
    for (const key of PREDICTION_JSON) {
      if (canonicalJsonString(JSON.parse(row[key])) !== canonicalJsonString(planned[key]))
        throw new Error(`stored_prediction_json_mismatch:${planned.id}:${key}`);
    }
  }
}

/**
 * @deprecated Shadow verify no longer uses ε-tolerance. Retained only so accidental imports
 * fail closed to the old team-game-stats-style gate in tests that still reference the name.
 * Prefer float8SendHexEqual. Do not widen.
 */
export function float8RoundTripEqual(
  a: number | null | undefined,
  b: number | null | undefined
): boolean {
  if (a == null || b == null) return a === b;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Object.is(a, b);
}

/**
 * Exact field compare for non-float columns (IDs, ints, timestamps, strings, JSON scalars).
 * Float allowlist keys must not be passed here — use assertPlannedFloat8Hex.
 */
export function assertPlannedFields(
  stored: Record<string, unknown>,
  planned: object,
  keys: readonly string[]
) {
  for (const key of keys) {
    if (PREDICTION_FLOAT8_KEY_SET.has(key)) {
      throw new Error(`float8_key_requires_hex_verify:${key}`);
    }
    const expected = (planned as Record<string, unknown>)[key];
    let actual = stored[snake(key)];
    // Prisma DateTime is timestamp without time zone; stored values are UTC by contract.
    if (expected instanceof Date && typeof actual === 'string')
      actual = new Date(/[Zz]|[+-]\d\d:\d\d$/.test(actual) ? actual : actual + 'Z').toISOString();
    const value = expected instanceof Date ? expected.toISOString() : expected;
    if (typeof value === 'number' && typeof actual === 'number') {
      // Exact identity for Int / count fields (Object.is preserves ±0 if ever present).
      if (!Object.is(actual, value))
        throw new Error(`stored_planned_field_mismatch:${key}`);
      continue;
    }
    if (canonicalJsonString(actual) !== canonicalJsonString(value))
      throw new Error(`stored_planned_field_mismatch:${key}`);
  }
}
