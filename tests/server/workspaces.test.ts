import * as fs from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { idOf } from '../../server/workspaces/list.ts';
import { testDesk, type TestDesk } from '../helpers/workspaces.ts';

let desk: TestDesk;
afterEach(() => desk?.close());

const FILES = { 'Business/Sales/Pipeline.md': 'Harbor Hotels', 'Business/.atlas/settings.json': '{"name":"Kitewright"}' };

/** Writes a list by hand, as somebody else might. */
const forge = async (workspaces: { name: string; kind?: string; folder: string }[], last: string | null = null): Promise<void> =>
  fs.writeFile(desk.at('config', 'workspaces.json'), JSON.stringify({ first: null, last, workspaces: workspaces.map((one) => ({ id: idOf(one.folder), kind: 'personal', ...one })) }));

describe('the first start', () => {
  it('puts the folder that is there on the list as a business and changes nothing in it', async () => {
    desk = await testDesk(FILES);
    const folder = desk.at('Business');
    const id = idOf(folder);
    expect(await desk.list()).toEqual({ first: id, last: id, workspaces: [{ id, name: 'Kitewright', kind: 'business', folder }] });
    expect(desk.app.ctx.info).toMatchObject({ workspace: id, name: 'Kitewright', kind: 'business', firstRun: false });
    expect(await fs.readFile(desk.at('Business/.atlas/settings.json'), 'utf8')).toBe(FILES['Business/.atlas/settings.json']);
    expect(await fs.readFile(desk.at('Business/Sales/Pipeline.md'), 'utf8')).toBe('Harbor Hotels');
  });

  it('leaves the list alone for a folder that stands alone, such as the sample company', async () => {
    desk = await testDesk(FILES);
    const before = await fs.readFile(desk.at('config/workspaces.json'), 'utf8');
    await desk.restart({ list: undefined, vaultDir: desk.at('Demo'), demo: true });
    expect(desk.app.ctx.info).toMatchObject({ workspace: 'demo', demo: true });
    expect(await fs.readFile(desk.at('config/workspaces.json'), 'utf8')).toBe(before);
  });
});

describe('every start after that', () => {
  it('opens the one that was open last, and a folder somebody asks for', async () => {
    desk = await testDesk(FILES);
    await desk.restart({ vaultDir: desk.at('Second') });
    expect((await desk.list()).workspaces.map(({ name }) => name)).toEqual(['Kitewright', 'My startup']);
    await desk.restart();
    expect(desk.app.ctx.vault.root).toBe(desk.at('Second'));
    await desk.restart({ vaultDir: desk.at('Business') });
    await desk.restart();
    expect(desk.app.ctx.vault.root).toBe(desk.at('Business'));
    expect((await desk.list()).first).toBe(idOf(desk.at('Business')));
  });

  it('calls a workspace what the list calls it', async () => {
    desk = await testDesk(FILES);
    await forge([{ name: 'Ada at home', folder: desk.at('Business') }]);
    await desk.restart();
    expect(desk.app.ctx.info).toMatchObject({ name: 'Ada at home', kind: 'personal' });
    expect(desk.app.ctx.settings.value.name).toBe('Ada at home');
    expect(await fs.readFile(desk.at('Business/.atlas/settings.json'), 'utf8')).toBe(FILES['Business/.atlas/settings.json']);
  });

  it('opens another one when the folder of the last one is gone, and never makes it again', async () => {
    desk = await testDesk(FILES);
    await forge([{ name: 'Gone', folder: desk.at('Gone') }, { name: 'Kitewright', folder: desk.at('Business') }, { name: 'File', folder: desk.at('Business/Sales/Pipeline.md') }], idOf(desk.at('Gone')));
    await desk.restart();
    expect(desk.app.ctx.vault.root).toBe(desk.at('Business'));
    await expect(fs.stat(desk.at('Gone'))).rejects.toThrow();
    expect((await desk.list()).workspaces).toHaveLength(3);
  });

  it('never opens an entry that shares a folder with an older one, whatever the list says', async () => {
    desk = await testDesk(FILES);
    await fs.symlink(desk.at('Business'), desk.at('Link'), 'junction');
    for (const folder of [desk.at('Business/Sales'), desk.at('Link'), desk.at('Link/Sales'), desk.root]) {
      await forge([{ name: 'Kitewright', folder: desk.at('Business') }, { name: 'Sly', folder }], idOf(folder));
      await desk.restart();
      expect(desk.app.ctx.info.name, folder).toBe('Kitewright');
    }
  });

  it('does not open a folder inside another workspace when somebody asks for it', async () => {
    desk = await testDesk(FILES);
    await desk.app.close();
    for (const folder of [desk.at('Business/Sales'), desk.root]) await expect(desk.restart({ vaultDir: folder }), folder).rejects.toThrow('Kitewright');
    expect((await desk.list()).workspaces).toHaveLength(1);
    await desk.restart({ vaultDir: desk.at('Business') });
  });

  it('notices a folder that became a link into another workspace', async () => {
    desk = await testDesk(FILES);
    await fs.mkdir(desk.at('Private'));
    await forge([{ name: 'Kitewright', folder: desk.at('Business') }, { name: 'Private', folder: desk.at('Private') }], idOf(desk.at('Business')));
    await desk.app.close();
    await fs.rename(desk.at('Business'), desk.at('Before'));
    await fs.symlink(desk.at('Private'), desk.at('Business'), 'junction');
    await desk.restart();
    expect(desk.app.ctx.info.name).toBe('Private');
  });

  it.each(['{"workspaces": [{', 'null', '{"workspaces":[{"name":"x","kind":"business","folder":"../../etc"}]}'])('falls back to the usual folder when the list is broken: %s', async (text) => {
    desk = await testDesk(FILES);
    await fs.writeFile(desk.at('config/workspaces.json'), text);
    await desk.restart();
    expect(desk.app.ctx.info.name).toBe('Kitewright');
    expect((await desk.list()).workspaces).toHaveLength(1);
    const names = await fs.readdir(desk.at('config'));
    expect(await fs.readFile(desk.at('config', names.find((name) => name.includes('broken'))!), 'utf8')).toBe(text);
  });
});
