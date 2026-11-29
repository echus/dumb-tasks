<script lang="ts">
  import Icon from '../Icon.svelte';
  import DriveTab from './DriveTab.svelte';
  import ListSwitcher from './ListSwitcher.svelte';
  import ManualTab from './ManualTab.svelte';
  import WebDavTab from './WebDavTab.svelte';
  import { keepSeparate, lists } from '$lib/lists.svelte';
  import { cancel, merge, sync } from '$lib/sync/sync.svelte';
  import * as ui from '$lib/ui/icons';

  // One section for the ways to keep tasks safe: a pill for each, as only one sync service
  // can be on at a time. It opens on the connected service, else on Drive where there is
  // Drive (most people will want it). Above them the lists, once there are several, and
  // below a way to add one: the same pills then connect the new list's account.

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
  // A new list is being added: the options connect its account, not the open list's
  let adding = $state(false);
  const options = $derived(adding ? OPTIONS.filter((o) => o.id !== 'manual') : OPTIONS);
  const shown = $derived<Option>(
    adding ? (options.find((o) => o.id === picked) ?? options[0]).id : (picked ?? sync.service ?? OPTIONS[0].id),
  );

  // The service last tried, so a failed connect shows its error in that service's option
  let tried = $state<'drive' | 'webdav' | null>(null);
  const errorIn = $derived(!sync.error ? null : adding ? tried : (sync.service ?? tried));

  // A list can be added from one that syncs, or has: before that, connecting is the next step
  const open = $derived(lists.all.find((l) => l.id === lists.open));
  const canAdd = $derived(lists.all.length > 1 || Boolean(open?.label));

  // Another list opened, the new one included: back to its own options
  $effect(() => {
    void lists.open;
    adding = false;
    picked = null;
  });

  let answering = $state(false); // an answer to the question is being carried out

  async function answer(act: () => unknown) {
    answering = true;
    try {
      await act();
    } finally {
      answering = false;
    }
  }

  function stopAdding() {
    adding = false;
    picked = null;
    sync.error = '';
  }
</script>

<section>
  <ListSwitcher />
  {#if sync.question}
    <p>
      <span class="account">{sync.question.account}</span> already has tasks. Merge them with the tasks in this list
      or keep them in a separate list.
    </p>
    <div class="actions">
      <button class="action" disabled={answering} onclick={() => answer(merge)}>Merge</button>
      <button class="action" disabled={answering} onclick={() => answer(keepSeparate)}>Keep separate</button>
      <button class="action quiet" disabled={answering} onclick={cancel}>Cancel</button>
    </div>
  {:else if sync.ready}
    {#if adding}
      <p class="adding">New list</p>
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
        <DriveTab {adding} showError={errorIn === 'drive'} ontry={() => (tried = 'drive')} />
      {:else if shown === 'webdav'}
        <WebDavTab {adding} showError={errorIn === 'webdav'} ontry={() => (tried = 'webdav')} />
      {:else}
        <ManualTab />
      {/if}
    </div>
    {#if adding}
      <div class="actions more">
        <button class="action quiet" onclick={stopAdding}>Cancel</button>
      </div>
    {:else if canAdd}
      <div class="actions more">
        <button class="action quiet add" onclick={() => (adding = true)}><Icon svg={ui.plus} size={12} />Add list</button>
      </div>
    {/if}
  {/if}
</section>

<style>
  /* The switch (app.css), with room below before the chosen service's part */
  .services {
    margin-bottom: 12px;
  }

  /* The account in the question, and the words over a new list's options: plain text, not grey */
  .account,
  .adding {
    color: var(--text);
    font-weight: 500;
  }

  .account {
    overflow-wrap: anywhere;
  }

  /* Add list, or the way out of adding one: under the option */
  .more {
    margin-top: 10px;
  }

  .add {
    display: flex;
    align-items: center;
    gap: 5px;
  }
</style>
