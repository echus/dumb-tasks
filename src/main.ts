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

// Shown once the tasks are read, which takes a moment: the page is then drawn once, tasks and
// all, and not first with empty lists. On a reload the browser keeps the page from before on
// screen until then. Not held back for long: with a database slow to open or to answer, the
// app shows with "Loading tasks" in its lists.
const SHOW_WITHOUT_TASKS_AFTER = 300;
Promise.race([settled, new Promise((resolve) => setTimeout(resolve, SHOW_WITHOUT_TASKS_AFTER))]).then(() =>
  mount(App, { target: document.getElementById('app')! }),
);
