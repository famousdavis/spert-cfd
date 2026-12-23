// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * How large a copy is once stored, by Firestore's own formula (v0.28.0). JSON length can understate it: a number is
 * 8 bytes there, however short it is written.
 */

/** Firestore's own limit is 1,048,576. */
export const COPY_LIMIT_BYTES = 700_000;

const utf8 = new TextEncoder();
const textSize = (text: string): number => utf8.encode(text).length + 1;

/** `undefined` is not a value Firestore takes: `stripUndefined` runs first. */
export function valueSize(value: unknown): number {
  if (value === null || typeof value === 'boolean') return 1;
  if (typeof value === 'number') return 8;
  if (typeof value === 'string') return textSize(value);
  if (Array.isArray(value)) return value.reduce<number>((sum, item) => sum + valueSize(item), 0);
  return Object.entries(value as object).reduce((sum, [name, v]) => sum + textSize(name) + valueSize(v), 0);
}

/** `anonymous_sessions/{sessionId}/snapshot/current`, holding `project` beside its two times. */
export function documentSize(project: unknown, sessionId: string): number {
  const name = 16 + ['anonymous_sessions', sessionId, 'snapshot', 'current'].reduce((sum, part) => sum + textSize(part), 0);
  const times = textSize('updatedAt') + textSize('expiresAt') + 16;
  return 32 + name + times + textSize('project') + valueSize(project);
}
