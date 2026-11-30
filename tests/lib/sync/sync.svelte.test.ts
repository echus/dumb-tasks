// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://dumbtasks.app/"}
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { SCHEMA_VERSION } from '$lib/sync/data-file';
import { FakeDav } from '../../helpers/fake-dav';
import { FakeDrive } from '../../helpers/fake-drive';
import { fakeGoogle } from '../../helpers/fake-google';
import { serve } from '../../helpers/fake-server';
import { clearDevice, openTab, setUpDevice, type Tab } from '../../helpers/test-device';

// Built when a tab first loads the sync module, after this file's top level has run
vi.mock('$lib/sync/google-auth', () => google.module);
vi.mock('$lib/config', () => google.config);
const google = fakeGoogle();

let dav: FakeDav;
let other: FakeDav; // a second server, to switch to
let drive: FakeDrive;
let fetchSpy: Mock<typeof fetch>;

/** A newly opened tab, connected to the server. */
async function connectedTab(server = dav): Promise<Tab> {
  const tab = await openTab();
  await tab.connectWebDav(server.root, server.username, server.password);
  expect(tab.sync.error).toBe('');
  return tab;
}

beforeEach(() => {
  google.reset();
  dav = new FakeDav();
  other = new FakeDav('https://dav.example.org/files/', 'someone', 'other secret');
  drive = new FakeDrive();
  drive.tokens = google.tokens;
  fetchSpy = vi.fn(serve(dav, other, drive));
  vi.stubGlobal('fetch', fetchSpy);
  setUpDevice();
  // No syncs every minute, only the ones asked for. Date: to let tokens run out
  vi.useFakeTimers({ toFake: ['setInterval', 'Date'] });
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await clearDevice();
});

describe('a password the server turns down', () => {
  it('is not sent again, so the server does not lock out this address', async () => {
    const tab = await connectedTab();
    dav.password = 'changed';
    await tab.syncNow();
    expect(tab.sync.needsSignIn).toBe(true);

    dav.calls = [];
    await tab.syncNow();
    await tab.syncNow();
    expect(dav.calls).toEqual([]);
  });

  it('is replaced by signing in again', async () => {
    const tab = await connectedTab();
    dav.password = 'changed';
    await tab.syncNow();

    await tab.reconnectWebDav('changed');
    expect(tab.sync).toMatchObject({ needsSignIn: false, error: '' });
    dav.calls = [];
    await tab.syncNow();
    expect(dav.calls).not.toEqual([]);
  });

  it('is replaced by signing in again in another tab', async () => {
    const a = await connectedTab();
    const b = await openTab();
    dav.password = 'changed';
    await a.syncNow();
    await b.syncNow();

    await b.reconnectWebDav('changed');
    dav.calls = [];
    await a.syncNow();
    expect(a.sync.needsSignIn).toBe(false);
    expect(dav.calls).not.toEqual([]);
  });
});

describe('a local edit', () => {
  const synced = (text: string) => [...dav.files.values()].some((f) => f.content.includes(text));

  it('is pushed straight away when it adds a task', async () => {
    const tab = await connectedTab();
    const { addTask } = await import('$lib/tasks/tasks'); // this tab's
    await addTask('buy milk');
    expect(tab.sync.changesWaiting).toBe(false);
    // Not the 3 s other edits wait, only the gap WebDAV leaves between writes
    await vi.waitFor(() => expect(synced('buy milk')).toBe(true), { timeout: 2_500 });
  });

  it('shows as syncing while it waits for the next sync', async () => {
    const tab = await connectedTab();
    const { addTask, editText } = await import('$lib/tasks/tasks');
    const id = (await addTask('buy milk'))!;
    await tab.syncNow();
    await editText(id, 'buy oat milk');
    expect(tab.sync.changesWaiting).toBe(true);
    await tab.syncNow();
    expect(tab.sync.changesWaiting).toBe(false);
    expect(synced('buy oat milk')).toBe(true);
  });
});

