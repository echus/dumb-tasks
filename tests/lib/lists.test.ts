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
let drive: FakeDrive;

/** A tab of the app, opened or reloaded. Each has its own copy of every module. */
async function openTab() {
  vi.resetModules();
  const tab = {
    ...(await import('$lib/lists.svelte')),
    ...(await import('$lib/sync/sync.svelte')),
    ...(await import('$lib/tasks/tasks')),
    ...(await import('$lib/tasks/history.svelte')),
    stored: (await import('$lib/tasks/stored.svelte')).stored,
    database: await import('$lib/db'),
  };
  tabs.push(tab);
  await tab.startLists();
  return tab;
}
type Tab = Awaited<ReturnType<typeof openTab>>;
let tabs: { stopSync(): Promise<void>; database: typeof import('$lib/db') }[] = [];

/** Waits for the tab to show these tasks, leaving out the demo tasks. */
async function expectShown(tab: Tab, texts: string[]) {
  const { isDemoTask } = await import('$lib/tasks/demo-tasks');
  await vi.waitFor(() => {
    const tasks = (tab.stored.tasks ?? [{ text: 'Loading tasks' } as Task]).filter((t) => !isDemoTask(t));
    expect(tasks.map((t) => t.text)).toEqual(texts);
  });
}

const onServer = (server: FakeDav, text: string) => [...server.files.values()].some((f) => f.content.includes(text));

beforeEach(() => {
  dav = new FakeDav();
  other = new FakeDav('https://dav.example.org/files/', 'someone', 'other secret');
  google.reset();
  drive = new FakeDrive();
  drive.tokens = google.tokens;
  vi.stubGlobal('fetch', vi.fn(serve(dav, other, drive)));
  setUpDevice();
  vi.useFakeTimers({ toFake: ['setInterval', 'Date'] });
});

afterEach(async () => {
  // Stopped and closed, or a tab's listeners would sync with the next test's servers
  await Promise.all(tabs.map((tab) => tab.stopSync()));
  await new Promise((resolve) => setTimeout(resolve, 30)); // what opening a list started is over
  for (const tab of tabs) tab.database.db.close();
  tabs = [];
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  for (const name of await Dexie.getDatabaseNames()) await Dexie.delete(name);
});

describe('the first list', () => {
  it('is open on a first visit, in the database installed apps have', async () => {
    const tab = await openTab();
    expect(tab.lists).toMatchObject({ open: tab.FIRST, all: [{ id: tab.FIRST, label: '', destination: null }] });
    expect(tab.database.db.name).toBe('dumb-tasks');
    await tab.addTask('buy milk');
    await expectShown(tab, ['buy milk']);
  });

  it('is the only one with demo tasks', async () => {
    const tab = await openTab();
    const { isDemoTask } = await import('$lib/tasks/demo-tasks');
    await vi.waitFor(() => expect(tab.stored.tasks?.some(isDemoTask)).toBe(true));
    await tab.switchTo(tab.addList().id);
    await vi.waitFor(() => expect(tab.stored.tasks).toEqual([]));
  });
});

describe('a switch', () => {
  it('shows the tasks of the other list, and keeps each list apart', async () => {
    const tab = await openTab();
    await tab.addTask('buy milk');
    const second = tab.addList();

    await tab.switchTo(second.id);
    expect(tab.lists.open).toBe(second.id);
    expect(tab.database.db.name).toBe(`dumb-tasks-${second.id}`);
    await expectShown(tab, []);
    await tab.addTask('water plants');
    await expectShown(tab, ['water plants']);

    await tab.switchTo(tab.FIRST);
    await expectShown(tab, ['buy milk']);
  });

  it('forgets the undo steps of the list that was open', async () => {
    const tab = await openTab();
    await tab.track(null, () => tab.addTask('buy milk'));
    expect(tab.history.canUndo).toBe(true);

    await tab.switchTo(tab.addList().id);
    expect(tab.history.canUndo).toBe(false);
    await tab.undo();
    await tab.switchTo(tab.FIRST);
    await expectShown(tab, ['buy milk']);
  });

  it('ignores a list that does not exist', async () => {
    const tab = await openTab();
    await tab.switchTo('gone');
    expect(tab.lists.open).toBe(tab.FIRST);
  });

  it('takes the last of several asked for at once', async () => {
    const tab = await openTab();
    const [a, b] = [tab.addList(), tab.addList()];
    tab.switchTo(a.id);
    tab.switchTo(tab.FIRST);
    await tab.switchTo(b.id);
    expect(tab.lists.open).toBe(b.id);
    expect(tab.database.db.name).toBe(`dumb-tasks-${b.id}`);
  });
});

