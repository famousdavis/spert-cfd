// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { INVITATIONS_ENABLED } from '@/lib/feature-flags';
import {
  captureInviteTokenFromUrl,
  SESSION_KEY,
  QUERY_PARAM,
} from '@/lib/invite-capture';
import { INVITE_CLAIM_SETTLED_EVENT } from '@/lib/invite-claim-event';
import type { ClaimedInvitation, InviteClaimSettledDetail } from '@/lib/firebase';
import { THIS_APP_ID, UNTITLED, appDisplayName } from '@/lib/claim-wording';

// The last resort after sign-in (Lesson 7): with no answer from the claim
// within this window, the banner says so. 30 seconds matches the suite. Since
// v0.25.3 (WI-3 ruling R17) it runs ONLY from 'claiming'. Until then it ran
// from 'pre_auth' (Lesson 59's walk-away dismissal) and deleted the invite key
// 30 s after landing, so a first sign-in slower than that (the Terms, the
// Microsoft popup, MFA) arrived with no key and its claim was never shown.
const GRACE_MS = 30_000;

export type InvitationLandingState =
  | { kind: 'idle' }
  | { kind: 'pre_auth'; tokenId: string }
  | { kind: 'claiming'; tokenId: string }
  | { kind: 'claimed'; modelNames: string[] }
  | { kind: 'claimed_elsewhere'; apps: string[] }
  | { kind: 'failed'; settled: InviteClaimSettledDetail | null };

export interface ModelsChangedHandlerDeps {
  setState: (next: InvitationLandingState) => void;
  sessionStorage: Pick<Storage, 'getItem' | 'removeItem'>;
}

/**
 * Files a `spert:models-changed` answer (v0.25.3, WI-3). The server claims every
 * SPERT app's pending invitations for the address and returns them all, so the
 * filter key is the callable's appId (`THIS_APP_ID`, 'spertcfd'), never the
 * consent id ('spert-cfd'). Any row for this app is 'claimed', a blank or
 * missing name showing as "Untitled" (ruling R9); otherwise
 * 'claimed_elsewhere', its apps de-duplicated in claim order. `null` for no
 * rows at all.
 */
export function fileClaimedRows(
  rows: readonly Partial<ClaimedInvitation>[],
): Extract<InvitationLandingState, { kind: 'claimed' | 'claimed_elsewhere' }> | null {
  if (rows.length === 0) return null;
  const mine = rows.filter((r) => r.appId === THIS_APP_ID);
  if (mine.length > 0) {
    return {
      kind: 'claimed',
      modelNames: mine.map((r) => (typeof r.modelName === 'string' && r.modelName.trim() ? r.modelName : UNTITLED)),
    };
  }
  return { kind: 'claimed_elsewhere', apps: [...new Set(rows.map((r) => appDisplayName(String(r.appId))))] };
}

/**
 * The sign-in edge: 'pre_auth' → 'claiming' when a user is signed in. Anything
 * else stays, so a settlement that arrived while still 'pre_auth' is never
 * overwritten.
 */
export function authEdge(
  state: InvitationLandingState,
  signedIn: boolean,
): InvitationLandingState | null {
  if (state.kind === 'pre_auth' && signedIn) return { kind: 'claiming', tokenId: state.tokenId };
  return null;
}

function consume(store: Pick<Storage, 'removeItem'>): void {
  try {
    store.removeItem(SESSION_KEY);
  } catch {
    // sessionStorage unavailable — non-fatal.
  }
}

// Pure handler for `spert:models-changed`. Extracted from the hook so the
// SESSION_KEY gate (Lesson 27) can be unit-tested without renderHook.
//
// The SESSION_KEY presence check MUST be the first line (kept by WI-3 ruling
// R1). Without it, a user signing in normally (no invite link in this session)
// but with claimable pending invitations would see a banner nobody asked for.
// The claimed projects still appear in the project list either way. Gated on
// the KEY, never the state: the claim fires before setUser, so its answer can
// arrive while the hook is still 'pre_auth'.
export function handleModelsChanged(
  evt: Event,
  deps: ModelsChangedHandlerDeps,
): void {
  if (!deps.sessionStorage.getItem(SESSION_KEY)) return;
  const detail = (evt as CustomEvent<{ claimed?: Partial<ClaimedInvitation>[] } | null>).detail;
  const filing = fileClaimedRows(detail?.claimed ?? []);
  if (filing === null) return;
  consume(deps.sessionStorage);
  deps.setState(filing);
}

