// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { useState } from 'react';
import { dismissEnding, dismissProblem, retryEnding } from '@/lib/connect-ai/session';
import { START_PROBLEMS } from '@/lib/connect-ai/words';
import { useConnectAi } from './connect-ai-provider';
import { APP_NAME } from './parts';

/** Pressing Connect AI did not start a session. It goes at "Dismiss", at the next press, and when the start succeeds after all. */
export function ConnectAiStartNotice() {
  const problem = useConnectAi()?.ai.problem;
  if (!problem) return null;
  return (
    <div role="alert" className="sf-notice sf-notice--error">
      <p>{START_PROBLEMS[problem]}</p>
      <button type="button" onClick={dismissProblem} className="sf-notice-dismiss">Dismiss</button>
    </div>
  );
}

/** A session could not be ended on the server. "Dismiss" hides this; the retries go on. */
export function ConnectAiEndingBanner() {
  const failed = useConnectAi()?.ai.endingFailed;
  const [retrying, setRetrying] = useState(false);
  if (!failed) return null;
  const retry = async () => {
    setRetrying(true);
    await retryEnding();
    setRetrying(false);
  };
  return (
    <div role="alert" className="sf-notice sf-notice--caution">
      <div className="flex-1">
        <p className="font-medium">Your AI assistant may still be connected.</p>
        <p>
          {APP_NAME} could not reach the server to end your Connect AI session. Until it does, a paired AI assistant can
          still read the last copy of your project. {APP_NAME} keeps trying whenever you are online, and you can retry now
          with Try again. Otherwise, within 7 days the assistant can no longer read your project.
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <button
          type="button"
          onClick={() => void retry()}
          disabled={retrying}
          className="rounded-md bg-amber-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-amber-800 dark:bg-amber-700 dark:hover:bg-amber-800 disabled:opacity-60"
        >
          {retrying ? 'Trying…' : 'Try again'}
        </button>
        <button type="button" onClick={dismissEnding} className="sf-notice-dismiss">Dismiss</button>
      </div>
    </div>
  );
}
