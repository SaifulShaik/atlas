import { randomUUID, timingSafeEqual } from 'node:crypto';
import { getPrivate, putPrivate } from '../config.ts';
import { conflict } from '../http.ts';
import { hashOf, newToken } from './pairing.ts';

export interface Device {
  id: string;
  name: string;
  /** The only workspace it may see. */
  workspace: string;
  /** Hash of the token it holds. The token itself is only on the phone. */
  hash: string;
  added: number;
  seen: number;
}

const DAY = 24 * 60 * 60_000;
export const DAYS_UNUSED = 60;
const MOST = 20;
/** Writing down each request would keep the disk busy. */
const ROUGHLY = 60 * 60_000;

const cleanName = (input: unknown): string => (typeof input === 'string' ? input.normalize('NFC').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, 40) : '') || 'Phone';
const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Takes a device only when everything in it is right. */
function readDevice(input: unknown): Device[] {
  const { id, name, workspace, hash, added, seen } = (input ?? {}) as Record<string, unknown>;
  if (typeof id !== 'string' || typeof workspace !== 'string' || typeof hash !== 'string' || !/^[\da-f]{64}$/.test(hash) || !isTime(added) || !isTime(seen)) return [];
  return [{ id, name: cleanName(name), workspace, hash, added, seen }];
}

/** Whether phones may come in, and which ones. Kept on this computer, outside every vault. What cannot be read counts as no. */
export class Devices {
  readonly #file: string;
  readonly #now: () => number;
  /** The address the switch was pressed for, or null while it is off. */
  address: string | null = null;
  #all: Device[] = [];
  #turn: Promise<unknown> = Promise.resolve();

  private constructor(file: string, now: () => number) {
    this.#file = file;
    this.#now = now;
  }

  static async open(file: string, now: () => number = Date.now): Promise<Devices> {
    const devices = new Devices(file, now);
    const saved = await getPrivate(file);
    if (typeof saved?.address === 'string') devices.address = saved.address;
    if (Array.isArray(saved?.devices)) devices.#all = saved.devices.slice(0, MOST).flatMap(readDevice);
    return devices;
  }

  get all(): Device[] {
    const now = this.#now();
    return this.#all.filter(({ seen }) => now - seen < DAYS_UNUSED * DAY);
  }

  /** The device that holds this token, or null. */
  find(token: string | undefined): Device | null {
    if (!token) return null;
    const hash = Buffer.from(hashOf(token));
    return this.all.find((device) => timingSafeEqual(Buffer.from(device.hash), hash)) ?? null;
  }

  /** Returns the token for the phone. Nobody can ask for it a second time. */
  async add(name: unknown, workspace: string): Promise<{ token: string; device: Device }> {
    if (this.all.length >= MOST) throw conflict('full', `${MOST} phones are the most Atlas can remember. Remove one first.`);
    const token = newToken();
    const now = this.#now();
    const device = { id: randomUUID(), name: cleanName(name), workspace, hash: hashOf(token), added: now, seen: now };
    this.#all = [...this.all, device];
    await this.#write();
    return { token, device };
  }

  /** It was here a moment ago. */
  seen(device: Device): void {
    const now = this.#now();
    if (now - device.seen < ROUGHLY) return;
    device.seen = now;
    void this.#write().catch(() => {});
  }

  /** Takes devices away and says which. It counts at once, before the disk knows. */
  async remove(gone: (device: Device) => boolean): Promise<Device[]> {
    const removed = this.#all.filter(gone);
    this.#all = this.#all.filter((device) => !removed.includes(device));
    if (removed.length) await this.#write();
    return removed;
  }

  async setAddress(address: string | null): Promise<void> {
    this.address = address;
    await this.#write();
  }

  #write(): Promise<void> {
    const run = this.#turn.then(() => putPrivate(this.#file, { address: this.address, devices: this.all }));
    this.#turn = run.catch(() => {});
    return run;
  }
}
