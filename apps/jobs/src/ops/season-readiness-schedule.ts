/**
 * Phase A+ — America/Chicago cadence + external-clock pulse planning.
 *
 * Scheduling ENABLEMENT is intentionally DISABLED in this PR.
 * Cron examples are documentation only; narrow Stage C/D pulses must not
 * depend on exact GitHub Actions cron timing — use externalClockPulsePlan.
 *
 * No Prisma. No mutations. No provider calls.
 */

import {
  SCORE_GRACE_HOURS,
  STAGE_C_CLOSE_MINUTES,
  STAGE_C_OPEN_MINUTES,
  STAGE_D_MINUTES,
  formatAmericaChicagoLabel,
} from './season-readiness-audit';

/** Explicit kill-switch — enablement requires a separate ACCEPT PR. */
export const PHASE_A_PLUS_SCHEDULE_ENABLED = false as const;

export const OPS_TIMEZONE = 'America/Chicago' as const;
export const MONDAY_WEEKLY_LOCAL_HOUR = 9 as const;
export const CHAMPIONSHIP_DAILY_LOCAL_HOUR = 8 as const;
export const PRE_KICKOFF_LEAD_MINUTES = 90 as const;
export const MISSING_RUN_SLACK_HOURS = 2 as const;

export type CadenceKind =
  | 'monday_weekly'
  | 'championship_daily'
  | 'pre_kickoff_pulse'
  | 'post_kickoff_pulse'
  | 'manual'
  | 'offseason_pause';

export interface ChicagoParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: string;
  offset: string;
  /** YYYY-MM-DD in America/Chicago */
  calendarDate: string;
}

export interface KickoffGroup {
  /** America/Chicago calendar date of this kickoff slot */
  chicagoDate: string;
  /** America/Chicago local slot key YYYY-MM-DDTHH:MM (minute precision) */
  chicagoSlot: string;
  /** Shared kickoff instant for this group (UTC ISO) */
  earliestKickoffUtc: string;
  kickoffsUtc: string[];
  gameIds: string[];
}

export interface ExternalClockPulse {
  kind: 'pre_kickoff_pulse' | 'post_kickoff_pulse' | 'stage_c_window' | 'stage_d_open';
  chicagoDate: string;
  chicagoSlot: string;
  earliestKickoffUtc: string;
  windowStartUtc: string;
  windowEndUtc: string;
  /** True when asOf is inside [start, end) */
  due: boolean;
  note: string;
  gameIds: string[];
}

export interface CadenceDecision {
  asOfUtc: string;
  asOfAmericaChicagoLabel: string;
  scheduleEnabled: typeof PHASE_A_PLUS_SCHEDULE_ENABLED;
  inSeason: boolean;
  championshipDailyActive: boolean;
  offseasonPause: boolean;
  expectedCadences: CadenceKind[];
  kickoffGroups: KickoffGroup[];
  externalClockPulses: ExternalClockPulse[];
  /** Cron strings are illustrative only — not wired while scheduleEnabled=false */
  illustrativeCronUtc: {
    mondayWeeklyApprox: string;
    championshipDailyApprox: string;
    note: string;
  };
}

function partsInChicago(asOf: Date): ChicagoParts {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: OPS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hour12: false,
    timeZoneName: 'shortOffset',
  });
  const bag: Record<string, string> = {};
  for (const p of fmt.formatToParts(asOf)) {
    if (p.type !== 'literal') bag[p.type] = p.value;
  }
  // hour12:false can emit "24" for midnight in some engines — normalize.
  let hour = Number(bag.hour);
  if (hour === 24) hour = 0;
  return {
    year: Number(bag.year),
    month: Number(bag.month),
    day: Number(bag.day),
    hour,
    minute: Number(bag.minute),
    second: Number(bag.second),
    weekday: bag.weekday,
    offset: bag.timeZoneName || 'GMT',
    calendarDate: `${bag.year}-${bag.month}-${bag.day}`,
  };
}

