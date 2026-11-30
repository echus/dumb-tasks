<script lang="ts">
  import Icon from '../Icon.svelte';
  import { accounts, addDriveAccount, switchTo } from '$lib/accounts.svelte';
  import * as ui from '$lib/ui/icons';
  import { menu } from '$lib/ui/state.svelte';

  // Under the sync section. The accounts on this device, once there is more than one: a click
  // opens an account, with no reload. Then a row that adds an account: Google's sign-in opens
  // straight from that click, and a WebDAV server needs its form first.

  interface Props {
    add: 'drive' | 'webdav' | null; // the service the add row adds. Null: no add row
    onwebdav: () => void; // the add row asks for the WebDAV form
  }

  let { add, onwebdav }: Props = $props();

  let adding = $state(false); // Google's popup is open
  let error = $state(''); // why the account wasn't added

  async function addAccount() {
    error = '';
    if (add === 'webdav') return onwebdav();
    adding = true;
    try {
      await addDriveAccount();
      menu.open = null; // the new account's tasks show now
    } catch (e) {
      error = (e as Error).message;
    } finally {
      adding = false;
    }
  }

  /** Opens another account, and closes the menu: its tasks are what to look at now. */
  function open(id: string) {
    menu.open = null;
    switchTo(id);
  }

  // Another account opened: what went wrong was about the one before
  $effect(() => {
    void accounts.open;
    error = '';
  });
</script>

{#if accounts.all.length > 1}
  <section>
    <h3 id="accounts-title">Connected accounts</h3>
    <ul class="accounts" aria-labelledby="accounts-title">
      {#each accounts.all as account (account.id)}
        <li>
          <!-- The open one is not a button: there is nothing to switch to -->
          {#if account.id === accounts.open}
            <span class="mark"><Icon svg={ui.check} size={12} /></span>
            <span class="account" aria-current="true">{account.label || 'Not connected'}</span>
          {:else}
            <span class="mark"></span>
            <!-- No label: a tab on an older version disconnected it -->
            <button class="account" onclick={() => open(account.id)}>{account.label || 'Not connected'}</button>
          {/if}
        </li>
      {/each}
    </ul>
  </section>
{/if}
<!-- A section of its own, so the panel draws a line above it (app.css) -->
{#if add}
  <section>
    <button class="row" disabled={adding} onclick={addAccount}>
      <span class="mark"><Icon svg={ui.plus} size={12} /></span>
      <span class="name">{add === 'drive' ? 'Add Google account' : 'Add WebDAV account'}</span>
    </button>
    {#if error}
      <p class="error">{error}</p>
    {/if}
  </section>
{/if}

<style>
  /* Less padding than the section above (app.css): the rows bring their own, so their words
     line up with its text */
  section {
    padding: 6px 8px;
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  /* Small and grey, over the accounts */
  h3 {
    margin: 0;
    padding: 6px 8px 6px;
    color: var(--muted);
    font-size: 0.75rem;
    font-weight: 500;
  }

  /* The accounts are grey pills, one above the other, so they stand out from the rest of the
     menu: a lighter grey than the switch's track above (app.css), so they don't read as
     another one. The open one is in ink with a tick beside it, in line with the add row's
     plus: it is not raised, as there is nothing to press. The others are a fainter grey than
     the menu's text, so the open one is plain to see */
  .accounts {
    display: grid;
    grid-template-columns: minmax(0, 1fr); /* a long name is cut short, not the panel made wider */
    gap: 4px;
    margin: 0 8px 8px;
  }

  .accounts li {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .accounts .mark {
    display: grid;
    color: var(--text);
  }

  .account {
    min-width: 0;
    padding: 5px 12px;
    border: none;
    border-radius: 999px;
    background: color-mix(in srgb, var(--fill-quiet) 55%, transparent);
    color: color-mix(in srgb, var(--muted) 70%, transparent);
    font: inherit;
    font-size: 0.85rem;
    text-align: left;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .account[aria-current],
  button.account:hover {
    color: var(--text);
  }

  button.account {
    cursor: pointer;
  }

  /* The row that adds an account: as wide as the panel, with a plus in front */
  .row {
    display: flex;
    align-items: baseline;
    gap: 6px;
    width: 100%;
    padding: 6px 8px;
    border: none;
    border-radius: 8px;
    background: none;
    color: var(--muted);
    font: inherit;
    font-size: 0.85rem;
    text-align: left;
    cursor: pointer;
  }

  .row:hover:not(:disabled) {
    background: var(--fill-quiet);
    color: var(--text);
  }

  .row:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .mark {
    flex: none;
    width: 12px;
  }

  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  section .error {
    margin: 4px 8px 6px;
  }
</style>
