<script lang="ts">
  import Icon from './Icon.svelte';
  import { track } from '$lib/tasks/history.svelte';
  import { addTask } from '$lib/tasks/tasks';
  import * as ui from '$lib/ui/icons';
  import { BUCKET_LABELS, type Bucket } from '$lib/types';

  // A row at the top of every list, like a task still to be written. Only Today's takes
  // focus on open (or the list an app shortcut opens), so one tap captures a thought. Not to type in while the tasks load.
  let {
    bucket,
    autofocus = false,
    alone = false,
    disabled = false,
  }: { bucket: Bucket; autofocus?: boolean; alone?: boolean; disabled?: boolean } = $props();

  let text = $state('');
  let input: HTMLInputElement;

  $effect(() => {
    if (autofocus && !disabled) input.focus();
  });

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    const value = text;
    text = '';
    input.focus();
    await track(null, () => addTask(value, new Date(), bucket));
  }
</script>

<div class="add" class:alone>
  <form onsubmit={submit}>
    <!-- A label, so clicking the + puts the cursor in the field -->
    <label class="icon" for="add-{bucket}" aria-hidden="true"><Icon svg={ui.plus} size={12} /></label>
    <input
      id="add-{bucket}"
      bind:this={input}
      bind:value={text}
      placeholder="add a task"
      aria-label="New task in {BUCKET_LABELS[bucket]}"
      autocomplete="off"
      enterkeyhint="done"
      {disabled}
    />
    {#if text.trim()}
      <!-- The Enter key's arrow, saying how to add it; also a button for touch screens -->
      <button class="enter" type="submit" aria-label="Add task" title="Add (Enter)">
        <Icon svg={ui.enter} size={16} />
      </button>
    {/if}
  </form>
</div>

<style>
  /* Stays in view, just under the phone tabs, while a long list scrolls past */
  .add {
    position: sticky;
    top: var(--sticky-top, 0px);
    z-index: 1;
  }

  /* Laid out like a task row (see TaskRow). The divider under it is its own, so it stays
     when stuck, and lies on the first task's (or the done line's): 1px more height, and
     1px over what's next. */
  form {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 47px;
    padding: 0 12px 1px;
    margin-bottom: -1px;
    background: var(--surface);
    box-shadow: inset 0 -1px 0 var(--hairline);
  }

  /* Nothing under it: the list's edge is right below */
  .alone form {
    min-height: 46px;
    padding-bottom: 0;
    margin-bottom: 0;
    box-shadow: none;
  }

  /* Phones: the top of the list's box, with its edge and rounded corners, the page colour
     around them. The rows under it draw the rest (see BucketList). */
  @media (max-width: 1099px) {
    .add {
      background: var(--bg);
    }

    form {
      min-height: 48px;
      border: 1px solid var(--glow-ring);
      border-bottom: none;
      border-radius: var(--radius) var(--radius) 0 0;
    }

    .alone form {
      border-bottom: 1px solid var(--glow-ring);
      border-radius: var(--radius);
    }
  }

  /* An empty ring with a + where a task's emoji circle would be */
  .icon {
    flex: none;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    translate: 0 1.5px; /* on the middle of the lowercase letters, like a task's circle (TaskRow) */
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px var(--border-strong);
    color: var(--muted);
    cursor: text;
  }

  input {
    flex: 1;
    min-width: 0;
    padding: 11px 0;
    border: none;
    background: none;
    line-height: 1.4;
    caret-color: var(--accent);
    outline: none;
  }

  input::placeholder {
    color: var(--icon-quiet);
    opacity: 1;
  }

  .enter {
    flex: none;
    display: grid;
    place-items: center;
    padding: 6px;
    margin-right: -6px; /* the arrow lines up with the badges below; the padding is tap room */
    border: none;
    background: none;
    color: var(--muted);
    cursor: pointer;
  }

  .enter:hover {
    color: var(--text);
  }
</style>