export function getChicagoParts(asOf: Date): ChicagoParts {
  return partsInChicago(asOf);
}

/**
 * Convert a civil America/Chicago datetime to UTC Date.
 * Handles CST/CDT by probing the zone offset at the candidate instant.
 */
export function chicagoLocalToUtc(input: {
  year: number;
  month: number;
  day: number;
  hour?: number;
  minute?: number;
  second?: number;
}): Date {
  const hour = input.hour ?? 0;
  const minute = input.minute ?? 0;
  const second = input.second ?? 0;
  // First guess: treat as UTC, then correct by observed Chicago offset.
  const guess = new Date(
    Date.UTC(input.year, input.month - 1, input.day, hour, minute, second)
  );
  const parts = partsInChicago(guess);
  const asChicagoMs = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );
  const desiredMs = Date.UTC(
    input.year,
    input.month - 1,
    input.day,
    hour,
    minute,
    second
  );
  const corrected = new Date(guess.getTime() + (desiredMs - asChicagoMs));
  // Second pass for DST boundary edge cases.
  const parts2 = partsInChicago(corrected);
  const asChicagoMs2 = Date.UTC(
    parts2.year,
    parts2.month - 1,
    parts2.day,
    parts2.hour,
    parts2.minute,
    parts2.second
  );
  return new Date(corrected.getTime() + (desiredMs - asChicagoMs2));
}

export function isMondayInChicago(asOf: Date): boolean {
  return partsInChicago(asOf).weekday === 'Mon';
}

/**
 * Group kickoffs by America/Chicago local minute slot.
 * Championship weekends have multiple same-day slots (17:00, 18:00, …) —
 * each slot gets its own external-clock Stage C/D windows (not only earliest-of-day).
 */
export function groupKickoffsByChicagoSlot(
  kickoffs: Array<{ gameId: string; kickoff: Date | string }>
): KickoffGroup[] {
  const bySlot = new Map<
    string,
    {
      chicagoDate: string;
      kickoffsUtc: string[];
      gameIds: string[];
      earliest: number;
    }
  >();
  for (const row of kickoffs) {
    const d = row.kickoff instanceof Date ? row.kickoff : new Date(row.kickoff);
    if (!Number.isFinite(d.getTime())) continue;
    const p = partsInChicago(d);
    const hh = String(p.hour).padStart(2, '0');
    const mm = String(p.minute).padStart(2, '0');
    const slot = `${p.calendarDate}T${hh}:${mm}`;
    const cur = bySlot.get(slot) || {
      chicagoDate: p.calendarDate,
      kickoffsUtc: [],
      gameIds: [],
      earliest: Number.POSITIVE_INFINITY,
    };
    cur.kickoffsUtc.push(d.toISOString());
    cur.gameIds.push(row.gameId);
    cur.earliest = Math.min(cur.earliest, d.getTime());
    bySlot.set(slot, cur);
  }
  return [...bySlot.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([chicagoSlot, g]) => ({
      chicagoDate: g.chicagoDate,
      chicagoSlot,
      earliestKickoffUtc: new Date(g.earliest).toISOString(),
      kickoffsUtc: g.kickoffsUtc.sort(),
      gameIds: g.gameIds,
    }));
}

/** @deprecated Prefer groupKickoffsByChicagoSlot — day grouping collapses multi-slot days. */
export function groupKickoffsByChicagoDay(
  kickoffs: Array<{ gameId: string; kickoff: Date | string }>
): KickoffGroup[] {
  return groupKickoffsByChicagoSlot(kickoffs);
}

/**
 * External-clock pulses for narrow Stage C/D and score-grace windows.
 * Callers (operator / agent / future enablement) should trigger workflow_dispatch
 * when `due` — do NOT encode these as precise GHA cron.
 */
