// Makes the preview images from screenshots of the real app with a few example tasks:
// - public/og-image.png: the 1200×630 card shown when someone shares a link to the app, with
//   the desktop layout under the logo and tagline (light only: a card can't follow the theme)
// - docs/preview.png and docs/preview-dark.png: the top of the README, desktop and phone
//   together, for GitHub's light and dark themes
// - public/screenshots/wide.png and narrow.png: the screenshots in the app manifest, which
//   Chrome shows in its install dialog (light only, like the card)
//
// Start the dev server (npm run dev), then: node scripts/make-preview-image.js
// To make only the manifest screenshots: node scripts/make-preview-image.js screenshots
// Uses the Chrome installed on this computer, so the emoji are the system's own. Circle
// colours are random, so run it again for a different mix.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const APP = process.env.APP_URL ?? 'http://localhost:5173';
const ONLY_SCREENSHOTS = process.argv[2] === 'screenshots';
const TITLE_FONT = new URL(
  '../node_modules/@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2',
  import.meta.url,
);

// Top to bottom in each list
const TASKS = {
  Today: [
    'Buy birthday present for Sam by friday',
    'Send invoice due today',
    'Call mum',
    'Book dentist',
    'Pick up the dry cleaning',
  ],
  Week: ['Get groceries', 'Water the plants', 'Fix bike tyre', "Plan Sam's party"],
  Month: ['Renew passport by 14 dec', 'Book flights to Perth', 'Clean out the garage'],
  Later: ['Learn to make sourdough', 'Repaint the bedroom', 'Read a novel'],
};

// The app's colours for each theme (src/app.css)
const THEMES = {
  light: {
    bg: 'whitesmoke',
    text: '#1b1c1f',
    muted: '#5f6269',
    edge: '0 0 0 1px rgb(0 0 0 / 0.1)',
    // The README's screens: a darker backdrop, and a window bar (dots for buttons) on the desktop
    backdrop: '#e1e2e6',
    frame: '#cfd0d5',
    dots: '#a9abb1',
    lift: '0 0 0 1px rgb(0 0 0 / 0.12), 0 16px 48px rgb(0 0 0 / 0.18)',
  },
  dark: {
    bg: '#000000',
    text: '#e3e4e6',
    muted: '#888b92',
    edge: '0 0 0 1px rgb(255 255 255 / 0.14)',
    backdrop: '#1c1d20',
    frame: '#323337',
    dots: '#5c5e64',
    lift: '0 0 0 1px rgb(255 255 255 / 0.12), 0 16px 48px rgb(0 0 0 / 0.7)',
  },
};

const browser = await chromium.launch({ channel: 'chrome' });
const font = (await readFile(TITLE_FONT)).toString('base64');
const png = (buffer) => `data:image/png;base64,${buffer.toString('base64')}`;

/** Screenshots of one set of example tasks, at each size the images need. */
async function screenshots(colorScheme) {
  const context = await browser.newContext({ deviceScaleFactor: 2, colorScheme });
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(APP);
  await page.getByLabel('New task in Today').waitFor();
  // The first visit adds the demo tasks and notes that it did; clear them so they stay gone.
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('dumb-tasks');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('tasks', 'readwrite');
          tx.objectStore('tasks').clear();
          tx.oncomplete = () => resolve();
        };
      }),
  );
  await page.reload();
  // The footer's version is the dev server's: no use in a picture that outlives it
  await page.addStyleTag({ content: 'footer .version { display: none; }' });
  for (const [list, tasks] of Object.entries(TASKS)) {
    const add = page.getByLabel(`New task in ${list}`);
    // Each new task lands at the top of its list, so they're typed in reverse
    for (const text of [...tasks].reverse()) {
      await add.fill(text);
      await add.press('Enter');
    }
    await add.blur();
  }

  const shot = async (width, height) => {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(500);
    return await page.screenshot();
  };
  const shots = {
    desktop: png(await shot(1280, 800)),
    card: png(await shot(1200, 520)),
    phone: png(await shot(390, 700)),
  };
  if (colorScheme === 'light') {
    await mkdir(new URL('../public/screenshots/', import.meta.url), { recursive: true });
    for (const [name, width, height] of [
      ['wide', 1280, 800],
      ['narrow', 390, 844],
    ]) {
      const out = new URL(`../public/screenshots/${name}.png`, import.meta.url);
      await writeFile(out, await shot(width, height));
      console.log(`Wrote ${out.pathname}`);
    }
  }
  await context.close();
  return shots;
}

