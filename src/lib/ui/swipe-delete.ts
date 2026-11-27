import { reduceMotion } from './done-motion';
import { drag } from './state.svelte';

// Swiping a task to the left on a touch screen deletes it. The row slides with the finger
// over a red strip that says delete. Let go past PAST of the row's width, or flick it, and
// the row slides off and the task goes - undo brings it back. Anything less springs back.
// It shares the row with dragging (drag-and-drop.ts): holding still first picks the task up,
// and moving up or down first scrolls.

const SLOP = 8; // as drag-and-drop.ts: moving further than this decides what the touch is
const SIDEWAYS = 1.5; // how much more sideways than up or down a move must be to swipe
const PAST = 0.4; // of the row's width
const FLICK = -0.6; // px a millisecond: a quick flick deletes from a shorter swipe
const FLICK_MIN = 40; // px, so a short twitch doesn't
const SLIDE_MS = 180;

/** `ondelete` deletes the task, once the row has slid off. */
export function swipeToDelete(node: HTMLElement, ondelete: () => Promise<unknown>) {
  let remove = ondelete;
  let tracking = false; // a touch that can still become a swipe
  let swiping = false;
  let armed = false; // far enough that letting go deletes
  let startX = 0;
  let startY = 0;
  let dx = 0;
  let lastX = 0;
  let lastT = 0;
  let speed = 0; // px a millisecond, negative to the left

  const row = () => node.querySelector<HTMLElement>('.row')!;
  const past = () => -dx >= node.offsetWidth * PAST;

  function slide(to: string, ms: number) {
    const style = row().style;
    style.transition = ms && !reduceMotion() ? `translate ${ms}ms ease-out` : '';
    style.translate = to;
  }

  function onTouchStart(e: TouchEvent) {
    // Not in the text field while editing (that's for the caret), nor on the menu button
    const on = e.target as Element;
    tracking = e.touches.length === 1 && !drag.id && !on.closest('textarea, .actions');
    if (!tracking) return;
    swiping = armed = false;
    dx = speed = 0;
    startX = lastX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    lastT = e.timeStamp;
  }

  function onTouchMove(e: TouchEvent) {
    if (!tracking) return;
    if (drag.id) return end(); // held still and picked up: a drag
    const t = e.touches[0];
    const x = t.clientX - startX;
    const y = t.clientY - startY;
    if (!swiping) {
      if (Math.hypot(x, y) <= SLOP) return;
      // Anything but a clear move to the left is a scroll
      if (x >= 0 || -x < Math.abs(y) * SIDEWAYS) return end();
      swiping = true;
      node.classList.add('swiping');
    }
    e.preventDefault(); // the page doesn't scroll as the row slides
    if (e.timeStamp > lastT) speed = (t.clientX - lastX) / (e.timeStamp - lastT);
    lastX = t.clientX;
    lastT = e.timeStamp;
    dx = Math.min(0, x);
    slide(`${dx}px`, 0);
    if (past() !== armed) {
      armed = !armed;
      node.classList.toggle('armed', armed);
      if (armed) navigator.vibrate?.(10);
    }
  }

  async function onTouchEnd(e: TouchEvent) {
    if (!swiping) return end();
    e.preventDefault(); // no click afterwards, so the task doesn't open or get ticked
    const flicked = speed <= FLICK && -dx >= FLICK_MIN;
    end();
    if (!past() && !flicked) return springBack();
    node.classList.add('swiped'); // closes its gap as it goes (see done-motion.ts)
    slide('-100%', SLIDE_MS);
    await new Promise((r) => setTimeout(r, reduceMotion() ? 0 : SLIDE_MS));
    try {
      await remove();
    } catch (err) {
      node.classList.remove('swiped');
      springBack();
      throw err;
    }
  }

  /** The strip stays under the row till it's back in place. */
  function springBack() {
    slide('0px', SLIDE_MS);
    node.classList.remove('armed');
    setTimeout(() => swiping || node.classList.remove('swiping'), reduceMotion() ? 0 : SLIDE_MS);
  }

  function end() {
    tracking = swiping = false;
  }

  function onTouchCancel() {
    if (swiping) springBack();
    end();
  }

  node.addEventListener('touchstart', onTouchStart, { passive: true });
  node.addEventListener('touchmove', onTouchMove, { passive: false });
  node.addEventListener('touchend', onTouchEnd);
  node.addEventListener('touchcancel', onTouchCancel);
  return {
    update(next: () => Promise<unknown>) {
      remove = next;
    },
    destroy() {
      node.removeEventListener('touchstart', onTouchStart);
      node.removeEventListener('touchmove', onTouchMove);
      node.removeEventListener('touchend', onTouchEnd);
      node.removeEventListener('touchcancel', onTouchCancel);
    },
  };
}
