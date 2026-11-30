/**
 * Unit checks for Shadow Model exact-JSON persistence verify helpers.
 * No network. No DB.
 */

import {
  assertPlannedFields,
  float8RoundTripEqual,
} from '../src/shadow-model-exact-json-persistence';

describe('shadow-model-exact-json-persistence float8 verify', () => {
  it('float8RoundTripEqual accepts PostgreSQL float8 display drift seen on W14 COMMIT', () => {
    expect(float8RoundTripEqual(17.85776555206062, 17.8577655520606)).toBe(true);
    expect(float8RoundTripEqual(7.172166204211389, 7.17216620421139)).toBe(true);
    expect(float8RoundTripEqual(23.928799024927358, 23.9287990249274)).toBe(true);
    expect(float8RoundTripEqual(-0.5724953380276894, -0.572495338027689)).toBe(true);
    // Roster edgeValue required >16×EPSILON (PG emitted ...012775 vs planned ...012774961)
    expect(float8RoundTripEqual(-10.444187012774961, -10.444187012775)).toBe(true);
    expect(float8RoundTripEqual(10.444187012774961, 10.444187012775)).toBe(true);
    expect(float8RoundTripEqual(null, null)).toBe(true);
    expect(float8RoundTripEqual(0.5, 0.6)).toBe(false);
  });

  it('assertPlannedFields accepts float8 scalar drift but rejects material numeric drift', () => {
    const planned = {
      modelValue: 17.85776555206062,
      edgeValue: 4.85776555206062,
      gameId: '2026-wk14-jacksonville-state-liberty',
    };
    expect(() =>
      assertPlannedFields(
        {
          model_value: 17.8577655520606,
          edge_value: 4.85776555206062,
          game_id: '2026-wk14-jacksonville-state-liberty',
        },
        planned,
        ['modelValue', 'edgeValue', 'gameId']
      )
    ).not.toThrow();

    expect(() =>
      assertPlannedFields(
        {
          model_value: 18.0,
          edge_value: 4.85776555206062,
          game_id: '2026-wk14-jacksonville-state-liberty',
        },
        planned,
        ['modelValue', 'edgeValue', 'gameId']
      )
    ).toThrow(/stored_planned_field_mismatch:modelValue/);
  });
});
