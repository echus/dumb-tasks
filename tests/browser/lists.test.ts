import { expect, test, type Page } from '@playwright/test';
import { emptyServer } from '../servers/servers.ts';
import { account, connectedDevice, fillIn, servers, uploaded } from './device.ts';

// Lists in a real browser: two lists on one device, each syncing with its own real server.

const [apache, nextcloud] = servers;

const openMenu = (page: Page) => page.getByRole('button', { name: /^Sync/ }).click();
const task = (page: Page, text: string) => page.getByRole('button', { name: `Edit ${text}` });

/** Adds a task to Today, and waits for the device to write it to its server. */
async function addTask(page: Page, text: string) {
  const upload = uploaded(page, text);
  const newTask = page.getByLabel('New task in Today');
  await newTask.fill(text);
  await newTask.press('Enter');
  expect((await upload).ok()).toBe(true);
}

test.beforeEach(async () => {
  await emptyServer(apache);
  await emptyServer(nextcloud);
});

test('keeps two lists apart, each with its own server', async ({ browser }) => {
  const page = await connectedDevice(browser, apache);
  await addTask(page, 'Call the plumber');

  // A second list, for the other server: it opens, with none of the first list's tasks
  await openMenu(page);
  await page.getByRole('button', { name: 'Add list' }).click();
  await fillIn(page, nextcloud);
  const lists = page.getByRole('list', { name: 'Lists' });
  await expect(lists.getByRole('button', { name: account(nextcloud), exact: true })).toHaveAttribute('aria-current', 'true');
  await expect(page.getByText('Synced just now')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(task(page, 'Call the plumber')).toHaveCount(0);
  await addTask(page, 'Water the plants');

  // Back to the first, with no reload: its own task, and its own server
  await openMenu(page);
  await lists.getByRole('button', { name: account(apache), exact: true }).click();
  await expect(task(page, 'Call the plumber')).toBeVisible();
  await expect(task(page, 'Water the plants')).toHaveCount(0);
  await expect(lists.getByRole('button', { name: account(apache), exact: true })).toHaveAttribute('aria-current', 'true');

  // The tab's list stays open over a reload
  await lists.getByRole('button', { name: account(nextcloud), exact: true }).click();
  await expect(task(page, 'Water the plants')).toBeVisible();
  await page.reload();
  await expect(task(page, 'Water the plants')).toBeVisible();
  await expect(task(page, 'Call the plumber')).toHaveCount(0);

  // Deleted from this device: the first list is back, and the only one
  await openMenu(page);
  await page.getByRole('button', { name: `Delete list ${account(nextcloud)}` }).click();
  await page.getByRole('button', { name: 'Delete list', exact: true }).click();
  await expect(lists).toHaveCount(0);
  await expect(task(page, 'Call the plumber')).toBeVisible();
  await expect(page.getByText(account(apache))).toBeVisible();
});

test('will not sync two lists with the same server', async ({ browser }) => {
  const page = await connectedDevice(browser, apache);
  await openMenu(page);
  await page.getByRole('button', { name: 'Add list' }).click();
  await fillIn(page, apache);
  await expect(page.getByText(`${account(apache)} already has a list on this device.`)).toBeVisible();
  await expect(page.getByRole('list', { name: 'Lists' })).toHaveCount(0);
});

test('asks before it merges a list with a server that has tasks, and can keep them apart', async ({ browser }) => {
  const laptop = await connectedDevice(browser, apache);
  await addTask(laptop, 'Call the plumber');

  // A phone with a task of its own connects to the same server
  const phone = await (await browser.newContext()).newPage();
  await phone.goto('/');
  const newTask = phone.getByLabel('New task in Today');
  await newTask.fill('Water the plants');
  await newTask.press('Enter');
  await openMenu(phone);
  await phone.getByRole('button', { name: 'Connect WebDAV' }).click();
  await fillIn(phone, apache);
  await expect(phone.getByText('already has tasks')).toBeVisible();

  await phone.getByRole('button', { name: 'Keep separate' }).click();
  const lists = phone.getByRole('list', { name: 'Lists' });
  await expect(lists.getByRole('button', { name: account(apache), exact: true })).toHaveAttribute('aria-current', 'true');
  await expect(task(phone, 'Call the plumber')).toBeVisible();
  await expect(task(phone, 'Water the plants')).toHaveCount(0);

  await lists.getByRole('button', { name: 'Tasks on this device' }).click();
  await expect(task(phone, 'Water the plants')).toBeVisible();
  await expect(task(phone, 'Call the plumber')).toHaveCount(0);
});
