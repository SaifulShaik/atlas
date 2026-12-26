// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { Labels } from '../../client/features/brain/labels.ts';
import { View } from '../../client/features/brain/view.ts';

const HEIGHT = 20;

/** Notes on the left side, close enough that their names would cover each other. */
const at = Float32Array.from(Array.from({ length: 60 }, (_, i) => [0.42, 0.15 - 0.05 * (i % 6), 0.3 - 0.06 * Math.floor(i / 6)]).flat());
const order = Array.from({ length: 60 }, (_, i) => i);

function shown(layer: HTMLElement): { text: string; x: number; y: number; width: number }[] {
  return [...layer.children].map((element) => {
    const text = element.textContent;
    const [x = 0, y = 0] = (element as HTMLElement).style.transform.match(/-?[\d.]+/g)!.map(Number);
    return { text, x, y, width: text.length * 7 + 10 };
  });
}

it('shows as many names as fit, the chosen one first, and none over another', () => {
  const layer = document.createElement('div');
  document.body.append(layer);
  const labels = new Labels(layer);
  const view = new View();
  view.resize(900, 700);
  view.yaw = -Math.PI / 2;
  view.pitch = 0;
  view.update();
  const source = { text: (i: number) => `Note number ${i}`, at, chosen: 33, covered: { right: 0, bottom: 0 } };
  while (labels.place(view, [33, ...order.filter((i) => i !== 33)], 100, source, 50));

  const names = shown(layer);
  expect(names.length).toBeGreaterThan(5);
  expect(names.map(({ text }) => text)).toContain('Note number 33');
  for (const a of names) {
    for (const b of names) {
      if (a !== b) expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + HEIGHT && b.y < a.y + HEIGHT, `${a.text} covers ${b.text}`).toBe(false);
    }
  }

  // Names on the far side go away.
  view.yaw = Math.PI / 2;
  view.update();
  while (labels.place(view, order, 100, { ...source, chosen: -1 }, 50));
  expect(layer.children).toHaveLength(0);
});

it('puts names on whole pixels once the brain stands still', () => {
  const layer = document.createElement('div');
  const labels = new Labels(layer);
  const view = new View();
  view.resize(901, 703);
  view.yaw = -Math.PI / 2 + 0.013;
  view.pitch = 0.017;
  view.update();
  const source = { text: (i: number) => `Note number ${i}`, at, chosen: -1, covered: { right: 0, bottom: 0 } };
  const whole = (): boolean => shown(layer).every(({ x, y }) => Number.isInteger(x) && Number.isInteger(y));
  labels.place(view, order, 100, source, 50);
  expect(whole()).toBe(false);
  labels.place(view, order, 100, { ...source, resting: true }, 50);
  expect(shown(layer).length).toBeGreaterThan(5);
  expect(whole()).toBe(true);
});