describe('the first sync with an account', () => {
  /** Connects, and holds the server's replies once it has let the check before the connect through. */
  async function connectUpToFirstSync(tab: Tab) {
    const check = dav.gate.hold();
    const connecting = tab.connectWebDav(dav.root, dav.username, dav.password);
    await check.arrived;
    check.release();
    const first = dav.gate.hold();
    await first.arrived;
    return { connecting, release: first.release };
  }

  it('shows as the first one until the tasks of the account are here, and later syncs do not', async () => {
    const tab = await openTab();
    const { connecting, release } = await connectUpToFirstSync(tab);
    expect(tab.sync).toMatchObject({ service: 'webdav', syncing: true, firstSync: true });
    release();
    await connecting;
    expect(tab.sync).toMatchObject({ syncing: false, firstSync: false, error: '' });

    const later = dav.gate.hold();
    const syncing = tab.syncNow();
    await later.arrived;
    expect(tab.sync).toMatchObject({ syncing: true, firstSync: false });
    later.release();
    await syncing;
  });

  it('does not show as the first one again in a new try after it failed', async () => {
    const tab = await openTab();
    const { connecting, release } = await connectUpToFirstSync(tab);
    dav.failWith = 500;
    release();
    await connecting;
    expect(tab.sync.error).not.toBe('');
    expect(tab.sync).toMatchObject({ syncing: false, firstSync: false, lastSyncedAt: null });

    dav.failWith = null;
    const again = dav.gate.hold();
    const syncing = tab.syncNow();
    await again.arrived;
    expect(tab.sync).toMatchObject({ syncing: true, firstSync: false });
    again.release();
    await syncing;
    expect(tab.sync.error).toBe('');
    expect(tab.sync.lastSyncedAt).not.toBeNull();
  });
});

