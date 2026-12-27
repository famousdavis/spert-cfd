// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * The session this tab runs (v0.28.0): the copy, the heartbeat and the news from the server. It lives from the moment
 * the session is recorded until `stop()`, and nothing of it acts after that.
 */
import { codeOf } from '@/lib/account/life';
import { removeKey, writeKey } from '@/lib/account/keys';
import { contentKey, type AiCopy } from './copy';
import { copyNow, isOpenHere } from './paired-project';
import { OPEN_KEY, isRecorded, placeNow, type AiRecord } from './record';
import { sendCopy, sendHeartbeat, watchArchive, watchSession } from './server';
import { patchAi } from './store';

const DEBOUNCE_MS = 2_000;
const HEARTBEAT_MS = 30_000;
/** The copy has an expiry of its own, which the heartbeat does not move. */
const RESEND_MS = 24 * 60 * 60_000;
const RETRY_MS = [2_000, 5_000, 15_000, 60_000];
/** A write does not fail while the server is out of reach: it waits. After this long the panel says so. */
const LATE_MS = 10_000;

export interface Run {
  record: AiRecord;
  /** The first send has its answer, or has had time for it. */
  ready: Promise<void>;
  /** The project, or what is open, may have changed. */
  changed(): void;
  stop(): void;
}

export interface RunEvents {
  /** The browser's record is another one now, or none: another tab ended it. */
  replaced(): void;
  /** The server refuses the session, or has none. */
  gone(): void;
  /** The project was archived. */
  archived(): void;
}

export function beginRun(record: AiRecord, pairing: string | null, events: RunEvents): Run {
  const { id, place, projectId } = record;
  let stopped = false;
  let isReady = () => {};
  const ready = new Promise<void>((resolve) => { isReady = resolve; });
  const readyBy = setTimeout(() => isReady(), LATE_MS);

  // ── The copy ──
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sending = false;
  let sendAgain = false;
  /** The copy on the server; null when that is not known. */
  let sent: { key: string; revision: string; at: number } | null = null;
  let failures = 0;
  let open: boolean | null = null;
  /** A copy was to go at once, while the page was still loading what goes in it. */
  let owed = false;

  const isDue = (): boolean => sent !== null && Date.now() - sent.at >= RESEND_MS;

  /** The copy to send now, or null when there is none to send. */
  function nextCopy(): AiCopy | null {
    if (placeNow() !== place) return null; // another person's page now, or nobody's: its ending is on the way
    const copy = copyNow(record);
    owed = !copy;
    if (!copy || !sent || contentKey(copy) !== sent.key) return copy;
    return isDue() ? { ...copy, revision: sent.revision } : null;
  }

  function sendIn(ms: number): void {
    clearTimeout(timer);
    timer = setTimeout(() => { void send(); }, ms);
  }

  async function send(): Promise<void> {
    if (stopped) return;
    clearTimeout(timer);
    if (sending) {
      sendAgain = true;
      return;
    }
    if (!isRecorded(record)) return events.replaced();
    const copy = nextCopy();
    if (!copy) return;
    sending = true;
    sendAgain = false;
    const late = setTimeout(() => { if (!stopped) patchAi({ outOfDate: true }); }, LATE_MS);
    const failed = await deliver(copy);
    clearTimeout(late);
    sending = false;
    if (stopped) return;
    isReady();
    patchAi({ outOfDate: failed });
    if (failed) sendIn(RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]);
    else {
      failures = 0;
      if (sendAgain) void send();
    }
  }

  /** True when it failed. */
  async function deliver(copy: AiCopy): Promise<boolean> {
    try {
      if (navigator.onLine === false) throw new Error('offline');
      await sendCopy(id, copy);
      sent = { key: contentKey(copy), revision: copy.revision, at: Date.now() };
      return false;
    } catch (err) {
      sent = null;
      if (!stopped) {
        console.error('Connect AI: the copy was not sent:', codeOf(err));
        if (codeOf(err) === 'permission-denied') void beat(); // is the session still there?
      }
      return true;
    }
  }

  function changed(): void {
    if (stopped) return;
    const now = isOpenHere(projectId);
    if (now === open && !owed) return sendIn(DEBOUNCE_MS);
    if (now) writeKey(OPEN_KEY, id);
    else removeKey(OPEN_KEY);
    open = now;
    void send();
  }

  // ── The heartbeat ──
  let beating = false;
  async function beat(): Promise<void> {
    if (stopped || beating) return;
    if (!isRecorded(record)) return events.replaced();
    beating = true;
    try {
      await sendHeartbeat(id);
    } catch (err) {
      if (stopped) return;
      const code = codeOf(err);
      console.error('Connect AI: the heartbeat was refused:', code);
      if (code === 'not-found' || code === 'permission-denied') return events.gone();
    } finally {
      beating = false;
    }
    if (isDue()) void send();
  }

  // ── The news ──
  let known = pairing;
  patchAi({ codeUsed: pairing === null ? null : 'unknown', assistant: false, outOfDate: false });
  const unwatch = [watchSession(id, record, (news) => {
    if (stopped) return;
    if (news.gone) return events.gone();
    patchAi({ assistant: news.assistant });
    if (news.pairing === null || news.pairing === known) return;
    known = news.pairing;
    patchAi({ codeUsed: Date.now() });
  })];
  if (place !== 'browser') {
    unwatch.push(watchArchive(place.slice('account:'.length), projectId, () => { if (!stopped) events.archived(); }));
  }

  const seen = () => { if (document.visibilityState === 'visible') void beat(); };
  const online = () => { if (failures > 0) void send(); };
  document.addEventListener('visibilitychange', seen);
  window.addEventListener('online', online);
  const beats = setInterval(() => { void beat(); }, HEARTBEAT_MS);
  void beat();

  return {
    record,
    ready,
    changed,
    stop() {
      stopped = true;
      isReady();
      clearTimeout(readyBy);
      clearTimeout(timer);
      clearInterval(beats);
      document.removeEventListener('visibilitychange', seen);
      window.removeEventListener('online', online);
      for (const stopWatching of unwatch) stopWatching();
    },
  };
}
