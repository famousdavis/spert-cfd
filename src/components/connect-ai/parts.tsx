// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import type { ReactNode } from 'react';

/** The app's name in running text, with the frame's small mark. */
export const APP_NAME = <>SPERT<span className="sf-mark sf-mark--inline">®</span> CFD</>;

/** A link that opens in a new tab: the arrow, on the line of the last word, is hidden from screen readers, which hear the warning. */
export function NewTabLink({ href, lead = '', last }: { href: string; lead?: ReactNode; last: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline dark:text-blue-400">
      {lead}<span className="whitespace-nowrap">{last}<span aria-hidden="true"> ↗</span></span>
      {/* The space is inside: outside, it would show before a full stop that follows the link. */}
      <span className="sf-sr">{' '}(opens in a new tab)</span>
    </a>
  );
}
