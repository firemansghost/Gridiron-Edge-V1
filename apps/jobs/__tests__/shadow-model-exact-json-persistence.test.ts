/**
 * Unit checks for Shadow Model exact-JSON persistence verify helpers.
 * No network. No DB. Binary float8send hex contract (not ε-tolerance).
 */

import {
  PREDICTION_FLOAT8_KEYS,
  PREDICTION_NON_FLOAT_KEYS,
  assertPlannedFields,
  assertPlannedFloat8Hex,
  assertPlannedFloat8Transportable,
  float8RoundTripEqual,
  float8SendHexEqual,
  float8SendHexFromNumber,
} from '../src/shadow-model-exact-json-persistence';

function hex(n: number): string {
  const buf = Buffer.alloc(8);
  buf.writeDoubleBE(n, 0);
  return buf.toString('hex');
}

function ulpAdjacent(n: number): number {
  const buf = Buffer.alloc(8);
  buf.writeDoubleBE(n, 0);
  const bits = buf.readBigUInt64BE(0);
  buf.writeBigUInt64BE(bits ^ BigInt(1), 0);
  return buf.readDoubleBE(0);
}

const W14_MODEL = 17.85776555206062;
const W14_EDGE = -10.444187012774961;
const W14_ABS = 10.444187012774961;

