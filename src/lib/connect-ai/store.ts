// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/** What Connect AI shows the page (v0.28.0). `session.ts` changes it, outside React. */

/**
 * When an assistant used the pairing code: this browser's clock, or `unknown` when that was before this page load or
 * in another tab. Null when none has.
 */
export type CodeUsed = number | 'unknown' | null;

export interface AiState {
  /**
   *   none        nothing is connected
   *   starting    Connect was pressed
   *   checking    a session is stored, and this tab is about to take it up
   *   here        this tab runs it
   *   elsewhere   another tab runs it
   */
  phase: 'none' | 'starting' | 'checking' | 'here' | 'elsewhere';
  paired: { sessionId: string; projectId: string; name: string } | null;
  /** An assistant is connected, as far as this tab hears. */
  assistant: boolean;
  codeUsed: CodeUsed;
  /** The last send failed, or has had no answer for some time. */
  outOfDate: boolean;
  /** `elsewhere`: the paired project is open in the tab that runs it. */
  openThere: boolean;
  /** Why the last press did not connect. */
  problem: 'failed' | 'offline' | 'elsewhere' | null;
  /** A session could not be ended on the server, and the banner was not dismissed. */
  endingFailed: boolean;
}

export const NO_SESSION = { paired: null, assistant: false, codeUsed: null, outOfDate: false, openThere: false } as const;
const INITIAL: AiState = { phase: 'none', ...NO_SESSION, problem: null, endingFailed: false };

let state: AiState = INITIAL;
const listeners = new Set<() => void>();

export const getAi = (): AiState => state;
export const getServerAi = (): AiState => INITIAL;

export function patchAi(next: Partial<AiState>): void {
  const keys = Object.keys(next) as (keyof AiState)[];
  if (keys.every((k) => state[k] === next[k])) return;
  state = { ...state, ...next };
  for (const listener of [...listeners]) listener();
}

export function subscribeAi(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
