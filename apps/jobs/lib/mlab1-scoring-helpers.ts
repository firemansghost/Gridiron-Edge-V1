/**
 * MLAB-1 scoring helpers (draft) — pure, secret-free math only.
 *
 * Scope (auth §4 / design packet item I + S3; CONDITIONAL ACCEPT A–E):
 *   Brier, log loss, reliability bins, paired score diffs,
 *   MAE / RMSE / bias, no-vig helpers, availability validation.
 *
 * Non-goals (hard):
 *   - no fitting / tuning / threshold search / promotion
 *   - no production wiring (capture, cards, selection, DB, HTTP)
 *   - do not embed scores inside ML-CAL capture artifacts
 *   - synthetic fixtures only in this draft PR
 *   - do not touch frozen ML-CAL integrated-regression 615/627 inventory
 */

export const MLAB1_SCORING_MODULE_ID = 'mlab1-scoring-helpers-v1-draft' as const;

/** Matches production Core ML clamp in apps/web/lib/core-v1-moneyline.ts. */
export const DEFAULT_PROB_CLAMP = { min: 0.01, max: 0.99 } as const;

/** Minimum |American| for a valid moneyline price (±100 even-money inclusive). */
export const MIN_ABS_AMERICAN_ODDS = 100 as const;

/** Frozen default reliability bins for Lab draft (equal-width 10 bins on [0,1]). */
export const DEFAULT_RELIABILITY_BINS: ReadonlyArray<{ lo: number; hi: number }> = [
  { lo: 0.0, hi: 0.1 },
  { lo: 0.1, hi: 0.2 },
  { lo: 0.2, hi: 0.3 },
  { lo: 0.3, hi: 0.4 },
  { lo: 0.4, hi: 0.5 },
  { lo: 0.5, hi: 0.6 },
  { lo: 0.6, hi: 0.7 },
  { lo: 0.7, hi: 0.8 },
  { lo: 0.8, hi: 0.9 },
  { lo: 0.9, hi: 1.0 },
];

export type BinaryOutcome = 0 | 1;

/** Frame IDs from MLAB-1 design packet item F. */
export type Mlab1FrameId = 'F-full' | 'F-avail' | 'F-sel' | 'F-off-sel';

/**
 * Forecast availability only — not selection.
 * Selection lives on `SelectionSide` (HOME | AWAY | NO_SELECTION).
 */
export type PredictionAvailability = 'AVAILABLE' | 'UNAVAILABLE' | 'MISSING';

export type SelectionSide = 'HOME' | 'AWAY' | 'NO_SELECTION';

export interface ProbClamp {
  readonly min: number;
  readonly max: number;
}

export interface ProbabilityOutcomeRow {
  readonly p: number;
  readonly y: BinaryOutcome;
  /** Required when feeding reliability / paired Lab tables. */
  readonly gameId?: string;
}

export interface ContinuousErrorSummary {
  readonly n: number;
  readonly mae: number | null;
  readonly rmse: number | null;
  readonly bias: number | null;
  readonly medianAe: number | null;
}

export interface ReliabilityBinResult {
  readonly lo: number;
  readonly hi: number;
  readonly n: number;
  readonly meanP: number | null;
  readonly observedRate: number | null;
  /** Game IDs placed in this bin (empty when n=0). */
  readonly gameIds: ReadonlyArray<string>;
}

export interface PairedScoreRow {
  /** Explicit pair identity — must be unique within a paired call. */
  readonly pairId: string;
  readonly gameId: string;
  readonly modelScore: number;
  readonly marketScore: number;
}

export interface PairedScoreDiffSummary {
  readonly n: number;
  readonly meanDiff: number | null;
  readonly maeDiff: number | null;
  readonly diffs: ReadonlyArray<{
    pairId: string;
    gameId: string;
    diff: number;
  }>;
}

