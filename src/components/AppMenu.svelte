<script lang="ts">
  import Icon from './Icon.svelte';
  import InstallSection from './InstallSection.svelte';
  import { history, redo } from '$lib/tasks/history.svelte';
  import { sync } from '$lib/sync/sync.svelte';
  import { closeDoneView, doneView, openDoneView } from '$lib/ui/done-view.svelte';
  import * as ui from '$lib/ui/icons';
  import { menu as shared } from '$lib/ui/state.svelte';
  import { effectiveTheme, setTheme } from '$lib/ui/theme.svelte';

  // The rest of the app behind a button at the end of the header - redo, the done history and
  // the theme, then how to install the app and a link to donate. The header keeps only what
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
        <div class="theme" role="group" aria-label="Theme">
          {#each THEMES as theme (theme.value)}
            <button aria-pressed={effectiveTheme() === theme.value} onclick={() => setTheme(theme.value)}>
              <Icon svg={theme.icon} size={13} />{theme.label}
            </button>
          {/each}
        </div>
      </div>
      {#if !stopped}
        <button
          class="item"
          disabled={loading || !history.canRedo}
          onclick={() => {
            close();
            redo();
          }}
        >
          <span class="icon"><Icon svg={ui.redo} size={14} /></span>Redo
        </button>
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
      {/if}

      <InstallSection />

      <!-- Self-hosted builds (no Drive): donations go through GitHub, as the README says -->
      {#if sync.driveAvailable}
        <a class="item" href="https://ko-fi.com/echus" target="_blank" rel="noopener" title="Donate on Ko-fi">
          <span class="icon"><Icon svg={ui.heart} size={14} /></span>Like this app?
        </a>
      {/if}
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

  /* A track with both themes in it, the one in use raised like a card on it */
  .theme-row {
    padding: 12px 16px;
  }

  .theme {
    display: flex;
    padding: 3px;
    border-radius: 999px;
    background: var(--fill-quiet);
  }

  .theme button {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    padding: 5px 12px;
    border: none;
    border-radius: 999px;
    background: none;
    color: var(--muted);
    font-family: var(--font-title);
    font-variation-settings: var(--title-opsz);
    font-size: 0.85rem;
    font-weight: 500;
    text-transform: lowercase;
    white-space: nowrap;
    cursor: pointer;
  }

  .theme button:hover {
    color: var(--text);
  }

  .theme button[aria-pressed='true'] {
    background: var(--surface);
    color: var(--text);
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.15);
  }

  /* Each a row of its own, divided like the sections below and named like their headings */
  /* Only as wide as its widest row (app.css gives the sync panel's width): the install
     steps wrap to fit */
  .panel {
    width: min-content;
  }

  .panel :global(h2) {
    white-space: nowrap;
  }

  /* A little more room at the sides than the sync panel, as the rows set the width */
  .panel :global(section) {
    padding-inline: 20px;
  }

  .item {
    white-space: nowrap;
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    padding: 14px 20px;
    border: none;
    background: none;
    color: var(--text);
    font-family: var(--font-title);
    font-variation-settings: var(--title-opsz);
    font-size: 0.95rem;
    font-weight: 500;
    text-align: left;
    text-decoration: none;
    text-transform: lowercase;
    cursor: pointer;
  }

  /* The divider from app.css (.menu-panel), which the border reset above takes off */
  .item:not(:first-child) {
    border-top: 1px solid var(--hairline);
  }

  /* The same tint as the keyboard's focus (app.css) */
  .item:hover:not(:disabled) {
    background: var(--tint-focus);
  }

  .item:disabled {
    color: var(--icon-disabled);
    cursor: default;
  }

  /* As the section headings' icons (app.css) */
  .icon {
    display: inline-grid;
    color: var(--muted);
    transform: translateY(0.05em);
  }

  .item:disabled .icon {
    color: inherit;
  }

  /* The done history is showing */
  .item[aria-pressed='true'] .icon {
    color: var(--accent);
  }
</style>
