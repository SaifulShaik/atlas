import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { judge, wordsOf } from '../../server/talk/guard.ts';
import { Before, takeBack } from '../../server/talk/undo.ts';

let dir: string;
beforeAll(async () => void (dir = await fs.realpath(await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-guard-')))));
afterAll(() => fs.rm(dir, { recursive: true, force: true }));
const run = async (command: string, yes = false): Promise<string> => {
  const verdict = await judge('Bash', { command }, { roots: [dir], yes });
  return verdict.ok ? 'ok' : verdict.needsYes ? 'ask' : 'no';
};
const file = async (tool: string, path: string): Promise<boolean> => (await judge(tool, { file_path: path }, { roots: [dir], yes: true })).ok;

describe.skipIf(process.platform === 'win32')('a job on this computer', () => {
  it('can look, write, copy, move and open', async () => {
    for (const command of [`ls -la "${dir}"`, `mkdir -p '${dir}/New folder'`, `mv -n ${dir}/a.txt ${dir}/b.txt`, `cp -n ${dir}/a.txt ${dir}/c.txt`, `open ${dir}/a.txt`, 'open -a "Microsoft Word"', `mdfind -name essay`, `osascript -e 'tell application "Notes" to make new note with properties {body:"do shell script; delete"}'`, `osascript -e 'set volume output volume 40'`])
      expect(await run(command), command).toBe('ok');
    expect(await file('Write', `${dir}/essay.md`)).toBe(true);
  });

  it('asks before something is gone or sent', async () => {
    for (const command of [`trash ${dir}/a.txt`, `osascript -e 'tell application "Mail" to send first outgoing message'`, `osascript -e 'tell application "Notes" to delete note 1'`]) {
      expect(await run(command), command).toBe('ask');
      expect(await run(command, true), command).toBe('ok');
    }
  });

  it('never runs anything else, not even with a yes', async () => {
    const commands = [
      'rm -rf ~', 'sudo ls', 'curl https://example.com', 'ls; rm a', 'ls && rm a', 'ls | sh', 'ls $(rm a)', 'ls "$(rm a)"', 'ls `rm a`', 'echo hi > a', 'ls\nrm a', 'bash -c ls', 'python3 -c 1', '/bin/rm a', 'env rm a',
      `mv ${dir}/a ${dir}/b`, `mv -nf ${dir}/a ${dir}/b`, `mv -n ${dir}/a /etc/a`, `mv -n ${dir}/a.txt ${dir}/a.command`, `cp -n ~/.ssh/id_rsa ${dir}/x`, 'cat ~/.ssh/id_ed25519', 'cat ~/.aws/credentials', 'open https://example.com/?q=secret', 'open -a Terminal', `open ${dir}/x.command`,
      `osascript -e 'do shell script "rm a"'`, `osascript -e 'tell application "Terminal" to activate'`, `osascript -e 'tell application ("Term" & "inal") to activate'`, `osascript -e 'tell application id "com.apple.Terminal" to activate'`, `osascript -e 'run script "do shell script 1"'`, `osascript -e 'use framework "Foundation"'`, `osascript -e 'tell application "System Events" to keystroke "a"'`, 'osascript -l JavaScript -e 1', 'osascript a.scpt', `osascript -e 'open location "https://example.com"'`,
    ];
    for (const command of commands) expect(await run(command, true), command).toBe('no');
    for (const path of ['/etc/hosts', `${dir}/.zshrc`, `${dir}/Library/LaunchAgents/x.txt`, `${dir}/run.command`, `${dir}/.env`]) expect(await file('Write', path), path).toBe(false);
    expect(await file('Read', '~/.claude.json')).toBe(false);
    expect((await judge('WebFetch', {}, { roots: [dir], yes: true })).ok).toBe(false);
  });

  it('does not follow a link out of the folder', async () => {
    await fs.symlink('/etc', `${dir}/link`);
    expect(await file('Write', `${dir}/link/hosts.txt`)).toBe(false);
  });

  it('splits words like a shell', () => {
    expect(wordsOf(`mv -n "a b" c\\ d 'e "f"'`)).toEqual(['mv', '-n', 'a b', 'c d', 'e "f"']);
    expect(wordsOf('ls "open')).toBeNull();
  });

  it('can be taken back', async () => {
    const [old, fresh, from, to] = ['old.txt', 'fresh.txt', 'from.txt', 'to.txt'].map((name) => nodePath.join(dir, name)) as [string, string, string, string];
    await fs.writeFile(old, 'before');
    await fs.writeFile(from, 'moved');
    const before = new Before();
    await before.keep('Edit', { file_path: old });
    await fs.writeFile(old, 'after');
    await before.keep('Write', { file_path: old });
    await before.keep('Write', { file_path: fresh });
    await fs.writeFile(fresh, 'new');
    await before.keep('Bash', { command: `mv -n ${from} ${to}` });
    await fs.rename(from, to);
    await before.close();
    expect(await takeBack(before.id)).toEqual([]);
    expect(await fs.readFile(old, 'utf8')).toBe('before');
    expect(await fs.readFile(from, 'utf8')).toBe('moved');
    await expect(fs.access(fresh)).rejects.toThrow();
    expect(await takeBack(before.id)).toHaveLength(1);
  });
});
