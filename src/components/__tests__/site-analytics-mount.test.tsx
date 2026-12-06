// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

/**
 * Vercel's script sends the route (`dp`) beside the URL (`o`), and only the
 * URL passes through `beforeSend`. So the route SiteAnalytics hands the real
 * SDK must already be redacted. Read here from the SDK's own queue
 * (`window.vaq`), which the script drains when it loads; jsdom never loads it.
 * v0.26.0.
 */

let pathname = '/';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));

type Va = Window & { va?: unknown; vaq?: [string, unknown?][]; vai?: boolean };
const w = window as Va;

beforeEach(() => {
  delete w.va;
  delete w.vaq;
  delete w.vai;
  document.head.innerHTML = '';
});
afterEach(cleanup);

async function mount(path: string) {
  pathname = path;
  const { SiteAnalytics, redactEvent } = await import('../site-analytics');
  render(<SiteAnalytics />);
  return { queue: w.vaq ?? [], redactEvent };
}

const pageviews = (queue: [string, unknown?][]) =>
  queue.filter(([name]) => name === 'pageview').map(([, props]) => props);

describe('SiteAnalytics hands the SDK a redacted route', () => {
  it('an unknown path (a pasted project id) is sent as [id], route and path alike', async () => {
    const { queue } = await mount('/V1StGXR8');
    expect(pageviews(queue)).toEqual([{ route: '/[id]', path: '/[id]' }]);
  });

  it('a deeper unknown path has every segment replaced', async () => {
    const { queue } = await mount('/projects/V1StGXR8/cfd');
    expect(pageviews(queue)).toEqual([{ route: '/[id]/[id]/[id]', path: '/[id]/[id]/[id]' }]);
  });

  it('the app\'s own routes are sent as they are', async () => {
    expect(pageviews((await mount('/')).queue)).toEqual([{ route: '/', path: '/' }]);
    cleanup();
    delete w.vaq;
    expect(pageviews((await mount('/changelog')).queue)).toEqual([{ route: '/changelog', path: '/changelog' }]);
  });

  it('registers redactEvent as the SDK\'s beforeSend', async () => {
    const { queue, redactEvent } = await mount('/');
    const before = queue.filter(([name]) => name === 'beforeSend').map(([, fn]) => fn);
    expect(before.length).toBeGreaterThan(0);
    expect(before.every((fn) => fn === redactEvent)).toBe(true);
  });
});
