# Dumb Tasks spec

A simple local-first task list.

## Overview

### Design choices

- Static web app made with Svelte 5 and Vite
- PWA with a service worker - works offline and installs
- All data in IndexedDB in the browser
- Sync is optional - JSON files in the user's Google Drive or WebDAV server
- One device can hold several sync accounts - each has its own database and its own sync
- The sign-in Worker is the only server code
- A backup is the same JSON format exported and imported by hand
- A task is one line of text in one of four buckets: Today, Week, Month and Later
- Deadline, icon and circle colour are derived from the text

### File structure

```
index.html              page shell
src/
  main.ts               starts the app
  App.svelte            top-level component with the live queries
  app.css               global styles and theme colours
  components/           UI components (Svelte 5)
    sync-menu/          sections of the sync and backup menu
  lib/                  everything that is not a component, imported as $lib
    types.ts            data model
    db.ts               IndexedDB tables and versions
    accounts.svelte.ts  sync accounts on this device and the switch between them
    config.ts           build settings
    startup.ts          Android share target, app shortcuts and persistent storage
    tasks/              task operations, undo, deadlines, icons and colours
    sync/               sync engine, merge, backends, backup file
    ui/                 drag and drop, install, theme, shared UI state
worker/
  index.ts              sign-in Worker for Google Drive
public/                 icons, privacy page, headers, robots and sitemap
tests/                  same layout as src/
  lib/ components/      unit tests (npm test)
  worker/               sign-in Worker tests
  servers/              WebDAV sync against Apache and Nextcloud in Docker
  browser/              Playwright tests of the production build
  helpers/              fake servers, fake Google sign-in, test devices
scripts/                one-off tools (preview image, app icons, icon colour clashes)
docs/                   README images and the logo for Google's sign-in screen
Dockerfile, docker-compose.yml, docker/   self-hosted image (WebDAV only)
wrangler.jsonc          Cloudflare deploy
vite.config.ts          build, PWA and test projects
```

### Data flow

A change made on this device:

```
user adds, edits or moves a task
  |
  v
tasks/tasks.ts          writes the change to IndexedDB
  |
  +--> App.svelte       live query sees the change and redraws the list
  |
  +--> sync/engine.ts   writes this device's file to Drive or WebDAV
```

A change made on another device:

```
the other device's file in Drive or WebDAV
  |
  v
sync/engine.ts          reads the file through drive.ts or webdav.ts
  |
  v
sync/merge.ts           merges its tasks with the tasks on this device
  |
  v
IndexedDB               stores the merged tasks
  |
  v
App.svelte              live query sees the change and redraws the list
```

## Data

```
src/lib/types.ts     data model (Task, DataFile)
src/lib/db.ts        IndexedDB tables
src/lib/startup.ts   persistent storage request
```

### Storage

- One database for each sync account (see Accounts)
- `tasks` table - syncs
- `settings` table - does not sync. Holds device settings such as the sync account
- Persistent storage is requested on first run - Android can clear the data otherwise
- The lists show "Loading tasks..." until the first read and "Trying again..." after a failed try
- The app draws once the first read is in and the fonts are loaded - a reload then shows the
  page once as it will stay. The read gets 300 ms and the fonts 100 ms, so a first visit draws
  in the system font and does not wait for the download
- After a switch the tasks of the account before stay on screen for up to 300 ms until the next
  account is read. They cannot be clicked meanwhile
- A database that fails to open or does not answer is opened again. If it still fails a message with a Reload button shows in place of the lists - empty lists would look like lost tasks
- A hidden page does not read the tasks and reads them again when it shows - Chrome on Android can freeze a hidden page in the middle of a read and then every other tab waits for the database

### Task fields

| Field | Note |
| --- | --- |
| `bucket` | Later is stored as `icebox` |
| `fieldUpdatedAt` | One time for each field for the merge |
| `completedAt` | Kept for 90 days and then the task is removed like a deleted one |
| `aiNote`, `sorted`, `bucketHistory` | For the MCP connector |
| `memory` (in the data file) | For the MCP connector |

## Sync

