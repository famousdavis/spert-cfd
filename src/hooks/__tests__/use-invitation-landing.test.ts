// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { describe, it, expect, vi } from 'vitest';
import { handleModelsChanged, handleClaimSettled, fileClaimedRows, authEdge } from '../use-invitation-landing';
import { SESSION_KEY } from '@/lib/invite-capture';

function makeDeps(initialToken: string | null) {
  let token = initialToken;
  const setState = vi.fn();
  const getItem = vi.fn((key: string) => (key === SESSION_KEY ? token : null));
  const removeItem = vi.fn((key: string) => {
    if (key === SESSION_KEY) token = null;
  });
  return {
    setState,
    sessionStorage: { getItem, removeItem },
  };
}

function makeEvent(claimed: Array<{ appId: string; modelId: string; modelName: string }>) {
  // The pure handler reads only `evt.detail.claimed`, so a plain object
  // satisfies the contract without needing a real CustomEvent.
  return { detail: { claimed } } as unknown as Event;
}

describe('handleModelsChanged (Lesson 27 SESSION_KEY gate)', () => {
  it('does NOT transition when SESSION_KEY is absent (normal sign-in path)', () => {
    const deps = makeDeps(null);
    const evt = makeEvent([
      { appId: 'spertcfd', modelId: 'm1', modelName: 'Project One' },
    ]);

    handleModelsChanged(evt, deps);

    expect(deps.setState).not.toHaveBeenCalled();
    expect(deps.sessionStorage.removeItem).not.toHaveBeenCalled();
  });

  it('transitions to claimed and clears SESSION_KEY when token is present', () => {
    const deps = makeDeps('token-abc');
    const evt = makeEvent([
      { appId: 'spertcfd', modelId: 'm1', modelName: 'Project One' },
      { appId: 'spertcfd', modelId: 'm2', modelName: 'Project Two' },
    ]);

    handleModelsChanged(evt, deps);

    expect(deps.sessionStorage.removeItem).toHaveBeenCalledWith(SESSION_KEY);
    expect(deps.setState).toHaveBeenCalledTimes(1);
    expect(deps.setState).toHaveBeenCalledWith({
      kind: 'claimed',
      modelNames: ['Project One', 'Project Two'],
    });
  });

  it('does NOT transition when claimed payload is empty even with SESSION_KEY present', () => {
    const deps = makeDeps('token-abc');
    const evt = makeEvent([]);

    handleModelsChanged(evt, deps);

    expect(deps.setState).not.toHaveBeenCalled();
    // SESSION_KEY removal is also skipped — the gate cleared the read,
    // but the empty-payload short-circuit comes before removeItem.
    expect(deps.sessionStorage.removeItem).not.toHaveBeenCalled();
  });

  // v0.25.3 (WI-3 ruling R9): an empty name is shown as "Untitled", not dropped. Until then this test pinned the
  // filter that dropped it; a claim whose only row was nameless then reported "a shared project".
  it('shows an empty modelName as "Untitled" in the claimed list (R9)', () => {
    const deps = makeDeps('token-abc');
    const evt = makeEvent([
      { appId: 'spertcfd', modelId: 'm1', modelName: 'Real Project' },
      { appId: 'spertcfd', modelId: 'm2', modelName: '' },
    ]);

    handleModelsChanged(evt, deps);

    expect(deps.setState).toHaveBeenCalledWith({
      kind: 'claimed',
      modelNames: ['Real Project', 'Untitled'],
    });
  });

  it('survives sessionStorage.removeItem throwing (private mode / quota)', () => {
    const setState = vi.fn();
    const getItem = vi.fn(() => 'token-abc');
    const removeItem = vi.fn(() => {
      throw new Error('QuotaExceededError');
    });
    const evt = makeEvent([
      { appId: 'spertcfd', modelId: 'm1', modelName: 'Project One' },
    ]);

    expect(() =>
      handleModelsChanged(evt, { setState, sessionStorage: { getItem, removeItem } }),
    ).not.toThrow();
    expect(setState).toHaveBeenCalledWith({
      kind: 'claimed',
      modelNames: ['Project One'],
    });
  });
});

// ── v0.25.3 (WI-3): filing the rows, the settled event, and the sign-in edges ──────────────────────────────────────

