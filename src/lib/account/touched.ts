// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * This browser's driver, and the projects made or edited in this page while
 * signed out (v0.27.0): after a sign-in here the move is offered for those, and
 * never for what somebody else left in this browser. Forgotten at every
 * sign-out and every signed-in settle.
 */
import { createLocalStorageDriver } from '@/lib/local-storage-driver';
import type { StorageDriver } from '@/lib/storage-driver';

let touched = new Set<string>();

export function browserDriver(): StorageDriver {
  const driver = createLocalStorageDriver();
  const { createProject, saveProject } = driver;
  // A refused write throws: that project was not made here.
  driver.createProject = (project, placement) => {
    const made = createProject(project, placement);
    touched.add(project.id);
    return made;
  };
  driver.saveProject = (project, from, how) => {
    const saved = saveProject(project, from, how);
    touched.add(project.id);
    return saved;
  };
  return driver;
}

/** The set as it is now; the page then forgets it. */
export function takeTouched(): ReadonlySet<string> {
  const taken = touched;
  touched = new Set();
  return taken;
}