```
src/lib/sync/engine.ts         pull, merge, push
src/lib/sync/merge.ts          merge for each field
src/lib/sync/device-files.ts   what both backends share
src/lib/sync/sync.svelte.ts    when to sync and the state for the sync menu
src/lib/sync/drive.ts          Google Drive backend
src/lib/sync/google-auth.ts    Google sign-in
src/lib/sync/webdav.ts         WebDAV backend
worker/index.ts                sign-in Worker
```

### Files

- One file for each device: `device-<id>.json`
- A device writes only its own file - no locking
- A device merges in the files that other devices changed
- Any one file can be lost without losing data

### Merge

- Last write wins for each field
- Device clock behind - the edit gets a time just after the one it replaces so it still wins
- Undo - writes a new edit so it syncs like any other change
- Backup restore - same merge and never deletes
- First sync - drops demo tasks that no file has
- While a first sync runs - the lists say "Loading tasks" and hide untouched demo tasks. Other
  tasks and the add row stay
- Unreadable file - skipped and the sync menu says so

### When sync runs

- App opens, gets focus or comes into view
- Device is back online
- Right after a task is added
- 3 s after other edits
- Every minute while the app is open

### Clean-up

- Device files with no change for 90 days - deleted and ignored
- Deleted and completed tasks - removed after 90 days
- Device away longer than 90 days - can bring removed tasks back. Telling them apart is not
  worth the risk of losing a task

### Backends

| | Google Drive | WebDAV |
| --- | --- | --- |
| Files are in | Hidden app folder (`drive.appdata`) | `dumb-tasks` folder on the server |
| Changed files found by | Changes API | ETag from one `PROPFIND` |
| Sign-in | Google popup and the sign-in Worker | Basic auth from the browser |
| Server setup | None | CORS for the app's origin |

Google Drive:

- A sync with nothing to do is one small request
- Old shared `dumb-tasks.json` - ignored and deleted
- An MCP connector needs the same OAuth client to see the folder

WebDAV:

- No proxy - it would see passwords and tasks

### Google sign-in

```
Google popup            gives a one-time code
  |
  v
worker/index.ts         exchanges the code for a refresh token
  |
  v
HttpOnly cookie         keeps the refresh token so people stay signed in
```

- Tasks never go through the Worker
- One cookie for each connection - every Google account on the device stays signed in. The
  cookie name ends in a random id that is kept in the settings of the account
- A connection made before a device could hold several accounts has no id and keeps the cookie
  with the old name
- A new connection always shows the Google account chooser (`select_account`)
- Sign in again - only the same account is accepted and nothing is written before that check
- Disconnect - forgets the cookie but does not revoke Google's access. Revoking signs out
  every device

## Accounts

```
src/lib/accounts.svelte.ts                        accounts on this device, the open account and the switch
src/lib/db.ts                                     database of the open account
src/lib/sync/sync.svelte.ts                       createSync(db) - the sync of one database
src/components/sync-menu/AccountSwitcher.svelte   account rows and the add row
src/components/sync-menu/SyncSection.svelte       the questions and the form of a new WebDAV account
```

One device can hold several accounts to sync with - Google accounts and WebDAV servers. The
use is a second account that is shared with another person. The app shows one account at a
time and tasks do not move between accounts.

### What an account is

- One IndexedDB database with its own tasks, sync connection, device id and colour version
- A device with no account has one database that is not connected
- The first account connects that database and takes the tasks in it
- A new device starts with the `dumb-tasks` database. An added account gets `dumb-tasks-<id>`
  and starts with no tasks
- The sync menu lists the accounts under "Connected accounts" once there is more than one
- The sync menu closes when another account opens - after a switch, an added account or a
  disconnect of one of several accounts
- The add row shows only when the open account is connected. It adds an account of the
  service whose option shows - Google sign-in opens from that click and WebDAV shows its form.
  The Manual option has no add row
- An account cannot be on the device twice
- The accounts with their labels and the account that was open last are in localStorage - the
  switcher draws without opening every database
- Demo tasks go in the `dumb-tasks` database only

