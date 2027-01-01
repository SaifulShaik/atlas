import { afterEach, describe, expect, it } from 'vitest';
import { handsArgs } from '../../server/claude.ts';
import { doResearch, TOOLS_FOR_RESEARCH } from '../../server/talk/research.ts';
import type { JobEvent } from '../../shared/talk/jobs.ts';
import { understand } from '../../shared/talk/fast.ts';
import { plainUrl, readReport, readResearch, reportNote } from '../../shared/talk/research.ts';
import { fakeClaude, type FakeClaude } from '../helpers/skills.ts';

describe('what is research', () => {
  it.each([['Research the best bikes for the city', 'the best bikes for the city'], ['Can you do some research on heat pumps?', 'heat pumps'], ['do a deep dive into tide power', 'tide power'], ['write me a report about battery recycling', 'battery recycling'], ['please look into noise cancelling and give me the sources', 'noise cancelling']])('%s', (said, topic) => {
    expect(readResearch(said)).toBe(topic);
    expect(understand(said, { today: '2026-12-28', areas: [], steps: [], noteNamed: () => null })).toBeNull();
  });
  it.each(['Research the lease tomorrow', 'Research paper is due on Friday', 'I did research on bikes', 'Write a report on my spending', 'Open my research note', 'research it'])('not: %s', (said) => expect(readResearch(said)).toBeNull());
});

describe('a report', () => {
  const seen = new Set(['https://example.com/a', 'https://example.org/b?id=2']);

  it('has one way to write an address', () => {
    expect(plainUrl('http://www.example.com/a/?utm_source=x#top')).toBe('https://example.com/a');
    for (const bad of ['javascript:alert(1)', 'https://user:pass@example.com/', 'file:///etc/passwd', 'nothing', 'http://localhost/']) expect(plainUrl(bad), bad).toBeNull();
  });

  it('keeps only pages that were there, and nothing that Atlas would take for its own', () => {
    const report = readReport(
      {
        title: 'City bikes: [[which]] one?',
        report: '---\n# Short\n\nBuy it [Maker](https://www.example.com/a/). Not [this](https://made-up.example/x).\n![pixel](https://evil.example/p.png)\n- [ ] Call now\n<script>x</script>See [[Secret]].\n',
        sources: [{ title: 'Maker', url: 'https://example.com/a' }, { title: 'Again', url: 'https://www.example.com/a/' }, { title: 'Invented', url: 'https://made-up.example/x' }, { title: '', url: 'https://example.org/b?id=2' }, null],
      },
      seen,
    )!;
    expect(report.title).toBe('City bikes which one');
    expect(report.text).toBe('## Short\n\nBuy it [Maker](https://www.example.com/a/). Not this.\npixel\n- Call now\nxSee Secret.');
    expect(report.sources).toEqual([{ title: 'Maker', url: 'https://example.com/a' }, { title: 'example.org', url: 'https://example.org/b?id=2' }]);
    expect(reportNote(report, '2026-12-28')).toContain('1. [Maker](https://example.com/a)\n2. [example.org](https://example.org/b?id=2)\n\nLooked up on 2026-12-28.');
    expect(reportNote({ ...report, sources: [] }, '2026-12-28')).toContain('Take this with care');
    expect(readReport({ title: '', report: 'x', sources: [] }, seen)).toBeNull();
  });
});

describe('looking something up', () => {
  let claude: FakeClaude | undefined;
  afterEach(() => claude?.remove());
  const look = async (isDeep: boolean): Promise<JobEvent[]> => {
    const events: JobEvent[] = [];
    await doResearch({ said: 'Research city bikes', before: '', soFar: '', isDeep }, 'personal', (event) => events.push(event), new AbortController().signal);
    return events;
  };

  it('can search and read, and has nothing else', () => {
    const args = handsArgs({ rules: 'r', answer: {}, allow: TOOLS_FOR_RESEARCH, deny: [], place: { on: 'research' }, model: 'opus', budget: 2 });
    expect(args).toEqual(expect.arrayContaining(['--safe-mode', '--no-chrome', '--strict-mcp-config', 'WebSearch,WebFetch']));
    expect(args).not.toContain('--chrome');
  });

  it('says what it does, and gives only sources that it has seen', async () => {
    const use = (id: string, name: string, input: object) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
    const result = (id: string, content: unknown, isError = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] } });
    claude = await fakeClaude({});
    await claude.play({
      kind: 'draft',
      lines: [use('1', 'WebSearch', { query: 'city bikes' }), result('1', 'Links: [{"title":"Test","url":"https://example.com/test"}]'), use('2', 'WebFetch', { url: 'https://example.org/read' }), result('2', 'A page without its address'), use('3', 'WebFetch', { url: 'https://example.net/gone' }), result('3', 'Not found', true)],
      answer: { title: 'City bikes', answer: 'The light one is the best.', report: 'The light one.', sources: ['https://example.com/test', 'https://example.org/read', 'https://example.net/gone'].map((url) => ({ title: 'Page', url })) },
    });
    const events = await look(true);
    expect(events.slice(0, 2)).toEqual([{ type: 'step', text: 'Searching for city bikes' }, { type: 'step', text: 'Reading example.org' }]);
    expect(events.at(-1)).toMatchObject({ type: 'done', answer: 'The light one is the best.', report: { title: 'City bikes', sources: [{ url: 'https://example.com/test' }, { url: 'https://example.org/read' }] } });
  });

  it('makes no note of a quick look, and says when it fails', async () => {
    claude = await fakeClaude({});
    await claude.play({ kind: 'draft', answer: { answer: 'Nothing new.' } });
    const end = (await look(false)).at(-1)!;
    expect(end).toMatchObject({ type: 'done', answer: 'Nothing new.' });
    expect(end).not.toHaveProperty('report');
    await claude.play({ kind: 'extra-tool' });
    expect((await look(false)).at(-1)).toMatchObject({ type: 'problem' });
  });
});
