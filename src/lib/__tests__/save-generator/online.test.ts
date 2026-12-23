// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// One of the generator's five scopes: see `sequence.ts` for what is judged.
import { expect, it, vi } from 'vitest';

vi.mock('firebase/firestore', async () => (await import('../fake-account')).firestore);
vi.mock('@/lib/callables', () => ({}));

import { ALL_KINDS, type Scope } from './events';
import { expectNoFailure, RANGE, setUp, TIME_LIMIT } from './run';

const SCOPE: Scope = { stale: false, faults: false, replace: false, create: false, holds: false, kinds: ALL_KINDS };

setUp();

it('online: a person and a collaborator, every kind of edit but Replace, no failure', async () => {
  const met = await expectNoFailure(SCOPE, RANGE);
  expect(met.contention, 'how often: contention').toBeGreaterThan(5000);
}, TIME_LIMIT);
