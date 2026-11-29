import { addTask } from './tasks/tasks';
import { BUCKETS, type Bucket } from './types';
import { runsInstalled } from './ui/install.svelte';

/**
 * The list an app shortcut opens (the manifest's `shortcuts`: long-press the app icon), with
 * its add row ready to type in. The address loses the param, so a reload opens as usual.
 */
export function shortcutBucket(): Bucket | null {
  const params = new URLSearchParams(location.search);
  const bucket = params.get('add');
  if (!bucket) return null;
  params.delete('add');
  const rest = params.toString();
  history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : '') + location.hash);
  return BUCKETS.includes(bucket as Bucket) ? (bucket as Bucket) : null;
}

/**
 * Text shared from another Android app arrives as query params; add it to Today once. Only in
 * the installed app, where shares arrive: in a browser tab the same params come from a link,
 * and any web page could link here to put a task in someone's list.
 */
export async function handleShareTarget(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const parts: string[] = [];
  for (const key of ['title', 'text', 'url']) {
    const value = params.get(key)?.trim();
    // Apps often repeat the URL inside the text, so skip anything already included.
    if (value && !parts.some((p) => p.includes(value))) parts.push(value);
  }
  if (!parts.length) return;
  history.replaceState(null, '', location.pathname); // so a reload doesn't add it again
  if (runsInstalled()) await addTask(parts.join(' '));
}

/** Without this, Android may clear local data when storage runs low. */
export async function requestPersistentStorage(): Promise<void> {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    // Not supported or denied: the app still works, it's just less protected.
  }
}