describe('a sync of another database', () => {
  const SECOND = 'dumb-tasks-second';
  const onOther = (text: string) => [...other.files.values()].some((f) => f.content.includes(text));

  let second: ReturnType<Tab['createSync']>;

  // Stopped, or its listeners would sync with the next test's servers
  afterEach(async () => {
    await second.stop();
    await Dexie.delete(SECOND);
  });

  /** A tab that syncs its tasks with `dav`, and a second database that syncs with `other`. */
  async function twoSyncs() {
    const tab = await connectedTab();
    const { createDatabase, db: shown } = await import('$lib/db');
    const { addTask } = await import('$lib/tasks/tasks');
    await addTask('buy milk');
    await tab.syncNow();
    // The same task, as a phone would have put it on the other server
    const [file] = [...dav.files.values()];
    other.add('device-phone.json', file.content.replace('buy milk', 'water plants'));

    const db = createDatabase(SECOND);
    second = tab.createSync(db);
    await second.start();
    await second.connectWebDav(other.root, other.username, other.password);
    expect(second.state.error).toBe('');
    return { tab, shown, db, addTask };
  }

  const texts = async (db: { tasks: { toArray(): Promise<{ text: string }[]> } }) =>
    (await db.tasks.toArray()).map((t) => t.text);

  it('reads and writes that database, not the one the app shows', async () => {
    const { tab, shown, db, addTask } = await twoSyncs();
    expect(await texts(db)).toEqual(['water plants']);
    expect(await texts(shown)).toEqual(['buy milk']);

    await addTask('feed cat');
    await Promise.all([tab.syncNow(), second.syncNow()]);
    expect(onOther('feed cat')).toBe(false);
    expect(await texts(db)).toEqual(['water plants']);
  });

  it('pushes the edits that wait when it stops, and then syncs no more', async () => {
    const { db } = await twoSyncs();
    const { localChanged } = await import('$lib/sync/local-changes');
    const [task] = await db.tasks.toArray();
    await db.tasks.put({ ...task, id: `${task.id}2`, text: 'call plumber' });
    localChanged();
    expect(second.state.changesWaiting).toBe(true);

    await second.stop();
    expect(onOther('call plumber')).toBe(true);

    other.calls = [];
    localChanged(true);
    window.dispatchEvent(new Event('online'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(other.calls).toEqual([]);
  });
});

describe('a build without Google Drive', () => {
  it('ignores Drive settings saved by a build with it, until a WebDAV connect replaces them', async () => {
    expect(google.clientId).toBeUndefined();
    vi.resetModules();
    const { db } = await import('$lib/db');
    const token = { value: 'token', expiresAt: Date.now() + 3_600_000 };
    await db.settings.put({ key: 'drive', value: JSON.stringify({ email: 'me@example.com', token }) });

    const tab = await openTab();
    expect(tab.sync.service).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();

    await tab.connectWebDav(dav.root, dav.username, dav.password);
    expect(tab.sync.service).toBe('webdav');
    expect(await db.settings.get('drive')).toBeUndefined();
  });
});

describe('another tab disconnecting', () => {
  it('clears what this tab showed about the old connection', async () => {
    const a = await connectedTab();
    const b = await openTab();
    dav.password = 'changed';
    await a.syncNow();
    await b.syncNow();
    expect(a.sync.needsSignIn).toBe(true);

    await b.disconnect();
    await a.syncNow();
    expect(a.sync).toMatchObject({ service: null, needsSignIn: false, error: '' });
  });

  it('clears an error this tab showed', async () => {
    const a = await connectedTab();
    const b = await openTab();
    dav.failWith = 500;
    await a.syncNow();
    expect(a.sync.error).not.toBe('');

    await b.disconnect();
    await a.syncNow();
    expect(a.sync).toMatchObject({ service: null, error: '' });
  });

  it('clears the ask to reload for a newer version', async () => {
    dav.add('device-newer.json', JSON.stringify({ schemaVersion: SCHEMA_VERSION + 1, tasks: [] }));
    const a = await openTab();
    await a.connectWebDav(dav.root, dav.username, dav.password);
    const b = await openTab();
    expect(a.sync.needsUpdate).toBe(true);

    await b.disconnect();
    await a.syncNow();
    expect(a.sync).toMatchObject({ service: null, needsUpdate: false, error: '' });
  });
});

describe('a disconnect while a sync waits for its turn', () => {
  it('is not undone by that sync', async () => {
    await connectedTab();
    const tab = await openTab(); // loads the connection, and its first sync is done
    const waiting = tab.syncNow(); // takes in the saved settings when its turn comes
    await tab.disconnect();
    await waiting;
    expect(tab.sync.service).toBeNull();
    const reloaded = await openTab();
    expect(reloaded.sync.service).toBeNull();
  });
});

describe('a sync that finishes late in another tab', () => {
  it('does not put back the connection this tab replaced', async () => {
    const a = await connectedTab();
    const b = await openTab();

    // Tab A's sync waits on a slow server, while tab B switches to another one
    const { arrived, release } = dav.gate.hold();
    const late = a.syncNow();
    await arrived;
    const switched = (async () => {
      await b.disconnect();
      await b.connectWebDav(other.root, other.username, other.password);
    })();
    // Lets tab B get as far as it can. Without the lock it saves the new server by now;
    // with it, it waits for tab A whatever the delay
    await new Promise((resolve) => setTimeout(resolve, 50));
    release();
    await Promise.all([late, switched]);

    await a.syncNow();
    await b.syncNow();
    expect(b.sync.account).toBe('someone on dav.example.org');
    expect(a.sync.account).toBe('someone on dav.example.org');
  });
});

describe('Google Drive', () => {
  beforeEach(() => {
    google.clientId = 'client-id';
  });

  /** A newly opened tab, connected to Drive. */
  async function driveTab(): Promise<Tab> {
    const tab = await openTab();
    await tab.connectDrive();
    expect(tab.sync).toMatchObject({ service: 'drive', account: 'me@example.com', error: '' });
    return tab;
  }

  /** The saved token runs out. */
  const anHourLater = () => vi.setSystemTime(Date.now() + 3_600_000);

  /** Signed out: the token runs out, and the Worker can't get a new one. */
  async function signOutOf(tab: Tab) {
    google.workerSignedIn = false;
    anHourLater();
    await tab.syncNow();
    expect(tab.sync.needsSignIn).toBe(true);
  }

  it('gets a new token without a popup once the saved one runs out', async () => {
    const tab = await driveTab();
    anHourLater();
    drive.calls = [];
    await tab.syncNow();
    expect(google).toMatchObject({ refreshes: 1, signIns: [undefined] });
    expect(tab.sync).toMatchObject({ needsSignIn: false, error: '' });
    expect(drive.calls).not.toEqual([]);

    await tab.syncNow(); // with the new token, kept
    expect(google.refreshes).toBe(1);
  });

  it('asks to sign in again when the Worker has no sign-in left, without asking Drive', async () => {
    const tab = await driveTab();
    drive.calls = [];
    await signOutOf(tab);
    expect(drive.calls).toEqual([]);
  });

  it("won't sync with a new token for another account, and signs that one out", async () => {
    const tab = await driveTab();
    google.takeOver('someone@example.com');
    anHourLater();
    drive.calls = [];
    await tab.syncNow();
    expect(tab.sync.needsSignIn).toBe(true);
    expect(google.signOuts).toBe(1);
    expect(drive.calls.filter((c) => !c.startsWith('GET'))).toEqual([]); // reads only
  });

  it('says it is another account even when reading with its token fails', async () => {
    const tab = await driveTab();
    google.takeOver('someone@example.com');
    anHourLater();
    const fetchDrive = drive.fetch;
    drive.fetch = async (input, init) =>
      String(input).includes('/about') ? fetchDrive(input, init) : new Response(null, { status: 500 });
    await tab.syncNow();
    expect(tab.sync).toMatchObject({ needsSignIn: true, error: '' });
  });

  it('gets one new token when Drive ends the old one early', async () => {
    const tab = await driveTab();
    google.tokens.clear();
    await tab.syncNow();
    expect(google.refreshes).toBe(1);
    expect(tab.sync).toMatchObject({ needsSignIn: false, error: '' });
  });

  it('asks to sign in again when Drive turns down the new token too', async () => {
    const tab = await driveTab();
    drive.failWith = 401;
    await tab.syncNow();
    expect(google.refreshes).toBe(1);
    expect(tab.sync.needsSignIn).toBe(true);
  });

  it('refuses to sign in again as another account, and signs that one out', async () => {
    const tab = await driveTab();
    await signOutOf(tab);
    google.account = 'other@example.com';
    await tab.reconnectDrive();
    expect(tab.sync).toMatchObject({
      account: 'me@example.com',
      needsSignIn: true,
      error: 'This is other@example.com, not me@example.com. To use a different account, disconnect first.',
    });
    expect(google.signOuts).toBe(1);
  });

  it('keeps a sign-in of its own with the Worker, and forgets only that one on a disconnect', async () => {
    const tab = await driveTab();
    const [connection] = google.sessions.keys();
    expect(connection).toMatch(/^[0-9a-z]{26}$/);
    google.sessions.set(undefined, 'old@example.com'); // another connection's, from before several accounts

    await tab.disconnect();
    expect([...google.sessions.keys()]).toEqual([undefined]);
    await tab.connectDrive();
    expect(google.sessions.has(connection)).toBe(false); // a new one each time
    expect(google.sessions.size).toBe(2);
  });

  it('goes on with the one sign-in from before several accounts', async () => {
    vi.resetModules();
    const { db } = await import('$lib/db');
    const token = { value: 'gone', expiresAt: 0 };
    await db.settings.put({ key: 'drive', value: JSON.stringify({ email: 'me@example.com', token }) });
    google.workerSignedIn = true;
    google.sessions.set(undefined, 'me@example.com');

    const tab = await openTab();
    expect(tab.sync).toMatchObject({ service: 'drive', needsSignIn: false, error: '' });
    await tab.disconnect();
    expect(google.sessions.size).toBe(0);
  });

  it('forgets the sign-in when the connect fails after it', async () => {
    const tab = await openTab();
    drive.failWith = 500;
    await tab.connectDrive();
    expect(tab.sync).toMatchObject({ service: null });
    expect(tab.sync.error).not.toBe('');
    expect(google.sessions.size).toBe(0);
  });

  it('opens the full sign-in on the next click when the quick one fails', async () => {
    const tab = await driveTab();
    await signOutOf(tab);
    google.quietSignIn = false;
    await tab.reconnectDrive();
    expect(tab.sync.error).not.toBe('');

    await tab.reconnectDrive();
    expect(google.signIns).toEqual([undefined, 'me@example.com', undefined]);
    expect(tab.sync).toMatchObject({ needsSignIn: false, error: '' });
  });

  it('is not put back by a late sync in another tab, after a switch to WebDAV', async () => {
    const a = await driveTab();
    const b = await openTab();

    const { arrived, release } = drive.gate.hold();
    const late = a.syncNow();
    await arrived;
    const switched = (async () => {
      await b.disconnect();
      await b.connectWebDav(dav.root, dav.username, dav.password);
    })();
    await new Promise((resolve) => setTimeout(resolve, 50)); // see the WebDAV test above
    release();
    await Promise.all([late, switched]);

    await a.syncNow();
    await b.syncNow();
    expect(b.sync.service).toBe('webdav');
    expect(a.sync.service).toBe('webdav');
  });
});
