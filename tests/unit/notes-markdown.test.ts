// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_AREAS } from '../../shared/areas.ts';
import { makeResolver } from '../../shared/links.ts';
import { parseNote } from '../../shared/parse.ts';
import { el, embeddedNotes, renderMarkdown, type RenderContext } from '../../client/features/notes/markdown.ts';

// The sanitiser needs a real browser, so tests/e2e/notes.spec.ts checks safety there. This file checks what Atlas adds.
vi.mock('dompurify', () => ({
  default: {
    sanitize(html: string) {
      const template = document.createElement('template');
      template.innerHTML = html;
      return template.content;
    },
  },
}));

const files: Record<string, string> = {
  'Sales/Acme Foods.md': '# Acme\n\nA customer.\n\n## Next steps\n\n- [ ] Call them due:2026-12-24\n\n## Later\n\nNothing yet.',
  'Strategy/Pricing.md': '---\naliases: [Prices]\n---\nWe charge per seat.',
};
const notes = new Map(Object.entries(files).map(([path, content]) => [path, parseNote({ path, content, created: 0, modified: 0, rev: '1', areas: DEFAULT_AREAS })]));

const page = (source: string, context: Partial<RenderContext> = {}): HTMLElement => {
  const root = el('div');
  root.append(renderMarkdown(source, { path: 'Sales/Acme Foods.md', notes, resolve: makeResolver(notes.values()), remoteImages: false, ...context }));
  return root;
};

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 25, 12) });
  return () => vi.useRealTimers();
});

describe('links', () => {
  it('leads to notes, by name, alias, heading and address', () => {
    const links = [...page('[[Pricing]] [[prices|What it costs]] [[Acme Foods#Next steps]] [plan](../Strategy/Pricing.md)').querySelectorAll('a')];
    expect(links.map((link) => [link.textContent, link.dataset.note, link.dataset.to])).toEqual([
      ['Pricing', 'Strategy/Pricing.md', undefined],
      ['What it costs', 'Strategy/Pricing.md', undefined],
      ['Acme Foods, Next steps', 'Sales/Acme Foods.md', '5'],
      ['plan', 'Strategy/Pricing.md', undefined],
    ]);
    expect(links[0]!.getAttribute('href')).toBe('/note/Strategy/Pricing.md');
  });

  it('marks notes that do not exist yet', () => {
    const link = page('[[New idea]]').querySelector('a')!;
    expect([link.className, link.dataset.missing, link.hasAttribute('href')]).toEqual(['missing', 'New idea', false]);
  });

  it('opens web pages in a new tab that knows nothing about the app', () => {
    for (const link of page('[a](https://example.com) https://example.org <a href="//example.net">b</a>').querySelectorAll('a')) {
      expect([link.target, link.rel]).toEqual(['_blank', 'noopener noreferrer']);
    }
  });

  it('turns tags into searches, but not inside words, code or headings', () => {
    const tags = [...page('#sales and x#y `#code` #123\n\n# Title').querySelectorAll('.tag')];
    expect(tags.map((tag) => tag.getAttribute('href'))).toEqual(['/search?q=%23sales']);
  });
});

describe('pictures and files', () => {
  it('loads pictures from the vault', () => {
    const images = [...page('![[logo.png|120]] ![A chart](Files/a%20chart.png)').querySelectorAll('img')];
    expect(images.map((image) => [image.getAttribute('src'), image.alt, image.getAttribute('width'), image.loading])).toEqual([
      ['/api/files/logo.png?from=Sales%2FAcme%20Foods.md', 'logo.png', '120', 'lazy'],
      ['/api/files/Files/a%20chart.png?from=Sales%2FAcme%20Foods.md', 'A chart', null, 'lazy'],
    ]);
  });

  it('asks nothing from the web unless that is turned on', () => {
    const source = '![chart](https://example.com/x.png) <img src="https://example.com/y.png"> <img src="//example.com/z.png">';
    expect(page(source).querySelectorAll('img')).toHaveLength(0);
    expect(page(source).querySelectorAll('.remote')).toHaveLength(3);
    expect(page(source).textContent).toContain('example.com/x.png');
    expect(page(source, { remoteImages: true }).querySelectorAll('img')).toHaveLength(3);
  });

  it('plays sound and links to other files', () => {
    const root = page('![[call.m4a]] [[contract.pdf]]');
    expect(root.querySelector('audio')!.getAttribute('src')).toContain('/api/files/call.m4a');
    expect(root.querySelector('a')!.getAttribute('href')).toContain('/api/files/contract.pdf');
  });
});

