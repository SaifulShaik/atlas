import { describe, expect, it } from 'vitest';
import { DEFAULT_AREAS } from '../../shared/areas.ts';
import { maskCode, parseNote, plainText, splitFrontMatter } from '../../shared/parse.ts';

const parse = (content: string, path = 'Sales/Acme.md') =>
  parseNote({ path, content, created: 1, modified: 2, rev: 'r', areas: DEFAULT_AREAS });

describe('front matter', () => {
  it('reads properties and counts the lines it takes', () => {
    const front = splitFrontMatter('---\nstage: won\ntags: [a, b]\n---\nBody');
    expect(front.props).toEqual({ stage: 'won', tags: ['a', 'b'] });
    expect(front.body).toBe('Body');
    expect(front.lines).toBe(4);
  });

  it('leaves a note alone when the block never closes', () => {
    expect(splitFrontMatter('---\nnot closed').body).toBe('---\nnot closed');
  });

  it('reports broken YAML instead of throwing', () => {
    const front = splitFrontMatter('---\na: [1\n---\nText');
    expect(front.error).toBeTruthy();
    expect(front.body).toBe('Text');
  });

  it('handles Windows line endings', () => {
    expect(splitFrontMatter('---\r\na: 1\r\n---\r\nText').props).toEqual({ a: 1 });
  });
});

describe('parseNote', () => {
  it('takes title, folder and area from the path', () => {
    const note = parse('Hi');
    expect([note.title, note.folder, note.area]).toEqual(['Acme', 'Sales', 'sales']);
    expect(parse('Hi', 'Inbox/x.md').area).toBeNull();
  });

  it('finds wiki links with headings, labels and embeds', () => {
    const links = parse('See [[Pricing#Yearly|the yearly plan]] and ![[Logo.png]]\n[[Sales/Bolt]]').links;
    expect(links.map((l) => [l.target, l.heading, l.alias, l.embed, l.line])).toEqual([
      ['Pricing', 'Yearly', 'the yearly plan', false, 1],
      ['Logo.png', null, null, true, 1],
      ['Sales/Bolt', null, null, false, 2],
    ]);
  });

  it('finds Markdown links to notes but not to websites', () => {
    const links = parse('[a](../Product/My%20spec.md#goal) [b](https://x.com/a.md) [c](#top)').links;
    expect(links.map((l) => [l.target, l.heading, l.kind])).toEqual([['../Product/My spec', 'goal', 'md']]);
  });

  it('ignores links, tags and tasks inside code and comments', () => {
    const note = parse('```\n[[No]] #no\n- [ ] no\n```\n`[[No]]` <!-- [[No]] --> %% #no %%\n[[Yes]] #yes');
    expect(note.links.map((l) => l.target)).toEqual(['Yes']);
    expect(note.tags).toEqual(['yes']);
    expect(note.tasks).toEqual([]);
  });

  it('keeps line numbers right below front matter', () => {
    const note = parse('---\na: 1\n---\n# Title\n- [ ] Call Ana due:2026-02-01\n[[X]]');
    expect(note.headings[0]).toEqual({ level: 1, text: 'Title', line: 4 });
    expect(note.tasks[0]).toMatchObject({ line: 5, text: 'Call Ana', due: '2026-02-01', done: false });
    expect(note.links[0]!.line).toBe(6);
  });

  it('merges tags from properties and text without repeats', () => {
    expect(parse('---\ntags: [Lead, "#hot"]\n---\n#lead #q1/plan and #123 not').tags).toEqual(['Lead', 'hot', 'q1/plan']);
  });

  it('does not read a heading link or a colour as a tag', () => {
    expect(parse('[[Note#part]] color:#fff a#b').tags).toEqual([]);
  });

  it('writes an excerpt without marks', () => {
    expect(parse('# Acme\n\n**Bold** lead from [[People/Ana|Ana]].\n\n| a | b |').excerpt).toBe('Bold lead from Ana.');
  });
});

describe('maskCode', () => {
  it('never changes the length', () => {
    const text = 'a `b` c\n```js\nlet x\n```\nend <!-- x -->';
    expect(maskCode(text)).toHaveLength(text.length);
  });

  it('closes a fence only with the same kind of mark', () => {
    expect(maskCode('~~~\n```\n[[a]]\n~~~\n[[b]]')).toContain('[[b]]');
    expect(maskCode('~~~\n```\n[[a]]\n~~~\n[[b]]')).not.toContain('[[a]]');
  });
});

describe('plainText', () => {
  it('drops list and quote marks', () => {
    expect(plainText('> [!note] Hello\n- [x] *done*')).toBe('Hello\ndone');
  });
});
