<script lang="ts">
  import Icon from '../Icon.svelte';
  import { FIRST, lists, removeList, switchTo, type List } from '$lib/lists.svelte';
  import * as ui from '$lib/ui/icons';

  // The lists on this device, at the top of the sync section, once there is more than one:
  // a click opens a list. Each is named after what it syncs with. Any but the first can be
  // deleted from this device, after a question.

  let asking = $state<string | null>(null); // the list a delete asks about
  let deleting = $state(false);

  const name = (list: List) => list.label || 'Tasks on this device';

  async function remove(id: string) {
    deleting = true;
    try {
      await removeList(id);
    } finally {
      deleting = false;
      asking = null;
    }
  }
</script>

{#if lists.all.length > 1}
  <ul aria-label="Lists">
    {#each lists.all as list (list.id)}
      <li>
        <button
          class="list"
          aria-current={list.id === lists.open ? 'true' : undefined}
          onclick={() => switchTo(list.id)}
        >
          <span class="tick">{#if list.id === lists.open}<Icon svg={ui.check} size={12} />{/if}</span>
          <span class="name">{name(list)}</span>
          {#if list.label && !list.destination}<span class="note">not syncing</span>{/if}
        </button>
        {#if list.id !== FIRST}
          <button
            class="delete"
            aria-label="Delete list {name(list)}"
            title="Delete list"
            aria-expanded={asking === list.id}
            onclick={() => (asking = asking === list.id ? null : list.id)}
          >
            <Icon svg={ui.trash} size={14} />
          </button>
        {/if}
      </li>
      {#if asking === list.id}
        <li class="question">
          {#if list.destination}
            <p>Delete this list from this device? Its tasks stay in {list.label}.</p>
          {:else}
            <p>Delete this list? This also deletes its tasks because the list does not sync.</p>
          {/if}
          <div class="actions">
            <button class="action" disabled={deleting} onclick={() => remove(list.id)}>Delete list</button>
            <button class="action quiet" onclick={() => (asking = null)}>Cancel</button>
          </div>
        </li>
      {/if}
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
    align-items: center;
  }

  /* A row to click, as wide as the panel's text, with the open list's tick in front */
  .list {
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

  .list:hover {
    background: var(--fill-quiet);
    color: var(--text);
  }

  .list[aria-current] {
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

  .note {
    flex: none;
    color: var(--muted);
    font-size: 0.75rem;
    font-weight: 400;
  }

  .delete {
    flex: none;
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border: none;
    border-radius: 8px;
    background: none;
    color: var(--icon-quiet);
    cursor: pointer;
  }

  .delete:hover,
  .delete[aria-expanded='true'] {
    color: var(--text);
  }

  .question {
    display: block;
    padding: 4px 8px 8px 26px;
  }
</style>
