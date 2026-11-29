import { expect, test } from '@playwright/test';
import { emptyServer } from '../servers/servers.ts';
import { connectedDevice, servers, syncNow, uploaded } from './device.ts';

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

test('has servers to sync with', () => {
  expect(servers.map((s) => s.name)).toEqual(['Apache', 'Nextcloud']);
});
