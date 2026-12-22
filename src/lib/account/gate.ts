// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * The driver while the page shows neither place (v0.27.0): between two people,
 * and until the account's first list has been read. Every write into it is
 * dropped without a word, so that nothing made of one place's projects can be
 * saved in the other.
 */
import type { StorageDriver } from '@/lib/storage-driver';

const dropped = async (): Promise<void> => {};
const none = () => () => {};

export const closedGate: StorageDriver = {
  mode: 'cloud',
  workspaceId: '',
  loadProjectList: async () => [],
  loadProject: async () => null,
  createProject: dropped,
  saveProject: dropped,
  renameProject: dropped,
  replaceProject: dropped,
  deleteProject: dropped,
  getActiveProjectId: () => null,
  setActiveProjectId: () => {},
  moveProject: async () => ({ kind: 'unchanged' }),
  getProjectPrefs: () => ({ status: 'loading' }),
  onProjectPrefsChange: none,
  setProjectPref: () => null,
  onProjectPrefsRefused: none,
  retryProjectPrefs: () => {},
  onProjectChange: none,
  onProjectListChange: none,
  exportProject: () => '',
  importProject: () => null,
  flush: dropped,
  cancelPendingSaves: () => {},
  removeCollaborator: dropped,
  changeMemberRole: dropped,
  leaveProject: dropped,
  listPendingInvites: async () => [],
  revokeInvite: dropped,
  resendInvite: dropped,
};
