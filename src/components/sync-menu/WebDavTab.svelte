<script lang="ts">
  import Status from './Status.svelte';
  import SyncNowButton from './SyncNowButton.svelte';
  import { accounts, addWebDavAccount } from '$lib/accounts.svelte';
  import { connectWebDav, reconnectWebDav, sync } from '$lib/sync/sync.svelte';
  import { menu } from '$lib/ui/state.svelte';

  // The WebDAV option of the sync section

  interface Props {
    adding?: boolean; // the form alone, for a new account beside the open one
    showError?: boolean; // sync's error is about WebDAV
    ontry?: () => void; // a connect starts, whose error should show here
    ondisconnect?: () => void;
    oncancel?: () => void; // the way out of adding
  }

  let { adding = false, showError = false, ontry, ondisconnect, oncancel }: Props = $props();

  const HELP = 'https://github.com/echus/dumb-tasks#set-up-webdav-sync';

  // The connect form: shown on request, as most people will want Drive
  let formOpen = $state(false);
  let fields = $state({ url: '', username: '', password: '' });
  let checking = $state(false); // trying the address and sign-in before saving them
  let addError = $state(''); // why the new account wasn't added
  const error = $derived(adding ? addError : showError ? sync.error : '');

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    checking = true;
    try {
      if (adding) {
        // Added: the new account opens, and this form and the menu go with the account that
        // was open
        addError = '';
        try {
          await addWebDavAccount(fields.url, fields.username, fields.password);
          menu.open = null;
        } catch (e) {
          addError = (e as Error).message;
        }
        return;
      }
      ontry?.();
      if (sync.service === 'webdav' && sync.needsSignIn) await reconnectWebDav(fields.password);
      else await connectWebDav(fields.url, fields.username, fields.password);
      if (!sync.error) {
        fields = { url: '', username: '', password: '' };
        formOpen = false;
      }
    } finally {
      checking = false;
    }
  }

  function cancel() {
    if (adding) return oncancel?.();
    formOpen = false;
    sync.error = '';
  }

  // Connected: the form is done with, even before the first sync ends. Otherwise a quick
  // Disconnect, while that sync still runs, would bring the filled-in form back
  $effect(() => {
    if (sync.service !== 'webdav') return;
    fields = { url: '', username: '', password: '' };
    formOpen = false;
  });
</script>

{#if !adding && sync.service === 'webdav'}
  <Status />
  {#if sync.needsSignIn}
    <form onsubmit={submit}>
      <label>
        Password
        <input type="password" autocomplete="current-password" required bind:value={fields.password} />
      </label>
      <div class="actions">
        <button class="action" type="submit" disabled={checking}>Sign in again</button>
        <button class="action quiet" type="button" onclick={() => ondisconnect?.()}>Disconnect</button>
      </div>
    </form>
  {:else}
    <div class="actions">
      <SyncNowButton />
      <button class="action quiet" onclick={() => ondisconnect?.()}>Disconnect</button>
    </div>
  {/if}
{:else if !adding && sync.service === 'drive'}
  <!-- The add row below adds one (AccountSwitcher). A disconnect of one of several accounts
       takes its tasks off the device, so then it is no way to sync them elsewhere -->
  <p>
    Add a WebDAV account with its own task list.
    {#if accounts.all.length === 1}To sync the current list with WebDAV, disconnect Google Drive first.{/if}
  </p>
{:else if adding || formOpen}
  <form onsubmit={submit}>
    <label>
      Folder address
      <input type="url" autocomplete="url" placeholder="https://" required bind:value={fields.url} />
    </label>
    <label>
      Username
      <input autocomplete="username" autocapitalize="none" spellcheck="false" required bind:value={fields.username} />
    </label>
    <label>
      Password
      <input type="password" autocomplete="current-password" required bind:value={fields.password} />
    </label>
    <p>
      The app keeps your tasks in a <span class="nowrap">dumb-tasks</span> folder at this address. The server must allow this app:
      <a href={HELP} target="_blank" rel="noopener">set up the server</a>.
    </p>
    <div class="actions">
      <button class="action" type="submit" disabled={checking}>{checking ? 'Connecting…' : 'Connect'}</button>
      <button class="action quiet" type="button" onclick={cancel}>Cancel</button>
    </div>
  </form>
{:else}
  <p>Sync tasks to your server through WebDAV.</p>
  <div class="actions">
    <button class="action" onclick={() => (formOpen = true)}>Connect WebDAV</button>
  </div>
{/if}
{#if error}
  <p class="error">{error}</p>
{/if}
