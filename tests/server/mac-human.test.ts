import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PROJECT } from '../../server/project.ts';

interface Human {
  get: (folder: string, files: { to: string; kind: string; hash: string; url: string }[]) => Promise<void>;
  pieces: (text: string) => string[];
}
const { get, pieces } = (await import(nodePath.join(PROJECT, 'desktop/mac/human.mjs').replace(/^(?=[A-Z]:)/, 'file:///'))) as Human;

describe('cutting what is said into pieces', () => {
  it('begins with a short one and loses no word', () => {
    const text = 'Calendar is open. Today you have the standup at nine, two tasks, a payment for Music, and twelve steps of your routine, so it is a full day.';
    expect(pieces(text)[0]).toBe('Calendar is open.');
    expect(pieces(text).join(' ')).toBe(text);
    expect(pieces('Hey Ana, how was your run?')).toEqual(['Hey Ana, how was your run?']);
    expect(pieces('...')).toEqual([]);
  });
});

describe.skipIf(process.platform !== 'darwin')('loading the human voice', () => {
  let dir: string;
  let server: Server;
  let archive: Buffer;
  beforeEach(async () => {
    dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-human-'));
    await fs.mkdir(nodePath.join(dir, 'made/voice'), { recursive: true });
    await fs.writeFile(nodePath.join(dir, 'made/voice/model.onnx'), 'sounds');
    execFileSync('/usr/bin/tar', ['-czf', nodePath.join(dir, 'voice.tgz'), '-C', nodePath.join(dir, 'made'), 'voice']);
    archive = await fs.readFile(nodePath.join(dir, 'voice.tgz'));
    server = createServer((_req, res) => res.end(archive));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });
  afterEach(async () => {
    server.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const file = (hash: string) => ({ to: 'model', kind: 'sha256', hash, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` });

  it('puts it in its place', async () => {
    const folder = nodePath.join(dir, 'Voice');
    await get(folder, [file(createHash('sha256').update(archive).digest('base64'))]);
    expect(await fs.readFile(nodePath.join(folder, 'model/model.onnx'), 'utf8')).toBe('sounds');
    expect((await fs.readdir(folder)).sort()).toEqual(['model']);
  });

  it('uses nothing that is not exactly what it should be, and keeps the voice that is there', async () => {
    const folder = nodePath.join(dir, 'Voice');
    await fs.mkdir(folder);
    await fs.writeFile(nodePath.join(folder, 'old'), 'old');
    await expect(get(folder, [file('AAAA')])).rejects.toThrow('damaged or changed');
    expect(await fs.readdir(folder)).toEqual(['old']);
    expect(await fs.readdir(dir)).not.toContain('Voice.new');
  });
});
