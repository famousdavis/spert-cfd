// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import type { ProjectListItem, ProjectMemberRole, StorageMode } from './storage-driver';

/**
 * Why Delete is disabled for an editor or a viewer (the mock-up's words, DASH26 O5).
 * Since v0.25.8 (A-01 tile Leave) a member who is not the owner field gets
 * Leave in Delete's slot instead, so these words show only where Leave cannot
 * be offered: no string `owner` on the project, or the owner field holding a
 * member role. The A-01 rules make both unreachable. The guard stays so the
 * tile never offers a Delete the server refuses (ruling A-0).
 */
export const OWNER_ONLY_DELETE_REASON =
  "Only the project's owner can delete it. To take it off your list, leave it.";
/** Why Edit is disabled for a viewer. */
export const VIEW_ONLY_REASON = 'View only — this project is shared with you as a viewer.';

export interface TileAccess {
  /** "View only", "Shared", or none. */
  badge: string | null;
  /** Share is offered: the project's cloud owner only. */
  showShare: boolean;
  /** Why Delete is disabled; null when it is offered. */
  deleteBlockedReason: string | null;
  /** Why Edit is disabled; null when it is offered. */
  editBlockedReason: string | null;
}

const OPEN: TileAccess = { badge: null, showShare: false, deleteBlockedReason: null, editBlockedReason: null };

/**
 * What a tile offers, from the list item alone (v0.18.0, DASH26 R1a), never
 * from the slow per-project stats load, so Delete never shows disabled while
 * the stats load.
 * - Local mode: nothing gated and no badge (O11), even on a kept local copy of a
 *   shared cloud project, which still stores `owner` and `members`.
 * - Cloud, role not known yet (a project this browser is still creating, or
 *   is importing until a list read): nothing gated, no Share, no badge (D4).
 *   Since v0.19.0 (DASH26 O23, amended) a project this browser creates (Clone,
 *   Create, Load Sample) is listed as the person's own once its create has
 *   landed, so its Share shows then, without a reload; not before, while the
 *   document may not exist on the server yet (as in Forecaster).
 * - Cloud owner: Share; "Shared" with more than one member (R9).
 * - Cloud editor: Delete disabled (the owner deletes); "Shared".
 * - Cloud viewer: Delete and Edit disabled; "View only" alone, never "Shared"
 *   too (O11).
 */
export function tileAccess(mode: StorageMode, role: ProjectMemberRole | undefined, memberCount: number | undefined): TileAccess {
  if (mode !== 'cloud' || role === undefined) return OPEN;
  const shared = (memberCount ?? 0) > 1 ? 'Shared' : null;
  if (role === 'owner') return { ...OPEN, showShare: true, badge: shared };
  if (role === 'editor') return { ...OPEN, badge: shared, deleteBlockedReason: OWNER_ONLY_DELETE_REASON };
  return { badge: 'View only', showShare: false, deleteBlockedReason: OWNER_ONLY_DELETE_REASON, editBlockedReason: VIEW_ONLY_REASON };
}

/**
 * Whether the tile offers Leave project (v0.25.7, A-01): cloud mode only; the
 * signed-in person is a member (the list item's role, set only for a key of
 * `members` holding one of the three roles); and they are NOT the project's
 * `owner` FIELD. Keyed on the field, never on the role: someone given the
 * role 'owner' without being the owner can still remove their own key (the
 * owner's update rule lets them), and the owner field's holder must never
 * leave, which would orphan the project. Unknown owner: not offered.
 */
export function leaveOffered(
  mode: StorageMode,
  item: Pick<ProjectListItem, 'role' | 'owner'>,
  uid: string,
): boolean {
  return mode === 'cloud' && item.role !== undefined && item.owner !== undefined && item.owner !== uid;
}
