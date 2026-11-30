import { mount } from 'svelte';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import './app.css';
import App from './App.svelte';
import { startAccounts } from '$lib/accounts.svelte';
import { settled } from '$lib/tasks/stored.svelte';
import { watchInstall } from '$lib/ui/install.svelte';

// The service worker only belongs to production builds. Remove any left over from an
// earlier dev setup, which would keep serving stale pages.
if (import.meta.env.DEV && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister()));
}

watchInstall(); // straight away, as the browser's install prompt can arrive early

startAccounts();

// Shown once the tasks are read and the fonts are loaded, which takes a moment: the page is
// then drawn once, as it will stay, and not first with empty lists or in the system's font.
// On a reload the browser keeps the page from before on screen until then. Not held back for
// long: with a database slow to open or to answer, the app shows with "Loading tasks" in its
// lists. The fonts get less: kept by the browser they are there in a few ms, and on a first
// visit, where they have to come over the network, the app shows in the system's font and
// they swap in.
const SHOW_ANYWAY_AFTER = 300;
const FONT_WAIT = 100;
const after = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
// What the first screen is set in (app.css): the text, deadlines and the titles
const FONTS = ['400 1em Inter', '600 1em Inter', '500 1em "Inter Display"'];
const fonts = Promise.race([Promise.all(FONTS.map((font) => document.fonts.load(font))).catch(() => {}), after(FONT_WAIT)]);
Promise.race([Promise.all([settled, fonts]), after(SHOW_ANYWAY_AFTER)]).then(() =>
  mount(App, { target: document.getElementById('app')! }),
);
