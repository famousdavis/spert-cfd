// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * The session's generation (v0.27.0). It rises at every sign-in, ending and
 * change of person. A step holds the life it began in and checks it after every
 * wait, so nothing of a session that is over settles later.
 */
export interface Life {
  live(): boolean;
  /** Resolves when the life is over. */
  readonly ended: Promise<void>;
}

function begin(): Life & { end(): void } {
  let alive = true;
  let resolve = () => {};
  const ended = new Promise<void>((r) => { resolve = r; });
  return {
    ended,
    live: () => alive,
    end() {
      alive = false;
      resolve();
    },
  };
}

let current = begin();
export const currentLife = (): Life => current;

/** End the life there is, and begin the next. */
export function nextLife(): Life {
  current.end();
  current = begin();
  return current;
}

/** The session ended while a step waited. */
export const ENDED = 'spert/session-ended';
/** The account did not answer in time. */
export const NO_ANSWER = 'spert/no-answer';
const coded = (code: string): Error => Object.assign(new Error(code), { code });

export const codeOf = (err: unknown): string => {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : 'unknown';
};

/** `answer`, unless the life ends first or `ms` pass: then it rejects with one of the two codes above. */
export async function within<T>(life: Life, answer: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(coded(NO_ANSWER)), ms); });
  const over = life.ended.then(() => { throw coded(ENDED); });
  try {
    const got = await Promise.race([answer, over, late]);
    if (!life.live()) throw coded(ENDED); // an answer that came as the session ended is no answer
    return got;
  } catch (err) {
    throw life.live() ? err : coded(ENDED);
  } finally {
    clearTimeout(timer);
  }
}
