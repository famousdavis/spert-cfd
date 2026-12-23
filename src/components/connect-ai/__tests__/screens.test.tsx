// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// Connect AI's screens on the whole page, over the fake relay (v0.28.0). ⚠️ Every sentence is compared with a literal
// copy of the approved words, never with what the page imports.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';

const route = vi.hoisted(() => ({ path: '/' }));
vi.mock('firebase/firestore', async () => (await import('@/lib/account/__tests__/fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('@/lib/account/__tests__/fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => (await import('@/lib/account/__tests__/fake-suite')).firebaseLib({}));
vi.mock('firebase/functions', async () => (await import('@/lib/connect-ai/__tests__/relay')).functionsModule);
vi.mock('next/navigation', async () => ({
  ...(await import('@/lib/account/__tests__/load-app')).navigation, usePathname: () => route.path,
}));

import { person, world } from '@/lib/account/__tests__/fake-suite';
import { click, closeApp, loadApp, pageSettles } from '@/lib/account/__tests__/load-app';
import { accept, aProject, putInAccount, putInBrowser } from '@/lib/account/__tests__/page-load';
import { deleteProject } from '@/lib/storage';
import { goOffline, goOnline, newRelay, relay } from '@/lib/connect-ai/__tests__/relay';
import { closeTabs, openTab } from '@/lib/connect-ai/__tests__/tabs';

const nav = () => document.querySelector<HTMLButtonElement>('[data-sf="nav-app"]')!.firstElementChild as HTMLButtonElement;
const dialogs = () => screen.queryAllByRole('dialog');
const dialog = () => dialogs().at(-1)!;
/** What a person reads: without the words for screen readers only, whitespace collapsed. */
function read(el: Element): string {
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll('.sf-sr').forEach((s) => s.remove());
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
}
const paragraphs = (el: Element = dialog()) => [...el.querySelectorAll('p, li')].map(read).filter(Boolean);
const buttons = (el: Element = dialog()) => within(el as HTMLElement).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? read(b));
const alerts = () => [...document.querySelectorAll('[data-sf="notices"] [role="alert"]')];
const escape = () => act(async () => { fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }); });
async function pass(ms: number): Promise<void> {
  await act(() => vi.advanceTimersByTimeAsync(ms));
  await pageSettles();
}
async function press(): Promise<void> {
  fireEvent.click(nav());
  await pageSettles();
}
async function connect(): Promise<void> {
  await press();
  await click('Connect', dialog());
}
const setUp = (active: string | null = 'p1') => {
  putInBrowser(aProject('p1', 'Checkout'), aProject('p2', 'Search'));
  if (active) localStorage.setItem('spertcfd-active-project', active);
};
const archive = (...ids: string[]) =>
  localStorage.setItem('spertcfd-project-prefs', JSON.stringify(Object.fromEntries(ids.map((id) => [id, { archived: true }]))));

const written: string[] = [];
beforeEach(() => {
  route.path = '/';
  vi.useFakeTimers({ now: new Date(2026, 5, 18, 12, 41) });
  newRelay();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  written.length = 0;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => { written.push(t); } } });
});
afterEach(() => {
  closeTabs();
  closeApp();
  expect(relay().faults).toEqual([]);
  vi.useRealTimers();
});

const AI_CONSENT = [
  'This lets an AI assistant, such as Claude, ChatGPT, Copilot or Gemini, read Checkout and help you understand its chart.',
  'The connection is read-only. The assistant cannot change anything in SPERT® CFD.',
  'Only this project is shared: its name, workflow, daily counts and metrics. The connection stays with it, even if you open another project.',
  "While you are connected, a copy is kept on SPERT's relay server, whether or not you are signed in.",
  'The copy is deleted when you disconnect or sign out, and when you sign in, or delete, archive or leave this project.',
  'Otherwise the connection expires seven days after it was last used, and 30 days after you connected at the latest. The copy is deleted soon after.',
  'By pressing Connect, you agree to the Terms of Service ↗.',
];

