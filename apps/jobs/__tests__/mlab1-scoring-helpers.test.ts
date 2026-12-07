/**
 * MLAB-1 scoring helpers — synthetic fixture tests only.
 * No fitting, no prod wiring, no live evidence, no capture artifact scoring.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  DEFAULT_PROB_CLAMP,
  DEFAULT_RELIABILITY_BINS,
  MLAB1_SCORING_MODULE_ID,
  brierObservation,
  clampProbability,
  continuousErrorSummary,
  logLossObservation,
  meanBrier,
  meanLogLoss,
  noVigPairFromAmericans,
  pairedScoreDiffs,
  rawImpliedFromAmerican,
  reliabilityTable,
  validateAvailabilityRows,
  type AvailabilityRow,
  type BinaryOutcome,
  type ProbabilityOutcomeRow,
} from '../lib/mlab1-scoring-helpers';

const FIXTURE_PATH = path.join(
  __dirname,
  'fixtures/mlab1-scoring/synthetic-probability-outcomes.json'
);

type Fixture = {
  schemaVersion: string;
  liveAccepted: boolean;
  probabilityOutcomes: Array<{ gameId: string; p: number; y: BinaryOutcome }>;
  expected: { brierMean: number; brierPerObs: number[] };
  americanPairs: Array<{
    label: string;
    homeAmerican: number;
    awayAmerican: number;
    expectedRawHome: number;
    expectedRawAway: number;
    expectedOverround?: number;
    expectedNoVigHome: number;
    expectedNoVigAway: number;
  }>;
  marginErrors: number[];
  expectedMargin: {
    mae: number;
    rmse: number;
    bias: number;
    medianAe: number;
  };
  pairedScores: Array<{
    gameId: string;
    modelScore: number;
    marketScore: number;
  }>;
  expectedPaired: { meanDiff: number; maeDiff: number };
  availabilityRows: AvailabilityRow[];
  availabilityInvalidRows: AvailabilityRow[];
};

function loadFixture(): Fixture {
  return JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8')) as Fixture;
}

describe('MLAB-1 scoring helpers — module pins', () => {
  it('identifies draft module and default clamp / bins', () => {
    expect(MLAB1_SCORING_MODULE_ID).toBe('mlab1-scoring-helpers-v1-draft');
    expect(DEFAULT_PROB_CLAMP).toEqual({ min: 0.01, max: 0.99 });
    expect(DEFAULT_RELIABILITY_BINS).toHaveLength(10);
    expect(DEFAULT_RELIABILITY_BINS[0]).toEqual({ lo: 0.0, hi: 0.1 });
    expect(DEFAULT_RELIABILITY_BINS[9]).toEqual({ lo: 0.9, hi: 1.0 });
  });

  it('loads synthetic fixture marked liveAccepted=false', () => {
    const fx = loadFixture();
    expect(fx.schemaVersion).toBe('mlab1-scoring-synthetic-v1');
    expect(fx.liveAccepted).toBe(false);
  });
});

describe('MLAB-1 scoring helpers — Brier / log loss', () => {
  it('matches hand-checked Brier observations and mean', () => {
    const fx = loadFixture();
    const rows: ProbabilityOutcomeRow[] = fx.probabilityOutcomes;
    fx.expected.brierPerObs.forEach((expected, i) => {
      const row = rows[i]!;
      expect(brierObservation(row.p, row.y)).toBeCloseTo(expected, 12);
    });
    const agg = meanBrier(rows);
    expect(agg.n).toBe(8);
    expect(agg.mean).toBeCloseTo(fx.expected.brierMean, 12);
  });

  it('computes log loss with production clamp disclosure', () => {
    // p=0.7, y=1 → -ln(0.7)
    expect(logLossObservation(0.7, 1)).toBeCloseTo(-Math.log(0.7), 12);
    // p=0, y=1 clamps to 0.01
    expect(logLossObservation(0, 1)).toBeCloseTo(-Math.log(0.01), 12);
    expect(clampProbability(0)).toBe(0.01);
    expect(clampProbability(1)).toBe(0.99);

    const fx = loadFixture();
    const agg = meanLogLoss(fx.probabilityOutcomes);
    expect(agg.n).toBe(8);
    expect(agg.mean).not.toBeNull();
    expect(agg.clamp).toEqual(DEFAULT_PROB_CLAMP);
    expect(agg.mean!).toBeGreaterThan(0);
  });

  it('returns null means for empty inputs', () => {
    expect(meanBrier([])).toEqual({ n: 0, mean: null });
    expect(meanLogLoss([])).toEqual({
      n: 0,
      mean: null,
      clamp: DEFAULT_PROB_CLAMP,
    });
  });
});

describe('MLAB-1 scoring helpers — reliability', () => {
  it('bins synthetic rows without pooling empty strata inventively', () => {
    const fx = loadFixture();
    const table = reliabilityTable(fx.probabilityOutcomes);
    expect(table).toHaveLength(10);

    const bin01 = table.find((b) => b.lo === 0.1 && b.hi === 0.2)!;
    expect(bin01.n).toBe(1); // p=0.1
    expect(bin01.meanP).toBeCloseTo(0.1, 12);
    expect(bin01.observedRate).toBe(0);

    const bin07 = table.find((b) => b.lo === 0.7 && b.hi === 0.8)!;
    expect(bin07.n).toBe(2); // two p=0.7
    expect(bin07.meanP).toBeCloseTo(0.7, 12);
    expect(bin07.observedRate).toBeCloseTo(0.5, 12);

    const empty = table.find((b) => b.lo === 0.3 && b.hi === 0.4)!;
    expect(empty.n).toBe(0);
    expect(empty.meanP).toBeNull();
    expect(empty.observedRate).toBeNull();
  });
});

describe('MLAB-1 scoring helpers — no-vig / raw implied', () => {
  it('matches production twin for raw American implied', () => {
    expect(rawImpliedFromAmerican(-110)).toBeCloseTo(110 / 210, 12);
    expect(rawImpliedFromAmerican(150)).toBeCloseTo(100 / 250, 12);
    expect(rawImpliedFromAmerican(0)).toBeNull();
  });

  it('de-vigs synthetic American pairs proportionally', () => {
    const fx = loadFixture();
    for (const pair of fx.americanPairs) {
      const rawH = rawImpliedFromAmerican(pair.homeAmerican);
      const rawA = rawImpliedFromAmerican(pair.awayAmerican);
      expect(rawH).toBeCloseTo(pair.expectedRawHome, 12);
      expect(rawA).toBeCloseTo(pair.expectedRawAway, 12);

      const got = noVigPairFromAmericans(pair.homeAmerican, pair.awayAmerican);
      expect(got.ok).toBe(true);
      if (!got.ok) throw new Error('expected ok');
      expect(got.method).toBe('proportional_multiplicative_v1');
      expect(got.noVigHome).toBeCloseTo(pair.expectedNoVigHome, 12);
      expect(got.noVigAway).toBeCloseTo(pair.expectedNoVigAway, 12);
      expect(got.noVigHome + got.noVigAway).toBeCloseTo(1, 12);
      if (pair.expectedOverround != null) {
        expect(got.overround).toBeCloseTo(pair.expectedOverround, 12);
      }
    }
  });

  it('rejects incomplete American pairs', () => {
    const bad = noVigPairFromAmericans(0, -110);
    expect(bad.ok).toBe(false);
  });
});

describe('MLAB-1 scoring helpers — MAE/RMSE/bias + paired diffs', () => {
  it('summarizes synthetic margin errors', () => {
    const fx = loadFixture();
    const s = continuousErrorSummary(fx.marginErrors);
    expect(s.n).toBe(5);
    expect(s.mae).toBeCloseTo(fx.expectedMargin.mae, 12);
    expect(s.rmse).toBeCloseTo(fx.expectedMargin.rmse, 12);
    expect(s.bias).toBeCloseTo(fx.expectedMargin.bias, 12);
    expect(s.medianAe).toBeCloseTo(fx.expectedMargin.medianAe, 12);
  });

  it('computes paired model−market score diffs', () => {
    const fx = loadFixture();
    const paired = pairedScoreDiffs(fx.pairedScores);
    expect(paired.n).toBe(3);
    expect(paired.meanDiff).toBeCloseTo(fx.expectedPaired.meanDiff, 12);
    expect(paired.maeDiff).toBeCloseTo(fx.expectedPaired.maeDiff, 12);
  });
});

describe('MLAB-1 scoring helpers — availability validation', () => {
  it('accepts labeled synthetic frames', () => {
    const fx = loadFixture();
    const result = validateAvailabilityRows(fx.availabilityRows);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.counts.n).toBe(fx.availabilityRows.length);
    expect(result.counts.byFrame['F-full']).toBe(2);
    expect(result.counts.byFrame['F-avail']).toBe(1);
    expect(result.counts.byFrame['F-sel']).toBe(1);
    expect(result.counts.byFrame['F-off-sel']).toBe(1);
    expect(result.counts.byStatus.AVAILABLE).toBe(4);
    expect(result.counts.byStatus.NO_SELECTION).toBe(1);
  });

  it('rejects silent F-avail / F-sel misuse', () => {
    const fx = loadFixture();
    const result = validateAvailabilityRows(fx.availabilityInvalidRows);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('F-avail'))).toBe(true);
    expect(result.errors.some((e) => e.includes('F-sel'))).toBe(true);
  });
});

describe('MLAB-1 scoring helpers — non-wiring invariants', () => {
  it('module source stays free of DB/HTTP/capture side effects', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '../lib/mlab1-scoring-helpers.ts'),
      'utf8'
    );
    expect(src).not.toMatch(/\bprisma\b/i);
    expect(src).not.toMatch(/\bfetch\s*\(/);
    expect(src).not.toMatch(/process\.env/);
    expect(src).not.toMatch(/ml-cal-1-capture/);
    expect(src).not.toMatch(/from ['"].*market-line-helpers/);
  });
});
