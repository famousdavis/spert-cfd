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
- **Where:** `src/lib/cloud-migration.ts` `migrateLocalToCloud`, then `FirestoreDriver.createProject`.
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

### The Share window's role menu is named by the member's raw account ID

- **What:** each member's role menu has the accessible name "Role for <account ID>" rather than the member's name or
  email, so a screen reader reads out a 28-character ID.
- **Where:** `src/components/sharing-modal.tsx`, the role `<select>`'s `aria-label`.
- **What was measured (2026-11-29):** the visible row shows the name or email (`useMemberProfiles`); only the
  menu's accessible name uses the raw ID. Its `id` and `name` are present.
- **Why it waited:** it is user-visible words and unrelated to v0.25.2's fix; the owner ruled it out of that
  release.
- **Suggested fix:** name it from the same display text as the row (for example "Role for Pat Lee"), falling back
  to the email, then the ID. The words are the owner's to approve.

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
