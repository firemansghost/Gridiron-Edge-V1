/**
 * Unit checks for Shadow Model exact-JSON persistence verify helpers.
 * No network. No DB. Binary float8send hex contract (not ε-tolerance).
 */

import {
  PREDICTION_FLOAT8_KEYS,
  PREDICTION_NON_FLOAT_KEYS,
  assertPlannedFields,
  assertPlannedFloat8Hex,
  float8RoundTripEqual,
  float8SendHexEqual,
  float8SendHexFromNumber,
} from '../src/shadow-model-exact-json-persistence';

function hex(n: number): string {
  const buf = Buffer.alloc(8);
  buf.writeDoubleBE(n, 0);
  return buf.toString('hex');
}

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
    expect(float8SendHexFromNumber(17.85776555206062)).toBe('4031db9685f1bc5a');
    expect(float8SendHexFromNumber(-10.444187012774961)).toBe('c024e36c7aea5a50');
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
    expect(
      float8SendHexEqual(17.85776555206062, hex(17.8577655520606))
    ).toBe(false);
    expect(
      float8SendHexEqual(-10.444187012774961, hex(-10.444187012775))
    ).toBe(false);
    // Same planned bits match themselves (storage-matched W14 cases)
    expect(float8SendHexEqual(17.85776555206062, '4031db9685f1bc5a')).toBe(true);
    expect(float8SendHexEqual(-10.444187012774961, 'c024e36c7aea5a50')).toBe(true);
    expect(float8SendHexEqual(0.5, hex(0.6))).toBe(false);
    expect(float8SendHexEqual(1, 'not-hex')).toBe(false);
    expect(float8SendHexEqual(Number.NaN, hex(0))).toBe(false);
  });

  it('assertPlannedFloat8Hex accepts exact hex / null and rejects drift or material mismatch', () => {
    const planned = {
      modelValue: 17.85776555206062,
      edgeValue: -10.444187012774961,
      absEdgeValue: 10.444187012774961,
      selectedMarketLineValue: -13.5,
      canonicalMarketValue: -13.5,
      predictionPickValue: null as number | null,
    };
    expect(() =>
      assertPlannedFloat8Hex(
        {
          modelValue: '4031db9685f1bc5a',
          edgeValue: 'c024e36c7aea5a50',
          absEdgeValue: hex(10.444187012774961),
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
          absEdgeValue: hex(10.444187012774961),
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
          absEdgeValue: hex(10.444187012774961),
          selectedMarketLineValue: hex(-13.5),
          canonicalMarketValue: hex(-13.5),
          predictionPickValue: null,
        },
        planned
      )
    ).toThrow(/stored_planned_field_mismatch:edgeValue/);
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
    expect(float8RoundTripEqual(17.85776555206062, 17.8577655520606)).toBe(false);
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
      assertPlannedFloat8Hex({ modelValue: hex(18) }, { modelValue: 17.85776555206062 }, [
        'modelValue',
      ])
    ).toThrow('stored_planned_field_mismatch:modelValue');
  });
});