describe('tasks', () => {
  it('know their line in the file, also below properties', () => {
    const boxes = [...page('---\na: 1\n---\n\n- [ ] One\n- [x] Two\n  - [ ] Three').querySelectorAll('input')];
    expect(boxes.map((box) => [box.dataset.task, box.checked, box.ariaLabel, box.disabled])).toEqual([
      ['5', false, 'One', false],
      ['6', true, 'Two', false],
      ['7', false, 'Three', false],
    ]);
    expect(page('- [ ] One', { path: undefined }).querySelector('input')!.disabled).toBe(true);
  });

  it('say their dates in words', () => {
    const text = (source: string): string[] => [...page(source).querySelectorAll('.due')].map((date) => `${date.textContent}${date.classList.contains('late') ? '!' : ''}`);
    expect(text('- [ ] Call due:2026-12-26')).toEqual(['due tomorrow']);
    expect(text('- [ ] Call due:2026-12-23 now')).toEqual(['2 days late!']);
    expect(text('- [x] Call due:2026-12-23 done:2026-12-20')).toEqual(['2 days late', 'done 20 Dec']);
    expect(text('- [ ] Not a day due:2026-13-45')).toEqual([]);
  });
});

describe('what Obsidian adds', () => {
  it('shows callouts, folded ones too', () => {
    const root = page('> [!warning] Careful with *this*\n> It is hot.\n\n> [!tip]-\n> Later');
    const [warning, tip] = root.querySelectorAll<HTMLElement>('.callout');
    expect([warning!.tagName, warning!.dataset.kind, warning!.querySelector('.calloutTitle')!.innerHTML]).toEqual(['DIV', 'warning', 'Careful with <em>this</em>']);
    expect(warning!.textContent).toContain('It is hot.');
    expect([tip!.tagName, tip!.hasAttribute('open'), tip!.querySelector('summary')!.textContent]).toEqual(['DETAILS', false, 'Tip']);
  });

  it('marks words and hides comments, but not in code', () => {
    const root = page('==key **point**== here %%secret%%\n\n%%\nhidden\n\nmore\n%%\n\nshown `%%code%%`');
    expect(root.querySelector('mark')!.innerHTML).toBe('key <strong>point</strong>');
    expect(root.textContent).not.toMatch(/secret|hidden|more/);
    expect(root.textContent).toContain('shown %%code%%');
  });

  it('shows a note, or one part of it, inside another, one level deep', () => {
    const texts = { ...files, 'Strategy/Pricing.md': 'Per seat. ![[Acme Foods]]' };
    const textOf = (path: string): string | null => texts[path as keyof typeof texts] ?? null;
    const root = page('![[Pricing]]\n\n![[Acme Foods#Next steps]]', { path: 'Inbox/Here.md', textOf });
    const [pricing, steps] = root.querySelectorAll('.embed');
    expect(pricing!.textContent).toBe('PricingPer seat. Acme Foods\n');
    expect(steps!.textContent).toContain('Call them');
    expect(steps!.textContent).not.toContain('Later');
    expect(steps!.querySelector('input')!.dataset).toMatchObject({ task: '7', path: 'Sales/Acme Foods.md' });
    expect(embeddedNotes('![[Pricing]] `![[Acme Foods]]` ![[a.png]]', 'x.md', makeResolver(notes.values()))).toEqual(['Strategy/Pricing.md']);
  });
});

it('remembers which line of the file each block comes from', () => {
  const root = page('---\na: 1\n---\n# Title\n\nText\nmore\n\n```js\nconst a = "b"; // c\n```');
  expect([...root.querySelectorAll<HTMLElement>('[data-line]')].map((block) => [block.tagName, block.dataset.line])).toEqual([
    ['H1', '4'],
    ['P', '6'],
    ['PRE', '9'],
  ]);
  expect(root.querySelector('code')!.innerHTML).toBe('<span class="code-word">const</span> a = <span class="code-string">"b"</span>; <span class="code-comment">// c</span>');
});
