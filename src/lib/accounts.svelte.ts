import Dexie from 'dexie';
import { ulid } from 'ulid';
import { createDatabase, db, FIRST_DATABASE, inTime, isDatabaseNewer, showDatabase } from './db';
import { handleShareTarget, requestPersistentStorage } from './startup';
import { dropOldTasks } from './sync/data-file';
import { fetchEmail } from './sync/drive';
import { signIn, signOut } from './sync/google-auth';
import { accountOf, identity, loadSettings, NOT_SYNCED, saveSettings, type Settings } from './sync/settings';
import {
  discard,
  disconnect,
  flush,
  startSync,
  stopSync,
  sync,
  TakenError,
} from './sync/sync.svelte';
import { serverUrl, WebDavBackend } from './sync/webdav';
import { addDemoTasks, refreshDemoDeadlines } from './tasks/demo-tasks';
import { clearHistory } from './tasks/history.svelte';
import { refreshColoursOnce } from './tasks/recolour';
import { forgetTasks, showOutdated, showRetrying, showUnreadable, watchTasks } from './tasks/stored.svelte';

// The accounts on this device: Google accounts and WebDAV servers. Each has a database of its
// own with its own sync connection, so one device can keep, say, a person's own tasks apart
// from the tasks of an account they share. One account is open at a time: the app shows and
// edits its tasks, and only it syncs. A device with no account has one entry, not connected,
// for the tasks it holds.

export interface Account {
  id: string;
  label: string; // the Google email, or the WebDAV user and server. Empty: not connected
  identity: string | null; // see identity in settings.ts. Null: not connected
}

/** The entry every device starts with, in the database installed apps have. */
const FIRST = 'first';

// localStorage: the accounts, so the menu can name them without opening each database, and the
// account opened last, for a new tab. sessionStorage: this tab's open account, so a reload
// stays on it whatever other tabs open.
const ACCOUNTS = 'accounts';
const OPEN = 'account';

export const accounts = $state({
  all: [{ id: FIRST, label: '', identity: null }] as Account[],
  open: FIRST,
});

const databaseName = (id: string) => (id === FIRST ? FIRST_DATABASE : `${FIRST_DATABASE}-${id}`);
/** Where an account keeps the colour rules it has seen (see refreshColoursOnce). */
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
    // Storage blocked: the accounts are there until the tab closes
  }
}

function savedAccounts(): Account[] {
  let saved: Account[] = [];
  try {
    const parsed: unknown = JSON.parse(read('localStorage', ACCOUNTS) ?? '[]');
    if (Array.isArray(parsed)) {
      saved = parsed
        .filter((a) => typeof a?.id === 'string' && typeof a.label === 'string')
        .map(({ id, label, identity }) => ({ id, label, identity: typeof identity === 'string' ? identity : null }));
    }
  } catch {
    // Not JSON: as if none were saved
  }
  // None: a new device, or every account was removed at once from two tabs
  return saved.length ? saved : [{ id: FIRST, label: '', identity: null }];
}

function save() {
  write('localStorage', ACCOUNTS, JSON.stringify(accounts.all));
}

function remember(id: string) {
  write('sessionStorage', OPEN, id);
  write('localStorage', OPEN, id);
}

/** Whether this device has this account, in an entry other than `except`. */
const taken = (account: string, except?: string) =>
  accounts.all.some((a) => a.id !== except && a.identity === account);

/** Adds this connection as an account with a database of its own, and opens it. */
async function openAsNewAccount(connection: Settings) {
  if (taken(identity(connection))) throw new TakenError(connection);
  const account = { id: ulid().toLowerCase(), label: accountOf(connection), identity: identity(connection) };
  const database = createDatabase(databaseName(account.id));
  await saveSettings(database, connection);
  database.close();
  accounts.all.push(account);
  save();
  await switchTo(account.id);
}

/**
 * Adds a Google account, from a click: opens Google's sign-in popup. Throws what went wrong,
 * for the menu to show: it is not about the open account's sync.
 */
export async function addDriveAccount() {
  const connection = ulid().toLowerCase();
  const token = await signIn(connection);
  try {
    const email = await fetchEmail(token.value);
    await openAsNewAccount({ service: 'drive', email, token, fileId: null, connection, ...NOT_SYNCED });
  } catch (e) {
    signOut(connection).catch(() => {}); // nothing was saved that could use the sign-in
    throw e;
  }
}

/** Adds a WebDAV server, once a check finds the address and sign-in work. Throws as for Drive. */
export async function addWebDavAccount(url: string, username: string, password: string) {
  const account = { url: serverUrl(url), username: username.trim(), password };
  await new WebDavBackend(account, '').check(); // no device: a check names no file
  await openAsNewAccount({ service: 'webdav', ...account, ...NOT_SYNCED });
}

/** An answer to sync's question: the tasks here go, undo steps and all, and the account's show. */
export async function discardTasks() {
  clearHistory();
  await discard();
}

let stopWatching = () => {};
// What `load` started in the open account's database, over once this settles
let loaded: Promise<unknown> = Promise.resolve();

/**
 * Brings up the database the app now shows: the same steps for the account open at startup
 * and for one switched to. False: it can't be used, and the app says why.
 */