export interface NoVigPairOk {
  readonly ok: true;
  readonly rawHome: number;
  readonly rawAway: number;
  readonly overround: number;
  readonly noVigHome: number;
  readonly noVigAway: number;
  readonly method: 'proportional_multiplicative_v1';
}

export interface NoVigPairErr {
  readonly ok: false;
  readonly reason: string;
}

export type NoVigPairResult = NoVigPairOk | NoVigPairErr;

export interface AvailabilityRow {
  readonly gameId: string;
  readonly frameId: Mlab1FrameId;
  /** Forecast availability — never encodes selection. */
  readonly predictionStatus: PredictionAvailability;
  /** Selection side — independent of availability. */
  readonly selectionSide: SelectionSide;
  readonly p?: number | null;
  readonly y?: BinaryOutcome | null;
}

export interface AvailabilityValidationResult {
  readonly ok: boolean;
  readonly errors: ReadonlyArray<string>;
  readonly counts: {
    readonly n: number;
    readonly byStatus: Readonly<Record<PredictionAvailability, number>>;
    readonly bySelection: Readonly<Record<SelectionSide, number>>;
    readonly byFrame: Readonly<Record<Mlab1FrameId, number>>;
  };
}

function assertFiniteNumber(value: number, label: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${label} must be a finite number`);
  }
}

/**
 * A: Require finite p in [0, 1] *before* any clamp.
 * Clamp may shrink toward production [0.01, 0.99] but must not launder out-of-range inputs.
 */
export function assertFiniteUnitInterval(p: number, label = 'p'): number {
  assertFiniteNumber(p, label);
  if (p < 0 || p > 1) {
    throw new RangeError(`${label} must be finite in [0,1] before clamp (got ${p})`);
  }
  return p;
}

/**
 * Clamp probability for log-loss / reporting.
 * Default matches production [0.01, 0.99]; callers may override and must disclose.
 * Rejects non-finite / out-of-[0,1] inputs before clamping (A).
 */
export function clampProbability(
  p: number,
  clamp: ProbClamp = DEFAULT_PROB_CLAMP
): number {
  assertFiniteUnitInterval(p, 'p');
  assertFiniteNumber(clamp.min, 'clamp.min');
  assertFiniteNumber(clamp.max, 'clamp.max');
  if (!(clamp.min < clamp.max)) {
    throw new RangeError('clamp.min must be < clamp.max');
  }
  if (clamp.min < 0 || clamp.max > 1) {
    throw new RangeError('clamp bounds must themselves lie within [0,1]');
  }
  return Math.min(clamp.max, Math.max(clamp.min, p));
}

/**
 * B: Valid American moneyline requires finite |american| >= 100 (±100 even-money OK).
 * Values in (-100, 100) excluding nothing valid — reject as non-American.
 */
export function isValidAmericanOdds(american: number): boolean {
  return (
    typeof american === 'number' &&
    Number.isFinite(american) &&
    Math.abs(american) >= MIN_ABS_AMERICAN_ODDS
  );
}

/**
 * Raw American → implied probability (vig retained).
 * Formula twin of apps/web/lib/market-line-helpers.ts `americanToProb` for |odds|>=100.
 * Intentionally duplicated so this module stays free of prod import wiring.
 */
export function rawImpliedFromAmerican(american: number): number | null {
  if (!isValidAmericanOdds(american)) {
    return null;
  }
  if (american > 0) {
    return 100 / (american + 100);
  }
  return (-american) / (-american + 100);
}

/**
 * Two-sided proportional multiplicative de-vig.
 * Requires a coherent home/away American pair at the same as-of (|odds| >= 100 each).
 */
export function noVigPairFromAmericans(
  homeAmerican: number,
  awayAmerican: number
): NoVigPairResult {
  if (!isValidAmericanOdds(homeAmerican) || !isValidAmericanOdds(awayAmerican)) {
    return { ok: false, reason: 'invalid_american_price' };
  }
  const rawHome = rawImpliedFromAmerican(homeAmerican);
  const rawAway = rawImpliedFromAmerican(awayAmerican);
  if (rawHome === null || rawAway === null) {
    return { ok: false, reason: 'invalid_american_price' };
  }
  if (rawHome <= 0 || rawAway <= 0) {
    return { ok: false, reason: 'non_positive_raw_implied' };
  }
  const overround = rawHome + rawAway;
  if (!(overround > 0) || !Number.isFinite(overround)) {
    return { ok: false, reason: 'invalid_overround' };
  }
  return {
    ok: true,
    rawHome,
    rawAway,
    overround,
    noVigHome: rawHome / overround,
    noVigAway: rawAway / overround,
    method: 'proportional_multiplicative_v1',
  };
}

/** Single-observation Brier: (p − y)². Requires finite p in [0,1] (A); does not clamp. */
export function brierObservation(p: number, y: BinaryOutcome): number {
  assertFiniteUnitInterval(p, 'p');
  if (y !== 0 && y !== 1) {
    throw new RangeError('y must be 0 or 1');
  }
  const err = p - y;
  return err * err;
}

/**
 * Single-observation log loss with disclosed clamp policy.
 * Validates finite [0,1] before clamp (A). Default clamp matches production Core ML bounds.
 */
export function logLossObservation(
  p: number,
  y: BinaryOutcome,
  clamp: ProbClamp = DEFAULT_PROB_CLAMP
): number {
  if (y !== 0 && y !== 1) {
    throw new RangeError('y must be 0 or 1');
  }
  const pc = clampProbability(p, clamp);
  if (y === 1) {
    return -Math.log(pc);
  }
  return -Math.log(1 - pc);
}

export function meanBrier(
  rows: ReadonlyArray<ProbabilityOutcomeRow>
): { n: number; mean: number | null } {
  if (rows.length === 0) {
    return { n: 0, mean: null };
  }
  let sum = 0;
  for (const row of rows) {
    sum += brierObservation(row.p, row.y);
  }
  return { n: rows.length, mean: sum / rows.length };
}

export function meanLogLoss(
  rows: ReadonlyArray<ProbabilityOutcomeRow>,
  clamp: ProbClamp = DEFAULT_PROB_CLAMP
): { n: number; mean: number | null; clamp: ProbClamp } {
  if (rows.length === 0) {
    return { n: 0, mean: null, clamp };
  }
  let sum = 0;
  for (const row of rows) {
    sum += logLossObservation(row.p, row.y, clamp);
  }
  return { n: rows.length, mean: sum / rows.length, clamp };
}

function requireNonEmptyId(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new TypeError(`${label} must be a non-empty string`);
  }
  return value;
}

/**
 * Reliability table on frozen bins.
 * Last bin is closed on the right (includes 1.0); earlier bins are [lo, hi).
 * D: every row must carry a unique non-empty gameId (paired/reliability identity).
 */
export function reliabilityTable(
  rows: ReadonlyArray<ProbabilityOutcomeRow>,
  bins: ReadonlyArray<{ lo: number; hi: number }> = DEFAULT_RELIABILITY_BINS
): ReadonlyArray<ReliabilityBinResult> {
  if (bins.length === 0) {
    throw new RangeError('bins must be non-empty');
  }
  const acc = bins.map((b) => ({
    lo: b.lo,
    hi: b.hi,
    n: 0,
    sumP: 0,
    sumY: 0,
    gameIds: [] as string[],
  }));
  const last = bins.length - 1;
  const seenGameIds = new Set<string>();

  for (const row of rows) {
    const gameId = requireNonEmptyId(row.gameId, 'gameId');
    if (seenGameIds.has(gameId)) {
      throw new RangeError(`duplicate gameId in reliability rows: ${gameId}`);
    }
    seenGameIds.add(gameId);
    assertFiniteUnitInterval(row.p, 'p');
    if (row.y !== 0 && row.y !== 1) {
      throw new RangeError('y must be 0 or 1');
    }
    let placed = false;
    for (let i = 0; i < bins.length; i += 1) {
      const b = bins[i]!;
      const inBin =
        i === last
          ? row.p >= b.lo && row.p <= b.hi
          : row.p >= b.lo && row.p < b.hi;
      if (inBin) {
        acc[i]!.n += 1;
        acc[i]!.sumP += row.p;
        acc[i]!.sumY += row.y;
        acc[i]!.gameIds.push(gameId);
        placed = true;
        break;
      }
    }
    if (!placed) {
      throw new RangeError(`p=${row.p} falls outside reliability bins`);
    }
  }

  return acc.map((a) => ({
    lo: a.lo,
    hi: a.hi,
    n: a.n,
    meanP: a.n === 0 ? null : a.sumP / a.n,
    observedRate: a.n === 0 ? null : a.sumY / a.n,
    gameIds: a.gameIds,
  }));
}

/**
 * Paired model−market score differences (modelScore − marketScore).
 * D: each row requires unique non-empty pairId + non-empty gameId.
 */
export function pairedScoreDiffs(
  rows: ReadonlyArray<PairedScoreRow>
): PairedScoreDiffSummary {
  const seenPairIds = new Set<string>();
  const diffs = rows.map((r) => {
    const pairId = requireNonEmptyId(r.pairId, 'pairId');
    const gameId = requireNonEmptyId(r.gameId, 'gameId');
    if (seenPairIds.has(pairId)) {
      throw new RangeError(`duplicate pairId in paired rows: ${pairId}`);
    }
    seenPairIds.add(pairId);
    assertFiniteNumber(r.modelScore, 'modelScore');
    assertFiniteNumber(r.marketScore, 'marketScore');
    return { pairId, gameId, diff: r.modelScore - r.marketScore };
  });
  if (diffs.length === 0) {
    return { n: 0, meanDiff: null, maeDiff: null, diffs };
  }
  let sum = 0;
  let absSum = 0;
  for (const d of diffs) {
    sum += d.diff;
    absSum += Math.abs(d.diff);
  }
  return {
    n: diffs.length,
    meanDiff: sum / diffs.length,
    maeDiff: absSum / diffs.length,
    diffs,
  };
}

/** MAE / RMSE / bias / median AE for continuous residuals (e.g. margin errors). */
export function continuousErrorSummary(
  errors: ReadonlyArray<number>
): ContinuousErrorSummary {
  if (errors.length === 0) {
    return { n: 0, mae: null, rmse: null, bias: null, medianAe: null };
  }
  let absSum = 0;
  let sqSum = 0;
  let sum = 0;
  const absVals: number[] = [];
  for (const e of errors) {
    assertFiniteNumber(e, 'error');
    const a = Math.abs(e);
    absSum += a;
    sqSum += e * e;
    sum += e;
    absVals.push(a);
  }
  absVals.sort((a, b) => a - b);
  const mid = Math.floor(absVals.length / 2);
  const medianAe =
    absVals.length % 2 === 0
      ? (absVals[mid - 1]! + absVals[mid]!) / 2
      : absVals[mid]!;
  return {
    n: errors.length,
    mae: absSum / errors.length,
    rmse: Math.sqrt(sqSum / errors.length),
    bias: sum / errors.length,
    medianAe,
  };
}

const EMPTY_STATUS_COUNTS: Record<PredictionAvailability, number> = {
  AVAILABLE: 0,
  UNAVAILABLE: 0,
  MISSING: 0,
};

const EMPTY_SELECTION_COUNTS: Record<SelectionSide, number> = {
  HOME: 0,
  AWAY: 0,
  NO_SELECTION: 0,
};

const EMPTY_FRAME_COUNTS: Record<Mlab1FrameId, number> = {
  'F-full': 0,
  'F-avail': 0,
  'F-sel': 0,
  'F-off-sel': 0,
};

const VALID_STATUSES = new Set<PredictionAvailability>([
  'AVAILABLE',
  'UNAVAILABLE',
  'MISSING',
]);

const VALID_SELECTIONS = new Set<SelectionSide>([
  'HOME',
  'AWAY',
  'NO_SELECTION',
]);

const VALID_FRAMES = new Set<Mlab1FrameId>([
  'F-full',
  'F-avail',
  'F-sel',
  'F-off-sel',
]);

/**
 * C: Validate availability vs selection as independent axes.
 * Does not invent missing forecasts; rejects silent frame promotion;
 * rejects encoding selection as predictionStatus.
 */
export function validateAvailabilityRows(
  rows: ReadonlyArray<AvailabilityRow>
): AvailabilityValidationResult {
  const errors: string[] = [];
  const byStatus: Record<PredictionAvailability, number> = {
    ...EMPTY_STATUS_COUNTS,
  };
  const bySelection: Record<SelectionSide, number> = {
    ...EMPTY_SELECTION_COUNTS,
  };
  const byFrame: Record<Mlab1FrameId, number> = { ...EMPTY_FRAME_COUNTS };
  const seenGameFrame = new Set<string>();

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    const prefix = `row[${i}] gameId=${row.gameId}`;

    if (!row.gameId || typeof row.gameId !== 'string') {
      errors.push(`${prefix}: gameId required`);
      continue;
    }
    if (!VALID_FRAMES.has(row.frameId)) {
      errors.push(`${prefix}: invalid frameId`);
      continue;
    }
    if (!VALID_STATUSES.has(row.predictionStatus)) {
      errors.push(
        `${prefix}: invalid predictionStatus (availability only; selection is separate)`
      );
      continue;
    }
    if (!VALID_SELECTIONS.has(row.selectionSide)) {
      errors.push(`${prefix}: invalid selectionSide`);
      continue;
    }

    const key = `${row.gameId}::${row.frameId}`;
    if (seenGameFrame.has(key)) {
      errors.push(`${prefix}: duplicate gameId+frameId`);
    }
    seenGameFrame.add(key);

    byStatus[row.predictionStatus] += 1;
    bySelection[row.selectionSide] += 1;
    byFrame[row.frameId] += 1;

    if (row.frameId === 'F-avail' && row.predictionStatus !== 'AVAILABLE') {
      errors.push(
        `${prefix}: F-avail requires predictionStatus=AVAILABLE (got ${row.predictionStatus})`
      );
    }

    if (row.frameId === 'F-sel' || row.frameId === 'F-off-sel') {
      if (row.selectionSide !== 'HOME' && row.selectionSide !== 'AWAY') {
        errors.push(
          `${prefix}: ${row.frameId} requires selectionSide HOME|AWAY (got ${row.selectionSide})`
        );
      }
      if (row.predictionStatus !== 'AVAILABLE') {
        errors.push(
          `${prefix}: ${row.frameId} requires predictionStatus=AVAILABLE`
        );
      }
    }

    if (
      row.predictionStatus === 'AVAILABLE' &&
      (row.p == null || !Number.isFinite(row.p))
    ) {
      errors.push(`${prefix}: AVAILABLE rows require finite p`);
    }

    if (row.p != null && Number.isFinite(row.p) && (row.p < 0 || row.p > 1)) {
      errors.push(`${prefix}: p out of [0,1] before clamp`);
    }

    if (
      (row.predictionStatus === 'UNAVAILABLE' ||
        row.predictionStatus === 'MISSING') &&
      row.selectionSide !== 'NO_SELECTION'
    ) {
      errors.push(
        `${prefix}: non-AVAILABLE forecast cannot carry a selected side`
      );
    }

    if (row.y != null && row.y !== 0 && row.y !== 1) {
      errors.push(`${prefix}: y must be 0|1|null`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    counts: {
      n: rows.length,
      byStatus,
      bySelection,
      byFrame,
    },
  };
}
