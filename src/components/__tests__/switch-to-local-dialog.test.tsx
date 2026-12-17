// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// v0.26.1 (ACCT26, R3): the approved words, whole, so no edit to the sentence
// around them can drop a space or a quote unseen.
import { it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SwitchToLocalDialog } from '../switch-to-local-dialog';

it('says that a changed copy is kept too', () => {
  render(<SwitchToLocalDialog projectCount={1} onKeepLocalCopy={async () => {}} onDiscard={() => {}} onCancel={() => {}} />);
  expect(screen.getByText('Keep Local Copy', { selector: 'strong' }).parentElement!.textContent).toBe(
    'Keep Local Copy copies your cloud projects into this browser. If you\'ve changed a copy you kept here before, it\'s kept too, with "(copy)" after its name. Discard leaves them in the cloud (accessible on re-sign-in) but clears this browser\'s active-project pointer.',
  );
});
