import { expect, test } from '@playwright/test';
import { emptyServer } from '../servers/servers.ts';
import { connectedDevice, fillIn, servers, syncNow, uploaded } from './device.ts';

// WebDAV sync in a real browser, between two devices: so the browser's own CORS checks run
// against each real server, set up as the README says.

for (const server of servers) {
  test(`syncs a task to another device through ${server.name}`, async ({ browser }) => {
    await emptyServer(server);
    const laptop = await connectedDevice(browser, server);
    const phone = await connectedDevice(browser, server);

    const newTask = laptop.getByLabel('New task in Today');
    await newTask.fill('Call the plumber');
    const upload = uploaded(laptop, 'Call the plumber');
    await newTask.press('Enter'); // syncs a few seconds after the edit
    expect((await upload).ok()).toBe(true);

    await syncNow(phone);
    await expect(phone.getByRole('button', { name: 'Edit Call the plumber' })).toBeVisible();
  });
}

test('says the tasks are loading while a first sync reads the account, with the demo tasks out of the lists', async ({
  browser,
}) => {
  const [server] = servers;
  await emptyServer(server);
  const laptop = await connectedDevice(browser, server);
  const newTask = laptop.getByLabel('New task in Today');
  await newTask.fill('Call the plumber');
  const upload = uploaded(laptop, 'Call the plumber');
  await newTask.press('Enter');
  expect((await upload).ok()).toBe(true);

  // A new device, on a slow line: the server's file takes a while to come
  const phone = await (await browser.newContext()).newPage();
  let arrive = () => {};
  const slow = new Promise<void>((resolve) => (arrive = resolve));
  await phone.route(`${server.url}**`, async (route) => {
    if (route.request().method() === 'GET') await slow;
    await route.continue();
  });
  await phone.goto('/');
  const today = phone.getByRole('region', { name: 'Today' });
  const demo = today.getByRole('button', { name: 'Edit Drag me to another list' });
  await expect(demo).toBeVisible();
  await phone.getByRole('button', { name: 'Sync and backup' }).click();
  await phone.getByRole('button', { name: 'Connect WebDAV' }).click();
  await fillIn(phone, server);

  await expect(today.getByText('Loading tasks...')).toBeVisible();
  await expect(demo).toHaveCount(0);
  await expect(phone.getByLabel('New task in Today')).toBeEnabled(); // a task can still be written

  arrive();
  await expect(today.getByRole('button', { name: 'Edit Call the plumber' })).toBeVisible();
  await expect(today.getByText('Loading tasks...')).toHaveCount(0);
});

test('has servers to sync with', () => {
  expect(servers.map((s) => s.name)).toEqual(['Apache', 'Nextcloud']);
});
