/**
 * MLAB-1 scoring helpers — synthetic fixture tests only.
 * No fitting, no prod wiring, no live evidence, no capture artifact scoring.
 * CONDITIONAL ACCEPT A–E coverage; outside frozen 615/627 inventory.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  DEFAULT_PROB_CLAMP,
  DEFAULT_RELIABILITY_BINS,
  MIN_ABS_AMERICAN_ODDS,
  MLAB1_SCORING_MODULE_ID,
  assertFiniteUnitInterval,
  brierObservation,
  clampProbability,
  continuousErrorSummary,
  isValidAmericanOdds,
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
  type PairedScoreRow,
  type ProbabilityOutcomeRow,
} from '../lib/mlab1-scoring-helpers';

const FIXTURE_PATH = path.join(
  __dirname,
  'fixtures/mlab1-scoring/synthetic-probability-outcomes.json'
);

const INTEGRATED_REGRESSION_CONTRACT = path.join(
  __dirname,
  '../../../tools/ci/ml-cal-1-integrated-regression-contract-v1.json'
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
  invalidAmericans: number[];
  marginErrors: number[];
  expectedMargin: {
    mae: number;
    rmse: number;
    bias: number;
    medianAe: number;
  };
  pairedScores: PairedScoreRow[];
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
    expect(MIN_ABS_AMERICAN_ODDS).toBe(100);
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

describe('MLAB-1 scoring helpers — A finite [0,1] before clamp', () => {
  it('rejects non-finite and out-of-range p before clamp', () => {
    expect(() => assertFiniteUnitInterval(Number.NaN)).toThrow(/finite/);
    expect(() => assertFiniteUnitInterval(Number.POSITIVE_INFINITY)).toThrow(
      /finite/
    );
    expect(() => assertFiniteUnitInterval(-0.01)).toThrow(/\[0,1\]/);
    expect(() => assertFiniteUnitInterval(1.01)).toThrow(/\[0,1\]/);
    expect(() => clampProbability(-0.5)).toThrow(/\[0,1\]/);
    expect(() => clampProbability(1.5)).toThrow(/\[0,1\]/);
    expect(() => brierObservation(-0.1, 1)).toThrow(/\[0,1\]/);
    expect(() => logLossObservation(1.2, 0)).toThrow(/\[0,1\]/);
  });

  it('clamps only after unit-interval validation (0 → 0.01, 1 → 0.99)', () => {
    expect(clampProbability(0)).toBe(0.01);
    expect(clampProbability(1)).toBe(0.99);
    expect(clampProbability(0.5)).toBe(0.5);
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
    expect(logLossObservation(0.7, 1)).toBeCloseTo(-Math.log(0.7), 12);
    expect(logLossObservation(0, 1)).toBeCloseTo(-Math.log(0.01), 12);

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

describe('MLAB-1 scoring helpers — D reliability paired IDs', () => {
  it('bins synthetic rows and retains gameIds per bin', () => {
    const fx = loadFixture();
    const table = reliabilityTable(fx.probabilityOutcomes);
    expect(table).toHaveLength(10);

    const bin01 = table.find((b) => b.lo === 0.1 && b.hi === 0.2)!;
    expect(bin01.n).toBe(1);
    expect(bin01.gameIds).toEqual(['syn-g7']);
    expect(bin01.meanP).toBeCloseTo(0.1, 12);
    expect(bin01.observedRate).toBe(0);

    const bin07 = table.find((b) => b.lo === 0.7 && b.hi === 0.8)!;
    expect(bin07.n).toBe(2);
    expect(bin07.gameIds).toEqual(['syn-g1', 'syn-g2']);
    expect(bin07.meanP).toBeCloseTo(0.7, 12);
    expect(bin07.observedRate).toBeCloseTo(0.5, 12);

    const empty = table.find((b) => b.lo === 0.3 && b.hi === 0.4)!;
    expect(empty.n).toBe(0);
    expect(empty.gameIds).toEqual([]);
    expect(empty.meanP).toBeNull();
    expect(empty.observedRate).toBeNull();
  });

  it('rejects missing or duplicate gameIds in reliability', () => {
    expect(() =>
      reliabilityTable([{ p: 0.5, y: 1 } as ProbabilityOutcomeRow])
    ).toThrow(/gameId/);
    expect(() =>
      reliabilityTable([
        { gameId: 'dup', p: 0.4, y: 0 },
        { gameId: 'dup', p: 0.6, y: 1 },
      ])
    ).toThrow(/duplicate gameId/);
  });
});

describe('MLAB-1 scoring helpers — B American ±100', () => {
  it('accepts ±100 even-money and rejects |odds|<100', () => {
    expect(isValidAmericanOdds(100)).toBe(true);
    expect(isValidAmericanOdds(-100)).toBe(true);
    expect(rawImpliedFromAmerican(100)).toBeCloseTo(0.5, 12);
    expect(rawImpliedFromAmerican(-100)).toBeCloseTo(0.5, 12);

    const fx = loadFixture();
    for (const bad of fx.invalidAmericans) {
      expect(isValidAmericanOdds(bad)).toBe(false);
      expect(rawImpliedFromAmerican(bad)).toBeNull();
    }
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

  it('rejects incomplete / sub-100 American pairs', () => {
    expect(noVigPairFromAmericans(0, -110).ok).toBe(false);
    expect(noVigPairFromAmericans(50, -110).ok).toBe(false);
    expect(noVigPairFromAmericans(-100, 99).ok).toBe(false);
  });
});

describe('MLAB-1 scoring helpers — MAE/RMSE/bias + D paired diffs', () => {
  it('summarizes synthetic margin errors', () => {
    const fx = loadFixture();
    const s = continuousErrorSummary(fx.marginErrors);
    expect(s.n).toBe(5);
    expect(s.mae).toBeCloseTo(fx.expectedMargin.mae, 12);
    expect(s.rmse).toBeCloseTo(fx.expectedMargin.rmse, 12);
    expect(s.bias).toBeCloseTo(fx.expectedMargin.bias, 12);
    expect(s.medianAe).toBeCloseTo(fx.expectedMargin.medianAe, 12);
  });

  it('computes paired model−market score diffs with pairId', () => {
    const fx = loadFixture();
    const paired = pairedScoreDiffs(fx.pairedScores);
    expect(paired.n).toBe(3);
    expect(paired.meanDiff).toBeCloseTo(fx.expectedPaired.meanDiff, 12);
    expect(paired.maeDiff).toBeCloseTo(fx.expectedPaired.maeDiff, 12);
    expect(paired.diffs.map((d) => d.pairId)).toEqual([
      'pair-syn-g1-model-market',
      'pair-syn-g2-model-market',
      'pair-syn-g3-model-market',
    ]);
  });

  it('rejects missing or duplicate pairIds', () => {
    expect(() =>
      pairedScoreDiffs([
        {
          pairId: '',
          gameId: 'g1',
          modelScore: 0.1,
          marketScore: 0.2,
        },
      ])
    ).toThrow(/pairId/);
    expect(() =>
      pairedScoreDiffs([
        {
          pairId: 'same',
          gameId: 'g1',
          modelScore: 0.1,
          marketScore: 0.2,
        },
        {
          pairId: 'same',
          gameId: 'g2',
          modelScore: 0.3,
          marketScore: 0.4,
        },
      ])
    ).toThrow(/duplicate pairId/);
  });
});

describe('MLAB-1 scoring helpers — C availability vs selection', () => {
  it('accepts labeled synthetic frames with independent selection', () => {
    const fx = loadFixture();
    const result = validateAvailabilityRows(fx.availabilityRows);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.counts.n).toBe(fx.availabilityRows.length);
    expect(result.counts.byFrame['F-full']).toBe(3);
    expect(result.counts.byFrame['F-avail']).toBe(1);
    expect(result.counts.byFrame['F-sel']).toBe(1);
    expect(result.counts.byFrame['F-off-sel']).toBe(1);
    expect(result.counts.byStatus.AVAILABLE).toBe(5);
    expect(result.counts.byStatus.MISSING).toBe(1);
    expect(result.counts.bySelection.NO_SELECTION).toBe(2);
    expect(result.counts.bySelection.HOME).toBe(3);
    expect(result.counts.bySelection.AWAY).toBe(1);
  });

  it('rejects F-avail/F-sel misuse and selection-on-missing', () => {
    const fx = loadFixture();
    const result = validateAvailabilityRows(fx.availabilityInvalidRows);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('F-avail'))).toBe(true);
    expect(result.errors.some((e) => e.includes('F-sel'))).toBe(true);
    expect(
      result.errors.some((e) => e.includes('cannot carry a selected side'))
    ).toBe(true);
  });

  it('rejects predictionStatus that encodes selection', () => {
    const result = validateAvailabilityRows([
      {
        gameId: 'legacy-no-sel-status',
        frameId: 'F-full',
        // @ts-expect-error intentional invalid availability encoding
        predictionStatus: 'NO_SELECTION',
        selectionSide: 'NO_SELECTION',
        p: 0.5,
        y: 0,
      },
    ]);
    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/availability only/);
  });
});

describe('MLAB-1 scoring helpers — E dedicated CI / keep 615/627', () => {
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

  it('does not alter frozen ML-CAL integrated-regression 615/627 identities', () => {
    const contract = JSON.parse(
      fs.readFileSync(INTEGRATED_REGRESSION_CONTRACT, 'utf8')
    ) as {
      identity_count: number;
      identity_sha256: string;
      original_frozen_identity_count: number;
      original_frozen_identity_sha256: string;
    };
    expect(contract.original_frozen_identity_count).toBe(615);
    expect(contract.original_frozen_identity_sha256).toBe(
      '570374d81a866127d8017d146e173555df5318854d5944e197680cd74e921edb'
    );
    expect(contract.identity_count).toBe(627);
    expect(contract.identity_sha256).toBe(
      'a770b88063ccbb115057dd204de043800136d8041005769ffa81cbf55cf37500'
    );
  });

  it('ships a dedicated workflow outside the 615/627 inventory', () => {
    const wf = path.join(
      __dirname,
      '../../../.github/workflows/test-mlab1-scoring-helpers-v1.yml'
    );
    expect(fs.existsSync(wf)).toBe(true);
    const text = fs.readFileSync(wf, 'utf8');
    expect(text).toMatch(/mlab1-scoring-helpers\.test\.ts/);
    expect(text).toMatch(/outside the frozen ML-CAL-1 integrated-regression/);
    // May *read* the contract to assert digests — must not rewrite or inventory-join it.
    expect(text).not.toMatch(/identity_count\s*[:=]/);
    expect(text).toMatch(/Assert frozen 615\/627 identities unchanged/);
  });
});
