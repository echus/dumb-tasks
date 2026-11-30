<script lang="ts">
  import Status from './Status.svelte';
  import SyncNowButton from './SyncNowButton.svelte';
  import { connectDrive, reconnectDrive, sync } from '$lib/sync/sync.svelte';

  // The Google Drive option of the sync section

  interface Props {
    showError: boolean; // sync's error is about Drive
    ontry: () => void; // a connect starts, whose error should show here
    ondisconnect: () => void;
  }

  let { showError, ontry, ondisconnect }: Props = $props();
</script>

{#if sync.service === 'drive'}
  <Status />
  <div class="actions">
    {#if sync.needsSignIn}
      <button class="action" onclick={reconnectDrive}>Sign in again</button>
    {:else}
      <SyncNowButton />
    {/if}
    <button class="action quiet" onclick={() => ondisconnect()}>Disconnect</button>
  </div>
{:else if sync.service === 'webdav'}
  <!-- The add row below adds one (AccountSwitcher) -->
  <p>These tasks sync with WebDAV. Add a Google account to keep other tasks in Google Drive.</p>
{:else}
  <p>Sync your tasks with Google Drive to see them across all your devices.</p>
  <div class="actions">
    <button
      class="action"
      onclick={() => {
        ontry();
        connectDrive();
      }}>Connect Google Drive</button
    >
  </div>
{/if}
{#if showError}
  <p class="error">{sync.error}</p>
{/if}
