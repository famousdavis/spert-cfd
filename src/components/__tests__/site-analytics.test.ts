// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { redactEvent, redactUrl } from '../site-analytics';

/**
 * Privacy Policy 1.5 §2.8 says page addresses reach Vercel "with any query
 * string or project identifier removed". If an identifier gets through, that
 * sentence is false. v0.26.0.
 *
 * The app's addresses that carry an identifier, read from the router and the
 * invitation mailer (landing page functions/src/emailTemplates.tsx):
 *
 * - `/?invite=<tokenId>`, the invitation link, a Firestore document id.
 *
 * No path carries one: the routes are `/` and `/changelog`, and the tabs
 * (Projects, CFD, Settings, About) and the open project are state, not URL.
 * Any other path is answered by the framed 404 and is redacted to `[id]`
 * segments, so a pasted address cannot carry an id through.
 */

const ORIGIN = 'https://cfd.spertsuite.com';

describe('redactUrl: the addresses that carry an identifier', () => {
  it('the invitation link loses its token, and any other query and fragment', () => {
    expect(redactUrl(`${ORIGIN}/?invite=Xq7f2LmN9pRtUv3WyZ01&utm_source=email#top`)).toBe(`${ORIGIN}/`);
  });

  it('an unknown one-segment path (a project id pasted into the address) becomes [id]', () => {
    expect(redactUrl(`${ORIGIN}/V1StGXR8?invite=abc123#frag`)).toBe(`${ORIGIN}/[id]`);
  });

  it('an unknown deeper path has every segment replaced, the known route name included', () => {
    expect(redactUrl(`${ORIGIN}/projects/V1StGXR8/cfd?invite=abc123#x`)).toBe(`${ORIGIN}/[id]/[id]/[id]`);
    expect(redactUrl(`${ORIGIN}/changelog/V1StGXR8?invite=abc123`)).toBe(`${ORIGIN}/[id]/[id]`);
  });

  it('an encoded segment is replaced whole, not decoded and kept', () => {
    expect(redactUrl(`${ORIGIN}/a%2Fb%3Finvite%3Dabc123`)).toBe(`${ORIGIN}/[id]`);
  });
});

describe('redactUrl: addresses that carry none', () => {
  it('the root is unchanged', () => {
    expect(redactUrl(`${ORIGIN}/`)).toBe(`${ORIGIN}/`);
  });

  it('the changelog is unchanged', () => {
    expect(redactUrl(`${ORIGIN}/changelog`)).toBe(`${ORIGIN}/changelog`);
  });

  it('a known route keeps its path but loses its query and fragment', () => {
    expect(redactUrl(`${ORIGIN}/changelog?invite=abc123#v0-26-0`)).toBe(`${ORIGIN}/changelog`);
  });

  it('a local or preview origin is kept as it is', () => {
    expect(redactUrl('http://localhost:3000/?invite=abc123')).toBe('http://localhost:3000/');
  });

  it('an address that does not parse sends nothing of itself', () => {
    expect(redactUrl('not a url ?invite=abc123')).toBe('/[id]');
  });
});

describe('redactEvent', () => {
  it('redacts page views and custom events alike, and never drops the event', () => {
    const view = redactEvent({ type: 'pageview', url: `${ORIGIN}/?invite=abc123` });
    expect(view).toEqual({ type: 'pageview', url: `${ORIGIN}/` });
    const custom = redactEvent({ type: 'event', url: `${ORIGIN}/V1StGXR8?invite=abc123` });
    expect(custom).toEqual({ type: 'event', url: `${ORIGIN}/[id]` });
  });
});

describe('where the SDK is mounted', () => {
  it('the root layout mounts the redacting wrapper, never a bare <Analytics />', () => {
    const layout = readFileSync('src/app/layout.tsx', 'utf8');
    expect(layout).toContain('<SiteAnalytics />');
    expect(layout).not.toMatch(/<Analytics\b/);
    expect(layout).not.toContain('@vercel/analytics');
  });

  it('@vercel/analytics is imported in exactly one file, the wrapper', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) files.push(full);
      }
    };
    walk('src');
    const importers = files.filter((f) => /from\s+['"]@vercel\/analytics/.test(readFileSync(f, 'utf8')));
    // The wrapper itself must be found: an empty list would mean the sweep looked nowhere.
    expect(importers).toEqual([path.join('src', 'components', 'site-analytics.tsx')]);
  });
});
