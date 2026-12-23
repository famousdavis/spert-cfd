// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// A build without Firebase has no Connect AI at all (v0.28.0), and the server draws no button before the page is live.
import { afterEach, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';

const lib = vi.hoisted(() => ({ present: false }));
vi.mock('firebase/firestore', async () => (await import('@/lib/account/__tests__/fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('@/lib/account/__tests__/fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => {
  const real = (await import('@/lib/account/__tests__/fake-suite')).firebaseLib({});
  return { ...real, get auth() { return lib.present ? real.auth : null; }, get db() { return lib.present ? real.db : null; } };
});
vi.mock('next/navigation', async () => (await import('@/lib/account/__tests__/load-app')).navigation);

import { newWorld } from '@/lib/account/__tests__/fake-suite';
import { closeApp, loadApp } from '@/lib/account/__tests__/load-app';
import { aProject, putInBrowser } from '@/lib/account/__tests__/page-load';

const group = () => [...document.querySelector('[data-sf="nav-app"]')!.children].map((c) => c.textContent);

afterEach(closeApp);

it('without Firebase the row has no Connect AI, and the page works', async () => {
  newWorld();
  putInBrowser(aProject('p1', 'Checkout'));
  lib.present = false;
  await loadApp();
  expect(group()[0]).toBe('Settings');
  expect(document.body.textContent).toContain('Checkout');
});

it('with Firebase it does; the server\'s own drawing has none', async () => {
  newWorld();
  lib.present = true;
  vi.resetModules();
  const { AppShell } = await import('@/components/app-shell');
  expect(renderToString(<AppShell />)).not.toContain('Connect AI');
  await loadApp();
  expect(group()[0]).toBe('Connect AI');
});