/** Renders a page of HTML to a PNG at the given size. */
async function render(html, theme, width, height, file) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(`<!doctype html>
<style>
  @font-face {
    font-family: 'Inter Display';
    font-weight: 100 900;
    src: url(data:font/woff2;base64,${font}) format('woff2-variations');
  }
  body {
    position: relative;
    margin: 0;
    width: ${width}px;
    height: ${height}px;
    overflow: hidden;
    background: ${theme.bg};
    color: ${theme.text};
    font-family: 'Inter Display', system-ui, sans-serif;
    font-variation-settings: 'opsz' 32;
  }
  .mark {
    width: 0.8em;
    height: 0.8em;
    margin-right: 0.3em;
    vertical-align: -0.05em;
  }
  /* The outline logo, as in the app's header */
  .mark circle,
  .mark path { fill: none; stroke: ${theme.text}; stroke-width: 1.5; }
  .window {
    position: absolute;
    overflow: hidden;
  }
  .window img { display: block; width: 100%; }
</style>
${html}`);
  await page.evaluate(() => document.fonts.ready);
  const out = new URL(`../${file}`, import.meta.url);
  await page.screenshot({ path: out.pathname });
  await page.close();
  console.log(`Wrote ${out.pathname}`);
}

const MARK = `<svg class="mark" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7.25" /><path d="M4.8 8.3 7 10.5 11.2 5.7" /></svg>`;

// The link card: logo, tagline and what sets the app apart, the desktop layout below running
// off the bottom
const light = await screenshots('light');
if (ONLY_SCREENSHOTS) {
  await browser.close();
  process.exit(0);
}
await render(
  `<style>
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 48px 64px 0;
      text-align: right;
    }
    h1 { margin: 0; font-size: 64px; font-weight: 500; letter-spacing: -0.02em; }
    p { margin: 0; font-size: 38px; font-weight: 500; }
    .sub { margin-top: 6px; color: ${THEMES.light.muted}; font-size: 26px; }
    .window {
      left: 64px;
      right: 64px;
      top: 168px;
      border-radius: 16px 16px 0 0;
      box-shadow: ${THEMES.light.edge};
    }
  </style>
  <header>
    <h1>${MARK}dumb tasks</h1>
    <div><p>A really simple todo list</p><p class="sub">Local-first · works offline · no account</p></div>
  </header>
  <div class="window"><img src="${light.card}" /></div>`,
  THEMES.light,
  1200,
  630,
  'public/og-image.png',
);

// The README: the desktop layout, with the phone layout over its corner
await mkdir(new URL('../docs/', import.meta.url), { recursive: true });
for (const [name, theme] of Object.entries(THEMES)) {
  const shots = name === 'light' ? light : await screenshots(name);
  await render(
    `<style>
      .desktop {
        left: 80px;
        top: 64px;
        width: 1120px;
        border-radius: 12px 12px 0 0;
        background: ${theme.frame};
        box-shadow: ${theme.lift};
      }
      .bar {
        display: flex;
        gap: 8px;
        padding: 12px 14px;
      }
      .bar i {
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background: ${theme.dots};
      }
      .phone {
        left: 1130px;
        top: 140px;
        width: 380px;
        border-radius: 12px 12px 0 0;
        box-shadow: ${theme.lift};
      }
    </style>
    <div class="window desktop"><div class="bar"><i></i><i></i><i></i></div><img src="${shots.desktop}" /></div>
    <div class="window phone"><img src="${shots.phone}" /></div>`,
    { ...theme, bg: theme.backdrop },
    1600,
    560,
    `docs/preview${name === 'light' ? '' : '-dark'}.png`,
  );
}

await browser.close();
