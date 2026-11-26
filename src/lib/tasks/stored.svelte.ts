import { liveQuery } from 'dexie';
import { ANSWER_TIME, db, noteFault } from '../db';
import type { Task } from '../types';

// The tasks as the database has them, for the app to show. A read that fails or never
// answers is tried again. If that doesn't help it's kept as an error, so the app can say so:
// empty lists would look as if the tasks were gone.

const PAUSES = [300, 1_000]; // before each new try at a read that failed

let tasks = $state.raw<Task[] | undefined>(undefined);
let error = $state.raw<unknown>(null);
let outdated = $state(false);
let retrying = $state(false);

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
};

/** For a database that didn't open at all. */
export function showUnreadable(e: unknown) {
  error = e;
}

export function showRetrying() {
  retrying = true;
}

export function showOutdated() {
  outdated = true;
}

/** Reads the tasks now and whenever they change, from any tab. Returns how to stop. */
export function watchTasks(wait = ANSWER_TIME, pauses = PAUSES): () => void {
  tasks = undefined;
  error = null;
  let tries = 0;
  let reads: { unsubscribe(): void } | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const giveUp = (e: unknown) => {
    if (stopped) return;
    noteFault(e);
    error = e;
  };
  const timer = setTimeout(() => giveUp(new Error(`No answer from the database in ${wait / 1000} seconds.`)), wait);

  let failing = false; // a failed read reports twice: from the query and from liveQuery
  const failed = (e: unknown) => {
    if (failing || stopped) return;
    failing = true;
    noteFault(e);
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
    reads = liveQuery(read).subscribe({
      next(read) {
        clearTimeout(timer);
        tries = 0;
        tasks = read;
        error = null;
      },
      error: failed,
    });
  }
  start();

  return () => {
    stopped = true;
    clearTimeout(timer);
    clearTimeout(retry);
    reads?.unsubscribe();
  };
}
