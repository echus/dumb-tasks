import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { exportData, importData, parseDataFile } from '$lib/sync/data-file';
import { db } from '$lib/db';
import { mergeTask } from '$lib/sync/merge';
import { addDemoTasks, isDemoTask, refreshDemoDeadlines } from '$lib/tasks/demo-tasks';
import { refreshColours } from '$lib/tasks/recolour';
import {
  activeIn,
  addTask,
  byPosition,
  completeTask,
  dayOf,
  deleteTask,
  dismissDeadline,
  doneToday,
  editText,
  isActive,
  moveTask,
  shiftTask,
  uncompleteTask,
} from '$lib/tasks/tasks';
import type { Bucket } from '$lib/types';

const t0 = new Date(2026, 9, 26, 9, 0);
const later = (mins: number) => new Date(t0.getTime() + mins * 60_000);

async function texts(bucket: Bucket): Promise<string[]> {
  const all = await db.tasks.toArray();
  return all
    .filter((t) => t.bucket === bucket && isActive(t))
    .sort(byPosition)
    .map((t) => t.text);
}

beforeEach(async () => {
  await db.tasks.clear();
  await db.meta.clear();
  await db.settings.clear();
});

describe('tasks', () => {
  it('adds new tasks to the top of Today, unsorted, with derived fields', async () => {
    await addTask('buy milk', t0);
    const id = (await addTask('pay rent by friday', later(1)))!;
    expect(await texts('today')).toEqual(['pay rent by friday', 'buy milk']);

    const task = (await db.tasks.get(id))!;
    expect(task).toMatchObject({
      sorted: false,
      deadline: { date: '2026-10-30', phrase: 'friday' },
      icon: '🏠',
    });
    expect(task.fieldUpdatedAt.text).toBe(later(1).toISOString());
  });

  it('adds to the top of another bucket when given one', async () => {
    await addTask('a', t0, 'week');
    const id = (await addTask('b', later(1), 'week'))!;
    expect(await texts('week')).toEqual(['b', 'a']);
    expect(await texts('today')).toEqual([]);
    expect((await db.tasks.get(id))!.bucketHistory).toEqual([
      { bucket: 'week', at: later(1).toISOString() },
    ]);
  });

  it('keeps rapid adds in order', async () => {
    await Promise.all(['a', 'b', 'c', 'd'].map((t, i) => addTask(t, later(i))));
    const positions = (await db.tasks.toArray()).map((t) => t.position);
    expect(new Set(positions).size).toBe(4);
  });

  it('ignores blank input', async () => {
    expect(await addTask('   ', t0)).toBeNull();
    expect(await db.tasks.count()).toBe(0);
  });

  it('moves between buckets, recording history and per-field timestamps', async () => {
    const id = (await addTask('renew passport', t0))!;
    await moveTask(id, 'month', null, later(5));

    const task = (await db.tasks.get(id))!;
    expect(task.bucket).toBe('month');
    expect(task.sorted).toBe(true);
    expect(task.bucketHistory.map((h) => h.bucket)).toEqual(['today', 'month']);
    expect(task.fieldUpdatedAt.bucket).toBe(later(5).toISOString());
    expect(task.fieldUpdatedAt.text).toBe(t0.toISOString());
  });

  it('reorders within a bucket', async () => {
    const a = (await addTask('a', t0))!;
    const b = (await addTask('b', later(1)))!;
    const c = (await addTask('c', later(2)))!;
    expect(await texts('today')).toEqual(['c', 'b', 'a']);

    await moveTask(a, 'today', c, later(3)); // a before c
    expect(await texts('today')).toEqual(['a', 'c', 'b']);
    await moveTask(a, 'today', null, later(4)); // a to the end
    expect(await texts('today')).toEqual(['c', 'b', 'a']);
    await moveTask(b, 'today', c, later(5));
    expect(await texts('today')).toEqual(['b', 'c', 'a']);
  });

  it('moves a task one place up or down', async () => {
    const a = (await addTask('a', t0))!;
    const c = (await addTask('c', later(2)))!;
    await addTask('b', later(1));
    await moveTask(c, 'today', null, later(3));
    expect(await texts('today')).toEqual(['b', 'a', 'c']);

    await shiftTask(a, -1, later(4));
    expect(await texts('today')).toEqual(['a', 'b', 'c']);
    await shiftTask(a, 1, later(5));
    expect(await texts('today')).toEqual(['b', 'a', 'c']);
    await shiftTask(a, 1, later(6));
    expect(await texts('today')).toEqual(['b', 'c', 'a']);
    await shiftTask(a, 1, later(7)); // already last
    expect(await texts('today')).toEqual(['b', 'c', 'a']);
  });

  it('moves a task between tasks that share a position', async () => {
    // As when two devices each added a task at the top before syncing
    const a = (await addTask('a', t0))!;
    const b = (await addTask('b', later(1)))!;
    const c = (await addTask('c', later(2)))!;
    const d = (await addTask('d', later(3)))!;
    await db.tasks.where('id').anyOf(a, b, c).modify({ position: 'a0' });
    const [first, second, third] = (await activeIn('today')).filter((t) => t.id !== d).map((t) => t.id);

    await moveTask(d, 'today', second, later(4));
    const order = (await activeIn('today')).map((t) => t.id);
    expect(order).toEqual([first, d, second, third]);
    expect(new Set((await db.tasks.toArray()).map((t) => t.position)).size).toBe(4);
  });

  it('re-derives deadline and icon on edit', async () => {
    const id = (await addTask('call mum', t0))!;
    await editText(id, 'dentist 14 nov', later(1));
    expect(await db.tasks.get(id)).toMatchObject({
      deadline: { date: '2026-11-14' },
      icon: '🩺',
    });
  });

  it('keeps a dismissed deadline away through edits', async () => {
    const id = (await addTask('dentist 14 nov', t0))!;
    await dismissDeadline(id, later(1));
    expect(await db.tasks.get(id)).toMatchObject({ deadline: null, dismissedPhrases: ['14 nov'] });

    await editText(id, 'dentist 14 nov, bring card', later(2));
    expect((await db.tasks.get(id))!.deadline).toBeNull();
    await editText(id, 'dentist 14 nov, bring card by friday', later(3));
    expect((await db.tasks.get(id))!.deadline).toEqual({ date: '2026-10-30', phrase: 'friday' });
  });

  it('recolours older tasks so neighbours differ, the same way every time', async () => {
    for (const [i, text] of ['one thing', 'another thing', 'walk the dog', 'last thing'].entries()) {
      const id = (await addTask(text, later(i)))!;
      await db.tasks.update(id, { colour: 'hsl(250.0 100% 55%)', icon: '📄' }); // the old way
    }
    await refreshColours(later(10));
    const tasks = (await db.tasks.toArray()).sort(byPosition);
    expect(tasks.map((t) => t.icon)).toEqual([null, '🐕', null, null]); // newest first
    const hues = tasks.map((t) => parseFloat(t.colour.slice(4)));
    for (let i = 1; i < hues.length; i++) {
      const gap = Math.abs(hues[i] - hues[i - 1]);
      expect(Math.min(gap, 360 - gap)).toBeGreaterThanOrEqual(60);
    }

    // Another device, or a second run, works out the same colours and writes nothing
    const before = await db.tasks.toArray();
    await refreshColours(later(20));
    expect(await db.tasks.toArray()).toEqual(before);
  });

  it('keeps the circle colour until an edit changes the icon', async () => {
    const id = (await addTask('call mum', t0))!;
    const colour = (await db.tasks.get(id))!.colour;
    expect(colour).toMatch(/^hsl\(/);

    await editText(id, 'call mum tonight', later(1)); // still a phone
    expect((await db.tasks.get(id))!.colour).toBe(colour);

    await editText(id, 'buy mum flowers', later(2)); // now a gift
    const task = (await db.tasks.get(id))!;
    expect(task.icon).toBe('🎁');
    expect(task.colour).not.toBe(colour);
  });

  it('replaces an icon the AI picked when the text is edited', async () => {
    const id = (await addTask('call mum', t0))!;
    await db.tasks.update(id, { icon: '🎁' });
    await editText(id, 'call mum about the boiler', later(1));
    expect((await db.tasks.get(id))!.icon).toBe('🔧');
  });

  it('keeps completed and deleted tasks as history/tombstones', async () => {
    const a = (await addTask('a', t0))!;
    const b = (await addTask('b', t0))!;
    await completeTask(a, later(1));
    await deleteTask(b, later(1));
    expect(await texts('today')).toEqual([]);
    expect(await db.tasks.count()).toBe(2);
  });

  it('puts an unticked task back where it was', async () => {
    const a = (await addTask('a', t0))!;
    await addTask('b', later(1));
    await addTask('c', later(2));
    await completeTask(a, later(3));
    await uncompleteTask(a, later(4));
    expect(await texts('today')).toEqual(['c', 'b', 'a']);
  });
});

describe('done today', () => {
  const at = (day: number, hour: number, min = 0) => new Date(2026, 10, day, hour, min);

  it('starts the day at 4am', () => {
    expect(dayOf(at(19, 23, 59))).toBe('2026-11-19');
    expect(dayOf(at(20, 3, 59))).toBe('2026-11-19');
    expect(dayOf(at(20, 4, 0))).toBe('2026-11-20');
  });

  it('counts a task done since the day started, and drops it the next day', async () => {
    const id = (await addTask('a', at(19, 9)))!;
    await completeTask(id, at(19, 23, 30));
    const task = (await db.tasks.get(id))!;
    expect(doneToday(task, at(20, 1))).toBe(true);
    expect(doneToday(task, at(20, 4))).toBe(false);
  });

  it('leaves out tasks not done, or deleted', async () => {
    const a = (await addTask('a', at(19, 9)))!;
    const b = (await addTask('b', at(19, 9)))!;
    await completeTask(b, at(19, 10));
    await deleteTask(b, at(19, 11));
    expect(doneToday((await db.tasks.get(a))!, at(19, 12))).toBe(false);
    expect(doneToday((await db.tasks.get(b))!, at(19, 12))).toBe(false);
  });
});

describe('mergeTask', () => {
  it('keeps the newest edit of each field, whichever order', async () => {
    const id = (await addTask('call mum', t0))!;
    const base = (await db.tasks.get(id))!;

    // Phone: edits text. Laptop: moves to week. Both offline.
    await editText(id, 'call mum about sunday', later(10));
    const phone = (await db.tasks.get(id))!;
    await db.tasks.put(base);
    await moveTask(id, 'week', null, later(20));
    const laptop = (await db.tasks.get(id))!;

    for (const merged of [mergeTask(phone, laptop), mergeTask(laptop, phone)]) {
      expect(merged.text).toBe('call mum about sunday');
      expect(merged.bucket).toBe('week');
      expect(merged.bucketHistory.map((h) => h.bucket)).toEqual(['today', 'week']);
    }
    expect(mergeTask(phone, laptop)).toEqual(mergeTask(laptop, phone));
  });
});

describe('export / import', () => {
  it('round-trips through JSON and merges into existing data', async () => {
    const id = (await addTask('buy milk', t0))!;
    const backup = parseDataFile(JSON.stringify(await exportData(db, later(1))));
    expect(backup.schemaVersion).toBe(1);

    await moveTask(id, 'week', null, later(2));

    const result = await importData(db, backup);
    expect(result).toEqual({ added: 0, merged: 1 });
    // Local move is newer than the backup, so it survives the import.
    expect((await db.tasks.get(id))!.bucket).toBe('week');
  });

  it('rejects files that are not backups, or from a newer version', () => {
    expect(() => parseDataFile('{"hello": 1}')).toThrow(/backup/);
    expect(() => parseDataFile('{"schemaVersion": 2, "tasks": []}')).toThrow(/newer/);
  });
});

describe('demo tasks', () => {
  it('adds them once on a first visit, with deadlines read from that day', async () => {
    await addDemoTasks(db, t0);
    expect(await texts('today')).toEqual([
      'Drag me to another list',
      'Sync me with WebDAV',
      'Add some tasks today',
      'Repot plants by end of next month',
    ]);
    const tasks = await db.tasks.toArray();
    expect(tasks.every(isDemoTask)).toBe(true);
    expect(tasks.find((t) => t.text === 'Add some tasks today')!.deadline?.date).toBe('2026-10-26');

    await db.tasks.clear();
    await addDemoTasks(db, later(1));
    expect(await db.tasks.count()).toBe(0);
  });

  it('skips them when there are already tasks', async () => {
    await addTask('buy milk', t0);
    await addDemoTasks(db, t0);
    expect(await db.tasks.count()).toBe(1);
  });

  it('skips them when Drive is connected', async () => {
    await db.settings.put({ key: 'drive', value: '{}' });
    await addDemoTasks(db, t0);
    expect(await db.tasks.count()).toBe(0);
  });

  it("merges two devices' copies into one, and the user's changes win", async () => {
    await addDemoTasks(db, t0);
    const [a] = await db.tasks.toArray();
    await completeTask(a.id, later(5));
    const done = (await db.tasks.get(a.id))!;
    expect(mergeTask(a, done).completedAt).toBe(done.completedAt);
    expect(mergeTask(done, a).completedAt).toBe(done.completedAt);
  });

  it('keeps their hand-picked icons and colours until the text is edited', async () => {
    await addDemoTasks(db, t0);
    const sync = (await db.tasks.toArray()).find((t) => t.text === 'Sync me with WebDAV')!;
    expect(sync.icon).toBe('🔄');
    await refreshColours(later(1));
    expect(await db.tasks.get(sync.id)).toEqual(sync);
    await editText(sync.id, 'Sync with Google Drive', later(2));
    await refreshColours(later(3));
    expect((await db.tasks.get(sync.id))!.icon).toBe('⌨️');
  });

  it('reads their deadlines from today again on each open, till the user changes them', async () => {
    const days = (n: number) => new Date(t0.getTime() + n * 86_400_000);
    const deadline = async (text: string) => (await db.tasks.toArray()).find((t) => t.text === text)?.deadline?.date;
    await addDemoTasks(db, t0);
    const before = await db.tasks.toArray();

    await refreshDemoDeadlines(db, t0);
    expect(await db.tasks.toArray()).toEqual(before); // nothing to change the same day

    await refreshDemoDeadlines(db, days(10));
    expect(await deadline('Add some tasks today')).toBe('2026-11-05');
    expect(await deadline('Repot plants by end of next month')).toBe('2026-12-31');
    const today = before.find((t) => t.text === 'Add some tasks today')!;
    expect((await db.tasks.get(today.id))!.fieldUpdatedAt.deadline).toBe(today.fieldUpdatedAt.deadline);

    // Removed, edited or done: left alone
    const repot = before.find((t) => t.text.startsWith('Repot'))!;
    await dismissDeadline(repot.id, days(11));
    await editText(today.id, 'Add some tasks today please', days(11));
    const edited = (await db.tasks.get(today.id))!.deadline;
    await refreshDemoDeadlines(db, days(20));
    expect((await db.tasks.get(repot.id))!.deadline).toBeNull();
    expect((await db.tasks.get(today.id))!.deadline).toEqual(edited);
  });

  it('leaves their colours as refreshColours would pick them', async () => {
    await addDemoTasks(db, t0);
    const before = await db.tasks.toArray();
    await refreshColours(later(1));
    expect(await db.tasks.toArray()).toEqual(before);
  });
});