export function externalClockPulsePlan(input: {
  asOf: Date;
  kickoffs: Array<{ gameId: string; kickoff: Date | string }>;
  preKickoffLeadMinutes?: number;
  scoreGraceHours?: number;
}): ExternalClockPulse[] {
  const lead = input.preKickoffLeadMinutes ?? PRE_KICKOFF_LEAD_MINUTES;
  const graceH = input.scoreGraceHours ?? SCORE_GRACE_HOURS;
  const asOfMs = input.asOf.getTime();
  const groups = groupKickoffsByChicagoSlot(input.kickoffs);
  const pulses: ExternalClockPulse[] = [];

  for (const g of groups) {
    const kickMs = Date.parse(g.earliestKickoffUtc);
    const base = {
      chicagoDate: g.chicagoDate,
      chicagoSlot: g.chicagoSlot,
      earliestKickoffUtc: g.earliestKickoffUtc,
      gameIds: [...g.gameIds],
    };
    const preStart = kickMs - lead * 60_000;
    const preEnd = kickMs - STAGE_C_OPEN_MINUTES * 60_000;
    pulses.push({
      ...base,
      kind: 'pre_kickoff_pulse',
      windowStartUtc: new Date(preStart).toISOString(),
      windowEndUtc: new Date(preEnd).toISOString(),
      due: asOfMs >= preStart && asOfMs < preEnd,
      note: `slot ${g.chicagoSlot}: T-${lead}m → Stage C open (T-${STAGE_C_OPEN_MINUTES}m); external clock`,
    });

    const stageCStart = kickMs - STAGE_C_OPEN_MINUTES * 60_000;
    const stageCEnd = kickMs - STAGE_C_CLOSE_MINUTES * 60_000;
    pulses.push({
      ...base,
      kind: 'stage_c_window',
      windowStartUtc: new Date(stageCStart).toISOString(),
      windowEndUtc: new Date(stageCEnd).toISOString(),
      due: asOfMs >= stageCStart && asOfMs < stageCEnd,
      note: `slot ${g.chicagoSlot}: Stage C T-${STAGE_C_OPEN_MINUTES}→T-${STAGE_C_CLOSE_MINUTES}m; never invent closings`,
    });

    const stageDOpen = kickMs - STAGE_D_MINUTES * 60_000;
    const stageDEnd = kickMs;
    pulses.push({
      ...base,
      kind: 'stage_d_open',
      windowStartUtc: new Date(stageDOpen).toISOString(),
      windowEndUtc: new Date(stageDEnd).toISOString(),
      due: asOfMs >= stageDOpen && asOfMs < stageDEnd,
      note: `slot ${g.chicagoSlot}: Stage D open from T-${STAGE_D_MINUTES}m; external clock`,
    });

    const postStart = kickMs + graceH * 3_600_000;
    const postEnd = postStart + 2 * 3_600_000; // 2h observation band after grace
    pulses.push({
      ...base,
      kind: 'post_kickoff_pulse',
      windowStartUtc: new Date(postStart).toISOString(),
      windowEndUtc: new Date(postEnd).toISOString(),
      due: asOfMs >= postStart && asOfMs < postEnd,
      note: `slot ${g.chicagoSlot}: T+${graceH}h score-grace → FAIL transition visibility; external clock`,
    });
  }

  return pulses;
}

