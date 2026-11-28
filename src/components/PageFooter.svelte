<script lang="ts">
  import Icon from './Icon.svelte';
  import { lastFault } from '$lib/db';
  import { sync } from '$lib/sync/sync.svelte';
  import * as ui from '$lib/ui/icons';

  // Small print under the lists: who made the app, where to send feedback, the privacy page
  // (which Google expects the homepage to link to), where to donate and which version this is
  // (to check a device has updated, without a click). Self-hosted builds (no Drive) have no
  // privacy page (see vite.config.ts), and their feedback and donations go through GitHub, as
  // the README says.

  const VERSION = `version ${__COMMIT__}${import.meta.env.DEV ? ' (dev)' : ''}`;
  // The last time the browser failed to open the database, if ever (see noteFault), from a
  // click on the version. Never cleared, so not shown unasked. Read on the click: a failure
  // can come after the page loaded.
  let showFault = $state(false);
  const fault = $derived(showFault ? (lastFault() ?? 'none') : null);
</script>

<footer>
  <span>dumb tasks is a product of procrastination by <a href="https://echus.co" target="_blank" rel="noopener">echus.co</a></span>
  {#if sync.driveAvailable}
    <span class="links">
      <a href="mailto:contact@dumbtasks.app?subject=Dumb%20Tasks%20feedback"
        ><Icon svg={ui.feedback} size={11} />feedback</a
      >
      <a href="/privacy"><Icon svg={ui.privacy} size={11} />privacy</a>
      <a href="https://ko-fi.com/echus" target="_blank" rel="noopener" title="Like this app? Donate on Ko-fi"
        ><Icon svg={ui.heart} size={11} />ko-fi</a
      >
    </span>
  {/if}
  <button class="version" aria-expanded={showFault} title="Show the last database fault" onclick={() => (showFault = !showFault)}
    >{VERSION}</button
  >
  {#if fault}<span class="fault">last database fault: {fault}</span>{/if}
</footer>

<style>
  /* One faint line, centred. On a phone each part wraps as a whole, not word by word */
  footer {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 4px 16px;
    padding: 0 0 calc(32px + env(safe-area-inset-bottom));
    color: var(--muted);
    font-size: 0.8em;
    white-space: nowrap;
  }

  .fault {
    flex-basis: 100%;
    text-align: center;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .links {
    display: flex;
    gap: 16px;
  }

  a {
    color: inherit;
  }

  /* Icon and name, with the underline only under the name */
  .links a {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  /* The icons a hint beside the names, so smaller and fainter */
  .links a :global(.glyph) {
    color: color-mix(in srgb, var(--muted) 55%, transparent);
  }

  a:hover {
    color: var(--text);
  }

  /* Only there to check a device has updated, so barely there */
  .version {
    padding: 0;
    border: none;
    background: none;
    color: color-mix(in srgb, var(--muted) 45%, transparent);
    font-size: inherit;
    cursor: pointer;
  }

  .version:hover {
    color: var(--text);
  }

  /* Desktop: the lists fill the window, so this sits at its bottom edge */
  @media (min-width: 1100px) {
    footer {
      padding-bottom: 16px;
    }
  }
</style>
