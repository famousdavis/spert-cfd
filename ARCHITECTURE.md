# SPERT® CFD — Architecture

## Project Overview

SPERT® CFD is a Cumulative Flow Diagram tool for agile teams. Signed out, it runs entirely in the browser with localStorage persistence. Signed in (Firebase Authentication), it shows and saves the projects of the person's account in Firestore. Licensed under GNU GPL v3 and deployable to Vercel.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 16 (App Router) |
| UI | React 19, Tailwind CSS 4 |
| Charts | Recharts 3 (stacked AreaChart) |
| Language | TypeScript 5.9 (strict mode) |
| Testing | Vitest 4 (node environment) |
| Dates | date-fns 4 |
| Icons | lucide-react |
| Drag & Drop | @dnd-kit (core + sortable + utilities) |
| IDs | nanoid (8-char) |
| Auth | Firebase Auth (Google, Microsoft) |
| Database | Firestore (signed in) |

## Directory Structure

```
src/
├── app/                          # Next.js App Router pages
│   ├── layout.tsx                # Root layout (fonts, metadata, the pre-paint theme script, ThemeSync; v0.20.0) and, since v0.22.0, AppShell around every route
│   ├── page.tsx                  # "/" — renders nothing: the tabs are AppShell's state (v0.22.0)
│   ├── not-found.tsx             # The framed 404: heading row "Page not found" + "Back to Projects" (v0.22.0)
│   └── changelog/page.tsx        # Static changelog page, inside the frame (heading row + capped body, v0.22.0)
│
├── styles/
│   └── spert-frame.css           # The SPERT® Suite frame's stylesheet, vendored byte for byte, never edited (v0.22.0; see App Frame)
│
├── components/
│   ├── app-shell.tsx             # The frame (v0.22.0): provider wiring + tab state + the framed loading states + skip link, header, nav, notices slot, main, footer + the account's dialogs; held by the root layout
│   ├── app-header.tsx            # The frame's brand row (v0.22.0): the brand link (favicons + gradient title, see Dark Mode) + tagline (APP_DESCRIPTION) + theme button + the account chip (`.sf-chip`)
│   ├── heading-row.tsx           # HeadingRow: the frame's heading row, the page's one h1 (+ toolbar) (v0.22.0)
│   ├── connect-ai/               # Connect AI's button, windows and notices, and ConnectAiProvider, which feeds the session (v0.28.0)
│   ├── account/                  # The account's surfaces (v0.27.0): their words come from lib/spert-account.ts
│   │   ├── account-chip.tsx      # The header's chip: restoring, signed out, signed in
│   │   ├── account-dialog.tsx    # What the chip opens: signing in, or the person, "Review…", signing out and its question
│   │   ├── account-modal.tsx     # The frame of every account dialog: focus, Escape, Tab, nothing closing a busy one
│   │   ├── account-surfaces.tsx  # Mounts the dialogs, and the line that tells a screen reader of a sign-out
│   │   ├── bodies.tsx            # In place of a page's content: restoring for over 8 s, the account not reached
│   │   ├── notices.tsx           # How a session ended, a lost save, the moved line, the candidates line
│   │   ├── segments.tsx          # The one renderer of the account's words (marks, legal links)
│   │   ├── sign-in.tsx           # The two sign-in buttons and the Terms, for the dialog and the invitation banner
│   │   └── upload-dialog.tsx     # Moving this browser's projects into the account, and what came of it
│   ├── theme-toggle.tsx          # HeaderThemeToggle: the header's theme switch, System → Light → Dark (v0.20.0, see Dark Mode)
│   ├── theme-sync.tsx            # ThemeSync: keeps the `dark` class right on every route; in the root layout (v0.20.0)
│   ├── icons/google-logo.tsx     # Inline native-color Google G mark
│   ├── icons/microsoft-logo.tsx  # Inline native-color Microsoft four-square mark
│   ├── icons/toolbar-icon.tsx    # Dashboard toolbar icon (v0.17.0; paths in toolbar-icon-paths.ts, copied from GanttApp; 18 px since v0.18.0)
│   ├── icons/icon-buttons.tsx    # The tile's 28 px icon buttons, Trash · Export · Pencil · Share (v0.18.0) · Clone (v0.19.0), SPERT® Forecaster's glyphs
│   ├── icons/icon-button-styles.ts  # Their look: box, resting grey, one hue per action (Forecaster's, v0.18.0)
│   ├── icons/drag-handle.tsx     # The tile's six-dot grip (Forecaster's DragHandle, v0.18.0)
│   ├── dashboard-styles.ts       # The Projects dashboard's and the CFD-tab picker's class strings, Forecaster's at df59b2d (v0.18.0)
│   ├── toolbar-button-styles.ts  # The Projects toolbar's labelled buttons, Forecaster's (v0.18.0)
│   ├── tab-navigation.tsx        # The frame's navigation row (v0.22.0): Projects · CFD on the left, Settings · About · Help Center ↗ on the right; the active item underlined (`aria-current="page"`)
│   ├── projects-tab.tsx          # Projects landing tab: "Projects" + toolbar row (Export All · Import · Load Sample · New Project), the tile grid, the project dialog, focus after Delete (v0.18.0: Forecaster's dashboard); Clone's handler, its status region and failure alert, the welcome panel or the cloud pending line with no projects (v0.19.0)
│   ├── project-grid.tsx          # The Projects tab's tile grid, dnd-kit's sortable list of shown tiles, or the all-archived line (moved from projects-tab.tsx in v0.24.0)
│   ├── projects-toolbar.tsx      # The Projects heading row's toolbar (Export All · Import · Load Sample · New Project) and the hidden file input (moved in v0.24.0)
│   ├── projects-messages.tsx     # The Projects tab's message lines under the heading row: a failed action, Clone's status, the import error and banner (moved in v0.24.0)
│   ├── projects-empty-state.tsx  # The Welcome panel (v0.19.0; since v0.23.0 the frame's `.sf-empty`, stylesheet v3): "Welcome to SPERT® CFD", Create New Project · Load Sample Project
│   ├── project-dialog.tsx        # The one New Project / Edit Project dialog: name only, page behind inert, Escape in the capture phase, focus back to the opener (v0.18.0)
│   ├── project-row.tsx           # ProjectTile / SortableProjectTile: Forecaster's tile (grip · name opens the CFD tab · badge · Delete; meta lines; revealed Share · Export · Edit · Clone) (v0.18.0; Clone v0.19.0)
│   ├── settings-tab.tsx          # Settings tab: ProjectExportSection + LocalWarningSetting
│   ├── local-warning-setting.tsx # Settings switch for the local-storage caution (v0.17.0)
│   ├── sharing-modal.tsx          # Per-project sharing modal (cloud, owner manages)
│   ├── about-tab.tsx             # The suite's About page (v0.24.0, FRAME26 pass 3): `.sf-about`, contract §7's sections and words, stylesheet v4
│   ├── error-boundary.tsx        # React Error Boundary for crash recovery
│   ├── confirm-dialog.tsx        # Custom confirmation modal (replaces browser confirm()); Escape closes it alone (useModalEscape, v0.18.0)
│   ├── view-error-notice.tsx     # What an error boundary shows in place of a view (v0.16.4; own module v0.18.0)
│   ├── first-run-banner.tsx      # First-run informational banner
│   ├── local-storage-warning-banner.tsx  # Data persistence caution; "Got it" hides it until the next page load (v0.4.7; card, v0.17.0)
│   ├── footer.tsx                # The frame's footer (version, copyright, license, legal links; `--sf-link`, v0.22.0)
│   ├── project-dashboard.tsx     # CFD tab layout: sidebar + chart + grid, a bordered panel filling the fitted main (X1, v0.22.0); the per-project key (the LOADED project's id) and the chart-and-grid error boundary sit here, below the picker (v0.18.0)
│   ├── project-picker.tsx        # "Cumulative flow for [project ▾]": names and switches the open project, above the chart (v0.18.0)
│   ├── chart/
│   │   ├── cfd-chart.tsx         # Memo'd Recharts AreaChart (Done bottom, Backlog top)
│   │   ├── chart-controls.tsx    # Toggleable legend
│   │   └── use-chart-data.ts     # Snapshot → chart data transform hook
│   ├── grid/
│   │   ├── data-grid.tsx         # Orchestrator: toolbar + table + dialogs
│   │   ├── grid-table.tsx        # Editable table with WIP highlights
│   │   ├── grid-cell.tsx         # Single numeric input cell
│   │   ├── grid-toolbar.tsx      # Add Row, CSV Export/Import, sort toggle
│   │   ├── add-row-dialog.tsx    # Date picker + carry-forward preview
│   │   └── csv-import-modal.tsx  # 3-stage: upload (button or drag-and-drop) → mapping → confirm
│   ├── metrics/
│   │   ├── metrics-panel.tsx     # Period selector + metric cards + WIP violations
│   │   └── metric-card.tsx       # Single metric display
│   └── workflow/
│       ├── workflow-editor.tsx   # View/edit toggle for workflow states
│       ├── state-row.tsx         # Inline editing row with delete confirmation
│       └── color-picker.tsx      # 4×3 preset grid + hex input
│
├── contexts/
│   ├── auth-context.tsx          # AuthProvider starts the account session; useSession() and useAuth() read its store
│   ├── storage-context.tsx       # useStorage(): the session's driver
│   ├── project-list-context.tsx  # Project list, switching, CRUD (via driver)
│   └── active-project-context.tsx # Active project data + saves via driver
│
├── lib/
│   ├── constants.ts              # APP_VERSION, TOS_VERSION, legal URLs, localStorage keys
│   ├── copyright.tsx             # copyrightYear() and <CopyrightYear />: the one year the footer and About show, the browser's after hydration (v0.24.0)
│   ├── firebase.ts               # Firebase app/auth/firestore initialization
│   ├── storage-driver.ts          # StorageDriver interface + StorageMode + ProjectListItem (cloud items carry owner, role, memberCount) + ProjectPlacement (a create placed after its source, v0.19.0)
│   ├── local-storage-driver.ts    # createLocalStorageDriver() — async wrapper over storage.ts
│   ├── firestore-driver.ts       # createFirestoreDriver(uid, db) — Firestore StorageDriver; one save queue a project (v0.27.0)
│   ├── changes.ts                # What a person changed, value by value; what a save writes, and what is left after it (v0.27.0)
│   ├── cloud-transaction.ts      # runCloudTransaction: every cloud transaction but the save queue's (v0.27.0; its wait in cloud-transaction-wait.ts)
│   ├── spert-account.ts          # The suite's account words and rules, vendored byte for byte, never edited (v0.27.0)
│   ├── account/                  # The account session, outside React (v0.27.0; see Account session)
│   │   ├── session.ts            # Signing in and out: the one owner of the session
│   │   ├── store.ts              # What the page shows of it; the driver, whose writes pass only while it is the page's
│   │   ├── boot.ts · keys.ts     # The first thing a load does; this browser's `spertcfd-acct:` keys
│   │   ├── terms.ts              # The Terms check and the acceptance record
│   │   ├── instance.ts           # currentDb(): the Firestore instance of this session
│   │   ├── life.ts · gate.ts · page.ts · locks.ts  # A session's lifetime; the driver that writes nothing; the page's hooks; Web Locks
│   │   ├── candidates.ts · recognise.ts · records.ts · touched.ts · fingerprint.ts  # What this browser can offer the account
│   │   ├── offer.ts · move.ts    # The move's dialog, and moving one item
│   │   ├── holds.ts              # Unsent work kept at a close or a sign-out
│   │   └── words.ts              # This app's names for the shared words, and its own lines
│   ├── connect-ai/               # Connect AI, outside React (v0.28.0; see Connect AI)
│   │   ├── session.ts            # The one owner of the session: starting, taking up, ending
│   │   ├── run.ts                # What the tab that runs it does: the copy, the heartbeat, the news
│   │   ├── store.ts              # What the page shows of it
│   │   ├── record.ts · ending.ts · lock.ts  # This browser's `spertcfd-ai-` keys; ending on the server, and retries; one tab
│   │   ├── server.ts             # Every read and write of it on the server
│   │   ├── copy.ts · copy-size.ts  # The copy an assistant reads; its size by Firestore's formula
│   │   ├── paired-project.ts     # The paired project as this page has it
│   │   └── words.ts              # The prompt, and the sentences that depend on something
│   ├── metrics-display.ts        # What the metrics panel shows, for the panel and for the copy (v0.28.0)
│   ├── cloud-load-guards.ts      # Shape checks on project documents read from the cloud (v0.16.4)
│   ├── cloud-load-notices.ts     # Projects in which a cloud-load check set something aside (v0.16.4)
│   ├── firestore-helpers.ts      # Collection constants, stripUndefined, appendChangeLogEntry
│   ├── kept-copies.ts            # Fingerprints of a project's name, workflow and days; what "Keep Local Copy" of v0.26.1 and older wrote, read only
│   ├── storage.ts                # Low-level localStorage CRUD (consumed by local driver)
│   ├── storage-health.ts         # Usage monitoring (3MB warning, 4.5MB critical)
│   ├── migrations.ts             # Semver-based migration framework
│   ├── sample-data.ts            # Sample project factory (14 snapshots, 5 states)
│   ├── calculations.ts           # Flow metrics: WIP, rates, cycle and lead time, violations
│   ├── csv.ts                    # CSV parse (RFC 4180), export, column mapping, import (dates normalized to ISO)
│   ├── colors.ts                 # 12 preset colors + W3C contrast calculation
│   ├── dates.ts                  # Date formatting + collection helpers (sort, merge)
│   ├── download.ts               # Browser file download + standardized export filenames
│   ├── use-dismiss.ts            # useModalEscape() (one capture-phase listener over a stack of open modals; closes the innermost) + useEscapeKey() + useClickOutside() hooks
│   ├── tab-trap.ts               # useTabTrap(): Tab stays in the innermost account dialog (v0.27.0)
│   ├── project-tile-meta.ts      # A tile's stats and meta lines: counts, the latest snapshot's date (v0.18.0)
│   ├── tile-access.ts            # What a tile offers: badges, Share, the Delete and Edit gates; cloud only (v0.18.0)
│   ├── tile-focus.ts             # Finding a tile's controls by project id; focus after a delete (v0.18.0)
│   ├── clone-project.ts          # Clone: the copy by an allowlist, its name, and which copy of the source (v0.19.0)
│   ├── project-order.ts          # placeAfter: a new id right after its source in the stored order (v0.19.0)
│   ├── order-move.ts             # withStoredSlots, reorderShown, moveAmongShown: a drop as a move on the order read now (v0.20.2)
│   ├── storage-errors.ts         # A local save refused because storage is full, and O24's words (v0.19.0)
│   ├── theme.ts                  # The theme preference (`spert-theme`): its rule, the store, THEME_SCRIPT (v0.20.0)
│   ├── use-grid-navigation.ts    # 2D keyboard navigation (arrows, Tab, Enter, Escape)
│   ├── use-workflow-editor.ts    # Workflow state CRUD hook
│   └── __tests__/                # Unit tests (`git ls-files 'src/**/*.test.*'` lists them all); among them:
│       ├── calculations.test.ts
│       ├── colors.test.ts
│       ├── csv.test.ts
│       ├── dates.test.ts         # Date utility tests (v0.3.0)
│       ├── download.test.ts      # Download utility tests (v0.4.1)
│       ├── migrations.test.ts
│       ├── storage-health.test.ts
│       ├── storage.test.ts
│       ├── local-storage-driver.test.ts  # StorageDriver contract tests (v0.6.0)
│       ├── firestore-driver.test.ts     # FirestoreDriver tests with mocked SDK (v0.7.0)
│       ├── save-generator/              # 200,000 generated sequences of saves by two people (v0.27.0)
│       └── use-workflow-editor.test.ts
│
└── types/
    └── index.ts                  # All domain types
```

