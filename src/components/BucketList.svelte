<script lang="ts">
  import AddTask from './AddTask.svelte';
  import BucketName from './BucketName.svelte';
  import DoneRow from './DoneRow.svelte';
  import Icon from './Icon.svelte';
  import * as ui from '$lib/ui/icons';
  import { doneRows, toggleDoneRows } from '$lib/ui/state.svelte';
  import { openDoneView } from '$lib/ui/done-view.svelte';
  import TaskRow from './TaskRow.svelte';
  import { BUCKET_LABELS, type Bucket, type Task } from '$lib/types';

  interface Props {
    bucket: Bucket;
    active: boolean; // the selected tab, when buckets are shown as tabs
    autofocus: boolean; // its add row takes focus on open
    loading: boolean; // the tasks aren't read yet
    syncing: boolean; // the first sync with an account runs: its tasks aren't here yet
    retrying: boolean; // and reading them failed once: it goes on, so say it's still at it
    tasks: Task[];
    done: Task[]; // done today, newest first
  }

  let { bucket, active, autofocus, loading, syncing, retrying, tasks, done }: Props = $props();

  // "Loading tasks" only once the wait is long enough to notice: read from this device, the
  // tasks are usually there at once, and the message would just flash up
  const LOADING_DELAY_MS = 300;
  let slow = $state(false);
  $effect(() => {
    slow = false;
    if (!loading) return;
    const timer = setTimeout(() => (slow = true), LOADING_DELAY_MS);
    return () => clearTimeout(timer);
  });

  // A first sync asks the service, which takes long enough: its message shows at once
  const waiting = $derived((loading && slow) || syncing);

  // Just the add row: nothing under it to scroll past
  const empty = $derived(!tasks.length && !done.length && !waiting);
</script>

<section
  id="panel-{bucket}"
  class:inactive={!active}
  aria-labelledby="heading-{bucket}"
>
  <h2 id="heading-{bucket}"><BucketName {bucket} /></h2>

  <div class="list" class:empty>
    <!-- Scrolls on desktop, inside the list's edge (a border), so that stays put -->
    <div class="scroll">
      <!-- New tasks land at the top of a list, so the row to write one sits there -->
      <AddTask {bucket} {autofocus} alone={empty} disabled={loading} />
      <div class="rows">
        {#if waiting}
          <p class="loading"><span class="spinner" aria-hidden="true"></span>{loading && retrying ? 'Trying again...' : 'Loading tasks...'}</p>
        {/if}
        <ul>
          {#each tasks as task, i (task.id)}
            <TaskRow {task} first={i === 0} last={i === tasks.length - 1} />
          {/each}
        </ul>
        {#if done.length}
          <!-- The whole line opens and closes the done rows; "see history" sits on it, by the arrow -->
          <div class="done-head">
            <button
              class="done-toggle"
              aria-expanded={doneRows.open}
              aria-controls="done-{bucket}"
              onclick={toggleDoneRows}
            >
              {done.length} done today
              <span class="caret" class:closed={!doneRows.open}><Icon svg={ui.caretDown} size={12} /></span>
            </button>
            <button class="see-history" aria-label="See done history" onclick={openDoneView}>see history</button>
          </div>
        {/if}
        <!-- Always there while open, even empty, so the first task done glides in: a row only
             glides when its own list adds it. Closed, a ticked task fades away instead. -->
        {#if doneRows.open}
          <ul id="done-{bucket}" aria-label={done.length ? `Done today in ${BUCKET_LABELS[bucket]}` : undefined}>
            {#each done as task (task.id)}
              <DoneRow {task} />
            {/each}
          </ul>
        {/if}
      </div>
    </div>
  </div>
</section>

<style>
  /* The bucket name is plain text above its white list */
  h2 {
    margin: 0;
    padding: 0 2px 8px;
    font-family: var(--font-title);
    font-variation-settings: var(--title-opsz);
    font-size: 0.95rem;
    font-weight: 500;
    text-transform: lowercase;
  }

  /* The white box with a thin edge is drawn by the list on desktop, and on phones by the add
     row and the rows under it (see below) */
  .list {
    position: relative;
    isolation: isolate; /* keeps the sticky add row's z-index inside, so it scrolls under the phone tabs */
  }

  /* Below desktop width the buckets are tabs: only the selected one shows, and the tab
     already names it. */
  @media (max-width: 1099px) {
    /* The add row sticks under the tabs while the page scrolls past, so the box is two: the
       add row with the top edge and corners (see AddTask), and the rows with the rest. Each
       draws its own edge, so the add row looks the same stuck as in place. */
    /* clip, not hidden: hidden would make the rows a scroll box */
    .rows {
      overflow: clip;
      border: 1px solid var(--glow-ring);
      border-top: none;
      border-radius: 0 0 var(--radius) var(--radius);
      background: var(--surface);
    }

    /* Just the add row: it draws the whole box */
    .empty .rows {
      border: none;
    }

    section.inactive {
      display: none;
    }

    h2 {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
  }

  /* Desktop: a list no taller than the window, scrolling within itself, add row stuck on top */
  @media (min-width: 1100px) {
    section {
      display: flex;
      flex-direction: column;
      max-height: 100%;
    }

    /* clip, not hidden: hidden would make the list a scroll box */
    .list {
      display: flex;
      flex-direction: column;
      min-height: 0;
      overflow: clip;
      border: 1px solid var(--glow-ring);
      border-radius: var(--radius);
      background: var(--surface);
    }

    .scroll {
      overflow-y: auto;
      overscroll-behavior: contain;
      scrollbar-width: thin;
    }
  }

  /* In line with the add row: the spinner under its circle, the words under its text */
  .loading {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0;
    padding: 12px;
    color: var(--muted);
    font-size: 0.9em;
  }

  /* A ring with one end open, turning */
  .spinner {
    width: 14px;
    height: 14px;
    margin: 0 5px; /* centred under the add row's 24px circle */
    border: 2px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: turn 800ms linear infinite;
  }

  @keyframes turn {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation-duration: 3s;
    }
  }

  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .done-toggle {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    padding: 10px 12px;
    border: none;
    border-top: 1px solid var(--hairline);
    background: none;
    color: var(--muted);
    font-size: 0.75rem;
    font-weight: 500;
    text-align: left;
    cursor: pointer;
  }

  .done-head {
    position: relative;
  }

  /* Just left of the arrow (12px padding, 24px arrow) */
  .see-history {
    position: absolute;
    top: 50%;
    right: 40px;
    transform: translateY(-50%);
    padding: 4px;
    border: none;
    background: none;
    color: var(--muted);
    font-size: 0.75rem;
    cursor: pointer;
  }

  .see-history:hover {
    color: var(--text);
    text-decoration: underline;
  }

  .done-toggle:hover {
    color: var(--text);
  }

  /* At the far right, over where the row buttons sit */
  .caret {
    display: grid;
    place-items: center;
    width: 24px;
    transition: transform 150ms;
  }

  .caret.closed {
    transform: rotate(-90deg);
  }

  @media (prefers-reduced-motion: reduce) {
    .caret {
      transition: none;
    }
  }

  /* The same divider under the "add a task" row as between tasks */
  ul > :global(li:first-child) {
    border-top: 1px solid var(--hairline);
  }
</style>
