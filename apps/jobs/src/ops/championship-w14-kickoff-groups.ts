/**
 * Read-only championship W14 kickoff groups (America/Chicago) from the
 * independently observed pre-window receipt inventory (10 games / 7 CT groups).
 *
 * Used to prove Phase A+ external-clock pulses attach to EVERY slot — not only
 * earliest-of-day. Does NOT modify championship capture coordinator / prediction pipeline.
 */

import { chicagoLocalToUtc } from './season-readiness-schedule';

/** Championship weekend kickoff slots (America/Chicago civil times). */
export const CHAMPIONSHIP_W14_KICKOFF_SLOTS_CT = [
  { chicagoSlot: '2026-12-04T17:00', games: 1, label: 'Fri 17:00 — JSU @ Liberty' },
  { chicagoSlot: '2026-12-04T18:00', games: 1, label: 'Fri 18:00' },
  { chicagoSlot: '2026-12-04T19:00', games: 2, label: 'Fri 19:00' },
  { chicagoSlot: '2026-12-04T20:00', games: 1, label: 'Fri 20:00' },
  { chicagoSlot: '2026-12-05T11:00', games: 2, label: 'Sat 11:00' },
  { chicagoSlot: '2026-12-05T15:00', games: 1, label: 'Sat 15:00' },
  { chicagoSlot: '2026-12-05T19:00', games: 2, label: 'Sat 19:00' },
] as const;

export function championshipW14KickoffsFixture(): Array<{
  gameId: string;
  kickoff: string;
  chicagoSlot: string;
}> {
  const rows: Array<{ gameId: string; kickoff: string; chicagoSlot: string }> =
    [];
  for (const slot of CHAMPIONSHIP_W14_KICKOFF_SLOTS_CT) {
    const [date, hm] = slot.chicagoSlot.split('T');
    const [year, month, day] = date.split('-').map(Number);
    const [hour, minute] = hm.split(':').map(Number);
    const utc = chicagoLocalToUtc({ year, month, day, hour, minute });
    for (let i = 0; i < slot.games; i += 1) {
      rows.push({
        gameId: `w14-${slot.chicagoSlot.replace(/[:T]/g, '')}-${i + 1}`,
        kickoff: utc.toISOString(),
        chicagoSlot: slot.chicagoSlot,
      });
    }
  }
  return rows;
}
