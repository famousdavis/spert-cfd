// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { Fragment } from 'react';
import { LEGAL_URLS, type Segments as SegmentList } from '@/lib/spert-account';

const LINK = 'text-blue-600 dark:text-blue-500 underline hover:text-blue-700 dark:hover:text-blue-600';

/** The one renderer of the account's words: each ® and ™ as the frame's inline mark, each legal link in a new tab. */
export function Segments({ value }: { value: SegmentList }) {
  return value.map((seg, i) => {
    if (typeof seg === 'string') return <Fragment key={i}>{seg}</Fragment>;
    if ('mark' in seg) return <span key={i} className="sf-mark sf-mark--inline">{seg.mark}</span>;
    return (
      <a key={i} href={LEGAL_URLS[seg.link]} target="_blank" rel="noopener noreferrer" className={LINK}>
        {seg.text}
      </a>
    );
  });
}