export function decideCadence(input: {
  asOf: Date;
  /** Active week has future kickoffs → in-season */
  hasFutureKickoffsInActiveWeek: boolean;
  /** True when active week slate includes Fri/Sat Chicago games (championship-style) */
  hasFriSatSlate?: boolean;
  /** Explicit bowl/postseason allowlist — required to keep daily cadence past regular season */
  bowlWeeksAllowlist?: number[];
  activeWeek?: number;
  kickoffs?: Array<{ gameId: string; kickoff: Date | string }>;
}): CadenceDecision {
  const kickoffs = input.kickoffs || [];
  const groups = groupKickoffsByChicagoSlot(kickoffs);
  const pulses = externalClockPulsePlan({ asOf: input.asOf, kickoffs });
  const inSeason = input.hasFutureKickoffsInActiveWeek;
  const bowlOk =
    input.activeWeek != null &&
    Array.isArray(input.bowlWeeksAllowlist) &&
    input.bowlWeeksAllowlist.includes(input.activeWeek);
  const championshipDailyActive =
    inSeason && (input.hasFriSatSlate === true || bowlOk);
  const offseasonPause = !inSeason && !bowlOk;

  const expected: CadenceKind[] = ['manual'];
  if (offseasonPause) {
    expected.push('offseason_pause');
  } else {
    expected.push('monday_weekly');
    if (championshipDailyActive) expected.push('championship_daily');
    if (groups.length > 0) {
      expected.push('pre_kickoff_pulse', 'post_kickoff_pulse');
    }
  }

  return {
    asOfUtc: input.asOf.toISOString(),
    asOfAmericaChicagoLabel: formatAmericaChicagoLabel(input.asOf),
    scheduleEnabled: PHASE_A_PLUS_SCHEDULE_ENABLED,
    inSeason,
    championshipDailyActive,
    offseasonPause,
    expectedCadences: expected,
    kickoffGroups: groups,
    externalClockPulses: pulses,
    illustrativeCronUtc: {
      mondayWeeklyApprox: '0 15 * * 1',
      championshipDailyApprox: '0 14 * * *',
      note:
        'UTC approximations for CST; confirm DST before enablement. Schedule remains DISABLED until separate ACCEPT.',
    },
  };
}

export function mondayWindowBounds(asOf: Date): {
  windowStartUtc: string;
  windowEndUtc: string;
  slackEndUtc: string;
} {
  const p = partsInChicago(asOf);
  // Find this week's Monday 09:00 CT (or previous Monday if before Monday).
  const weekdayIndex: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const dow = weekdayIndex[p.weekday] ?? 1;
  const daysFromMonday = dow === 0 ? 6 : dow - 1;
  const mondayDate = new Date(
    Date.UTC(p.year, p.month - 1, p.day - daysFromMonday)
  );
  const y = mondayDate.getUTCFullYear();
  const m = mondayDate.getUTCMonth() + 1;
  const d = mondayDate.getUTCDate();
  const start = chicagoLocalToUtc({
    year: y,
    month: m,
    day: d,
    hour: MONDAY_WEEKLY_LOCAL_HOUR,
    minute: 0,
    second: 0,
  });
  const end = new Date(start.getTime() + 2 * 3_600_000); // 2h expected window
  const slack = new Date(end.getTime() + MISSING_RUN_SLACK_HOURS * 3_600_000);
  return {
    windowStartUtc: start.toISOString(),
    windowEndUtc: end.toISOString(),
    slackEndUtc: slack.toISOString(),
  };
}

export function championshipDailyWindowBounds(asOf: Date): {
  windowStartUtc: string;
  windowEndUtc: string;
  slackEndUtc: string;
} {
  const p = partsInChicago(asOf);
  const start = chicagoLocalToUtc({
    year: p.year,
    month: p.month,
    day: p.day,
    hour: CHAMPIONSHIP_DAILY_LOCAL_HOUR,
    minute: 0,
    second: 0,
  });
  const end = new Date(start.getTime() + 2 * 3_600_000);
  const slack = new Date(end.getTime() + MISSING_RUN_SLACK_HOURS * 3_600_000);
  return {
    windowStartUtc: start.toISOString(),
    windowEndUtc: end.toISOString(),
    slackEndUtc: slack.toISOString(),
  };
}

/** Detect Fri/Sat slate from kickoff timestamps (America/Chicago weekdays). */
export function hasFridayOrSaturdaySlate(
  kickoffs: Array<{ kickoff: Date | string }>
): boolean {
  for (const row of kickoffs) {
    const d = row.kickoff instanceof Date ? row.kickoff : new Date(row.kickoff);
    if (!Number.isFinite(d.getTime())) continue;
    const wd = partsInChicago(d).weekday;
    if (wd === 'Fri' || wd === 'Sat') return true;
  }
  return false;
}