describe('sync', () => {
  it('is each list’s own, and names the list', async () => {
    const tab = await openTab();
    await tab.connectWebDav(dav.root, dav.username, dav.password);
    const second = tab.addList();

    await tab.switchTo(second.id);
    expect(tab.sync.service).toBeNull();
    await tab.connectWebDav(other.root, other.username, other.password);
    await tab.addTask('water plants');
    await tab.syncNow();
    expect(onServer(other, 'water plants')).toBe(true);
    expect(onServer(dav, 'water plants')).toBe(false);

    await tab.switchTo(tab.FIRST);
    await vi.waitFor(() => expect(tab.sync.account).toBe(`${dav.username} on ${new URL(dav.root).host}`));
    expect(tab.lists.all.map((l: { label: string }) => l.label)).toEqual([
      `${dav.username} on ${new URL(dav.root).host}`,
      'someone on dav.example.org',
    ]);
  });

  it('keeps the name of a list that no longer syncs', async () => {
    const tab = await openTab();
    await tab.connectWebDav(dav.root, dav.username, dav.password);
    await vi.waitFor(() => expect(tab.lists.all[0].label).not.toBe(''));
    const label = tab.lists.all[0].label;
    await tab.disconnect();
    expect(tab.sync.service).toBeNull();
    expect(tab.lists.all[0].label).toBe(label);
  });

  it('pushes the edits that wait in the list that is left, to its own server', async () => {
    const tab = await openTab();
    await tab.connectWebDav(dav.root, dav.username, dav.password);
    const id = (await tab.addTask('buy milk'))!;
    await tab.syncNow();
    await tab.editText(id, 'buy oat milk');
    expect(tab.sync.changesWaiting).toBe(true);

    await tab.switchTo(tab.addList().id);
    await vi.waitFor(() => expect(onServer(dav, 'buy oat milk')).toBe(true), { timeout: 2_500 });
    await expectShown(tab, []);
  });
});

describe('Google Drive', () => {
  it('keeps each list signed in to its own account', async () => {
    google.clientId = 'client-id';
    const tab = await openTab();
    await tab.connectDrive();
    const second = tab.addList();
    await tab.switchTo(second.id);
    google.account = 'work@example.com';
    await tab.connectDrive();
    expect(tab.sync).toMatchObject({ account: 'work@example.com', error: '' });
    expect(google.sessions.size).toBe(2);

    // Both tokens run out, so each list asks the Worker for a new one
    vi.setSystemTime(Date.now() + 3_600_000);
    await tab.syncNow();
    expect(tab.sync).toMatchObject({ account: 'work@example.com', needsSignIn: false, error: '' });
    await tab.switchTo(tab.FIRST);
    await vi.waitFor(() => expect(tab.sync.lastSyncedAt).not.toBeNull());
    await tab.syncNow();
    expect(tab.sync).toMatchObject({ account: 'me@example.com', needsSignIn: false, error: '' });
    expect(tab.lists.all.map((l: { label: string }) => l.label)).toEqual(['me@example.com', 'work@example.com']);
  });
});

