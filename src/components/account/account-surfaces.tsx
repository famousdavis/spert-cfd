// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { useSession } from '@/contexts/auth-context';
import { AccountDialog } from './account-dialog';
import { UploadDialog } from './upload-dialog';

/** The account's dialogs, and the line that tells a screen reader of a sign-out, on every page of the app. */
export function AccountSurfaces() {
  const { announcement } = useSession();
  return (
    <>
      <p className="sr-only" aria-live="polite" aria-atomic="true" data-account-status="">{announcement}</p>
      <AccountDialog />
      <UploadDialog />
    </>
  );
}
