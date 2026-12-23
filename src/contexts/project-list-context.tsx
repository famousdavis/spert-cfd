// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from 'react';
import { nanoid } from 'nanoid';
import { useStorage } from './storage-context';
import type { Project } from '@/types';
import type { MoveOutcome, ProjectListItem, ProjectPlacement, StorageDriver } from '@/lib/storage-driver';
import { MAX_NAME_LENGTH } from '@/lib/constants';
import { createSampleProject } from '@/lib/sample-data';
import { sampleProjectName } from '@/lib/sample-name';
import { buildClone, cloneName } from '@/lib/clone-project';
import { closedGate } from '@/lib/account/gate';
import { accountListSettled } from '@/lib/account/session';
import { moveAmongShown } from '@/lib/order-move';
import { isProjectArchived, projectPrefOf } from '@/lib/project-prefs';
import type {
  ImportDecisions,
  ImportConflict,
  ImportMergeOutcome,
} from '@/lib/import-utils';
import {
  computeImportMerge,
  buildNewProjectList,
  computeWriteRollback,
  shouldAutoSwitch,
  shouldIncrementProjectKey,
  replacedActiveInCloud,
} from '@/lib/import-utils';

/** A cloud list that could not be read is read again after this long, and when the browser comes back online. */
const LIST_RETRY_MS = 15_000;

interface ProjectListContextValue {
  projects: ProjectListItem[];
  activeProjectId: string | null;
  /** The first read of this place's list has answered, or failed. False while a session is being restored. */
  isLoaded: boolean;
  /** v0.27.0: the account's list has never been read, and could not be. It is tried again by itself. */
  unreachable: boolean;
  /** "Try again". */
  retryList: () => void;
  /**
   * True while the list is being read: at first, and again after a move.
   * Import call sites consult this to disable the file picker and the
   * preview's Confirm button.
   */
  driverLoading: boolean;
  /** v0.27.0, for the move into the account: the list read again, and no import being written. */
  reloadList: () => Promise<void>;
  whenNotImporting: () => Promise<void>;
  /**
   * Bumped when the active project was replaced in local mode by an import.
   * ActiveProjectContext watches this to trigger a reload from storage.
   * Cloud mode sets importedActiveProject instead.
   */
  projectUpdateKey: number;
  /**
   * The project the last cloud-mode import replaced the active one with, a
   * new object per import; null until then. ActiveProjectContext takes it
   * into its copy (v0.17.7; see replacedActiveInCloud in import-utils).
   */
  importedActiveProject: Project | null;
  /**
   * Adds the card and makes it active at once; resolves with the id once the
   * project is saved. Rejects if the save fails, after removing the card and
   * restoring the previously active project.
   */
  createProject: (name: string) => Promise<string>;
  /**
   * Adds a fresh copy of the sample project, in either storage mode, with
   * the same add-and-activate behaviour and rollback as createProject;
   * resolves with its id and name once saved. v0.23.0 (FRAME26 clean-up L):
   * a repeated load is numbered, "Sample: 2-Week Sprint (2)" and on, against
   * every listed project (archived and shared ones too); until then every
   * copy took the same name.
   */
  loadSampleProject: () => Promise<{ id: string; name: string }>;
  /**
   * v0.19.0 (DASH26 R1b): adds a copy of `source` right after it, on screen at
   * once and in the stored order, and never changes the open project (O18).
   * Resolves with the copy's id and name once it is saved; rejects if the save
   * fails, after removing the copy's tile. The caller chooses the source
   * (O20: the open project's in-memory copy, or the stored one).
   */
  cloneProject: (source: Project) => Promise<{ id: string; name: string }>;
  deleteProject: (id: string) => void;
  /**
   * v0.25.7 (A-01): leave a project shared with you. The driver's write
   * first; once it is made, the project goes from this list at once, never
   * by the cloud delete (the rules refuse a non-owner's delete), and, when it
   * was the open project, the open project moves on as after a delete. The
   * person's colour, archive and stored order for it are left as they are,
   * as an owner's removal leaves them. A refusal changes nothing here and
   * rejects with the driver's error.
   */
  leaveProject: (id: string) => Promise<void>;
  /**
   * v0.25.7: true while a Leave of `id` is out. ActiveProjectContext reads it
   * so that the project's own listener, refused once the Leave lands, does
   * not empty the open project before this context moves it on.
   */
  isLeaving: (id: string) => boolean;
  /** v0.25.7: the ids whose Leave is out, for the tiles' "Leaving…". */
  leavingIds: ReadonlySet<string>;
  switchProject: (id: string) => void;
  /** `from`: the name the person saw when they began; without it, the name listed now. */
  renameProject: (id: string, name: string, from?: string) => void;
  applyImportMerge: (args: {
    incoming: Project[];
    decisions: ImportDecisions;
    originalConflicts: ImportConflict[];
  }) => Promise<ImportMergeOutcome>;
  /**
   * v0.20.2 (DASH26 R2o, O53a): drop `draggedId` on `targetId`'s tile. The
   * tiles move at once; the driver applies the move to the order it reads now
   * and the list then shows the order written (another tab's or device's
   * included), which in a tab that is behind can differ from the drop made on
   * screen. When nothing is written (local: the index lacks an id, or the
   * write threw; cloud: no order was ever read, or the server refused the
   * write) the list shows the order it had before the drop. `shownIds` are the
   * tiles on screen, all of them when omitted.
   */
  moveProject: (draggedId: string, targetId: string, shownIds?: readonly string[]) => void;
}