describe('a connect', () => {
  const account = (server: FakeDav) => `${server.username} on ${new URL(server.root).host}`;
  const EPOCH = new Date(0).toISOString();
  /** A file as another device would have put it on the server. */
  const fromPhone = (server: FakeDav, text: string) =>
    server.add(
      'device-phone.json',
      JSON.stringify({ schemaVersion: SCHEMA_VERSION, exportedAt: EPOCH, tasks: [], memory: text, memoryUpdatedAt: EPOCH }),
    );

  it('syncs straight away when only one side has tasks', async () => {
    const tab = await openTab();
    fromPhone(dav, 'theirs');
    await tab.connectWebDav(dav.root, dav.username, dav.password); // only demo tasks here
    expect(tab.sync).toMatchObject({ service: 'webdav', question: null });

    const second = tab.addList();
    await tab.switchTo(second.id);
    await tab.addTask('water plants');
    await tab.connectWebDav(other.root, other.username, other.password); // nothing there
    expect(tab.sync).toMatchObject({ service: 'webdav', question: null });
  });

  it('asks first when the list and the account both have tasks', async () => {
    const tab = await openTab();
    await tab.addTask('buy milk');
    fromPhone(dav, 'theirs');
    await tab.connectWebDav(dav.root, dav.username, dav.password);
    expect(tab.sync).toMatchObject({ service: null, question: { account: account(dav) }, error: '' });
    expect(onServer(dav, 'buy milk')).toBe(false);
  });

  it('merges on that answer', async () => {
    const tab = await openTab();
    await tab.addTask('buy milk');
    fromPhone(dav, 'theirs');
    await tab.connectWebDav(dav.root, dav.username, dav.password);
    await tab.merge();
    expect(tab.sync).toMatchObject({ service: 'webdav', question: null, error: '' });
    expect(onServer(dav, 'buy milk')).toBe(true);
    expect(tab.lists.all).toHaveLength(1);
  });

  it('keeps the two apart on that answer, with the account in a new list', async () => {
    const tab = await openTab();
    await tab.addTask('buy milk');
    fromPhone(dav, 'theirs');
    await tab.connectWebDav(dav.root, dav.username, dav.password);
    await tab.keepSeparate();

    expect(tab.lists.all).toMatchObject([
      { id: tab.FIRST, label: '', destination: null },
      { label: account(dav), destination: `webdav ${dav.username} ${dav.root}` },
    ]);
    expect(tab.lists.open).toBe(tab.lists.all[1].id);
    await vi.waitFor(() => expect(tab.sync).toMatchObject({ service: 'webdav', account: account(dav), question: null }));
    await expectShown(tab, []);
    expect(onServer(dav, 'buy milk')).toBe(false);

    await tab.switchTo(tab.FIRST);
    await vi.waitFor(() => expect(tab.sync.ready).toBe(true));
    expect(tab.sync.service).toBeNull();
    await expectShown(tab, ['buy milk']);
  });

  it('leaves everything as it was on a cancel, and forgets a Google sign-in', async () => {
    google.clientId = 'client-id';
    const tab = await openTab();
    await tab.addTask('buy milk');
    drive.add('device-phone.json', '{}');
    await tab.connectDrive();
    expect(tab.sync.question).toEqual({ account: 'me@example.com' });
    expect(google.sessions.size).toBe(1);

    tab.cancel();
    expect(tab.sync).toMatchObject({ service: null, question: null, error: '' });
    expect(google.sessions.size).toBe(0);
    expect(tab.lists.all).toHaveLength(1);
  });

  it('does not ask again for the account the list synced with last', async () => {
    const tab = await openTab();
    await tab.addTask('buy milk');
    await tab.connectWebDav(dav.root, dav.username, dav.password);
    fromPhone(dav, 'theirs');
    await tab.disconnect();
    await tab.connectWebDav(dav.root, dav.username, dav.password);
    expect(tab.sync).toMatchObject({ service: 'webdav', question: null });
  });

  it('is refused for an account another list syncs with', async () => {
    const tab = await openTab();
    await tab.connectWebDav(dav.root, dav.username, dav.password);
    await vi.waitFor(() => expect(tab.lists.all[0].destination).not.toBeNull());
    await tab.switchTo(tab.addList().id);
    await tab.connectWebDav(dav.root, dav.username, dav.password);
    expect(tab.sync.service).toBeNull();
    expect(tab.sync.error).toBe(`${account(dav)} already has a list on this device. Open that list to see its tasks.`);

    // Free again once that list no longer syncs with it
    await tab.switchTo(tab.FIRST);
    await vi.waitFor(() => expect(tab.sync.ready).toBe(true));
    await tab.disconnect();
    await vi.waitFor(() => expect(tab.lists.all[0].destination).toBeNull());
    await tab.switchTo(tab.lists.all[1].id);
    await tab.connectWebDav(dav.root, dav.username, dav.password);
    expect(tab.sync).toMatchObject({ service: 'webdav', error: '' });
  });
});

