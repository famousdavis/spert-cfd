// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import {
  createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject,
} from 'react';
import { useActiveProject } from '@/contexts/active-project-context';
import { useProjectList } from '@/contexts/project-list-context';
import { useStorage } from '@/contexts/storage-context';
import { currentDb } from '@/lib/account/instance';
import { dismissProblem, endAi, feedAi, startAi, startConnectAi } from '@/lib/connect-ai/session';
import { getAi, getServerAi, subscribeAi, type AiState } from '@/lib/connect-ai/store';
import { unavailableReason } from '@/lib/connect-ai/words';
import type { StorageDriver } from '@/lib/storage-driver';
import { isProjectArchived } from '@/lib/project-prefs';
import { useProjectPrefs } from '@/lib/use-project-prefs';

/** The project the person is asked about: fixed when the dialog opens. */
interface Asked { id: string; name: string; driver: StorageDriver }

export interface ConnectAi {
  ai: AiState;
  live: boolean;
  /** Why there is nothing to connect to, or null. Always null while live, so that Disconnect stays in reach. */
  reason: string | null;
  press: () => void;
  buttonRef: RefObject<HTMLButtonElement | null>;
  /** The consent dialog. `moved`: its project was no longer the open one when the person agreed. */
  asked: { name: string; moved: boolean } | null;
  agree: () => void;
  cancel: () => void;
  panelOpen: boolean;
  closePanel: () => void;
  /** The paired project's name now, and whether it is the open one in this tab. */
  paired: { name: string; isOpen: boolean };
  disconnecting: boolean;
  disconnect: () => void;
}

const ConnectAiContext = createContext<ConnectAi | null>(null);
/** Null in a build without Firebase, on the server, and with no provider: then nothing of Connect AI is drawn. */
export const useConnectAi = (): ConnectAi | null => useContext(ConnectAiContext);

const never = () => () => {};

/** What the page holds, told to the session at each change; and the open project, for the button. */
function usePageFacts() {
  const { driver } = useStorage();
  const { projects, activeProjectId, isLoaded, unreachable } = useProjectList();
  const { project } = useActiveProject();
  const prefs = useProjectPrefs();
  const listRead = isLoaded && !unreachable;
  useEffect(() => {
    feedAi({ driver, listRead, projects, prefs, activeId: activeProjectId, project });
  }, [driver, listRead, projects, prefs, activeProjectId, project]);

  const isArchived = (id: string) => prefs.status === 'ready' && isProjectArchived(prefs.prefs, id);
  const open = projects.find((p) => p.id === activeProjectId);
  const reason = unavailableReason({
    loaded: listRead && prefs.status === 'ready',
    total: projects.length,
    unarchived: projects.filter((p) => !isArchived(p.id)).length,
    open: !open ? 'none' : isArchived(open.id) ? 'archived' : 'yes',
  });
  return { driver, projects, open, reason };
}

/** The dialog and the start it leads to. */
function useConsent({ driver, open }: ReturnType<typeof usePageFacts>, connected: () => void) {
  const [asked, setAsked] = useState<(Asked & { moved: boolean }) | null>(null);
  const agree = async () => {
    if (!asked) return;
    if (asked.driver !== driver || asked.id !== open?.id) return setAsked({ ...asked, moved: true });
    const outcome = await startAi({ id: asked.id, name: asked.name });
    setAsked(null);
    // `late`: the person was told that it failed, and may be doing something else. Nothing opens by itself.
    if (outcome === 'started') connected();
  };
  return {
    asked,
    ask: () => { if (open) setAsked({ id: open.id, name: open.name, driver, moved: false }); },
    agree,
    close: () => setAsked(null),
  };
}

function useDisconnect(done: () => void) {
  const [disconnecting, setDisconnecting] = useState(false);
  const disconnect = async () => {
    setDisconnecting(true);
    await endAi();
    setDisconnecting(false);
    done();
  };
  return { disconnecting, disconnect };
}

function Provider({ children }: { children: ReactNode }) {
  // The server drew no button, so the page's first render draws none either.
  const isDrawn = useSyncExternalStore(never, () => true, () => false);
  const ai = useSyncExternalStore(subscribeAi, getAi, getServerAi);
  const facts = usePageFacts();
  const { projects, open } = facts;
  const [panelOpen, setPanelOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const live = ai.phase !== 'none' && ai.phase !== 'starting';
  const closePanel = useCallback(() => setPanelOpen(false), []);
  const { asked, ask, agree, close } = useConsent(facts, () => setPanelOpen(true));
  const { disconnecting, disconnect } = useDisconnect(closePanel);
  // Ended while the panel shows it: by another tab, an archive or a sign-out.
  if (panelOpen && !live && !disconnecting) setPanelOpen(false);
  // Ten seconds without an answer: the notice behind the dialog says so. The start itself goes on.
  if (asked && ai.problem !== null) close();
  // The last one stays for the panel that says "Disconnecting…".
  const [last, setLast] = useState(ai.paired);
  if (ai.paired && ai.paired !== last) setLast(ai.paired);

  useEffect(() => startConnectAi(), []);

  const reason = live ? null : facts.reason;
  const press = () => {
    if (reason !== null) return;
    dismissProblem();
    buttonRef.current?.focus(); // Safari gives a clicked button no focus, and a closing window returns it to what had it
    if (live) setPanelOpen(true);
    else ask();
  };
  const value: ConnectAi = {
    ai, live, reason, press, buttonRef, asked, agree, panelOpen, closePanel, disconnecting, disconnect,
    cancel: () => {
      if (ai.phase === 'starting') void endAi(); // stopped, whatever the server still answers
      close();
    },
    paired: {
      name: projects.find((p) => p.id === last?.projectId)?.name ?? last?.name ?? '',
      isOpen: open !== undefined && open.id === last?.projectId,
    },
  };
  return <ConnectAiContext.Provider value={isDrawn ? value : null}>{children}</ConnectAiContext.Provider>;
}

/**
 * Connect AI in the page (v0.28.0): it tells the session, which lives outside React, what the page holds, and holds
 * what the button, the windows and the notices show. In a build without Firebase there is none of it.
 */
export function ConnectAiProvider({ children }: { children: ReactNode }) {
  return currentDb() === null ? children : <Provider>{children}</Provider>;
}
