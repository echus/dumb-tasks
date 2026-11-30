// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://dumbtasks.app/"}
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeDav } from '../helpers/fake-dav';
import { FakeDrive } from '../helpers/fake-drive';
import { fakeGoogle } from '../helpers/fake-google';
import { serve } from '../helpers/fake-server';
import { setUpDevice } from '../helpers/test-device';
import { SCHEMA_VERSION } from '$lib/sync/data-file';
import type { Task } from '$lib/types';

// Built when a tab first loads the sync module, after this file's top level has run
vi.mock('$lib/sync/google-auth', () => google.module);
vi.mock('$lib/config', () => google.config);
const google = fakeGoogle();

let dav: FakeDav;
let other: FakeDav;
let third: FakeDav;
let drive: FakeDrive;

/** A tab of the app, opened or reloaded. Each has its own copy of every module. */
async function openTab() {
  vi.resetModules();
  const tab = {
    ...(await import('$lib/accounts.svelte')),
    ...(await import('$lib/sync/sync.svelte')),
    ...(await import('$lib/tasks/tasks')),
    ...(await import('$lib/tasks/history.svelte')),
    stored: (await import('$lib/tasks/stored.svelte')).stored,
    database: await import('$lib/db'),
  };
  tabs.push(tab);
  await tab.startAccounts();
  return tab;
}
type Tab = Awaited<ReturnType<typeof openTab>>;
let tabs: { stopSync(): Promise<void>; database: typeof import('$lib/db') }[] = [];

/** Waits for the tab to show these tasks, leaving out the demo tasks. */
async function expectShown(tab: Tab, texts: string[]) {
  const { isDemoTask } = await import('$lib/tasks/demo-tasks');
  await vi.waitFor(() => {
    const tasks = (tab.stored.tasks ?? [{ text: 'Loading tasks' } as Task]).filter((t) => !isDemoTask(t));
    expect(tasks.map((t) => t.text).sort()).toEqual([...texts].sort());
  });
}

const onServer = (server: FakeDav, text: string) => [...server.files.values()].some((f) => f.content.includes(text));
const account = (server: FakeDav) => `${server.username} on ${new URL(server.root).host}`;
const identity = (server: FakeDav) => `webdav ${server.username} ${server.root}`;
const connect = (tab: Tab, server: FakeDav) => tab.connectWebDav(server.root, server.username, server.password);
/** Adds the server as an account of its own, which opens. */
const add = (tab: Tab, server: FakeDav) => tab.addWebDavAccount(server.root, server.username, server.password);
const FIRST = 'first';
const databases = async () => (await Dexie.getDatabaseNames()).sort();

beforeEach(() => {
  dav = new FakeDav();
  other = new FakeDav('https://dav.example.org/files/', 'someone', 'other secret');
  third = new FakeDav('https://dav.example.net/files/', 'shared', 'third secret');
  google.reset();
  drive = new FakeDrive();
  drive.tokens = google.tokens;
  vi.stubGlobal('fetch', vi.fn(serve(dav, other, third, drive)));
  setUpDevice();
  vi.useFakeTimers({ toFake: ['setInterval', 'Date'] });
});

afterEach(async () => {
  // Stopped and closed, or a tab's listeners would sync with the next test's servers
  await Promise.all(tabs.map((tab) => tab.stopSync()));
  await new Promise((resolve) => setTimeout(resolve, 30)); // what opening an account started is over
  for (const tab of tabs) tab.database.db.close({ disableAutoOpen: true });
  tabs = [];
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  for (const name of await Dexie.getDatabaseNames()) await Dexie.delete(name);
});

describe('a new device', () => {
  it('has one entry, not connected, in the database installed apps have', async () => {
    const tab = await openTab();
    expect(tab.accounts).toMatchObject({ open: FIRST, all: [{ id: FIRST, label: '', identity: null }] });
    expect(tab.database.db.name).toBe('dumb-tasks');
    await tab.addTask('buy milk');
    await expectShown(tab, ['buy milk']);
  });

  it('gets the demo tasks, and an added account does not', async () => {
    const tab = await openTab();
    const { isDemoTask } = await import('$lib/tasks/demo-tasks');
    await vi.waitFor(() => expect(tab.stored.tasks?.some(isDemoTask)).toBe(true));
    await tab.addTask('buy milk');
    await connect(tab, dav);
    await add(tab, other);
    await vi.waitFor(() => expect(tab.stored.tasks).toEqual([]));
  });
});

