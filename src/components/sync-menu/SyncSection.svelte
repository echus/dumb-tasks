<script lang="ts">
  import Icon from '../Icon.svelte';
  import AccountSwitcher from './AccountSwitcher.svelte';
  import DriveTab from './DriveTab.svelte';
  import ManualTab from './ManualTab.svelte';
  import WebDavTab from './WebDavTab.svelte';
  import { accounts, disconnectAccount, discardTasks } from '$lib/accounts.svelte';
  import { cancel, flush, merge, sync } from '$lib/sync/sync.svelte';
  import * as ui from '$lib/ui/icons';
  import { menu } from '$lib/ui/state.svelte';

  // One section for the ways to keep tasks safe: a pill for each, as only one sync service
  // can be on at a time. It opens on the connected service, else on Drive where there is
  // Drive (most people will want it). Below them the accounts, once there are several, and with a
  // sync service a row to add one (AccountSwitcher).

  type Option = 'drive' | 'webdav' | 'manual';

  // Short names, with icons, so all three fit the switch on a narrow phone
  const OPTIONS: { id: Option; label: string; title: string; icon: string }[] = [
    ...(sync.driveAvailable
      ? [{ id: 'drive' as const, label: 'GDrive', title: 'Google Drive', icon: ui.googleDrive }]
      : []),
    { id: 'webdav', label: 'WebDAV', title: 'WebDAV', icon: ui.server },
    { id: 'manual', label: 'Manual', title: 'Save and restore a backup file', icon: ui.file },
  ];

  let picked = $state<Option | null>(null);
  const shown = $derived<Option>(picked ?? sync.service ?? OPTIONS[0].id);

  // The service last tried, so a failed connect shows its error in that service's option
  let tried = $state<'drive' | 'webdav' | null>(null);
  const errorIn = $derived(!sync.error ? null : (sync.service ?? tried));

  // A WebDAV server is being added as an account: its form shows in place of the options
  let adding = $state(false);

  // Another account opened, the new one included: back to its own options
  $effect(() => {
    void accounts.open;
    adding = false;
    picked = null;
    stay();
  });

  let answering = $state(false); // an answer to a question is being carried out

  async function answer(act: () => unknown) {
    if (answering) return;
    answering = true;
    try {
      await act();
    } finally {
      answering = false;
    }
  }

  // A disconnect, step by step. 'ask': it waits for a yes, so a slip of the finger does not
  // disconnect. 'sync': the last changes go to the account first. 'held': they did not get
  // there, and the account's tasks would go from this device with them, so it stays
  let leaving = $state<'ask' | 'sync' | 'held' | null>(null);
  let tries = 0; // a try at it that is no longer the last one stops where it is
  const several = $derived(accounts.all.length > 1);

  /** Drops the disconnect, wherever it had got to. */
  function stay() {
    tries++;
    leaving = null;
  }

  async function leave() {
    const mine = ++tries;
    const removes = several;
    leaving = 'sync';
    const synced = await flush();
    if (mine !== tries) return; // cancelled, or another account opened
    // The only account's tasks stay on this device, so a change it lacks is not lost
    if (!synced && removes) return void (leaving = 'held');
    const gone = await disconnectAccount();
    // One of several went from the device: another is open, and its tasks are what to look at
    if (removes && gone) menu.open = null;
    if (mine === tries) leaving = gone ? null : 'held'; // else the other account's section shows
  }

  /** From 'held', by choice: the account goes from the device without the changes it lacks. */
  async function leaveWithout() {
    tries++;
    if (await disconnectAccount(true)) menu.open = null;
  }

  // The add row adds an account of the service whose option shows, so there is none with
  // Manual. Only once the open account is connected: before that, connecting is the next step
  const add = $derived(!sync.ready || !sync.service || leaving || adding || shown === 'manual' ? null : shown);
</script>

<section>
  {#if sync.question}
    <p>
      The tasks on this device are from <span class="account">{sync.question.from}</span>. Merge them into
      <span class="account">{sync.question.account}</span> or discard them from this device.
    </p>
    <div class="actions">
      <button class="action" disabled={answering} onclick={() => answer(merge)}>Merge</button>
      <button class="action" disabled={answering} onclick={() => answer(discardTasks)}>Discard</button>
      <button class="action quiet" disabled={answering} onclick={cancel}>Cancel</button>
    </div>
  {:else if leaving === 'ask'}
    <p>
      Disconnect <span class="account">{sync.account}</span>?
      {#if several}
        Its tasks will get removed from this device but remain in your account.
      {:else}
        Your tasks remain on this device but no longer sync.
      {/if}
    </p>
    <div class="actions">
      <button class="action" onclick={leave}>Disconnect</button>
      <button class="action quiet" onclick={stay}>Cancel</button>
    </div>
  {:else if leaving === 'sync'}
    <p>Waiting to finish syncing latest task changes before disconnecting.</p>
    <div class="actions">
      <button class="action quiet" onclick={stay}>Cancel</button>
    </div>
  {:else if leaving === 'held'}
    <p>
      Cannot disconnect <span class="account">{sync.account}</span> yet. Some changes did not sync and disconnect
      would delete them.
    </p>
    <div class="actions">
      <button class="action" disabled={answering} onclick={leave}>Try again</button>
      <button class="action quiet" disabled={answering} onclick={stay}>Cancel</button>
    </div>
    <!-- Why they did not: Cancel goes back to where a sign-in can be done again -->
    {#if sync.needsSignIn}
      <p class="error">Sign in again to sync.</p>
    {:else if sync.error}
      <p class="error">{sync.error}</p>
    {/if}
    <!-- The way out for an account that can never sync again, e.g. a server that is gone.
         Only here, after the question and a sync that failed, so not by a slip -->
    <div class="actions">
      <button class="action quiet" disabled={answering} onclick={() => answer(leaveWithout)}
        >Force disconnect and delete changes</button
      >
    </div>
  {:else if adding}
    <p class="adding">New WebDAV account</p>
    <WebDavTab adding oncancel={() => (adding = false)} />
  {:else if sync.ready}
    <div class="switch services" role="tablist" aria-label="Sync with">
      {#each OPTIONS as option (option.id)}
        <button
          role="tab"
          aria-selected={shown === option.id}
          aria-controls="sync-option"
          title={option.title}
          onclick={() => (picked = option.id)}><Icon svg={option.icon} size={13} />{option.label}</button
        >
      {/each}
    </div>
    <div id="sync-option" role="tabpanel">
      {#if shown === 'drive'}
        <DriveTab
          showError={errorIn === 'drive'}
          ontry={() => (tried = 'drive')}
          ondisconnect={() => (leaving = 'ask')}
        />
      {:else if shown === 'webdav'}
        <WebDavTab
          showError={errorIn === 'webdav'}
          ontry={() => (tried = 'webdav')}
          ondisconnect={() => (leaving = 'ask')}
        />
      {:else}
        <ManualTab />
      {/if}
    </div>
  {/if}
</section>
<AccountSwitcher {add} onwebdav={() => (adding = true)} />

<style>
  /* The switch (app.css), with room below before the chosen service's part */
  .services {
    margin-bottom: 12px;
  }

  /* The accounts in a question, and the words over a new account's form: plain text, not grey */
  .account,
  .adding {
    color: var(--text);
    font-weight: 500;
  }

  .account {
    overflow-wrap: anywhere;
  }
</style>
