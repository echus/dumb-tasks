<script lang="ts">
  import Icon from './Icon.svelte';
  import { track } from '$lib/tasks/history.svelte';
  import { addTask } from '$lib/tasks/tasks';
  import * as ui from '$lib/ui/icons';
  import { BUCKET_LABELS, type Bucket } from '$lib/types';

  // A row at the top of every list, like a task still to be written. Only Today's takes
  // focus on open, so one tap captures a thought. Not to type in while the tasks load.
  let {
    bucket,
    autofocus = false,
    disabled = false,
  }: { bucket: Bucket; autofocus?: boolean; disabled?: boolean } = $props();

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

<style>
  /* Laid out like a task row (see TaskRow). Stays in view, just under the phone tabs, while
     a long list scrolls past. */
  form {
    position: sticky;
    top: var(--sticky-top, 0px);
    z-index: 1;
    background: var(--surface);
    box-shadow: 0 1px 0 var(--hairline); /* the divider, over the first task's, so it stays when stuck */
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 46px;
    padding: 0 12px;
  }

  /* The list's top edge, for while the row is stuck and the list's own edge has scrolled away
     under the tabs: the edge's see-through colour on the list's white, so rows passing under
     don't show through, with the page colour above it up to the tabs. In place it lies outside
     the list's clip, so it doesn't show. */
  form::before {
    content: '';
    position: absolute;
    inset: -4px 0 auto;
    height: 4px;
    background:
      linear-gradient(var(--glow-ring), var(--glow-ring)) bottom / 100% 1px no-repeat,
      linear-gradient(var(--surface), var(--surface)) bottom / 100% 1px no-repeat,
      var(--bg);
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
