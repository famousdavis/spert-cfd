// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/** Connect AI's words that are more than a label (v0.28.0). ⚠️ All of them are William's: change none without his approval. */
import type { AiState, CodeUsed } from './store';

interface ProjectsNow {
  /** The list, and what is archived in it, has been read. */
  loaded: boolean;
  /** The projects listed, archived ones included, and how many are not archived. */
  total: number;
  unarchived: number;
  /** The open project: `none` when no listed project is open. */
  open: 'none' | 'archived' | 'yes';
}

/** Why there is nothing to connect to, or null when there is: the button's title. */
export function unavailableReason({ loaded, total, unarchived, open }: ProjectsNow): string | null {
  if (!loaded) return "Your projects haven't loaded yet";
  if (total === 0) return 'Create a project to connect an AI assistant';
  if (open === 'archived') return 'Unarchive this project to connect an AI assistant';
  if (unarchived === 0) return 'Create or unarchive a project to connect an AI assistant';
  return open === 'none' ? 'Open a project to connect an AI assistant' : null;
}

export const START_PROBLEMS: Record<NonNullable<AiState['problem']>, string> = {
  failed: "Connect AI couldn't start. Check your internet connection, then press Connect AI to try again.",
  offline: "You're offline, so Connect AI couldn't start. When you're back online, press Connect AI to try again.",
  elsewhere: 'Connect AI is already running in another tab of this browser. Press Connect AI again in a moment, or use that tab.',
};

const ADVICE = "If you didn't give it the code, press Disconnect.";

/** After an assistant used the code: with the time, with the day too on a later one, or without when it is not known. */
export function codeUsedText(used: NonNullable<CodeUsed>, now = new Date()): string {
  if (used === 'unknown') return `An AI assistant has used your code. ${ADVICE}`;
  const at = new Date(used);
  const time = at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (at.toDateString() === now.toDateString()) return `An AI assistant used your code at ${time}. ${ADVICE}`;
  const day = at.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `An AI assistant used your code on ${day} at ${time}. ${ADVICE}`;
}

/** What the person pastes into their assistant. It leaves the app: it names only what they can see, and the relay's tools. */
export const pairingPrompt = (code: string): string => `I'm working in SPERT® CFD and I'd like your help understanding my cumulative flow diagram.

My pairing code is ${code}.

Please:
1. Call resolve_session_code with that code, then get_session_info.
2. Call cfd_get_flow_summary to read a summary of my project.
3. Find one place where work piled up in this project. Give the dates and counts from the grid, one or two likely explanations, and one question for the team that would tell them apart.

A few things to know:

- Daily counts show how many items were in each state, not which items moved.
- Done is cumulative: it counts every item finished so far.
- Quote the metrics as the summary gives them, each with its period. Don't calculate your own.
- Call cfd_explain_method before you explain a metric.

This connection is READ-ONLY. You can't change anything in my project, so if something should change, just tell me what and where.`;
