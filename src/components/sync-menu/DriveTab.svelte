<script lang="ts">
  import Status from './Status.svelte';
  import SyncNowButton from './SyncNowButton.svelte';
  import { addDriveList } from '$lib/lists.svelte';
  import { connectDrive, disconnect, reconnectDrive, sync } from '$lib/sync/sync.svelte';

  // The Google Drive option of the sync section

  interface Props {
    adding?: boolean; // the sign-in is for a new list, not the open one
    showError: boolean; // sync's error is about Drive
    ontry: () => void; // a connect starts, whose error should show here
  }

  let { adding = false, showError, ontry }: Props = $props();
</script>

{#if adding}
  <p>Sign in to the Google account of the new list.</p>
  <div class="actions">
    <button
      class="action"
      onclick={() => {
        ontry();
        addDriveList();
      }}>Connect Google Drive</button
    >
  </div>
{:else if sync.service === 'drive'}
  <Status />
  <div class="actions">
    {#if sync.needsSignIn}
      <button class="action" onclick={reconnectDrive}>Sign in again</button>
    {:else}
      <SyncNowButton />
    {/if}
    <button class="action quiet" onclick={disconnect}>Disconnect</button>
  </div>
{:else if sync.service === 'webdav'}
  <p>Disconnect WebDAV to sync with Google Drive.</p>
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
