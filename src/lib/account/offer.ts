// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * What this browser offers the account signed in, and the move's dialog
 * (v0.27.0). `move.ts` moves one item; this runs the whole of it under the
 * account's lock and says what came of it.
 */
import { INVITE_CLAIM_SETTLED_EVENT } from '@/lib/invite-claim-event';
import { REASON_UNREACHABLE } from '@/lib/spert-account';
import { isCounted, listCandidates } from './candidates';
import { codeOf, currentLife, within, type Life } from './life';
import { withAccountLock } from './locks';
import { finishEarlier, finishOne, keepOne, moveOne, reasonFor } from './move';
import { currentPage } from './page';
import { dismiss } from './records';
import { CLOSED_OFFER, getSession, patchSession, type MoveResult } from './store';

const WAIT_MS = 30_000;

/** How the person got here, noted as they settled: what decides whether the offer opens by itself. */
export interface Settle {
  /** They signed in in this page. */
  interactive: boolean;
  /** What the boot noted of the release before, for the first settle since. */
  oldMode: string | null;
  /** Projects made or edited in this page while signed out. */
  touched: ReadonlySet<string>;
  /** Settles when the invitation this page came with has its answer; null without one. */
  invitation: Promise<void> | null;
}

/** ⚠️ Called before the claim is made: its answer is an event, heard once. */
export function invitationAnswer(life: Life): Promise<void> {
  return new Promise((resolve) => {
    const names = ['spert:models-changed', INVITE_CLAIM_SETTLED_EVENT];
    const done = () => {
      clearTimeout(timer);
      for (const name of names) window.removeEventListener(name, done);
      resolve();
    };
    const timer = setTimeout(done, WAIT_MS);
    for (const name of names) window.addEventListener(name, done);
    void life.ended.then(done);
  });
}

/** The candidates again, from the account's rows as last read. */
export function refreshCandidates(): void {
  const { user, driver } = getSession();
  const rows = driver.accountRows?.();
  if (user && rows) patchSession({ candidates: listCandidates(user.uid, rows) });
}

async function reloadList(life: Life): Promise<void> {
  try {
    await within(life, Promise.resolve(currentPage()?.reloadList()), WAIT_MS);
  } catch (err) {
    console.error('The list was not read again after a move:', codeOf(err));
  }
}

const isFirstVisit = (settle: Settle): boolean =>
  !settle.invitation && settle.oldMode === 'local-signed-in' && getSession().candidates.some(isCounted);
/** Never for what somebody else left in this browser. */
const hasOwn = (settle: Settle): boolean => settle.interactive
  && getSession().candidates.some((c) => !c.dismissed && (c.kind === 'held' || settle.touched.has(c.id)));

/** Once a session, when the account's list has first been read. */
export async function runAccountPhase(uid: string, settle: Settle): Promise<void> {
  const life = currentLife();
  const landed = await withAccountLock(uid, async () =>
    life.live() && finishEarlier({ uid, life }, getSession().driver.accountRows?.() ?? []));
  if (!life.live()) return;
  if (landed) await reloadList(life);
  if (!life.live()) return;
  refreshCandidates();
  const firstVisit = isFirstVisit(settle);
  if (!firstVisit && !hasOwn(settle)) return;
  await settle.invitation; // its answer shows first
  if (!life.live() || getSession().offer.open || !(firstVisit || hasOwn(settle))) return;
  patchSession({ dialogOpen: false, offer: { ...CLOSED_OFFER, open: true, firstVisit } });
}

export const reviewCandidates = (): void => patchSession({ dialogOpen: false, offer: { ...CLOSED_OFFER, open: true } });

/** Not while a move runs. */
export function closeOffer(): void {
  if (!getSession().offer.moving) patchSession({ offer: CLOSED_OFFER });
}

/** "Don't show again for these": they leave the line, the count and the automatic opening, and stay in "Review…". */
export function dismissCounted(): void {
  const { user, candidates } = getSession();
  if (!user) return;
  dismiss(user.uid, candidates.filter(isCounted).map((c) => c.id));
  refreshCandidates();
}

async function moveAll(uid: string, ids: readonly string[], life: Life): Promise<MoveResult> {
  const result: MoveResult = { moved: [], failed: [], noRoom: 0, unmarked: 0 };
  const { driver, candidates } = getSession();
  const ticked = candidates.filter((c) => ids.includes(c.id));
  let next = 0;
  let reason = '';
  try {
    await within(life, Promise.resolve(currentPage()?.whenNotImporting()), WAIT_MS);
    await within(life, driver.loadProjectList(), WAIT_MS);
  } catch (err) {
    console.error('The move could not start:', codeOf(err));
    reason = reasonFor(codeOf(err));
  }
  // Judged again now: another tab may have moved one, or the account turn out to have it.
  const still = new Set(listCandidates(uid, driver.accountRows?.() ?? []).map((c) => c.id));
  // Once the account is out of reach the others are not tried: none is left half way.
  for (; !reason && next < ticked.length && life.live(); next++) {
    const c = ticked[next];
    const outcome = still.has(c.id) ? await moveOne({ uid, life }, c) : { kind: 'skipped' as const };
    if (outcome.kind === 'moved') {
      result.moved.push(outcome.moved);
      if (outcome.noRoom) result.noRoom++;
    } else if (outcome.kind === 'failed') {
      result.failed.push({ name: c.name, reason: outcome.reason });
      if (outcome.reason === REASON_UNREACHABLE) reason = outcome.reason;
    }
  }
  for (const { name } of ticked.slice(next)) result.failed.push({ name, reason });
  return result;
}

/** Move the ticked items, one at a time. */
export async function moveTicked(ids: readonly string[]): Promise<void> {
  const { user, offer } = getSession();
  if (!user || offer.moving || offer.result) return;
  const life = currentLife();
  patchSession({ offer: { ...offer, moving: true } });
  const result = await withAccountLock(user.uid, async () => (life.live() ? moveAll(user.uid, ids, life) : null));
  if (!life.live() || !result) return;
  if (result.moved.length) await reloadList(life);
  if (!life.live()) return;
  refreshCandidates();
  if (result.moved.length + result.failed.length > 0) patchSession({ offer: { ...offer, moving: false, result } });
  // All of it had gone meanwhile: nothing to report.
  else patchSession({ offer: getSession().candidates.length ? { ...offer, moving: false } : CLOSED_OFFER });
}

/** The result's Close, with the "Keep a copy" box as it stands. A hold is never kept. */
export async function closeResult(keep: boolean): Promise<void> {
  const { user, offer } = getSession();
  const { result } = offer;
  if (!user || !result) return;
  const life = currentLife();
  const { uid } = user;
  const kept = keep ? result.moved.filter((m) => !m.held) : [];
  const unmarked = kept.filter((m) => !keepOne(uid, m)).length;
  for (const moved of kept) moved.release();
  const leaving = result.moved.filter((m) => !kept.includes(m));
  // The dialog does not wait for the account; it stays only to say that a copy could not be marked.
  const said = { ...result, moved: [], failed: [], noRoom: 0, unmarked };
  patchSession({ offer: unmarked ? { ...offer, result: said } : CLOSED_OFFER });
  if (leaving.length) {
    await withAccountLock(uid, async () => {
      for (const moved of leaving) {
        if (life.live()) await finishOne({ uid, life }, moved);
        moved.release();
      }
    });
  }
  if (life.live()) refreshCandidates();
}
