// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import type { Project, Snapshot, WorkflowState } from '@/types';
import { LS_KEPT_COPIES } from './constants';
import { sortSnapshots, sortWorkflow } from './dates';

/**
 * Has anyone worked on a copy "Keep Local Copy" left in this browser? (v0.26.1)
 *
 * After each copy is written, this browser records a fingerprint of the WORK in
 * it: the name, the workflow and the days. A copy whose fingerprint is still the
 * recorded one can be refreshed; any other may hold someone's work.
 *
 * ⚠️ Never `updatedAt`, and not the settings: a click into a grid cell, the sort
 * and the metrics period all save the project with no work done, so testing
 * either made a stale "(copy)" at every Keep Local Copy (measured). And only
 * equality, never "later than": a clock can be set back.
 *
 * A record that is missing, damaged or stale is harmless: at worst one more
 * "(copy)".
 */

/** Object keys in one order, so two reads of the same data give the same text. */
function inKeyOrder(_key: string, value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** A missing count and a 0 are the same: leaving an empty cell stores a 0. */
function withoutZeros(snapshot: Snapshot): Snapshot {
  return { ...snapshot, counts: Object.fromEntries(Object.entries(snapshot.counts).filter(([, n]) => n !== 0)) };
}

/** The work in a project, as one text. Stored order counts for nothing: the app sorts days and states itself. */
export function workOf({ name, workflow, snapshots }: { name: string; workflow: WorkflowState[]; snapshots: Snapshot[] }): string {
  return JSON.stringify([name, sortWorkflow(workflow), sortSnapshots(snapshots).map(withoutZeros)], inKeyOrder);
}

/** Two 32-bit hashes and the length: short enough to keep for every project, and synchronous, which `crypto.subtle` is not. */
export function fingerprint(work: string): string {
  let a = 0x811c9dc5;
  let b = 0x41c6ce57;
  for (let i = 0; i < work.length; i++) {
    const c = work.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    a ^= a >>> 15;
    b = Math.imul(b ^ c, 0x9e3779b1);
    b ^= b >>> 13;
  }
  return `${work.length.toString(36)}-${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}

function readKept(): Record<string, unknown> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(LS_KEPT_COPIES) ?? '{}');
    return typeof kept === 'object' && kept !== null && !Array.isArray(kept) ? (kept as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Same name, workflow and days. */
export function sameWork(a: Project, b: Project): boolean {
  return workOf(a) === workOf(b);
}

/** Whether the stored text of project `id` still holds the work Keep Local Copy wrote there. */
export function isAsKept(id: string, text: string): boolean {
  try {
    return fingerprint(workOf(JSON.parse(text) as Project)) === readKept()[id];
  } catch {
    return false;
  }
}

/** Record what was just written for `project`. A refused write only costs one more "(copy)" later. */
export function recordKept(project: Project): void {
  try {
    localStorage.setItem(LS_KEPT_COPIES, JSON.stringify({ ...readKept(), [project.id]: fingerprint(workOf(project)) }));
  } catch (err) {
    console.error('Keep local copy: what was kept is not recorded:', (err as { name?: string }).name ?? 'unknown');
  }
}
