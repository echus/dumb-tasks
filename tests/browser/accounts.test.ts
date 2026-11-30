import { expect, test, type Page } from '@playwright/test';
import { emptyServer } from '../servers/servers.ts';
import { account, connectedDevice, fillIn, servers, uploaded } from './device.ts';

// Accounts in a real browser: two on one device, each a real server.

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

test('keeps two accounts apart, each with its own server', async ({ browser }) => {
  const page = await connectedDevice(browser, apache);
  await addTask(page, 'Call the plumber');

  // A second account, the other server: it opens, with none of the first one's tasks
  await openMenu(page);
  await page.getByRole('button', { name: 'Add WebDAV account' }).click();
  await fillIn(page, nextcloud);
  // The menu closes once another account opens: its tasks are what to look at
  const menu = page.getByRole('dialog', { name: 'Sync and backup' });
  await expect(menu).toBeHidden();
  await expect(task(page, 'Call the plumber')).toHaveCount(0);
  await openMenu(page);
  const switcher = page.getByRole('list', { name: 'Connected accounts' });
  const row = (server: typeof apache) => switcher.getByRole('button', { name: account(server), exact: true });
  const open = switcher.locator('[aria-current]'); // not a button: there is nothing to switch to
  await expect(row(apache)).toBeVisible();
  await expect(open).toHaveText(account(nextcloud));
  await expect(page.getByText('Synced just now')).toBeVisible();
  await page.keyboard.press('Escape');
  await addTask(page, 'Water the plants');

  // Back to the first, with no reload: its own task, and its own server
  await openMenu(page);
  await page.evaluate(() => {
    const lists = document.querySelector('main')!;
    const seen = window as unknown as { emptied: boolean };
    seen.emptied = false;
    new MutationObserver(() => (seen.emptied ||= !lists.querySelector('li'))).observe(lists, {
      childList: true,
      subtree: true,
    });
  });
  await row(apache).click();
  await expect(menu).toBeHidden();
  await expect(task(page, 'Call the plumber')).toBeVisible();
  // Straight from one account's tasks to the other's, not through empty lists
  expect(await page.evaluate(() => (window as unknown as { emptied: boolean }).emptied)).toBe(false);
  await expect(task(page, 'Water the plants')).toHaveCount(0);
  await openMenu(page);
  await expect(open).toHaveText(account(apache));

  // The tab's account stays open over a reload
  await row(nextcloud).click();
  await expect(task(page, 'Water the plants')).toBeVisible();
  await page.reload();
  await expect(task(page, 'Water the plants')).toBeVisible();
  await expect(task(page, 'Call the plumber')).toHaveCount(0);

  // Disconnected: it goes from this device, and the first is back and the only one
  await openMenu(page);
  await page.getByRole('button', { name: 'Disconnect' }).click();
  await expect(menu).toBeHidden();
  await expect(task(page, 'Call the plumber')).toBeVisible();
  await expect(task(page, 'Water the plants')).toHaveCount(0);
  await openMenu(page);
  await expect(page.getByText(account(apache))).toBeVisible();
  await expect(switcher).toHaveCount(0); // no list for one account

  // Its tasks are still on its server, for a device that connects to it
  const phone = await connectedDevice(browser, nextcloud);
  await expect(task(phone, 'Water the plants')).toBeVisible();
});

test('will not add an account the device already has', async ({ browser }) => {
  const page = await connectedDevice(browser, apache);
  await openMenu(page);
  await page.getByRole('button', { name: 'Add WebDAV account' }).click();
  await fillIn(page, apache);
  await expect(page.getByText(`${account(apache)} is already on this device.`)).toBeVisible();
  await expect(page.getByRole('list', { name: 'Connected accounts' })).toHaveCount(0);
});

test('asks before it takes the tasks of one account to another, and can discard them', async ({ browser }) => {
  const page = await connectedDevice(browser, apache);
  await addTask(page, 'Call the plumber');

  // The only account, disconnected: its tasks stay on the device
  await openMenu(page);
  await page.getByRole('button', { name: 'Disconnect' }).click();
  await expect(task(page, 'Call the plumber')).toBeVisible();

  await page.getByRole('button', { name: 'Connect WebDAV' }).click();
  await fillIn(page, nextcloud);
  await expect(page.getByText(`The tasks on this device are from ${account(apache)}.`)).toBeVisible();
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByText('Synced just now')).toBeVisible();
  await expect(task(page, 'Call the plumber')).toHaveCount(0);
  // One account, not a second one beside the first
  await expect(page.getByRole('list', { name: 'Connected accounts' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add WebDAV account' })).toBeVisible();

  // Nothing of them reached the new account
  const phone = await connectedDevice(browser, nextcloud);
  await expect(task(phone, 'Call the plumber')).toHaveCount(0);
});
