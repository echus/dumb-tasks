import { describe, expect, it } from 'vitest';
import { daysUntil, deadlineBand, describeDeadline, parseDeadline } from '$lib/tasks/deadline';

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

  // ref is Monday 26 October 2026
  it.each([
    ['2026-10-26', 'Today'],
    ['2026-10-27', 'Tomorrow'],
    ['2026-10-30', '4 days · Friday'], // within a week: the weekday alone, in full
    ['2026-11-01', '6 days · Sunday'],
    ['2026-11-02', '7 days · Mon 2 Nov'], // a week or more: weekday and date
    ['2026-11-22', '27 days · Sun 22 Nov'],
    ['2026-11-23', '28 days · 23 Nov'], // four weeks or more: the date alone
    ['2027-01-08', '74 days · 8 Jan'], // next year, but soon: no year
    ['2027-10-01', '340 days · 1 Oct 2027'], // far off: with the year
    ['2026-10-25', '1 day overdue · Sunday'], // the same, going back
    ['2026-10-24', '2 days overdue · Saturday'],
    ['2026-10-12', '14 days overdue · Mon 12 Oct'],
  ])('%s → %s', (deadline, label) => {
    expect(describeDeadline(deadline, ref, 'en-GB')).toBe(label);
  });

  it('puts the date in the order of the device language', () => {
    expect(describeDeadline('2026-11-02', ref, 'en-US')).toBe('7 days · Mon, Nov 2');
    expect(describeDeadline('2026-11-23', ref, 'en-US')).toBe('28 days · Nov 23');
  });
});

describe('deadlineBand', () => {
  // ref is Monday 26 October 2026
  it.each([
    ['2026-10-25', 'overdue'],
    ['2026-10-26', 'soon'], // today
    ['2026-10-27', 'soon'], // tomorrow
    ['2026-10-28', 'week'], // 2 days
    ['2026-11-01', 'week'], // 6 days
    ['2026-11-02', 'later'], // a week: where the wording gets a date too
    ['2026-12-25', 'later'],
  ])('%s → %s', (deadline, band) => {
    expect(deadlineBand(deadline, ref)).toBe(band);
  });
});