const PROMPT = `I'm working in SPERT® CFD and I'd like your help understanding my cumulative flow diagram.

My pairing code is amber-river-1001.

Please:
1. Call resolve_session_code with that code, then get_session_info.
2. Call cfd_get_flow_summary to read a summary of my project.
3. Find one place where work piled up in this project. Give the dates and counts from the grid, one or two likely explanations, and one question for the team that would tell them apart.

A few things to know:

- Daily counts show how many items were in each state, not which items moved.
- Done is cumulative: it counts every item finished so far.
- Quote the metrics as the summary gives them, each with its period. Don't calculate your own.
- Call cfd_explain_method before you explain a metric.

This connection is READ-ONLY. You can't change anything in my project, so if something should change, just tell me what and where.`;

describe('the button', () => {
  const seen = () => [read(nav()), nav().title, nav().getAttribute('aria-disabled')];

  it('is first in the group with Settings, and is no tab', async () => {
    setUp();
    await loadApp();
    const row = [...document.querySelector('[data-sf="nav-app"]')!.children].map(read);
    expect(row).toEqual(['Connect AI', 'Settings', 'About', 'Help Center ↗ (opens in a new tab)']);
    expect(nav().className).toBe('sf-tab');
    expect([nav().hasAttribute('aria-current'), nav().hasAttribute('aria-label'), nav().disabled]).toEqual([false, false, false]);
    expect(seen()).toEqual(['Connect AI', 'Connect an AI assistant', null]);
  });

  it.each(['/changelog', '/no-such-page'])('is on %s too, and works there', async (path) => {
    route.path = path;
    setUp();
    await loadApp();
    await press();
    expect(within(dialog()).getByRole('heading').textContent).toBe('Connect an AI assistant');
  });

  it.each<[string, () => void]>([
    ['Create a project to connect an AI assistant', () => {}],
    ['Create or unarchive a project to connect an AI assistant', () => { setUp(null); archive('p1', 'p2'); }],
    ['Open a project to connect an AI assistant', () => setUp(null)],
    ['Unarchive this project to connect an AI assistant', () => { setUp(); archive('p1'); }],
  ])('cannot be used, and says why: %s', async (reason, given) => {
    given();
    await loadApp();
    expect(seen()).toEqual(['Connect AI', reason, 'true']);
    expect(nav().disabled).toBe(false); // Tab still reaches it
    await press();
    expect(dialogs()).toEqual([]);
  });

  it('cannot be used while the account\'s projects are not known', async () => {
    accept();
    localStorage.setItem('spertcfd-acct:hint', '1');
    world().authReady = new Promise(() => {});
    await loadApp();
    expect(seen()).toEqual(['Connect AI', "Your projects haven't loaded yet", 'true']);
  });

  it('says "AI" with a dot while a session is live, and can then always be used', async () => {
    setUp();
    await loadApp();
    const before = nav();
    await connect();
    await click('Done', dialog());
    expect(seen()).toEqual(['AI', 'AI session active', null]);
    expect(nav()).toBe(before); // one element in every state: focus stays
    const dot = () => nav().querySelector('[aria-hidden="true"]')!.className;
    expect(dot()).toBe('mr-1.5 h-1.5 w-1.5 rounded-full bg-(--sf-text-muted)');
    await act(async () => relay().assistant(relay().id));
    expect(dot()).toBe('mr-1.5 h-1.5 w-1.5 rounded-full animate-pulse bg-(--sf-accent)');
  });
});