### Code

- Sync code gets its database as an argument - a sync that is still running after a switch
  must not write into the next account
- Task code and undo read the database of the open account from one place - only the open
  account is edited
- Only the open account syncs - a switch already syncs the account it opens

### Switch

A switch does not reload the page.

```
sync of the old account   pushes edits that wait and stops
  |
  v
accounts.svelte.ts        waits for task writes under way and opens the new database
  |
  v
undo history              cleared - its steps belong to the old account
  |
  v
tasks/stored.svelte.ts    reads the tasks of the new database
  |
  v
sync of the new account   starts
```

- Each tab keeps its own open account in sessionStorage - a reload stays on it
- A new tab opens the account that was open last
- Tabs take turns to sync for each account, not for the whole device
- Account removed in another tab - this tab reloads into another account
- Text shared from another Android app goes to the account that was open last
- An account whose database cannot be read is not kept as the open account - a reload goes
  back to the account before it

### Disconnect

| Accounts on the device | Result |
| --- | --- |
| One | Sync stops and the tasks stay on the device |
| Several | The account goes from the device with its tasks and another account opens |

- The tasks stay in the account in both cases
- A Drive sign-in is forgotten

The steps of a disconnect from the sync menu:

```
Disconnect            the menu asks first, with what happens to the tasks
  |
yes                   the app syncs and the menu says so. Cancel stops here
  |
sync done             one account: sync stops
                      several accounts: the account goes from the device
```

- Several accounts and a change did not sync - the account stays and the menu says why. The
  disconnect would delete that change. "Force disconnect and delete changes" shows only there, for
  an account that can never sync again
- One account and a change did not sync - the disconnect goes on because the tasks stay on the
  device

### Connect with tasks from another account

The tasks of the only account stay on the device after a disconnect. The app asks before a
connect takes them to a different account.

- The settings table keeps the account the tasks synced with last (`last-account`)
- Untouched demo tasks and deleted tasks do not count as tasks
- A device that never synced is not asked - its tasks go to the account
- The same account again is not asked

| Choice | Result |
| --- | --- |
| Merge | The tasks on the device are added to the account |
| Discard | The tasks are removed from the device and the tasks of the account show |
| Cancel | Nothing changes. A Drive sign-in is forgotten again |

Discard removes the rows and does not mark the tasks as deleted - a deleted task would sync
and delete the same task in the account.

## Versioning

```
src/lib/sync/data-file.ts   schemaVersion and upgrade steps
src/lib/db.ts               Dexie versions
```

Installed apps can run an old version for some time so every change to a stored format needs
an upgrade.

### Rules

- Change to the shape of the data file or a task - increase `schemaVersion` and add an upgrade
  step
- New optional field - also a `schemaVersion` change because an older app drops fields it
  does not know
- Change to the local database - new Dexie version with `.upgrade()`
- Never roll a deploy back past a version change - fix forward

### Old and new versions together

| Case | Result |
| --- | --- |
| Older app, newer file | Skips the file but syncs the others and asks for a reload |
| Newer app, older file | Upgrades the file |
| Older tab, newer tab upgrades the database | Older tab reloads |

## Deadlines

```
src/lib/tasks/deadline.ts       parser, wording and colour band
src/components/TaskRow.svelte   the deadline line and its colours
```

### Parsing

- Parser: chrono-node (English only)
- Fixed to a date when the task is added or edited - parsing again each day would make
  "by friday" move forward forever
- Day and month order: from the device locale. Only en-US and en-PH put the month first
- Removed date - kept as a dismissed phrase so an edit does not bring it back

### What counts as a date

A missed deadline is better than a made-up one.

| Text | Deadline | Reason |
| --- | --- | --- |
| "by", "due", "on the 14th", weekdays and full dates | Yes | Clear date words |
| "read 1984", "call May" | No | Not clear |
| "by 12th" | Yes | Ordinal after a trigger word |
| "3d printing" | No | Length with no trigger word |

### Deadline line

A line under the task text says how far off the deadline is, then its date as exactly as that
distance needs. The count comes first so the soonest is plain without knowing today's weekday.

