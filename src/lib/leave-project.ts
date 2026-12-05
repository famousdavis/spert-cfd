// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// Leave project (v0.25.7, A-01): a member who is not the owner takes
// themselves off a shared project. The write is the driver's
// (`StorageDriver.leaveProject`); the words are here, one table for every
// SPERT® app (Orch-A01's ruling, 2026-12-05).

/** Why the driver's own check refused a Leave before writing anything. */
export type LeaveRefusalKind = 'not-member' | 'owner';

/** Thrown by `leaveProject` when its fresh read shows the Leave cannot be made. */
export class LeaveRefusedError extends Error {
  readonly kind: LeaveRefusalKind;
  constructor(kind: LeaveRefusalKind) {
    super(kind === 'owner' ? 'The owner cannot leave their own project.' : 'Not a member of this project.');
    this.name = 'LeaveRefusedError';
    this.kind = kind;
  }
}

/** The ‹reason› in "You couldn’t leave “‹name›”: ‹reason›. Nothing was changed." */
export function leaveFailureReason(err: unknown): string {
  if (err instanceof LeaveRefusedError) {
    return err.kind === 'owner' ? 'you are its owner' : 'you are no longer a member of it';
  }
  const code = (err as { code?: unknown } | null)?.code;
  if (code === 'permission-denied') return 'the server refused it';
  if (code === 'unavailable') return 'the server could not be reached';
  return 'something went wrong';
}

export const leftText = (name: string) => `You left “${name}”.`;

export const leaveFailedText = (name: string, err: unknown) =>
  `You couldn’t leave “${name}”: ${leaveFailureReason(err)}. Nothing was changed.`;

export const LEAVE_CONFIRM_TITLE = 'Leave this project?';

export const leaveConfirmBody = (name: string) =>
  `You will no longer see “${name}” or be able to open it. Its owner can add you back at any time, without asking you.`;
