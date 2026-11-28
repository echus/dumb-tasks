import { expect, test, type Page } from '@playwright/test';

// A database the browser can't open, as Chrome on Android sometimes has it after a reload. The
// app tries again by itself. If the database stays broken it must say so: lists that look
// empty would read as lost tasks.

/**
 * How the database fails, from `idb-fault`: `fail` with an error or `hang` with no answer,
 * for as long as it's set. `once` fails the first open of each page, `slow` answers it late
 * (after the app has given up on it) and `page` fails every open of the next page only.
 */
function breakDatabase() {
  let mode = localStorage.getItem('idb-fault');
  if (!mode) return;
  if (mode === 'page') localStorage.removeItem('idb-fault');
  const open = IDBFactory.prototype.open;

  /** A request for the real open, made 5 seconds from now. */
  function late(open: () => IDBOpenDBRequest): IDBOpenDBRequest {
    const request = new EventTarget() as IDBOpenDBRequest;
    setTimeout(() => {
      const real = open();
      for (const type of ['success', 'error', 'upgradeneeded', 'blocked'] as const) {
        real.addEventListener(type, (e) => {
          for (const key of ['result', 'error', 'transaction'] as const) {
            Object.defineProperty(request, key, { get: () => real[key], configurable: true });
          }
          (request[`on${type}`] as ((e: Event) => void) | null)?.(Object.create(e, { target: { value: request } }));
        });
      }
    }, 5_000);
    return request;
  }

  IDBFactory.prototype.open = function (...args) {
    const was = mode;
    if (mode === 'once' || mode === 'slow') mode = null;
    else if (!mode) return open.apply(this, args);
    if (was === 'slow') return late(() => open.apply(this, args));
    const request = new EventTarget() as IDBOpenDBRequest;
    // Not Chrome's UnknownError: Dexie tries that one again itself
    Object.defineProperty(request, 'error', { value: new DOMException('The backing store is broken.', 'InvalidStateError') });
    request.addEventListener('error', (e) => request.onerror?.(e));
    if (mode !== 'hang') setTimeout(() => request.dispatchEvent(new Event('error')));
    return request;
  };
}

/** The app with a task in it, and that task. */
async function appWithTask(page: Page) {
  await page.addInitScript(breakDatabase);
  await page.goto('/');
  await page.getByLabel('New task in Today').fill('Water the basil');
  await page.getByLabel('New task in Today').press('Enter');
  const task = page.getByRole('button', { name: 'Edit Water the basil' });
  await expect(task).toBeVisible();
  return task;
}

const message = (page: Page) => page.getByText('Unable to read tasks stored on this device.');

test('tries again when the first open fails, and shows the tasks with no message', async ({ page }) => {
  const task = await appWithTask(page);
  let messageShown = false;
  await page.exposeFunction('sawMessage', () => (messageShown = true));
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.body?.innerText.includes('Unable to read tasks')) (window as any).sawMessage();
    }).observe(document, { childList: true, subtree: true });
  });

  await page.evaluate(() => localStorage.setItem('idb-fault', 'once'));
  await page.reload();
  await expect(task).toBeVisible();
  expect(messageShown).toBe(false);
});

test('has the tasks again from the Reload button, after a page where every open failed', async ({ page }) => {
  const task = await appWithTask(page);
  await page.evaluate(() => localStorage.setItem('idb-fault', 'page'));
  await page.reload();
  await expect(message(page)).toBeVisible(); // no reload by itself
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(task).toBeVisible();
});

test('says the tasks are loading while the first open answers late, then opens and keeps new tasks', async ({ page }) => {
  const task = await appWithTask(page);
  await page.evaluate(() => localStorage.setItem('idb-fault', 'slow'));
  await page.reload();
  // The app is there while it waits, with its lists loading
  await expect(page.getByText('Loading tasks').first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'dumb tasks' })).toBeVisible();
  await expect(page.getByLabel('New task in Today')).toBeDisabled();
  await expect(page.getByText('Trying again...').first()).toBeVisible(); // once the first open got no answer
  await expect(task).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Loading tasks|Trying again/)).toHaveCount(0);
  await expect(message(page)).toBeHidden();
  await page.waitForTimeout(2_000); // the late answer has arrived by now

  await page.getByLabel('New task in Today').fill('Call the plumber');
  await page.getByLabel('New task in Today').press('Enter');
  const added = page.getByRole('button', { name: 'Edit Call the plumber' });
  await expect(added).toBeVisible(); // saved, before the reload
  await page.evaluate(() => localStorage.removeItem('idb-fault'));
  await page.reload();
  await expect(added).toBeVisible();
  await expect(task).toBeVisible();

  // What went wrong is kept, as the app got over it unseen, and shows from a click on the
  // version, which is always there
  const version = page.getByRole('button', { name: /^version / });
  await expect(version).toBeVisible();
  await expect(page.getByText(/last database fault/)).toBeHidden();
  await version.click();
  await expect(page.getByText(/last database fault: .*No answer from the database in 3 seconds/)).toBeVisible();
});

for (const mode of ['fail', 'hang']) {
  test(`says the tasks cannot be read when every open ends in ${mode}, and has them after a reload`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const task = await appWithTask(page);

    await page.evaluate((m) => localStorage.setItem('idb-fault', m), mode);
    await page.reload();
    await expect(message(page)).toBeVisible({ timeout: 45_000 }); // after its tries
    await expect(page.getByRole('tablist')).toBeHidden(); // no lists that look empty
    await expect(page.getByRole('button', { name: 'Sync and backup' })).toBeHidden(); // nor a sync that looks off
    await expect(page.getByRole('link', { name: 'dumb tasks' })).toBeVisible();
    await expect(page.getByText(mode === 'fail' ? /^InvalidStateError: The backing store/ : /^Error: No answer from the database/)).toBeVisible();
    await page.getByRole('button', { name: /^version / }).click();
    await expect(
      page.getByText(mode === 'fail' ? /last database fault: .*InvalidStateError: The backing store/ : /last database fault: .*No answer/),
    ).toBeVisible();

    await page.evaluate(() => localStorage.removeItem('idb-fault'));
    await page.getByRole('link', { name: 'dumb tasks' }).click(); // home, which loads the app again
    await expect(task).toBeVisible();
  });
}
