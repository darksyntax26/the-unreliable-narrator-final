/**
 * Canonical Leaderboard Timezone & Reset Helpers (UTC).
 *
 * Daily competition:  00:00:00.000Z – 23:59:59.999Z  (dayKey = YYYY-MM-DD)
 * Weekly competition: ISO 8601 week, Monday 00:00Z – Sunday 23:59:59.999Z (weekKey = YYYY-Www)
 *
 * Using UTC everywhere guarantees identical reset boundaries across all Cloud Run
 * regions and player timezones; clients display localized countdowns explicitly marked UTC.
 */

export const LEADERBOARD_TIMEZONE = 'UTC';

const DAY_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const WEEK_KEY_REGEX = /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/;

export function getUtcDayKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function isValidDayKey(value: string): boolean {
  if (!DAY_KEY_REGEX.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(ms)) return false;
  return new Date(ms).toISOString().slice(0, 10) === value;
}

export function getNextDailyResetIso(now: Date = new Date()): string {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0));
  return next.toISOString();
}

export function listRecentDayKeys(count = 14, now: Date = new Date()): string[] {
  const base = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push(new Date(base - i * 86_400_000).toISOString().slice(0, 10));
  }
  return out;
}

export function getUtcIsoWeekKey(date: Date = new Date()): string {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  // ISO weekday: Mon=1 .. Sun=7
  const dayNum = target.getUTCDay() || 7;
  // Thursday of the current ISO week determines the ISO week-year
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((target.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function isValidWeekKey(value: string): boolean {
  if (!WEEK_KEY_REGEX.test(value)) return false;
  const start = getIsoWeekStartDate(value);
  return start !== null && getUtcIsoWeekKey(start) === value;
}

export function getIsoWeekStartDate(weekKey: string): Date | null {
  if (!WEEK_KEY_REGEX.test(weekKey)) return null;
  const year = Number(weekKey.slice(0, 4));
  const week = Number(weekKey.slice(6, 8));
  if (!Number.isInteger(year) || !Number.isInteger(week) || week < 1 || week > 53) return null;

  // Jan 4 is always in ISO week 1
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const week1Monday = new Date(jan4.getTime() - (jan4Day - 1) * 86_400_000);
  return new Date(week1Monday.getTime() + (week - 1) * 7 * 86_400_000);
}

export function getNextWeeklyResetIso(now: Date = new Date()): string {
  const dayNum = now.getUTCDay() || 7; // Mon=1 .. Sun=7
  const daysUntilNextMonday = 8 - dayNum;
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysUntilNextMonday, 0, 0, 0, 0),
  );
  return next.toISOString();
}

export function listRecentWeekKeys(count = 12, now: Date = new Date()): string[] {
  const dayNum = now.getUTCDay() || 7;
  const thisMonday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (dayNum - 1));
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push(getUtcIsoWeekKey(new Date(thisMonday - i * 7 * 86_400_000)));
  }
  return out;
}

export function formatWeekRangeLabel(weekKey: string): string {
  const start = getIsoWeekStartDate(weekKey);
  if (!start) return weekKey;
  const end = new Date(start.getTime() + 6 * 86_400_000);
  const fmt = (d: Date) =>
    d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return `${fmt(start)} – ${fmt(end)} UTC`;
}
