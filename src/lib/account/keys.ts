// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * This browser's account keys (v0.27.0), and storage that never throws. A write
 * says whether the browser took it; what a refusal means is its caller's.
 */
import { INDEX_KEY } from '@/lib/storage';

export const PREFIX = 'spertcfd-acct:';
export const KEYS = {
  /** The boot's last write. */
  boot: `${PREFIX}boot`,
  /** What the release before kept as its storage mode: `cloud`, `local-signed-in` or `signed-out`. */
  oldMode: `${PREFIX}oldMode`,
  /** A session was live here: the next load restores before it shows anything. */
  hint: `${PREFIX}hint`,
  /** The acceptance record this browser still owes `users/{uid}`: `{uid, version}`, or `*` from the boot. */
  tosPending: `${PREFIX}tosPending`,
  /** Projects of this browser moved away since the last "Got it": `{n, at}`. */
  movedLine: `${PREFIX}movedLine`,
} as const;
export const UPLOAD_PREFIX = `${PREFIX}upload:`;
/** `id`: a browser project's id, or a hold's `{driverId}.{projectId}`. */
export const uploadKey = (uid: string, id: string): string => `${UPLOAD_PREFIX}${uid}:${id}`;
export const dismissedKey = (uid: string): string => `${PREFIX}dismissed:${uid}`;

export function readKey(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** The parsed value, or null when there is none or it cannot be read. */
export function readJson<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

/** False: this browser refused it, and holds what it held before. */
export function writeKey(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return localStorage.getItem(key) === value;
  } catch {
    return false;
  }
}

export function removeKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // no storage: nothing to remove
  }
}

/** Every key that starts with `prefix`. */
export function keysWith(prefix: string): string[] {
  try {
    return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '').filter((k) => k.startsWith(prefix));
  } catch {
    return [];
  }
}

/** The projects this browser lists, read without changing anything (`loadIndex` rewrites an older index). */
export function listedIds(): string[] {
  const ids: unknown = readJson<{ projectIds?: unknown }>(INDEX_KEY)?.projectIds;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
}
