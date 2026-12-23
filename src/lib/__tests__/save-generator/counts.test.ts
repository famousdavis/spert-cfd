// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// One of the generator's five scopes: see `sequence.ts` for what is judged.
import { expect, it, vi } from 'vitest';

vi.mock('firebase/firestore', async () => (await import('../fake-account')).firestore);
vi.mock('@/lib/callables', () => ({}));

import { type Scope } from './events';
import { expectNoFailure, RANGE, setUp, TIME_LIMIT } from './run';

const SCOPE: Scope = { stale: false, faults: true, replace: false, create: false, holds: false, kinds: ['count', 'back'] };

setUp();

it('faults: counts, and changes back to a count given before', async () => {
  const met = await expectNoFailure(SCOPE, RANGE);
  expect(met.named, 'how often: named').toBeGreaterThan(10000);
  expect(met.unanswered, 'how often: unanswered').toBeGreaterThan(10000);
  expect(met.readsRefused, 'how often: readsRefused').toBeGreaterThan(400);
  expect(met.viewers, 'how often: viewers').toBeGreaterThan(3000);
  expect(met.accessLostDuringRead, 'how often: accessLostDuringRead').toBeGreaterThan(20);
}, TIME_LIMIT);
