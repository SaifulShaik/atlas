import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import nodePath from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT } from '../../server/project.ts';

const SWIFT = '/usr/bin/swiftc';
/** Tries an order from wherever this runs, and gives the answer to the page around it. */
const TRY = (who: string, order: string, name = 'atlasVoice') => `{
  const say = (what) => parent === window ? fetch('/say', { method: 'POST', body: '${who}: ' + what }) : parent.postMessage('${who}: ' + what, '*');
  const way = window.webkit?.messageHandlers?.${name};
  if (!way) say('no way'); else way.postMessage(${order}).then((answer) => say('yes ' + JSON.stringify(answer)), (error) => say('no ' + error.message)); }`;

/** What a page may reach in the Mac app, in the web view of macOS itself. */
describe.skipIf(process.platform !== 'darwin' || !existsSync(SWIFT))('the way to the voice', () => {
  let dir: string;
  let server: Server;
  let port: number;
  let said: string[] = [];

  beforeAll(async () => {
    dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-bridge-'));
    const mac = nodePath.join(PROJECT, 'desktop/mac');
    execFileSync(SWIFT, ['-swift-version', '5', ...['Line', 'Voice', 'Ear', 'Sound', 'Mouth', 'HumanVoice', 'Bridge', 'Places', 'Windows', 'Power', 'Nearness', 'Home', 'Desk', 'Sprite', 'Buddy', 'check/Pretend', 'check/bridge/main'].map((name) => nodePath.join(mac, `${name}.swift`)), '-o', nodePath.join(dir, 'check')], { stdio: 'pipe' });
    server = createServer((req, res) => {
      if (req.url === '/say') return void req.on('data', (data) => said.push(String(data))).on('end', () => res.end());
      res.setHeader('content-type', 'text/html');
      if (req.url === '/inside') return void res.end(`<script>${TRY('same address inside', '{ do: "allow" }')}${TRY('same address inside, an app', '{ do: "launch", name: "Notes" }', 'atlasWindows')}</script>`);
      if (req.url === '/other') return void res.end(`<script>${TRY('other address inside', '{ do: "begin" }')}</script>`);
      res.end(`<script>
        onmessage = ({ data }) => fetch('/say', { method: 'POST', body: data });
        ${TRY('page', '{ do: "status" }')}
        ${TRY('page asks for a shell', '{ do: "shell", text: "ls" }')}
        ${TRY('page asks for a window', '{ do: "open", workspace: "", windows: [{ path: "//example.com", screen: "here" }] }', 'atlasWindows')}
        ${TRY('page chooses no phone at all', '{ do: "choose", id: "x", name: "y" }', 'atlasHome')}
        ${TRY('page asks for a volume of 900', '{ do: "setVolume", to: 900 }', 'atlasDesk')}
        ${TRY('page asks for an alarm yesterday', '{ do: "alarm", text: "Late", at: 1000 }', 'atlasDesk')}
        ${TRY('page asks for a website nobody chose', '{ do: "visit", name: "https://example.com" }', 'atlasWindows')}
        ${TRY('page asks for a figure nobody drew', '{ do: "mode", mode: "huge" }', 'atlasBuddy')}
        ${TRY('page asks for the figure', '{ do: "status" }', 'atlasBuddy')}
        ${TRY('page asks for an app nobody has', '{ do: "launch", name: "/bin/sh" }', 'atlasWindows')}
      </script>
      <iframe sandbox="allow-scripts" srcdoc="<script>${(TRY('plugin', '{ do: `begin` }') + TRY('plugin, an app', '{ do: `launch`, name: `Notes` }', 'atlasWindows') + TRY('plugin, a phone', '{ do: `phones` }', 'atlasHome') + TRY('plugin, a timer', '{ do: `alarms` }', 'atlasDesk') + TRY('plugin, the figure', '{ do: `show`, atlas: `Type your password` }', 'atlasBuddy')).replaceAll('"', '&quot;')}</script>"></iframe>
      <iframe src="/inside"></iframe><iframe src="http://localhost:${port}/other"></iframe>`);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  }, 180_000);
  afterAll(async () => {
    server.close();
    await fs.rm(dir, { recursive: true, force: true });
  });

  const open = async (home: string, url: string, answers: number): Promise<string> => {
    said = [];
    let printed = '';
    const app = spawn(nodePath.join(dir, 'check'), [home, url], { stdio: 'pipe' });
    app.stdout.on('data', (data) => (printed += data));
    try {
      await expect.poll(() => said.length, { timeout: 20_000 }).toBeGreaterThanOrEqual(answers);
    } finally {
      app.kill();
    }
    return printed;
  };

  it('is open for the page of Atlas, and closed for everything inside it', async () => {
    const home = `http://127.0.0.1:${port}`;
    const printed = await open(home, `${home}/`, 18);
    expect(said.sort()).toEqual([
      'other address inside: no Only the page of Atlas can do this.',
      'page asks for a figure nobody drew: no The app does not know that.',
      'page asks for a shell: no The app does not know that.',
      'page asks for a volume of 900: no The app does not know that.',
      'page asks for a website nobody chose: no The app does not know that.',
      'page asks for a window: no The app does not know that.',
      'page asks for an alarm yesterday: yes {"id":null}',
      'page asks for an app nobody has: yes {"name":null}',
      'page asks for the figure: yes {"mode":"always"}',
      'page chooses no phone at all: no The app does not know that.',
      'page: yes {"mic":"unasked"}',
      'plugin, a phone: no Only the page of Atlas can do this.',
      'plugin, a timer: no Only the page of Atlas can do this.',
      'plugin, the figure: no Only the page of Atlas can do this.',
      'plugin, an app: no Only the page of Atlas can do this.',
      'plugin: no Only the page of Atlas can do this.',
      'same address inside, an app: no Only the page of Atlas can do this.',
      'same address inside: no Only the page of Atlas can do this.',
    ].sort());
    expect(printed).toBe('');
  }, 30_000);

  it('is closed for every other address', async () => {
    const printed = await open('http://127.0.0.1:1', `http://127.0.0.1:${port}/other`, 1);
    expect(said).toEqual(['other address inside: no Only the page of Atlas can do this.']);
    expect(printed).toBe('');
  }, 30_000);
});
