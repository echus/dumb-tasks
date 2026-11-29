// Makes the app's icons from the logo in the header (src/App.svelte): a ticked circle in outline.
// - public/favicon.svg: the browser tab, in ink, light on a dark browser
// - public/favicon.ico: the same at 16 and 32 pixels, a little heavier, for browsers without SVG
// - public/icon-192.png and icon-512.png: home screens (iOS, and the manifest), ink on whitesmoke
// - public/icon-maskable-512.png: Android, which crops to its own shape. Only the tick, in ink on
//   whitesmoke to the edges, like the other home screen icons: the phone's crop stands in for
//   the ring, and a ring inside it reads as a clock or a target
//
// node scripts/make-icons.js

import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const INK = '#1b1c1f';
const INK_DARK = '#e3e4e6'; // the dark theme's text (src/app.css)
const PAPER = '#f5f5f5'; // whitesmoke, the light theme's page

// The header logo, in its 16×16 box
const RING = { cx: 8, cy: 8, r: 7.25 };
const TICK = [
  [4.8, 8.3],
  [7, 10.5],
  [11.2, 5.7],
];

/** The tick as a path, scaled about the centre of the 16×16 box and moved to (x, y). */
function tick(scale, x, y) {
  const points = TICK.map(([px, py]) => `${x + (px - 8) * scale} ${y + (py - 8) * scale}`);
  return `M${points.join(' ')}`;
}

/** The outline logo in a size × size box: the ring `fill` of the box across, strokes `weight`/16 of it. */
function logo({ size, fill, weight, colour, background }) {
  // The ring's outer edge is `fill` of the box: its radius plus half the stroke, which grows with it
  const scale = (size * fill) / 2 / (RING.r + weight / 2);
  const stroke = weight * scale;
  const c = size / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  ${background ? `<rect width="${size}" height="${size}" fill="${background}"/>` : ''}
  <circle cx="${c}" cy="${c}" r="${RING.r * scale}" fill="none" stroke="${colour}" stroke-width="${stroke}"/>
  <path d="${tick(scale, c, c)}" fill="none" stroke="${colour}" stroke-width="${stroke}"/>
</svg>`;
}

const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">
  <style>
    * { stroke: ${INK}; }
    @media (prefers-color-scheme: dark) {
      * { stroke: ${INK_DARK}; }
    }
  </style>
  <circle cx="${RING.cx}" cy="${RING.cy}" r="${RING.r}" fill="none" stroke-width="1.5"/>
  <path d="${tick(1, 8, 8)}" fill="none" stroke-width="1.5"/>
</svg>
`;

const MASKABLE = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="${PAPER}"/>
  <path d="${tick(30, 256, 262)}" fill="none" stroke="${INK}" stroke-width="32"/>
</svg>`;

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });

/** An SVG drawn as a PNG, transparent where it has no background. */
async function png(svg, size) {
  // Chrome won't make a window as small as a favicon, so a bigger one, cut down
  await page.setViewportSize({ width: Math.max(size, 200), height: Math.max(size, 200) });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}

/** An .ico file holding PNGs, smallest first. */
function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2); // an icon
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, data }, i) => {
    const entry = 6 + 16 * i;
    header.writeUInt8(size, entry);
    header.writeUInt8(size, entry + 1);
    header.writeUInt16LE(1, entry + 4); // colour planes
    header.writeUInt16LE(32, entry + 6); // bits a pixel
    header.writeUInt32LE(data.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map((image) => image.data)]);
}

await writeFile('public/favicon.svg', FAVICON);
const small = await Promise.all(
  [16, 32].map(async (size) => ({
    size,
    data: await png(logo({ size, fill: 1, weight: 1.75, colour: INK }), size),
  })),
);
await writeFile('public/favicon.ico', ico(small));
for (const size of [192, 512]) {
  await writeFile(`public/icon-${size}.png`, await png(logo({ size, fill: 0.66, weight: 1.5, colour: INK, background: PAPER }), size));
}
await writeFile('public/icon-maskable-512.png', await png(MASKABLE, 512));

await browser.close();