// Pure handler for `spert:invite-claim-settled` (v0.25.3, WI-3): no rows, or
// refused. Key-gated as above: without the link, a sign-in is never told that
// no invitation was found (ruling R1).
export function handleClaimSettled(
  evt: Event,
  deps: ModelsChangedHandlerDeps,
): void {
  if (!deps.sessionStorage.getItem(SESSION_KEY)) return;
  const detail = (evt as CustomEvent<InviteClaimSettledDetail | null>).detail;
  if (!detail) return;
  consume(deps.sessionStorage);
  deps.setState({ kind: 'failed', settled: detail });
}

/**
 * Manages the ?invite=tokenId landing flow on Next.js App Router.
 *
 *  1. On mount, if the URL carries ?invite=, persist the token to
 *     sessionStorage (so it survives the OAuth popup round-trip and
 *     the Terms dialog), strip the param via the App Router so
 *     reloads don't replay the banner, and
 *     surface a 'pre_auth' state so the shell can render a banner with
 *     sign-in CTAs.
 *  2. Once the user signs in, 'pre_auth' becomes 'claiming'. The session
 *     has fired the claim (lib/claim-pending-invitations.ts), BEFORE
 *     the page shows the user, and its answer arrives as one of two window events, possibly
 *     while this hook is still 'pre_auth':
 *       `spert:models-changed`       → 'claimed' (rows for this app) or
 *                                      'claimed_elsewhere' (rows, none here)
 *       `spert:invite-claim-settled` → 'failed' (no rows, or refused)
 *     Both are gated on the invite KEY, never the state, and each consumes
 *     the key. With no answer 30 s after 'claiming' began, 'failed' with no
 *     detail (the timeout wording).
 *  3. If the user dismisses the banner, the hook returns 'idle' until
 *     the next claim event. An ending of the session also returns to 'idle',
 *     from every state. Since v0.27.0 it does not use the key up: the session clears it
 *     at a sign-out by choice and at a change of person, and at no other ending.
 *
 * Six states since v0.25.3 (WI-3): idle, pre_auth, claiming, claimed,
 * claimed_elsewhere, failed. Until then there were three, and every failed
 * or missing claim simply made the banner disappear at sign-in.
 *
 * Behind INVITATIONS_ENABLED — short-circuits to 'idle' when the
 * flag is off, so production is unchanged.
 *
 * v0.27.0: the link changes nothing else. Signed in, the page shows the account,
 * so an accepted project is in the list by itself.
 *
 * App Router note: usePathname() / useSearchParams() require the
 * consuming component tree to be wrapped in <Suspense> at build
 * time, otherwise `next build` fails. AppShell mounts the Suspense
 * boundary around the InvitationBannerHost.
 */
