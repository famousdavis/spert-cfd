// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * The paired project as this page has it (v0.28.0). In an account that is what the page holds. In this browser it is
 * read from storage at each use: a tab does not hear of another tab's edit in any other way.
 */
import { listedIds } from '@/lib/account/keys';
import { getSession } from '@/lib/account/store';
import { readLocalPrefs } from '@/lib/local-prefs';
import { isProjectArchived, type PrefsRead } from '@/lib/project-prefs';
import { INDEX_KEY, parseProjectText, readProjectText } from '@/lib/storage';
import type { ProjectListItem, StorageDriver } from '@/lib/storage-driver';
import type { Project } from '@/types';
import { buildCopy, type AiCopy } from './copy';
import type { AiRecord } from './record';

/** What the page tells Connect AI at each change of it. */
export interface PageFacts {
  /** The place the rest belongs to. */
  driver: StorageDriver;
  /** Its project list was read, and not only tried. */
  listRead: boolean;
  projects: ProjectListItem[];
  prefs: PrefsRead;
  activeId: string | null;
  /** The open project, once loaded. */
  project: Project | null;
}

let fed: PageFacts | null = null;
export function feedFacts(facts: PageFacts): void {
  fed = facts;
}
/** Null when the page has not yet drawn the place it is in now. */
export const currentFacts = (): PageFacts | null => (fed?.driver === getSession().driver ? fed : null);

function storedProject(id: string): Project | null {
  try {
    const text = readProjectText(id);
    return text === null ? null : parseProjectText(text);
  } catch {
    return null;
  }
}

/** Whether this browser still lists it. A list that cannot be read proves nothing. */
function isInBrowser(id: string): boolean | null {
  try {
    const text = localStorage.getItem(INDEX_KEY);
    if (text === null) return false;
    if (!Array.isArray((JSON.parse(text) as { projectIds?: unknown } | null)?.projectIds)) return null;
    return listedIds().includes(id);
  } catch {
    return null;
  }
}

/** `gone`: deleted, archived, left, or no longer shared. `unknown`: what would tell has not been read. */
export function pairedProject({ place, projectId }: AiRecord): 'there' | 'gone' | 'unknown' {
  if (place === 'browser') {
    const listed = isInBrowser(projectId);
    if (listed === null) return 'unknown';
    return listed && !isProjectArchived(readLocalPrefs(), projectId) ? 'there' : 'gone';
  }
  const facts = currentFacts();
  if (!facts?.listRead) return 'unknown';
  if (!facts.projects.some((p) => p.id === projectId)) return 'gone';
  if (facts.prefs.status !== 'ready') return 'unknown';
  return isProjectArchived(facts.prefs.prefs, projectId) ? 'gone' : 'there';
}

export const isOpenHere = (projectId: string): boolean => currentFacts()?.activeId === projectId;

const nameNow = ({ projectId, name }: AiRecord): string => currentFacts()?.projects.find((p) => p.id === projectId)?.name ?? name;

/** The copy as it should be on the server now, or null while the page is still loading what goes in it. */
export function copyNow(record: AiRecord): AiCopy | null {
  const facts = currentFacts();
  if (!facts?.listRead) return null;
  const inBrowser = record.place === 'browser';
  const stored = inBrowser ? storedProject(record.projectId) : null;
  const paired = { id: record.openProductId, name: stored?.name ?? nameNow(record) };
  if (facts.activeId !== record.projectId) return buildCopy(null, paired, record.id);
  if (inBrowser) return buildCopy(stored, paired, record.id);
  // Between two projects the page still holds the one before.
  return facts.project?.id === record.projectId ? buildCopy(facts.project, { ...paired, name: facts.project.name }, record.id) : null;
}