describe('the consent dialog', () => {
  it('has the approved words, and starts nothing by itself', async () => {
    setUp();
    await loadApp();
    await press();
    expect(within(dialog()).getByRole('heading').textContent).toBe('Connect an AI assistant');
    expect(paragraphs()).toEqual(AI_CONSENT);
    expect([...dialog().querySelectorAll('strong')].map(read)).toEqual([
      'Checkout', 'The connection is read-only. The assistant cannot change anything in SPERT® CFD.',
    ]);
    const links = within(dialog()).getAllByRole('link');
    expect(links.map((l) => [read(l), l.getAttribute('href'), l.getAttribute('target'), l.getAttribute('rel')])).toEqual([
      ['Terms of Service ↗', 'https://spertsuite.com/TOS.pdf', '_blank', 'noopener noreferrer'],
      ['AI privacy notice ↗', 'https://spertsuite.com/ai-privacy', '_blank', 'noopener noreferrer'],
    ]);
    expect(links.map((l) => l.querySelector('.sf-sr')!.textContent)).toEqual(Array(2).fill(' (opens in a new tab)'));
    expect(buttons()).toEqual(['Close', 'Cancel', 'Connect']);
    expect(relay().asked).toEqual([]);
  });

  it.each(['Cancel', 'Escape'])('%s closes it, connects nothing and gives focus back', async (how) => {
    setUp();
    await loadApp();
    await press();
    expect(dialog().contains(document.activeElement)).toBe(true);
    if (how === 'Escape') await escape();
    else await click(how, dialog());
    expect(dialogs()).toEqual([]);
    expect(document.activeElement).toBe(nav());
    expect(relay().asked).toEqual([]);
  });

  it('asks at every new connection, and not when a reload carries on with one', async () => {
    setUp();
    await loadApp();
    await connect();
    await click('Disconnect', dialog());
    await click('Disconnect', dialog());
    await pass(2_000);
    expect(dialogs()).toEqual([]);
    await press();
    expect(paragraphs()).toEqual(AI_CONSENT);
    await click('Connect', dialog());
    closeApp();
    await loadApp();
    expect(dialogs()).toEqual([]);
    expect(read(nav())).toBe('AI');
    await press();
    expect(within(dialog()).getByRole('heading').textContent).toBe('Connect AI');
  });

  it('connects nothing when its project is no longer the open one, and says so', async () => {
    accept();
    localStorage.setItem('spertcfd-acct:hint', '1');
    world().currentUser = person('ana');
    putInAccount('ana', aProject('team', 'Team'));
    putInAccount('ana', aProject('other', 'Other'));
    await loadApp();
    await click('Open CFD for Team');
    await press();
    // Deleted on another device while the dialog is open.
    world().docs.delete('spertcfd_projects/team');
    await act(async () => world().tell());
    await pageSettles();
    await click('Connect', dialog());
    expect(paragraphs()).toEqual([
      'Team is no longer the open project, so nothing was connected. Close this window, then press Connect AI again.',
    ]);
    expect(within(dialog()).getAllByRole('button').map(read)).toEqual(['', 'Close']); // the ×, and the one button
    expect(relay().asked).toEqual([]);
    fireEvent.click(within(dialog()).getByText('Close', { selector: 'button' }));
    expect(dialogs()).toEqual([]);
    expect(document.activeElement).toBe(nav());
  });

  it('Cancel during a start stops it', async () => {
    setUp();
    await loadApp();
    world().online = false;
    await connect();
    expect((within(dialog()).getByRole('button', { name: 'Connect' }) as HTMLButtonElement).disabled).toBe(true);
    await click('Cancel', dialog());
    expect(dialogs()).toEqual([]);
    await act(async () => world().connect());
    await pageSettles();
    expect(relay().sessions()).toEqual([]);
    expect(relay().copies).toEqual([]);
    expect([read(nav()), dialogs(), alerts()]).toEqual(['Connect AI', [], []]);
  });
});

