<script lang="ts">
  import Icon from './Icon.svelte';
  import { install, promptInstall, STEPS } from '$lib/ui/install.svelte';
  import * as ui from '$lib/ui/icons';
  import { menu } from '$lib/ui/state.svelte';

  // Install the app, so it opens like any other app: shown until it runs installed. A browser
  // tab on a device that already has the app says so. The install pill opens the app menu here,
  // highlighted for a moment so the eye finds it.

  let section = $state<HTMLElement>();
  let pointedOut = $state(false);

  $effect(() => {
    if (menu.highlight !== 'install' || !section) return;
    menu.highlight = null;
    section.scrollIntoView({ block: 'nearest' });
    pointedOut = true;
  });
</script>

{#if install.way || install.installed}
  <!-- A row of the menu (AppMenu): a button where the browser installs it, else a heading with
       what to do in small print under it, in line with its words -->
  <div class="install" bind:this={section} class:pointed-out={pointedOut} onanimationend={() => (pointedOut = false)}>
    {#if install.way === 'prompt'}
      <button class="row" onclick={promptInstall}><span class="icon"><Icon svg={ui.install} size={14} /></span>Install app</button>
      <p class="hint">Opens like any other app, offline too.</p>
    {:else}
      <h2 class="row"><span class="icon"><Icon svg={ui.install} size={14} /></span>Install app</h2>
      <p class="hint">{install.installed ? 'Already installed on this device.' : STEPS[install.way!]}</p>
    {/if}
  </div>
{/if}

<style>
  .install {
    border-radius: calc(var(--radius-float) - 4px); /* inside the menu's corner and padding */
  }

  /* As AppMenu's .item */
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    margin: 0;
    padding: 6px 10px 2px;
    border: none;
    border-radius: calc(var(--radius-float) - 4px);
    background: none;
    color: var(--text);
    font-size: 0.9rem;
    font-weight: 400;
    text-align: left;
    white-space: nowrap;
  }

  button.row {
    padding-bottom: 6px;
    cursor: pointer;
  }

  button.row:hover {
    background: var(--tint-focus);
  }

  .icon {
    display: inline-grid;
    color: var(--muted);
  }

  /* Past the icon (14px) and its gap (8px), in line with the words */
  .hint {
    margin: 0;
    padding: 0 10px 6px 32px;
    color: var(--muted);
    font-size: 0.8rem;
    line-height: 1.45;
  }

  /* A highlighter yellow that holds, then fades */
  .pointed-out {
    animation: point-out 2s ease-out forwards;
  }

  @keyframes point-out {
    0%,
    35% {
      background: var(--highlight);
      box-shadow: inset 0 0 0 2px var(--highlight-edge);
    }
    100% {
      background: transparent;
      box-shadow: inset 0 0 0 2px transparent;
    }
  }
</style>
