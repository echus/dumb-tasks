import { expect, test, type Page } from '@playwright/test';

// The task list in a real browser: the build works, and IndexedDB keeps the tasks.

/** The done history, from the header's app menu. */
async function openDoneTasks(page: Page) {
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Done history', exact: true }).click();
}

test('keeps a task through a reload, and moves it to the done rows once done', async ({ page }) => {
  await page.goto('/');
  const newTask = page.getByLabel('New task in Today');
  await newTask.fill('Water the basil');
  await newTask.press('Enter');
  const task = page.getByRole('button', { name: 'Edit Water the basil' });
  await expect(task).toBeVisible();

  await page.reload();
  await expect(task).toBeVisible();
  await page.getByRole('listitem').filter({ has: task }).getByRole('button', { name: 'Mark done' }).click();
  await expect(task).toBeHidden();
  const undo = page.getByRole('button', { name: 'Mark not done: Water the basil' });
  await expect(undo).toBeVisible();
  await expect(page.getByText('1 done today')).toBeVisible();

  await page.reload();
  await expect(task).toBeHidden();
  await expect(undo).toBeVisible();

  await undo.click();
  await expect(task).toBeVisible();
  await expect(undo).toBeHidden();
});

test('draws the tasks and the fonts with the page after a reload, not after it', async ({ page }) => {
  await page.goto('/');
  const newTask = page.getByLabel('New task in Today');
  await newTask.fill('Water the basil');
  await newTask.press('Enter');
  const task = page.getByRole('button', { name: 'Edit Water the basil' });
  await expect(task).toBeVisible();

  // What the app says the first time it has anything on the page
  await page.addInitScript(() => {
    new MutationObserver((_, observer) => {
      const app = document.getElementById('app');
      if (!app?.childElementCount) return;
      observer.disconnect();
      const fonts = ['400 1em Inter', '500 1em "Inter Display"'].every((font) => document.fonts.check(font));
      (window as unknown as { firstDraw: object }).firstDraw = { text: app.textContent, fonts };
    }).observe(document, { childList: true, subtree: true });
  });
  await page.reload();
  await expect(task).toBeVisible();
  const firstDraw = await page.evaluate(() => (window as unknown as { firstDraw: { text: string; fonts: boolean } }).firstDraw);
  expect(firstDraw.text).toContain('Water the basil');
  expect(firstDraw.fonts).toBe(true); // in its own fonts, not the system's until they load
});

test('undoes from the header and redoes from the app menu', async ({ page }) => {
  await page.goto('/');
  const newTask = page.getByLabel('New task in Today');
  await newTask.fill('Water the basil');
  await newTask.press('Enter');
  const task = page.getByRole('button', { name: 'Edit Water the basil' });
  await expect(task).toBeVisible();

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(task).toBeHidden();

  const more = page.getByRole('button', { name: 'More', exact: true });
  const panel = page.getByRole('dialog', { name: 'More' });
  await more.click();
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(task).toBeVisible();
  await expect(panel).toBeHidden(); // a click on a row closes the menu

  // The theme switch shows the theme in use and keeps the menu open; a click outside or
  // Escape closes it
  await more.click();
  const dark = panel.getByRole('button', { name: 'Dark' });
  const light = panel.getByRole('button', { name: 'Light' });
  await light.click();
  await expect(light).toHaveAttribute('aria-pressed', 'true');
  await dark.click();
  await expect(dark).toHaveAttribute('aria-pressed', 'true');
  await expect(light).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(panel).toBeVisible();
  await page.mouse.click(2, 400); // the page's edge, by the lists
  await expect(panel).toBeHidden();
  await more.click();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  // One panel at a time
  await more.click();
  await page.getByRole('button', { name: 'Sync and backup' }).click();
  await expect(panel).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'Sync and backup' })).toBeVisible();
});

