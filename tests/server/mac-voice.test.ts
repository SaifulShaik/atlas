import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT } from '../../server/project.ts';
import { eventually } from '../helpers/server.ts';

const SWIFT = '/usr/bin/swiftc';
/** All waiting is this much shorter than in the app. */
const FASTER = 0.2;

/** The turns of a conversation in the Mac app, with an ear and a mouth that only pretend. Nothing opens a microphone. */
describe.skipIf(process.platform !== 'darwin' || !existsSync(SWIFT))('a conversation in the Mac app', () => {
  let dir: string;
  let app: ChildProcess;
  let heard: string[];

  beforeAll(async () => {
    dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-voice-'));
    const mac = nodePath.join(PROJECT, 'desktop/mac');
    execFileSync(SWIFT, ['-swift-version', '5', nodePath.join(mac, 'Line.swift'), nodePath.join(mac, 'Voice.swift'), nodePath.join(mac, 'check/Pretend.swift'), nodePath.join(mac, 'check/voice/main.swift'), '-o', nodePath.join(dir, 'check')], { stdio: 'pipe' });
  }, 180_000);
  afterEach(() => void app.kill());
  afterAll(() => fs.rm(dir, { recursive: true, force: true }));

  const order = (...lines: string[]): void => void app.stdin!.write(lines.map((line) => `${line}\n`).join(''));
  const news = (kind: string): Record<string, unknown>[] => heard.filter((line) => line.startsWith('{')).map((line) => JSON.parse(line) as Record<string, unknown>).filter((one) => one.kind === kind);
  const state = (): unknown => news('state').at(-1)?.state;
  const turns = (): unknown[] => news('turn').map(({ text }) => text);
  const until = (check: () => void): Promise<unknown> => eventually(() => check());

  const start = async (): Promise<void> => {
    heard = [];
    app = spawn(nodePath.join(dir, 'check'), [String(FASTER)], { stdio: 'pipe' });
    let rest = '';
    app.stdout!.on('data', (data) => {
      const lines = (rest + data).split('\n');
      rest = lines.pop()!;
      heard.push(...lines);
    });
  };
  const begin = async (): Promise<void> => {
    await start();
    order('begin Pennyweight');
    await until(() => expect(state()).toBe('listening'));
  };

  it('takes a pause as the end of a turn, and waits after "and"', async () => {
    await begin();
    expect(heard).toContain('open Pennyweight');
    order('level -20', 'hear open my', 'hear open my calendar');
    await until(() => expect(turns()).toEqual(['open my calendar']));
    expect(news('words').map(({ text }) => text)).toEqual(['open my', 'open my calendar']);
    expect(state()).toBe('thinking');
    order('say Here is your calendar.', 'rest', 'said');
    await until(() => expect(state()).toBe('listening'));
    order('level -20', 'hear I need milk and');
    await new Promise((resolve) => setTimeout(resolve, 1000 * FASTER));
    expect(turns()).toHaveLength(1);
    await until(() => expect(turns()).toHaveLength(2));
  });

  it('stops talking when somebody talks over it, but not when it hears itself', async () => {
    await begin();
    order('hear what is on today');
    await until(() => expect(turns()).toHaveLength(1));
    order('say You have a call with Ana at ten.', 'hear call with Ana', 'hear hm');
    await until(() => expect(state()).toBe('speaking'));
    order('hear no wait tomorrow');
    await until(() => expect(news('cut')).toHaveLength(1));
    expect(heard).toContain('hush');
    await until(() => expect(turns()).toEqual(['what is on today', 'no wait tomorrow']));
  });

  it('does not take its own words for the beginning of the next turn', async () => {
    await begin();
    order('hear what is on today');
    await until(() => expect(turns()).toHaveLength(1));
    order('say You have a call with Ana at ten.', 'hear a call with Ana', 'rest', 'said');
    await until(() => expect(state()).toBe('listening'));
    order('forgot');
    await until(() => expect(heard).toContain('ear is empty'));
  });

  it('closes the microphone after silence, when asked, and when the page never answers', async () => {
    await start();
    app.kill();
    app = spawn(nodePath.join(dir, 'check'), ['0.03'], { stdio: 'pipe' });
    app.stdout!.on('data', (data) => heard.push(...String(data).split('\n')));
    order('begin');
    await until(() => expect(news('ended')).toEqual([{ kind: 'ended', why: 'silence' }]));
    expect(heard).toContain('closed');
    order('begin');
    await until(() => expect(news('state').filter(({ state }) => state === 'listening')).toHaveLength(2));
    order('hear hello there');
    await until(() => expect(news('ended').at(-1)).toEqual({ kind: 'ended', why: 'patience' }));
    expect(heard.filter((line) => line === 'closed')).toHaveLength(2);
  });

  it('says what came before the microphone was open', async () => {
    await start();
    order('begin', 'say How was your day?', 'rest');
    await until(() => expect(state()).toBe('speaking'));
    order('said', 'hear it was long');
    await until(() => expect(turns()).toEqual(['it was long']));
  });

  it('ends at once, and hears nothing after that', async () => {
    await begin();
    order('hear one more', 'end', 'hear one more thing', 'say Too late.', 'level -10');
    await until(() => expect(news('ended')).toEqual([{ kind: 'ended', why: 'asked' }]));
    await new Promise((resolve) => setTimeout(resolve, 300 * FASTER + 50));
    expect(turns()).toEqual([]);
    expect(news('words')).toHaveLength(1);
    expect(heard).not.toContain('says Too late.');
    expect(state()).toBe('resting');
  });

  it('says what went wrong and closes the microphone', async () => {
    await start();
    order('deaf No microphone.', 'begin');
    await until(() => expect(heard).toContain('begun No microphone.'));
    expect(state()).toBe('resting');
    app.kill();
    await begin();
    order('break The microphone is gone.');
    await until(() => expect(news('problem')).toEqual([{ kind: 'problem', text: 'The microphone is gone.' }]));
    expect(heard).toContain('closed');
  });

  it('sends levels ten times a second at most, and none while nobody speaks', async () => {
    await begin();
    order(...Array.from({ length: 40 }, () => 'level -20'));
    await until(() => expect(news('level').length).toBeGreaterThan(0));
    expect(news('level').length).toBeLessThan(3);
    expect(news('level')[0]).toEqual({ kind: 'level', level: 0.75 });
    order('end', 'level -10');
    await until(() => expect(state()).toBe('resting'));
    expect(news('level').length).toBeLessThan(3);
  });

  it('takes only orders it knows, as short plain words', async () => {
    await start();
    const refused = ['{"do":"run","text":"ls"}', '"status"', '{}', '{"do":"say"}', '{"do":"say","text":7}', `{"do":"say","text":"${'a'.repeat(1001)}"}`, '{"do":"choose","voice":" "}', '[1]'];
    order(...refused.map((body) => `order ${body}`), 'order {"do":"status","more":1}', 'order {"do":"say","text":"Hi\\nyou\\u0007"}', `order {"do":"begin","hints":["Ana",3,"${'b'.repeat(61)}"]}`);
    await until(() => expect(heard).toHaveLength(refused.length + 3));
    expect(heard.slice(0, refused.length).every((line) => line === 'refused')).toBe(true);
    expect(heard.slice(refused.length)).toEqual(['status', 'say("Hi you")', 'begin(hints: ["Ana"])']);
  });
});
