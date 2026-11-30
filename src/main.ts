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
// lists, and a font that is late swaps in.
const SHOW_ANYWAY_AFTER = 300;
// What the first screen is set in (app.css): the text, deadlines and the titles
const FONTS = ['400 1em Inter', '600 1em Inter', '500 1em "Inter Display"'];
const fonts = Promise.all(FONTS.map((font) => document.fonts.load(font))).catch(() => {});
Promise.race([
  Promise.all([settled, fonts]),
  new Promise((resolve) => setTimeout(resolve, SHOW_ANYWAY_AFTER)),
]).then(() => mount(App, { target: document.getElementById('app')! }));