describe('a connect', () => {
  const EPOCH = new Date(0).toISOString();
  /** A file as another device would have put it on the server. */
  const fromPhone = (server: FakeDav, text: string) =>
    server.add(
      'device-phone.json',
      JSON.stringify({ schemaVersion: SCHEMA_VERSION, exportedAt: EPOCH, tasks: [], memory: text, memoryUpdatedAt: EPOCH }),
    );
  /** A device with a task that synced with `dav`, disconnected again. */
  async function disconnected() {
    const tab = await openTab();
    await tab.addTask('buy milk');
    await connect(tab, dav);
    expect(await tab.disconnectAccount()).toBe(true);
    return tab;
  }

  it('takes the tasks of a device that never synced to the account, with no question', async () => {
    const tab = await openTab();
    await tab.addTask('buy milk');
    fromPhone(dav, 'theirs');
    await connect(tab, dav);
    expect(tab.sync).toMatchObject({ service: 'webdav', question: null, error: '' });
    expect(onServer(dav, 'buy milk')).toBe(true);
    await vi.waitFor(() =>
      expect(tab.accounts.all).toEqual([{ id: FIRST, label: account(dav), identity: identity(dav) }]),
    );
  });

  it('asks first when the tasks are from another account', async () => {
    const tab = await disconnected();
    await connect(tab, other);
    expect(tab.sync).toMatchObject({
      service: null,
      question: { from: account(dav), account: account(other) },
      error: '',
    });
    expect(other.files.size).toBe(0);
  });

  it('asks on a device that connected before the app kept the last account', async () => {
    const tab = await openTab();
    await tab.addTask('buy milk');
    await connect(tab, dav);
    await tab.database.db.settings.delete('last-account');
    await tab.disconnectAccount();
    await connect(tab, other);
    expect(tab.sync.question).toEqual({ from: account(dav), account: account(other) });
  });

  it('merges on that answer', async () => {
    const tab = await disconnected();
    fromPhone(other, 'theirs');
    await connect(tab, other);
    await tab.merge();
    expect(tab.sync).toMatchObject({ service: 'webdav', account: account(other), question: null, error: '' });
    expect(onServer(other, 'buy milk')).toBe(true);
    await expectShown(tab, ['buy milk']);
  });

  it('discards on that answer: the tasks go from the device and never reach the account', async () => {
    const tab = await openTab();
    await tab.track(null, () => tab.addTask('buy milk'));
    const deleted = (await tab.addTask('call mum'))!;
    await tab.deleteTask(deleted);
    await connect(tab, dav);
    await tab.disconnectAccount();
    fromPhone(other, 'theirs');
    await connect(tab, other);
    await tab.discardTasks();

    expect(tab.sync).toMatchObject({ service: 'webdav', account: account(other), question: null, error: '' });
    await expectShown(tab, []);
    expect(await tab.database.db.tasks.count()).toBe(0);
    // Not as deleted tasks either: they would delete the same tasks for the account's devices
    expect(onServer(other, 'buy milk')).toBe(false);
    expect(onServer(other, 'call mum')).toBe(false);
    expect(tab.history.canUndo).toBe(false);
    expect(onServer(dav, 'buy milk')).toBe(true); // still in the account they are from
    expect(tab.accounts.all).toHaveLength(1);
  });

  it('leaves everything as it was on a cancel, and forgets a Google sign-in', async () => {
    google.clientId = 'client-id';
    const tab = await disconnected();
    await tab.connectDrive();
    expect(tab.sync.question).toEqual({ from: account(dav), account: 'me@example.com' });
    expect(google.sessions.size).toBe(1);

    tab.cancel();
    expect(tab.sync).toMatchObject({ service: null, question: null, error: '' });
    expect(google.sessions.size).toBe(0);
    await expectShown(tab, ['buy milk']);
  });

  it('does not ask for the account the tasks synced with last', async () => {
    const tab = await disconnected();
    fromPhone(dav, 'theirs');
    await connect(tab, dav);
    expect(tab.sync).toMatchObject({ service: 'webdav', question: null });
  });

  it('does not ask when the device has only untouched demo tasks', async () => {
    const tab = await openTab();
    await connect(tab, dav);
    await tab.disconnectAccount();
    await connect(tab, other);
    expect(tab.sync).toMatchObject({ service: 'webdav', account: account(other), question: null });
  });

  it('is refused for an account the device already has', async () => {
    // An entry that is not connected beside an account: a tab on an older version disconnected it
    const entries = [
      { id: FIRST, label: '', identity: null },
      { id: 'abc', label: account(dav), identity: identity(dav) },
    ];
    localStorage.setItem('accounts', JSON.stringify(entries));
    const tab = await openTab();
    await connect(tab, dav);
    expect(tab.sync).toMatchObject({ service: null, error: `${account(dav)} is already on this device.` });
  });
});

