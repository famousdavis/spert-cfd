// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// One of the generator's five scopes: see `sequence.ts` for what is judged.
import { expect, it, vi } from 'vitest';

vi.mock('firebase/firestore', async () => (await import('../fake-account')).firestore);
vi.mock('@/lib/callables', () => ({}));

import { ALL_KINDS, type Scope } from './events';
import { expectNoFailure, RANGE, setUp, TIME_LIMIT } from './run';

const SCOPE: Scope = { stale: true, faults: true, replace: true, create: true, holds: true, kinds: ALL_KINDS };

setUp();

it('faults, late renders, Replace and holds, with the project\'s create still out', async () => {
  const met = await expectNoFailure(SCOPE, RANGE);
  expect(met.named, 'how often: named').toBeGreaterThan(1000);
  expect(met.unanswered, 'how often: unanswered').toBeGreaterThan(4000);
  expect(met.holds, 'how often: holds').toBeGreaterThan(20000);
}, TIME_LIMIT);
