// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/** What SPERT® CFD puts into the suite's account words (`lib/spert-account.ts`), and the lines that are its own. All William's. */
import { pluralNoun, type AppWords } from '@/lib/spert-account';

export const CFD_WORDS: AppWords = {
  title: 'SPERT® CFD',
  noun: 'project',
  nouns: 'projects',
  Nouns: 'Projects',
  dataPhrase: 'project planning data',
};

const projects = (n: number): string => `${n} ${pluralNoun(n, CFD_WORDS.noun, CFD_WORDS.nouns)}`;

/** The move's result: the account has no room for more colours and archive marks. */
export const prefsLeftText = (n: number): string =>
  `The color and archive of ${projects(n)} didn't come along: your account has reached its limit of 1,000.`;

/** "Keep a copy" was ticked, and this browser had no room to mark it. */
export const unmarkedCopyText = (n: number): string => (n === 1
  ? 'The copy stayed in this browser, but this browser has no room to mark it as a copy.'
  : 'The copies stayed in this browser, but this browser has no room to mark them as copies.');

/** Beside "Keep a copy", when unsent changes moved together with projects of this browser. `n`: those projects. */
export const onlyShownHereText = (n: number): string =>
  `Only the ${projects(n)} shown here when you're signed out can be kept. The others leave this browser.`;