const ProjectListContext = createContext<ProjectListContextValue | null>(null);

function logCreateFailure(err: unknown): void {
  console.error('Failed to create project:', (err as { code?: string }).code ?? 'unknown');
}

/**
 * The list entry for a project this browser created, once its create has
 * landed. v0.19.0 (DASH26 O23, amended by Orch-DASH-2 after PR #109 review
 * -08): in cloud mode it is then the person's own, with one member, so its
 * Share shows without a reload; the list listener never delivers this
 * device's own create (measured, DASH26 R1b M1). Not before the create lands:
 * until then the document may not exist on the server, and Forecaster
 * withholds Share for the same reason. A role the listener already delivered
 * is kept. Local entries carry no role.
 */
function ownedOnceCreated(driver: StorageDriver, item: ProjectListItem): ProjectListItem {
  if (driver.mode !== 'cloud' || item.role !== undefined) return item;
  return { ...item, owner: driver.workspaceId, role: 'owner', memberCount: 1 };
}

/** A drop on screen: the move, and the tiles it was made among. */
interface PendingMove {
  draggedId: string;
  targetId: string;
  shown: ReadonlySet<string>;
}

/** `list` with the move made among its shown items (see `moveAmongShown`); `list` itself when it changes nothing. */
function applyMove(list: ProjectListItem[], move: PendingMove): ProjectListItem[] {
  const next = moveAmongShown(list.map((p) => p.id), move.shown, move.draggedId, move.targetId);
  return next ? inOrder(list, next) : list;
}

/** `list` sorted by `order`; items it does not name keep their relative order, last (as the cloud list sorts). */
function inOrder(list: ProjectListItem[], order: readonly string[]): ProjectListItem[] {
  const at = new Map(order.map((id, i) => [id, i]));
  const rank = (p: ProjectListItem) => at.get(p.id) ?? Number.MAX_SAFE_INTEGER;
  return [...list].sort((a, b) => rank(a) - rank(b));
}

/** `item` right after `after`, or at the end when `after` is absent or not listed. */
function insertAfter(list: ProjectListItem[], item: ProjectListItem, after?: string): ProjectListItem[] {
  const at = after === undefined ? -1 : list.findIndex((p) => p.id === after);
  return at < 0 ? [...list, item] : [...list.slice(0, at + 1), item, ...list.slice(at + 1)];
}