export function useInvitationLanding(): {
  state: InvitationLandingState;
  dismiss: () => void;
} {
  const { user, status } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [state, setState] = useState<InvitationLandingState>({ kind: 'idle' });

  // v0.27.0: what is said here is one session's: at every ending, a change of
  // person included, it goes, in the same render as the person. The effect 2)
  // below then shows the invitation again when the session kept its key.
  const uid = user?.uid ?? null;
  const [uidSeen, setUidSeen] = useState(uid);
  if (uidSeen !== uid) {
    setUidSeen(uid);
    if (uidSeen !== null) setState({ kind: 'idle' });
  }

  // 1) The sign-in edge (authEdge): 'pre_auth' → 'claiming' once the user is
  //    set. Until v0.25.3 it went to 'idle', so every claim that did not
  //    succeed made the banner vanish at sign-in.
  //    Only 'pre_auth' moves, so a 'failed' that arrived first stays.
  useEffect(() => {
    if (!INVITATIONS_ENABLED) return;
    const edge = authEdge(state, user !== null);
    if (edge === null) return;
    // Synchronizing with an external system (auth state); the edge is null
    // again once the new state is in, so this settles in one extra render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState(edge);
  }, [user, state]);

  // 2) Detect ?invite= on first mount (and on URL changes), regardless
  //    of auth state. captureInviteTokenFromUrl handles the
  //    sessionStorage write + idempotent reload behavior; the URL strip
  //    stays here because router.replace requires the App Router context.
  useEffect(() => {
    if (!INVITATIONS_ENABLED) return;
    if (typeof window === 'undefined') return;

    const token = captureInviteTokenFromUrl();

    // Strip ?invite= from the URL if it's still there. captureInviteTokenFromUrl
    // already wrote the token to sessionStorage, so it's safe to lose
    // it from the address bar (and necessary so reloads don't replay
    // the banner).
    if (searchParams?.get(QUERY_PARAM)) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete(QUERY_PARAM);
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : (pathname ?? '/'), {
        scroll: false,
      });
    }

    // R18 (WI-3): a token found with a user ALREADY signed in stays 'idle'.
    // Since SH-1 an existing account is added to the project directly when
    // invited, so it essentially never holds a pending invitation: there is
    // nothing to show, and the project is already listed. A late answer still
    // files, because the listeners gate on the key. While a session is being
    // restored nothing is known yet (v0.27.0).
    if (token && status === 'signedOut') {
      // Synchronizing React state with an external system
      // (sessionStorage + URL param), exactly the use case the React
      // 19 docs describe as legitimate for setState-in-effect. The
      // lint rule fires on the synchronous call but the alternative
      // (lazy useState initializer) is SSR-unsafe in App Router.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState({ kind: 'pre_auth', tokenId: token });
    }
  }, [status, router, pathname, searchParams]);

  // 3) Listen for the claim's answer, dispatched by the claim module that
  //    the session calls. Delegates to the pure handlers above so the
  //    SESSION_KEY gate is unit-testable. Handlers capture only the stable
  //    setter.
  useEffect(() => {
    if (!INVITATIONS_ENABLED) return;
    if (typeof window === 'undefined') return;
    const deps = () => ({ setState, sessionStorage: window.sessionStorage });
    const onChanged = (evt: Event) => handleModelsChanged(evt, deps());
    const onSettled = (evt: Event) => handleClaimSettled(evt, deps());
    window.addEventListener('spert:models-changed', onChanged);
    window.addEventListener(INVITE_CLAIM_SETTLED_EVENT, onSettled);
    return () => {
      window.removeEventListener('spert:models-changed', onChanged);
      window.removeEventListener(INVITE_CLAIM_SETTLED_EVENT, onSettled);
    };
  }, []);

  // 4) The 30-second last resort, from 'claiming' ONLY (ruling R17). Fires only
  //    when no answer came (Functions unavailable, a call that never
  //    returned) and says so. The key is consumed BEFORE setState, so a reload
  //    right after cannot replay the banner (Lesson 59). A settlement leaves
  //    'claiming', and this effect's cleanup clears the timeout.
  //
  //    'pre_auth' has no timer since v0.25.3: the invited banner stays until
  //    its "×", and the key stays in sessionStorage for this tab, however long
  //    the sign-in takes. Lesson 59's walk-away dismissal (a timer from
  //    'pre_auth' that removed the key) is retired here; it deleted the key
  //    of anyone whose first sign-in took longer than 30 s.
  useEffect(() => {
    if (!INVITATIONS_ENABLED) return;
    if (state.kind !== 'claiming') return;
    const timer = setTimeout(() => {
      consume(sessionStorage);
      setState({ kind: 'failed', settled: null });
    }, GRACE_MS);
    return () => clearTimeout(timer);
  }, [state.kind]);

  return {
    state,
    dismiss: () => {
      consume(sessionStorage);
      setState({ kind: 'idle' });
    },
  };
}