describe('the panel', () => {
  async function open(): Promise<void> {
    setUp();
    await loadApp();
    await connect();
  }

  it('has the approved words', async () => {
    await open();
    expect(within(dialog()).getByRole('heading').textContent).toBe('Connect AI');
    expect(read(dialog())).toContain('Waiting for an AI assistant to connect.Project: Checkout');
    expect(read(dialog())).toContain('Pairing codeamber-river-1001Single-use, expires in 15 minutes.');
    expect(paragraphs()).toEqual([
      'Project: Checkout', 'Single-use, expires in 15 minutes.', 'First time with this AI? See the Connect AI setup page ↗',
    ]);
    expect(dialog().querySelector('strong')!.textContent).toBe('Checkout');
    const link = within(dialog()).getByRole('link');
    expect([read(link), link.getAttribute('href')]).toEqual(['Connect AI setup page ↗', 'https://spertsuite.com/help/connect-ai']);
    expect(buttons()).toEqual(['Close', 'Copy code', 'Copy prompt for your AI', 'Disconnect', 'Done']);
  });

  it('copies the code, and the prompt with the code in it', async () => {
    await open();
    await click('Copy code', dialog());
    expect(buttons()).toContain('Copied');
    await pass(1_500);
    await click('Copy prompt for your AI', dialog());
    expect(written).toEqual(['amber-river-1001', PROMPT]);
  });

  it('says that an assistant is connected, and when it used the code', async () => {
    await open();
    const line = () => [...dialog().querySelectorAll('[role="status"]')].at(-1)!;
    const status = line();
    expect([status.textContent, status.className]).toEqual(['', 'min-h-10']); // there before the words, so they are announced
    await act(async () => relay().assistant(relay().id, { tokenHash: 'x' }));
    expect(read(dialog())).toContain('An AI assistant is connected.');
    expect(read(status)).toBe("An AI assistant used your code at 12:41 PM. If you didn't give it the code, press Disconnect.");
    await click('Done', dialog());
    vi.setSystemTime(new Date(2026, 5, 19, 9, 0));
    await press();
    expect(read(line())).toBe("An AI assistant used your code on Jun 18 at 12:41 PM. If you didn't give it the code, press Disconnect.");
    closeApp();
    await loadApp();
    await press();
    expect(paragraphs()).toContain("An AI assistant has used your code. If you didn't give it the code, press Disconnect.");
  });

  it('makes a new code every 10 minutes, until an assistant is connected', async () => {
    await open();
    await pass(10 * 60_000);
    expect(read(dialog())).toContain('amber-river-1002');
    await act(async () => relay().assistant(relay().id));
    await pass(60_000);
    const at = relay().codes;
    for (let i = 0; i < 11; i++) {
      await act(async () => relay().assistant(relay().id));
      await pass(60_000);
    }
    expect(relay().codes).toBe(at);
  });

  it('says that a code could not be made, and tries again', async () => {
    relay().answers = 'no';
    await open();
    expect(paragraphs()).toContain('Could not generate a pairing code. Try again');
    expect(paragraphs()).toContain('First time with this AI? See the Connect AI setup page ↗');
    expect(buttons()).not.toContain('Copy code');
    relay().answers = 'silent';
    await click('Try again', dialog());
    expect(paragraphs()).toContain('Generating…');
    relay().answers = 'yes';
  });

  it('says that the paired project is not the open one, and names it still', async () => {
    await open();
    await click('Done', dialog());
    await click('Open CFD for Search');
    await press();
    expect(paragraphs().slice(0, 2)).toEqual([
      'Project: Checkout',
      "This project isn't open now, so the assistant can't read it. Open it again to continue. To share a different project, disconnect, open that project, and press Connect AI.",
    ]);
    expect(relay().copy!.paired.open).toBe(false);
  });

  it('says that the copy is out of date', async () => {
    await open();
    await click('Done', dialog());
    goOffline();
    await click('Open CFD for Search');
    await press();
    expect(paragraphs()).toContain("The assistant's copy is out of date. SPERT® CFD couldn't send your latest changes and is trying again.");
    await act(async () => goOnline());
    await pageSettles();
    expect(read(dialog())).not.toContain('out of date');
  });

  it('goes when the session ends elsewhere', async () => {
    await open();
    await act(async () => { world().docs.delete(`anonymous_sessions/${relay().id}`); world().tell(); });
    await pageSettles();
    expect(dialogs()).toEqual([]);
    expect(read(nav())).toBe('Connect AI');
    expect(document.activeElement).toBe(nav());
  });
});

describe('Disconnect', () => {
  async function ask(): Promise<void> {
    setUp();
    await loadApp();
    await connect();
    within(dialog()).getByRole('button', { name: 'Disconnect' }).focus();
    await click('Disconnect', dialog());
  }

  it('asks first; Escape belongs to the question alone', async () => {
    await ask();
    expect(within(dialog()).getByRole('heading').textContent).toBe('End this AI session?');
    expect(paragraphs()).toEqual([
      'The AI will be disconnected and will no longer be able to read your project. To use an AI again, press Connect AI to start a new session.',
    ]);
    expect(buttons()).toEqual(['Close', 'Cancel', 'Disconnect']);
    await escape();
    expect(dialogs()).toHaveLength(1);
    expect(within(dialog()).getByRole('heading').textContent).toBe('Connect AI');
    expect(document.activeElement!.textContent).toBe('Disconnect');
    await escape();
    expect(dialogs()).toEqual([]);
    expect(document.activeElement).toBe(nav());
    expect(relay().teardowns()).toEqual([]);
  });

  it('confirmed, ends the session, and focus goes back to the button', async () => {
    await ask();
    relay().answers = 'silent';
    await click('Disconnect', dialog());
    expect(buttons()).toEqual(['Close', 'Disconnecting…', 'Done']);
    expect(read(nav())).toBe('Connect AI');
    await pass(10_000);
    expect(dialogs()).toEqual([]);
    expect(document.activeElement).toBe(nav());
  });
});

