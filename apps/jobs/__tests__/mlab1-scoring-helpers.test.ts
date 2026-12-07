/**
 * MLAB-1 scoring helpers — synthetic fixture tests only.
 * No fitting, no prod wiring, no live evidence, no capture artifact scoring.
 * CONDITIONAL ACCEPT A–E follow-up coverage; outside frozen 615/627 inventory.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  DEFAULT_PROB_CLAMP,
  DEFAULT_RELIABILITY_BINS,
  MIN_ABS_AMERICAN_ODDS,
  MLAB1_SCORING_MODULE_ID,
  assertFiniteUnitInterval,
  assertReliabilityBins,
  assertStrictProbClamp,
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
  requireNonEmptyId,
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
    expect(() => assertReliabilityBins(DEFAULT_RELIABILITY_BINS)).not.toThrow();
    expect(() => assertStrictProbClamp(DEFAULT_PROB_CLAMP)).not.toThrow();
  });

  it('loads synthetic fixture marked liveAccepted=false', () => {
    const fx = loadFixture();
    expect(fx.schemaVersion).toBe('mlab1-scoring-synthetic-v1');
    expect(fx.liveAccepted).toBe(false);
  });
});

describe('MLAB-1 scoring helpers — A strict clamped log loss', () => {
  it('requires 0 < min < max < 1 (rejects endpoints, reversed, nonfinite, out-of-domain)', () => {
    expect(() => assertStrictProbClamp({ min: 0, max: 0.99 })).toThrow(
      /0 < min < max < 1/
    );
    expect(() => assertStrictProbClamp({ min: 0.01, max: 1 })).toThrow(
      /0 < min < max < 1/
    );
    expect(() => assertStrictProbClamp({ min: 0.5, max: 0.5 })).toThrow(
      /0 < min < max < 1/
    );
    expect(() => assertStrictProbClamp({ min: 0.8, max: 0.2 })).toThrow(
      /0 < min < max < 1/
    );
    expect(() =>
      assertStrictProbClamp({ min: Number.NaN, max: 0.99 })
    ).toThrow(/finite/);
    expect(() =>
      assertStrictProbClamp({ min: 0.01, max: Number.POSITIVE_INFINITY })
    ).toThrow(/finite/);
    expect(() => assertStrictProbClamp({ min: -0.1, max: 0.99 })).toThrow(
      /0 < min < max < 1/
    );
    expect(() => assertStrictProbClamp({ min: 0.01, max: 1.5 })).toThrow(
      /0 < min < max < 1/
    );
  });

  it('validates clamp even for empty aggregates and rejects invalid before compute', () => {
    expect(meanLogLoss([], DEFAULT_PROB_CLAMP)).toEqual({
      metric: 'clamped_log_loss',
      n: 0,
      mean: null,
      clamp: DEFAULT_PROB_CLAMP,
      clampHits: { low: 0, high: 0, total: 0 },
    });
    expect(() => meanLogLoss([], { min: 0, max: 1 })).toThrow(
      /0 < min < max < 1/
    );
    expect(() => meanLogLoss([], { min: 0.9, max: 0.1 })).toThrow(
      /0 < min < max < 1/
    );
    expect(() =>
      logLossObservation(0.5, 1, { min: 0, max: 0.99 })
    ).toThrow(/0 < min < max < 1/);
  });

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

  it('labels clamped log loss and discloses clamp-hit counts', () => {
    const rows: ProbabilityOutcomeRow[] = [
      { gameId: 'c1', p: 0, y: 1 }, // hits low → 0.01
      { gameId: 'c2', p: 1, y: 0 }, // hits high → 0.99
      { gameId: 'c3', p: 0.5, y: 1 }, // no hit
    ];
    const agg = meanLogLoss(rows);
    expect(agg.metric).toBe('clamped_log_loss');
    expect(agg.n).toBe(3);
    expect(agg.clampHits).toEqual({ low: 1, high: 1, total: 2 });
    expect(agg.mean).toBeCloseTo(
      (-Math.log(0.01) + -Math.log(0.01) + -Math.log(0.5)) / 3,
      12
    );
    expect(clampProbability(0)).toBe(0.01);
    expect(clampProbability(1)).toBe(0.99);
  });
});

describe('MLAB-1 scoring helpers — Brier / baseline log loss', () => {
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

  it('computes labeled mean log loss on fixture rows', () => {
    const fx = loadFixture();
    const agg = meanLogLoss(fx.probabilityOutcomes);
    expect(agg.metric).toBe('clamped_log_loss');
    expect(agg.n).toBe(8);
    expect(agg.mean).not.toBeNull();
    expect(agg.clamp).toEqual(DEFAULT_PROB_CLAMP);
    expect(agg.clampHits.total).toBe(0);
    expect(agg.mean!).toBeGreaterThan(0);
  });
});

describe('MLAB-1 scoring helpers — C reliability bins', () => {
  it('validates default bins and bins empty-row tables', () => {
    const empty = reliabilityTable([]);
    expect(empty).toHaveLength(10);
    expect(empty.every((b) => b.n === 0 && b.gameIds.length === 0)).toBe(true);
  });

  it('rejects malformed custom bins before rows (empty/nonfinite/width/gap/overlap/coverage)', () => {
    expect(() => assertReliabilityBins([])).toThrow(/non-empty/);
    expect(() =>
      assertReliabilityBins([{ lo: Number.NaN, hi: 0.5 }])
    ).toThrow(/finite/);
    expect(() => assertReliabilityBins([{ lo: 0, hi: 0 }])).toThrow(
      /positive width/
    );
    expect(() =>
      assertReliabilityBins([
        { lo: 0.1, hi: 0.5 },
        { lo: 0.5, hi: 1 },
      ])
    ).toThrow(/first\.lo must be 0/);
    expect(() =>
      assertReliabilityBins([
        { lo: 0, hi: 0.5 },
        { lo: 0.5, hi: 0.9 },
      ])
    ).toThrow(/last\.hi must be 1/);
    expect(() =>
      assertReliabilityBins([
        { lo: 0, hi: 0.4 },
        { lo: 0.5, hi: 1 },
      ])
    ).toThrow(/gaps\/overlaps/);
    expect(() =>
      assertReliabilityBins([
        { lo: 0, hi: 0.6 },
        { lo: 0.5, hi: 1 },
      ])
    ).toThrow(/gaps\/overlaps/);
    expect(() =>
      reliabilityTable([{ gameId: 'g', p: 0.5, y: 1 }], [
        { lo: 0, hi: 0.5 },
        { lo: 0.6, hi: 1 },
      ])
    ).toThrow(/gaps\/overlaps/);
  });

  it('bins synthetic rows with right-endpoint convention and gameIds', () => {
    const fx = loadFixture();
    const table = reliabilityTable(fx.probabilityOutcomes);
    const bin01 = table.find((b) => b.lo === 0.1 && b.hi === 0.2)!;
    expect(bin01.gameIds).toEqual(['syn-g7']);
    const bin09 = table.find((b) => b.lo === 0.9 && b.hi === 1.0)!;
    expect(bin09.n).toBe(1);
    expect(bin09.gameIds).toEqual(['syn-g6']);
    // p=1.0 would land in last closed bin
    const edge = reliabilityTable([{ gameId: 'edge-1', p: 1, y: 1 }], [
      { lo: 0, hi: 0.5 },
      { lo: 0.5, hi: 1 },
    ]);
    expect(edge[1]!.gameIds).toEqual(['edge-1']);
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

describe('MLAB-1 scoring helpers — American ±100 / no-vig', () => {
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
      const got = noVigPairFromAmericans(pair.homeAmerican, pair.awayAmerican);
      expect(got.ok).toBe(true);
      if (!got.ok) throw new Error('expected ok');
      expect(got.noVigHome).toBeCloseTo(pair.expectedNoVigHome, 12);
      expect(got.noVigAway).toBeCloseTo(pair.expectedNoVigAway, 12);
    }
  });
});

describe('MLAB-1 scoring helpers — B paired unique gameId', () => {
  it('rejects blank/whitespace IDs', () => {
    expect(() => requireNonEmptyId('', 'pairId')).toThrow(/blank\/whitespace/);
    expect(() => requireNonEmptyId('   ', 'gameId')).toThrow(/blank\/whitespace/);
    expect(() => requireNonEmptyId(' g1 ', 'gameId')).toThrow(/whitespace/);
    expect(() =>
      pairedScoreDiffs([
        { pairId: '  ', gameId: 'g1', modelScore: 0.1, marketScore: 0.2 },
      ])
    ).toThrow(/blank\/whitespace/);
  });

  it('computes paired diffs and rejects duplicate gameId even with distinct pairIds', () => {
    const fx = loadFixture();
    const paired = pairedScoreDiffs(fx.pairedScores);
    expect(paired.n).toBe(3);
    expect(paired.meanDiff).toBeCloseTo(fx.expectedPaired.meanDiff, 12);
    expect(paired.maeDiff).toBeCloseTo(fx.expectedPaired.maeDiff, 12);

    expect(() =>
      pairedScoreDiffs([
        {
          pairId: 'pair-a',
          gameId: 'same-game',
          modelScore: 0.1,
          marketScore: 0.2,
        },
        {
          pairId: 'pair-b',
          gameId: 'same-game',
          modelScore: 0.3,
          marketScore: 0.4,
        },
      ])
    ).toThrow(/duplicate gameId/);

    expect(() =>
      pairedScoreDiffs([
        {
          pairId: 'same-pair',
          gameId: 'g1',
          modelScore: 0.1,
          marketScore: 0.2,
        },
        {
          pairId: 'same-pair',
          gameId: 'g2',
          modelScore: 0.3,
          marketScore: 0.4,
        },
      ])
    ).toThrow(/duplicate pairId/);
  });

  it('summarizes synthetic margin errors', () => {
    const fx = loadFixture();
    const s = continuousErrorSummary(fx.marginErrors);
    expect(s.mae).toBeCloseTo(fx.expectedMargin.mae, 12);
    expect(s.rmse).toBeCloseTo(fx.expectedMargin.rmse, 12);
    expect(s.bias).toBeCloseTo(fx.expectedMargin.bias, 12);
    expect(s.medianAe).toBeCloseTo(fx.expectedMargin.medianAe, 12);
  });
});

describe('MLAB-1 scoring helpers — D availability vs scoring denominators', () => {
  it('accepts frames, keeps abstain forecast-eligible, exposes unique-game denominators', () => {
    const fx = loadFixture();
    const result = validateAvailabilityRows(fx.availabilityRows);
    expect(result.ok).toBe(true);
    expect(result.counts.byFrame['F-full']).toBe(3);
    // Frame membership ≠ unique games (syn-g1 appears in multiple frames).
    expect(result.counts.n).toBe(6);
    expect(result.counts.uniqueGames).toBe(4); // g1,g2,g9,g10
    expect(result.counts.forecastEligibleGames).toBe(3); // g1,g2,g9 (g10 MISSING)
    expect(result.counts.selectedGames).toBe(2); // g1 HOME, g9 AWAY
    expect(result.counts.bySelection.NO_SELECTION).toBe(2);
    expect(result.notes.some((n) => n.includes('not unique-game'))).toBe(true);
    expect(result.notes.some((n) => n.includes('Abstain'))).toBe(true);
    expect(result.notes.some((n) => n.includes('no ingestion expansion'))).toBe(
      true
    );
  });

  it('rejects p evidence on unavailable rows (finite or nonfinite)', () => {
    const badFinite = validateAvailabilityRows([
      {
        gameId: 'u1',
        frameId: 'F-full',
        predictionStatus: 'UNAVAILABLE',
        selectionSide: 'NO_SELECTION',
        p: 0.4,
        y: null,
      },
    ]);
    expect(badFinite.ok).toBe(false);
    expect(badFinite.errors[0]).toMatch(/probability evidence/);

    const badNonfinite = validateAvailabilityRows([
      {
        gameId: 'u2',
        frameId: 'F-full',
        predictionStatus: 'MISSING',
        selectionSide: 'NO_SELECTION',
        p: Number.NaN,
        y: null,
      },
    ]);
    // NaN is not null — treated as present evidence.
    expect(badNonfinite.ok).toBe(false);
    expect(badNonfinite.errors.some((e) => e.includes('probability evidence'))).toBe(
      true
    );
  });

  it('rejects F-avail/F-sel misuse and selection-on-missing', () => {
    const fx = loadFixture();
    const result = validateAvailabilityRows(fx.availabilityInvalidRows);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('F-avail'))).toBe(true);
    expect(result.errors.some((e) => e.includes('F-sel'))).toBe(true);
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
    expect(text).toMatch(/Assert frozen 615\/627 identities unchanged/);
  });
});
