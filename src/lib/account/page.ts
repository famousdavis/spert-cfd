// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * What the session, which runs outside React so that the order of its steps is
 * the order of its code, needs of the page (v0.27.0). The page registers it.
 */
import { flushSync } from 'react-dom';

export interface Page {
  /** Show Projects. The list and the open project go with their driver. */
  reset(): void;
  /** Read the account's list again. */
  reloadList(): Promise<void>;
  /** Settles when no import is being written. */
  whenNotImporting(): Promise<void>;
}

let page: Page | null = null;
export const currentPage = (): Page | null => page;

export function registerPage(next: Page): () => void {
  page = next;
  return () => {
    if (page === next) page = null;
  };
}

/** Leave the focused field, so that what was typed in it is given now, and let its task end. */
export async function leaveField(): Promise<void> {
  flushSync(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await new Promise((resolve) => { setTimeout(resolve, 0); });
}
