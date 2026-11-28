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
  <section class="install" bind:this={section} class:pointed-out={pointedOut} onanimationend={() => (pointedOut = false)}>
    <h2 class="title"><span class="icon"><Icon svg={ui.install} size={14} /></span>Install app</h2>
    {#if install.installed}
      <p>This app is already installed.</p>
    {:else if install.way === 'prompt'}
      <p>Install Dumb Tasks as an app on this device to use it offline.</p>
      <div class="actions">
        <button class="action" onclick={promptInstall}>Install</button>
      </div>
    {:else if install.way}
      <p>{STEPS[install.way]}</p>
    {/if}
  </section>
{/if}

<style>
  /* Like a row of the menu (AppMenu), with what to do in small print under it, in line with
     its words */
  .install {
    padding: 6px 10px;
    border-radius: calc(var(--radius-float) - 4px); /* inside the menu's corner and padding */
  }

  .title {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 2px;
    font-size: 0.9rem;
    font-weight: 400;
    white-space: nowrap;
  }

  .icon {
    display: inline-grid;
    color: var(--muted);
  }

  .install > :global(:not(.title)) {
    margin: 0 0 4px 22px;
  }

  p {
    font-size: 0.8rem;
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
