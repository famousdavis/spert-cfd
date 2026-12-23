<!-- Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
     Licensed under the GNU General Public License v3.0.
     See LICENSE file in the project root for full license text. -->

# SPERT® CFD: roadmap and deferred items

This file lists work that was found and deliberately **not** done, so it can be weighed later. It records findings, not
decisions: nothing here is scheduled until the owner says so. Add new items in the same shape:
- what it is;
- where it is;
- what was measured;
- why it waited;
- a suggested fix.

When an item ships, delete it here and say so in `CHANGELOG.md`.

---

## From FRAME26 (the SPERT® Suite frame)

These were found while CFD adopted the suite's shared app frame (v0.22.0, famousdavis/spert-cfd#116, 2026-11-26) and
left out of that release because they sat outside its scope. The evidence is in
`~/Developer/frame26-evidence/Frame-CFD/` (`STEP1-REPORT.md` to `STEP3-REPORT.md`).

All five are done, so none is listed here:
- v0.23.0 locked the page behind open dialogs;
- v0.23.0 raised the two light-grey texts (the changelog's dates, the "Storage:" line) above 4.5 : 1;
- v0.23.0 kept the Projects heading on the page when the tiles fail;
- v0.23.0 settled the app-wide crash screen: it stays outside the frame on purpose (contract §7), restyled in the
  frame's colours, with one wording across the suite.
- v0.24.0 (famousdavis/spert-cfd#118) re-indented `projects-tab.tsx`'s root block, which v0.22.0 had left one
  level too deep.

## From the FRAME26 follow-ups

Found while v0.25.1 made the data grid's ← and → move between cells (famousdavis/spert-cfd#124, 2026-11-28), and
left out of that release because it sat outside its scope. The evidence is in `~/Developer/frame26-evidence/FU-CFD/`
(`STEP2` falsification logs).

### `layout.test.tsx`'s first test times out now and then

- **What:** the first test in `src/app/__tests__/layout.test.tsx`, "<html> carries suppressHydrationWarning (the class
  is set before React hydrates it)", sometimes fails with "Test timed out in 5000ms" on a full `npx vitest run`. It
  passes on a rerun.
- **Where:** `src/app/__tests__/layout.test.tsx:33`, the file's first `await layout()`, which pays for the cold
  dynamic import of the root layout and everything it imports while the other 120 files are running.
- **What was measured (2026-11-28, FU-CFD, local Mac):**
  - on the v0.25.1 branch, 2 of 8 full runs;
  - on unmodified `origin/main` 0417a53, 1 of 5.

  So it predates v0.25.1. `npm run shipgate`'s test step passed each time it ran, and Orch-FRAME-2's clean worktree
  did not hit it. CI has not been seen to fail on it.
- **Why it waited:** it is outside v0.25.1's scope (the grid's ← and →). No approval was given to change a test's
  timeout there.
- **Suggested fix:** warm the import once in a `beforeAll` (`await import('../layout')`) with its own longer timeout,
  so no single test pays for it. Or give this one test an explicit timeout (for example `it(…, 15_000)`). Prefer the
  `beforeAll`: it keeps the 5 s budget meaningful for the assertions themselves.

## From the account-deletion residuals (v0.25.2)

Found while v0.25.2 stopped the Share window's role change from re-adding removed members (2026-11-29). The SPERT
admin tool's campaign record is `spert-admin-tool/ACCOUNT-DELETION-SHARED-PROJECTS.md` §11.

### A kept local copy uploaded again can bring a deleted person's ID back into a project's history (known limit)

- **What:** "Keep a local copy" (Settings › Storage) stores a cloud project in this browser with its `_changeLog`.
  When that copy is uploaded to the cloud again, the new document keeps the old history, so the account IDs of
  earlier actors come with it. An ID the SPERT admin tool replaced with `[deleted-user]` when it deleted that
  account comes back in the new document if the copy was kept before the deletion.
- **Where:** `src/lib/account/move.ts` (`create`, through `newProjectData` in `src/lib/firestore-helpers.ts`): a project
  moved into an account takes its `_changeLog` along, a copy that "Keep a local copy" (v0.26.1 and older) left here or a
  hold of unsent changes included. The "Keep a local copy" action is gone since v0.27.0.
- **What was measured (2026-11-29, at `fb8e641`):** the upload writes `owner`, `members` and `_originRef` as the
  uploader's own, so only `_changeLog[].actor` carries other accounts. CFD shows the history nowhere, the cloud
  export strips it, and a local import drops it. It is seen only by reading the document directly, or in a later
  "Keep a local copy" of the uploaded project, which SPERT® SSV reads.
