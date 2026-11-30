import Dexie from 'dexie';
import { untrack } from 'svelte';
import { ulid } from 'ulid';
import { DRIVE_AVAILABLE } from '../config';
import { db as shown, FIRST_DATABASE, type Database } from '../db';
import { DriveAuthError, DriveBackend, fetchEmail, ORIGIN as DRIVE_ORIGIN } from './drive';
import { exportData } from './data-file';
import { contentKey, SignedOutError, startFrom, syncWith } from './engine';
import { loadGoogle, refreshToken, signIn, signOut } from './google-auth';
import { onLocalChange } from './local-changes';
import {
  accountOf,
  deviceId,
  identity,
  lastAccount,
  loadSettings,
  NOT_SYNCED,
  saveSettings,
  type DriveSettings,
  type Settings,
} from './settings';
import { isUneditedDemo } from '../tasks/demo-tasks';
import { serverUrl, WebDavBackend } from './webdav';

// When and how an account syncs, with Google Drive or a WebDAV server, and the state the sync
// menu shows. Syncs on open, when the app comes back into view or its window gets focus, as
// soon as a task is added, a few seconds after other edits, and every minute. Never blocks
// the app: everything is saved locally first. A sync with nothing to do is a single small
// request.

const EDIT_DELAY = 3_000;
const INTERVAL = 60_000;
const FOCUS_GAP = 5_000; // focus often comes with coming into view, which already synced
const EXPIRY_MARGIN = 60_000; // don't start a sync with a token about to run out

/** This device already has this account. */
export class TakenError extends Error {
  constructor(connection: Settings) {
    super(`${accountOf(connection)} is already on this device.`);
  }
}

export interface SyncOptions {
  /** Whether this device already has this account, with tasks of its own (see identity). */
  taken?: (account: string) => boolean;
}

/**
 * The sync of one database. Everything it reads and writes goes to `db`, so a sync that is
 * still running once the app shows other tasks can't write into them.
 */
