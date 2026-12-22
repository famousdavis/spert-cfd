// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { useEffect, type RefObject } from 'react';

const FOCUSABLE =
  'a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])';

/** Tab and Shift+Tab wrap at the dialog's ends; from outside it, they bring focus back in. */
function wrapTab(e: KeyboardEvent, root: HTMLElement) {
  const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
  if (items.length === 0) return e.preventDefault(); // all of it is busy
  const active = document.activeElement as HTMLElement | null;
  const at = active ? items.indexOf(active) : -1;
  if (e.shiftKey && at <= 0) {
    e.preventDefault();
    items[items.length - 1].focus();
  } else if (!e.shiftKey && (at === items.length - 1 || !root.contains(active))) {
    e.preventDefault();
    items[0].focus();
  }
}

/** The open dialogs that keep Tab, innermost last: only that one acts. */
const roots: Array<RefObject<HTMLElement | null>> = [];
function onKey(e: KeyboardEvent) {
  const root = roots[roots.length - 1]?.current;
  if (e.key === 'Tab' && root) wrapTab(e, root);
}

/** Keeps Tab inside a dialog while it is mounted (v0.27.0: shared; until then the project dialog's own). */
export function useTabTrap(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    roots.push(root);
    if (roots.length === 1) document.addEventListener('keydown', onKey, true);
    return () => {
      roots.splice(roots.lastIndexOf(root), 1);
      if (roots.length === 0) document.removeEventListener('keydown', onKey, true);
    };
  }, [root]);
}
