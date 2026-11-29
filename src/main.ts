import { mount } from 'svelte';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import './app.css';
import App from './App.svelte';
import { db, isDatabaseNewer } from '$lib/db';
import { handleShareTarget, requestPersistentStorage } from '$lib/startup';
import { dropOldTasks } from '$lib/sync/data-file';
import { startSync } from '$lib/sync/sync.svelte';
import { addDemoTasks, refreshDemoDeadlines } from '$lib/tasks/demo-tasks';
import { showOutdated, showRetrying, showUnreadable, watchTasks } from '$lib/tasks/stored.svelte';
import { refreshColoursOnce } from '$lib/tasks/recolour';
import { watchInstall } from '$lib/ui/install.svelte';

// The service worker only belongs to production builds. Remove any left over from an
// earlier dev setup, which would keep serving stale pages.
if (import.meta.env.DEV && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister()));
}

watchInstall(); // straight away, as the browser's install prompt can arrive early

/** Stops this copy of the app using the database, which a newer version has upgraded. */
function stopUsingDatabase() {
  db.close({ disableAutoOpen: true });
}

async function start() {
  // Shown straight away, with "Loading tasks" in its lists until the database has opened
  mount(App, { target: document.getElementById('app')! });

  // The database doesn't open or doesn't answer (seen on a reload in Chrome on Android), even
  // after a few tries: say so, with a button to reload. Carrying on would show empty lists and no
  // sync account, as if the tasks were gone.
  let newer: boolean;
  try {
    newer = await isDatabaseNewer(showRetrying);
  } catch (error) {
    stopUsingDatabase();
    showUnreadable(error);
    return;
  }
  // A newer version of the app upgraded the database (normally the service worker updates
  // this copy first, so this is rare): leave the data alone and ask for a reload.
  if (newer) {
    stopUsingDatabase();
    showOutdated();
    return;
  }
  // Another tab is upgrading the database to a newer version: reload into that version
  // rather than keep writing the old shape.
  db.on('versionchange', () => {
    stopUsingDatabase();
    location.reload();
    return false; // instead of Dexie's own close, which reopens on the next write
  });

  addDemoTasks()
    .then(() => refreshDemoDeadlines())
    .finally(handleShareTarget); // so a task shared on a first visit doesn't stop the demo
  dropOldTasks(db); // sync does this too, but not every device syncs
  requestPersistentStorage();
  startSync().finally(refreshColoursOnce); // after the first sync, so it sees every device's tasks
  watchTasks();
}

start();