describe('a new list', () => {
  it('is made by connecting an account, and opens', async () => {
    google.clientId = 'client-id';
    const tab = await openTab();
    await tab.addTask('buy milk');
    drive.add('device-phone.json', '{}'); // no question: the new list has no tasks to merge
    google.account = 'work@example.com';
    await tab.addDriveList();

    expect(tab.lists.all).toMatchObject([{ id: tab.FIRST }, { label: 'work@example.com' }]);
    expect(tab.lists.open).toBe(tab.lists.all[1].id);
    await vi.waitFor(() => expect(tab.sync).toMatchObject({ service: 'drive', account: 'work@example.com' }));
    await expectShown(tab, []);
  });

  it('is not made when the sign-in fails, or the account already has a list', async () => {
    const tab = await openTab();
    await tab.addWebDavList(dav.root, dav.username, 'wrong');
    expect(tab.sync.error).not.toBe('');
    expect(tab.lists.all).toHaveLength(1);

    await tab.connectWebDav(dav.root, dav.username, dav.password);
    await vi.waitFor(() => expect(tab.lists.all[0].destination).not.toBeNull());
    await tab.addWebDavList(dav.root, dav.username, dav.password);
    expect(tab.sync.error).toContain('already has a list on this device');
    expect(tab.lists).toMatchObject({ open: tab.FIRST, all: [{ id: tab.FIRST }] });
  });
});

describe('a removed list', () => {
  it('goes with its tasks and its sign-in, and the first list opens', async () => {
    google.clientId = 'client-id';
    const tab = await openTab();
    await tab.addTask('buy milk');
    await tab.addDriveList();
    const { id } = tab.lists.all[1];
    await tab.addTask('water plants');
    await tab.syncNow();
    expect(google.sessions.size).toBe(1);

    await tab.removeList(id);
    expect(tab.lists).toMatchObject({ open: tab.FIRST, all: [{ id: tab.FIRST }] });
    await expectShown(tab, ['buy milk']);
    expect(await Dexie.getDatabaseNames()).toEqual(['dumb-tasks']);
    expect(google.sessions.size).toBe(0);
    expect([...drive.files.values()].some((f) => f.content.includes('water plants'))).toBe(true);
  });

  it('goes without a reload when this tab has only just left it', async () => {
    const reload = vi.spyOn(console, 'error').mockImplementation(() => {}); // jsdom's "Not implemented: navigation"
    const tab = await openTab();
    await tab.addTask('buy milk');
    const { id } = tab.addList();
    await tab.switchTo(id);
    tab.switchTo(tab.FIRST);
    await tab.removeList(id);

    expect(tab.lists).toMatchObject({ open: tab.FIRST, all: [{ id: tab.FIRST }] });
    expect(await Dexie.getDatabaseNames()).toEqual(['dumb-tasks']);
    await expectShown(tab, ['buy milk']);
    expect(reload).not.toHaveBeenCalled();
    reload.mockRestore();
  });

  it('is never the first list', async () => {
    const tab = await openTab();
    await tab.removeList(tab.FIRST);
    expect(tab.lists.all).toHaveLength(1);
    expect(await Dexie.getDatabaseNames()).toEqual(['dumb-tasks']);
  });
});

describe('the open list', () => {
  it('stays open in this tab after a reload', async () => {
    const tab = await openTab();
    const second = tab.addList();
    await tab.switchTo(second.id);
    await tab.addTask('water plants');

    const reloaded = await openTab();
    expect(reloaded.lists.open).toBe(second.id);
    await expectShown(reloaded, ['water plants']);
  });

  it('is the list opened last, in a new tab', async () => {
    const tab = await openTab();
    const second = tab.addList();
    await tab.switchTo(second.id);

    sessionStorage.clear(); // a new tab has none
    const fresh = await openTab();
    expect(fresh.lists.open).toBe(second.id);
    expect(fresh.lists.all).toHaveLength(2);
  });

  it('is the first list when the saved one is gone', async () => {
    sessionStorage.setItem('list', 'gone');
    const tab = await openTab();
    expect(tab.lists.open).toBe(tab.FIRST);
  });

  it('sees a list another tab adds', async () => {
    const tab = await openTab();
    const added = [
      { id: tab.FIRST, label: '', destination: null },
      { id: 'abc', label: 'me@example.com', destination: 'drive me@example.com' },
    ];
    localStorage.setItem('lists', JSON.stringify(added));
    window.dispatchEvent(new StorageEvent('storage', { key: 'lists' }));
    expect(tab.lists.all).toEqual(added);
  });
});
