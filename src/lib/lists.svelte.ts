import { ulid } from 'ulid';
import { createDatabase, db, FIRST_DATABASE, inTime, isDatabaseNewer, showDatabase } from './db';
import { handleShareTarget, requestPersistentStorage } from './startup';
import { dropOldTasks } from './sync/data-file';
import { startSync, stopSync, sync } from './sync/sync.svelte';
import { addDemoTasks, refreshDemoDeadlines } from './tasks/demo-tasks';
import { clearHistory } from './tasks/history.svelte';
import { refreshColoursOnce } from './tasks/recolour';
import { forgetTasks, showOutdated, showRetrying, showUnreadable, watchTasks } from './tasks/stored.svelte';

// The lists on this device. Each is a database of its own with its own sync connection, so
// one device can keep, say, the tasks of two Google accounts apart. One list is open at a
// time: the app shows and edits its tasks, and only it syncs.

export interface List {
  id: string;
  label: string; // the account it syncs with, or last did. Empty: it never synced
}

/** The list every device starts with. It can't be removed. */
export const FIRST = 'first';

// localStorage: the lists, so the menu can name them without opening each database, and the
// list opened last, for a new tab. sessionStorage: this tab's open list, so a reload stays
// on it whatever other tabs open.
const LISTS = 'lists';
const OPEN = 'list';

export const lists = $state({
  all: [{ id: FIRST, label: '' }] as List[],
  open: FIRST,
});

const databaseName = (id: string) => (id === FIRST ? FIRST_DATABASE : `${FIRST_DATABASE}-${id}`);
/** Where a list keeps the colour rules it has seen (see refreshColoursOnce). */
const coloursKey = (id: string) => (id === FIRST ? 'colours' : `colours ${id}`);

function read(storage: 'localStorage' | 'sessionStorage', key: string): string | null {
  try {
    return globalThis[storage].getItem(key);
  } catch {
    return null; // storage blocked
  }
}

function write(storage: 'localStorage' | 'sessionStorage', key: string, value: string) {
  try {
    globalThis[storage].setItem(key, value);
  } catch {
    // Storage blocked: the lists are there until the tab closes
  }
}

function savedLists(): List[] {
  let saved: List[] = [];
  try {
    const parsed: unknown = JSON.parse(read('localStorage', LISTS) ?? '[]');
    if (Array.isArray(parsed)) {
      saved = parsed.filter((l) => typeof l?.id === 'string' && typeof l.label === 'string');
    }
  } catch {
    // Not JSON: as if none were saved
  }
  const first = saved.find((l) => l.id === FIRST) ?? { id: FIRST, label: '' };
  return [first, ...saved.filter((l) => l.id !== FIRST)];
}

function save() {
  write('localStorage', LISTS, JSON.stringify(lists.all));
}

function remember(id: string) {
  write('sessionStorage', OPEN, id);
  write('localStorage', OPEN, id);
}

/** Adds a list, with nothing in it. `switchTo` opens it. */
export function addList(label = ''): List {
  const list = { id: ulid().toLowerCase(), label };
  lists.all.push(list);
  save();
  return list;
}

let stopWatching = () => {};
// What `load` started in the open list's database, over once this settles
let loaded: Promise<unknown> = Promise.resolve();

/**
 * Brings up the database the app now shows: the same steps for the list open at startup
 * and for one switched to. False: it can't be used, and the app says why.
 */
async function load(atStartup: boolean): Promise<boolean> {
  const shown = db;
  const id = lists.open;
  /** Stops this copy of the app using the database. */
  const leave = () => shown.close({ disableAutoOpen: true });

  // The database doesn't open or doesn't answer (seen on a reload in Chrome on Android), even
  // after a few tries: say so, with a button to reload. Carrying on would show empty lists and no
  // sync account, as if the tasks were gone.
  let newer: boolean;
  try {
    newer = await isDatabaseNewer(showRetrying);
  } catch (error) {
    leave();
    showUnreadable(error);
    return false;
  }
  // A newer version of the app upgraded the database (normally the service worker updates
  // this copy first, so this is rare): leave the data alone and ask for a reload.
  if (newer) {
    leave();
    showOutdated();
    return false;
  }
  // Another tab is upgrading the database to a newer version, or has removed the list: reload,
  // into that version or the first list, rather than keep writing the old shape.
  shown.on('versionchange', () => {
    leave();
    location.reload();
    return false; // instead of Dexie's own close, which reopens on the next write
  });

  // Only the first list gets the demo. A task shared on a first visit doesn't stop it
  const demo = id === FIRST ? addDemoTasks().then(() => refreshDemoDeadlines()) : Promise.resolve();
  if (atStartup) {
    demo.finally(handleShareTarget);
    requestPersistentStorage();
  }
  const dropped = dropOldTasks(shown); // sync does this too, but not every list syncs
  // After the first sync, so it sees every device's tasks. Not once another list is open
  const synced = startSync().finally(() => db === shown && refreshColoursOnce(coloursKey(id)));
  loaded = Promise.allSettled([demo, dropped, synced]);
  stopWatching = watchTasks();
  return true;
}

/** Called once at startup: opens this tab's list, or for a new tab the list opened last. */
export async function startLists() {
  lists.all = savedLists();
  const wanted = read('sessionStorage', OPEN) ?? read('localStorage', OPEN);
  const id = lists.all.some((l) => l.id === wanted) ? wanted! : FIRST;
  lists.open = id;
  write('sessionStorage', OPEN, id);
  if (id !== FIRST) showDatabase(createDatabase(databaseName(id)));

  // Another tab added, named or removed a list
  globalThis.addEventListener?.('storage', (e) => {
    if (e.key === LISTS) lists.all = savedLists();
  });
  // A list is named after what it syncs with, and keeps the name once it no longer does
  $effect.root(() => {
    $effect(() => {
      const list = lists.all.find((l) => l.id === lists.open);
      if (list && sync.account && list.label !== sync.account) {
        list.label = sync.account;
        save();
      }
    });
  });

  await load(true);
}

let switching: Promise<void> = Promise.resolve();

/**
 * Shows another list, with no reload. The list that was open pushes the edits that wait and
 * stops syncing; a sync of it still running finishes into its own database.
 */
export function switchTo(id: string): Promise<void> {
  // One at a time: a second switch starts once the first has its database up
  switching = switching.then(async () => {
    if (id === lists.open || !lists.all.some((l) => l.id === id)) return;
    const old = db;
    stopWatching();
    forgetTasks();
    // Closed once nothing uses it: a list this tab has left may be removed in another tab
    Promise.allSettled([loaded, stopSync()]).then(() => old.close());
    // Waits for the task writes already under way, so none goes on in the next database
    await inTime(old.transaction('rw', old.tasks, old.meta, old.settings, () => {})).catch(() => {});
    clearHistory();
    showDatabase(createDatabase(databaseName(id)));
    lists.open = id;
    // Not a list whose database can't be used: a reload goes back to one that can
    if (await load(false)) remember(id);
  });
  return switching;
}
