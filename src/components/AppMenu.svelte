<script lang="ts">
  import Icon from './Icon.svelte';
  import InstallSection from './InstallSection.svelte';
  import { history, redo } from '$lib/tasks/history.svelte';
  import { closeDoneView, doneView, openDoneView } from '$lib/ui/done-view.svelte';
  import * as ui from '$lib/ui/icons';
  import { menu as shared } from '$lib/ui/state.svelte';
  import { effectiveTheme, setTheme } from '$lib/ui/theme.svelte';

  // The rest of the app behind a button at the end of the header - the theme, redo and the
  // done history, then how to install the app. The header keeps only what
  // is needed often (undo) or shows a state (sync).

  // stopped: the database can't be used, so there's nothing to redo or look back on.
  // loading: the tasks aren't read yet.
  let { stopped = false, loading = false }: { stopped?: boolean; loading?: boolean } = $props();

  let menu: HTMLElement;

  const open = $derived(shared.open === 'app');

  // The theme switch shows the one in use: the system's until one is picked
  const THEMES = [
    { value: 'light', label: 'Light', icon: ui.sun },
    { value: 'dark', label: 'Dark', icon: ui.moon },
  ] as const;

  function toggle() {
    shared.open = open ? null : 'app';
  }

  function close() {
    shared.open = null;
  }

  function onwindowclick(e: MouseEvent) {
    if (open && !e.composedPath().includes(menu)) close();
  }

  function onkeydown(e: KeyboardEvent) {
    if (open && e.key === 'Escape') close();
  }
</script>

<svelte:window onclick={onwindowclick} {onkeydown} />

<div class="app-menu" bind:this={menu}>
  <button class="icon-button" aria-label="More" title="More" aria-expanded={open} onclick={toggle}>
    <Icon svg={ui.more} size={18} />
  </button>

  {#if open}
    <div class="menu-panel panel" role="dialog" aria-label="More">
      <!-- Both sides showing, at the top. Stays open, so it can be switched back at once -->
      <div class="theme-row">
        <div class="switch" role="group" aria-label="Theme">
          {#each THEMES as theme (theme.value)}
            <button aria-pressed={effectiveTheme() === theme.value} onclick={() => setTheme(theme.value)}>
              <Icon svg={theme.icon} size={13} />{theme.label}
            </button>
          {/each}
        </div>
      </div>
      {#if !stopped}
        <div class="rows">
          <!-- Only when there's something to redo, just after an undo: greyed out the rest of
               the time, it was clutter. The keyboard's redo works either way -->
          {#if !loading && history.canRedo}
            <button
              class="item"
              onclick={() => {
                close();
                redo();
              }}
            >
              <span class="icon"><Icon svg={ui.redo} size={14} /></span>Redo
            </button>
          {/if}
          <button
            class="item"
            disabled={loading}
            aria-pressed={doneView.open}
            onclick={() => {
              close();
              if (doneView.open) closeDoneView();
              else openDoneView();
            }}
          >
            <span class="icon"><Icon svg={ui.doneDays} size={14} /></span>Done history
          </button>
        </div>
      {/if}

      <InstallSection />
    </div>
  {/if}
</div>

<style>
  /* A little room at the header's right edge. The panel still lines up with the lists: it is
     placed against the whole button row (App), which this margin is inside of */
  .app-menu {
    margin-right: 6px;
  }

  /* Like the other header buttons (UndoButton, SyncMenu) */
  .icon-button {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    border: none;
    border-radius: var(--radius); /* for the focus tint */
    background: none;
    color: var(--ink-faded);
    cursor: pointer;
  }

  .icon-button:hover,
  .icon-button[aria-expanded='true'] {
    color: var(--accent);
  }

  /* Laid out like the task menu (TaskRow): a little padding round compact rows, the
     switch (app.css) on top and a hairline between the parts (app.css). A set width, so the
     install steps wrap to a few even lines */
  .panel {
    width: 224px;
    padding: 4px;
  }

  .panel > :global(* + *) {
    margin-top: 4px;
    padding-top: 4px;
  }

  /* The switch's edges in line with the rows' icons */
  .theme-row {
    padding: 6px 10px;
  }

  .item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 6px 10px;
    border: none;
    border-radius: calc(var(--radius-float) - 4px); /* inside the menu's corner and padding */
    background: none;
    color: var(--text);
    font-size: 0.9rem;
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
  }

  /* The same tint as the keyboard's focus (app.css) */
  .item:hover:not(:disabled) {
    background: var(--tint-focus);
  }

  .item:disabled {
    color: var(--icon-disabled);
    cursor: default;
  }

  .icon {
    display: inline-grid;
    color: var(--muted);
  }

  .item:disabled .icon {
    color: inherit;
  }

  /* The done history is showing */
  .item[aria-pressed='true'] .icon {
    color: var(--accent);
  }
</style>
