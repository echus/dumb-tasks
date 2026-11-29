import { mount } from 'svelte';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import './app.css';
import App from './App.svelte';
import { startAccounts } from '$lib/accounts.svelte';
import { watchInstall } from '$lib/ui/install.svelte';

// The service worker only belongs to production builds. Remove any left over from an
// earlier dev setup, which would keep serving stale pages.
if (import.meta.env.DEV && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister()));
}

watchInstall(); // straight away, as the browser's install prompt can arrive early

// Shown straight away, with "Loading tasks" in its lists until the database has opened
mount(App, { target: document.getElementById('app')! });
startAccounts();
