// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import type { StorageDriver } from '@/lib/storage-driver';
import { useSession } from './auth-context';

/**
 * Where the page reads and writes: this browser when signed out, the account when signed in (v0.27.0). There is no
 * storage mode to choose. A new session has a new driver; what the page holds of a driver goes with it.
 */
export function useStorage(): { driver: StorageDriver } {
  return { driver: useSession().driver };
}
