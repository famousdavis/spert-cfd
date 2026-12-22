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
  useRef,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import type { Project, WorkflowState, Snapshot, ProjectSettings } from '@/types';
import { useProjectList } from './project-list-context';
import { useStorage } from './storage-context';
import type { StorageDriver } from '@/lib/storage-driver';
import { isStorageFullError } from '@/lib/storage-errors';

/** An open project that could not be read from the account is read again after this long, and when the browser comes back online. */
const PROJECT_RETRY_MS = 15_000;

interface ActiveProjectContextValue {
  project: Project | null;
  /** v0.27.0: the open project could not be read from the account, and nothing of it is here. It is tried again by itself. */
  unreachable: boolean;
  /** "Try again". */
  retryProject: () => void;
  workflow: WorkflowState[];
  snapshots: Snapshot[];
  settings: ProjectSettings;
  updateWorkflow: (states: WorkflowState[]) => void;
  /** `filled`: a day new here came from Add Row, its counts copied by the page, not typed. */
  updateSnapshots: (snapshots: Snapshot[], how?: { filled?: boolean }) => void;
  updateSettings: (patch: Partial<ProjectSettings>) => void;
  /**
   * v0.19.0 (DASH26 R25, O24): true once a save of an edit was refused because
   * the browser's storage is full. The edit stays on screen (it is in this
   * copy) and is saved with the next edit that fits. Cleared by
   * `dismissStorageFull` and by the next save that succeeds.
   */
  storageFull: boolean;
  dismissStorageFull: () => void;
}

const DEFAULT_SETTINGS: ProjectSettings = {
  gridSortNewestFirst: true,
  showWipWarnings: true,
  metricsPeriod: { kind: 'all' },
};

const ActiveProjectContext = createContext<ActiveProjectContextValue | null>(null);

/**
 * Saves an edit without ever throwing (v0.19.0, DASH26 R25). It is called
 * INSIDE a `setProject` updater, and the local driver writes localStorage
 * synchronously: a refused write (storage full) used to throw out of the
 * updater, React took it for a render error of ActiveProjectProvider, and the
 * app's outermost boundary replaced the whole app, the edit lost (measured,
 * Opus-R1b-2 -01). Here a synchronous throw becomes a rejection like any other.
 */
function saveEdit(
  driver: StorageDriver,
  project: Project,
  from: Project,
  where: string,
  onSaved: (storageFull: boolean) => void,
  how?: { filled?: boolean },
): void {
  let saved: Promise<void>;
  try {
    saved = driver.saveProject(project, from, how);
  } catch (err) {
    saved = Promise.reject(err);
  }
  saved.then(
    () => onSaved(false),
    (err: unknown) => {
      const { code, name } = (err ?? {}) as { code?: unknown; name?: unknown };
      console.error(`${where}: saveProject failed`, code ?? name ?? 'unknown');
      if (isStorageFullError(err)) onSaved(true);
    },
  );
}

export function useActiveProject() {
  const ctx = useContext(ActiveProjectContext);
  if (!ctx) {
    throw new Error('useActiveProject must be used within ActiveProjectProvider');
  }
  return ctx;
}

