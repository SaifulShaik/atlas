import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Bootstrap, NoteFile, NoteMeta } from '../../shared/types.ts';
import { eventually, testServer, type TestServer } from '../helpers/server.ts';

let app: TestServer;
afterEach(() => app?.close());

describe('reading and saving', () => {
  it('lists the vault with parsed notes', async () => {
    app = await testServer({ 'Sales/Acme.md': '#lead [[Pricing]]', 'Strategy/Pricing.md': 'x', 'CLAUDE.md': 'not a note', '.hidden/a.md': 'no' });
    const { body } = await app.api<Bootstrap>('GET', '/api/vault');
    expect(body.notes.map((n) => n.path).sort()).toEqual(['Sales/Acme.md', 'Strategy/Pricing.md']);
    expect(body.notes.find((n) => n.title === 'Acme')).toMatchObject({ tags: ['lead'], area: 'sales' });
    expect(body.vault.firstRun).toBe(false);
  });

  it('saves and refuses to overwrite a newer version', async () => {
    app = await testServer({ 'A.md': 'one' });
    const first = (await app.api<NoteFile>('GET', '/api/notes/A.md')).body;
    const saved = await app.api<NoteMeta>('PUT', '/api/notes/A.md', { content: 'two', baseRev: first.meta.rev });
    expect(saved.status).toBe(200);
    const late = await app.api('PUT', '/api/notes/A.md', { content: 'three', baseRev: first.meta.rev });
    expect(late.status).toBe(409);
    expect(late.body.error).toMatchObject({ code: 'changed', details: { content: 'two', rev: saved.body.rev } });
    expect(await app.read('A.md')).toBe('two');
  });

  it('keeps the day a note was written when it is saved', async () => {
    app = await testServer({ 'A.md': 'one' });
    const day = new Date('2024-05-06T12:00:00Z');
    await fs.utimes(nodePath.join(app.dir, 'A.md'), day, day);
    await eventually(async () => expect((await app.api<NoteFile>('GET', '/api/notes/A.md')).body.meta.created).toBe(day.getTime()));
    const { rev } = (await app.api<NoteFile>('GET', '/api/notes/A.md')).body.meta;
    const { body } = await app.api<NoteMeta>('PUT', '/api/notes/A.md', { content: 'two', baseRev: rev });
    expect(body.created).toBe(day.getTime());
    expect(body.modified).toBeGreaterThan(day.getTime());
    if (process.platform === 'darwin') expect((await fs.stat(nodePath.join(app.dir, 'A.md'))).birthtimeMs).toBe(day.getTime());
  });

  it('creates notes, numbers taken names and explains bad ones', async () => {
    app = await testServer({ 'Inbox/Idea.md': 'x' });
    expect((await app.api('POST', '/api/notes', { path: 'Inbox/Idea.md' })).status).toBe(409);
    expect((await app.api('POST', '/api/notes', { path: 'Inbox/Idea.md', unique: true, content: 'hi' })).body.path).toBe('Inbox/Idea 2.md');
    expect((await app.api('POST', '/api/notes', { path: 'Inbox/What?.md' })).body.error.message).toContain('?');
  });

  it('moves notes to the trash and back', async () => {
    app = await testServer({ 'People/Ana.md': 'hi' });
    const { ticket } = (await app.api('DELETE', '/api/notes/People/Ana.md')).body;
    expect((await app.api('GET', '/api/notes/People/Ana.md')).status).toBe(404);
    expect((await app.api('POST', '/api/restore', { ticket })).body.path).toBe('People/Ana.md');
    expect(await app.read('People/Ana.md')).toBe('hi');
  });

  it('notices edits made in other apps', async () => {
    app = await testServer({ 'A.md': 'one' });
    await app.write('Sales/New.md', '#fresh');
    await eventually(async () => {
      const { body } = await app.api<Bootstrap>('GET', '/api/vault');
      expect(body.notes.find((n) => n.path === 'Sales/New.md')?.tags).toEqual(['fresh']);
    });
  });
});

