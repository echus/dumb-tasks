<script lang="ts">
  import Icon from './Icon.svelte';
  import SyncSection from './sync-menu/SyncSection.svelte';
  import { loadGoogle } from '$lib/sync/google-auth';
  import { sync } from '$lib/sync/sync.svelte';
  import * as ui from '$lib/ui/icons';
  import { menu as shared } from '$lib/ui/state.svelte';

  // The sync and backup menu: a button in the header that shows how sync is going, and a
  // panel to set it up (sync-menu/). The rest of the app's settings are in AppMenu.

  let menu: HTMLElement;

  const connected = $derived(sync.service !== null);
  const service = $derived(sync.service === 'webdav' ? 'WebDAV' : 'Google Drive');
  const attention = $derived(connected && (sync.needsSignIn || Boolean(sync.error)));
  const label = $derived(
    !connected ? 'Sync and backup' : attention ? 'Sync needs attention' : `Synced with ${service}`,
  );

  const open = $derived(shared.open === 'sync');

  // Google's script has to be loaded before the click that opens its popup: a connect, or
  // a Google account added beside the open one
  $effect(() => {
    if (open && sync.driveAvailable) loadGoogle().catch(() => {});
  });

  function toggle() {
    shared.open = open ? null : 'sync';
  }

  function onwindowclick(e: MouseEvent) {
    // The path as clicked: a button that swaps itself out (Connect WebDAV) has left the menu by now
    if (open && !e.composedPath().includes(menu)) shared.open = null;
  }

  function onkeydown(e: KeyboardEvent) {
    if (open && e.key === 'Escape') shared.open = null;
  }
</script>

<svelte:window onclick={onwindowclick} {onkeydown} />

<div class="menu" bind:this={menu}>
  <button
    class="icon-button"
    class:syncing={sync.syncing}
    class:attention
    aria-label={label}
    title={label}
    aria-expanded={open}
    onclick={toggle}
  >
    <Icon svg={ui.sync} size={18} />
  </button>

  {#if open}
    <div class="panel menu-panel" role="dialog" aria-label="Sync and backup">
      <SyncSection />
    </div>
  {/if}
</div>

<style>
  .icon-button {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    border: none;
    border-radius: var(--radius); /* for the focus tint */
    background: none;
    color: var(--ink-faded);
    cursor: pointer;
  }

  .icon-button:hover {
    color: var(--accent);
  }

  .icon-button.syncing :global(svg) {
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .icon-button.syncing :global(svg) {
      animation: none;
    }
  }

  /* Signed out or failing: a small red dot on the icon */
  .icon-button.attention {
    position: relative;
  }

  .icon-button.attention::after {
    content: '';
    position: absolute;
    top: 8px;
    right: 7px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--due-soon);
  }

  /* The panel's own look is in app.css (.menu-panel), shared with AppMenu */

  .panel :global(label) {
    display: grid;
    gap: 4px;
    margin-bottom: 10px;
    color: var(--muted);
    font-size: 0.8rem;
  }

  /* Filled and rounded like the switch's track, with a light ring while typing in it. 16px,
     so phones don't zoom in on focus */
  .panel :global(input) {
    min-width: 0;
    padding: 7px 12px;
    border: none;
    border-radius: 8px;
    background: color-mix(in srgb, var(--text) 6%, transparent);
    color: var(--text);
    font: inherit;
    font-size: 16px;
  }

  .panel :global(input:focus) {
    outline: none;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 30%, transparent);
  }

  /* The buttons across the bottom: the raised ones share the width, and a way out (.quiet)
     keeps its own beside them. Centred when it is alone */
  .panel :global(.actions) {
    justify-content: center;
    margin-top: 4px;
  }

  .panel :global(.actions > .action:not(.quiet)) {
    flex: 1;
  }

  .panel :global(.nowrap) {
    white-space: nowrap;
  }

  .panel :global(.error),
  .panel :global(.result) {
    margin: 10px 0 0;
  }

  .panel :global(.error) {
    color: var(--due-soon-ink);
  }
</style>