## Data Model

```
StorageIndex
  version: string              # Semver (e.g. "0.1.0")
  activeProjectId: string | null
  projectIds: string[]

Project
  id: string                   # nanoid(8)
  name: string
  createdAt: string            # ISO 8601
  updatedAt: string            # ISO 8601
  workflow: WorkflowState[]
  snapshots: Snapshot[]
  settings: ProjectSettings
  _version?: string            # Data version stamp (v0.3.0+)

WorkflowState
  id: string                   # nanoid(8)
  name: string
  color: string                # Hex (#rrggbb)
  category: 'backlog' | 'active' | 'done'
  wipLimit?: number            # Only on active states
  order: number

Snapshot
  date: string                 # ISO date (YYYY-MM-DD)
  counts: Record<stateId, number>

ProjectSettings
  gridSortNewestFirst: boolean
  showWipWarnings: boolean
  metricsPeriod: MetricsPeriod

MetricsPeriod (discriminated union, uses `kind` not `type`)
  { kind: 'all' }
  { kind: 'days', value: number }
  { kind: 'range', start: string, end: string }
```

## Storage Architecture

**Abstraction layer (v0.6.0) + cloud backend (v0.7.0):** All persistence goes through the `StorageDriver` interface, which the account session chooses: this browser's driver signed out, the account's signed in. Contexts and components call `useStorage()` — no direct `storage.ts` imports outside the driver, `lib/account/` and `lib/connect-ai/`.

