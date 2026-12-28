// A voice that sounds human, on this Mac and without the internet: Kokoro, spoken by sherpa-onnx. Both are open source
// (Apache 2.0) and are loaded once, from where their makers publish them, when somebody asks for the voice.
//   node human.mjs get <folder>     loads it, and prints "done"
//   node human.mjs speak <folder>   reads {"id","text","voice"} lines, and prints the sound as {"id","rate","sound"} lines
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, promises as fs, writeSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const ENGINE = '1.13.8';
/** Everything that is loaded, and what it has to be, byte for byte. */
const FILES = [
  { to: 'node_modules/sherpa-onnx-node', kind: 'sha512', hash: 'MsDMBdhLFTZ1GwvcGSSQhnS7g/EA8OMH6IYysCVUOM7j8Icty9KRc0E6YT1A5fWBsZwRfKOeh88QC95aRvS8ag==', url: `https://registry.npmjs.org/sherpa-onnx-node/-/sherpa-onnx-node-${ENGINE}.tgz` },
  { to: 'node_modules/sherpa-onnx-darwin-arm64', kind: 'sha512', hash: 'FPNgJMgnWVl/KhRTIhG3KL3A4Om63Rn4YKXc9/uHY7SzLcvqLJLc/h7UBWJwduXvv7K18t5NpxHR6XgXn4sjWw==', url: `https://registry.npmjs.org/sherpa-onnx-darwin-arm64/-/sherpa-onnx-darwin-arm64-${ENGINE}.tgz` },
  { to: 'model', kind: 'sha256', hash: 'kSgEhVoEdF+nejC+VFs/ml0VxNZtsAuIy81JId9gWsc=', url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-en-v0_19.tar.bz2' },
];

/** Loads everything next to its place and moves it there in one step, so half a voice is never used. */
export async function get(folder, files = FILES) {
  const next = `${folder}.new`;
  await fs.rm(next, { recursive: true, force: true });
  await fs.mkdir(next, { recursive: true });
  try {
    for (const { to, kind, hash, url } of files) {
      const answer = await fetch(url);
      if (!answer.ok || !answer.body) throw new Error(`The voice could not be loaded (${answer.status}).`);
      const sum = createHash(kind);
      const archive = path.join(next, 'archive');
      const count = new Transform({
        transform(piece, _, done) {
          sum.update(piece);
          done(null, piece);
        },
      });
      await pipeline(answer.body, count, createWriteStream(archive));
      if (sum.digest('base64') !== hash) throw new Error('The voice arrived damaged or changed, so it was not used.');
      const place = path.join(next, to);
      await fs.mkdir(place, { recursive: true });
      await new Promise((resolve, reject) => {
        const tar = spawn('/usr/bin/tar', ['-xf', archive, '-C', place, '--strip-components', '1'], { stdio: 'ignore' });
        tar.on('error', reject).on('exit', (code) => (code === 0 ? resolve() : reject(new Error('The voice could not be unpacked. Is the disk full?'))));
      });
      await fs.rm(archive);
    }
    await fs.rm(folder, { recursive: true, force: true });
    await fs.rename(next, folder);
  } catch (error) {
    await fs.rm(next, { recursive: true, force: true });
    throw error;
  }
}

/** Cuts long sentences at a pause. The first piece is a short one, so that the first words come soon. */
export function pieces(text) {
  const parts = [];
  for (const part of text.split(/(?<=[.!?;:,])\s+/)) {
    const last = parts.at(-1);
    if (last !== undefined && (last.length + part.length < (parts.length === 1 ? 45 : 100) || last.length < 12)) parts[parts.length - 1] = `${last} ${part}`;
    else parts.push(part);
  }
  return parts.filter((part) => /[\p{L}\p{N}]/u.test(part));
}

/** Written at once. A stream would keep it until the next piece is made. */
function say(line) {
  let rest = Buffer.from(`${JSON.stringify(line)}\n`);
  while (rest.length) {
    try {
      rest = rest.subarray(writeSync(1, rest));
    } catch (error) {
      // The app reads a little slower than this writes.
      if (error.code !== 'EAGAIN') throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
}

function speak(folder) {
  const { OfflineTts } = createRequire(path.join(path.resolve(folder), 'x.js'))('sherpa-onnx-node');
  const file = (name) => path.join(folder, 'model', name);
  const kokoro = { model: file('model.onnx'), voices: file('voices.bin'), tokens: file('tokens.txt'), dataDir: file('espeak-ng-data'), lengthScale: 1 };
  const engine = new OfflineTts({ model: { kokoro, numThreads: 4, provider: 'cpu', debug: 0 }, maxNumSentences: 1 });
  let [waiting, busy] = [[], false];
  const work = () => {
    const next = waiting.shift();
    if (!next) return void (busy = false);
    busy = true;
    const [text, ...rest] = next.parts;
    if (text !== undefined) {
      const { samples, sampleRate } = engine.generate({ text, sid: next.voice, speed: 1, enableExternalBuffer: false });
      const sound = new Int16Array(samples.length);
      for (let i = 0; i < samples.length; i++) sound[i] = Math.max(-1, Math.min(1, samples[i])) * 32767;
      say({ id: next.id, rate: sampleRate, sound: Buffer.from(sound.buffer).toString('base64') });
    }
    if (rest.length) waiting.unshift({ ...next, parts: rest });
    else say({ id: next.id, end: true });
    // Lets a "hush" in between two pieces.
    setImmediate(work);
  };
  say({ ready: true });
  createInterface({ input: process.stdin })
    .on('line', (line) => {
      const { id, text, voice, hush } = JSON.parse(line);
      if (hush) return void (waiting = []);
      waiting.push({ id, voice, parts: pieces(text) });
      if (!busy) work();
    })
    .on('close', () => process.exit(0));
}

const [, script, order, folder] = process.argv;
if (script && import.meta.filename === (await fs.realpath(script).catch(() => '')) && folder) {
  try {
    if (order === 'get') await get(folder).then(() => console.log('done'));
    else if (order === 'speak' && existsSync(folder)) speak(folder);
    else process.exit(1);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
