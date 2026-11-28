<script lang="ts">
  import { tick } from 'svelte';
  import BucketName from './BucketName.svelte';
  import Icon from './Icon.svelte';
  import { daysUntil, deadlineDate, deadlineHeat, describeDeadline } from '$lib/tasks/deadline';
  import { PLAIN_ICON } from '$lib/tasks/circle-colours';
  import * as ui from '$lib/ui/icons';
  import { completeTask, deleteTask, derive, dismissDeadline, editText, moveTask, shiftTask } from '$lib/tasks/tasks';
  import { track, trackMove } from '$lib/tasks/history.svelte';
  import { BUCKET_LABELS, BUCKETS, type Bucket, type Task } from '$lib/types';
  import { clickOffset } from '$lib/ui/caret';
  import { dragTask } from '$lib/ui/drag-and-drop';
  import { swipeToDelete } from '$lib/ui/swipe-delete';
  import { clock, drag } from '$lib/ui/state.svelte';
  import { doneGlides, reduceMotion, undoneGlides } from '$lib/ui/done-motion';
  import { celebrate } from '$lib/ui/celebrate';

  let { task, first, last }: { task: Task; first: boolean; last: boolean } = $props();

  // Clicking a task turns it into a text field. Moving it is by dragging, or for a keyboard
  // or for anyone who can't drag, with the task's menu (to another list) and Alt+Up/Down.
  let editing = $state(false);
  let draft = $state('');
  let caret = 0;
  let words = $state<HTMLElement>();
  let textButton = $state<HTMLElement>();

  // An edit as it will be saved, shown from Enter till the saved task comes back - else the
  // old text shows for a moment in between
  let saved = $state<Pick<Task, 'text' | 'deadline'> | null>(null);
  const shown = $derived(saved ?? task);
  $effect.pre(() => {
    void task;
    saved = null;
  });


  function startEdit(e: MouseEvent) {
    // The caret goes where the click landed, as in any text field
    caret = (words && clickOffset(e, words)) ?? shown.text.length;
    draft = shown.text;
    editing = true;
  }

  function focusInput(node: HTMLTextAreaElement) {
    fitHeight(node);
    node.focus();
    node.setSelectionRange(caret, caret);
  }

  /**
   * The field grows with its lines, so it wraps just as the text did and the row keeps its
   * height. CSS does it where it can (field-sizing) - scrollHeight is rounded to a pixel.
   */
  const sizedByCss = CSS.supports('field-sizing', 'content');
  function fitHeight(node: HTMLTextAreaElement) {
    if (sizedByCss) return;
    node.style.height = '0';
    node.style.height = `${node.scrollHeight}px`;
  }

  // A task is one line of text: Enter saves, and line breaks pasted in become spaces
  function typed(e: Event) {
    const field = e.target as HTMLTextAreaElement;
    const type = (e as InputEvent).inputType;
    if (type === 'insertLineBreak' || type === 'insertParagraph') {
      // A phone keyboard's Enter that the keydown below didn't catch
      draft = field.value.replace(/\n/g, '');
      saveEdit();
      return;
    }
    if (field.value.includes('\n')) {
      const at = field.selectionStart;
      draft = field.value = field.value.replace(/\r?\n/g, ' ');
      field.setSelectionRange(at, at);
    }
    fitHeight(field);
  }

  async function saveEdit() {
    if (!editing) return;
    editing = false;
    const text = draft.trim();
    if (!text || text === task.text) return;
    saved = { text, deadline: derive(text, new Date(), task.dismissedPhrases).deadline };
    try {
      await track([task.id], () => editText(task.id, text));
    } catch (e) {
      saved = null;
      throw e;
    }
  }

  function cancelEdit() {
    draft = task.text;
    editing = false;
  }

  // The menu button keeps the text field focused, so on touch screens it doesn't
  // vanish (along with the field) before the tap lands.
  const keepFocus = (e: PointerEvent) => e.preventDefault();

  // Ticking a task off: the circle pops and the text is struck through, then the row glides
  // down to the tasks done today (see done-motion.ts)
  let ticking = $state(false);

  async function complete(e: MouseEvent) {
    if (ticking) return;
    ticking = true;
    navigator.vibrate?.(10);
    celebrate(e.currentTarget as Element, task.colour);
    if (!reduceMotion()) await new Promise((r) => setTimeout(r, 380));
    clock.now = new Date(); // so a task done just after the day turns over shows as today's
    try {
      await track([task.id], () => completeTask(task.id));
    } catch (e) {
      ticking = false; // not on success: the row would lose its line as it glides away
      throw e;
    }
  }

  async function removeDeadline() {
    closeMenu();
    await track([task.id], () => dismissDeadline(task.id));
  }

  async function remove() {
    closeMenu();
    await track([task.id], () => deleteTask(task.id));
  }

  let menu = $state<HTMLElement>();
  let menuButton = $state<HTMLElement>();
  let menuOpen = $state(false);

  // The task's menu: dropping a deadline that was read wrongly, deleting it, and moving it

  /** The menu sits in the top layer, so the list's edge can't cut it off: put it by its button. */
  function placeMenu() {
    if (!menu || !menuButton) return;
    const button = menuButton.getBoundingClientRect();
    const below = innerHeight - button.bottom >= menu.offsetHeight + 8;
    menu.style.top = `${below ? button.bottom + 4 : button.top - menu.offsetHeight - 4}px`;
    menu.style.left = `${Math.max(8, button.right - menu.offsetWidth)}px`;
  }

  // The browser shows the menu before telling the page, so it stays hidden till it's placed:
  // else it shows for a moment wherever it last was
  function beforeToggle(e: ToggleEvent) {
    if (e.newState === 'open' && menu) menu.style.visibility = 'hidden';
  }

  function toggled(e: ToggleEvent) {
    menuOpen = e.newState === 'open';
    moving = false;
    if (!menuOpen) return;
    placeMenu();
    if (menu) menu.style.visibility = '';
    menu?.querySelector<HTMLElement>('button')?.focus();
  }

  // "Move to" opens the other lists below it, in the same menu - a menu out to the side
  // wouldn't fit on a phone
  let moving = $state(false);

  async function showMoves(on: boolean) {
    moving = on;
    await tick();
    placeMenu(); // it changes height, which moves it when it opens above its button
    menu?.querySelector<HTMLElement>(on ? '.bucket' : '.sub')?.focus();
  }

  // It follows its button as the page or a list scrolls, or a phone's keyboard goes away
  $effect(() => {
    if (!menuOpen) return;
    const options = { capture: true, passive: true };
    addEventListener('scroll', placeMenu, options);
    addEventListener('resize', placeMenu, options);
    return () => {
      removeEventListener('scroll', placeMenu, options);
      removeEventListener('resize', placeMenu, options);
    };
  });

  /** Up and down arrows step through the menu, and right and left open and close "Move to", as in the system's menus. */
  function menuKeys(e: KeyboardEvent) {
    if (e.key === 'ArrowRight' && !moving && (e.target as Element).matches('.sub')) return showMoves(true);
    if (e.key === 'ArrowLeft' && moving) return showMoves(false);
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...menu!.querySelectorAll<HTMLButtonElement>('button')];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  }

  function closeMenu() {
    if (menu?.matches(':popover-open')) menu.hidePopover();
  }

  async function moveTo(bucket: Bucket) {
    closeMenu();
    await trackMove(task.id, bucket, () => moveTask(task.id, bucket, null));
  }

  /** Alt+Up and Alt+Down move a task with focus up or down its list, and it keeps focus. */
  async function shiftKeys(e: KeyboardEvent) {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || editing) return;
    e.preventDefault();
    const by = e.key === 'ArrowUp' ? -1 : 1;
    if (by < 0 ? first : last) return;
    const had = document.activeElement as HTMLElement | null;
    await trackMove(task.id, task.bucket, () => shiftTask(task.id, by));
    await tick();
    (had?.isConnected ? had : textButton)?.focus();
  }
