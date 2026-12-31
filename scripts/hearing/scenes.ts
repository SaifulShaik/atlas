import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

const RATE = 16_000;
export const VOICES = ['Samantha', 'Daniel', 'Karen', 'Rishi', 'Moira', 'Aman'];
const NEWS =
  'The weather in the north stays cold for the rest of the week, with some snow on Friday. In other news, the city wants to build a new bridge across the river. The mayor said that the work begins in the spring, and that it will take about three years. People who live close by are not happy about the noise.';
const TALK = [
  'At last we finished. The Atlas mountains are in Morocco, and I have an atlas at home. Hey, at least it is warm there.',
  'Hey, are you coming tonight? I can pick you up at seven. Okay, at least text me when you are ready. Hi Alex, how was the test? It was endless, honestly. I addressed every question but one.',
  'Okay, also buy milk, eggs and utensils. Hey Alice, did you see the outlets near the door? They are at last fixed. Hello Ellis, nice to meet you. A lot less noise in here today.',
  'So the lecture was about the Atlantic trade. He had a list of dates and I read the atlas at the library. They play Atlas in the movie. Hey, that is great. Hey, at last we agree on something.',
  'Okay, I will add this to the document. Hey, what is the address again? Atlanta, not Atlantic City. All of us are going. Hey guys, let us start the meeting, please open your laptops.',
];

export interface Scene {
  kind: string;
  voice: string;
  /** Whether somebody calls Atlas in it. */
  isCall: boolean;
  file: string;
}

/** Rooms with somebody in them, made on this Mac from its own voices. Nothing is played. */
export function makeScenes(dir: string): Scene[] {
  let made = 0;
  const say = (voice: string, text: string, speed = 185): Float32Array => {
    const file = nodePath.join(dir, `voice-${made++}.wav`);
    execFileSync('say', ['-v', voice, '-r', String(speed), '-o', file, `--data-format=LEI16@${RATE}`, text]);
    const data = readFileSync(file);
    let at = 12;
    while (data.toString('ascii', at, at + 4) !== 'data') at += 8 + data.readUInt32LE(at + 4);
    const sound = Float32Array.from({ length: data.readUInt32LE(at + 4) / 2 }, (_, i) => data.readInt16LE(at + 8 + i * 2) / 32_768);
    return sound.slice(sound.findIndex((value) => Math.abs(value) > 0.01), sound.findLastIndex((value) => Math.abs(value) > 0.01) + 1);
  };
  /** The same sound, so many decibels below the loudest. */
  const level = (sound: Float32Array, wanted: number): Float32Array => {
    const now = 10 * Math.log10(sound.reduce((sum, value) => sum + value * value, 0) / sound.length + 1e-12);
    return sound.map((value) => value * 10 ** ((wanted - now) / 20));
  };
  let seed = 7;
  const chance = (): number => ((seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647) * 2 - 1;
  const hum = (seconds: number, wanted: number): Float32Array => {
    let last = 0;
    return level(Float32Array.from({ length: seconds * RATE }, () => (last = last * 0.93 + chance() * 0.07)), wanted);
  };
  const music = (seconds: number, wanted: number): Float32Array =>
    level(
      Float32Array.from({ length: seconds * RATE }, (_, i) => {
        const [time, beat] = [i / RATE, (i / RATE) % 0.5];
        const root = [220, 174.6, 261.6, 196][Math.floor(time / 2) % 4]!;
        const chord = [1, 1.26, 1.5, 2].reduce((sum, step) => sum + Math.sin(2 * Math.PI * root * step * time) * 0.2, 0);
        return chord * (0.6 + 0.4 * Math.exp(-beat * 6)) + Math.exp(-beat * 40) * Math.sin(2 * Math.PI * 60 * time) * 1.4 + (beat > 0.25 ? Math.exp(-(beat - 0.25) * 60) * chance() * 0.5 : 0);
      }),
      wanted,
    );
  /** From the other end of the room, with its echo. */
  const far = (sound: Float32Array): Float32Array => {
    const out = new Float32Array(sound.length + RATE * 0.4);
    for (const [delay, gain] of [[0, 1], [0.013, 0.6], [0.029, 0.5], [0.047, 0.4], [0.083, 0.3], [0.13, 0.22], [0.21, 0.13], [0.33, 0.07]] as const)
      sound.forEach((value, i) => (out[i + Math.floor(delay * RATE)]! += value * gain));
    return out;
  };
  const scenes: Scene[] = [];
  const room = (kind: string, voice: string, isCall: boolean, seconds: number, parts: [at: number, sound: Float32Array][]): void => {
    const all = hum(seconds, -62);
    for (const [at, sound] of parts) sound.forEach((value, i) => Math.floor(at * RATE) + i < all.length && (all[Math.floor(at * RATE) + i]! += value));
    const data = Buffer.alloc(44 + all.length * 2);
    data.write('RIFF', 0);
    data.writeUInt32LE(36 + all.length * 2, 4);
    data.write('WAVEfmt ', 8);
    [16, RATE, RATE * 2].forEach((value, i) => data.writeUInt32LE(value, [16, 24, 28][i]!));
    [1, 1, 2, 16].forEach((value, i) => data.writeUInt16LE(value, [20, 22, 32, 34][i]!));
    data.write('data', 36);
    data.writeUInt32LE(all.length * 2, 40);
    all.forEach((value, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value)) * 32_767), 44 + i * 2));
    const file = nodePath.join(dir, `${kind.replaceAll(' ', '-')}-${voice}.wav`);
    writeFileSync(file, data);
    scenes.push({ kind, voice, isCall, file });
  };

  VOICES.forEach((voice, k) => {
    const other = VOICES[(k + 1) % VOICES.length]!;
    const call = say(voice, 'Hey Atlas, what is next today?');
    const news = say(other, NEWS);
    const talk = say(other, 'I think we should go to the shop before it closes, what do you say?');
    room('quiet room', voice, true, 6, [[1, level(call, -28)]]);
    room('only the name', voice, true, 6, [[1, level(say(voice, 'Hey Atlas'), -30)]]);
    room('fast', voice, true, 6, [[1, level(say(voice, 'Hey Atlas open my calendar', 260), -30)]]);
    room('far away', voice, true, 6, [[1, level(far(call), -46)]]);
    room('fan', voice, true, 14, [[0, hum(14, -44)], [8, level(call, -34)]]);
    room('fan starts', voice, true, 14, [[1, hum(13, -42)], [6, level(call, -32)]]);
    room('music', voice, true, 18, [[0, music(18, -42)], [12, level(call, -28)]]);
    room('loud music', voice, true, 18, [[0, music(18, -34)], [12, level(call, -26)]]);
    room('television', voice, true, 20, [[0, level(news, -44)], [12, level(call, -28)]]);
    room('after others', voice, true, 10, [[0.5, level(talk, -30)], [0.85 + talk.length / RATE, level(call, -28)]]);
    room('mid sentence', voice, true, 10, [[0.5, level(say(voice, 'Yeah I will do that later. Hey Atlas, what is next today?'), -28)]]);
    room('news only', voice, false, 20, [[0, level(say(voice, NEWS), -28)]]);
    TALK.forEach((text, i) => {
      const sound = say(voice, text);
      room(`talk only ${i + 1}`, voice, false, Math.ceil(sound.length / RATE) + 2, [[0.5, level(sound, -28)]]);
    });
  });
  return scenes;
}