- **Why it waited:** the owner's decision (2026-11-29): "Leave it, disclose it". Each change weighed would harm
  SSV's evidence. Writing `[deleted-user]` over other actors labels living accounts as deleted. Dropping them lets a
  copied project pass as the uploader's own. CFD cannot tell which accounts are deleted. The limit is disclosed in
  the December legal edition instead.
- **Suggested fix:** none in CFD while SSV relies on the history. If it is ever needed, it belongs on the server
  side (an admin-tool sweep for deleted IDs), not in the upload.

### `emulator-tests/clone.test.ts` once reported "The client has already been terminated."

- **What:** one `npm run shipgate` run on the v0.25.2 branch failed its emulator step with a single unhandled
  rejection, `FirebaseError: The client has already been terminated.` (`failed-precondition`). Vitest attributed it
  to `emulator-tests/clone.test.ts`, last test "a refused create rejects, and neither the copy nor an order is
  written". Every test passed, but the unhandled error failed the run.
- **Where:** most likely a write or read from that test still in flight when `afterEach(closeClients)` terminates
  its client.
- **What was measured (2026-11-29):** 1 of 7 emulator runs on the v0.25.2 branch. The next ship gate passed, and so
  did a run of unmodified `fb8e641`. v0.25.2 does not touch `clone.test.ts` or the clone path.
- **Why it waited:** it is outside v0.25.2's scope, and one sighting is too little to tell its cause.
- **Suggested fix:** in that test, await the refused create's follow-up (the order write) before the test ends. Or
  have `closeClients` wait for each client's pending writes (`waitForPendingWrites`) before `terminate`.

## From the CSV import warnings (v0.27.2)

Found while v0.27.2 made the CSV import say when it stores a count the file does not (2026-12-23), and left out of
that release because its scope was to warn about counts and change nothing that is stored. All four were there before it.
The first two are pinned by `src/lib/__tests__/csv-stored-values.test.ts`, so a fix changes that file on purpose.

### Two rows with the same date: the last wins without a word

- **What:** when a file has two rows for one date, the last one is stored and the earlier ones are dropped. Nothing says
  so, and every one of them is counted in "N rows to import" (and in "N existing snapshots will be overwritten").
- **Where:** `applyCSVImport` in `src/lib/csv.ts`; the last wins in `mergeSnapshots` (`src/lib/dates.ts`).
- **What was measured (2026-12-23):** rows for `2026-10-08` and `10/8/2026` store one snapshot, the second row's.
- **Why it waited:** outside v0.27.2's scope. The words need the owner's approval.
- **Suggested fix:** count the dates, not the rows, and list the repeated dates on the last step.

### Two columns mapped to one state: the last wins without a word

- **What:** the mapping step lets two columns be mapped to the same state. The right-hand one is stored, even when its
  cell is blank and the other's is not.
- **Where:** `applyCSVImport` in `src/lib/csv.ts`; `mappingValid` in `src/components/grid/csv-import-modal.tsx`, which
  checks for one Date column only.
- **What was measured (2026-12-23):** with both columns mapped to In Dev, `5` then `abc` stores 0. v0.27.2 warns about
  the `abc`, but not that the `5` was passed over.
- **Why it waited:** outside v0.27.2's scope. The words need the owner's approval.
- **Suggested fix:** treat it like a second Date column: say so on the mapping step, and keep Next disabled.

### The dialog accepts `.tsv` files, but the parser splits only on commas

- **What:** a tab-separated file is accepted, then read as one column, so there is nothing sensible to map.
- **Where:** `ACCEPTED_FILE` and the file input's `accept` in `src/components/grid/csv-import-modal.tsx`; `parseCSV` in
  `src/lib/csv.ts`.
- **What was measured (2026-12-23):** a tab-separated header `Date`, `Backlog` parses to one column holding both names and
  the tab.
- **Why it waited:** outside v0.27.2's scope, which left `parseCSV` alone.
- **Suggested fix:** split on tabs when the header row has a tab and no comma, or stop accepting `.tsv`.

### A quoted cell containing a line break is split into two rows

- **What:** CSV allows a line break inside a quoted cell (a note, say). The parser splits the file into lines before it
  looks at quotes, so that row becomes two, and the counts after the break are not read with their date.
- **Where:** `parseCSV` in `src/lib/csv.ts`, its first line.
- **What was measured (2026-12-23):** `2026-10-08,"a⏎b",5` parses to two rows, `2026-10-08,a` and `"b,5"`; the second is
  then skipped for its date, and the first stores a 0 (which v0.27.2 now reports).
- **Why it waited:** outside v0.27.2's scope, which left `parseCSV` alone.
- **Suggested fix:** read the whole text one character at a time and end a row only at a line break outside quotes.
