// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import type { MouseEvent } from 'react';
import Link from 'next/link';
import { APP_DESCRIPTION } from '@/lib/constants';
import { AccountChip } from './account/account-chip';
import { HeaderThemeToggle } from './theme-toggle';

/*
 * The frame's brand row (FRAME26, contract §3, v0.22.0): a 56 px band on the
 * page ground, in the shared 1600 px column. It replaces v0.17.9's header and
 * DASH26 R17's compact spacing (contract §8: superseded by the frame).
 *
 * The brand is ONE LINK to the collection screen. CFD's tabs are in-memory
 * state, and "/" with no other state is the Projects tab, so the link points
 * at "/" and, on a plain click, handles the navigation itself (show Projects,
 * and leave another route such as /changelog): its `preventDefault` stops
 * Next's `<Link>` from navigating too. A modified or middle click is left to
 * the browser, which opens Projects in a new tab. It has no aria-label: its
 * accessible name is its visible title, "SPERT® CFD" (WCAG 2.5.3, label in
 * name). Both favicons are decorative (`alt=""`) for the same reason; the
 * stylesheet shows the one for the current theme (`.sf-icon--light` /
 * `--dark`, v0.19.1's two images, O29), so no script has to know the theme.
 *
 * The title is NOT a heading: the page's one `h1` is the heading row's, in
 * `main` (contract §2).
 *
 * The title's colour (HDR26, DASH26 RT, v0.20.1; on the frame since v0.22.0):
 * CFD's favicon purple, a gradient on each word ("SPERT", "CFD") drawn by the
 * frame's `.sf-grad` from `--app-grad-light` / `--app-grad-dark` in
 * globals.css. The ® between them is the frame's muted `.sf-mark`. Each ramp
 * is at least 3 : 1 at every point on the page ground, because the title is
 * 24 px bold, large text: weakest 3.71 in light, 3.02 in dark. For the same
 * reason the brand has no hover fade or ground of its own. The fallbacks are
 * the frame's: solid `--sf-heading` under `prefers-contrast: more`, black in
 * print. Guarded by __tests__/title-gradient.test.tsx.
 *
 * The space before "CFD" sits OUTSIDE the gradient spans, as text of the
 * title: inside a span, jsdom's accessible-name computation trims it.
 */

interface AppHeaderProps {
  /** Shows the Projects tab (and leaves any other route). */
  onNavigateHome: () => void;
}

export function AppHeader({ onNavigateHome }: AppHeaderProps) {
  const handleBrandClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onNavigateHome();
  };

  return (
    <header className="sf-bar">
      <div className="sf-col sf-bar-row">
        <Link href="/" onClick={handleBrandClick} className="sf-brand" data-sf="brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/spert-favicon-cfd.png"
            alt=""
            className="sf-icon sf-icon--light ring-1 ring-white/20"
            data-sf="favicon"
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/spert-favicon-cfd-dark.png"
            alt=""
            className="sf-icon sf-icon--dark ring-1 ring-white/20"
            data-sf="favicon"
          />
          <span className="sf-title" data-sf="title">
            <span className="sf-grad">SPERT</span><span className="sf-mark">®</span>{' '}<span className="sf-grad">CFD</span>
          </span>
        </Link>
        <p className="sf-tagline" data-sf="tagline">{APP_DESCRIPTION}</p>
        <div className="sf-utils" data-sf="utils">
          <HeaderThemeToggle />
          <AccountChip />
        </div>
      </div>
    </header>
  );
}
