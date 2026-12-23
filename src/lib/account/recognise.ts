// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * Whether the account already has a browser project (v0.27.0), judged against
 * the rows a server answer brought and never by the project's own id alone:
 * the rules refuse to say whether another account's project exists.
 *
 * `known`: it does, so it is not offered. `may`: it may, so it is listed and
 * not counted. Nothing is ever deleted here on either.
 */
import type { Project } from '@/types';
import { isAsKept, workOf } from '@/lib/kept-copies';

export type Standing = 'new' | 'may' | 'known';

export function standingOf(project: Project, uid: string, rows: readonly Project[]): Standing {
  const work = workOf(project);
  // The same id: a copy "Keep Local Copy" made, of any release, and some imports.
  const same = rows.find((row) => row.id === project.id);
  if (same) return workOf(same) === work || isAsKept(project.id, JSON.stringify(project)) ? 'known' : 'may';
  // An upload, of any release: it kept `createdAt` and says who uploaded it.
  const uploads = rows.filter((row) => row.createdAt === project.createdAt
    && row._changeLog?.some((entry) => entry?.action === 'uploaded' && entry.actor === uid));
  if (!uploads.length) return 'new';
  return uploads.some((row) => workOf(row) === work) ? 'known' : 'may';
}
