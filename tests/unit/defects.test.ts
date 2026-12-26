import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../server/settings.ts';
import { DEFAULT_AREAS } from '../../shared/areas.ts';
import { groupDefects, readDefectLine, readDefects, rednessOf, type Defect } from '../../shared/defects.ts';
import { parseNote } from '../../shared/parse.ts';

const read = (path: string, props: string): Defect =>
  readDefects([parseNote({ path, content: `---\ntype: defect\n${props}\n---\n`, created: 0, modified: 0, rev: '', areas: DEFAULT_AREAS })], DEFAULT_SETTINGS)[0]!;

describe('reading', () => {
  it('knows every property', () => {
    expect(read('Sales/Defects/Late answers.md', 'severity: 3\nstatus: fixing\ncomponent: Support\nfound: 2026-02-01\nnext step: Ask Ana')).toEqual({
      path: 'Sales/Defects/Late answers.md',
      title: 'Late answers',
      area: 'sales',
      component: 'Support',
      severity: 3,
      status: 'fixing',
      found: '2026-02-01',
      solved: null,
      nextStep: 'Ask Ana',
    });
  });

  it('survives nonsense', () => {
    expect(read('Sales/A.md', 'severity: [very]\nstatus: 12\nfound: once\narea: Moon')).toMatchObject({ severity: 2, status: 'open', found: null, area: 'sales' });
    expect([read('A.md', 'severity: 99').severity, read('A.md', 'severity: -1').severity, read('A.md', 'severity: 1').severity, read('A.md', 'severity: high').severity]).toEqual([3, 2, 1, 3]);
  });

  it('follows the area it names, not only its folder', () => {
    expect(read('Inbox/A.md', 'area: product').area).toBe('product');
    expect(read('Inbox/A.md', '').area).toBeNull();
  });
});

it('puts the worst area and component first', () => {
  const groups = groupDefects([
    read('Product/Small.md', 'severity: 1'),
    read('Sales/B.md', 'severity: 1\ncomponent: Quotes'),
    read('Sales/C.md', 'severity: 2\ncomponent: support\nfound: 2026-02-02'),
    read('Sales/A.md', 'severity: 2\ncomponent: Support\nfound: 2026-02-01'),
    read('Sales/D.md', 'severity: 3\ncomponent: Support'),
    read('Product/Slow.md', 'severity: 2\ncomponent: Search'),
    // It weighs as much as the one before while it is being fixed, and is more serious.
    read('Product/Fixing.md', 'severity: 3\nstatus: fixing\ncomponent: Start'),
  ]);
  expect(groups.map(({ area, parts }) => [area, parts.map(({ component, defects }) => [component, defects.map(({ title }) => title)])])).toEqual([
    ['sales', [['support', ['D', 'A', 'C']], ['Quotes', ['B']]]],
    ['product', [['Start', ['Fixing']], ['Search', ['Slow']], [null, ['Small']]]],
  ]);
});

it('gets redder with more and worse defects, and is not red without open ones', () => {
  const red = (...props: string[]): number => rednessOf(props.map((one, i) => read(`Sales/${i}.md`, one))).get('sales') ?? 0;
  expect(red('severity: 3\nstatus: solved')).toBe(0);
  const [small, medium, fixing, serious, two] = [['severity: 1'], ['severity: 2'], ['severity: 3', 'status: fixing'].join('\n'), ['severity: 3'], ['severity: 3', 'severity: 3']].map((one) => red(...[one].flat())) as [number, number, number, number, number];
  expect(small).toBeGreaterThan(0.1);
  expect(medium).toBeGreaterThan(small);
  expect(fixing).toBe(medium);
  expect(serious).toBeGreaterThan(medium);
  expect(two).toBeGreaterThan(serious);
  expect(red(...Array<string>(40).fill('severity: 3'))).toBeLessThanOrEqual(1);
});

it('reads area, component and severity from one line, and leaves other colons alone', () => {
  const line = (text: string) => {
    const { title, area, component, severity } = readDefectLine(text, DEFAULT_AREAS);
    return [title, area?.id ?? null, component, severity];
  };
  expect(line('Sales, Onboarding: the first mail comes too late !!!')).toEqual(['the first mail comes too late', 'sales', 'Onboarding', 3]);
  expect(line('product: Search is slow')).toEqual(['Search is slow', 'product', null, null]);
  expect(line('Note: call back at 9:30 !')).toEqual(['Note: call back at 9:30', null, null, 1]);
  expect(line('Sales:')).toEqual(['Sales:', null, null, null]);
  expect(line('  ')).toEqual(['', null, null, null]);
});