| How far | Line |
| --- | --- |
| Today, 1 day | `Today`, `Tomorrow` |
| Under a week | `4 days · Thursday` - the weekday alone cannot be the wrong one |
| Under four weeks | `8 days · Fri 11 Dec` |
| Further | `32 days · 31 Dec`, with the year past 300 days |
| Overdue | `2 days overdue · Thursday` - the same rules going back |

- No "this" or "next" Friday - people read them differently
- Dates in the device language's order

The colour marks only what needs attention, in four steps that change where the wording does.

| Time left | Colour |
| --- | --- |
| A week or more | Grey, like other small print |
| 2 to 6 days | Amber |
| Today and tomorrow | Red |
| Overdue | A deeper red - darker on light lists, lighter on dark ones |

## Icons

```
src/lib/tasks/guess-icon.ts         guessIcon and the keyword table
src/lib/tasks/circle-colours.ts     fallback emoji and circle colours
src/lib/tasks/recolour.ts           COLOURS_VERSION
tests/lib/tasks/icon-examples.ts    example tasks with thresholds
scripts/measure-icon-clashes.js     finds hues an emoji disappears on
```

### Matching

`guessIcon` picks one of 49 emoji from a keyword table. An unclear match gets ⭐ because a
wrong icon is worse than none.

| Rule | Example |
| --- | --- |
| Strong keywords say what the task is about | "dentist" |
| Weak keywords (verbs, words with other meanings) count only when nothing strong matches | "buy", "garage" |
| Between equals the later word wins | "email Sarah about the invoice" → 🧾 |
| Phrases before single words | "oil change" → 🚗 |
| Some first words are read as verbs | "book flights" |
| Typing slips in words of 6 or more letters count when nothing else matches | Letter missing, added or swapped |
| A changed letter is not a slip | "change" is not "charge" |

### Maintenance

- `icon-examples.ts` must stay at 90% or more right and 3% or less wrong
- Wrong guess found - add the task to `icon-examples.ts`
- An icon is guessed again only when the task text changes
- New rules for existing tasks - increase `COLOURS_VERSION`

### Circle colours

- Random and stored on the task
- Change only with the icon - a new icon is easy to spot
- New task - hue at least 60° from the task next to it
- Plain orange and red are not used - they look dull beside the rest
- Hues an emoji would disappear on are not used

## Header

```
src/components/UndoButton.svelte   undo, and the keyboard shortcuts for undo and redo
src/components/SyncMenu.svelte     sync status and the sync and backup panel
src/components/AppMenu.svelte      theme, redo, done history and install app
```

The same on phones and computers - only undo and sync stay in view and the rest is in the app
menu.

- Undo - deleting or ticking off a task is one tap and does not ask first
- Sync - its icon shows when sync runs and when it needs attention
- Redo - in the app menu only while there is something to redo, just after an undo
- One panel open at a time

## Done tasks

```
src/components/DoneRow.svelte   a done task, ticked again to undo
src/lib/ui/done-motion.ts       glide between a list and its done rows
src/lib/ui/celebrate.ts         burst on a tick, in the task's colour
src/components/DoneDays.svelte  done history: a month calendar and the tasks of a day or month
src/lib/tasks/done-days.ts      groups done tasks by day, lays out months, names days
src/lib/ui/done-view.svelte.ts  opens and closes the done history at #done
```

- A task done today stays at the bottom of its own list, struck through, newest first
- The day starts at 4am - a task done just after midnight stays with the evening's
- A done task goes back to its old place when ticked again - its position does not change
- Done rows cannot be dragged or edited - a tap on one undoes it, and the x deletes it
- The "done today" line opens and closes the done rows in every list. Open by default, and
  the choice is kept on the device
- Done rows closed - a ticked task fades out in place
- Ticking off - the circle pops with a burst and a line draws through the text, then the row
  glides down
- Burst - one of ripple, rays, dots, plus signs, diamonds or ticks, picked at random
- Done rows have light grey text and their circle keeps a faded trace of its colour - less in
  light mode, where colour shows more on white
