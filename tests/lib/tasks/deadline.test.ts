import { describe, expect, it } from 'vitest';
import { daysUntil, deadlineDate, deadlineHeat, describeDeadline, parseDeadline } from '$lib/tasks/deadline';

// Monday 26 October 2026
const ref = new Date(2026, 9, 26, 10, 0);

describe('parseDeadline', () => {
  it.each([
    ['pay rent by friday', '2026-10-30', 'friday'],
    ['dentist 14 nov', '2026-11-14', '14 nov'],
    ['renew passport end of month', '2026-10-31', 'end of month'],
    ['call mum tomorrow', '2026-10-27', 'tomorrow'],
    ['bins on the 14th', '2026-11-14', 'the 14th'],
    ['tax return by march', '2027-03-01', 'march'],
  ])('%s → %s', (text, date, phrase) => {
    expect(parseDeadline(text, ref, 'dmy')).toEqual({ date, phrase });
  });

  it.each(['read 1984', 'call May', 'march for climate', 'buy milk', 'fix bike at 5pm'])(
    'ignores %s',
    (text) => {
      expect(parseDeadline(text, ref, 'dmy')).toBeNull();
    },
  );

  it.each([
    '3d printing',
    'buy 3d printer',
    'call mum 2h',
    'bathurst 12 hr',
    'le mans 24 hours',
    'bake bread 3 days',
    'take a day off',
    'rest for 2 weeks',
    'plan 21st birthday',
    'cafe on 12th st',
  ])('ignores a bare length or ordinal in %s', (text) => {
    expect(parseDeadline(text, ref, 'dmy')).toBeNull();
    expect(parseDeadline(text, ref, 'mdy')).toBeNull();
  });

  it('still reads them after a trigger word', () => {
    expect(parseDeadline('report due 3d', ref, 'mdy')?.date).toBe('2026-10-29');
    expect(parseDeadline('print robyn flange by 12th', ref, 'dmy')).toEqual({
      date: '2026-11-12',
      phrase: '12th',
    });
    expect(parseDeadline('pay rent before 1st', ref, 'mdy')?.date).toBe('2026-11-01');
  });

  it.each([
    ['finish essay in 3 days', '2026-10-29'],
    ['dentist 12th nov', '2026-11-12'],
    ['bins on the 28th', '2026-10-28'],
  ])('still reads %s untriggered', (text, date) => {
    expect(parseDeadline(text, ref, 'dmy')?.date).toBe(date);
  });

  it('skips phrases the user dismissed, and looks further on', () => {
    expect(parseDeadline('dentist 14 nov', ref, 'dmy', ['14 Nov'])).toBeNull();
    expect(parseDeadline('bins tomorrow, not friday', ref, 'dmy', ['tomorrow'])).toEqual({
      date: '2026-10-30',
      phrase: 'friday',
    });
  });

  it('never resolves a weekday into the past', () => {
    expect(parseDeadline('email Sam monday', ref, 'dmy')?.date).not.toBe('2026-10-19');
  });

  it('follows day/month order', () => {
    expect(parseDeadline('due 3/4', ref, 'dmy')?.date).toBe('2027-04-03');
    expect(parseDeadline('due 3/4', ref, 'mdy')?.date).toBe('2027-03-04');
  });
});

describe('describeDeadline', () => {
  it('counts calendar days, not 24h periods', () => {
    const lateEvening = new Date(2026, 9, 26, 23, 59);
    expect(daysUntil('2026-10-27', lateEvening)).toBe(1);
  });

  it.each([
    ['2026-10-26', 'Today'],
    ['2026-10-27', 'Tomorrow'],
    ['2026-10-29', '3 days'],
    ['2026-10-25', '1 day overdue'],
    ['2026-10-24', '2 days overdue'],
  ])('%s → %s', (deadline, label) => {
    expect(describeDeadline(deadline, ref)).toBe(label);
  });
});

describe('deadlineDate', () => {
  it.each([
    ['en-GB', '2026-12-01', 'Tue 1 Dec'],
    ['en-US', '2026-12-01', 'Tue, Dec 1'],
    ['en-GB', '2027-01-08', 'Fri, 8 Jan 2027'], // another year: with the year
  ])('%s %s → %s', (locale, deadline, label) => {
    expect(deadlineDate(deadline, ref, locale)).toBe(label);
  });
});

describe('deadlineHeat', () => {
  it.each([
    ['2026-10-24', 1],
    ['2026-10-26', 1],
    ['2026-10-31', 0.5],
    ['2026-11-05', 0],
    ['2026-12-25', 0],
  ])('%s → %s', (deadline, heat) => {
    expect(deadlineHeat(deadline, ref)).toBe(heat);
  });

  it('cools a little each day', () => {
    expect(deadlineHeat('2026-10-28', ref)).toBeGreaterThan(deadlineHeat('2026-10-29', ref));
  });
});