describe('an added account', () => {
  it('has tasks of its own and opens, with no question', async () => {
    google.clientId = 'client-id';
    const tab = await openTab();
    await tab.addTask('buy milk');
    await connect(tab, dav);
    google.account = 'work@example.com';
    await tab.addDriveAccount();

    expect(tab.accounts.all).toMatchObject([
      { id: FIRST, label: account(dav) },
      { label: 'work@example.com', identity: 'drive work@example.com' },
    ]);
    expect(tab.accounts.open).toBe(tab.accounts.all[1].id);
    expect(tab.database.db.name).toBe(`dumb-tasks-${tab.accounts.open}`);
    await vi.waitFor(() =>
      expect(tab.sync).toMatchObject({ service: 'drive', account: 'work@example.com', question: null }),
    );
    await expectShown(tab, []);
  });

  it('is not added when the sign-in fails, or the device already has it', async () => {
    const tab = await openTab();
    await connect(tab, dav);
    await vi.waitFor(() => expect(tab.accounts.all[0].identity).not.toBeNull());

    await expect(tab.addWebDavAccount(other.root, other.username, 'wrong')).rejects.toThrow(
      'The WebDAV server did not accept the username or password.',
    );
    expect(tab.accounts.all).toHaveLength(1);

    await expect(add(tab, dav)).rejects.toThrow(`${account(dav)} is already on this device.`);
    expect(tab.accounts).toMatchObject({ open: FIRST, all: [{ id: FIRST }] });
    expect(await databases()).toEqual(['dumb-tasks']);
    expect(tab.sync.error).toBe(''); // not about the open account's sync
  });

  it('forgets a Google sign-in for an account the device already has', async () => {
    google.clientId = 'client-id';
    const tab = await openTab();
    await tab.connectDrive();
    await vi.waitFor(() => expect(tab.accounts.all[0].identity).toBe('drive me@example.com'));
    expect(google.sessions.size).toBe(1);

    await expect(tab.addDriveAccount()).rejects.toThrow('me@example.com is already on this device.');
    expect(google.sessions.size).toBe(1);
    expect(tab.accounts.all).toHaveLength(1);
  });

  it('stays signed in to Google beside the others', async () => {
    google.clientId = 'client-id';
    const tab = await openTab();
    await tab.connectDrive();
    google.account = 'work@example.com';
    await tab.addDriveAccount();
    await vi.waitFor(() => expect(tab.sync).toMatchObject({ account: 'work@example.com', error: '' }));
    await vi.waitFor(() => expect(tab.sync.lastSyncedAt).not.toBeNull());
    expect(google.sessions.size).toBe(2);

    // Both tokens run out, so each account asks the Worker for a new one
    vi.setSystemTime(Date.now() + 3_600_000);
    await tab.syncNow();
    expect(tab.sync).toMatchObject({ account: 'work@example.com', needsSignIn: false, error: '' });
    await tab.switchTo(FIRST);
    await vi.waitFor(() => expect(tab.sync.lastSyncedAt).not.toBeNull());
    await tab.syncNow();
    expect(tab.sync).toMatchObject({ account: 'me@example.com', needsSignIn: false, error: '' });
    expect(tab.accounts.all.map((a) => a.label)).toEqual(['me@example.com', 'work@example.com']);
  });
});