- Reduced motion turns off the pop, the burst and the glide

### Done history

- One view for every list - which list a task was in stops mattering once the day is over
- Opens from the app menu and from "see history" on the "done today" line
- Has its own address, so the system back button steps back through it and does not leave
  the app

| Address | Shows |
| --- | --- |
| `#done` | Today |
| `#done/2026-11-17` | A picked day |
| `#done/2026-11` | A whole month |

- Moving off today adds one step to the browser history, and later picks replace it - back
  goes to today, then to the lists, not through every day tapped
- The calendar is one Tab stop. Arrow keys move a day or a week, across months, as in a date
  picker
- The app's name at the top goes back to the lists, as on most sites
- A month calendar, Monday first, with the tasks of the picked day below it. Opens on today
- The month's name is a pill that lists every task done that month, with their total in the
  line under the calendar. It is raised like a switch's chosen option while the month shows
- "back to today" on the title line, only while something other than today shows
- Over the list - "3 tasks done on Tue 17 Nov", with the number in green (or plain for 0)
  and the words between in grey, so the eye goes to the number and the day
- Arrows step through the months that hold kept days. Days before what is kept, or still to
  come, are blank

| Done that day | Square |
| --- | --- |
| 0 | Grey |
| 1 to 4 | A green for each count, stronger for more |
| 5 or more | The strongest green - a good day's worth, reachable on a normal day |

- Shade is by lightness, not hue, and each square prints its count - it reads with colour
  blindness
- Dark mode - the top step is the most vivid green, not the palest - pale reads as weak on a
  dark page
- Today - a dot in the corner of its square
- The picked day - a ring just inside the square, and a thinner one for a day pointed at
- The dot and rings are in the square's own ink - dark on the paler greens and light on the
  strongest, the other way round in dark mode
- Shows what is kept - done tasks are removed after 90 days (see Clean-up)

## Drag, swipe and the task menu

```
src/lib/ui/drag-and-drop.ts     press to drop
src/lib/ui/swipe-delete.ts      swipe a task to the left to delete it
src/components/TaskRow.svelte   the task menu
```

- Custom code for mouse and touch - the browser's drag and drop is unreliable on touch and
  cannot move the rows
- Phones - a task dropped on a tab goes to the end of that list
- Without dragging - the task menu moves a task to another list and Alt+Up or Alt+Down moves it
  up or down its list
- One gesture for each touch, decided by how it starts:

| Touch | Result |
| --- | --- |
| Holds still for 200 ms | Picks the task up to drag |
| Moves up or down first | Scrolls the page |
| Moves left first | Swipes - past 40% of the row or a quick flick deletes, less springs back |

## Install and platforms

```
src/lib/ui/install.svelte.ts   install pill
src/lib/startup.ts             Android share target and app shortcuts
```

### Hosting

| Where | Setup | Sync |
| --- | --- | --- |
| dumbtasks.app | Cloudflare Workers with static files and the sign-in Worker | Google Drive and WebDAV |
| Self-hosted with Docker | Static files behind nginx | WebDAV only |
| Self-hosted on Cloudflare | Same as dumbtasks.app with a separate Google client | Google Drive and WebDAV |

### Install pill

| Browser | Result |
| --- | --- |
| Chrome and Edge | Opens the install prompt |
| Firefox on a computer | No pill - it cannot install web apps |
| Others | Opens the app menu at the install steps |

On Android the installed app is a share target for text from other apps.

A long press on the app icon shows a shortcut for each list - "Add to Today" opens `/?add=today`,
which opens that list with its add row in focus. A home screen widget needs a native app - the
web app manifest has widgets only on Windows.

## Plans

### Goals for later

- MCP connector so an AI client can read and sort the tasks
- Play Store with a TWA wrapper

### Non-goals

- Groups, tags, priorities or more fields on a task
- Automatic moves between buckets
- Recurring tasks - they belong in a calendar
- Languages other than English
- Sharing or user accounts in the app

### Open questions

- Let the user change the icon?
- A setting for day and month order?
- Remind people who do not sync to save a backup?
