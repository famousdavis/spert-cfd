// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/auth-context';
import { LS_SUPPRESS_LS_WARNING } from '@/lib/constants';

/**
 * The local-storage caution. Shown on each page load while signed out,
 * unless the user turned it off. "Got it" hides it until the next page load.
 * v0.17.0: the only permanent off-switch is "Warn me on startup when using
 * local storage" (Settings); the inline
 * "Don't show again" checkbox is gone.
 */
export function LocalStorageWarningBanner() {
  const { status } = useAuth();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const suppressed = localStorage.getItem(LS_SUPPRESS_LS_WARNING);
    if (suppressed !== 'true') {
      setVisible(true); // eslint-disable-line react-hooks/set-state-in-effect -- SSR-safe deferred load from localStorage
    }
  }, []);

  // Only once it is settled that this browser's projects are the ones on the screen (v0.27.0).
  if (status !== 'signedOut') return null;
  if (!visible) return null;

  const handleDismiss = () => setVisible(false);

  return (
    // v0.22.0 (FRAME26): the frame's caution notice, in the notices slot.
    <div className="sf-notice sf-notice--caution">
      <p className="flex-1">
        <strong>Your data exists only in this browser</strong> and can be lost
        without warning. Export at the end of every session to protect your work.
      </p>
      <button type="button" onClick={handleDismiss} className="sf-notice-dismiss">
        Got it
      </button>
    </div>
  );
}