export function useProjectList() {
  const ctx = useContext(ProjectListContext);
  if (!ctx) {
    throw new Error('useProjectList must be used within ProjectListProvider');
  }
  return ctx;
}

export function ProjectListProvider({ children }: { children: ReactNode }) {
  const { driver } = useStorage();
  const [projects, setProjects] = useState<ProjectListItem[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  /** What the first read of this driver's list came to. */
  const [settled, setSettled] = useState<'read' | 'unreachable' | null>(null);
  const [rereading, setRereading] = useState(false);
  const [projectUpdateKey, setProjectUpdateKey] = useState(0);
  const [importedActiveProject, setImportedActiveProject] = useState<Project | null>(null);
  // v0.25.7 (A-01): the Leaves that are out. The ref is read synchronously by
  // the revoked-event handler (which may run before any re-render); the state
  // drives the tiles' "Leaving…".
  const leavingRef = useRef<Set<string>>(new Set());
  const [leavingIds, setLeavingIds] = useState<ReadonlySet<string>>(() => new Set());
  // v0.27.0: a new driver is another place. Nothing of the one before is shown
  // with it, not for one frame: reset during render (v0.19.0, DASH26 O21).
  const [driverSeen, setDriverSeen] = useState(driver);
  if (driverSeen !== driver) {
    setDriverSeen(driver);
    setProjects([]);
    setActiveProjectId(null);
    setSettled(null);
    setRereading(false);
    setImportedActiveProject(null);
    setLeavingIds(new Set());
  }
  // v0.19.0 (DASH26 PR #109 review -02, G2): the list as it is NOW, for a Clone
  // that names its copy after an await (the source's read). Kept in step after
  // each commit, and at once by addProject, so a second Clone inside the first
  // one's read sees the first copy. A Clone that named from the list of the
  // render its click happened in gave both copies "X (copy)".
  const projectsRef = useRef(projects);
  useLayoutEffect(() => {
    projectsRef.current = projects;
  }, [projects]);
  // v0.20.2 (DASH26 R2o): drops the driver has not answered yet, in the order
  // they were made, and the order the list had before the first of them (the
  // last one written, once a drop is). Each answer re-shows the order written,
  // or this one, with the drops still waiting made again on top, so a second
  // quick drop never shows the first undone. A drop belongs to its driver:
  // when the driver changes (sign-in, Switch to local or Cloud), the drops
  // still waiting are dropped with it, before any later drop can be made, and
  // an answer from the old driver changes nothing on screen. Until PR #114's
  // review (-01) a cloud drop still waiting offline at a Switch to local was
  // made again over every later drop, so the screen and the stored order
  // disagreed until a reload.
  const pendingMovesRef = useRef<PendingMove[]>([]);
  const confirmedOrderRef = useRef<string[]>([]);
  const driverRef = useRef(driver);
  /** The last import, until it is written. */
  const importRef = useRef<Promise<unknown>>(Promise.resolve());
  // v0.27.0: an import or a Leave that is out goes with its driver too. The
  // account never answers a driver whose session has ended, so a move would
  // wait for that import, and its tile say "Leaving…", until a reload.
  useLayoutEffect(() => {
    driverRef.current = driver;
    pendingMovesRef.current = [];
    importRef.current = Promise.resolve();
    leavingRef.current = new Set();
  }, [driver]);

  // Load the project list when the driver changes. An account's list that
  // cannot be read at first is read again every 15 seconds, when the browser
  // comes back online, and on "Try again" (v0.27.0). Until then the page says
  // so: never an empty list in place of an account that did not answer. A read
  // that fails later changes nothing on screen.
  const readListRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    if (driver === closedGate) return; // no place is known yet
    let cancelled = false;
    let reading: Promise<void> | null = null;
    let wasRead = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    const online = () => { void read(); };

    /** A list from this browser, or from the server: never from the SDK's cache. */
    function took(list: ProjectListItem[]): void {
      clearTimeout(again);
      window.removeEventListener('online', online);
      // v0.19.0 (DASH26 R20): an empty list stays empty, in both places; the
      // Projects tab shows its welcome panel, and the sample loads only from
      // Load Sample. An empty list opens nothing, even when the
      // active-project key still names a project (Opus-R1b-2 -11).
      setProjects(list);
      if (!wasRead) setActiveProjectId(list.length === 0 ? null : driver.getActiveProjectId());
      wasRead = true;
      setSettled('read');
    }

    async function load(): Promise<void> {
      clearTimeout(again);
      if (wasRead) setRereading(true);
      try {
        const list = await driver.loadProjectList();
        if (cancelled) return;
        took(list);
        accountListSettled(driver, true);
      } catch (err) {
        if (cancelled) return;
        console.error('Failed to load project list:', (err as { code?: string }).code ?? 'unknown');
        if (!wasRead) {
          setSettled(driver.mode === 'cloud' ? 'unreachable' : 'read');
          if (driver.mode === 'cloud') again = setTimeout(online, LIST_RETRY_MS);
        }
        accountListSettled(driver, false);
      } finally {
        if (!cancelled) setRereading(false);
      }
    }
    /** One read at a time: a second call waits for it, and shares it. */
    function read(): Promise<void> {
      reading ??= load().finally(() => { reading = null; });
      return reading;
    }

    readListRef.current = read;
    if (driver.mode === 'cloud') window.addEventListener('online', online);
    void read();
    // Remote changes, in cloud mode. The first one is a first read too.
    const unsubscribe = driver.mode !== 'cloud' ? () => {} : driver.onProjectListChange((list) => {
      if (cancelled) return;
      const first = !wasRead;
      took(list);
      if (first) accountListSettled(driver, true);
    });
    return () => {
      cancelled = true;
      unsubscribe();
      clearTimeout(again);
      window.removeEventListener('online', online);
    };
  }, [driver]);
  const retryList = useCallback(() => { void readListRef.current(); }, []);

  // v0.21.0 (DASH26 §7 answer 1): a failed read of the person's settings is
  // tried again when the browser comes back online (and at each list
  // snapshot and when the Projects tab mounts); the driver does nothing when
  // its last read succeeded. Also when the person comes back to the page: the
  // window taking focus, or the page becoming visible (PR #115 review,
  // Opus-PR115-1 -03, measured on the emulator: with the list unchanged no
  // snapshot comes at reconnect, and an SDK that went offline while the
  // browser stayed online gets no `online` event). No timer, no button.
  useEffect(() => {
    const retry = () => driver.retryProjectPrefs();
    const retryIfVisible = () => {
      if (document.visibilityState === 'visible') retry();
    };
    window.addEventListener('online', retry);
    window.addEventListener('focus', retry);
    document.addEventListener('visibilitychange', retryIfVisible);
    return () => {
      window.removeEventListener('online', retry);
      window.removeEventListener('focus', retry);
      document.removeEventListener('visibilitychange', retryIfVisible);
    };
  }, [driver]);

  // Adds a whole project (createProject, loadSampleProject and, since
  // v0.19.0, cloneProject come here). Without a placement it is appended and
  // made active at once; with one (Clone) it goes right after its source and
  // the open project stays as it was (DASH26 O18).
  const addProject = useCallback(
    (project: Project, placement?: ProjectPlacement): Promise<string> => {
      // Begun in another place (a Clone's read, say): it is not made here.
      if (driverRef.current !== driver) return Promise.reject(new Error('the session changed'));
      const { id, name } = project;
      const activate = placement === undefined;
      // Called synchronously, BEFORE the new id becomes active: the cloud
      // driver must see this create as in flight by the time the active-
      // project effects read the id. Not Promise.resolve().then(...) as in
      // applyImportMerge — that defers the call past those reads, and the
      // new project could not be opened again (measured, QC26 Q01).
      let saved: Promise<void>;
      try {
        saved = driver.createProject(project, placement);
      } catch (err) {
        // v0.19.0 (DASH26 PR #109 review -01, G1): a synchronous refusal (the
        // local driver when localStorage is full) rejects here, BEFORE
        // anything is listed or activated. Activating first, then rolling
        // back, made ActiveProjectProvider reload the open project from
        // storage, which threw away an edit kept in memory after an earlier
        // refused save (R25).
        logCreateFailure(err);
        return Promise.reject(err);
      }
      const previousActiveId = activeProjectId;
      const item: ProjectListItem = { id, name };
      if (activate) driver.setActiveProjectId(id);
      setProjects((prev) => insertAfter(prev, item, placement?.after));
      projectsRef.current = insertAfter(projectsRef.current, item, placement?.after);
      if (activate) setActiveProjectId(id);

      return saved.then(
        () => {
          setProjects((prev) => prev.map((p) => (p.id === id ? ownedOnceCreated(driver, p) : p)));
          return id;
        },
        (err) => {
          logCreateFailure(err);
          setProjects((prev) => prev.filter((p) => p.id !== id));
          // Restore the previous project only if the user has not opened
          // another meanwhile. The driver holds the live active id: every
          // switch writes it synchronously. A clone never opened, so there
          // is nothing to restore.
          if (activate && driver.getActiveProjectId() === id) {
            driver.setActiveProjectId(previousActiveId);
            setActiveProjectId(previousActiveId);
          }
          throw err;
        },
      );
    },
    [driver, activeProjectId]
  );

  const createProject = useCallback(
    (name: string): Promise<string> => {
      const safeName = name.slice(0, MAX_NAME_LENGTH);
      const now = new Date().toISOString();
      return addProject({
        id: nanoid(8),
        name: safeName,
        createdAt: now,
        updatedAt: now,
        workflow: [
          { id: 'backlog', name: 'Backlog', color: '#64748b', category: 'backlog' as const, order: 0 },
          { id: 'dev', name: 'In Dev', color: '#3b82f6', category: 'active' as const, order: 1 },
          { id: 'done', name: 'Done', color: '#22c55e', category: 'done' as const, order: 2 },
        ],
        snapshots: [],
        settings: {
          gridSortNewestFirst: true,
          showWipWarnings: true,
          metricsPeriod: { kind: 'all' as const },
        },
      });
    },
    [addProject]
  );

  const loadSampleProject = useCallback((): Promise<{ id: string; name: string }> => {
    // Named against the list as it is now, as a clone is (G2).
    const name = sampleProjectName(projectsRef.current.map((p) => p.name));
    return addProject(createSampleProject(name)).then((id) => ({ id, name }));
  }, [addProject]);

  const cloneProject = useCallback(
    (source: Project): Promise<{ id: string; name: string }> => {
      // Named, and placed, against the list as it is now (G2).
      const listed = projectsRef.current;
      const shownName = listed.find((p) => p.id === source.id)?.name ?? source.name;
      const name = cloneName(shownName, listed.map((p) => p.name));
      const clone = buildClone(source, {
        id: nanoid(8),
        name,
        now: new Date().toISOString(),
        cloudActor: driver.mode === 'cloud' ? driver.workspaceId : undefined,
      });
      const placement = { after: source.id, shownIds: listed.map((p) => p.id) };
      return addProject(clone, placement).then((id) => {
        // v0.21.0 (DASH26 R2, O55): the copy takes the source's colour, never
        // its archive, once the copy exists. A refused copy (storage full, the
        // map not read) leaves the copy uncoloured; the clone itself stands.
        const read = driver.getProjectPrefs();
        const color = read.status === 'ready' ? projectPrefOf(read.prefs, source.id).color : undefined;
        if (color) driver.setProjectPref(id, 'color', color);
        return { id, name };
      });
    },
    [driver, addProject]
  );

  const deleteProject = useCallback(
    (id: string) => {
      driver.deleteProject(id).then(async () => {
        // v0.21.0 (DASH26 R2, O55): the project's colour and archive go once
        // the delete is confirmed by its driver, each field on its own; a
        // refused delete keeps them. Both fields, whatever this tab's map
        // holds: another tab or device may have set one this map has not seen
        // (PR #115 review, Opus-PR115-1 -04). Local mode reads the key again;
        // in Cloud Storage a `deleteField()` of an absent field creates
        // nothing (measured). A map not read yet refuses both, as before.
        driver.setProjectPref(id, 'color', undefined);
        driver.setProjectPref(id, 'archived', undefined);
        const list = await driver.loadProjectList();
        if (driverRef.current !== driver) return;
        setProjects(list);

        // Reset active project if the deleted one was active: the first
        // project not archived, else the first (an archived project may be
        // open, R35; PR #115 review, Opus-PR115-1 -08).
        if (id === activeProjectId) {
          const read = driver.getProjectPrefs();
          const prefs = read.status === 'ready' ? read.prefs : undefined;
          const newActive = (list.find((p) => !isProjectArchived(prefs, p.id)) ?? list[0])?.id ?? null;
          driver.setActiveProjectId(newActive);
          setActiveProjectId(newActive);
        }
      }).catch((err) => {
        console.error('Failed to delete project:', (err as { code?: string }).code ?? 'unknown');
      });
    },
    [driver, activeProjectId]
  );

  const isLeaving = useCallback((id: string) => leavingRef.current.has(id), []);

  // Scheduler's handleLeave (6e0f93e): the write, then the local removal
  // (removeProjectLocally, deliberately not the cloud delete), then leaving
  // the project's view. deleteProject's tail, minus the cloud delete and the
  // preference clear (Orch-A01's ruling): the list drops it now, without
  // waiting for the list listener, and the open project moves on.
  const leaveProject = useCallback(
    async (id: string): Promise<void> => {
      const leaving = leavingRef.current;
      const mark = (on: boolean) => {
        if (on) leaving.add(id);
        else leaving.delete(id);
        // Not after its session: the Leaves of the next one are not this one's to change.
        if (leavingRef.current === leaving) setLeavingIds(new Set(leaving));
      };
      mark(true);
      try {
        await driver.leaveProject(id);
        if (driverRef.current !== driver) return;
        const remaining = projectsRef.current.filter((p) => p.id !== id);
        projectsRef.current = remaining;
        setProjects((prev) => prev.filter((p) => p.id !== id));
        // The live active id (every switch writes it synchronously), not this
        // render's: the person may have opened another project meanwhile.
        if (driver.getActiveProjectId() === id) {
          const read = driver.getProjectPrefs();
          const prefs = read.status === 'ready' ? read.prefs : undefined;
          const newActive = (remaining.find((p) => !isProjectArchived(prefs, p.id)) ?? remaining[0])?.id ?? null;
          driver.setActiveProjectId(newActive);
          setActiveProjectId(newActive);
        }
      } finally {
        // Cleared only after the removal above, in the same run, so a revoked
        // event for this id is ignored until the open project has moved on.
        mark(false);
      }
    },
    [driver]
  );

  const switchProject = useCallback(
    (id: string) => {
      driver.setActiveProjectId(id);
      setActiveProjectId(id);
    },
    [driver]
  );

  const renameProject = useCallback(
    (id: string, name: string, from?: string) => {
      const safeName = name.trim();
      if (!safeName || safeName.length > MAX_NAME_LENGTH) return;

      const listed = projects.find((p) => p.id === id);
      if (driver.renameProject && listed) {
        // v0.27.0: a change of the name, through the save queue, from the name
        // the person saw. Given up, the list shows the account's name again.
        driver.renameProject(id, safeName, from ?? listed.name).catch((err) => {
          console.error('Failed to save renamed project:', (err as { code?: string }).code ?? 'unknown');
          driver.loadProjectList().then(
            (list) => { if (driverRef.current === driver) setProjects(list); },
            () => {},
          );
        });
        setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, name: safeName } : p)));
        return;
      }
      driver.loadProject(id).then((project) => {
        if (!project) return;
        const updated = { ...project, name: safeName };
        driver.saveProject(updated, project).catch((err) => {
          console.error('Failed to save renamed project:', (err as { code?: string }).code ?? 'unknown');
        });
        setProjects((prev) =>
          prev.map((p) => (p.id === id ? { ...p, name: safeName } : p))
        );
      }).catch((err) => {
        console.error('Failed to load project for rename:', (err as { code?: string }).code ?? 'unknown');
      });
    },
    [driver, projects]
  );

  const writeImport = useCallback(
    async ({
      incoming,
      decisions,
      originalConflicts,
    }: {
      incoming: Project[];
      decisions: ImportDecisions;
      originalConflicts: ImportConflict[];
    }): Promise<ImportMergeOutcome> => {
      // ── Layer 1: re-detect conflicts & compute apply result ───────
      const mergeResult = computeImportMerge({
        incoming,
        decisions,
        originalConflicts,
        currentProjects: projects,
      });
      if (!mergeResult.ok) {
        return { ok: false, added: 0, replaced: 0, skipped: 0, errorKind: 'drift' };
      }
      const { result } = mergeResult;

      // ── Optimistic state update (Layer 2 inside the functional updater) ─
      setProjects((prev) => buildNewProjectList(prev, result));

      // Local-mode active-project replace → bump the reload key.
      // Cloud mode hands the open copy the import instead.
      if (shouldIncrementProjectKey(driver.mode, activeProjectId, result.replaced)) {
        setProjectUpdateKey((k) => k + 1);
      }
      const importedActive = replacedActiveInCloud(driver.mode, activeProjectId, result.replaced);
      if (importedActive) {
        // A new object every time, so importing the same file twice is
        // taken in twice.
        setImportedActiveProject({ ...importedActive });
      }

      // ── Replace writes: fire-and-forget ────────────────────────────
      // Cloud: the file takes the place of the whole project, whether or not it
      // is open here, and of what this page had not sent of it (v0.27.0). The
      // owner, members and change log stay.
      for (const p of result.replaced) {
        (driver.replaceProject ? driver.replaceProject(p) : driver.saveProject(p, p)).catch((err) => {
          console.error(
            'applyImportMerge: replace failed',
            p.id,
            (err as { code?: string }).code ?? 'unknown',
          );
        });
      }

      // ── Add writes: awaited (createProject is non-debounced) ──────
      // Promise.resolve().then(...) coerces sync throws (e.g., localStorage
      // quota exceeded in local mode) into rejections caught by allSettled.
      // Without this, a sync throw bypasses allSettled and escapes to the
      // caller's catch with optimistic state still applied.
      //
      // Pre-existing driver race: parallel createProject calls in cloud race
      // on spertcfd_settings/{uid}.projectOrder. Display order may be wrong;
      // data correct. Documented as a known limitation for v0.13.0.
      const addedResults = await Promise.allSettled(
        result.added.map((p) =>
          Promise.resolve().then(() => driver.createProject(p)),
        ),
      );

      const { failedAddedIds, addedOk, writeFailedCount } = computeWriteRollback(
        addedResults,
        result.added,
      );

      // ── Roll back failed adds ────────────────────────────────────
      if (failedAddedIds.size > 0) {
        setProjects((prev) => prev.filter((p) => !failedAddedIds.has(p.id)));
        addedResults.forEach((r, i) => {
          if (r.status === 'rejected') {
            console.error(
              'applyImportMerge: createProject failed',
              result.added[i].id,
              (r.reason as { code?: string }).code ?? 'unknown',
            );
          }
        });
      }

      // ── Single-project auto-switch (AFTER await) ─────────────────
      // Deferred until after rollback so we only switch to a project that
      // actually exists. Applies to single-file adds and copies; never to
      // replaces, skips, or multi-project imports.
      if (driverRef.current === driver && shouldAutoSwitch(incoming.length, result, failedAddedIds)) {
        const newId = result.added[0].id;
        driver.setActiveProjectId(newId);
        setActiveProjectId(newId);
      }

      // ── All-adds-failed-with-no-replaces → error outcome ─────────
      // Returns ok:false so the caller routes to the error phase (red
      // banner), not the green success phase. Optimistic state has been
      // fully rolled back at this point.
      if (
        result.added.length > 0 &&
        addedOk === 0 &&
        result.replaced.length === 0
      ) {
        return {
          ok: false,
          added: 0,
          replaced: 0,
          skipped: result.skipped.length,
          addFailedCount: writeFailedCount,
          errorKind: 'write-failed',
        };
      }

      // v0.21.0 (DASH26 R2, O55; Story Map R84): colours and archive are kept
      // by id, so a written project can land hidden (a Replace keeps the
      // existing id; Add as Copy keeps the file's, which can meet a stale
      // entry). Each one is named.
      const prefsNow = driver.getProjectPrefs();
      const archivedNames =
        prefsNow.status === 'ready'
          ? [...result.added.filter((p) => !failedAddedIds.has(p.id)), ...result.replaced]
              .filter((p) => isProjectArchived(prefsNow.prefs, p.id))
              .map((p) => p.name)
          : [];
      return {
        ok: true,
        added: addedOk,
        replaced: result.replaced.length, // optimistic; fire-and-forget
        skipped: result.skipped.length,
        addFailedCount: writeFailedCount > 0 ? writeFailedCount : undefined,
        archivedNames: archivedNames.length > 0 ? archivedNames : undefined,
      };
    },
    [driver, projects, activeProjectId],
  );
  const applyImportMerge = useCallback(
    (args: Parameters<typeof writeImport>[0]) => {
      const done = writeImport(args);
      importRef.current = done.catch(() => {});
      return done;
    },
    [writeImport],
  );
  const whenNotImporting = useCallback(async () => { await importRef.current; }, []);
  const reloadList = useCallback(() => readListRef.current(), []);

  const moveProject = useCallback(
    (draggedId: string, targetId: string, shownIds?: readonly string[]) => {
      const held = projectsRef.current.map((p) => p.id);
      const shown = new Set(shownIds ?? held);
      const move: PendingMove = { draggedId, targetId, shown };
      if (!moveAmongShown(held, shown, draggedId, targetId)) return;
      if (pendingMovesRef.current.length === 0) confirmedOrderRef.current = held;
      pendingMovesRef.current = [...pendingMovesRef.current, move];
      setProjects((prev) => applyMove(prev, move));

      const settle = (outcome: MoveOutcome) => {
        pendingMovesRef.current = pendingMovesRef.current.filter((m) => m !== move);
        if (driverRef.current !== driver) return;
        if (outcome.kind === 'written') confirmedOrderRef.current = outcome.order;
        // `written` shows the order written; every other outcome the order
        // before this drop. Either way the drops still waiting go on top.
        const base = confirmedOrderRef.current;
        const waiting = pendingMovesRef.current;
        setProjects((prev) => waiting.reduce(applyMove, inOrder(prev, base)));
      };
      driver
        .moveProject({ draggedId, targetId, shownIds: [...shown], heldIds: held })
        .then(settle, (err) => {
          console.error('Failed to move project:', (err as { code?: string }).code ?? 'unknown');
          settle({ kind: 'failed' });
        });
    },
    [driver]
  );

  return (
    <ProjectListContext.Provider
      value={{
        projects,
        activeProjectId,
        isLoaded: settled !== null,
        unreachable: settled === 'unreachable',
        retryList,
        driverLoading: settled !== 'read' || rereading,
        reloadList,
        whenNotImporting,
        projectUpdateKey,
        importedActiveProject,
        createProject,
        loadSampleProject,
        cloneProject,
        deleteProject,
        leaveProject,
        isLeaving,
        leavingIds,
        switchProject,
        renameProject,
        applyImportMerge,
        moveProject,
      }}
    >
      {children}
    </ProjectListContext.Provider>
  );
}
