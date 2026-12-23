// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { AI_PRIVACY_URL, TOS_URL } from '@/lib/constants';
import { AccountModal, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../account/account-modal';
import { ConnectAiPanel } from './connect-ai-panel';
import { useConnectAi, type ConnectAi } from './connect-ai-provider';
import { APP_NAME, NewTabLink } from './parts';

const TITLE = 'Connect an AI assistant';

/** Asked at every new connection, never at a reload that carries on with one. ⚠️ The words are William's. */
function ConsentDialog({ name, connect: { ai, agree, cancel } }: { name: string; connect: ConnectAi }) {
  return (
    <AccountModal title={TITLE} onClose={cancel} returnFocus>
      <p>
        This lets an AI assistant, such as Claude, ChatGPT, Copilot or Gemini, read{' '}
        <strong className="break-words">{name}</strong> and help you understand its chart.
      </p>
      <p>
        <strong>The connection is read-only. The assistant cannot change anything in {APP_NAME}.</strong>
      </p>
      <ul className="list-disc space-y-1 pl-5">
        <li>
          Only this project is shared: its name, workflow, daily counts and metrics. The connection stays with it, even if
          you open another project.
        </li>
        <li>While you are connected, a copy is kept on SPERT&apos;s relay server, whether or not you are signed in.</li>
        <li>
          The copy is deleted when you disconnect or sign out, and when you sign in, or delete, archive or leave this
          project.
        </li>
        <li>
          Otherwise the connection expires seven days after it was last used, and 30 days after you connected at the
          latest. The copy is deleted soon after.
        </li>
      </ul>
      <p>
        By pressing Connect, you agree to the <NewTabLink href={TOS_URL} lead="Terms of " last="Service" />.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <NewTabLink href={AI_PRIVACY_URL} lead="AI privacy " last="notice" />
        <div className="flex gap-2">
          <button type="button" onClick={cancel} className={SECONDARY_BUTTON}>Cancel</button>
          <button type="button" onClick={agree} disabled={ai.phase === 'starting'} className={PRIMARY_BUTTON}>Connect</button>
        </div>
      </div>
    </AccountModal>
  );
}

/** The open project changed under the dialog: what was agreed to is not what would be shared. */
function MovedDialog({ name, onClose }: { name: string; onClose: () => void }) {
  return (
    <AccountModal title={TITLE} onClose={onClose} returnFocus>
      <p role="alert">
        <strong className="break-words">{name}</strong> is no longer the open project, so nothing was connected. Close this
        window, then press Connect AI again.
      </p>
      <div className="flex justify-end">
        <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>Close</button>
      </div>
    </AccountModal>
  );
}

/** Connect AI's windows, outside the navigation row. Each gives focus back to the button there. */
export function ConnectAiWindows() {
  const connect = useConnectAi();
  if (!connect) return null;
  const { asked, cancel, panelOpen } = connect;
  return (
    <>
      {asked && !asked.moved && <ConsentDialog name={asked.name} connect={connect} />}
      {asked?.moved && <MovedDialog name={asked.name} onClose={cancel} />}
      {panelOpen && <ConnectAiPanel connect={connect} />}
    </>
  );
}
