import { generateKeyBetween } from 'fractional-indexing';
import { DRIVE_AVAILABLE } from '../config';
import type { Database } from '../db';
import type { Task } from '../types';
import { derive } from './tasks';

// Shown on a first visit, to show off deadlines, icons and dragging. Fixed ids and
// timestamps, so the copies two new devices add merge into one, and anything the user does
// to them wins. All in Today, so phones show them without switching tabs. Icons and colours
// are picked by hand: hues far apart, each far from its icon's own colours.
const DEMO_AT = '2000-01-01T00:00:00.000Z';
const DEMO_TASKS: { text: string; icon: string; colour: string }[] = [
  { text: 'Drag me to another list', icon: '👉', colour: 'hsl(260 100% 60%)' },
  // Builds without Google Drive (e.g. self-hosted) sync with WebDAV only
  {
    text: DRIVE_AVAILABLE ? 'Sync me with Google Drive' : 'Sync me with WebDAV',
    icon: '🔄',
    colour: 'hsl(50 100% 52%)',
  },
  { text: 'Add some tasks today', icon: '📝', colour: 'hsl(310 100% 60%)' },
  { text: 'Repot plants by end of next month', icon: '🪴', colour: 'hsl(205 100% 55%)' },
];
const demoId = (i: number) => `00000000000000000000DEM${String(i + 1).padStart(3, '0')}`;
const DEMOS = new Map(DEMO_TASKS.map((demo, i) => [demoId(i), demo]));

export function isDemoTask(t: Task): boolean {
  return DEMOS.has(t.id);
}

/** A demo task the user hasn't retyped: moving or completing it is still just trying it out. */
export function isUneditedDemo(t: Task): boolean {
  return unedited(t) !== undefined;
}

/** A demo task's hand-picked icon and colour, until its text is edited. */
export function unedited(t: Task): { icon: string; colour: string } | undefined {
  const demo = DEMOS.get(t.id);
  return demo?.text === t.text ? demo : undefined;
}

/**
 * Once per device, on a first visit (no tasks, sync not connected). Deadlines are read
 * from today, and again on every open (see refreshDemoDeadlines). Handed its database, as
 * the app may show another by the time it runs (see accounts.svelte.ts).
 */
export async function addDemoTasks(db: Database, now = new Date()) {
  await db.transaction('rw', db.tasks, db.settings, async () => {
    if (await db.settings.get('demo')) return;
    await db.settings.put({ key: 'demo', value: '1' });
    const syncing = (await db.settings.bulkGet(['drive', 'webdav'])).some(Boolean);
    if ((await db.tasks.count()) > 0 || syncing) return;

    let position: string | null = null;
    for (const [i, { text, icon, colour }] of DEMO_TASKS.entries()) {
      position = generateKeyBetween(position, null);
      const fields = {
        text,
        bucket: 'today' as const,
        position,
        sorted: false,
        completedAt: null,
        deletedAt: null,
        aiNote: '',
        dismissedPhrases: [],
        ...derive(text, now),
        icon,
        colour,
      };
      await db.tasks.add({
        id: demoId(i),
        createdAt: DEMO_AT,
        bucketHistory: [{ bucket: 'today', at: DEMO_AT }],
        fieldUpdatedAt: Object.fromEntries(Object.keys(fields).map((k) => [k, DEMO_AT])),
        ...fields,
      });
    }
  });
}

/**
 * On every open, reads each demo deadline from today again, so a demo left alone doesn't
 * run days overdue. Only while the demo is still untouched: its text, and a deadline the user
 * hasn't removed (that would stamp it with the time). Done or deleted demos are left as
 * they are. Keeps the demo's own timestamp, so any real change on another device wins.
 */
export async function refreshDemoDeadlines(db: Database, now = new Date()) {
  await db.transaction('rw', db.tasks, async () => {
    for (const task of await db.tasks.bulkGet([...DEMOS.keys()])) {
      if (!task || !isUneditedDemo(task) || task.completedAt || task.deletedAt) continue;
      if (task.fieldUpdatedAt.deadline !== DEMO_AT) continue;
      const { deadline } = derive(task.text, now, task.dismissedPhrases);
      if (JSON.stringify(deadline) !== JSON.stringify(task.deadline)) await db.tasks.update(task.id, { deadline });
    }
  });
}
