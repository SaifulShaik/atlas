import { describe, expect, it } from 'vitest';
import { splitFrontMatter } from '../../shared/parse.ts';
import { addProperty, convert, nameProblem, readProperties, removeProperty, renameProperty, setProperty, type Value } from '../../client/features/notes/properties/properties.ts';

const FRONT = `---
# Who this is
status: active   # ask again in May
owner: "[[Ana Ruiz]]"
due:    2026-01-31
seats: 12
paid: no way
'odd name': 'it''s fine'

tags: [customer, q1] # two
aliases:
  - Acme   # short
  # the old name
  - "Acme & Sons"
terms: |
  First line
  Second line
contact:
  name: Ana
  phone: 123
empty:
ready: false
---
`;

const read = (front: string): Record<string, Value> => Object.fromEntries(readProperties(front).list.map(({ name, value }) => [name, value]));
const line = (front: string, start: string): string | undefined => front.split('\n').find((one) => one.startsWith(start));

describe('reading properties', () => {
  it('knows the kind of each value', () => {
    const { list, problem } = readProperties(FRONT);
    expect(problem).toBeNull();
    expect(Object.fromEntries(list.map(({ name, kind }) => [name, kind]))).toEqual({
      status: 'text',
      owner: 'text',
      due: 'date',
      seats: 'number',
      paid: 'text',
      'odd name': 'text',
      tags: 'list',
      aliases: 'list',
      terms: 'text',
      contact: 'other',
      empty: 'text',
      ready: 'checkbox',
    });
    expect(read(FRONT)).toMatchObject({ owner: '[[Ana Ruiz]]', tags: ['customer', 'q1'], aliases: ['Acme', 'Acme & Sons'], terms: 'First line\nSecond line\n', contact: 'name: Ana\n  phone: 123', empty: null, ready: false });
    expect(read('---\ntags: customer, q1\n---\n')).toEqual({ tags: ['customer', 'q1'] });
  });

  it('says what is wrong, with the line', () => {
    expect(readProperties('---\nok: 1\nname: a: b\n---\n').problem).toMatch(/^Line 2: Nested mappings/);
    expect(readProperties('---\na: 1\na: 2\n---\n').problem).toBe('Line 2: Map keys must be unique.');
    expect(readProperties('---\njust words\n---\n').problem).toBe('Write each property as "name: value", on a line of its own.');
    expect(readProperties('---\n{a: 1, b: 2}\n---\n').problem).toMatch(/only be edited as text/);
    expect(readProperties('---\n# nothing yet\n---\n')).toEqual({ list: [], problem: null });
    expect(readProperties('')).toEqual({ list: [], problem: null });
  });
});

