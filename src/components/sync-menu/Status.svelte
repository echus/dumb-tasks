<script lang="ts">
  import { sync } from '$lib/sync/sync.svelte';

  // The connected account, with a dot as on the sync button: green while it syncs, red when it
  // needs a sign-in or failed. Under it, how syncing goes.
  const attention = $derived(sync.needsSignIn || Boolean(sync.error));

  function ago(iso: string): string {
    const mins = Math.round((Date.now() - Date.parse(iso)) / 60_000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `${hours} h ago`;
    return new Date(iso).toLocaleDateString();
  }
</script>

<p class="account"><span class="dot" class:attention></span>{sync.account}</p>
{#if sync.needsSignIn && sync.service === 'webdav'}
  <p class="state">The server did not accept the saved password. Enter the password again to continue to sync.</p>
{:else if sync.needsSignIn}
  <p class="state">Google signed out this device. Sign in again to continue to sync.</p>
{:else if sync.syncing || sync.changesWaiting}
  <p class="state">Syncing…</p>
{:else if sync.lastSyncedAt}
  <p class="state">Synced {ago(sync.lastSyncedAt)}</p>
{/if}

<style>
  .account {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 4px 0 2px;
    color: var(--text);
    font-weight: 500;
    overflow-wrap: anywhere;
  }

  .dot {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--due-later-ink);
  }

  .dot.attention {
    background: var(--due-soon);
  }

  /* Under the account's name, past the dot */
  .state {
    margin-left: 15px;
    font-size: 0.8rem;
  }
</style>