describe('fileClaimedRows: the filter key is the callable\'s "spertcfd"', () => {
  it('rows for this app are claimed, with only this app\'s names', () => {
    expect(
      fileClaimedRows([
        { appId: 'spertstorymap', modelId: 's1', modelName: 'Map' },
        { appId: 'spertcfd', modelId: 'p1', modelName: 'Team board' },
      ]),
    ).toEqual({ kind: 'claimed', modelNames: ['Team board'] });
  });

  it('a row carrying the consent id "spert-cfd" counts as another app\'s, shown raw (R5)', () => {
    expect(fileClaimedRows([{ appId: 'spert-cfd', modelId: 'p1', modelName: 'Team board' }])).toEqual({
      kind: 'claimed_elsewhere',
      apps: ['spert-cfd'],
    });
  });

  it('rows only for other apps: claimed_elsewhere, de-duplicated in claim order', () => {
    expect(
      fileClaimedRows([
        { appId: 'spertstorymap', modelId: 's1', modelName: 'A' },
        { appId: 'ganttapp', modelId: 'g1', modelName: 'B' },
        { appId: 'spertstorymap', modelId: 's2', modelName: 'C' },
      ]),
    ).toEqual({ kind: 'claimed_elsewhere', apps: ['SPERT Story Map', 'GanttApp'] });
  });

  it('R9: an empty, whitespace-only or missing name is "Untitled", and the row still counts', () => {
    expect(
      fileClaimedRows([
        { appId: 'spertcfd', modelId: 'p1', modelName: '' },
        { appId: 'spertcfd', modelId: 'p2', modelName: '   ' },
        { appId: 'spertcfd', modelId: 'p3' },
      ]),
    ).toEqual({ kind: 'claimed', modelNames: ['Untitled', 'Untitled', 'Untitled'] });
  });

  it('no rows: null', () => {
    expect(fileClaimedRows([])).toBeNull();
  });
});

describe('handleModelsChanged after WI-3', () => {
  it('R9: a claim whose only row is nameless reaches claimed and consumes the key', () => {
    const deps = makeDeps('token-abc');
    handleModelsChanged(makeEvent([{ appId: 'spertcfd', modelId: 'm1', modelName: '' }]), deps);
    expect(deps.setState).toHaveBeenCalledWith({ kind: 'claimed', modelNames: ['Untitled'] });
    expect(deps.sessionStorage.removeItem).toHaveBeenCalledWith(SESSION_KEY);
  });

  it('rows for another app reach claimed_elsewhere and consume the key', () => {
    const deps = makeDeps('token-abc');
    handleModelsChanged(makeEvent([{ appId: 'spertforecaster', modelId: 'f1', modelName: 'X' }]), deps);
    expect(deps.setState).toHaveBeenCalledWith({ kind: 'claimed_elsewhere', apps: ['SPERT Forecaster'] });
    expect(deps.sessionStorage.removeItem).toHaveBeenCalledWith(SESSION_KEY);
  });

  it('an event with no detail changes nothing', () => {
    const deps = makeDeps('token-abc');
    handleModelsChanged({ detail: null } as unknown as Event, deps);
    expect(deps.setState).not.toHaveBeenCalled();
  });
});

describe('handleClaimSettled (key-gated, R1)', () => {
  const settled = (detail: unknown) => ({ detail }) as unknown as Event;

  it('without the key: nothing, so a sign-in with no link is never told that no invitation was found', () => {
    const deps = makeDeps(null);
    handleClaimSettled(settled({ outcome: 'none', email: 'a@b.c' }), deps);
    expect(deps.setState).not.toHaveBeenCalled();
  });

  it('with the key: failed with the detail, and the key consumed', () => {
    const deps = makeDeps('token-abc');
    handleClaimSettled(settled({ outcome: 'error', code: 'functions/internal' }), deps);
    expect(deps.sessionStorage.removeItem).toHaveBeenCalledWith(SESSION_KEY);
    expect(deps.setState).toHaveBeenCalledWith({ kind: 'failed', settled: { outcome: 'error', code: 'functions/internal' } });
  });

  it('a detail-less event changes nothing and keeps the key', () => {
    const deps = makeDeps('token-abc');
    handleClaimSettled(settled(null), deps);
    expect(deps.setState).not.toHaveBeenCalled();
    expect(deps.sessionStorage.removeItem).not.toHaveBeenCalled();
  });
});

describe('authEdge', () => {
  it('pre_auth → claiming at sign-in; claiming → idle at sign-out (R2)', () => {
    expect(authEdge({ kind: 'pre_auth', tokenId: 't' }, true)).toEqual({ kind: 'claiming', tokenId: 't' });
    expect(authEdge({ kind: 'claiming', tokenId: 't' }, false)).toEqual({ kind: 'idle' });
  });

  it('nothing else moves: an answer that arrived first is never overwritten by sign-in', () => {
    expect(authEdge({ kind: 'pre_auth', tokenId: 't' }, false)).toBeNull();
    expect(authEdge({ kind: 'claiming', tokenId: 't' }, true)).toBeNull();
    expect(authEdge({ kind: 'failed', settled: null }, true)).toBeNull();
    expect(authEdge({ kind: 'claimed', modelNames: ['A'] }, true)).toBeNull();
    expect(authEdge({ kind: 'idle' }, true)).toBeNull();
  });
});