describe('changing properties', () => {
  const changes: [string, Value, string][] = [
    ['status', 'waiting', 'status: waiting   # ask again in May'],
    ['status', 'a: b', 'status: "a: b"   # ask again in May'],
    ['status', '12', 'status: "12"   # ask again in May'],
    ['owner', '[[Bo Lind]]', 'owner: "[[Bo Lind]]"'],
    ['due', '2026-02-28', 'due:    2026-02-28'],
    ['due', null, 'due:'],
    ['seats', 14.5, 'seats: 14.5'],
    ['paid', true, 'paid: true'],
    ['odd name', 'fine', "'odd name': fine"],
    ['tags', ['customer', 'a, b'], 'tags: [customer, "a, b"] # two'],
    ['tags', [], 'tags: [] # two'],
    ['empty', 'full', 'empty: full'],
    ['empty', ['x'], 'empty: [x]'],
    ['ready', true, 'ready: true'],
  ];
  it.each(changes)('%s becomes %j, and nothing else moves', (name, value, expected) => {
    const next = setProperty(FRONT, name, value);
    expect(line(next, expected.slice(0, expected.indexOf(':')))).toBe(expected);
    const others = (front: string): string[] => front.split('\n').filter((one) => !one.startsWith(expected.slice(0, expected.indexOf(':') + 1)));
    expect(others(next)).toEqual(others(FRONT));
    expect(read(next)[name]).toEqual(value);
    expect(splitFrontMatter(next).error).toBeNull();
  });

  it('adds and removes list items one line at a time, so comments stay', () => {
    expect(setProperty(FRONT, 'aliases', ['Acme', 'Acme & Sons', 'The bakery'])).toBe(FRONT.replace('  - "Acme & Sons"\n', '  - "Acme & Sons"\n  - The bakery\n'));
    expect(setProperty(FRONT, 'aliases', ['Acme'])).toBe(FRONT.replace('  - "Acme & Sons"\n', ''));
    expect(setProperty(FRONT, 'aliases', ['Acme & Sons'])).toBe(FRONT.replace('  - Acme   # short\n  # the old name\n', ''));
    expect(setProperty(FRONT, 'aliases', [])).toBe(FRONT.replace(/aliases:\n(?: {2}.*\n){3}/, 'aliases: []\n'));
    expect(setProperty(FRONT, 'aliases', ['New', 'Names'])).toBe(FRONT.replace(/aliases:\n(?: {2}.*\n){3}/, 'aliases:\n  - New\n  - Names\n'));
  });

  it('fills an empty value in front of its comment', () => {
    expect(setProperty('---\npaid: # who knows\n---\n', 'paid', false)).toBe('---\npaid: false # who knows\n---\n');
  });

  it('handles text with several lines', () => {
    expect(setProperty(FRONT, 'terms', 'One line')).toBe(FRONT.replace('terms: |\n  First line\n  Second line\n', 'terms: One line\n'));
    const next = setProperty(FRONT, 'status', 'One\nTwo');
    expect(read(next)).toMatchObject({ status: 'One\nTwo', owner: '[[Ana Ruiz]]' });
  });

  it('renames, adds and removes', () => {
    expect(renameProperty(FRONT, 'status', 'stage')).toBe(FRONT.replace('status:', 'stage:'));
    expect(renameProperty(FRONT, 'status', 'a: b')).toBe(FRONT.replace('status:', '"a: b":'));
    expect(removeProperty(FRONT, 'status')).toBe(FRONT.replace('status: active   # ask again in May\n', ''));
    expect(removeProperty(FRONT, 'aliases')).toBe(FRONT.replace(/aliases:\n(?: {2}.*\n){3}/, ''));
    expect(removeProperty(FRONT, 'terms')).toBe(FRONT.replace('terms: |\n  First line\n  Second line\n', ''));
    expect(removeProperty(FRONT, 'contact')).toBe(FRONT.replace('contact:\n  name: Ana\n  phone: 123\n', ''));
    expect(removeProperty(FRONT, 'empty')).toBe(FRONT.replace('empty:\n', ''));
    expect(addProperty(FRONT, 'stage', 'late')).toBe(FRONT.replace('ready: false\n', 'ready: false\nstage: late\n'));
    expect(addProperty('', 'tags', ['a'])).toBe('---\ntags: [a]\n---\n');
    expect(addProperty('', 'due', null)).toBe('---\ndue:\n---\n');
    expect(removeProperty('---\ndue:\n---\n', 'due')).toBe('');
    expect(removeProperty('---\n# keep me\ndue: x\n---\n', 'due')).toBe('---\n# keep me\n---\n');
  });

  it('refuses names that are empty or taken', () => {
    expect(nameProblem(' ', [])).toBe('Give the property a name.');
    expect(nameProblem('Status', ['status'])).toBe('There is already a property called "Status".');
    expect(nameProblem('stage', ['status'])).toBeNull();
  });

  it('turns one kind into another', () => {
    expect(convert('a, b', 'list', '2026-01-01')).toEqual(['a', 'b']);
    expect(convert(['a', 'b'], 'text', '2026-01-01')).toBe('a, b');
    expect(convert('12', 'number', '2026-01-01')).toBe(12);
    expect(convert('twelve', 'number', '2026-01-01')).toBeNull();
    expect(convert('yes', 'checkbox', '2026-01-01')).toBe(true);
    expect(convert('tomorrow', 'date', '2026-01-01')).toBe('2026-01-02');
  });
});
