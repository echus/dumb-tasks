<script lang="ts">
  import { fade, slide } from 'svelte/transition';
  import BucketList from './components/BucketList.svelte';
  import BucketName from './components/BucketName.svelte';
  import DoneDays from './components/DoneDays.svelte';
  import AppMenu from './components/AppMenu.svelte';
  import InstallPill from './components/InstallPill.svelte';
  import Outdated from './components/Outdated.svelte';
  import PageFooter from './components/PageFooter.svelte';
  import SyncMenu from './components/SyncMenu.svelte';
  import UndoButton from './components/UndoButton.svelte';
  import Unreadable from './components/Unreadable.svelte';
  import { shortcutBucket } from '$lib/startup';
  import { sync } from '$lib/sync/sync.svelte';
  import { isDemoTask, isUneditedDemo } from '$lib/tasks/demo-tasks';
  import { stored } from '$lib/tasks/stored.svelte';
  import { byCompletion, byPosition, doneToday, isActive } from '$lib/tasks/tasks';
  import { BUCKETS, type Bucket, type Task } from '$lib/types';
  import { clock, drag } from '$lib/ui/state.svelte';
  import { closeDoneView, doneView } from '$lib/ui/done-view.svelte';

  // Undefined until the first read: the lists say "Loading tasks" till then
  const tasks = $derived(stored.tasks);
  // Nothing to act on yet: no tasks, or those of the account switched away from (stored.stale)
  const waiting = $derived(tasks === undefined || stored.stale);
  // The database can't be used: only the header shows, over a message
  const stopped = $derived(Boolean(stored.error) || stored.outdated);

  // The first sync with an account drops the untouched demo tasks for the account's own (see
  // startFrom). While it runs the lists say the tasks are loading and leave those demos out, so
  // they don't look like the account's. Tasks written here stay, and so does the add row
  const shown = $derived(sync.firstSync ? tasks?.filter((t) => !isUneditedDemo(t)) : tasks);

  const grouped = $derived.by(() => {
    const out = Object.fromEntries(BUCKETS.map((b) => [b, [] as Task[]])) as Record<Bucket, Task[]>;
    for (const t of (shown ?? []).filter(isActive)) out[t.bucket].push(t);
    for (const b of BUCKETS) out[b].sort(byPosition);
    return out;
  });

  const done = $derived.by(() => {
    const out = Object.fromEntries(BUCKETS.map((b) => [b, [] as Task[]])) as Record<Bucket, Task[]>;
    for (const t of (shown ?? []).filter((t) => doneToday(t, clock.now))) out[t.bucket].push(t);
    for (const b of BUCKETS) out[b].sort(byCompletion);
    return out;
  });

  // Only the demo tasks, or nothing at all (a first visit, or everything done before today):
  // say what the app is. Waits for the first read so it doesn't flash up before the tasks load.
  const showIntro = $derived(
    tasks !== undefined &&
      tasks.filter((t) => isActive(t) || doneToday(t, clock.now)).every(isDemoTask),
  );

  // How long the intro takes to open up. At once for people who ask for less motion
  const REVEAL = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 300;

  // Opened from an app shortcut: that list, ready to type in. Otherwise Today's add row
  // takes focus.
  const shortcut = shortcutBucket();

  // Which bucket shows when they're tabs (below desktop width). Kept for this session only,
  // so a refresh stays put but a fresh visit opens on today.
  function savedTab(): Bucket {
    try {
      const saved = sessionStorage.getItem('tab');
      if (BUCKETS.includes(saved as Bucket)) return saved as Bucket;
    } catch {
      // Storage blocked: start on today.
    }
    return 'today';
  }
  let activeTab = $state<Bucket>(shortcut ?? savedTab());
  $effect(() => {
    try {
      sessionStorage.setItem('tab', activeTab);
    } catch {
      // Not persisted; the tab still switches.
    }
  });

  // The phone tab bar sticks to the top, so each list's add row sticks just below it: at its
  // exact height, fraction and all, so they meet without a gap. No bar on desktop.
  let barSize = $state<ResizeObserverSize[]>();
  const stickyTop = $derived(barSize?.[0]?.blockSize ?? 0);
</script>

