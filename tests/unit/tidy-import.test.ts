import { describe, expect, it } from 'vitest';
import { isHiddenFile, pictureNote, planImport } from '../../shared/tidy.ts';

describe('importing notes', () => {
  const old = [
    { path: 'Old/Plan.txt', content: 'See [[Notes/Ideas]] and [ideas](Notes/Ideas.md)' },
    { path: 'Old/Notes/Ideas.md', content: '![[board.png]] ![x](../img/My%20board.png) [[Plan]]' },
    { path: 'Old/Notes/Plan.md', content: 'Another plan' },
  ];

  it('puts everything into one folder and keeps links and pictures working', () => {
    const files = new Map([['Old/Notes/board.png', 'Files/board.png'], ['Old/img/My board.png', 'Files/My board 2.png']]);
    expect(planImport(old, { folder: 'Inbox', keepFolders: false, existing: [{ path: 'Inbox/plan.md', aliases: [] }], files })).toEqual([
      { path: 'Inbox/Plan 2.md', content: 'See [[Inbox/Ideas]] and [ideas](Ideas.md)' },
      { path: 'Inbox/Ideas.md', content: '![[Files/board.png]] ![x](../Files/My%20board%202.png) [[Plan 3]]' },
      { path: 'Inbox/Plan 3.md', content: 'Another plan' },
    ]);
  });

  it('keeps the folders when asked', () => {
    expect(planImport(old, { folder: 'Inbox', keepFolders: true, existing: [] }).map(({ path }) => path)).toEqual(['Inbox/Old/Plan.md', 'Inbox/Old/Notes/Ideas.md', 'Inbox/Old/Notes/Plan.md']);
  });

  it('collects pictures that no note shows', () => {
    expect(pictureNote([{ content: '![[Files/a.png]]' }], ['Files/a.png', 'Files/b.pdf'], '25 Dec 2026')).toEqual({ title: 'b', content: '![[Files/b.pdf]]\n' });
    expect(pictureNote([], ['Files/a.png', 'Files/b.pdf'], '25 Dec 2026')?.title).toBe('2 files from 25 Dec 2026');
    expect(pictureNote([], [], '')).toBeNull();
  });

  it('knows what belongs to other apps', () => {
    expect(['Old/.obsidian/app.json', '.DS_Store', 'Old/A.md'].map(isHiddenFile)).toEqual([true, true, false]);
  });
});
