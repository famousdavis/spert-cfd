// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { newPairingCode } from '@/lib/connect-ai/session';
import { codeUsedText, pairingPrompt } from '@/lib/connect-ai/words';
import { AccountModal, LINK_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON, SMALL_TEXT } from '../account/account-modal';
import type { ConnectAi } from './connect-ai-provider';
import { APP_NAME, NewTabLink } from './parts';

const SETUP_URL = 'https://spertsuite.com/help/connect-ai';
/** A code lives for 15 minutes. */
const REFRESH_MS = 10 * 60_000;
const COPIED_MS = 1_500;

/** The code on the panel. ⚠️ It is kept nowhere else: not in the store, not in storage, not in a log. */
function usePairingCode(assistant: boolean) {
  const [code, setCode] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  /** The latest request, or none once the panel is closed: only its answer counts. */
  const latest = useRef(0);
  const ask = useCallback(async () => {
    const mine = ++latest.current;
    setState('loading');
    try {
      const made = await newPairingCode();
      if (latest.current !== mine) return;
      setCode(made);
      setState('ready');
    } catch {
      if (latest.current === mine) setState('failed');
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the request's state, which has no other place to begin
    void ask();
    return () => { latest.current = -1; };
  }, [ask]);
  // Not under a connected assistant: another code would serve nothing.
  useEffect(() => {
    if (assistant) return;
    const timer = setInterval(() => void ask(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [assistant, ask]);
  return { code: state === 'ready' ? code : null, state, ask };
}

function CopyButtons({ code }: { code: string }) {
  const [copied, setCopied] = useState<'code' | 'prompt' | null>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async (what: 'code' | 'prompt') => {
    try {
      await navigator.clipboard.writeText(what === 'code' ? code : pairingPrompt(code));
      setCopied(what);
    } catch {
      // The browser refused: the code is on the screen, and can be selected.
    }
  };
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" onClick={() => void copy('code')} className={SECONDARY_BUTTON}>
        {copied === 'code' ? 'Copied' : 'Copy code'}
      </button>
      <button type="button" onClick={() => void copy('prompt')} className={PRIMARY_BUTTON}>
        {copied === 'prompt' ? 'Copied' : 'Copy prompt for your AI'}
      </button>
    </div>
  );
}

function PairingCode({ assistant }: { assistant: boolean }) {
  const { code, state, ask } = usePairingCode(assistant);
  return (
    <div>
      <div className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">Pairing code</div>
      {state === 'loading' && <p className="mt-1 text-gray-500 dark:text-gray-400">Generating…</p>}
      {state === 'failed' && (
        <p role="alert" className="mt-1 text-red-700 dark:text-red-300">
          Could not generate a pairing code.{' '}
          <button type="button" onClick={() => void ask()} className={LINK_BUTTON}>Try again</button>
        </p>
      )}
      {code && (
        <>
          <div className="mt-1 break-words font-mono text-2xl tracking-widest text-gray-900 dark:text-gray-100">{code}</div>
          <p className={`mt-1 ${SMALL_TEXT}`}>Single-use, expires in 15 minutes.</p>
        </>
      )}
      <p className="mt-1">
        First time with this AI? See the <NewTabLink href={SETUP_URL} lead="Connect AI setup " last="page" />
      </p>
      {code && <CopyButtons code={code} />}
    </div>
  );
}

function StatusLine({ assistant }: { assistant: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <span
        aria-hidden="true"
        className={`h-2 w-2 flex-none rounded-full ${assistant ? 'bg-green-500 dark:bg-green-400' : 'bg-gray-400 dark:bg-gray-500'}`}
      />
      <span>{assistant ? 'An AI assistant is connected.' : 'Waiting for an AI assistant to connect.'}</span>
    </div>
  );
}

/** What the tab that runs the session shows. */
function Here({ connect: { ai, paired } }: { connect: ConnectAi }) {
  return (
    <>
      {/* Both are there from the start, so that what comes in them is announced. */}
      <div role="status" className="flex flex-col gap-2 empty:hidden">
        {!paired.isOpen && (
          <p>
            This project isn&apos;t open now, so the assistant can&apos;t read it. Open it again to continue. To share a
            different project, disconnect, open that project, and press Connect AI.
          </p>
        )}
        {ai.outOfDate && (
          <p>
            The assistant&apos;s copy is out of date. {APP_NAME} couldn&apos;t send your latest changes and is trying
            again.
          </p>
        )}
      </div>
      {/* As tall as its sentence from the start: the panel is centred, and a taller one would move the buttons. */}
      <p role="status" className="min-h-10">{ai.codeUsed !== null && codeUsedText(ai.codeUsed)}</p>
      <PairingCode assistant={ai.assistant} />
    </>
  );
}

/** What another tab shows. */
function Elsewhere({ connect: { ai, paired } }: { connect: ConnectAi }) {
  return (
    <>
      <p>Connect AI is running in another tab of this browser. Use that tab for the pairing code. You can disconnect here.</p>
      {paired.isOpen && !ai.openThere && (
        <p>The assistant can&apos;t read this project now, because it isn&apos;t open in that tab.</p>
      )}
    </>
  );
}

/** ⚠️ Not `ConfirmDialog`: that has no focus return, and Tab would leave it for the panel behind. */
function DisconnectQuestion({ onYes, onNo }: { onYes: () => void; onNo: () => void }) {
  return (
    <AccountModal title="End this AI session?" onClose={onNo} returnFocus>
      <p>
        The AI will be disconnected and will no longer be able to read your project. To use an AI again, press Connect AI
        to start a new session.
      </p>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onNo} className={SECONDARY_BUTTON}>Cancel</button>
        <button
          type="button"
          onClick={onYes}
          className="rounded border border-transparent bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700"
        >
          Disconnect
        </button>
      </div>
    </AccountModal>
  );
}

export function ConnectAiPanel({ connect }: { connect: ConnectAi }) {
  const { ai, paired, live, disconnecting, disconnect, closePanel } = connect;
  const [asking, setAsking] = useState(false);
  return (
    <AccountModal title="Connect AI" onClose={closePanel} returnFocus>
      <div className="flex flex-col gap-1">
        {live && <StatusLine assistant={ai.assistant} />}
        <p className="break-words">Project: <strong>{paired.name}</strong></p>
      </div>
      {ai.phase === 'here' && <Here connect={connect} />}
      {ai.phase === 'elsewhere' && <Elsewhere connect={connect} />}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setAsking(true)}
          disabled={disconnecting}
          className="rounded border border-gray-300 px-3 py-1.5 text-red-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-red-300 dark:hover:bg-gray-700"
        >
          {disconnecting ? 'Disconnecting…' : 'Disconnect'}
        </button>
        <button type="button" onClick={closePanel} className={SECONDARY_BUTTON}>Done</button>
      </div>
      {asking && <DisconnectQuestion onNo={() => setAsking(false)} onYes={() => { setAsking(false); disconnect(); }} />}
    </AccountModal>
  );
}