<header>
  <h1>
    <!-- Back to the lists from anywhere, as on most sites. Over a message that the database
         can't be used it's a real link, which loads the app again -->
    <a
      class="home"
      href="./"
      onclick={(e) => {
        if (stopped) return;
        e.preventDefault();
        closeDoneView();
      }}
      ><svg class="mark" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="7.25" />
        <path d="M4.8 8.3 7 10.5 11.2 5.7" />
      </svg>dumb tasks</a
    >
  </h1>
  <div class="header-actions">
    {#if !stopped}
      <!-- Not to be used until the tasks are here -->
      <span class="needs-tasks" inert={waiting}>
        <UndoButton />
        <SyncMenu />
      </span>
    {/if}
    <AppMenu {stopped} loading={waiting} />
  </div>
</header>

{#if stored.outdated}
  <Outdated />
{:else if stored.error}
  <!-- Not empty lists, which would look as if the tasks were gone -->
  <Unreadable error={stored.error} />
{:else if doneView.open}
  <div class="done-days" inert={stored.stale}><DoneDays tasks={tasks ?? []} /></div>
{:else}
  {#if showIntro}
    <!-- It comes once the tasks are read, which can be late: it opens up and fades in, moving
         the lists down, so they don't jump -->
    <div class="intro" in:slide={{ duration: REVEAL }}>
      <div in:fade={{ duration: REVEAL }}>
        <p>
          Dumb Tasks is a simple local-first task list. Tasks stay on your device, or you can sync
          them with {sync.driveAvailable ? 'Google Drive or ' : ''}WebDAV.
        </p>
        <!-- How to install it, while the app is new: afterwards it's in the sync menu -->
        <InstallPill />
      </div>
    </div>
  {/if}

  <div class="bar" bind:borderBoxSize={barSize}>
    <!-- Dropping a dragged task on a tab sends it to the end of that list, without switching
         tabs; holding it there opens the tab (see drag-and-drop.ts) -->
    <div class="tabs" role="tablist" aria-label="Buckets">
      {#each BUCKETS as bucket (bucket)}
        <button
          role="tab"
          aria-selected={activeTab === bucket}
          aria-controls="panel-{bucket}"
          data-tab={bucket}
          class:drop-target={drag.id && drag.overTab === bucket}
          onclick={() => (activeTab = bucket)}><BucketName {bucket} /></button
        >
      {/each}
    </div>
  </div>

  <main style:--sticky-top="{stickyTop}px" inert={stored.stale}>
    {#each BUCKETS as bucket (bucket)}
      <BucketList
        {bucket}
        active={activeTab === bucket}
        autofocus={bucket === (shortcut ?? 'today')}
        loading={tasks === undefined}
        syncing={sync.firstSync}
        retrying={stored.retrying}
        tasks={grouped[bucket]}
        done={done[bucket]}
      />
    {/each}
  </main>
{/if}

<PageFooter />

<style>
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 20px 0 8px;
  }

  h1 {
    margin: 0;
    font-family: var(--font-title);
    font-variation-settings: var(--title-opsz);
    font-size: 1.25rem;
    font-weight: 500;
    letter-spacing: -0.01em;
    white-space: nowrap;
  }

  .home {
    color: inherit;
    text-decoration: none;
  }

  /* Positioned so the sync menu's panel lines up with the header's right edge */
  .header-actions {
    position: relative;
    display: flex;
    gap: 4px;
  }

  /* Its buttons sit in the row like the theme toggle beside them. The done history fills the
     page as it does unwrapped */
  .needs-tasks,
  .done-days {
    display: contents;
  }

  /* A ticked circle, matching the task icons */
  .mark {
    width: 0.8em;
    height: 0.8em;
    margin-right: 0.4em;
    vertical-align: -0.05em;
  }

  /* An outline, in ink, about as heavy as the name beside it */
  .mark circle,
  .mark path {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5;
  }

  /* Small and quiet, so the lists still lead */
  .intro p {
    max-width: 60ch;
    margin: 4px 0 10px;
    color: var(--muted);
    font-size: 0.9em;
    line-height: 1.5;
  }

  /* Tabs stay reachable while scrolling a long list */
  .bar {
    position: sticky;
    top: 0;
    z-index: 2;
    margin: 0 calc(-1 * var(--gutter));
    padding: 0 var(--gutter) 12px;
    background: var(--bg);
  }

  /* Phone layout: the tabs are plain text like the desktop bucket names, on a thin line
     across the bar; the selected one is in ink and underlined on that line, the rest grey */
  .tabs {
    display: flex;
    gap: 2px;
    padding-top: 8px;
    border-bottom: 1px solid color-mix(in srgb, var(--text) 12%, var(--bg));
  }

  /* An equal share of the width each, the name centred in it. Side padding shrinks on narrow
     phones so all four tabs, icons included, fit */
  .tabs button {
    position: relative;
    flex: 1 1 0;
    padding: 8px clamp(4px, (100vw - 300px) / 8, 12px) 7px;
    text-align: center;
    white-space: nowrap;
    border: none;
    background: none;
    color: var(--ink-faded);
    font-family: var(--font-title);
    font-variation-settings: var(--title-opsz);
    font-size: 0.95rem;
    font-weight: 500;
    text-transform: lowercase;
    cursor: pointer;
  }

  .tabs button[aria-selected='true'] {
    color: var(--text);
  }

  /* Drawn as a line of its own rather than a border, so it stays straight when the tab's
     corners round (below) */
  .tabs button[aria-selected='true']::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    bottom: -1px; /* over the bar's line */
    height: 1px;
    background: var(--accent);
  }

  /* Dragging a task onto a tab shades it in, so it's clear the task will drop there (the
     same grey as the label on the dragged task) */
  .tabs button.drop-target {
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--text) 14%, var(--bg));
    color: var(--text);
  }

  /* Takes the room left over, which keeps the footer at the bottom of the screen */
  main {
    flex: 1;
    display: grid;
    gap: 20px;
    align-content: start;
    padding: 0 0 64px;
  }

  @media (min-width: 1100px) {
    .bar {
      display: none;
    }

    /* Lists taller than the window scroll inside it */
    main {
      min-height: 0;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      grid-template-rows: minmax(0, 1fr);
      gap: 16px;
      align-items: start;
      padding: 8px 0 16px;
    }
  }
</style>