describe('the notices', () => {
  it('an ending that failed: the banner, "Try again" and "Dismiss"', async () => {
    setUp();
    await loadApp();
    await connect();
    relay().answers = 'no';
    await click('Disconnect', dialog());
    expect(alerts()).toEqual([]);
    await click('Disconnect', dialog());
    const [banner] = alerts();
    expect([...banner.querySelectorAll('p')].map(read)).toEqual([
      'Your AI assistant may still be connected.',
      'SPERT® CFD could not reach the server to end your Connect AI session. Until it does, a paired AI assistant can still read the last copy of your project. SPERT® CFD keeps trying whenever you are online, and you can retry now with Try again. Otherwise, within 7 days the assistant can no longer read your project.',
    ]);
    expect(banner.className).toBe('sf-notice sf-notice--caution');
    expect(banner.parentElement!.lastElementChild).toBe(banner); // after the account's
    expect(buttons(banner)).toEqual(['Try again', 'Dismiss']);
    relay().answers = 'silent';
    await click('Try again');
    expect(buttons(banner)).toEqual(['Trying…', 'Dismiss']);
    await pass(10_000);
    expect(buttons(alerts()[0])).toEqual(['Try again', 'Dismiss']);
    await click('Dismiss');
    expect(alerts()).toEqual([]);
    relay().answers = 'yes';
    await act(async () => goOnline());
    await pageSettles();
    expect(relay().sessions()).toEqual([]);
  });

  it.each<[string, () => void]>([
    ["You're offline, so Connect AI couldn't start. When you're back online, press Connect AI to try again.", goOffline],
    ["Connect AI couldn't start. Check your internet connection, then press Connect AI to try again.",
      () => { world().fails = (w) => (w.startsWith('set anonymous') ? 'internal' : undefined); }],
    ['Connect AI is already running in another tab of this browser. Press Connect AI again in a moment, or use that tab.',
      () => { void navigator.locks.request('spertcfd-ai', () => new Promise(() => {})); }],
  ])('a start that did not work: %s', async (words, given) => {
    setUp();
    await loadApp();
    given();
    await connect();
    expect(dialogs()).toEqual([]);
    const [notice] = alerts();
    expect([read(notice), notice.className]).toEqual([`${words}Dismiss`, 'sf-notice sf-notice--error']);
    await press();
    expect(alerts()).toEqual([]);
    await click('Connect', dialog());
    expect(alerts()).toHaveLength(1);
    await click('Dismiss');
    expect(alerts()).toEqual([]);
  });

  describe('a start with no answer for 10 seconds', () => {
    const SAID = "Connect AI couldn't start. Check your internet connection, then press Connect AI to try again.Dismiss";
    async function tooSlow(): Promise<void> {
      setUp();
      await loadApp();
      world().online = false;
      await connect();
      await pass(10_000);
      expect([dialogs(), alerts().map(read)]).toEqual([[], [SAID]]);
    }
    const answers = async () => {
      await act(async () => world().connect());
      await pass(30_000);
    };

    it.each<[string, () => Promise<unknown>]>([
      ['nothing is pressed', async () => {}],
      ['Dismiss', () => click('Dismiss')],
      ['Connect AI, then Cancel', async () => { await press(); await click('Cancel', dialog()); }],
    ])('is over, whatever follows: %s', async (_what, then) => {
      await tooSlow();
      await then();
      await answers();
      expect(relay().asked.some((a) => a.how === 'set')).toBe(true); // the session was made after all
      expect([relay().sessions(), relay().copies]).toEqual([[], []]);
      expect(localStorage.getItem('spertcfd-ai-session')).toBeNull();
      expect([dialogs(), read(nav())]).toEqual([[], 'Connect AI']);
    });

    it('Connect again starts another, which works', async () => {
      await tooSlow();
      await press();
      expect(alerts()).toEqual([]);
      await click('Connect', dialog());
      expect(buttons()).toEqual(['Close', 'Cancel', 'Connect']); // it waits, and is not refused
      await answers();
      expect([relay().sessions().length, alerts(), read(nav())]).toEqual([1, [], 'AI']);
      expect(within(dialog()).getByRole('heading').textContent).toBe('Connect AI');
    });
  });
});

