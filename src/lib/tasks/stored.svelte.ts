import { liveQuery } from 'dexie';
import { ANSWER_TIME, db } from '../db';
import type { Task } from '../types';

// The tasks as the database has them, for the app to show. A read that fails or never
// answers is tried again. If that doesn't help it's kept as an error, so the app can say so:
// empty lists would look as if the tasks were gone.

const PAUSES = [300, 1_000]; // before each new try at a read that failed
// How long the tasks of the account switched away from stay on screen while the next one's
// are read. Past that the lists go back to loading
const STALE_TIME = 300;

let tasks = $state.raw<Task[] | undefined>(undefined);
let error = $state.raw<unknown>(null);
let outdated = $state(false);
let retrying = $state(false);
let stale = $state(false);
let staleTimer: ReturnType<typeof setTimeout> | undefined;

/** The tasks are the database's own again, or there are none to show. */
function fresh(read: Task[] | undefined) {
  clearTimeout(staleTimer);
  stale = false;
  tasks = read;
}

let nowSettled = () => {};
/**
 * Settles once the app has something to show in place of "Loading tasks", for the first time
 * since the page loaded: the tasks, or why there are none.
 */
export const settled = new Promise<void>((resolve) => (nowSettled = resolve));

export const stored = {
  /** Undefined until the first read. */
  get tasks() {
    return tasks;
  },
  /** Why the tasks can't be read, if they can't. */
  get error() {
    return error;
  },
  /** A newer version of the app has upgraded the database: this copy must leave it alone. */
  get outdated() {
    return outdated;
  },
  /** The open or the first read failed and is being tried again: loading goes on. */
  get retrying() {
    return retrying;
  },
  /**
   * The tasks are those of the account switched away from, still on screen while the next
   * one's are read: to look at, not to act on.
   */
  get stale() {
    return stale;
  },
};

/** For a database that didn't open at all. */
export function showUnreadable(e: unknown) {
  fresh(undefined);
  error = e;
  nowSettled();
}

export function showRetrying() {
  retrying = true;
}

export function showOutdated() {
  fresh(undefined);
  outdated = true;
  nowSettled();
}

/**
 * For another database's tasks. The tasks here stay on screen, marked stale, until that
 * database is read: a switch then goes from one account's tasks to the next one's, and not
 * through empty lists. Not for long: a database slow to answer gets the lists back to loading.
 */
export function forgetTasks() {
  clearTimeout(staleTimer);
  stale = tasks !== undefined;
  if (stale) staleTimer = setTimeout(() => fresh(undefined), STALE_TIME);
  error = null;
  outdated = false;
  retrying = false;
}

/** What watchTasks needs of the page: whether it shows, and word when that changes. */
export type Page = Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>;

/**
 * Reads the tasks now and whenever they change, from any tab. Returns how to stop.
 *
 * Only while the page shows. A hidden page that reads after another tab's write can be frozen
 * by Chrome (on Android) before the read ends: its transaction then stays open and every other
 * tab's reads and writes wait behind it. Back in view, it reads again.
 */
export function watchTasks(
  wait = ANSWER_TIME,
  pauses = PAUSES,
  page: Page | undefined = globalThis.document,
): () => void {
  if (!stale) tasks = undefined;
  error = null;
  let tries = 0;
  let reads: { unsubscribe(): void } | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let answered = false; // the first read is in
  let stopped = false;
  let paused = false;

  const giveUp = (e: unknown) => {
    if (stopped) return;
    fresh(undefined);
    error = e;
    nowSettled();
  };

  let failing = false; // a failed read reports twice: from the query and from liveQuery
  const failed = (e: unknown) => {
    if (failing || stopped || paused) return;
    failing = true;
    reads?.unsubscribe();
    if (tries >= pauses.length) {
      clearTimeout(timer);
      return giveUp(e);
    }
    retrying = true;
    retry = setTimeout(start, pauses[tries++]);
  };

  // Caught in the query too: liveQuery keeps a closed database's error to itself, and that is
  // what a read gets after an open that failed
  const read = () =>
    db.tasks.toArray().catch((e) => {
      failed(e);
      throw e;
    });

  function start() {
    failing = false;
    // The first read gets `wait` to answer, counted while the page shows
    if (!answered) {
      timer ??= setTimeout(() => giveUp(new Error(`No answer from the database in ${wait / 1000} seconds.`)), wait);
    }
    reads = liveQuery(read).subscribe({
      next(read) {
        answered = true;
        clearTimeout(timer);
        tries = 0;
        fresh(read);
        error = null;
        nowSettled();
      },
      error: failed,
    });
  }
  function pause() {
    paused = true;
    clearTimeout(retry);
    reads?.unsubscribe();
    if (!answered) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  const onVisibility = () => {
    if (page!.hidden) pause();
    else if (paused) {
      paused = false;
      start();
    }
  };
  page?.addEventListener('visibilitychange', onVisibility);
  if (page?.hidden) paused = true;
  else start();

  return () => {
    stopped = true;
    page?.removeEventListener('visibilitychange', onVisibility);
    clearTimeout(timer);
    clearTimeout(retry);
    reads?.unsubscribe();
  };
}