export function createSync(db: Database, { taken }: SyncOptions = {}) {
  const state = $state({
    driveAvailable: DRIVE_AVAILABLE,
    ready: false, // the connection this device saved has been read
    service: null as Settings['service'] | null, // null: not syncing
    account: '', // the Google email, or the WebDAV user and server
    identity: null as string | null, // see identity in settings.ts
    // A connect waits for an answer: the tasks here are from another account (`from`)
    question: null as { from: string; account: string } | null,
    syncing: false,
    // The first sync with the account runs: its tasks are not here yet. Not a new try after one
    // that failed, so the lists don't go back to loading each minute
    firstSync: false,
    changesWaiting: false, // an edit waits for the next sync to start
    needsSignIn: false, // the service signed this device out: signing in again fixes it
    needsUpdate: false, // a device synced from a newer version: a reload fixes it
    error: '',
    lastSyncedAt: null as string | null,
  });

  let settings: Settings | null = null;
  let device = ''; // names this device's file: one per install, kept through reconnects
  let tidied = false; // stale files cleared out since the app opened
  // The WebDAV password the server last turned down: not sent again, as servers can lock out
  // an address after repeated failed sign-ins. A new one, here or from another tab, is tried.
  let rejectedPassword: string | null = null;
  let lastStart = 0;
  let running: Promise<void> | null = null;
  let again = false;
  let editTimer: ReturnType<typeof setTimeout> | undefined;
  // A quiet sign-in failed (e.g. signed out of Google in this browser): the next try shows
  // Google's full sign-in. It can't follow straight on, as the popup needs a fresh click.
  let fullSignIn = false;
  let asked: Settings | null = null; // the connection the question is about
  let stopped = false;
  let nowReady = () => {};
  /** Settles once this device's connection has been read (see state.ready), or can't be. */
  const ready = new Promise<void>((resolve) => (nowReady = resolve));
  const listening = new AbortController(); // ends the listeners that start syncs
  let interval: ReturnType<typeof setInterval> | undefined;

  /** Takes in what another tab of the app saved: a sync, a new token, a disconnect. */
  async function catchUp() {
    const saved = await loadSettings(db);
    if (saved && settings && identity(saved) === identity(settings)) Object.assign(settings, saved);
    else {
      // Disconnected or switched: what this tab showed was about the old connection
      settings = saved;
      tidied = false;
      rejectedPassword = null;
      state.needsSignIn = false;
      state.needsUpdate = false;
      state.error = '';
      show();
    }
  }

  // The first database's is named from before WebDAV and several accounts; kept so tabs still
  // on an older version take turns with this one
  const lock = db.name === FIRST_DATABASE ? 'drive-sync' : `sync ${db.name}`;

  /** One sync of a database at a time across this device's open tabs, as they share its file and settings. */
  function oneAtATime(fn: () => Promise<void>): Promise<void> {
    // Not in the transaction of the edit that started the sync: it covers the tasks alone
    const turn = () => Dexie.ignoreTransaction(fn);
    return navigator.locks ? navigator.locks.request(lock, turn) : turn();
  }

  /**
   * Saves the settings from a click, after any sync running in another tab: else that sync,
   * finishing late, could put back the connection this click replaced. Not around syncNow,
   * which takes its own turn (locks don't nest). `next`: what the click chose, put in place
   * again in its turn: a sync of this tab that waited for its own turn first takes in the
   * settings as saved (see catchUp), which are the ones from before the click. `left`: the
   * connection a disconnect ends. `discard`: the tasks here go first, for good and not as
   * deleted tasks, which a sync would take to the account.
   */
  function saveInTurn(next = settings, { left, discard = false }: { left?: Settings; discard?: boolean } = {}) {
    return oneAtATime(async () => {
      settings = next;
      await db.transaction('rw', db.tasks, db.meta, db.settings, async () => {
        if (discard) await Promise.all([db.tasks.clear(), db.meta.clear()]);
        await saveSettings(db, next, left);
      });
    });
  }

  function show() {
    state.service = settings?.service ?? null;
    state.account = settings ? accountOf(settings) : '';
    state.identity = settings ? identity(settings) : null;
    state.lastSyncedAt = settings?.lastSyncedAt ?? null;
  }

  /** Shows Sign in again, with Google's script loading so its popup can open from the click. */
  function askToSignIn() {
    state.needsSignIn = true;
    if (settings?.service === 'drive') loadGoogle().catch(() => {});
  }

  /** Starts connecting to Drive while the Worker gets a new token, rather than after. */
  function warmUpDrive() {
    document.head.querySelector(`link[rel=preconnect][href="${DRIVE_ORIGIN}"]`)?.remove();
    const link = Object.assign(document.createElement('link'), { rel: 'preconnect', href: DRIVE_ORIGIN });
    link.crossOrigin = 'anonymous'; // as Drive's requests are: CORS, without cookies
    document.head.append(link);
  }

  /**
   * The saved token, or a new one from the Worker once it runs out. Null: sign in again. A new
   * one comes with `checked`, which settles once it's known to be this account's.
   */
  async function freshToken(current: DriveSettings): Promise<{ value: string; checked?: Promise<void> } | null> {
    if (current.token.expiresAt - EXPIRY_MARGIN > Date.now()) return { value: current.token.value };
    warmUpDrive();
    const token = await refreshToken(current.connection);
    if (settings !== current) return null; // disconnected meanwhile
    if (!token) {
      askToSignIn();
      return null;
    }
    // The Worker's sign-in should be this account's. Checked while the sync starts reading,
    // which writes nothing until it's done (see DriveBackend).
    const checked = fetchEmail(token.value).then(async (email) => {
      if (settings !== current) throw new Error('Disconnected.'); // not shown: the sync drops it
      if (email !== current.email) {
        signOut(current.connection).catch(() => {});
        throw new SignedOutError('Signed in to another account.'); // asks to sign in again
      }
      state.needsSignIn = false;
      current.token = token;
      await saveSettings(db, settings);
    });
    checked.catch(() => {}); // the sync handles it, if it gets that far
    return { value: token.value, checked };
  }

  /** Where to sync. Null: sign in again first. */
  async function backendFor(current: Settings): Promise<DriveBackend | WebDavBackend | null> {
    if (current.service === 'webdav') {
      return current.password === rejectedPassword ? null : new WebDavBackend(current, device);
    }
    const token = await freshToken(current);
    return token ? new DriveBackend(token.value, device, current.fileId, token.checked) : null;
  }

  async function runOnce(retry = true): Promise<void> {
    const current = settings;
    if (!current) return;
    state.syncing = true;
    state.firstSync = current.lastSyncedAt === null && !state.error && !state.needsSignIn;
    try {
      const started = new Date();
      lastStart = started.getTime();
      const backend = await backendFor(current);
      if (!backend) return;
      const { cursor, dropMissing } = startFrom(current.lastSyncedAt, current.cursor, started);
      const result = await syncWith(
        db,
        backend,
        { cursor, pushedKey: current.pushedKey },
        { dropMissing, tidy: !tidied },
      );
      if (settings !== current) return; // disconnected meanwhile
      tidied = true;
      // The start, not now: a task written during the sync may not be in the file
      Object.assign(current, {
        lastSyncedAt: started.toISOString(),
        cursor: result.cursor,
        pushedKey: result.pushedKey,
      });
      if (current.service === 'drive' && backend instanceof DriveBackend) current.fileId = backend.fileId;
      state.needsSignIn = false;
      await saveSettings(db, settings);
      // Files it couldn't take in: everything else still synced
      state.needsUpdate = result.skipped.newer > 0;
      state.error = result.skipped.newer
        ? 'Another device synced with a newer version of Dumb Tasks. Reload the app to update it.'
        : result.skipped.unreadable
          ? 'The app cannot read the sync file of another device. Changes from that device are not here.'
          : '';
    } catch (e) {
      if (settings !== current) return;
      // Google can end a token early; one fresh token, then ask to sign in.
      if (e instanceof DriveAuthError && current.service === 'drive' && retry) {
        current.token.expiresAt = 0;
        return await runOnce(false);
      }
      if (e instanceof SignedOutError) {
        if (current.service === 'webdav') rejectedPassword = current.password;
        askToSignIn();
      } else state.error = (e as Error).message;
    } finally {
      state.syncing = false;
      state.firstSync = false;
      show();
    }
  }

  /** Syncs now, or straight after the sync already running (which may have missed an edit). */
  function syncNow(): Promise<void> {
    clearTimeout(editTimer);
    state.changesWaiting = false; // this sync, or the one after the running one, takes them
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await oneAtATime(async () => {
          await catchUp();
          await runOnce();
        });
      } while (again);
      running = null;
    })();
    return running;
  }

  /** Starts syncing with these settings, from scratch. `discard`: without the tasks here. */
  async function connect(next: Settings, discard = false) {
    settings = next;
    tidied = false;
    rejectedPassword = null;
    state.needsSignIn = false;
    await saveInTurn(next, { discard });
    show();
    await syncNow();
  }

  /** Turns down an account this device already has: its tasks would be here twice. */
  function free(next: Settings): Settings {
    if (taken?.(identity(next))) throw new TakenError(next);
    return next;
  }

  /**
   * The account the tasks here synced with last, when a sync with `next` would take them to
   * another one. Untouched demo tasks and deleted tasks don't count as tasks.
   */
  async function tasksFrom(next: Settings): Promise<string | null> {
    const last = await lastAccount(db);
    if (!last || last.identity === identity(next)) return null;
    const tasks = await db.tasks.filter((t) => !t.deletedAt && !isUneditedDemo(t)).count();
    return tasks ? last.account : null;
  }

  /** Syncs with `next`, after a question when that takes one account's tasks to another. */
  async function offer(next: Settings) {
    const from = await tasksFrom(next);
    if (!from) return connect(next);
    asked = next;
    state.question = { from, account: accountOf(next) };
  }

  /** Ends the question, and gives the connection it was about. */
  function takeAsked(): Settings | null {
    const next = asked;
    asked = null;
    state.question = null;
    return next;
  }

  /** An answer to the question: sync with the account, the tasks here added to its own. */
  async function merge() {
    const next = takeAsked();
    if (next) await connect(next);
  }

  /** An answer to the question: sync with the account, the tasks here deleted first. */
  async function discard() {
    const next = takeAsked();
    if (next) await connect(next, true);
  }

  /** The answer to the question, or to none: leave it. A Drive sign-in is forgotten again. */
  function cancel() {
    const next = takeAsked();
    if (next?.service === 'drive') signOut(next.connection).catch(() => {});
  }

  /** Turns Drive sync on from a click: opens Google's sign-in popup. */
  async function connectDrive() {
    cancel();
    state.error = '';
    const connection = ulid().toLowerCase();
    let signedIn = false;
    try {
      const token = await signIn(connection);
      signedIn = true;
      const email = await fetchEmail(token.value);
      await offer(free({ service: 'drive', email, token, fileId: null, connection, ...NOT_SYNCED }));
    } catch (e) {
      // Nothing was saved that could use the sign-in, so its cookie goes too
      if (signedIn) signOut(connection).catch(() => {});
      state.error = (e as Error).message;
    }
  }

  /** Signs in again after Google signed this device out. From a click: it opens a popup. */
  async function reconnectDrive() {
    if (settings?.service !== 'drive') return;
    const current = settings;
    state.error = '';
    try {
      const token = await signIn(current.connection, fullSignIn ? undefined : current.email);
      const email = await fetchEmail(token.value);
      if (settings !== current) return; // disconnected meanwhile
      // Merging this device's tasks into another account should be a choice, not a slip
      if (email !== current.email) {
        signOut(current.connection).catch(() => {}); // the Worker now holds the other account's sign-in
        throw new Error(`This is ${email}, not ${current.email}. To use a different account, disconnect first.`);
      }
      current.token = token;
      fullSignIn = false;
      state.needsSignIn = false;
      await saveInTurn();
      show();
      await syncNow();
    } catch (e) {
      fullSignIn = true;
      state.error = (e as Error).message;
    }
  }

  /** Turns WebDAV sync on, once a check finds the address and sign-in work. */
  async function connectWebDav(url: string, username: string, password: string) {
    cancel();
    state.error = '';
    try {
      const account = { url: serverUrl(url), username: username.trim(), password };
      await new WebDavBackend(account, device).check();
      await offer(free({ service: 'webdav', ...account, ...NOT_SYNCED }));
    } catch (e) {
      state.error = (e as Error).message;
    }
  }

  /**
   * Signs in again with a new password, after the server turned the saved one down. Same
   * server and user only: switching means disconnecting first, as with Drive.
   */
  async function reconnectWebDav(password: string) {
    if (settings?.service !== 'webdav') return;
    const current = settings;
    state.error = '';
    try {
      await new WebDavBackend({ ...current, password }, device).check();
      if (settings !== current) return; // disconnected meanwhile
      current.password = password;
      state.needsSignIn = false;
      await saveInTurn();
      await syncNow();
    } catch (e) {
      state.error = (e as Error).message;
    }
  }

  /** Stops syncing on this device. Tasks stay here and on the service. */
  async function disconnect() {
    const was = settings;
    settings = null;
    state.needsSignIn = false;
    state.needsUpdate = false;
    state.error = '';
    show();
    await saveInTurn(null, { left: was ?? undefined });
    show();
    if (was?.service === 'drive') signOut(was.connection).catch(() => {});
  }

  /** Syncs, and says whether the account then has every change made here. */
  async function flush(): Promise<boolean> {
    await syncNow();
    return !settings || settings.pushedKey === (await contentKey(await exportData(db)));
  }

  /** Loads this device's connection and syncs from then on, until `stop`. */
  async function start() {
    try {
      device = await deviceId(db);
      settings = await loadSettings(db);
    } finally {
      nowReady();
    }
    if (stopped) return; // while it loaded
    show();
    state.ready = true;

    onLocalChange((now) => {
      if (!settings) return;
      if (now) return void syncNow();
      clearTimeout(editTimer);
      state.changesWaiting = true;
      editTimer = setTimeout(syncNow, EDIT_DELAY);
    });

    const { signal } = listening;
    document.addEventListener(
      'visibilitychange',
      () => {
        // Coming back: pull what other devices did. Leaving: push any edit still waiting.
        if (settings) syncNow();
      },
      { signal },
    );
    window.addEventListener(
      'focus',
      () => {
        if (settings && Date.now() - lastStart > FOCUS_GAP) syncNow();
      },
      { signal },
    );
    window.addEventListener('online', () => settings && syncNow(), { signal });
    interval = setInterval(() => {
      if (settings && document.visibilityState === 'visible') syncNow();
    }, INTERVAL);

    if (settings) await syncNow();
  }

  /**
   * Ends this sync: no more syncs start by themselves. Edits that wait are pushed first, and a
   * sync that is running finishes, both into this sync's own database.
   */
  async function stop() {
    stopped = true;
    cancel();
    listening.abort();
    clearInterval(interval);
    onLocalChange(() => {});
    if (settings && state.changesWaiting) await syncNow();
    else await running;
  }

  return {
    state,
    ready,
    start,
    stop,
    syncNow,
    connectDrive,
    reconnectDrive,
    connectWebDav,
    reconnectWebDav,
    disconnect,
    flush,
    merge,
    discard,
    cancel,
  };
}