</script>


<li
  data-task-id={task.id}
  use:dragTask={{ id: task.id }}
  use:swipeToDelete={remove}
  onkeydown={shiftKeys}
  class:dragging={drag.id !== null}
  class:menu-open={menuOpen}
  class:ticking
  in:undoneGlides.in={{ key: task.id }}
  out:doneGlides.out={{ key: task.id }}
>
  <!-- Under the row, shown as it's swiped away on a touch screen -->
  <span class="swipe-strip" aria-hidden="true"><Icon svg={ui.trash} size={16} />delete</span>

  <div class="row">
    <!-- The task's icon doubles as its checkbox: hovering shows a tick, clicking completes -->
    <button
      class="icon"
      style:--circle={task.colour}
      aria-label="Mark done"
      onclick={complete}
    >
      <span class="task-glyph">{task.icon ?? PLAIN_ICON}</span>
      <span class="done-glyph"><Icon svg={ui.check} size={14} /></span>
    </button>

    <!-- The text, and under it how far off its deadline is. Outside the text, so it stays while
         the text is edited. -->
    <div class="body" class:has-due={shown.deadline !== null}>
      {#if editing}
        <textarea
          class="edit"
          rows="1"
          bind:value={draft}
          use:focusInput
          aria-label="Task"
          enterkeyhint="done"
          oninput={typed}
          onkeydown={(e) => {
            if (e.key === 'Enter' && !e.isComposing) {
              e.preventDefault();
              saveEdit();
            }
            if (e.key === 'Escape') cancelEdit();
          }}
          onblur={saveEdit}
        ></textarea>
      {:else}
        <button
          class="text"
          aria-label="Edit {shown.text}"
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
          bind:this={textButton}
          onclick={startEdit}
        >
          <span class="words" bind:this={words}>{shown.text}</span>
        </button>
      {/if}
      {#if shown.deadline}
        <span
          class="due"
          class:overdue={daysUntil(shown.deadline.date, clock.now) < 0}
          style:--heat={deadlineHeat(shown.deadline.date, clock.now)}
          >{describeDeadline(shown.deadline.date, clock.now)} · {deadlineDate(shown.deadline.date, clock.now)}</span
        >
      {/if}
    </div>

    <!-- The menu button, at the right. Its room is kept while it's hidden, so text doesn't
         rewrap on hover. -->
    <span class="end">
      <span class="actions">
        <button
          aria-label="Task menu"
          title="Task menu"
          bind:this={menuButton}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          popovertarget="menu-{task.id}"
          onpointerdown={keepFocus}
        >
          <Icon svg={ui.more} size={16} />
        </button>
        <div
          id="menu-{task.id}"
          class="menu"
          role="menu"
          tabindex="-1"
          popover="auto"
          bind:this={menu}
          onbeforetoggle={beforeToggle}
          ontoggle={toggled}
          onkeydown={menuKeys}
        >
          {#if shown.deadline}
            <button role="menuitem" class="with-icon" onclick={removeDeadline}>
              <span class="item-icon"><Icon svg={ui.calendarX} size={14} /></span>Remove deadline
            </button>
          {/if}
          <button role="menuitem" class="with-icon" onclick={remove}>
            <span class="item-icon"><Icon svg={ui.x} size={14} /></span>Delete
          </button>
          <hr />
          <!-- Dragging is the usual way to move a task, so the lists are a step further in -->
          <button role="menuitem" class="sub" aria-expanded={moving} onclick={() => showMoves(!moving)}>
            <span class="with-icon"><span class="item-icon"><Icon svg={ui.move} size={14} /></span>Move to</span
            ><span class="caret" class:open={moving}><Icon svg={ui.caretRight} size={10} /></span>
          </button>
          {#if moving}
            <div class="buckets" role="group" aria-label="Move to">
              {#each BUCKETS.filter((b) => b !== task.bucket) as bucket (bucket)}
                <button role="menuitem" class="bucket" aria-label="Move to {BUCKET_LABELS[bucket]}" onclick={() => moveTo(bucket)}
                  ><BucketName {bucket} aligned /></button
                >
              {/each}
            </div>
          {/if}
        </div>
      </span>
    </span>
  </div>
</li>

<style>
  /* Pressing and dragging picks a task up, so don't let it select text or show a menu.
     Sideways moves are left to the page's code, for swiping a task away (swipe-delete.ts). */
  li {
    position: relative;
    -webkit-touch-callout: none;
    user-select: none;
    touch-action: pan-y pinch-zoom;
  }

  /* Deep red, with the word at the right, where the row uncovers it first */
  .swipe-strip {
    position: absolute;
    inset: 0;
    display: none;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
    padding: 0 16px;
    background: color-mix(in srgb, var(--due-soon) 85%, black);
    color: #ffffff;
    font-family: var(--font-title);
    font-variation-settings: var(--title-opsz);
    font-size: 0.95rem;
    font-weight: 500;
    opacity: 0.75;
    transition: opacity 150ms;
  }

  li:global(.swiping) .swipe-strip {
    display: flex;
  }

  /* Far enough that letting go deletes it */
  li:global(.armed) .swipe-strip {
    opacity: 1;
  }

  /* The row covers the strip till it slides */
  li:global(.swiping) .row {
    background: var(--surface);
  }

  /* Thin dividers (app.css) */
  li:not(:first-child) {
    border-top: 1px solid var(--hairline);
  }

  /* Lined up at the top, so a task that wraps has its circle by the first line. The text's
     padding centres a single line in the 46px row (min-height), and the circle is centred
     on that line, so one line looks as if it were centred too. */
  .row {
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: 10px;
    min-height: 46px;
    padding: 0 12px;
  }

  /* A circle tinted with the task's fluoro colour. On hover
     the emoji turns into a tick. */
  .icon {
    flex: none;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    /* Centred on the first line's lowercase letters: (46px - 24px) / 2, and 1.5px lower,
       as the middle of Inter's x-height sits below the middle of the line */
    margin-top: 12.5px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: color-mix(in srgb, var(--circle) var(--circle-tint), var(--tint-base));
    color: var(--muted);
    font-size: 13px;
    line-height: 1;
    cursor: pointer;
  }

  .task-glyph {
    display: block;
  }

  .done-glyph {
    display: none;
  }

  /* Hovering or focusing the icon swaps the emoji for a tick. Hover only counts where there's
     a real mouse: phones keep the last-tapped spot "hovered", which left ticks showing. None
     of it applies while a task is being dragged (.dragging is on every row then), so the rows
     it passes over don't light up. */

  /* The keyboard's focus also greys the circle, in the focus tint (app.css) alone, as a tick
     on its colour could be a mouse's hover. The tick in ink, which shows on grey in both themes. */
  li:not(.dragging) .icon:focus-visible {
    background-color: transparent;
    color: var(--text);
  }

  li:not(.dragging) .icon:focus-visible .task-glyph {
    display: none;
  }

  li:not(.dragging) .icon:focus-visible .done-glyph {
    display: contents;
  }

  @media (hover: hover) {
    li:not(.dragging) .icon:hover {
      color: var(--on-tint);
    }

    li:not(.dragging) .icon:hover .task-glyph {
      display: none;
    }

    li:not(.dragging) .icon:hover .done-glyph {
      display: contents;
    }
  }

  /* Ticking off: the tick shows in a circle that pops, and a line draws through the text */
  /* Nothing else to do with it in the moment before it goes */
  li.ticking {
    pointer-events: none;
  }

  li.ticking .icon {
    color: var(--on-tint);
    animation: pop 300ms cubic-bezier(0.3, 1.6, 0.5, 1);
  }

  li.ticking .task-glyph {
    display: none;
  }

  li.ticking .done-glyph {
    display: contents;
  }

  @keyframes pop {
    40% {
      transform: scale(1.25);
    }
  }

  .words {
    background: linear-gradient(currentColor, currentColor) no-repeat 0 55% / 0 1.5px;
    box-decoration-break: clone;
    -webkit-box-decoration-break: clone;
    transition:
      background-size 300ms ease-out,
      color 300ms;
  }

  li.ticking .words {
    background-size: 100% 1.5px;
    color: var(--ink-done);
  }

  @media (prefers-reduced-motion: reduce) {
    li.ticking .icon {
      animation: none;
    }

    .words {
      transition: none;
    }
  }

  /* At least 11px above and below; more for a short line, so it is centred in 46px. For the
     focus tint (app.css), 3px of that is margin, so the tint stays off the dividers, and there
     is a little room at the sides, taken back by the margin, so the words stay where they are. */
  .text {
    flex: 1;
    min-width: 0;
    margin: 3px -4px;
    padding: calc(max(11px, (46px - 1.4em) / 2) - 3px) 4px;
    border: none;
    background: none;
    text-align: left;
    line-height: 1.4;
    overflow-wrap: anywhere;
    cursor: text;
  }

  /* A deadline: on a line of its own under the text, which gives up its bottom room for it.
     Shades from green with plenty of time, through yellow, to red when it's due: --heat
     (0 → 1) runs green → yellow over its first half and yellow → red over its second.
     Overdue is a step deeper than due today: darker on white, lighter on the dark lists. */
  .body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .has-due .text,
  .has-due .edit {
    margin-bottom: 0;
    padding-bottom: 5px;
  }

  .due {
    /* In srgb: oklch takes green and yellow through olive, which looked muddy */
    --ink: color-mix(
      in srgb,
      var(--due-soon-ink) clamp(0%, (var(--heat) * 2 - 1) * 100%, 100%),
      color-mix(
        in srgb,
        var(--due-near-ink) clamp(0%, var(--heat) * 200%, 100%),
        var(--due-later-ink)
      )
    );
    padding-bottom: 11px;
    color: var(--ink);
    font-size: 0.8em;
    font-weight: 600;
    line-height: 1.4;
  }

  /* Mixed in srgb: in oklch the red turns towards the text's blue-grey, purple */
  .due.overdue {
    color: color-mix(in srgb, var(--due-soon-ink) 75%, var(--text));
  }

  /* Sits exactly where the text was and wraps the same way (see .text), so clicking in
     feels like editing in place */
  .edit {
    flex: 1;
    min-width: 0;
    margin: 3px -4px; /* as .text, so the words don't move */
    padding: calc(max(11px, (46px - 1.4em) / 2) - 3px) 4px;
    border: none;
    background: none;
    font: inherit;
    color: inherit;
    line-height: 1.4;
    overflow-wrap: anywhere;
    overflow: hidden;
    resize: none;
    field-sizing: content;
    caret-color: var(--accent);
    outline: none;
  }

  /* At the top right, level with the first line, as the circle is at the left */
  .end {
    flex: none;
    margin-top: 12.5px; /* as .icon: the 24px button centred on the first line */
    display: grid;
    align-items: center;
    justify-items: end;
  }

  .end > * {
    grid-area: 1 / 1;
  }

  /* The menu button, shown on hover (or while the task is open on touch screens) */
  .actions {
    display: flex;
    visibility: hidden;
  }

  li:not(.dragging):hover .actions,
  li:not(.dragging):focus-within .actions,
  li.menu-open .actions {
    visibility: visible;
  }

  .actions > button {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border-radius: var(--radius);
    border: none;
    background: none;
    color: var(--muted);
    cursor: pointer;
  }

  .actions > button:hover {
    color: var(--accent);
  }

  /* Placed by placeMenu, below its button or, near the bottom of the window, above it */
  .menu {
    /* Even while .actions is hidden: as focus leaves the menu button for the menu, the row
       briefly has none, and a hidden menu couldn't take it */
    visibility: visible;
    position: fixed;
    inset: auto;
    margin: 0;
    padding: 4px;
    border: none;
    border-radius: var(--radius-float);
    background: var(--surface);
    color: var(--text);
    /* As the header's panels (app.css): the lists' faint edge and a soft shadow */
    box-shadow:
      inset 0 0 0 1px var(--glow-ring),
      0 4px 16px rgb(0 0 0 / 0.08);
  }

  .menu button {
    display: block;
    width: 100%;
    padding: 6px 10px;
    border: none;
    border-radius: calc(var(--radius-float) - 4px); /* inside the menu's corner and padding */
    background: none;
    color: inherit;
    font-size: 0.9rem;
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
  }

  /* The same tint as the keyboard's focus (app.css) */
  .menu button:hover:not(:disabled) {
    background: var(--tint-focus);
  }

  /* Its arrow at the end, muted, turned down while the lists show */
  /* An icon before the words, muted, as on the header's menu (AppMenu) */
  .menu .with-icon {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .item-icon {
    display: inline-grid;
    color: var(--muted);
  }

  .menu .sub {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }

  .caret {
    display: inline-grid;
    color: var(--muted);
    transition: transform 150ms;
  }

  .caret.open {
    transform: rotate(90deg);
  }

  @media (prefers-reduced-motion: reduce) {
    .caret {
      transition: none;
    }
  }

  /* At the right, under the arrow that opened them. The names share one column, as wide as
     the longest, so they line up with their icons over each other (BucketName, aligned); each
     row still spans the menu, for its highlight. */
  .buckets {
    display: grid;
    grid-template-columns: 1fr auto;
  }

  .menu .bucket {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: subgrid;
  }

  .bucket > :global(.name) {
    grid-column: 2;
  }

  .menu hr {
    margin: 4px 6px;
    border: none;
    border-top: 1px solid var(--hairline);
  }
</style>