describe('moving', () => {
  it('renames a note and every link to it', async () => {
    app = await testServer({ 'Inbox/Old.md': 'I am [[Old]]', 'Sales/X.md': 'See [[Old|this]] and [t](../Inbox/Old.md)', 'Y.md': 'nothing' });
    const { body } = await app.api('POST', '/api/move', { from: 'Inbox/Old.md', to: 'Product/New.md' });
    expect(body).toEqual({ moved: { 'Inbox/Old.md': 'Product/New.md' }, relinked: 2 });
    expect(await app.read('Sales/X.md')).toBe('See [[New|this]] and [t](../Product/New.md)');
    expect(await app.read('Product/New.md')).toBe('I am [[New]]');
  });

  it('moves a folder and changes only the case of a name', async () => {
    app = await testServer({ 'Sales/Deals/A.md': '[[B]]', 'Sales/Deals/B.md': '', 'C.md': '[[Sales/Deals/A]]' });
    await app.api('POST', '/api/move', { from: 'Sales/Deals', to: 'People/Deals' });
    expect(await app.read('C.md')).toBe('[[People/Deals/A]]');
    expect((await app.api('POST', '/api/move', { from: 'C.md', to: 'c.md' })).status).toBe(200);
    expect(await fs.readdir(app.dir)).toContain('c.md');
  });

  it('never overwrites', async () => {
    app = await testServer({ 'A.md': 'a', 'B.md': 'b' });
    expect((await app.api('POST', '/api/move', { from: 'A.md', to: 'B.md' })).status).toBe(409);
    expect(await app.read('B.md')).toBe('b');
  });
});

describe('tasks and daily notes', () => {
  it('ticks a task even when its line moved', async () => {
    app = await testServer({ 'A.md': 'new line\n\n- [ ] Call Ana due:2026-01-02\r\n- [ ] Other' });
    const { body } = await app.api<NoteMeta>('POST', '/api/tasks', { path: 'A.md', line: 1, text: 'Call Ana', done: true });
    expect(body.tasks[0]).toMatchObject({ done: true, text: 'Call Ana', due: '2026-01-02' });
    expect(await app.read('A.md')).toMatch(/^new line\n\n- \[x\] Call Ana due:2026-01-02 done:\d{4}-\d\d-\d\d\r\n- \[ \] Other$/);
    expect((await app.api('POST', '/api/tasks', { path: 'A.md', line: 1, text: 'Gone', done: true })).status).toBe(409);
  });

  it('makes the daily note once, from the template', async () => {
    app = await testServer({ 'Templates/Daily note.md': '# {{date}}' });
    expect((await app.api('POST', '/api/daily', { day: '2026-05-06' })).body.path).toBe('Daily/2026-05-06.md');
    expect(await app.read('Daily/2026-05-06.md')).toBe('# 2026-05-06');
    expect((await app.api('POST', '/api/daily', { day: '2026-05-06' })).status).toBe(200);
  });
});

describe('files', () => {
  it('stores uploads without overwriting and never runs them', async () => {
    app = await testServer();
    const send = () => fetch(`${app.url}/api/files?name=logo.svg`, { method: 'POST', headers: { 'x-atlas': '1', 'x-atlas-workspace': app.ctx.info.workspace }, body: '<svg/>' }).then((r) => r.json());
    expect([await send(), await send()]).toEqual([{ path: 'Files/logo.svg' }, { path: 'Files/logo 2.svg' }]);
    const picture = await fetch(`${app.url}/api/files/Files/logo.svg`);
    expect(picture.headers.get('content-type')).toBe('image/svg+xml');
    expect(picture.headers.get('content-security-policy')).toContain('sandbox');
    await app.write('Files/page.html', '<script>1</script>');
    const page = await fetch(`${app.url}/api/files/Files/page.html`);
    expect(page.headers.get('content-disposition')).toContain('attachment');
  });

  it('updates settings and keeps bad values out', async () => {
    app = await testServer({ 'Sales/A.md': '' });
    const { body } = await app.api('PUT', '/api/settings', { name: ' Fern ', theme: 'neon', areas: [{ name: 'Deals', folder: 'Sales' }] });
    expect(body).toMatchObject({ name: 'Fern', theme: 'dark', areas: [{ id: 'deals', folder: 'Sales', hue: 0 }] });
    expect((await app.api<Bootstrap>('GET', '/api/vault')).body.notes[0]!.area).toBe('deals');
    expect(JSON.parse(await fs.readFile(nodePath.join(app.dir, '.atlas/settings.json'), 'utf8')).name).toBe('Fern');
  });
});
