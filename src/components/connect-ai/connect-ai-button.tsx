// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { useConnectAi } from './connect-ai-provider';

/** 6 by 6 px, and 6 px before "AI": the same in every suite app that has Connect AI. */
const DOT = 'mr-1.5 h-1.5 w-1.5 rounded-full';

/**
 * Connect AI in the navigation row, on every page (v0.28.0, contract §7). It opens a window, not a page: never
 * `aria-current`. ⚠️ One button in every state, so that keyboard focus survives a change of it. With nothing to connect
 * to it is `aria-disabled`, never `disabled`: Tab still reaches it, and its title says why.
 */
export function ConnectAiButton() {
  const connect = useConnectAi();
  if (!connect) return null;
  const { ai, live, reason, press, buttonRef } = connect;
  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={press}
      aria-disabled={reason === null ? undefined : 'true'}
      title={reason ?? (live ? 'AI session active' : 'Connect an AI assistant')}
      className="sf-tab"
    >
      {live && (
        <span aria-hidden="true" className={`${DOT} ${ai.assistant ? 'animate-pulse bg-(--sf-accent)' : 'bg-(--sf-text-muted)'}`} />
      )}
      {live ? 'AI' : 'Connect AI'}
    </button>
  );
}