async function load(atStartup: boolean): Promise<boolean> {
  const shown = db;
  const id = accounts.open;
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
  // Another tab is upgrading the database to a newer version, or has removed the account:
  // reload, into that version or another account, rather than keep writing the old shape.
  shown.on('versionchange', () => {
    leave();
    if (db === shown) location.reload(); // not for an account this tab has left
    return false; // instead of Dexie's own close, which reopens on the next write
  });

  // Only the database a device starts with gets the demo. A task shared on a first visit
  // doesn't stop it
  const demo = id === FIRST ? addDemoTasks(shown).then(() => refreshDemoDeadlines(shown)) : Promise.resolve();
  if (atStartup) {
    demo.finally(handleShareTarget);
    requestPersistentStorage();
  }
  const dropped = dropOldTasks(shown); // sync does this too, but not every device syncs
  // After the first sync, so it sees every device's tasks. Not once another account is open
  const started = startSync({ taken: (account) => taken(account, id) });
  const synced = started.finally(() => db === shown && refreshColoursOnce(coloursKey(id)));
  loaded = Promise.allSettled([demo, dropped, synced]);
  stopWatching = watchTasks();
  await started.ready; // the sync menu can be used
  return true;
}

/** Called once at startup: opens this tab's account, or for a new tab the one opened last. */
export async function startAccounts() {
  accounts.all = savedAccounts();
  const wanted = read('sessionStorage', OPEN) ?? read('localStorage', OPEN);
  const id = accounts.all.some((a) => a.id === wanted) ? wanted! : accounts.all[0].id;
  accounts.open = id;
  write('sessionStorage', OPEN, id);
  if (id !== FIRST) showDatabase(createDatabase(databaseName(id)));

  // Another tab added or removed an account
  globalThis.addEventListener?.('storage', (e) => {
    if (e.key === ACCOUNTS) accounts.all = savedAccounts();
  });
  // An entry is the account its database syncs with
  $effect.root(() => {
    $effect(() => {
      const account = accounts.all.find((a) => a.id === accounts.open);
      if (!account || !sync.ready) return;
      if (account.label === sync.account && account.identity === sync.identity) return;
      account.label = sync.account;
      account.identity = sync.identity;
      save();
    });
  });

  await load(true);
}

// Switches and removals, one at a time: the next starts once the last has its database up
let turns: Promise<unknown> = Promise.resolve();
function inTurn<T>(fn: () => Promise<T>): Promise<T> {
  const turn = turns.then(fn, fn);
  turns = turn.catch(() => {});
  return turn;
}
// The database of the account switched away from has closed
let closed: Promise<unknown> = Promise.resolve();

/**
 * Shows another account, with no reload. The account that was open pushes the edits that wait
 * and stops syncing; a sync of it still running finishes into its own database.
 */
export function switchTo(id: string): Promise<void> {
  return inTurn(() => show(id));
}

async function show(id: string) {
  if (id === accounts.open || !accounts.all.some((a) => a.id === id)) return;
  const old = db;
  stopWatching();
  forgetTasks();
  // Closed once nothing uses it: an account this tab has left may be removed in another tab.
  // For good: a late read must not open it again, which would bring a removed one back
  closed = Promise.allSettled([loaded, stopSync()]).then(() => old.close({ disableAutoOpen: true }));
  // Waits for the task writes already under way, so none goes on in the next database
  await inTime(old.transaction('rw', old.tasks, old.meta, old.settings, () => {})).catch(() => {});
  clearHistory();
  showDatabase(createDatabase(databaseName(id)));
  accounts.open = id;
  // Not an account whose database can't be used: a reload goes back to one that can
  if (await load(false)) remember(id);
}

/**
 * Stops syncing with the open account. The only one: its tasks stay on this device, not
 * connected. One of several: it goes from this device, tasks and all, and another opens.
 * Its tasks stay in the account. Another tab that shows it reloads into another account.
 *
 * False: nothing was done, as the account doesn't have every change made here (offline, or
 * signed out) and removing it would lose them. `lose`: remove it all the same.
 */
export function disconnectAccount(lose = false): Promise<boolean> {
  const id = accounts.open;
  return inTurn(async () => {
    if (id !== accounts.open) return true; // a switch or another disconnect came first
    const next = accounts.all.find((a) => a.id !== id);
    if (!next) {
      await disconnect();
      return true;
    }
    // No last sync when told to lose them: it has just failed, and would be waited for again
    if (!lose && !(await flush())) return false;
    await show(next.id);
    await closed;
    const name = databaseName(id);
    const gone = createDatabase(name);
    const connection = await loadSettings(gone).catch(() => null);
    gone.close();
    if (connection?.service === 'drive') signOut(connection.connection).catch(() => {});
    accounts.all = accounts.all.filter((a) => a.id !== id);
    save();
    try {
      localStorage.removeItem(coloursKey(id));
    } catch {
      // Storage blocked: nothing was kept there
    }
    // Not for ever: a tab that never closes the database (a frozen one on Android) would
    // hold up every later switch. The delete goes through once that tab lets go
    await inTime(Dexie.delete(name)).catch(() => {});
    return true;
  });
}
