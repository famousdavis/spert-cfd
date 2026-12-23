// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/** Changes of this browser's own projects, as they reach its storage. */
import { loadProject, saveProject } from '@/lib/storage';

export { deleteProject } from '@/lib/storage';
export const renameHere = (id: string, name: string): void => saveProject({ ...loadProject(id)!, name });