describe('in another tab', () => {
  it('the panel says where it runs, whether its project is open there, and can disconnect', async () => {
    setUp();
    const other = await openTab();
    await other.connect();
    world().newTab();
    await loadApp();
    expect(read(nav())).toBe('AI');
    await press();
    expect(read(dialog())).toContain('Waiting for an AI assistant to connect.');
    const elsewhere = ['Project: Checkout', 'Connect AI is running in another tab of this browser. Use that tab for the pairing code. You can disconnect here.'];
    expect(paragraphs()).toEqual(elsewhere);
    expect(buttons()).toEqual(['Close', 'Disconnect', 'Done']);
    await act(() => other.open('p2'));
    expect(paragraphs()).toEqual([...elsewhere, "The assistant can't read this project now, because it isn't open in that tab."]);
    await click('Disconnect', dialog());
    await click('Disconnect', dialog());
    expect(relay().sessions()).toEqual([]);
    expect(other.getAi().phase).toBe('none');
    expect(dialogs()).toEqual([]);
  });

  it('that closes, this one takes it over, and its panel gets a code', async () => {
    setUp();
    const other = await openTab();
    await other.connect();
    world().newTab();
    await loadApp();
    await press();
    act(() => other.close());
    await pageSettles();
    expect(read(dialog())).toContain('amber-river-1001');
    act(() => { deleteProject('p1'); });
    await pageSettles();
    expect(relay().sessions()).toEqual([]);
  });
});

