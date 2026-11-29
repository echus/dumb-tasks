import { expect, type Browser, type Page } from '@playwright/test';
import type { Server } from '../servers/servers.ts';

// What the sync tests share: a device connected to a real server, and its sync menu.

export const servers: Server[] = JSON.parse(process.env.SERVERS ?? '[]');

/** A new device (its own storage) with the app open and connected to the server. */
export async function connectedDevice(browser: Browser, server: Server): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/');
  await page.getByRole('button', { name: 'Sync and backup' }).click();
  await page.getByRole('button', { name: 'Connect WebDAV' }).click();
  await fillIn(page, server);
  await expect(page.getByText('Synced just now')).toBeVisible();
  await page.keyboard.press('Escape');
  return page;
}

/** The server as people call it in the app. */
export const account = (server: Server) => `${server.username} on ${new URL(server.url).host}`;

/** Fills in the open WebDAV form and connects. */
export async function fillIn(page: Page, server: Server) {
  await page.getByLabel('Folder address').fill(server.url);
  await page.getByLabel('Username').fill(server.username);
  await page.getByLabel('Password').fill(server.password);
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
}

export async function syncNow(page: Page) {
  await page.getByRole('button', { name: /^Synced with WebDAV|^Sync needs attention/ }).click();
  const button = page.getByRole('button', { name: 'Sync now' });
  await expect(button).toBeEnabled(); // not while a sync is still going
  await button.click();
  await expect(page.locator('.error')).toHaveCount(0);
  await page.keyboard.press('Escape');
}

/** Waits for the device to write its file to the server with this text in it. */
export const uploaded = (page: Page, text: string) =>
  page.waitForResponse((res) => res.request().method() === 'PUT' && !!res.request().postData()?.includes(text));
