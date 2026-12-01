// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { useStorage } from '@/contexts/storage-context';
import { INVITATIONS_ENABLED } from '@/lib/feature-flags';
import { LS_INVITE_CLOUD_PENDING } from '@/lib/constants';
import {
  captureInviteTokenFromUrl,
  SESSION_KEY,
  QUERY_PARAM,
} from '@/lib/invite-capture';
import { INVITE_CLAIM_SETTLED_EVENT } from '@/lib/invite-claim-event';
import type { ClaimedInvitation, InviteClaimSettledDetail } from '@/lib/firebase';
import { THIS_APP_ID, UNTITLED, appDisplayName } from '@/lib/claim-wording';

/** Records that an invite link asked for Cloud (v0.19.0, DASH26 R26). */
function requestCloudAtSignIn(): void {
  try {
    localStorage.setItem(LS_INVITE_CLOUD_PENDING, 'true');
  } catch {
    // localStorage unavailable or full: the link then changes nothing, as
    // for a person with local projects.
  }
}

/** Reads and clears an invite link's request for Cloud; true if there was one. */
function takeCloudRequest(): boolean {
  try {
    if (localStorage.getItem(LS_INVITE_CLOUD_PENDING) === null) return false;
    localStorage.removeItem(LS_INVITE_CLOUD_PENDING);
    return true;
  } catch {
    return false;
  }
}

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
 * The sign-in edges: 'pre_auth' → 'claiming' when a user is signed in;
 * 'claiming' → 'idle' when the user signs out (ruling R2). Anything else stays,
 * so a settlement that arrived while still 'pre_auth' is never overwritten.
 */
export function authEdge(
  state: InvitationLandingState,
  signedIn: boolean,
): InvitationLandingState | null {
  if (state.kind === 'pre_auth' && signedIn) return { kind: 'claiming', tokenId: state.tokenId };
  if (state.kind === 'claiming' && !signedIn) return { kind: 'idle' };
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
 *     the consent-modal dance), strip the param via the App Router so
 *     reloads don't replay the banner, record a request for Cloud at the
 *     next sign-in (only when no local projects exist — see below), and
 *     surface a 'pre_auth' state so the shell can render a banner with
 *     sign-in CTAs.
 *  2. Once the user signs in, 'pre_auth' becomes 'claiming'. AuthContext
 *     has fired the claim (lib/claim-pending-invitations.ts), BEFORE
 *     setUser, and its answer arrives as one of two window events, possibly
 *     while this hook is still 'pre_auth':
 *       `spert:models-changed`       → 'claimed' (rows for this app) or
 *                                      'claimed_elsewhere' (rows, none here)
 *       `spert:invite-claim-settled` → 'failed' (no rows, or refused)
 *     Both are gated on the invite KEY, never the state, and each consumes
 *     the key. With no answer 30 s after 'claiming' began, 'failed' with no
 *     detail (the timeout wording).
 *  3. If the user dismisses the banner, the hook returns 'idle' until
 *     the next claim event. Sign-out during 'claiming' also returns to
 *     'idle', consuming the key (ruling R2).
 *
 * Six states since v0.25.3 (WI-3): idle, pre_auth, claiming, claimed,
 * claimed_elsewhere, failed. Until then there were three, and every failed
 * or missing claim simply made the banner disappear at sign-in.
 *
 * Behind INVITATIONS_ENABLED — short-circuits to 'idle' when the
 * flag is off, so production is unchanged.
 *
 * Storage-mode auto-flip is gated on `localProjectCount === 0` (Lessons
 * 7, 28, 53), twice. A user with local projects who clicks an invite link
 * MUST be given a chance to migrate before the cloud-mode preference
 * flips, otherwise their next sign-in renders an apparently-empty
 * project list and the local data appears lost. v0.19.0 (DASH26 R26):
 * the link no longer flips the preference; it records a request, and the
 * flip happens at sign-in only if the local list is STILL empty then.
 * Until v0.18.0 the flip happened at the link, and a first-time invitee
 * who worked locally before signing in went straight to Cloud at sign-in
 * with no upload prompt; their local projects vanished from view. (That
 * life was unreachable while an empty local list re-seeded a sample; R20
 * removed the re-seed.) Project count is passed in by the consumer rather
 * than read inside the hook so the hook stays decoupled from project-list
 * context.
 *
 * App Router note: usePathname() / useSearchParams() require the
 * consuming component tree to be wrapped in <Suspense> at build
 * time, otherwise `next build` fails. AppShell mounts the Suspense
 * boundary around the InvitationBannerHost.
 */
