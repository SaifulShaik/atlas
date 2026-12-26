import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { HttpError } from '../http.ts';

/** 256 and 192 bits. Nobody guesses these, and the limits below are there all the same. */
export const newToken = (): string => randomBytes(32).toString('base64url');
const newCode = (): string => randomBytes(24).toString('base64url');

export const hashOf = (secret: string): string => createHash('sha256').update(secret).digest('hex');

const VALID = 5 * 60_000;
/** Wrong codes until the open one is thrown away. */
const WRONG = 5;
/** Tries a minute from everybody together, right or wrong. */
const TRIES = 20;

export interface Pairing {
  workspace: string;
  until: number;
}

/** One code at a time, made on this computer, for one phone and for five minutes. Only its hash is kept. */
export class PairingCode {
  readonly #now: () => number;
  #open: (Pairing & { hash: string; wrong: number }) | null = null;
  #tries: number[] = [];

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  /** The code that waits for a phone, or null. */
  get waiting(): Pairing | null {
    if (this.#open && this.#open.until <= this.#now()) this.#open = null;
    return this.#open && { workspace: this.#open.workspace, until: this.#open.until };
  }

  /** Makes a new code. The one before it is worth nothing from now on. */
  make(workspace: string): { code: string; until: number } {
    const code = newCode();
    const until = this.#now() + VALID;
    this.#open = { workspace, until, hash: hashOf(code), wrong: 0 };
    return { code, until };
  }

  close(): void {
    this.#open = null;
  }

  /** Returns the workspace the code was made for, once. Everything else is the same error, so that it tells nothing. */
  use(code: unknown): string {
    const now = this.#now();
    this.#tries = this.#tries.filter((time) => time > now - 60_000);
    if (this.#tries.length >= TRIES) throw new HttpError(429, 'too_many', 'Too many tries. Wait a minute, then make a new code on your computer.');
    this.#tries.push(now);
    const right = typeof code === 'string' && this.waiting && timingSafeEqual(Buffer.from(hashOf(code)), Buffer.from(this.#open!.hash));
    if (right) {
      const { workspace } = this.#open!;
      this.#open = null;
      return workspace;
    }
    if (this.#open && ++this.#open.wrong >= WRONG) this.#open = null;
    throw new HttpError(403, 'wrong_code', 'This code does not work any more. Make a new one on your computer.');
  }
}