describe('a switch', () => {
  /** A tab with `dav` and `other` as accounts, a task in each, and `other` open. */
  async function twoAccounts() {
    const tab = await openTab();
    await tab.addTask('buy milk');
    await connect(tab, dav);
    await add(tab, other);
    await tab.addTask('water plants');
    await tab.syncNow();
    return tab;
  }

  it('shows the tasks of the other account, and keeps each apart', async () => {
    const tab = await twoAccounts();
    await expectShown(tab, ['water plants']);
    expect(onServer(other, 'water plants')).toBe(true);
    expect(onServer(dav, 'water plants')).toBe(false);

    await tab.switchTo(FIRST);
    expect(tab.accounts.open).toBe(FIRST);
    expect(tab.database.db.name).toBe('dumb-tasks');
    await expectShown(tab, ['buy milk']);
    await vi.waitFor(() => expect(tab.sync.account).toBe(account(dav)));
    expect(tab.accounts.all.map((a) => a.label)).toEqual([account(dav), account(other)]);
  });

  it('forgets the undo steps of the account that was open', async () => {
    const tab = await twoAccounts();
    await tab.track(null, () => tab.addTask('feed cat'));
    expect(tab.history.canUndo).toBe(true);

    await tab.switchTo(FIRST);
    expect(tab.history.canUndo).toBe(false);
    await tab.undo();
    await tab.switchTo(tab.accounts.all[1].id);
    await expectShown(tab, ['water plants', 'feed cat']);
  });

  it('ignores an account that is not on the device', async () => {
    const tab = await twoAccounts();
    const { open } = tab.accounts;
    await tab.switchTo('gone');
    expect(tab.accounts.open).toBe(open);
  });

  it('takes the last of several asked for at once', async () => {
    const tab = await twoAccounts();
    await add(tab, third);
    const [, b, c] = tab.accounts.all;
    tab.switchTo(FIRST);
    tab.switchTo(c.id);
    await tab.switchTo(b.id);
    expect(tab.accounts.open).toBe(b.id);
    expect(tab.database.db.name).toBe(`dumb-tasks-${b.id}`);
  });

  it('pushes the edits that wait in the account that is left', async () => {
    const tab = await twoAccounts();
    const [task] = await tab.database.db.tasks.toArray();
    await tab.editText(task.id, 'water the ferns');
    expect(tab.sync.changesWaiting).toBe(true);

    await tab.switchTo(FIRST);
    await vi.waitFor(() => expect(onServer(other, 'water the ferns')).toBe(true), { timeout: 2_500 });
    await expectShown(tab, ['buy milk']);
    expect(onServer(dav, 'water the ferns')).toBe(false);
  });
});

