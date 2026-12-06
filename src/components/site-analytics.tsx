// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { usePathname } from 'next/navigation';
import { Analytics, type BeforeSendEvent } from '@vercel/analytics/react';

/**
 * Vercel Web Analytics, as Privacy Policy 1.5 §2.8 describes it: page
 * addresses reach Vercel with any query string or project identifier removed.
 *
 * Vercel sends `location.href` as it stands, query string included, so every
 * event passes through `redactEvent` first. What it keeps is an allowlist:
 *
 * - The query string goes. It is how an identifier reaches this app today:
 *   the invitation link's `?invite=<tokenId>` is in the address for the first
 *   page view, before the invitation hook strips it.
 * - The fragment goes. This app does not route by hash.
 * - The path is kept only when it is one of the app's own routes (`/`,
 *   `/changelog`). Projects are never in the path (the tabs are state, not
 *   routes), but any other path (a mistyped or pasted address, which the
 *   framed 404 answers) has every segment replaced with `[id]`, so an address
 *   nobody planned for is sent as its shape, never its text.
 *
 * The event itself is always returned, so the visit is still counted.
 *
 * Why `@vercel/analytics/react` and not `/next`: Vercel's script sends two
 * addresses, the URL (`o`, which passes through `beforeSend`) and the route
 * (`dp`, which does not). The `/next` wrapper derives the route from the
 * router's dynamic params, and a path with none (the framed 404) is sent as
 * its route verbatim, so a pasted `/V1StGXR8` would reach Vercel in `dp`
 * whatever `beforeSend` did. Here the route and path are given explicitly,
 * both already redacted; the React component then turns off the script's
 * own history tracking and sends a page view whenever the path changes.
 */

export const ID_PLACEHOLDER = '[id]';

/** The app's routes, as their paths. Every other path is redacted. */
export const KNOWN_ROUTES: ReadonlySet<string> = new Set(['/', '/changelog']);

export function redactPath(pathname: string): string {
  const segments = pathname.split('/').filter((s) => s !== '');
  const path = `/${segments.join('/')}`;
  if (KNOWN_ROUTES.has(path)) return path;
  return `/${segments.map(() => ID_PLACEHOLDER).join('/')}`;
}

export function redactUrl(href: string): string {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    // Not an address Vercel's script would send; send nothing of it.
    return `/${ID_PLACEHOLDER}`;
  }
  url.search = '';
  url.hash = '';
  url.pathname = redactPath(url.pathname);
  return url.toString();
}

/** Applied to every event type: page views and custom events alike. */
export function redactEvent(event: BeforeSendEvent): BeforeSendEvent {
  return { ...event, url: redactUrl(event.url) };
}

export function SiteAnalytics() {
  const redacted = redactPath(usePathname() ?? '/');
  return <Analytics framework="next" route={redacted} path={redacted} beforeSend={redactEvent} />;
}
