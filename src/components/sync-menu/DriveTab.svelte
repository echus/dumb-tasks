<script lang="ts">
  import Status from './Status.svelte';
  import SyncNowButton from './SyncNowButton.svelte';
  import { accounts } from '$lib/accounts.svelte';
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
  <!-- The add row below adds one (AccountSwitcher). A disconnect of one of several accounts
       takes its tasks off the device, so then it is no way to sync them elsewhere -->
  <p>
    Add a Google account with its own task list.
    {#if accounts.all.length === 1}To sync the current list with Google Drive, disconnect WebDAV first.{/if}
  </p>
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
