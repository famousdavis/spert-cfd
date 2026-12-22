// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { ACCOUNT_VERSION } from '../spert-account';

// Vendored, never edited here: the file is spert-suite-docs/suite/frame/spert-account.ts,
// changed there with its version, then copied into every app.
it('spert-account.ts is the suite’s file, byte for byte, at version 2', () => {
  const file = readFileSync(join(__dirname, '../spert-account.ts'));
  expect(createHash('md5').update(file).digest('hex')).toBe('92b4b85e8e0f9dc1933775d96ffab478');
  expect(ACCOUNT_VERSION).toBe('2');
});