export function useInvitationLanding({
  localProjectCount,
}: {
  localProjectCount: number;
}): {
  state: InvitationLandingState;
  dismiss: () => void;
} {
  const { user } = useAuth();
  const { switchMode, isCloudAvailable } = useStorage();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [state, setState] = useState<InvitationLandingState>({ kind: 'idle' });

  // 1) Detect ?invite= on first mount (and on URL changes), regardless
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
      // Ask for Cloud at sign-in, so that whatever path the user takes to
      // sign in (banner CTA or header AuthChip), they end up in cloud mode
      // and can see the freshly-claimed shared project. Only when the user
      // has no local projects — otherwise the post-sign-in cloud view
      // replaces a populated local list and the data appears to vanish
      // (Lessons 7, 28). Checked again at sign-in (effect 5). The
      // migration prompt path stays available either way: the user can
      // flip modes manually after sign-in.
      if (isCloudAvailable && localProjectCount === 0) requestCloudAtSignIn();
    }

    // R18 (WI-3, documented, not fixed): a token found with a user ALREADY
    // signed in stays 'idle'. That happens in stored Cloud mode, where the
    // banner mounts only after auth, the cloud driver and the first list read,
    // so the claim (fired before setUser) may already have answered with no
    // one listening. Going to 'claiming' here would then time out to a false
    // "couldn't confirm". Since SH-1 an existing account is added to the
    // project directly when invited, so it essentially never holds a pending
    // invitation: there is nothing to show, and the project is already listed.
    // A late answer still files, because the listeners gate on the key.
    if (token && !user) {
      // Synchronizing React state with an external system
      // (sessionStorage + URL param), exactly the use case the React
      // 19 docs describe as legitimate for setState-in-effect. The
      // lint rule fires on the synchronous call but the alternative
      // (lazy useState initializer) is SSR-unsafe in App Router.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState({ kind: 'pre_auth', tokenId: token });
    }
  }, [user, switchMode, isCloudAvailable, router, pathname, searchParams, localProjectCount]);

  // 2) Listen for the claim's answer, dispatched by the claim module that
  //    AuthContext calls. Delegates to the pure handlers above so the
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

  // 3) The sign-in edges (authEdge): 'pre_auth' → 'claiming' once the user is
  //    set; 'claiming' → 'idle' if they sign out, consuming the key (R2; a
  //    user-initiated sign-out has already removed it, B-12, but a sign-out
  //    from outside has not). Until v0.25.3 the first edge went to 'idle', so
  //    every claim that did not succeed made the banner vanish at sign-in.
  //    Only 'pre_auth' moves, so a 'failed' that arrived first stays.
  useEffect(() => {
    if (!INVITATIONS_ENABLED) return;
    const edge = authEdge(state, user !== null);
    if (edge === null) return;
    if (edge.kind === 'idle') consume(sessionStorage);
    // Synchronizing with an external system (auth state); the edge is null
    // again once the new state is in, so this settles in one extra render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState(edge);
  }, [user, state]);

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

  // 5) At sign-in (v0.19.0, DASH26 R26): take a link's request for Cloud
  //    only if the local list is still empty; otherwise nothing changes and
  //    the usual path (Cloud Storage → upload prompt) stays. The request is
  //    used once either way. The list here is still the local one: the
  //    preference stayed local, so no cloud driver has loaded.
  useEffect(() => {
    if (!INVITATIONS_ENABLED) return;
    if (!user) return;
    if (!takeCloudRequest()) return;
    if (isCloudAvailable && localProjectCount === 0) switchMode('cloud');
  }, [user, isCloudAvailable, localProjectCount, switchMode]);

  return {
    state,
    dismiss: () => {
      consume(sessionStorage);
      setState({ kind: 'idle' });
    },
  };
}