export function ActiveProjectProvider({ children }: { children: ReactNode }) {
  const { activeProjectId, projectUpdateKey, projects, importedActiveProject, isLeaving } = useProjectList();
  const { driver } = useStorage();
  const [project, setProject] = useState<Project | null>(null);
  const [storageFull, setStorageFull] = useState(false);
  const dismissStorageFull = useCallback(() => setStorageFull(false), []);
  // v0.27.0: a new driver is another place; the project open in the one before is not shown with it.
  const [driverSeen, setDriverSeen] = useState(driver);
  const [failed, setFailed] = useState(false);
  if (driverSeen !== driver) {
    setDriverSeen(driver);
    setProject(null);
    setFailed(false);
  }
  const listedName = projects.find((p) => p.id === activeProjectId)?.name;

  // Load project when activeProjectId changes — async with cancellation.
  // projectUpdateKey is bumped by applyImportMerge after a local-mode replace
  // of the active project, forcing a fresh read from storage. Cloud mode never
  // increments the key; it sets importedActiveProject (below).
  // v0.27.0: an account that could not be reached is asked again by itself. A
  // refusal (deleted, or access lost) is an answer: nothing more is asked.
  const loadRef = useRef<() => void>(() => {});
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- another project, another answer
    setFailed(false);
    if (!activeProjectId) {
      setProject(null);
      return;
    }
    let cancelled = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      clearTimeout(again);
      driver.loadProject(activeProjectId).then((p) => {
        if (cancelled) return;
        window.removeEventListener('online', load);
        setProject(p);
        setFailed(false);
      }).catch((err: unknown) => {
        const code = (err as { code?: string }).code ?? 'unknown';
        console.error('Failed to load project:', code);
        if (cancelled || driver.mode !== 'cloud') return;
        const refused = code === 'permission-denied';
        // Never the project open before, under this one's name.
        setProject((prev) => (!refused && prev?.id === activeProjectId ? prev : null));
        setFailed(!refused);
        if (refused) window.removeEventListener('online', load);
        else again = setTimeout(load, PROJECT_RETRY_MS);
      });
    };
    loadRef.current = load;
    if (driver.mode === 'cloud') window.addEventListener('online', load);
    load();
    return () => {
      cancelled = true;
      clearTimeout(again);
      window.removeEventListener('online', load);
    };
  }, [activeProjectId, driver, projectUpdateKey]);
  const retryProject = useCallback(() => loadRef.current(), []);

  // v0.17.6: take a rename of the open project into this copy. renameProject
  // (ProjectListContext) saves the stored project under the new name and
  // never sees this copy, and every save below writes this copy whole, name
  // included: without this, the next edit (Add Row, a settings toggle, a
  // workflow change) wrote the old name back over the rename, in both modes.
  // Only when the list's name CHANGES, never whenever the two differ: in
  // cloud mode the doc listener can deliver another editor's rename before
  // the list listener does, and the list's older name must not replace it.
  // Nothing is saved here; the next edit saves the name with it.
  useEffect(() => {
    if (listedName === undefined) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- adopt a rename saved by ProjectListContext (v0.17.6)
    setProject((prev) =>
      prev && prev.id === activeProjectId && prev.name !== listedName
        ? { ...prev, name: listedName }
        : prev,
    );
  }, [listedName, activeProjectId]);

  // v0.17.7: take a cloud-mode import that replaced the open project into
  // this copy. applyImportMerge saves the import and never sees this copy,
  // and the doc listener below never hears this device's own save, so before
  // this the copy kept the pre-import data and the next edit wrote it back
  // over the import. Only the fields the save writes are taken; owner,
  // members and the change log stay as loaded, as they do in the stored
  // project. Nothing is saved here; the import's own save is in flight.
  useEffect(() => {
    if (!importedActiveProject) return;
    const { id, name, workflow, snapshots, settings } = importedActiveProject;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- adopt an import saved by ProjectListContext (v0.17.7)
    setProject((prev) =>
      prev && prev.id === id ? { ...prev, name, workflow, snapshots, settings } : prev,
    );
  }, [importedActiveProject]);

  // Subscribe to remote changes in cloud mode
  useEffect(() => {
    if (!activeProjectId || driver.mode !== 'cloud') return;
    const unsub = driver.onProjectChange(activeProjectId, (remoteProject) => {
      if (remoteProject) {
        setProject(remoteProject);
      }
    });
    return unsub;
  }, [activeProjectId, driver]);

  // I2 — Listen for access-revocation events dispatched by the Firestore driver.
  useEffect(() => {
    if (driver.mode !== 'cloud') return;
    const handleAccessRevoked = (e: Event) => {
      const custom = e as CustomEvent<{ id: string }>;
      // v0.25.7 (A-01): a project this person is leaving is not emptied here.
      // Its listener is refused once the Leave lands, and that can come
      // before the Leave's own answer; ProjectListContext then moves the open
      // project on, so the CFD tab is never left blank in between. After that
      // move this id is no longer the active one, so a later event is ignored.
      if (isLeaving(custom.detail.id)) return;
      if (custom.detail.id === activeProjectId) {
        setProject(null);
        setFailed(false);
        // TODO (L1 / future): surface a user-visible message once a
        // notification channel exists.
      }
    };
    window.addEventListener('spert:project-access-revoked', handleAccessRevoked);
    return () => {
      window.removeEventListener('spert:project-access-revoked', handleAccessRevoked);
    };
  }, [driver.mode, activeProjectId, isLeaving]);

  // Flush pending writes on unmount
  useEffect(() => {
    return () => { void driver.flush(); };
  }, [driver]);

  // D2: Register both beforeunload (desktop) and pagehide (iOS Safari, bfcache)
  // with distinct handler references so removeEventListener can unregister each
  // independently.
  // v0.27.0: a transaction started at a close does not arrive (measured), so at
  // `pagehide` the field in focus commits first, and then what the account does
  // not have is kept in this browser.
  useEffect(() => {
    const handleBeforeUnload = () => { void driver.flush(); };
    const handlePageHide = () => {
      flushSync(() => (document.activeElement as HTMLElement | null)?.blur?.());
      driver.closeHold?.();
      void driver.flush();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [driver]);

  // v0.27.0: every edit is built on `project` as THIS render has it, the same
  // object the components drew `workflow`, `snapshots` and `settings` from. In
  // cloud mode the driver is given both, so a delivery between the render and
  // the edit is not taken for the person's change, and it gives back the copy to
  // show. In local mode the edit goes on the newest copy, as before.
  const edit = useCallback(
    (patch: (p: Project) => Partial<Project>, where: string, how?: { filled?: boolean }) => {
      if (!project) return;
      if (driver.mode === 'cloud') {
        saveEdit(driver, { ...project, ...patch(project) }, project, where, setStorageFull, how);
        return;
      }
      setProject((prev) => {
        if (!prev) return prev;
        const updated = { ...prev, ...patch(prev) };
        saveEdit(driver, updated, prev, where, setStorageFull);
        return updated;
      });
    },
    [driver, project],
  );
  const updateWorkflow = useCallback(
    (workflow: WorkflowState[]) => edit(() => ({ workflow }), 'updateWorkflow'),
    [edit],
  );
  const updateSnapshots = useCallback(
    (snapshots: Snapshot[], how?: { filled?: boolean }) => edit(() => ({ snapshots }), 'updateSnapshots', how),
    [edit],
  );
  const updateSettings = useCallback(
    (patch: Partial<ProjectSettings>) => edit((p) => ({ settings: { ...p.settings, ...patch } }), 'updateSettings'),
    [edit],
  );

  return (
    <ActiveProjectContext.Provider
      value={{
        project,
        unreachable: failed && project === null,
        retryProject,
        workflow: project?.workflow ?? [],
        snapshots: project?.snapshots ?? [],
        settings: project?.settings ?? DEFAULT_SETTINGS,
        updateWorkflow,
        updateSnapshots,
        updateSettings,
        storageFull,
        dismissStorageFull,
      }}
    >
      {children}
    </ActiveProjectContext.Provider>
  );
}
