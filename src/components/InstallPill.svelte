<script lang="ts">
  import Icon from './Icon.svelte';
  import { install, promptInstall } from '$lib/ui/install.svelte';
  import * as ui from '$lib/ui/icons';
  import { menu } from '$lib/ui/state.svelte';

  // "Install app" in a pill under the intro, the same in every browser so the intro stays
  // short. It opens the browser's install prompt where there is one; elsewhere it opens the
  // app menu at the install steps, which also shows where to find them later.

  function onclick(e: MouseEvent) {
    if (install.way === 'prompt') return promptInstall();
    e.stopPropagation(); // else this click, reaching the window, would close the menu again
    menu.open = 'app';
    menu.highlight = 'install';
  }
</script>

{#if install.way}
  <button class="action pill" {onclick}><Icon svg={ui.install} size={13} />Install app</button>
{/if}

<style>
  /* A soft pill like the other buttons (.action, app.css), with its icon */
  .pill {
    display: inline-flex;
    width: fit-content; /* the desktop layout stretches what's in it */
    align-items: center;
    gap: 6px;
    margin: 0 0 12px;
    padding-left: 12px;
  }
</style>
