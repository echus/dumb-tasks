import type * as chrono from 'chrono-node';
import * as en from 'chrono-node/en'; // English only, keeps other locales out of the bundle

type DateOrder = 'dmy' | 'mdy';

interface ParsedDeadline {
  date: string; // YYYY-MM-DD
  phrase: string; // as it appears in the task
}

// Words that, placed right before a date, make it clearly a deadline.
const TRIGGER = /\b(by|due|on|before|until|till|for)\s*$/i;

// A bare length ("3d", "12 hr", "a day", "for 2 weeks") that chrono reads as "from now", or a
// bare ordinal ("12th"). On their own they're far more often part of something else:
// "3d printing", "bathurst 12 hr", "take a day off", "21st birthday".
const BARE =
  /^(?:for\s+)?(?:\d+|an?)\s*(?:s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?|w|wks?|weeks?|mos?|months?|y|yrs?|years?|st|nd|rd|th)$/i;

// "on the 14th", "by 12th" — chrono doesn't pick up an ordinal day on its own.
// Not a street, though: "on 12th st".
const ordinalDay: chrono.Parser = {
  pattern: () =>
    /\b(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b(?!\s+(?:st|street|ave|avenue|rd|road)\b)/i,
  extract: (ctx, match) => {
    const day = parseInt(match[1], 10);
    if (day < 1 || day > 31) return null;
    // Next occurrence of that day: this month if still ahead, otherwise next month.
    const ref = ctx.refDate;
    const date = new Date(ref.getFullYear(), ref.getMonth(), day);
    if (day < ref.getDate()) date.setMonth(date.getMonth() + 1, day);
    return { day, month: date.getMonth() + 1, year: date.getFullYear() };
  },
};

function makeParser(order: DateOrder): chrono.Chrono {
  const parser = (order === 'dmy' ? en.GB : en.casual).clone();
  parser.parsers.push(ordinalDay);
  return parser;
}

const parsers: Record<DateOrder, chrono.Chrono> = {
  dmy: makeParser('dmy'),
  mdy: makeParser('mdy'),
};

function defaultDateOrder(): DateOrder {
  const locale = Intl.DateTimeFormat().resolvedOptions().locale;
  return /^en-(US|PH)$/i.test(locale) ? 'mdy' : 'dmy';
}

/**
 * Finds a deadline in task text. Prefers missing a deadline over inventing one:
 * a bare month ("march for climate") only counts after a trigger word ("by march").
 * `ignore` holds phrases the user has said aren't dates.
 */
export function parseDeadline(
  text: string,
  ref: Date = new Date(),
  order: DateOrder = defaultDateOrder(),
  ignore: readonly string[] = [],
): ParsedDeadline | null {
  const results = parsers[order].parse(text, ref, { forwardDate: true });

  for (const r of results) {
    const s = r.start;
    const hasDay = s.isCertain('day') || s.isCertain('weekday');
    const hasMonth = s.isCertain('month');
    if (!hasDay && !hasMonth) continue; // time-only, year-only
    const triggered = TRIGGER.test(text.slice(0, r.index));
    if (!hasDay && !triggered) continue;
    if (BARE.test(r.text) && !triggered) continue;
    if (ignore.some((p) => p.toLowerCase() === r.text.toLowerCase())) continue;

    return { date: toISODate(s.date()), phrase: r.text };
  }
  return null;
}

function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Whole days from `today` to `deadline`, both as local calendar dates. */
export function daysUntil(deadline: string, today: Date = new Date()): number {
  const [y, m, d] = deadline.split('-').map(Number);
  const target = Date.UTC(y, m - 1, d);
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((target - now) / 86_400_000);
}

/**
 * The line under a task with a deadline: how far off it is, then its date as exactly as that
 * distance needs. The count comes first on every line, so the soonest is plain without
 * knowing what day it is. Within a week (either way) the weekday alone, in full, as it can't
 * be the wrong one; up to four weeks the weekday and date; further out the date alone. No
 * "this" or "next" Friday, which people read differently. Dates follow the device language.
 *
 *   Today | Tomorrow | 4 days · Thursday | 8 days · Fri 11 Dec | 32 days · 31 Dec |
 *   2 days overdue · Thursday
 */
export function describeDeadline(deadline: string, today: Date = new Date(), locale?: string): string {
  const n = daysUntil(deadline, today);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  const days = Math.abs(n) === 1 ? '1 day' : `${Math.abs(n)} days`;
  return `${n > 0 ? days : `${days} overdue`} · ${deadlineDate(deadline, today, locale)}`;
}

/** The date part: "Thursday", "Fri 11 Dec" or "31 Dec", by how far off it is (see describeDeadline). */
export function deadlineDate(deadline: string, today: Date = new Date(), locale?: string): string {
  const [y, m, d] = deadline.split('-').map(Number);
  const away = Math.abs(daysUntil(deadline, today));
  const options: Intl.DateTimeFormatOptions =
    away < 7
      ? { weekday: 'long' }
      : away < 28
        ? { weekday: 'short', day: 'numeric', month: 'short' }
        : { day: 'numeric', month: 'short', ...(away > 300 && { year: 'numeric' }) };
  return new Intl.DateTimeFormat(locale, options).format(new Date(y, m - 1, d));
}

export type DeadlineBand = 'overdue' | 'soon' | 'week' | 'later';

/**
 * How urgent a deadline is, for its colour. Four steps, so colour only marks what needs
 * attention: today and tomorrow, then the rest of the week (where the wording switches from
 * a weekday to a date, see describeDeadline), then later, which isn't marked at all.
 */
export function deadlineBand(deadline: string, today: Date = new Date()): DeadlineBand {
  const n = daysUntil(deadline, today);
  if (n < 0) return 'overdue';
  if (n <= 1) return 'soon';
  if (n < 7) return 'week';
  return 'later';
}