describe('a sign-out by choice while an assistant is connected, with a server that never answers', () => {
  const PROJECT = 'spertcfd_projects/team';
  type App = Awaited<ReturnType<typeof loadApp>>;
  const signedOutTimes = () => world().log.filter((l) => l === 'signOut').length;
  const holds = () => Object.keys(localStorage).filter((k) => k.startsWith('spertcfd-acct:unsent:'));
  const pressIfThere = (name: string) => {
    for (const b of screen.queryAllByRole('button', { name })) fireEvent.click(b);
  };

  /**
   * Ana's account, with a session of an earlier page load. `unread`: the server is asked for the Terms she accepted, and
   * its answer is held until `world().release()`. `unlisted`: her project list cannot be read.
   */
  async function inAccount({ unread = false, unlisted = false } = {}): Promise<App> {
    accept();
    localStorage.setItem('spertcfd-acct:hint', '1');
    world().currentUser = person('ana');
    putInAccount('ana', aProject('team', 'Team'));
    const first = await openTab({ beside: false });
    await first.open('team');
    expect(await first.connect()).toBe('started');
    first.close();
    world().closePage();
    relay().answers = 'silent';
    world().log = [];
    if (unread) {
      localStorage.removeItem('spert_tos_accepted_version');
      world().docs.set('users/ana', { tosVersion: '10-26-2026' });
      world().holds = (what) => what === 'get users/ana';
    }
    if (unlisted) world().fails = (what) => (what.endsWith('list') ? 'unavailable' : undefined);
    return loadApp();
  }

  it('a project list that could not be read ends no session', async () => {
    const app = await inAccount({ unlisted: true });
    await pass(20_000);
    expect(app.getSession().status).toBe('signedIn');
    expect(document.querySelector('main')!.textContent).toContain("Couldn't reach your account.");
    expect([relay().teardowns(), relay().sessions().length]).toEqual([[], 1]);
    expect(localStorage.getItem('spertcfd-ai-session')).not.toBeNull();
    world().fails = () => undefined;
    world().tell();
    await pass(16_000);
    expect([read(nav()), relay().teardowns()]).toEqual(['AI', []]);
  });

  async function unsentChange(app: App): Promise<void> {
    world().fails = (what) => (what.startsWith(`set ${PROJECT}`) ? 'unavailable' : undefined);
    const { driver } = app.getSession();
    const from = (await driver.loadProject('team'))!;
    void driver.saveProject({ ...from, name: 'Unsent' }, from);
    await pageSettles();
  }
  async function asked(): Promise<App> {
    const app = await inAccount();
    await unsentChange(app);
    fireEvent.click(document.querySelector('[data-sf="chip"]')!);
    await click('Sign out', dialog());
    await pass(5_100);
    expect(buttons()).toContain('Stay signed in');
    return app;
  }
  /** The window of the wait: open, busy, and nothing in it to answer. */
  function expectBusy(): void {
    expect(dialogs()).toHaveLength(1);
    expect(within(dialog()).getByRole('button', { name: 'Signing out…' })).toHaveProperty('disabled', true);
    expect(within(dialog()).getByRole('button', { name: 'Close' })).toHaveProperty('disabled', true);
    expect(buttons()).not.toContain('Stay signed in');
    expect(buttons()).not.toContain('Sign out anyway');
  }

  const DURING: Array<[string, (app: App) => unknown]> = [
    ['"Stay signed in"', (app) => { pressIfThere('Stay signed in'); void app.answerQuestion('stay'); }],
    ['Escape', escape],
    ['a press outside the window', () => fireEvent.mouseDown(screen.getByTestId('account-backdrop'))],
    ['a second answer', (app) => { pressIfThere('Sign out anyway'); void app.answerQuestion('anyway'); void app.signOutByChoice(); }],
  ];
  describe.each([
    ['Keep them in this browser and sign out', 1],
    ['Sign out anyway', 0],
  ])('answered "%s"', (answer, kept) => {
    it.each(DURING)('%s during the wait changes nothing, and it runs once', async (_what, disturb) => {
      const app = await asked();
      await click(answer, dialog());
      expectBusy();
      await pass(1_000);
      await act(async () => { await disturb(app); });
      await pageSettles();
      expectBusy();
      expect(app.getSession().status).toBe('signedIn');
      await pass(2_100);
      expect(app.getSession()).toMatchObject({ status: 'signedOut', signingOut: false, dialogOpen: false });
      expect(dialogs()).toHaveLength(0);
      expect([holds().length, relay().teardowns().length, signedOutTimes()]).toEqual([kept, 1, 1]);
    });
  });

  it('another ending during the wait leaves no busy window', async () => {
    const app = await asked();
    await click('Sign out anyway', dialog());
    await pass(1_000);
    world().report(null);
    await pageSettles();
    await pass(3_000);
    expect(app.getSession()).toMatchObject({ status: 'signedOut', signingOut: false });
    await escape();
    expect(dialogs()).toHaveLength(0);
  });

  it('"Continue without signing in", with an account settled: the window opens for the wait, and closes', async () => {
    const app = await inAccount({ unread: true });
    await pass(8_100);
    // The Terms are answered between the click and auth's own word that it is ready: the account settles.
    let ready = () => {};
    world().authReady = new Promise((r) => { ready = r; });
    await click('Continue without signing in');
    world().release();
    await pageSettles();
    expect(app.getSession()).toMatchObject({ status: 'signedIn', dialogOpen: false });
    ready();
    await pageSettles();
    expectBusy();
    await escape();
    expectBusy();
    await pass(3_100);
    expect(app.getSession()).toMatchObject({ status: 'signedOut', signingOut: false, dialogOpen: false });
    expect([dialogs().length, relay().teardowns().length, signedOutTimes()]).toEqual([0, 1, 1]);
  });

  describe('"Continue without signing in" before the Terms were answered', () => {
    async function continued(): Promise<App> {
      const app = await inAccount({ unread: true });
      await pass(8_100);
      await click('Continue without signing in');
      expect(app.getSession().status).toBe('restoring');
      expect(dialogs()).toHaveLength(0);
      return app;
    }

    it('ends in this browser\'s projects, with no window', async () => {
      const app = await continued();
      await pass(3_100);
      expect(app.getSession()).toMatchObject({ status: 'signedOut', signingOut: false, dialogOpen: false });
      expect([dialogs().length, relay().teardowns().length, signedOutTimes()]).toEqual([0, 1, 1]);
    });

    it('the Terms answered during the wait sign nobody in', async () => {
      const app = await continued();
      await pass(1_000);
      world().release();
      await pageSettles();
      expect(app.getSession().status).toBe('restoring');
      await pass(2_100);
      expect(app.getSession().status).toBe('signedOut');
      expect(signedOutTimes()).toBe(1);
    });

    it('signed out elsewhere during the wait: the page shows this browser, and is not reset again', async () => {
      const app = await continued();
      await pass(1_000);
      world().release();
      world().report(null);
      await pageSettles();
      const { driver, status } = app.getSession();
      expect(status).toBe('signedOut');
      await pass(3_000);
      expect(app.getSession()).toMatchObject({ status: 'signedOut', signingOut: false });
      expect(app.getSession().driver).toBe(driver);
    });
  });
});
