// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * One load of the whole page, `AppShell` with its real contexts, over `fake-suite`. A test calls the mocks itself
 * (they are hoisted): the three `page-load.ts` names, and
 *
 *   vi.mock('next/navigation', async () => (await import('@/lib/account/__tests__/load-app')).navigation)
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import { settle, world } from './fake-suite';

// The first load of a file imports the whole app: 3 s alone, more beside other files. A test that ran out of time
// would go on underneath the next one, and fail it too. A `beforeEach` that loads the page needs as long.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const router = { push: () => {}, replace: () => {} };
const noQuery = new URLSearchParams();
/** `next/navigation` at "/". As Next's own, each hook answers with the same object at every render. */
export const navigation = { usePathname: () => '/', useRouter: () => router, useSearchParams: () => noQuery };

/** Several short scopes: React holds the renders of one `act` until it ends, so one long one would run no effect. */
export async function pageSettles(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(settle);
}

/** The page goes: `pagehide` is what the browser tells it; `killed` is a page that hears nothing. */
export function closeApp({ killed = false } = {}): void {
  if (!killed) act(() => { window.dispatchEvent(new Event('pagehide')); });
  world().closePage();
  cleanup();
}

export async function loadApp() {
  vi.resetModules();
  const { AppShell } = await import('@/components/app-shell');
  const session = await import('../session');
  const { getSession } = await import('../store');
  render(<AppShell />);
  await pageSettles();
  return { ...session, getSession };
}

export const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
export async function click(name: string | RegExp, inside?: HTMLElement): Promise<void> {
  fireEvent.click(inside ? within(inside).getByRole('button', { name }) : button(name));
  await pageSettles();
}
/** The projects on the screen, in their order. */
export const tiles = (): string[] =>
  screen.queryAllByRole('button', { name: /^Open CFD for / }).map((b) => b.getAttribute('aria-label')!.slice('Open CFD for '.length));