export type Sync = ReturnType<typeof createSync>;

// The sync of the database the app shows: what the sync menu reads and what its buttons call
let open = $state.raw(createSync(shown));

/** The sync state of the database the app shows. */
export const sync = {} as Sync['state'];
for (const key of Object.keys(untrack(() => open.state)) as (keyof Sync['state'])[]) {
  Object.defineProperty(sync, key, {
    enumerable: true,
    get: () => open.state[key],
    set: (value: never) => (open.state[key] = value),
  });
}

export const syncNow = () => open.syncNow();
export const connectDrive = () => open.connectDrive();
export const reconnectDrive = () => open.reconnectDrive();
export const connectWebDav = (...account: Parameters<Sync['connectWebDav']>) => open.connectWebDav(...account);
export const reconnectWebDav = (password: string) => open.reconnectWebDav(password);
export const disconnect = () => open.disconnect();
export const flush = () => open.flush();
export const merge = () => open.merge();
export const discard = () => open.discard();
export const cancel = () => open.cancel();

/**
 * Syncs the database the app shows now. Called at startup, and after a switch and stopSync.
 * Settles after the first sync; `ready` as soon as the sync menu can be used.
 */
export function startSync(options?: SyncOptions): Promise<void> & { ready: Promise<void> } {
  open = createSync(shown, options);
  return Object.assign(open.start(), { ready: open.ready });
}

/**
 * Ends the sync of the account that was open (see `stop`), and shows no sync until startSync:
 * what it showed was about that account. Until then `sync.ready` is false, and the sync menu
 * offers nothing to act on. Settles once that sync is over.
 */
export function stopSync(): Promise<void> {
  const was = open;
  open = createSync(shown);
  return was.stop();
}