**There is no storage mode (v0.27.0).** Signed out, the page shows this browser's projects; signed in, the account's. Neither a sign-in nor a sign-out changes, copies or deletes a project, but for finishing a move already begun (`finishEarlier` in `account/move.ts`). `driver.mode` is only the name of a driver's kind.

- `StorageDriver` — async interface: CRUD, preferences, real-time sync, export/import, flush. Since v0.19.0 `createProject(project, placement?)` takes an optional placement (Clone, DASH26 O22): local writes the id right after its source in the stored index (unreadable ids stay put, and a refused index write removes the project data it just wrote); cloud registers the create as in flight at once, reads the stored order strictly (an error or a cached read skips the placement), then issues the project write and the whole-order write in one synchronous run, with positioned creates taking turns, and keeps the `arrayUnion` append as the fallback
- **Project order: a drop is a move (v0.20.2, DASH26 R2o, O53a).** `moveProject({ draggedId, targetId, shownIds, heldIds })` replaces `reorderProjects(orderedIds)`, which wrote whatever list the tab held: in cloud mode a tab left open undid another device's reorder and a project the tab had not listed lost its place; in local mode anything but the exact index was refused silently, so one unreadable project or another tab's new one made every drop do nothing. Now the driver applies the move to the order it reads at the time (`order-move.ts`): the dragged id takes the target's place among the shown ids, and every other stored id keeps its slot. **Cloud:** the order is read from the server (`readStoredOrder`); when that fails (offline), the driver's `lastOrder`, the last order it read or wrote (`[]` for a read that found no document), is used instead, so an offline drop is still queued and sent on reconnect; a driver that never read an order writes nothing (`unread`). Not the SDK's cache: offline, a read of a settings document that did not exist rejects rather than answering "none". The base is `withStoredSlots(order, heldIds)` (held ids the order lacks, such as shared projects, are appended), the move is made in it, and the whole array is written, taking turns with positioned creates (`orderTurn`); the outcome waits for the server's acknowledgement, and a refused write is `failed`. A list read that began before a whole-order write and answers after it does not become `lastOrder` (`orderWrites`). A plain create's `arrayUnion` still has no turn: one landing between a move's read and its write leaves the new id unordered (sorted last), never removed. **Local:** the move is made within the index as read now, with no id added; a move naming an id the index lacks is `refused`, and a guard refuses any result that is not exactly the index's ids. An offline drop builds on `lastOrder`, so when it lands on reconnect it can replace an order another device stored meanwhile (measured, PR #114 review -03), as before v0.20.2. The guard on the local result cannot fire through `moveAmongShown`, which always returns the index's own ids; it is a stated defence against a later change, tested by making the move return a wrong list (`local-move-guard.test.ts`). The outcome (`written` with the order, `unchanged`, `refused`, `unread`, `failed`) goes back to `ProjectListContext`, which shows the drop at once, then the order written, or the order before the drop when nothing was written
- **Tile colour and archive: each person's own (v0.21.0, DASH26 R2).** Five colours (`blue`, `teal`, `slate`, `purple`, `pink`) or none, and `archived: true` or absent, per project id, in the person's settings, never on the project (`project-prefs.ts`). The driver is the one store: `getProjectPrefs()` / `onProjectPrefsChange()` (read through `useProjectPrefs`), `setProjectPref(id, field, value)` returning a refusal or null, `retryProjectPrefs()`. **Local:** the key `spertcfd-project-prefs`, every change re-reading it and writing one field (two tabs lose nothing; another tab's change shows at the next change or reload; the move into an account and Delete read or clear the key itself, never this tab's copy in memory, PR #115 review); storage full and the 1,000-entry cap refuse with a message. **Cloud:** `spertcfd_settings/{uid}.projectPrefs`, read ONCE with the order by the first settings read that reaches the server (a missing document is `{}`); later reads touch the order only, so a change still waiting is never replaced. A failed or cached read is `failed`, not "no settings": the Projects tab says so in one line and turns Tile color, Archive and drag off until a read succeeds, retried at each list snapshot and reload, on the window's `online` and `focus` events, when the page becomes visible and when the Projects tab mounts (a list listener does not fire at reconnect when the list did not change, and an SDK that went offline while the browser stayed online gets no `online` event: measured; the line says to switch away and back, or reload, to try again). Writes go per field after a 200 ms debounce under their own timer (`firestore-prefs.ts`: one `FieldPath('projectPrefs', id, field)` each, `deleteField()` to clear, never through `stripUndefined`, never an entry or map mask, never a dotted string; emptying both fields leaves `{}`, which reads as no entry); `flush()` sends them and waits for the answers; at unload the write is sent, not known to land, and unlike a project's change it cannot be held (see Holds): a change made in the last moments before the page closes can be lost. A sign-out by choice waits up to 5 s for them and then says that some changes weren't saved. A write the server refuses puts the map back from a fresh server read (changes still waiting or on their way kept; a read that fails too leaves `failed`) and the Projects tab says so in the local path's retry words (`onProjectPrefsRefused`; one no listener heard is told to the next). Ids no entry may have (`''`, `__x__`, any `Object.prototype` member name: an entry at `hasOwnProperty` kills the reading client, measured) are refused everywhere, and such a tile's controls say why. **Lifecycle:** Clone copies the colour, never the archive; Delete drops both fields once the driver's delete resolves, whatever this tab's map holds (a `deleteField()` of an absent field creates nothing); deleting the open project opens the first project not archived, else the first; Import keeps entries by id and names the written projects left archived; Export carries neither; a move into the account writes the project's entry under its new id right after its create (both fields masked, awaited); at the 1,000-entry cap it is left out and the result says so; nothing prunes. **On screen:** the context's `projects` stays the full list; only the grid, the drag (dnd-kit's items and `moveProject`'s `shownIds`) and focus read the shown list (`use-project-archive.ts`). Archiving the open project keeps it open, and the CFD tab's picker lists archived projects marked "(archived)" (R35)
- **A save is the person's changes, not the project (v0.27.0).** Until v0.26.1 the cloud driver wrote the page's whole copy, so a day a collaborator had just entered was removed by the next save, and a delivery from the account replaced work not yet sent. Now the driver keeps, for each project, only what the person changed (`changes.ts`): one change per value, with what they saw there before. `saveProject(next, from, how)` finds them by comparing `next` with `from`, the project the edit was made on, which is why the contexts pass the project of the same render. 200 ms after an edit, one transaction reads the account's newest version, puts the changes on it and writes the fields they touch.
  - *Two people, both online:* different values are both kept; for the same value the later save wins. A day one deletes and the other changes stays, with the change.
  - *After an attempt that got no answer* the next ones are "late": a value a collaborator has changed meanwhile stays, and this page's is dropped and said ("Some changes in this tab weren't saved.").
  - *Failures:* contention and "not reached" are tried again without a cap; a refusal is given up at once, any other code after five in a row, and said.
  - *The screen* is the account's version as last heard with the unsent changes on it, so a delivery goes under them. While the listener is behind what this page itself read or wrote, a different version is not shown until the account has been read.
  - *An import's Replace* is the one exception, on purpose: the file takes the place of everything, a collaborator's changes included.
  - ⚠️ The queue's own `runTransaction` runs with `{ maxAttempts: 1 }`, and so does the helper's: with more, an attempt that fails on a sign-in token that cannot be renewed is never answered. `run-transaction-guard.test.ts` allows these two and no other.
  - Held by `src/lib/__tests__/save-generator/` (200,000 generated sequences of two people's edits, closes and failures in every `npm test`), `save-failures`, `save-and-listener`, `item-0` and `emulator-tests/account/`.
- **Fields give a value only when it changed (v0.27.0).** A grid cell, a WIP limit, a state's name and the project's name commit only when the draft differs from the last value they took or committed (`field-commits.test.tsx`): the queue takes what a field gives for the person's own change.
- **Strict reads (v0.27.0).** The project list and a project come from the server or not at all: `getDocsFromServer`, and a list listener that passes on only what the server confirmed. An account that cannot be reached is said ("Couldn't reach your account. …") and asked again every 15 s and on `online`; it is never shown as an empty list or a blank tab. A refusal is an answer: the open project empties and nothing more is asked.
- **Holds (v0.27.0, `account/holds.ts`).** A transaction started as a page closes does not arrive. So at `pagehide`, and at every ending of a session (a sign-out by choice that keeps them, one elsewhere, the Terms not agreed to, a change of person), each project with something unsent is written whole into this browser, under a key of that page and that account. It is offered to that account alone at its next sign-in, as a copy, and never re-sent. Colour, archive, order, a Delete and a Leave cannot be held.
- `LocalStorageDriver` — wraps `storage.ts` functions with `Promise.resolve()`; `saveProject()` is a pure data write (no index side effects)
- `FirestoreDriver` — the save queue above (200 ms after an edit, `DEBOUNCE_CLOUD_MS`), monolithic project documents, `stripUndefined()` for Firestore compatibility. `dispose()` ends its listeners and `endSession()` stops it for good; it must stop before its Firestore instance is terminated
- `useStorage()` — the session's driver. Its writes go through only while it is the page's own and the account's first list has been read (`gated()` in `store.ts`): what the page began in one place and finishes after a sign-in or a sign-out is dropped, never saved in the other

**localStorage keys:**

- **Tile colour and archive** `spertcfd-project-prefs` (v0.21.0, DASH26 R2, O56) — this browser's map in local mode, `{ [projectId]: { color?, archived?: true } }`; never on the project or in `cfd-lab`; each change re-reads the key and writes one field (O63); kept at sign-out, as local projects are
- **Kept copies** `spertcfd-kept-copies` (v0.26.1) — what "Keep Local Copy" last wrote in this browser, `{ [projectId]: fingerprint }`: a hash of the name, workflow and days, no project content (`kept-copies.ts`). That action went with v0.27.0; the key is only read, to recognise a copy nobody has worked on since

- **Index** `cfd-lab` — `StorageIndex` (project list, version)
- **Projects** `cfd-lab-project-{id}` — one key per project
- **Active project** `spertcfd-active-project` — this browser's open project (migrated from `StorageIndex.activeProjectId` on first access). Written only while signed out; signed in, the open project is in page memory
- **Workspace ID** `spertcfd-workspace-id` — nanoid(8) for local-mode fingerprinting
- **The account's keys** `spertcfd-acct:*` (v0.27.0, `account/keys.ts`) — `boot`, `oldMode`, `hint` (a session was live here: the next load waits for it before it shows anything), `tosPending` (an acceptance record still owed), `upload:{uid}:{id}` (a move, so that it is finished once and never made twice; `kept` marks a copy), `unsent:{uid}:{page}.{id}` (a hold), `dismissed:{uid}`, `movedLine`
- **Retired in v0.27.0** `spertcfd-storage-mode`, `spertcfd-has-uploaded-to-cloud`, `spertcfd-invite-cloud-pending`, `spert_tos_write_pending` — noted at the first load of v0.27.0 and deleted at a later one (`boot.ts`)
- **Theme** `spert-theme` (v0.20.0, DASH26 RD2) — `light`, `dark` or `system`; missing or anything else means System. SPERT® Forecaster's key, but per site: a choice made in Forecaster does not reach CFD. Written only by the header's switch (`theme.ts`, see Dark Mode)

**Firestore collections (signed in):**

- `spertcfd_projects/{projectId}` — monolithic project documents with `owner`, `members`, fingerprinting fields
- `spertcfd_profiles/{uid}` — user profiles for sharing UI email lookups
- `spertcfd_settings/{uid}` — per-user preferences: `projectOrder` and, since v0.21.0, `projectPrefs` (each person's own tile colour and archive per project; the rules, landing v2.14.3, check keys only)

**Writes of `members` (v0.25.2).** The client never writes a whole `members` map it read earlier. A member's role
changes through `FirestoreDriver.changeMemberRole` and the owner removes a member through `removeCollaborator`: both
run a transaction (`runCloudTransaction` since v0.27.0) that reads the project fresh, check the caller is still the owner, and write the one key
(`members.<uid>`) plus `updatedAt`. Since v0.25.7 (A-01) a member who is not the owner removes themselves through
`leaveProject`: a transaction that reads fresh, refuses the `owner` FIELD (not the role) and a uid that is not a
key of `members`, then writes exactly `members.<uid>: deleteField()` and nothing else, no `updatedAt` (landing
c45ff63's Leave rule refuses any other affected key). Nothing of the project is sent while it runs: what is
unsent is dropped once the Leave is made, and sent if it is refused. `ProjectListContext`
then takes the project off the list without the cloud delete (the rules refuse a non-owner's) and moves the open
project on as after a delete, leaving the person's colour, archive and order. The project's own listener is
refused once the Leave lands (measured: 12 of 12 times 1 to 3 ms after the transaction resolves); the
`spert:project-access-revoked` handler ignores an id being left, so the CFD tab is never emptied in between,
whichever comes first. Offered on the tile by `leaveOffered` (`tile-access.ts`); since v0.25.8 in Delete's slot at the end
of the name row, always shown, in place of Delete (a tile shows one or the other), named `Leave <name>`, and Cancel or
a refused Leave puts focus back on it (`TileControl` 'leave'). Pinned by
`emulator-tests/leave-project.test.ts`, `src/lib/__tests__/firestore-driver-leave.test.ts` and
`src/contexts/__tests__/leave-project.test.tsx`. `changeMemberRole` also refuses a member no longer in `members`; a bare
field-path write would bring that member back. `createProject` writes the constant `{ [uid]: 'owner' }` on a new
document only, and `saveProject` never writes `members`. Invitations add members server-side (the landing-page
Cloud Functions), by field path. Until v0.25.2 the sharing window wrote its own copy of the map with
`merge: true`, which brought back anyone removed since it was read: by the owner elsewhere, or by the SPERT admin
tool's account deletion. Pinned by `emulator-tests/member-role.test.ts` (its first test shows the old write doing
it under the deployed rules) and `src/components/__tests__/sharing-modal-role.test.tsx`. A transaction cannot run
offline, so an offline role change fails, after five tries in a few seconds, as a removal and a Leave do.

**Cloud reads are checked, not trusted (v0.16.4).** Any editor of a shared project can write its document, so `mapDocToProject` and both project-list paths read it through `cloud-load-guards.ts`:
- a snapshot or workflow state that cannot be read is set aside, a field of the wrong type takes its default, and the rest loads;
- a name that is not text reads as empty;
- the checks never throw and never write.

They do **not** reuse `validateProjectData`, which rejects a whole document. Every check accepts everything the app's own writers produce. Since v0.27.0 what a check set aside is not touched by a save: a row, a state or a count the app cannot read stays in the document as it was. `CloudLoadNoticeBanner` names each project in which something was set aside. An `ErrorBoundary` with a `fallback` wraps the current tab in `app-shell.tsx`, inside the app-wide one; since v0.22.0 the tab's heading row sits outside it (CFD, Settings, About), so a failed view keeps its `h1` and the frame.

All storage functions include `typeof window === 'undefined'` guards for SSR safety. The page as built shows neither place's projects (`getServerSession()` in `store.ts`). Contexts use deferred async loading (`useEffect` → `await driver.loadProjectList()` → `isLoaded` flag gates rendering).

## Context Architecture

The account session lives outside React (`lib/account/`, v0.27.0); the first two only read it. Nesting order:

1. **AuthProvider** (`auth-context.tsx`) — starts the session for as long as the page lives. `useSession()` reads its store with `useSyncExternalStore`; `useAuth()` is the person and the status alone. It decides nothing.
2. **`useStorage()`** (`storage-context.tsx`) — the session's `StorageDriver`. A new session has a new driver, and what a context holds of the old one goes with it.
3. **ProjectListContext** — project list, active project ID, CRUD operations via driver, `moveProject()` for drag-and-drop (v0.20.2: the move goes to the driver, never a list; the tiles move at once, drops not yet answered are made again on top of each order written, so a second quick drop never shows the first undone, and the list shows the order it had before a drop when nothing was written; drops still waiting are dropped whenever the driver changes, and an answer from a replaced driver changes nothing on screen (PR #114 review -01). The order shown after a drop is the order saved, which in a tab behind another tab's or device's change can differ from the drop made on screen: local mode has no `storage` listener, and the cloud list listener never sees a settings write). No sample is seeded (v0.19.0, DASH26 R20): an empty list stays empty in both modes, and an empty list opens nothing even when the active-project key names a project; until v0.18.0 an empty local list re-seeded the sample. `loadSampleProject()` (v0.17.0, the Load Sample button) adds a fresh sample in either mode through the same add path as `createProject()`; since v0.23.0 it names the copy against every listed project (`sampleProjectName`, `lib/sample-name.ts`: "Sample: 2-Week Sprint", then the lowest free "(n)"; archived and shared projects hold names too) and resolves `{ id, name }`, and the shell opens it on the CFD tab and announces it in a polite live region outside the tabs. `cloneProject()` (v0.19.0) takes that path with a placement: the copy goes right after its source, on screen at once and in the stored order, and the open project does not change. A project this browser creates is listed in cloud mode as the person's own (`role: 'owner'`, one member) once its create has landed, since the list listener never delivers this device's own create; not before, while the document may not exist on the server yet. A create the driver refuses synchronously (local storage full) rejects before anything is listed or activated, so an edit kept in memory after a refused save survives it. A clone is named, and placed, against the list as it is when the copy is added, not as it was at the click. `driverLoading` is set during render on a swap to a cloud driver, so an empty list never shows as loaded for a frame.
4. **ActiveProjectContext** — workflow, snapshots, settings for the active project. Provides `updateWorkflow`, `updateSnapshots`, `updateSettings` with driver-managed persistence. A save refused because the browser's storage is full (v0.19.0, DASH26 R25) no longer throws out of the state updater, which used to replace the whole app: the edit stays in the copy, and `storageFull` (with `dismissStorageFull`) raises the CFD tab's alert until Dismiss or the next save that succeeds. At `pagehide` it commits the field in focus, holds what is unsent (see Holds), then flushes. In local mode each save writes its in-memory copy whole, name included, while a rename is saved by `ProjectListContext.renameProject`; so when the list's name for the open project changes, the copy takes it (v0.17.6), and only then: in cloud mode another editor's rename can reach the copy before the list (`rename-open-project.test.tsx`). An import that replaces the open project reaches the copy too: local mode reloads it from storage (`projectUpdateKey`). In cloud mode the doc listener never hears this device's own save, so the copy takes the import's name, workflow, snapshots and settings from `importedActiveProject` (v0.17.7, `emulator-tests/import-replace-open.test.tsx`).

`AppShell` nests them: `ErrorBoundary > AuthProvider > ProjectListProvider > ActiveProjectProvider > AppContent (tab state) > UI`. Since v0.22.0 the root layout holds `AppShell` around every route (`/`, `/changelog`, the 404), so every route mounts auth and storage; it mounts `ThemeSync` before it (v0.20.0), outside every boundary (see Dark Mode). While a session is being restored, or a list is being read, the frame renders with only its body loading (see App Frame).

## Auth & Consent Architecture

Two-tier legal consent model:

1. **Browsewrap** — Persistent footer links to ToS and Privacy Policy on all pages. No action required from users.
2. **Clickwrap** — The Terms dialog, shown before the sign-in window opens unless this browser holds a current acceptance. Requires checkbox agreement.

Connect AI's consent dialog (v0.28.0) says that pressing Connect agrees to the Terms of Service, and links to them. It needs no sign-in, so this can be the only time a person is asked. Nothing is recorded.

### Account session (v0.27.0)

`lib/account/session.ts` owns signing in and out, outside React, so that the order of the steps is the order of the code.
The words are the SPERT® Suite's (`lib/spert-account.ts`, vendored, md5 pinned by `spert-account-module.test.ts`).

- **Three states:** `restoring` (a session was live here: "Loading...", and after 8 s "Try again" or "Continue without
  signing in"), `signedOut`, `signedIn`. Auth's reports are handled one at a time, in order; every step holds the session's
  `life` and stops when it is over.
- **Signing in:** the Terms, the window, the Terms check (a current acceptance in this browser, else `users/{uid}` from the
  server; a check that cannot be read lets the person through), what is being typed saved where it was typed, the gate shut,
  the account's driver, and the gate opened when the account's list has been read. The acceptance record is written after,
  never waited for, and owed (`tosPending`) until it is known to be there.
- **Four endings:** by choice, the Terms changed, elsewhere (another tab, a revoked session), another person. All share one
  synchronous step, `endSession()`: the gate shut, the driver stopped and its unsent work held, the Firestore instance
  replaced (`terminate()` is never awaited: with a commit unanswered it does not settle), this browser's projects shown.
  `signOut()` is last: Firebase reports the null before it resolves.
- **By choice** first sends what is unsent, for at most 5 s. If something still is, it asks: "Stay signed in", "Keep them in
  this browser and sign out" (when a project can be held), "Sign out anyway". The driver is stopped only after the answer.
- **Moving projects into the account** (`offer.ts`, `move.ts`): the person ticks them. Each becomes a NEW project of theirs,
  under a record written first, so a move that stops half way is finished at the next sign-in and never made twice. The copy
  here goes at the result's Close, only once the account has shown its own and only if it is still what was sent. The account
  is not asked to take what it already has (`recognise.ts`). Moves and what a sign-in finishes of them run under one Web Lock
  per account, and each moved item has its own until its result is closed.

Firebase is initialized from `NEXT_PUBLIC_FIREBASE_*` env vars. If not configured, the app keeps to this browser and the sign-in buttons are off, with "Sign-in isn't available in this build."

### Invitation claim (v0.25.3, WI-3)

At every signed-in settle the account session calls `claimPendingInvitationsAndNotify` (`src/lib/claim-pending-invitations.ts`), fire and forget.
Its only guards are the `INVITATIONS_ENABLED` kill switch and a missing Functions instance; it never throws
synchronously. The server decides who may claim. Until v0.25.3 an `emailVerified` guard stopped every Microsoft
sign-in, which Firebase always marks unverified. The answer is exactly one window event: rows as
`spert:models-changed` `{ claimed }` (every app's, unchanged), and no rows or a refusal as
`spert:invite-claim-settled` (its name in `invite-claim-event.ts`, a module no test mocks; its detail type beside
`ClaimPendingInvitationsResult` in `firebase.ts`). An answer that comes after its session ended is no event at all, and
what the banner says goes with the session it was said to (v0.27.0).

`useInvitationLanding` has six states: `idle`, `pre_auth`, `claiming`, `claimed`, `claimed_elsewhere` and
`failed`. Rows are filed on the callable's appId `'spertcfd'`, never the consent id `'spert-cfd'`. Both events are
gated on the invite key in `sessionStorage` (`spert:pendingInviteToken`), never on the state, because the answer can
arrive while still `pre_auth`. Every outcome consumes the key. The 30 s timer runs from `claiming` only, so `pre_auth`
keeps its key however long sign-in takes. A keyed mount with a user already signed in stays `idle` (ruling R18). The
wording is in `claim-wording.ts`, apart from `mapInvitationError`. The banner is one `.sf-notice` whose variant
follows the state, with a polite live region inside. The key is removed only by those outcomes, by the banner's "×",
by a sign-out by choice and at a change of person; every other ending, and the startup `null` auth event, leaves it.

Firestore security rules are managed centrally for the shared `spert-suite` project (all SPERT apps). The canonical ruleset lives in the Landing Page repo and, since 2026-08-19, **deploys via CI on merge to that repo's `main`** rather than by Firebase Console paste-replace; a scheduled job compares the deployed rules against the file and fails on divergence. The `users/{uid}` consent collection is locked to owner-only access: `allow read, write: if isAuth() && request.auth.uid == uid`. Verified during v0.4.2 security audit.

## Migration System

Semver-based, matching the pattern from MyScrumBudget:

- `DATA_VERSION` in `constants.ts` is the single source of truth
- `migrations.ts` exports `INDEX_MIGRATIONS[]` and `PROJECT_MIGRATIONS[]` arrays
- Each migration has a `version` string and `migrate()` function
- `compareVersions()` handles semver ordering
- `loadIndex()` and `loadProject()` auto-detect stale data and run pending migrations
- Currently at v0.7.2; projects now stamped with `_version` on save for future migrations

## Key Conventions

- **Discriminated unions** use `kind` (not `type`) as the discriminant field
- **IDs** are `nanoid(8)` — 8-character random strings
- **Shared helpers** live in `dates.ts`: `sortSnapshots()`, `sortWorkflow()`, `mergeSnapshots()`, `daySpanBetween()`
- **Dismiss hooks** in `use-dismiss.ts`: `useEscapeKey()` (bubble phase) for a popover or panel, `useClickOutside()`; every modal window uses `useModalEscape()` (v0.18.0): the project dialog, the confirmation, the sharing window and the account's dialogs. One capture-phase `document` listener serves all open modals, closes only the innermost (the last opened) and calls `preventDefault` + `stopPropagation`, so one Escape closes one window and never reaches the import preview's bubble-phase listener. Not one capture listener per modal: two listeners on the same node both run, so nested windows would close together. A modal that stays mounted while closed passes `active` false. A modal that makes the page `inert` returns focus in its close cleanup, after `inert` is removed: a `focus()` from a submit or cancel handler does nothing while the page is inert
- **Version constant** `APP_VERSION` in `constants.ts` — used by footer and migration system
- **CFD band order**: Done on bottom, Backlog on top (bands rise as work flows through). recharts 3 stacks areas in the order they mount, not the order they are rendered, so `cfd-chart.tsx` keys each `<Area>` by its position in the stack, never by state id (v0.28.3; `cfd-chart-band-order.test.tsx`)

## App Frame (v0.22.0, FRAME26)

CFD wears the SPERT® Suite app frame: one compact two-row frame on every screen of every SPERT® app, specified by
`spert-suite-docs/suite/frame/FRAME-CONTRACT.md` and drawn by `spert-frame.css`, vendored byte for byte into
`src/styles/` (md5 pinned by `src/styles/__tests__/frame-stylesheet.test.ts`; never edit the copy, re-vendor a new
canonical version). `globals.css` imports it once, unlayered, so an `sf-` property beats every Tailwind utility on the
same element. The live conformance check is `frame-check` (`spert-suite-docs/tooling/frame-check`, `--app cfd`).

- **The shell** (`app-shell.tsx`) is held by the root layout around every route, so it never remounts between `/` and
  `/changelog`: the tab travels in state, never in the URL. On `/` `main` shows the active tab; elsewhere it shows the
  route's page and no navigation item is active. An item or the brand chosen off `/` sets the tab, then `router.push('/')`.
- **The rows:** a skip link; the 56 px brand row (`app-header.tsx`: the brand link, the tagline, the theme button, the
  account chip); the 44 px navigation row (`tab-navigation.tsx`: Projects · CFD, then Settings · About · Help Center ↗);
  the notices slot (invitation, first run, how the last session ended, a lost change, local-storage caution, the moved line, the candidates line, cloud-load caution); `main`; the 69 px footer. One 1600 px
  column with 32 px gutters. Every element carries its `data-sf` hook.
- **The body:** every screen has one heading row (`heading-row.tsx`), the page's only `h1`: "Projects" (with the toolbar's
  four 36 px `.sf-btn` buttons), the CFD tab's loaded project name (else "CFD"; one line, ellipsis, full name in `title`),
  "Settings", "About SPERT® CFD", "Changelog", "Page not found". The Projects tab is block flow so the frame's margins are
  the gaps: the one filter row (`data-sf="filters"`: "Show archived (N)" and O54's line, 16 px below the heading row), then
  the grid (`.sf-tiles`, 340 px minimum columns, 16 px gaps); the Welcome panel (`.sf-empty`, v0.23.0) and the
  all-archived line carry `data-sf="empty"`, 16 px below the row above, as the grid does. Below the heading row the tab's
  body has its own `ErrorBoundary` (v0.23.0), so a failing grid leaves the `h1` and the toolbar. The About page
  (v0.24.0, stylesheet v4) is `.sf-about`, `main`'s next element after the heading row with no `.sf-below` wrapper (it
  carries its own 16 px gap and 672 px measure), in contract §7's sections and words, and no utility class.
- **Dialogs:** every fixed-overlay dialog takes `useScrollLock` (`lib/use-scroll-lock.ts`, v0.23.0) while open: one
  counted hold on `body`'s overflow, which the viewport takes while `html` is `visible`, so the page behind does not
  scroll and keeps its place; the root's `scrollbar-gutter: stable` keeps the column still.
- **Exceptions:** the CFD tab is X1, the fitted working view (`.sf-main--fit`, DASH26 R18): its bordered panel fills the
  window between the heading row and the footer, and its sidebar and content scroll inside (the content is a
  `<div data-cfd-content>`, not a second `main`). Settings, About and the changelog are X4, capped at 896 px with the
  heading row full width (the changelog's own 672 px measure sits on an inner element). Every other screen scrolls the
  document; until v0.22.0 the whole app was a window-tall box whose tabs scrolled inside it.
- **Loading** (contract §7): the frame renders first in both loading states, a session being restored and the project list; the body shows the tab's heading row and "Loading...", of the notices only the
  first-run one waits for the load, and the account chip is `aria-disabled` while a session is being restored.
- **Not framed:** the app-wide crash screen (the outer `ErrorBoundary`), which catches a failure of the frame itself
  (contract §7). Since v0.23.0 it is on the page ground (`#ffffff` / `#101828`) in the frame's heading and muted text
  colours, with the suite's one wording and a Reload button.

## Connect AI (v0.28.0)

A person can pair an AI assistant with one project. The app writes a copy of that project to the SPERT® Suite's relay
(`anonymous_sessions/{id}` and its `snapshot/current`), and the assistant reads the copy there. Nothing comes back: the
session is created with `consentWrite: false`, which the rules let no browser change. It needs no sign-in.

**The copy** (`copy.ts`) is built field by field, never spread, so nothing reaches it that the format does not name.
- The project's own id never leaves the app: the copy carries a random one made for the session (`openProductId`), and states are `s1`, `s2` and so on. `openProductId` is written once, at the create, and never in an update: the connection stays with the project it was made for.
- The metrics are what the panel shows, word for word: both draw from `metrics-display.ts`. They are worked out from the whole project.
- A row the format cannot hold (a date that does not exist, an earlier row of a repeated date, a count that is not a whole number of 0 or more) is left out, and every period's warnings say how many. So are states past the first 100.
- At most 5,000 rows and 700,000 bytes, by Firestore's own formula (`copy-size.ts`; checked to the byte in the emulator tier). The oldest rows go first, and `truncatedBefore` says from when the copy begins.
- While the paired project is not the open one, the copy only names it.

**The session** lives outside React, as the account's does, because it has to act in the middle of a sign-out.
- **One tab runs it,** under the Web Lock `spertcfd-ai`, held from before the create until the end. The other tabs follow the record (`spertcfd-ai-session`), show the same button, and wait for the lock; the one that gets it takes the session up. Without Web Locks a session can start, but the next page load ends it.
- **The page feeds it:** `ConnectAiProvider` tells it the place, the list, the archive marks and the open project at each change. For a project of this browser it reads storage itself, because a tab does not otherwise hear of another tab's edit.
- **A start** has 10 s. Then it is stopped for good, as by Cancel: the lock is let go, the page says that it did not work, and a session that the server still makes is ended when the answer comes. No copy is ever sent for it.
- **Sending:** 2 s after the last change, at once when the project is opened or left, one at a time, and once a day all the same. Before each send it looks whether the record and the person are still the ones it was made for. A failed send is tried again after 2, 5, 15 and then every 60 s. The heartbeat goes every 30 s and when the tab becomes visible.
- **After a reload** it goes on only when the server has the same session (its `createdAt`), the place and the person are the same, and the project is there and not archived. Anything else ends it on the server. What is not known yet, or could not be read, proves nothing: it waits.

**Endings:** Disconnect, in any tab; a sign-in; every ending of the account's session; the project deleted, archived, left or
no longer shared, from any tab or device; and the server refusing the session. All go through `endAi()`: at once, the id is
noted and the record goes, so nothing more is sent; then the copy is deleted and `teardownAiSession` called. A sign-out by
choice waits for that at most 3 s, with the Account window open and busy so that nothing can be answered or edited meanwhile,
and does it before the account's own ending, while its Firestore instance still works; the
other endings of an account only make the call. With no session a sign-out waits for nothing.

**When the server cannot be reached** the id stays noted, under a key of its own (`spertcfd-ai-ending:{id}`), and is tried again
at each page load, on `online`, and with "Try again"; and, in each tab that stays open, 30 s after a failure, then after
1 minute, then every 5 minutes. The banner shows only after an attempt has failed. "Dismiss" hides it for
this page; the retries go on.

⚠️ The pairing code is in the panel's state and the copied prompt, and nowhere else: never in the store, in storage or in a log.

## Dark Mode (v0.20.0: the header switch, the follow-your-computer default)

- **The variant.** `globals.css` declares `@custom-variant dark { @media not print { &:is(.dark *) { @slot; } } }`: a `dark:` class
  applies only under an element carrying the `dark` class (never from the operating system's setting) and never in print, so a page
  printed in dark comes out light. `&:is(.dark *)` needs an ancestor, so it never matches `<html>` itself.
- **The preference** (v0.20.0, DASH26 RD2): `spert-theme` in localStorage, `light`, `dark` or `system`, System the default. **One
  rule** (O33): anything but those three values (missing, invalid, unreadable) means System, and System follows the computer
  (`prefers-color-scheme`). Dark means the `dark` class on `<html>`. `src/lib/theme.ts` holds the rule and the store; two places
  apply it, the pre-paint script and `ThemeSync`, and one control writes it, the header's switch.
- **The pre-paint script.** `layout.tsx` writes `THEME_SCRIPT` (built in `theme.ts` from its own key and values) into `<head>`, so the
  class is on `<html>` before the first frame: a dark visitor never sees a light page first. It reads storage inside a `try` (the
  `window.localStorage` getter included: Chrome with site data blocked throws from the getter itself) and falls back to System
  outside it; SPERT® Forecaster's form, `stored || 'system'` inside one `try`, gives light for an invalid value or a throw.
  `theme-script.test.ts` runs the script's own text in a fresh JavaScript context for every stored value against both settings of
  the computer and checks the store gives the same answers. `<html>` carries `suppressHydrationWarning` (its own attributes only),
  since the class is there before React hydrates it.
- **The CSP has neither `script-src` nor `default-src`** (`next.config.ts:26–35`), which is why inline scripts run: this one, and
  Next's own (`self.__next_f.push(…)`, which carry the page to the browser). Measured on v0.20.0's production build with a second
  CSP header added (PR #111 review -01, `rev-pr111/opus-pr111-1-work/t04-csp.out`): `script-src 'self' 'sha256-<this script>'`
  runs this script but refuses Next's, and CFD stays on "Loading..." for every visitor; adding `'unsafe-inline'` beside the hash
  changes nothing, since a hash makes the browser ignore `'unsafe-inline'`; `script-src 'self'` refuses both, the same result;
  `'unsafe-inline'` with no hash or nonce runs both. So adding either directive needs one of two things: a nonce-based policy
  whose nonce also reaches this script (not measured), or `'unsafe-inline'` with no hash or nonce. A hash alone, or a hash beside
  `'unsafe-inline'`, stops CFD starting.
- **The store** (`theme.ts`). The preference lives in memory once read (O33 as amended): read from storage once per page, changed
  by every click whether or not the save succeeds, and by `storage` events from CFD's other tabs (using the event's own
  `newValue`). The switch shows it and `ThemeSync` applies it, so they always agree. This is the one piece of theme state in
  JavaScript, the preference itself (O26).
- **`ThemeSync`** (`theme-sync.tsx`), mounted once in the root layout's `<body>`, outside `AppShell`. It applies the preference
  when it mounts (a layout effect, before the browser paints) and follows the computer while System and the other tabs, on every
  route: on `/changelog`, on the loading screen, during a sign-in or a sign-out and on the crash screen, where the header and its switch
  are not mounted. A page restored from the back/forward cache (PR #111 review -02): Firefox drops the `storage` events that
  fire while a page is cached, so `ThemeSync` reads the stored value at `pagehide` and again at a persisted `pageshow`; if it
  changed, it is taken as that event would have been, and either way the class is applied again (the computer may have changed
  too). With nothing stored meanwhile, the tab's own choice stands, even one its save refused. It renders nothing and never
  writes. **Why it exists:** React removes every attribute of `<html>`, the class
  included, whenever it renders the root on the client instead of hydrating it (an error while hydrating); `ThemeSync` mounts again in that same commit and puts the class back. **It must never throw:** it
  sits outside every error boundary, and a throw there would replace all of CFD with Next's global error page; every storage
  access in `theme.ts` is guarded.
- **The switch** (`theme-toggle.tsx`, `HeaderThemeToggle`): SPERT® Forecaster's, before the sign-in chip. Sun / moon /
  monitor, 32 px, System → Light → Dark → System (R33), Forecaster's `aria-label` ("Theme: System. Switch to Light") and `title`,
  `type="button"`. Since v0.22.0 it is the frame's `.sf-theme`: its icons draw in `currentColor`, the frame's muted colour at rest
  and its text colour on hover, at full opacity (they carry state; v0.20.0's coloured icons at 70 % opacity, O39, went with it). It reads the store with `useSyncExternalStore`, so
  its first rendered frame already shows the stored preference: the header mounts after the loading screen, on the client, never
  in a server render. The server snapshot's placeholder (a 32 px grey square with its dark partner) is therefore unreachable on
  today's tree; `theme-toggle.test.tsx` renders it on the server and compiles its classes. Each click is announced in a polite
  `sr-only` status line ("Theme: Dark", "Theme: System (dark)"), CFD's own pattern (O38). It is the first Tab stop, before "Sign in".
- **A refused save** (O34, O35). With storage full or blocked, a click still changes the page, the icon, the label and the
  announcement; nothing is thrown and no message is shown. The choice is only not remembered: this tab's next reload reverts to
  the stored value, and CFD's other tabs, which hear of a change only through a successful save's `storage` event, keep their
  theme.
- **Known residuals** (O40). With the whole of storage blocked, `/` shows the pre-existing crash screen ("Something went wrong")
  before any switch, now in the visitor's theme; in development it logs React's "Encountered a script tag…" (React cannot run an
  inline script it renders on the client, and says so). Until v0.22.0 Next's built-in 404 page followed the computer, not the choice; since then CFD
  has its own `not-found.tsx` inside the frame. Colour
  transitions animate the flip where an element has one (Tailwind's 150 ms; the tab buttons 200 ms), as in Forecaster.
- **CSS only, no theme state in JavaScript but the preference.** Everything that changes with the theme follows the class through CSS:
  - Tailwind `dark:` classes beside every light colour, hover and focus colour (the values: SPERT® Forecaster's for shared elements,
    its palette for CFD's own; the page `#101828`, raised surfaces `#1e2939`, inputs `#364153`);
  - `html.dark { color-scheme: dark }` (plain CSS, since the variant cannot reach `<html>`) for scrollbars, select lists, the date
    picker and spinners; the body carries explicit text and background colours in both themes (`text-black` = the browser default);
  - the chart: recharts draws its axes and the Brush's background as SVG attributes, overridden by rules on recharts' class names in
    `globals.css` (`.recharts-brush > rect:first-of-type` depends on recharts' DOM order); its tooltip box is an inline style,
    overridden by `dark:!` classes through `wrapperClassName`; the workflow colours are drawn as chosen in both themes;
  - the header logo is two `<img>`s, since v0.22.0 the frame's `.sf-icon--light` / `.sf-icon--dark` (keyed on `:root.dark`,
    `alt=""` inside the brand link); the browser tab's icon does not change. The
    hidden one is still downloaded on a light visit (`spert-favicon-cfd-dark.png`, about 4 KB, one request): accepted
    (PR #110 review -07), since it lets CSS alone choose the logo, with no script knowing the theme;
  - the browser's own focus ring (`outline: auto`, which Chromium draws in #101010 whatever the colour scheme) takes the dark
    focus blue `#60a5fa` through one `@layer base` rule on `:where(.dark) *`, below every authored outline colour;
  - the header's title (v0.20.1, DASH26 RT, from the suite's HDR26): each word a gradient in CFD's favicon purple,
    `#9468fd` → `#6117c5` on the light page (`#ffffff`, weakest 3.71:1) and `#aa8fff` → `#783de3` on the dark one
    (`#101828`, weakest 3.02:1). Since v0.22.0 (FRAME26) the frame's `.sf-grad` draws each word from `--app-grad-light` /
    `--app-grad-dark` in `globals.css` (`linear-gradient(to right in oklab, …)`, the same ramps v0.20.1's
    `bg-gradient-to-r` drew), at the frame's 24 px bold; the title is the brand link's text, no longer an `<h1>`. Its
    fallbacks are the frame's: solid `--sf-heading` (`#333333` / `#e2e8f0`) under `prefers-contrast: more`, black in print.
- **Test files are not scanned for classes** (`@source not "../**/__tests__"` in `globals.css`): strings in a test, such as a
  guard's fixtures, would otherwise become utilities in the shipped CSS.
- **Guards.** `dark-partners.test.ts` fails when a class string carries a light colour utility (rest, hover, focus…) with no `dark:`
  partner of the same property and variants, unless the colour is on its short allowlist of colours kept in both themes,
  and when a one-side rule (`border-b`, `border-b-2`, `divide-y`) carries no colour at all. Its doc comment lists what it
  cannot see (inline and JavaScript colours, inherited ones, bare all-sides `border` / `ring-N` / `outline-N`). From v0.20.1
  (DASH26 O47) a colour whose variant chain is exactly `print:` needs no partner, since `dark:` never applies in print (the
  same file compiles `globals.css` to prove it), and a token carrying both `dark` and `print` is refused, a rule that never
  applies (a `contrast-more:` colour still needs its partner). `title-gradient.test.tsx` (v0.20.1; re-pinned on purpose
  at v0.22.0, FRAME26, for the frame) guards the header's title:
  - exactly two `.sf-grad` words, "SPERT" and "CFD", in `[data-sf=title]`, the space the title's own text, the brand
    named "SPERT® CFD" and no heading in the header;
  - the two ramps in `globals.css`, one declaration each, equal to the four pinned ends, and `.sf-grad` drawing them;
  - the ground premise, `--sf-page` `#ffffff` / `#101828`, read from the vendored stylesheet, painted by `.sf-app` and
    `.sf-bar`; the title 700 / 24 px there, so large text;
  - every one of 41 points of each ramp at 3:1 or more on its ground, in Oklab and in sRGB, the weakest pinned (3.71 / 3.02);
  - the frame's contrast-more and print fallbacks, and `--sf-heading` on both grounds;
  - no fade, filter, blend, text colour or ground from `<body>` through the brand link, and no rule in `globals.css`
    selecting the title.

  It does not see a style sheet set from script, or every way a class could move or shrink the title out of sight (a
  transform, a zero height, a clip); frame-check measures the rendered title.

  `globals-css.test.ts` compiles `globals.css` with the app's Tailwind and checks the variant, the print exclusion, `color-scheme`
  and the chart rules, the focus-ring rule and the test-file exclusion. The theme itself (v0.20.0): `theme-script.test.ts` (the
  script's own text against the store, every stored value × both computers), `theme-store.test.ts`, `theme-sync.test.tsx` and
  `theme-toggle.test.tsx`; jsdom files get a controllable `matchMedia` from `src/__tests__/setup-match-media.ts` (vitest
  `setupFiles`), never a fallback in the store.

## Test Tiers

| Tier | Where | Runs with | Sees |
|---|---|---|---|
| Unit and provider | `src/**/__tests__/` | `npm test` (Java-free) | logic, the save generator's 200,000 sequences, the contexts over the real local driver, and the cloud driver over a **mocked** Firestore SDK |
| Emulator (QC26 Q03) | `emulator-tests/` | `npm run test:emulator`, and as a ship-gate step | the **real** `createFirestoreDriver`, the real SDK and the real contexts against the Firestore emulator, under the **deployed** rules |

**Why the emulator tier exists.** 517 green unit tests shipped two defects (fixed in v0.15.19 and v0.15.20). A mocked SDK has behaviour the real one lacks: in `firestore-driver.test.ts` a client's own write can come back to its own listener, and the real SDK never delivers it (`emulator-tests/sdk-facts.test.ts` pins this). And no unit test runs against the security rules, where the v0.15.19 defect lived.

**The rules are pinned.** `emulator-tests/rules-pin.json` names the landing-page repo, a commit, the path and an md5. `scripts/run-emulator-tests.mjs` fetches the file at that commit, checks the md5 and caches it by md5 under `node_modules/.cache/spert-cfd-emulator`. `emulator-tests/global-setup.ts` checks the md5 again and PUTs those exact bytes into the emulator (an emulator given no rules allows everything). It prints the commit and md5, and writes them to the GitHub step summary in CI. `controls.test.ts` proves the rules are in force: a read that must be denied is denied, and one that must be allowed is allowed.

**Whether the pin is still current** is a separate job. `scripts/check-rules-pin.mjs`, run by `.github/workflows/rules-pin.yml` (daily, on PRs, on demand), compares the pin with the landing page's `main`, which is what production enforces. It is never a required check, so a landing-page rules change shows as a red X on CFD without blocking a release. To bump the pin, change `commit` and `md5` together, in a PR of its own; its ship gate then runs the tier against the new rules.

**Requirements.** A JDK 21+: CI uses the runner's `JAVA_HOME_21_X64`; on macOS, Homebrew `openjdk`. The network on the first run. `firebase-tools`, an exact devDependency. With none of these the launcher exits non-zero; it never skips. The emulator uses the demo project id `demo-spert-cfd`, so nothing can reach a real Firebase service. It listens on port 8180 (+1 to +3), or `SPERT_EMULATOR_PORT`.

**Limits.** No Auth emulator: tests sign in through the emulator's mock token, and the provider tests hand the real contexts their driver in place of the account session's; `account/session.test.ts` runs the session itself over a stand-in for Auth. The emulator's timing is not production's. Tests for open defects are not here: each arrives with its fix.

## Scripts

```bash
npm run dev            # Start dev server
npm run build          # Production build
npm test               # Run tests once (vitest run)
npm run test:watch     # Watch mode
npm run test:coverage  # Coverage report
npm run test:emulator  # Emulator tier (needs a JDK 21+; see Test Tiers)
npm run lint           # ESLint
```

## Known Optimizations / Backlog

### Drop per-project hydration in `projects-tab` (post-v0.11.0 follow-up; half done in v0.18.0)

`src/components/projects-tab.tsx` calls `driver.loadProject(id)` for every project in a `useEffect` to compute `ProjectStats`: an N+1 read pattern.

- **Done in v0.18.0 (DASH26 R1a):** access no longer comes from it. Cloud `ProjectListItem`s carry `owner`, this user's `role` and `memberCount` (`toListItem` in `firestore-driver.ts`, at both list read sites), and `tile-access.ts` derives the badges, Share and the Delete and Edit gates from the list item alone, in cloud mode only. The v0.10.2 Share-button rule (commit `4c250e2`) holds: Share needs cloud mode AND an explicit `owner` role, and the modal-side `isOwner` check in `sharing-modal.tsx` stays as a second line of defense.
- **Still to do:** the tile's meta lines (the snapshot and state counts, and the latest snapshot's date, DASH26 R7) need the snapshots and the workflow, which the list does not carry. Dropping the loop needs those counts and that date on the list item (cloud: on the document, kept current by every save).

Estimated impact: one Firestore read per project on the Projects tab mount and on every list change. Meaningful for users with 20+ projects or on slow connections.