test('moves a task, drops its deadline and deletes it from its menu', async ({ page }) => {
  await page.goto('/');
  const newTask = page.getByLabel('New task in Today');
  await newTask.fill('Water the basil tomorrow');
  await newTask.press('Enter');
  const row = page.locator('li[data-task-id]').filter({ hasText: 'Water the basil' });
  const menu = page.getByRole('menu');
  const openMenu = async () => {
    await row.hover();
    await row.getByRole('button', { name: 'Task menu' }).click();
    await expect(menu).toBeVisible();
  };

  await openMenu();
  const moveTo = menu.getByRole('menuitem', { name: 'Move to', exact: true });
  await moveTo.click();
  await expect(menu.getByRole('menuitem', { name: 'Move to Today' })).toHaveCount(0); // it's already there
  await moveTo.click(); // closes the lists again
  await expect(menu.getByRole('menuitem', { name: 'Move to Week' })).toHaveCount(0);
  await moveTo.focus(); // and the keyboard opens and closes them too
  await page.keyboard.press('ArrowRight');
  await expect(menu.getByRole('menuitem', { name: 'Move to Week' })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(moveTo).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await menu.getByRole('menuitem', { name: 'Move to Week' }).click();
  await expect(page.locator('#panel-week').getByText('Water the basil')).toBeVisible();

  await expect(row.getByText('Tomorrow', { exact: true })).toBeVisible(); // the deadline, under the text
  await openMenu();
  await menu.getByRole('menuitem', { name: 'Remove deadline' }).click();
  await expect(row.getByText('Tomorrow', { exact: true })).toBeHidden();
  await openMenu();
  await expect(menu.getByRole('menuitem', { name: 'Remove deadline' })).toHaveCount(0); // no date left to remove

  await menu.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(row).toBeHidden();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(row).toBeVisible();
});

test('deletes a done task', async ({ page }) => {
  await page.goto('/');
  const newTask = page.getByLabel('New task in Today');
  await newTask.fill('Water the basil');
  await newTask.press('Enter');
  await page.getByRole('listitem').filter({ hasText: 'Water the basil' }).getByRole('button', { name: 'Mark done' }).click();
  const undo = page.getByRole('button', { name: 'Mark not done: Water the basil' });
  await undo.hover();
  await page.getByRole('button', { name: 'Delete Water the basil' }).click();
  await expect(undo).toBeHidden();
  await expect(page.getByRole('button', { name: /done today/ })).toBeHidden();

  await page.reload();
  await expect(page.getByText('Water the basil')).toBeHidden();
});

test('closes the done rows in every list, and keeps them closed', async ({ page }) => {
  await page.goto('/');
  const newTask = page.getByLabel('New task in Today');
  await newTask.fill('Water the basil');
  await newTask.press('Enter');
  await page.getByRole('listitem').filter({ hasText: 'Water the basil' }).getByRole('button', { name: 'Mark done' }).click();
  const toggle = page.getByRole('button', { name: '1 done today' });
  const undo = page.getByRole('button', { name: 'Mark not done: Water the basil' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(undo).toBeVisible();

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(undo).toBeHidden();

  await page.reload();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(undo).toBeVisible();
});

test('shows done tasks by day, and closes with the back button', async ({ page }) => {
  await page.goto('/');
  const newTask = page.getByLabel('New task in Today');
  await newTask.fill('Water the basil');
  await newTask.press('Enter');
  await page.getByRole('listitem').filter({ hasText: 'Water the basil' }).getByRole('button', { name: 'Mark done' }).click();
  await expect(page.getByRole('button', { name: '1 done today' })).toBeVisible();

  await openDoneTasks(page);
  await expect(page).toHaveURL(/#done$/);
  await expect(page.getByRole('list', { name: '1 task done today' })).toContainText('Water the basil');
  await expect(page.getByLabel('New task in Today')).toBeHidden();

  // The calendar: today is picked; the month's name lists the whole month
  const todaySquare = page.getByRole('button', { name: /^1 done on .*, today$/ });
  await expect(todaySquare).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /^Show every task done in/ }).click();
  await expect(page.getByRole('list', { name: /^1 task done in / })).toContainText('Water the basil');
  await expect(page.getByRole('heading', { name: /^1 task done in / })).toBeVisible(); // the month's total
  await todaySquare.click();
  await expect(page.getByRole('list', { name: '1 task done today' })).toBeVisible();

  // Back from a picked day goes to today, then out of the history
  await page.getByRole('button', { name: /^Show every task done in/ }).click();
  await expect(page).toHaveURL(/#done\/\d{4}-\d{2}$/);
  await page.goBack();
  await expect(page.getByRole('list', { name: '1 task done today' })).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('New task in Today')).toBeVisible();

  // The arrow keys move between days, and back still steps out
  await openDoneTasks(page);
  await todaySquare.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('heading', { name: /tasks done yesterday/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^0 done on .*/ }).and(page.locator(':focus'))).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(todaySquare).toHaveAttribute('aria-pressed', 'true');
  await expect(todaySquare).toBeFocused();

  // "back to today" shows only away from today, and goes there
  const toToday = page.getByRole('button', { name: 'back to today' });
  await expect(toToday).toBeHidden();
  await page.getByRole('button', { name: 'Previous month' }).click();
  await toToday.click();
  await expect(todaySquare).toHaveAttribute('aria-pressed', 'true');
  await expect(toToday).toBeHidden();
  await page.goBack();
  await expect(page.getByLabel('New task in Today')).toBeVisible();

  // The name at the top goes home too
  await openDoneTasks(page);
  await page.getByRole('link', { name: 'dumb tasks' }).click();
  await expect(page.getByLabel('New task in Today')).toBeVisible();

  await page.getByRole('button', { name: 'See done history' }).first().click();
  await page.getByRole('button', { name: 'Back to tasks' }).click();
  await expect(page.getByLabel('New task in Today')).toBeVisible();
  await expect(page).not.toHaveURL(/#done/);

  // Opened straight at #done, back to tasks stays in the app
  await page.goto('/#done');
  await page.getByRole('button', { name: 'Back to tasks' }).click();
  await expect(page.getByLabel('New task in Today')).toBeVisible();
});

test('opens a list from an app shortcut, ready to type in', async ({ page }) => {
  await page.goto('/?add=month');
  await expect(page.getByLabel('New task in Month')).toBeFocused();
  // The phone tabs, hidden at this desktop width
  await expect(page.locator('[data-tab="month"]')).toHaveAttribute('aria-selected', 'true');
  expect(new URL(page.url()).search).toBe('');
});

test('puts the caret where the text was clicked, to edit it there', async ({ page }) => {
  await page.goto('/');
  const newTask = page.getByLabel('New task in Today');
  await newTask.fill('Water the basil');
  await newTask.press('Enter');
  const task = page.getByRole('button', { name: 'Edit Water the basil' });
  const box = (await task.boundingBox())!;
  const text = task.locator('span').first();
  const start = (await text.boundingBox())!;
  await page.mouse.click(start.x + 1, box.y + box.height / 2); // just before the first letter

  await page.keyboard.type('Go and ');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Edit Go and Water the basil' })).toBeVisible();
});

test('opens offline, with its tasks, once it has been opened', async ({ page, context }) => {
  await page.goto('/');
  const newTask = page.getByLabel('New task in Today');
  await newTask.fill('Pack the tent');
  await newTask.press('Enter');
  // The service worker has the app's files once it's ready
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Edit Pack the tent' })).toBeVisible();
});
