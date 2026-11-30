import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '$lib/db';
import { forgetTasks, stored, watchTasks, type Page } from '$lib/tasks/stored.svelte';
import { addTask } from '$lib/tasks/tasks';

let stop = () => {};

/** A page to show and hide, as the browser does when the user switches tabs or apps. */
class FakePage extends EventTarget {
  constructor(public hidden = false) {
    super();
  }
  show(shows: boolean) {
    this.hidden = !shows;
    this.dispatchEvent(new Event('visibilitychange'));
  }
  asPage() {
    return this as unknown as Page;
  }
}

beforeEach(() => db.tasks.clear());
afterEach(() => {
  stop();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('forgetTasks, for a switch to another database', () => {
  const texts = () => stored.tasks?.map((t) => t.text);

  it('keeps the tasks on screen, marked stale, until the next database is read', async () => {
    await addTask('Water the basil');
    stop = watchTasks();
    await vi.waitFor(() => expect(texts()).toEqual(['Water the basil']));

    stop();
    forgetTasks();
    expect(stored.stale).toBe(true);
    expect(texts()).toEqual(['Water the basil']);

    // The next database, with tasks of its own
    await db.tasks.clear();
    await addTask('Call the plumber');
    stop = watchTasks();
    expect(texts()).toEqual(['Water the basil']);
    await vi.waitFor(() => expect(texts()).toEqual(['Call the plumber']));
    expect(stored.stale).toBe(false);
  });

  it('goes back to loading when the next database is slow to answer', async () => {
    await addTask('Water the basil');
    stop = watchTasks();
    await vi.waitFor(() => expect(texts()).toEqual(['Water the basil']));

    stop();
    forgetTasks();
    expect(stored.stale).toBe(true);
    await vi.waitFor(() => expect(stored.tasks).toBeUndefined());
    expect(stored.stale).toBe(false);
  });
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

  it('does not read while the page is hidden, and catches up when it shows again', async () => {
    await addTask('Water the basil');
    const page = new FakePage();
    stop = watchTasks(10_000, [0, 0], page.asPage());
    await vi.waitFor(() => expect(stored.tasks).toHaveLength(1));

    page.show(false);
    const toArray = vi.spyOn(db.tasks, 'toArray');
    await addTask('Call the plumber'); // as from another tab
    await new Promise((r) => setTimeout(r, 50));
    expect(toArray).not.toHaveBeenCalled();
    expect(stored.tasks).toHaveLength(1);

    page.show(true);
    await vi.waitFor(() => expect(stored.tasks).toHaveLength(2));
  });

  it('waits for a page opened hidden to show before the first read, with no error meanwhile', async () => {
    await addTask('Water the basil');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const toArray = vi.spyOn(db.tasks, 'toArray');
    const page = new FakePage(true);
    stop = watchTasks(10_000, [0, 0], page.asPage());
    await vi.advanceTimersByTimeAsync(20_000);
    expect(toArray).not.toHaveBeenCalled();
    expect(stored.error).toBeNull();

    vi.useRealTimers();
    page.show(true);
    await vi.waitFor(() => expect(stored.tasks).toHaveLength(1));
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
