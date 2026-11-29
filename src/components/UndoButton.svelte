<script lang="ts">
  import Icon from './Icon.svelte';
  import { history, redo, undo } from '$lib/tasks/history.svelte';
  import * as ui from '$lib/ui/icons';

  // Undo stays in the header - a delete or a tick is one tap and does not ask first. Redo is
  // in the app menu (AppMenu) and on the keyboard.

  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const mod = mac ? '⌘' : 'Ctrl+';

  // Keyboard shortcuts for both, except inside text fields, where the browser's own text undo applies.
  function onkeydown(e: KeyboardEvent) {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    if ((e.target as HTMLElement).closest('input, textarea')) return;
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) {
      e.preventDefault();
      undo();
    } else if ((key === 'z' && e.shiftKey) || key === 'y') {
      e.preventDefault();
      redo();
    }
  }
</script>

<svelte:window {onkeydown} />

<button aria-label="Undo" title="Undo ({mod}Z)" disabled={!history.canUndo} onclick={undo}>
  <Icon svg={ui.undo} size={18} />
</button>

<style>
  button {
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

  button:hover:not(:disabled) {
    color: var(--accent);
  }

  button:disabled {
    color: var(--icon-disabled);
    cursor: default;
  }
</style>
