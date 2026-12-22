// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/** What a move sends of a browser project, as one short text (v0.27.0): its work, its settings, its colour and archive. */
import type { Project } from '@/types';
import { fingerprint, workOf } from '@/lib/kept-copies';
import type { ProjectPref } from '@/lib/project-prefs';

const inKeyOrder = (_key: string, value: unknown): unknown =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
    : value;

export const canonical = (value: unknown): string => JSON.stringify(value, inKeyOrder);

export const browserFingerprint = (project: Project, pref: ProjectPref): string =>
  fingerprint(canonical([workOf(project), project.settings, pref.color ?? null, pref.archived ?? false]));