describe('a disconnect', () => {
  it('of the only account keeps its tasks on the device', async () => {
    const tab = await openTab();
    await tab.addTask('buy milk');
    await connect(tab, dav);
    expect(await tab.disconnectAccount()).toBe(true);

    expect(tab.sync.service).toBeNull();
    await vi.waitFor(() => expect(tab.accounts.all).toEqual([{ id: FIRST, label: '', identity: null }]));
    await expectShown(tab, ['buy milk']);
    expect(await databases()).toEqual(['dumb-tasks']);
  });

  it('of one of several removes it from the device with its sign-in, and another opens', async () => {
    const reload = vi.spyOn(console, 'error').mockImplementation(() => {}); // jsdom's "Not implemented: navigation"
    google.clientId = 'client-id';
    const tab = await openTab();
    await tab.addTask('buy milk');
    await connect(tab, dav);
    await tab.addDriveAccount();
    await tab.addTask('water plants');
    const edited = (await tab.addTask('feed cat'))!;
    await tab.syncNow();
    await tab.editText(edited, 'feed the cat'); // waits for a sync
    expect(google.sessions.size).toBe(1);

    expect(await tab.disconnectAccount()).toBe(true);
    expect(tab.accounts).toMatchObject({ open: FIRST, all: [{ id: FIRST, label: account(dav) }] });
    expect(tab.accounts.all).toHaveLength(1);
    await expectShown(tab, ['buy milk']);
    expect(await databases()).toEqual(['dumb-tasks']);
    expect(google.sessions.size).toBe(0);
    const inDrive = (text: string) => [...drive.files.values()].some((f) => f.content.includes(text));
    expect(inDrive('water plants')).toBe(true);
    expect(inDrive('feed the cat')).toBe(true);
    expect(reload).not.toHaveBeenCalled();
    reload.mockRestore();
  });

  it('can remove the account in the first database, which does not come back', async () => {
    const tab = await openTab();
    await tab.addTask('buy milk');
    await connect(tab, dav);
    await add(tab, other);
    const { id } = tab.accounts.all[1];
    await tab.addTask('water plants');
    await tab.switchTo(FIRST);
    await vi.waitFor(() => expect(tab.sync.lastSyncedAt).not.toBeNull());

    expect(await tab.disconnectAccount()).toBe(true);
    expect(tab.accounts).toMatchObject({ open: id, all: [{ id, label: account(other) }] });
    await expectShown(tab, ['water plants']);
    expect(await databases()).toEqual([`dumb-tasks-${id}`]);

    const reloaded = await openTab();
    expect(reloaded.accounts).toMatchObject({ open: id, all: [{ id }] });
    await expectShown(reloaded, ['water plants']);
    sessionStorage.clear();
    const fresh = await openTab();
    expect(fresh.accounts.open).toBe(id);
    expect(await databases()).toEqual([`dumb-tasks-${id}`]);

    // The last account left: its tasks stay, as with any only account
    expect(await fresh.disconnectAccount()).toBe(true);
    await expectShown(fresh, ['water plants']);
    expect(await databases()).toEqual([`dumb-tasks-${id}`]);
  });

  it('of one of several is held back while the account lacks a change made here', async () => {
    const tab = await openTab();
    await connect(tab, dav);
    await add(tab, other);
    const { id } = tab.accounts.all[1];
    await tab.addTask('water plants');
    await tab.syncNow();
    const task = (await tab.addTask('feed cat'))!;
    await tab.syncNow();
    other.failWith = 'offline';
    await tab.editText(task, 'feed the cat');

    expect(await tab.disconnectAccount()).toBe(false);
    expect(tab.accounts).toMatchObject({ open: id, all: [{ id: FIRST }, { id }] });
    await expectShown(tab, ['water plants', 'feed the cat']);

    // Once it syncs again there is nothing to lose
    other.failWith = null;
    expect(await tab.disconnectAccount()).toBe(true);
    expect(tab.accounts.all).toHaveLength(1);
    expect(onServer(other, 'feed the cat')).toBe(true);
  });

  it('of one of several goes ahead without the changes when told to lose them', async () => {
    const tab = await openTab();
    await connect(tab, dav);
    await add(tab, other);
    await tab.addTask('water plants');
    other.failWith = 'offline';

    expect(await tab.disconnectAccount()).toBe(false);
    expect(await tab.disconnectAccount(true)).toBe(true);
    expect(tab.accounts).toMatchObject({ open: FIRST, all: [{ id: FIRST }] });
    expect(await databases()).toEqual(['dumb-tasks']);
  });

  it('asked for twice removes one account', async () => {
    const tab = await openTab();
    await connect(tab, dav);
    await add(tab, other);
    await add(tab, third);
    tab.disconnectAccount();
    await tab.disconnectAccount();
    expect(tab.accounts.all.map((a) => a.label)).toEqual([account(dav), account(other)]);
  });
});

describe('the open account', () => {
  /** A tab with `dav` and `other` as accounts, and `other` open with a task. */
  async function twoAccounts() {
    const tab = await openTab();
    await connect(tab, dav);
    await add(tab, other);
    await tab.addTask('water plants');
    return tab;
  }

  it('stays open in this tab after a reload', async () => {
    const tab = await twoAccounts();
    const reloaded = await openTab();
    expect(reloaded.accounts.open).toBe(tab.accounts.open);
    await expectShown(reloaded, ['water plants']);
  });

  it('is the account opened last, in a new tab', async () => {
    const tab = await twoAccounts();
    sessionStorage.clear(); // a new tab has none
    const fresh = await openTab();
    expect(fresh.accounts.open).toBe(tab.accounts.open);
    expect(fresh.accounts.all).toHaveLength(2);
  });

  it('is the first entry when the saved one is gone', async () => {
    sessionStorage.setItem('account', 'gone');
    const tab = await openTab();
    expect(tab.accounts.open).toBe(FIRST);
  });

  it('sees an account another tab adds', async () => {
    const tab = await openTab();
    const added = [
      { id: FIRST, label: 'me@example.com', identity: 'drive me@example.com' },
      { id: 'abc', label: 'work@example.com', identity: 'drive work@example.com' },
    ];
    localStorage.setItem('accounts', JSON.stringify(added));
    window.dispatchEvent(new StorageEvent('storage', { key: 'accounts' }));
    expect(tab.accounts.all).toEqual(added);
  });
});
