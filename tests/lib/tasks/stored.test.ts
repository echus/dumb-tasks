import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '$lib/db';
import { stored, watchTasks } from '$lib/tasks/stored.svelte';
import { addTask } from '$lib/tasks/tasks';

let stop = () => {};

beforeEach(() => db.tasks.clear());
afterEach(() => {
  stop();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('watchTasks', () => {
  it('has the tasks after the first read, and again after each change', async () => {
    await addTask('Water the basil');
    stop = watchTasks();
    expect(stored.tasks).toBeUndefined();
    await vi.waitFor(() => expect(stored.tasks?.map((t) => t.text)).toEqual(['Water the basil']));

    await addTask('Call the plumber');
    await vi.waitFor(() => expect(stored.tasks).toHaveLength(2));
    expect(stored.error).toBeNull();
  });

  it('keeps the error of a read that fails every time, with no tasks to show as an empty list', async () => {
    const failure = new DOMException('Internal error opening backing store for indexedDB.open.', 'UnknownError');
    vi.spyOn(db.tasks, 'toArray').mockRejectedValue(failure);
    stop = watchTasks(10_000, [0, 0]);
    await vi.waitFor(() => expect(stored.error).toBe(failure));
    expect(stored.tasks).toBeUndefined();
  });

  it('reads again by itself after a read that fails, with no error to show', async () => {
    await addTask('Water the basil');
    const failure = new DOMException('Internal error opening backing store for indexedDB.open.', 'UnknownError');
    const toArray = vi.spyOn(db.tasks, 'toArray').mockRejectedValueOnce(failure);
    stop = watchTasks(10_000, [0, 0]);
    await vi.waitFor(() => expect(stored.tasks?.map((t) => t.text)).toEqual(['Water the basil']));
    expect(toArray.mock.calls.length).toBeGreaterThan(1);
    expect(stored.error).toBeNull();
  });

  it('keeps the error of a closed database, as after an open that failed', async () => {
    db.close({ disableAutoOpen: true });
    try {
      stop = watchTasks(10_000, [0, 0]);
      await vi.waitFor(() => expect(stored.error).toMatchObject({ name: 'DatabaseClosedError' }));
      expect(stored.tasks).toBeUndefined();
    } finally {
      await db.open();
    }
  });

  it('gives an error when the database never answers', async () => {
    vi.useFakeTimers();
    vi.spyOn(db.tasks, 'toArray').mockReturnValue(new Promise(() => {}) as never);
    stop = watchTasks(10_000);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(stored.error).toBeNull();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(stored.error).toEqual(new Error('No answer from the database in 10 seconds.'));
    expect(stored.tasks).toBeUndefined();
  });
});
