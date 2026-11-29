<script lang="ts">
  import Icon from '../Icon.svelte';
  import AccountSwitcher from './AccountSwitcher.svelte';
  import DriveTab from './DriveTab.svelte';
  import ManualTab from './ManualTab.svelte';
  import WebDavTab from './WebDavTab.svelte';
  import { accounts, disconnectAccount, discardTasks } from '$lib/accounts.svelte';
  import { cancel, merge, sync } from '$lib/sync/sync.svelte';
  import * as ui from '$lib/ui/icons';

  // One section for the ways to keep tasks safe: a pill for each, as only one sync service
  // can be on at a time. It opens on the connected service, else on Drive where there is
  // Drive (most people will want it). Above them the accounts, once there are several, and
  // below a way to add one: the same pills then connect the new account.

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
  // An account is being added: the options connect it, not the open account
  let adding = $state(false);
  const options = $derived(adding ? OPTIONS.filter((o) => o.id !== 'manual') : OPTIONS);
  const shown = $derived<Option>(
    adding ? (options.find((o) => o.id === picked) ?? options[0]).id : (picked ?? sync.service ?? OPTIONS[0].id),
  );

  // The service last tried, so a failed connect shows its error in that service's option
  let tried = $state<'drive' | 'webdav' | null>(null);
  const errorIn = $derived(!sync.error ? null : adding ? tried : (sync.service ?? tried));

  // Another account opened, the new one included: back to its own options
  $effect(() => {
    void accounts.open;
    adding = false;
    picked = null;
    unsynced = false;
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

  // A disconnect that removes the account waits for an answer: the account does not have
  // every change made here
  let unsynced = $state(false);

  const leave = (lose = false) => answer(async () => (unsynced = !(await disconnectAccount(lose))));

  function stopAdding() {
    adding = false;
    picked = null;
    sync.error = '';
  }
</script>

<section>
  <AccountSwitcher />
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
  {:else if unsynced}
    <p>
      Some changes did not sync with <span class="account">{sync.account}</span>. Disconnect deletes those changes.
    </p>
    <div class="actions">
      <button class="action" disabled={answering} onclick={() => leave(true)}>Disconnect</button>
      <button class="action quiet" disabled={answering} onclick={() => (unsynced = false)}>Cancel</button>
    </div>
  {:else if sync.ready}
    {#if adding}
      <p class="adding">New account</p>
    {/if}
    <div class="switch services" role="tablist" aria-label="Sync with">
      {#each options as option (option.id)}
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
        <DriveTab {adding} showError={errorIn === 'drive'} ontry={() => (tried = 'drive')} ondisconnect={leave} />
      {:else if shown === 'webdav'}
        <WebDavTab {adding} showError={errorIn === 'webdav'} ontry={() => (tried = 'webdav')} ondisconnect={leave} />
      {:else}
        <ManualTab />
      {/if}
    </div>
    {#if adding}
      <div class="actions more">
        <button class="action quiet" onclick={stopAdding}>Cancel</button>
      </div>
    {:else if sync.service}
      <div class="actions more">
        <button class="action quiet add" onclick={() => (adding = true)}><Icon svg={ui.plus} size={12} />Add account</button>
      </div>
    {/if}
  {/if}
</section>

<style>
  /* The switch (app.css), with room below before the chosen service's part */
  .services {
    margin-bottom: 12px;
  }

  /* The accounts in a question, and the words over a new account's options: plain text, not grey */
  .account,
  .adding {
    color: var(--text);
    font-weight: 500;
  }

  .account {
    overflow-wrap: anywhere;
  }

  /* Add account, or the way out of adding one: under the option */
  .more {
    margin-top: 10px;
  }

  .add {
    display: flex;
    align-items: center;
    gap: 5px;
  }
</style>
