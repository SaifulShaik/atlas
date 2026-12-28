// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ShownColumn } from '../../client/features/plugins/blocks.ts';

vi.mock('../../client/features/plugins/host.ts', () => ({ use: vi.fn(async () => {}) }));
const { Columns } = await import('../../client/features/plugins/Columns.tsx');

const row = { id: 'a', title: 'Call Ana', detail: '', note: null, run: 1 };
const lists = (at: number): ShownColumn[] => ['Doing', 'Done'].map((title, i) => ({ id: title, title, rows: i === at ? [row] : [], more: 0, empty: '' }));

let root: Root;
let box: HTMLElement;
const draw = (columns: ShownColumn[]): void => act(() => root.render(createElement(Columns, { plugin: 'board', columns, move: 1 })));
const press = (): void => {
  const card = box.querySelector<HTMLElement>('[data-card] button, [data-card] a')!;
  card.focus();
  act(() => void card.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
};
const place = (): string | null | undefined => document.activeElement?.closest('section')?.getAttribute('aria-label');

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  draw(lists(0));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it('keeps the focus on a moved card, also when the lists are drawn again before it lands', () => {
  press();
  draw(lists(0));
  draw(lists(1));
  expect(place()).toBe('Done');
});

it('takes no focus away from somebody who went on to something else', () => {
  press();
  const other = document.body.appendChild(document.createElement('input'));
  other.focus();
  draw(lists(1));
  expect(document.activeElement).toBe(other);
});
