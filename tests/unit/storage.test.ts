import { afterEach, beforeEach, expect, it, vi } from 'vitest';

let saved: Record<string, string>;

/** Loads the module as a page of one workspace would. */
async function pageOf(workspace: string): Promise<typeof import('../../client/lib/storage.ts')> {
  vi.resetModules();
  vi.stubGlobal('document', { querySelector: () => ({ content: workspace }) });
  return import('../../client/lib/storage.ts');
}

beforeEach(() => {
  // Reads like the real one: names are keys of the object.
  saved = {};
  const methods = {
    getItem: (key: string) => saved[key] ?? null,
    setItem: (key: string, value: string) => void (saved[key] = value),
    removeItem: (key: string) => void delete saved[key],
  };
  vi.stubGlobal('localStorage', new Proxy(methods, { ownKeys: () => Object.keys(saved), getOwnPropertyDescriptor: () => ({ configurable: true, enumerable: true }) }));
});
afterEach(() => vi.unstubAllGlobals());

it('keeps tabs and drafts apart, and the look together', async () => {
  const business = await pageOf('aaaa');
  business.store('tabs', ['Sales/Pipeline.md']);
  business.store('sidebar', false);
  const personal = await pageOf('bbbb');
  expect(personal.load('tabs', [])).toEqual([]);
  expect(personal.load('sidebar', true)).toBe(false);
  personal.store('tabs', ['Health/Doctor.md']);
  expect((await pageOf('aaaa')).load('tabs', [])).toEqual(['Sales/Pipeline.md']);
});

it('gives what was there before workspaces to the first real one, once', async () => {
  Object.assign(saved, { 'atlas:drafts': '{"A.md":1}', 'atlas:last-tab': '"A.md"', 'atlas:theme': 'light', 'atlas:sidebar': 'false', 'other:tabs': '1' });
  expect((await pageOf('demo')).load('drafts', {})).toEqual({});
  expect((await pageOf('aaaa')).load('drafts', {})).toEqual({ 'A.md': 1 });
  expect((await pageOf('bbbb')).load('drafts', {})).toEqual({});
  expect(Object.keys(saved).sort()).toEqual(['atlas:aaaa:drafts', 'atlas:aaaa:last-tab', 'atlas:sidebar', 'atlas:theme', 'other:tabs']);
});

it('works without storage', async () => {
  vi.stubGlobal('localStorage', undefined);
  const { load, store } = await pageOf('aaaa');
  store('tabs', []);
  expect(load('tabs', 'none')).toBe('none');
});
