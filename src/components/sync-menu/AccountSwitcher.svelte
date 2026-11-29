<script lang="ts">
  import Icon from '../Icon.svelte';
  import { accounts, switchTo } from '$lib/accounts.svelte';
  import * as ui from '$lib/ui/icons';

  // The accounts on this device, at the top of the sync section, once there is more than one:
  // a click opens an account, with no reload.
</script>

{#if accounts.all.length > 1}
  <ul aria-label="Accounts">
    {#each accounts.all as account (account.id)}
      <li>
        <button
          class="account"
          aria-current={account.id === accounts.open ? 'true' : undefined}
          onclick={() => switchTo(account.id)}
        >
          <span class="tick">{#if account.id === accounts.open}<Icon svg={ui.check} size={12} />{/if}</span>
          <!-- No label: a tab on an older version disconnected it -->
          <span class="name">{account.label || 'Not connected'}</span>
        </button>
      </li>
    {/each}
  </ul>
{/if}

<style>
  ul {
    margin: 0 -8px 12px;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
  }

  /* A row to click, as wide as the panel's text, with the open account's tick in front */
  .account {
    flex: 1;
    display: flex;
    align-items: baseline;
    gap: 6px;
    min-width: 0;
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

  .account:hover {
    background: var(--fill-quiet);
    color: var(--text);
  }

  .account[aria-current] {
    color: var(--text);
    font-weight: 500;
  }

  .tick {
    flex: none;
    width: 12px;
  }

  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
