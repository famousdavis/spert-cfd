// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { CLOSE } from '@/lib/spert-account';
import { useTabTrap } from '@/lib/tab-trap';
import { useModalEscape } from '@/lib/use-dismiss';
import { useScrollLock } from '@/lib/use-scroll-lock';

const BUTTON =
  'inline-flex items-center justify-center gap-2 rounded border px-3 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-50';
export const PRIMARY_BUTTON = `${BUTTON} border-transparent bg-blue-600 font-medium text-white enabled:hover:bg-blue-700`;
export const SECONDARY_BUTTON =
  `${BUTTON} border-gray-300 bg-white text-gray-700 enabled:hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100 dark:enabled:hover:bg-gray-600`;
export const LINK_BUTTON =
  'cursor-pointer text-blue-600 dark:text-blue-400 underline hover:text-blue-700 dark:hover:text-blue-300 disabled:cursor-not-allowed disabled:opacity-50';
export const SMALL_TEXT = 'text-xs text-gray-500 dark:text-gray-400';

interface AccountModalProps {
  title: string;
  /** ×, Escape and a press on the backdrop. */
  onClose: () => void;
  /** Something is running: none of the three does anything. */
  busy?: boolean;
  /** On close, focus goes back to what had it. Without this, to the account chip. */
  returnFocus?: boolean;
  /** `data-sf`, for frame-check. */
  hook?: string;
  children: ReactNode;
}

/** The account's dialogs (v0.27.0): labelled by the title, which takes focus at each opening. */
export function AccountModal({ title, onClose, busy = false, returnFocus = false, hook, children }: AccountModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const close = () => { if (!busy) onClose(); };

  // Active while busy too: the Escape then goes nowhere, not to a dialog or a preview behind this one.
  useModalEscape(close);
  useScrollLock();
  useTabTrap(panelRef);

  // Before the next effect: it notes what had focus until now.
  useEffect(() => {
    const before = returnFocus ? (document.activeElement as HTMLElement | null) : null;
    return () => (before?.isConnected ? before : document.querySelector<HTMLElement>('[data-sf="chip"]'))?.focus();
  }, [returnFocus]);
  // At each opening, and when the dialog's view changes under it.
  useEffect(() => { titleRef.current?.focus(); }, [title]);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
      data-testid="account-backdrop"
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-sf={hook}
        className="flex max-h-full w-full max-w-lg flex-col rounded-lg bg-white text-gray-700 shadow-xl dark:bg-gray-800 dark:text-gray-200"
      >
        <div className="flex flex-none items-center justify-between border-b border-gray-200 px-5 py-3 dark:border-gray-700">
          <h2
            ref={titleRef}
            id={titleId}
            tabIndex={-1}
            className="text-base font-semibold text-gray-900 outline-none dark:text-gray-100"
          >
            {title}
          </h2>
          <button
            type="button"
            onClick={close}
            disabled={busy}
            aria-label={CLOSE}
            className="rounded p-1 text-gray-500 hover:text-gray-700 disabled:cursor-not-allowed disabled:opacity-60 dark:text-gray-400 dark:hover:text-gray-200"
          >
            <X size={16} />
          </button>
        </div>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-5 py-4 text-sm">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
