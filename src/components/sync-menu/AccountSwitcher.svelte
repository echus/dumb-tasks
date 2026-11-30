<script lang="ts">
  import Icon from '../Icon.svelte';
  import { accounts, addDriveAccount, switchTo } from '$lib/accounts.svelte';
  import * as ui from '$lib/ui/icons';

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
    } catch (e) {
      error = (e as Error).message;
    } finally {
      adding = false;
    }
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
    <ul aria-labelledby="accounts-title">
      {#each accounts.all as account (account.id)}
        <li>
          <button
            class="row"
            aria-current={account.id === accounts.open ? 'true' : undefined}
            onclick={() => switchTo(account.id)}
          >
            <span class="mark">{#if account.id === accounts.open}<Icon svg={ui.check} size={12} />{/if}</span>
            <!-- No label: a tab on an older version disconnected it -->
            <span class="name">{account.label || 'Not connected'}</span>
          </button>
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

  /* Small and grey, over the rows' marks */
  h3 {
    margin: 0;
    padding: 6px 8px 4px;
    color: var(--muted);
    font-size: 0.75rem;
    font-weight: 500;
  }

  /* A row to click, as wide as the panel, with a mark in front: the open account's tick, or
     the plus of the row that adds one */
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

  .row[aria-current] {
    color: var(--text);
    font-weight: 500;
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