describe('shadow-model-exact-json-persistence float8 binary verify', () => {
  it('exposes Float allowlist and excludes those keys from non-float exact path', () => {
    expect([...PREDICTION_FLOAT8_KEYS].sort()).toEqual(
      [
        'absEdgeValue',
        'canonicalMarketValue',
        'edgeValue',
        'modelValue',
        'predictionPickValue',
        'selectedMarketLineValue',
      ].sort()
    );
    for (const key of PREDICTION_FLOAT8_KEYS) {
      expect(PREDICTION_NON_FLOAT_KEYS).not.toContain(key);
    }
    expect(PREDICTION_NON_FLOAT_KEYS).toContain('season');
    expect(PREDICTION_NON_FLOAT_KEYS).toContain('marketAgeSeconds');
    expect(PREDICTION_NON_FLOAT_KEYS).toContain('inputHash');
    expect(PREDICTION_NON_FLOAT_KEYS).toContain('gameId');
  });

  it('float8SendHexFromNumber is big-endian IEEE bits; rejects nonfinite', () => {
    expect(float8SendHexFromNumber(W14_MODEL)).toBe('4031db9685f1bc5a');
    expect(float8SendHexFromNumber(W14_EDGE)).toBe('c024e36c7aea5a50');
    expect(float8SendHexFromNumber(0)).toBe('0000000000000000');
    expect(float8SendHexFromNumber(-0)).toBe('8000000000000000');
    expect(() => float8SendHexFromNumber(Number.NaN)).toThrow(/float8_hex_nonfinite/);
    expect(() => float8SendHexFromNumber(Number.POSITIVE_INFINITY)).toThrow(/float8_hex_nonfinite/);
    expect(() => float8SendHexFromNumber(Number.NEGATIVE_INFINITY)).toThrow(/float8_hex_nonfinite/);
  });

  it('float8SendHexEqual: null, ±0, exact match, material mismatch, bad hex', () => {
    expect(float8SendHexEqual(null, null)).toBe(true);
    expect(float8SendHexEqual(null, hex(0))).toBe(false);
    expect(float8SendHexEqual(0, null)).toBe(false);
    expect(float8SendHexEqual(0, hex(0))).toBe(true);
    expect(float8SendHexEqual(-0, hex(-0))).toBe(true);
    expect(float8SendHexEqual(0, hex(-0))).toBe(false);
    expect(float8SendHexEqual(-0, hex(0))).toBe(false);
    // row_to_json display drift must NOT pass binary equality
    expect(float8SendHexEqual(W14_MODEL, hex(17.8577655520606))).toBe(false);
    expect(float8SendHexEqual(W14_EDGE, hex(-10.444187012775))).toBe(false);
    // Adjacent representable float8 (1 ULP) must not match
    expect(float8SendHexEqual(W14_MODEL, hex(ulpAdjacent(W14_MODEL)))).toBe(false);
    // Same planned bits match themselves (storage-matched W14 cases)
    expect(float8SendHexEqual(W14_MODEL, '4031db9685f1bc5a')).toBe(true);
    expect(float8SendHexEqual(W14_EDGE, 'c024e36c7aea5a50')).toBe(true);
    expect(float8SendHexEqual(0.5, hex(0.6))).toBe(false);
    expect(float8SendHexEqual(1, 'not-hex')).toBe(false);
    expect(float8SendHexEqual(Number.NaN, hex(0))).toBe(false);
    expect(float8SendHexEqual(undefined, null)).toBe(false);
  });

  it('assertPlannedFloat8Hex accepts exact hex / null and rejects drift or material mismatch', () => {
    const planned = {
      modelValue: W14_MODEL,
      edgeValue: W14_EDGE,
      absEdgeValue: W14_ABS,
      selectedMarketLineValue: -13.5,
      canonicalMarketValue: -13.5,
      predictionPickValue: null as number | null,
    };
    expect(() =>
      assertPlannedFloat8Hex(
        {
          modelValue: '4031db9685f1bc5a',
          edgeValue: 'c024e36c7aea5a50',
          absEdgeValue: hex(W14_ABS),
          selectedMarketLineValue: hex(-13.5),
          canonicalMarketValue: hex(-13.5),
          predictionPickValue: null,
        },
        planned
      )
    ).not.toThrow();

    expect(() =>
      assertPlannedFloat8Hex(
        {
          modelValue: hex(17.8577655520606), // display reparse bits
          edgeValue: 'c024e36c7aea5a50',
          absEdgeValue: hex(W14_ABS),
          selectedMarketLineValue: hex(-13.5),
          canonicalMarketValue: hex(-13.5),
          predictionPickValue: null,
        },
        planned
      )
    ).toThrow(/stored_planned_field_mismatch:modelValue/);

    expect(() =>
      assertPlannedFloat8Hex(
        {
          modelValue: '4031db9685f1bc5a',
          edgeValue: hex(0.5),
          absEdgeValue: hex(W14_ABS),
          selectedMarketLineValue: hex(-13.5),
          canonicalMarketValue: hex(-13.5),
          predictionPickValue: null,
        },
        planned
      )
    ).toThrow(/stored_planned_field_mismatch:edgeValue/);

    expect(() =>
      assertPlannedFloat8Hex(
        {
          modelValue: hex(ulpAdjacent(W14_MODEL)),
          edgeValue: 'c024e36c7aea5a50',
          absEdgeValue: hex(W14_ABS),
          selectedMarketLineValue: hex(-13.5),
          canonicalMarketValue: hex(-13.5),
          predictionPickValue: null,
        },
        planned
      )
    ).toThrow(/stored_planned_field_mismatch:modelValue/);
  });

  it('assertPlannedFloat8Hex fails closed on missing evidence even when planned is NULL', () => {
    const plannedNull = {
      modelValue: null as number | null,
      edgeValue: null as number | null,
      absEdgeValue: null as number | null,
      selectedMarketLineValue: null as number | null,
      canonicalMarketValue: null as number | null,
      predictionPickValue: null as number | null,
    };
    // Explicit SQL NULL for every key is OK.
    expect(() =>
      assertPlannedFloat8Hex(
        {
          modelValue: null,
          edgeValue: null,
          absEdgeValue: null,
          selectedMarketLineValue: null,
          canonicalMarketValue: null,
          predictionPickValue: null,
        },
        plannedNull
      )
    ).not.toThrow();

    // Absent key ≠ NULL
    expect(() =>
      assertPlannedFloat8Hex(
        {
          edgeValue: null,
          absEdgeValue: null,
          selectedMarketLineValue: null,
          canonicalMarketValue: null,
          predictionPickValue: null,
        },
        plannedNull
      )
    ).toThrow(/stored_planned_float8_missing_evidence:modelValue/);

    // Present but undefined ≠ NULL
    expect(() =>
      assertPlannedFloat8Hex(
        {
          modelValue: undefined as unknown as null,
          edgeValue: null,
          absEdgeValue: null,
          selectedMarketLineValue: null,
          canonicalMarketValue: null,
          predictionPickValue: null,
        },
        plannedNull
      )
    ).toThrow(/stored_planned_float8_missing_evidence:modelValue/);
  });

  it('assertPlannedFloat8Transportable allows +0/null/finite; rejects −0 and nonfinite', () => {
    expect(() =>
      assertPlannedFloat8Transportable({
        modelValue: 0,
        edgeValue: null,
        absEdgeValue: W14_ABS,
        selectedMarketLineValue: -13.5,
        canonicalMarketValue: -13.5,
        predictionPickValue: null,
      })
    ).not.toThrow();

    expect(() =>
      assertPlannedFloat8Transportable({
        modelValue: -0,
        edgeValue: null,
        absEdgeValue: null,
        selectedMarketLineValue: null,
        canonicalMarketValue: null,
        predictionPickValue: null,
      })
    ).toThrow(/planned_float8_signed_zero_unsupported:modelValue/);

    expect(() =>
      assertPlannedFloat8Transportable({
        modelValue: Number.NaN,
        edgeValue: null,
        absEdgeValue: null,
        selectedMarketLineValue: null,
        canonicalMarketValue: null,
        predictionPickValue: null,
      })
    ).toThrow(/planned_float8_nonfinite:modelValue/);

    expect(() =>
      assertPlannedFloat8Transportable({
        modelValue: Number.POSITIVE_INFINITY,
        edgeValue: null,
        absEdgeValue: null,
        selectedMarketLineValue: null,
        canonicalMarketValue: null,
        predictionPickValue: null,
      })
    ).toThrow(/planned_float8_nonfinite:modelValue/);

    expect(() =>
      assertPlannedFloat8Transportable({
        modelValue: '1' as unknown as number,
        edgeValue: null,
        absEdgeValue: null,
        selectedMarketLineValue: null,
        canonicalMarketValue: null,
        predictionPickValue: null,
      })
    ).toThrow(/planned_float8_type:modelValue/);
  });

  it('assertPlannedFields keeps ints/IDs/hashes exact and refuses Float allowlist keys', () => {
    expect(() =>
      assertPlannedFields(
        {
          season: 2026,
          week: 14,
          market_age_seconds: 388,
          game_id: '2026-wk14-jacksonville-state-liberty',
          input_hash: 'a'.repeat(64),
        },
        {
          season: 2026,
          week: 14,
          marketAgeSeconds: 388,
          gameId: '2026-wk14-jacksonville-state-liberty',
          inputHash: 'a'.repeat(64),
        },
        ['season', 'week', 'marketAgeSeconds', 'gameId', 'inputHash']
      )
    ).not.toThrow();

    expect(() =>
      assertPlannedFields({ season: 2026 }, { season: 2027 }, ['season'])
    ).toThrow(/stored_planned_field_mismatch:season/);

    expect(() =>
      assertPlannedFields(
        { input_hash: 'a'.repeat(64) },
        { inputHash: 'b'.repeat(64) },
        ['inputHash']
      )
    ).toThrow(/stored_planned_field_mismatch:inputHash/);

    expect(() =>
      assertPlannedFields({ model_value: 1 }, { modelValue: 1 }, ['modelValue'])
    ).toThrow(/float8_key_requires_hex_verify:modelValue/);
  });

  it('deprecated float8RoundTripEqual is exact-only (no ε widen)', () => {
    expect(float8RoundTripEqual(W14_MODEL, 17.8577655520606)).toBe(false);
    expect(float8RoundTripEqual(0.5, 0.6)).toBe(false);
    expect(float8RoundTripEqual(1, 1)).toBe(true);
    expect(float8RoundTripEqual(null, null)).toBe(true);
    expect(float8RoundTripEqual(0, -0)).toBe(false);
  });
});

describe('shadow-model-exact-json-persistence rollback contract (unit)', () => {
  it('float hex mismatch throws the same stored_planned_field_mismatch used by capture rollback', () => {
    // capture-shadow path: verifyExactShadowWrite throw inside Serializable $transaction → rolledBack
    expect(() =>
      assertPlannedFloat8Hex({ modelValue: hex(18) }, { modelValue: W14_MODEL }, [
        'modelValue',
      ])
    ).toThrow('stored_planned_field_mismatch:modelValue');
  });
});
