// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * The faults the scopes meet too seldom to be sure of. Each case is the
 * shortest sequence that shows one, found with the fault put back in the driver
 * (the word above it names the fault); here the driver must give no failure.
 * A sequence says what happens in numbers `sequence.ts` reads: a change there
 * can make a case say nothing, so put the fault back after one.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('firebase/firestore', async () => (await import('../fake-account')).firestore);
vi.mock('@/lib/callables', () => ({}));

import { ALL_KINDS, type Event, type Scope } from './events';
import { expectNoFailure, setUp } from './run';
import { Sequence } from './sequence';

const faults: Scope = { stale: false, faults: true, replace: false, create: false, holds: false, kinds: ALL_KINDS };
const renders: Scope = { ...faults, stale: true, replace: true, holds: true };
const SCOPES = { faults, renders, create: { ...renders, create: true }, counts: { ...faults, kinds: ['count', 'back'] } } satisfies Record<string, Scope>;

const CASES: Array<[string, keyof typeof SCOPES, Event[]]> = [
  // was-not-the-accounts
  ["a value typed when a collaborator's equal one is on the screen takes the place of theirs", 'renders', [
    ['deliver', 0.7672, 0.4632, 0.8535],
    ['edit', 0.5883, 0.5569, 0.4841],
    ['other', 0.7313, 0.3031, 0.4745],
    ['edit', 0.1135, 0.6034, 0.8645],
    ['deliver', 0.6257, 0.2403, 0.1499],
    ['edit', 0.1377, 0.0291, 0.5523],
  ]],
  // added-deleted-stays
  ['a day added here, given up in part and then deleted, leaves nothing behind', 'faults', [
    ['edit', 0.9686, 0.246, 0.6916],
    ['timer', 0.2251, 0.6408, 0.6829],
    ['edit', 0.7756, 0.1731, 0.1489],
    ['step', 0.4201, 0.797, 0.6371],
    ['edit', 0.6725, 0.1926, 0.8036],
  ]],
  // giveup-by-key
  ['a value typed while a save is being refused does not go with the refused save', 'renders', [
    ['other', 0.2501, 0.1436, 0.0052],
    ['edit', 0.9551, 0.3121, 0.6665],
    ['timer', 0.4702, 0.6803, 0.5498],
    ['step', 0.3441, 0.7375, 0.7014],
    ['edit', 0.7415, 0.6395, 0.3439],
    ['step', 0.3484, 0.6717, 0.6331],
  ]],
  // sent-kept-after-commit
  ['after a commit, no value an earlier attempt sent can still be ours on the account', 'renders', [
    ['edit', 0.4042, 0.4576, 0.2279],
    ['timer', 0.3689, 0.946, 0.3082],
    ['step', 0.5031, 0.7058, 0.0928],
    ['step', 0.6976, 0.3421, 0.416],
    ['other', 0.0071, 0.474, 0.2284],
    ['edit', 0.3979, 0.2714, 0.1724],
    ['edit', 0.5432, 0.2889, 0.3627],
    ['other', 0.4208, 0.0351, 0.2592],
    ['step', 0.5003, 0.4082, 0.8132],
    ['step', 0.3575, 0.1056, 0.8413],
  ]],
  // copied-over-shown
  ['a day Add Row copied, which a collaborator added and deleted meanwhile, does not come back with the wrong count', 'renders', [
    ['deliver', 0.9702, 0.4262, 0.0831],
    ['edit', 0.9835, 0.0115, 0.6621],
    ['other', 0.734, 0.9817, 0.5959],
    ['deliver', 0.892, 0.5357, 0.8903],
    ['other', 0.6902, 0.3068, 0.7345],
    ['timer', 0.8719, 0.4284, 0.4676],
    ['step', 0.2979, 0.6655, 0.6563],
  ]],
  // copied-is-named
  ['a count Add Row copied is never named as not saved', 'renders', [
    ['edit', 0.9024, 0.6053, 0.6872],
    ['other', 0.6885, 0.2537, 0.6644],
    ['edit', 0.2485, 0.5076, 0.0703],
    ['timer', 0.0638, 0.8604, 0.9974],
    ['other', 0.6718, 0.8202, 0.322],
    ['step', 0.8869, 0.5767, 0.5815],
    ['step', 0.3825, 0.1604, 0.4483],
    ['step', 0.8924, 0.9425, 0.2532],
  ]],
  // giveup-file-was
  ["a Replace that landed unanswered and is then given up: what was typed since replaces the file's values", 'renders', [
    ['edit', 0.1501, 0.8111, 0.9777],
    ['timer', 0.1064, 0.73, 0.1842],
    ['step', 0.9389, 0.6126, 0.1442],
    ['deliver', 0.7736, 0.0697, 0.6407],
    ['step', 0.1922, 0.3728, 0.9385],
    ['timer', 0.5195, 0.0573, 0.1283],
    ['edit', 0.2555, 0.4667, 0.3043],
    ['step', 0.4387, 0.2492, 0.6313],
    ['deliver', 0.9187, 0.0179, 0.239],
  ]],
  // reshown-row-order
  ['a state added and changed while a Replace is out: a value taken back there is none', 'renders', [
    ['edit', 0.932, 0.8254, 0.9953],
    ['timer', 0.5399, 0.0453, 0.375],
    ['edit', 0.1136, 0.0928, 0.9129],
    ['edit', 0.9508, 0.8781, 0.9363],
    ['edit', 0.8889, 0.209, 0.9464],
    ['step', 0.6193, 0.4024, 0.4318],
  ]],
  // retry-stopped-by-rest
  ['a change taken back with a check of the account still due: the check is made', 'renders', [
    ['edit', 0.2666, 0.9473, 0.4501],
    ['other', 0.6114, 0.7589, 0.7049],
    ['deliver', 0.2635, 0.4528, 0.175],
    ['edit', 0.1647, 0.2529, 0.5395],
    ['timer', 0.556, 0.9174, 0.1174],
  ]],
  // no-read-after-give-up
  ['a save refused before the page heard what it had read: the account is read, and shown', 'renders', [
    ['other', 0.2612, 0.5624, 0.0579],
    ['edit', 0.643, 0.0181, 0.7694],
    ['deliver', 0.046, 0.3499, 0.3632],
    ['other', 0.6012, 0.4617, 0.7061],
  ]],
  // read-dropped-with-the-save
  ['a save refused with a version read and not yet shown: that version is shown', 'renders', [
    ['other', 0.3215, 0.3194, 0.0097],
    ['deliver', 0.2555, 0.467, 0.637],
    ['step', 0.4041, 0.7676, 0.8977],
  ]],
  // contention-not-shown
  ["an attempt that met another's save: the screen shows what is left", 'renders', [
    ['other', 0.5145, 0.4907, 0.7118],
    ['edit', 0.1121, 0.4746, 0.5193],
    ['timer', 0.8254, 0.719, 0.083],
    ['step', 0.9818, 0.5992, 0.0318],
    ['edit', 0.8963, 0.1572, 0.8866],
    ['step', 0.8253, 0.9672, 0.5283],
    ['edit', 0.6149, 0.671, 0.2853],
    ['step', 0.129, 0.5475, 0.4396],
    ['step', 0.9985, 0.9344, 0.7238],
    ['other', 0.1939, 0.7585, 0.5087],
    ['edit', 0.6542, 0.226, 0.323],
    ['step', 0.7484, 0.2805, 0.5109],
    ['deliver', 0.4008, 0.5938, 0.2831],
  ]],
  // copied-edit-lost
  ["the count of a copied day typed again: it is the person's, and is saved", 'renders', [
    ['other', 0.9036, 0.7569, 0.5735],
    ['deliver', 0.5266, 0.0766, 0.1007],
    ['edit', 0.9271, 0.0574, 0.6947],
    ['deliver', 0.3758, 0.2299, 0.4886],
    ['render', 0.9323, 0.6234, 0.947],
    ['edit', 0.9896, 0.1328, 0.3109],
    ['step', 0.0527, 0.8954, 0.0713],
  ]],
  // back-forgets-sent
  ['a count taken back after it was sent is still known as ours on the account', 'faults', [
    ['deliver', 0.6382, 0.6199, 0.8166],
    ['edit', 0.9173, 0.4008, 0.6771],
    ['timer', 0.5777, 0.7474, 0.9617],
    ['edit', 0.0967, 0.9213, 0.2358],
    ['other', 0.132, 0.9226, 0.2875],
    ['deliver', 0.9971, 0.9622, 0.2177],
    ['step', 0.4991, 0.8506, 0.6926],
    ['edit', 0.208, 0.5476, 0.775],
    ['edit', 0.2422, 0.8166, 0.7362],
  ]],
  // stale-hold-stays
  ['a day added and deleted again: the copy a page close left goes', 'renders', [
    ['edit', 0.858, 0.8406, 0.5665],
    ['hide', 0.0401, 0.486, 0.0468],
    ['timer', 0.5689, 0.2376, 0.0771],
    ['edit', 0.777, 0.0632, 0.7522],
    ['hide', 0.338, 0.5397, 0.3067],
  ]],
  // changed-back-after-commit
  ['two changes that end where the commit left the value: nothing is written over a newer one', 'renders', [
    ['edit', 0.4042, 0.4576, 0.2279],
    ['timer', 0.3689, 0.946, 0.3082],
    ['step', 0.5031, 0.7058, 0.0928],
    ['step', 0.6976, 0.3421, 0.416],
    ['other', 0.0071, 0.474, 0.2284],
    ['edit', 0.3979, 0.2714, 0.1724],
    ['edit', 0.5432, 0.2889, 0.3627],
    ['other', 0.4208, 0.0351, 0.2592],
    ['step', 0.5003, 0.4082, 0.8132],
    ['step', 0.3575, 0.1056, 0.8413],
  ]],
  // giveup-addition
  ['a count typed in an added day after its save was refused keeps the day', 'faults', [
    ['edit', 0.1576, 0.1835, 0.1339],
    ['edit', 0.9836, 0.3188, 0.6629],
    ['timer', 0.4706, 0.396, 0.3272],
    ['edit', 0.8163, 0.8178, 0.4208],
    ['step', 0.4039, 0.3086, 0.2372],
    ['step', 0.8914, 0.2051, 0.4667],
    ['step', 0.3376, 0.2187, 0.7301],
  ]],
  // later-change-not-with-it
  ["a value that gave way to a collaborator's takes the one typed since with it", 'renders', [
    ['edit', 0.5469, 0.6135, 0.9556],
    ['timer', 0.6453, 0.3886, 0.74],
    ['other', 0.0497, 0.766, 0.4512],
    ['step', 0.386, 0.8096, 0.2732],
    ['edit', 0.4393, 0.5176, 0.4763],
    ['step', 0.165, 0.7782, 0.2796],
    ['timer', 0.9211, 0.7067, 0.0782],
    ['step', 0.4646, 0.8702, 0.0026],
    ['edit', 0.1334, 0.9352, 0.4706],
    ['edit', 0.6677, 0.4761, 0.6686],
  ]],
  // named-unchecked
  ["a Replace given while a save is out: no change of the save's is named", 'renders', [
    ['edit', 0.9531, 0.7828, 0.6158],
    ['timer', 0.1193, 0.4674, 0.8831],
    ['step', 0.9204, 0.9934, 0.7206],
    ['step', 0.3125, 0.2253, 0.2357],
    ['other', 0.7621, 0.7615, 0.5908],
    ['timer', 0.4233, 0.9464, 0.5705],
    ['step', 0.2327, 0.2133, 0.5613],
    ['edit', 0.3635, 0.6598, 0.9862],
    ['hide', 0.8921, 0.9738, 0.91],
  ]],
  // told-though-given-again
  ['a change named and then given again is told once', 'renders', [
    ['step', 0.3312, 0.7951, 0.8762],
    ['edit', 0.5509, 0.1906, 0.0266],
    ['timer', 0.134, 0.7637, 0.5767],
    ['edit', 0.6168, 0.3485, 0.9757],
    ['edit', 0.5659, 0.9861, 0.6149],
    ['step', 0.4036, 0.942, 0.3392],
    ['step', 0.4683, 0.658, 0.9002],
  ]],
];

setUp();

describe('a sequence that a fault once failed', () => {
  it.each(CASES)('%s', async (_what, scope, events) => {
    const failure = await new Sequence(events, SCOPES[scope]).run();
    expect(failure && `${failure.kind}: ${failure.why}\n${failure.trace.join('\n')}`).toBeNull();
  });
});

/** Here the driver was right, and an earlier check in `sequence.ts` was not. */
describe('a sequence that a check once failed', () => {
  it.each<[string, Scope, number, number]>([
    ['an added day given up whole, the same count typed in it since: it is still the person\'s', faults, 640217, 29236],
    ['a day deleted, added again and given up, a count typed in it since: it is still the person\'s', renders, 8800412, 96408],
    ['what the person replaced is the version the page was given, not the last one that arrived', faults, 48271, 2652],
  ])('%s', async (_what, scope, seed, from) => {
    await expectNoFailure(scope, { seed, runs: 1, from });
  });
});
