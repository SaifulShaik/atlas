import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';

type Interfaces = ReturnType<typeof os.networkInterfaces>;

/** Addresses that only exist inside a home or an office. Nobody can reach them from the internet. */
export function isPrivate(address: string): boolean {
  const parts = address.split('.');
  if (parts.length !== 4 || !parts.every((part) => /^(?:0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255)) return false;
  const [a, b] = parts.map(Number) as [number, number];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** The only addresses Atlas ever listens on for a phone: one private one, or this computer itself. Never all of them at once. */
export const mayListen = (address: string): boolean => address === '127.0.0.1' || isPrivate(address);

/** Tunnels, bridges and virtual machines. What is behind them is not the Wi-Fi at home. */
const VIRTUAL = /^(?:utun|tun|tap|ppp|ipsec|wg|zt|tailscale|docker|br-|bridge|veth|virbr|vmnet|vboxnet|awdl|llw|ap\d|vEthernet)/i;

/** The private address of one network card, or null when it is none. A tunnel has no hardware address. */
export function addressOf(name: string, interfaces: Interfaces): string | null {
  if (VIRTUAL.test(name)) return null;
  const found = interfaces[name]?.find(({ family, internal, mac, netmask, address }) => family === 'IPv4' && !internal && mac !== '00:00:00:00:00:00' && netmask !== '255.255.255.255' && isPrivate(address));
  return found?.address ?? null;
}

/** "interface: en0" in what `route -n get default` says on a Mac. */
export const readMacRoute = (text: string): string | null => /^\s*interface:\s*(\S+)\s*$/m.exec(text)?.[1] ?? null;

/** The default route with the smallest metric in /proc/net/route. */
export function readLinuxRoute(text: string): string | null {
  const routes = text.split('\n').flatMap((line) => {
    const [name, target, , flags, , , metric, mask] = line.trim().split(/\s+/);
    return name && target === '00000000' && mask === '00000000' && Number.parseInt(flags!, 16) & 1 ? [{ name, metric: Number(metric) }] : [];
  });
  return routes.sort((a, b) => a.metric - b.metric)[0]?.name ?? null;
}

/** The address of the card with the default route, in what `route print` says on Windows in any language. */
export function readWindowsRoute(text: string): string | null {
  const routes = Array.from(text.matchAll(/^\s*0\.0\.0\.0\s+0\.0\.0\.0\s+\S+\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+)\s*$/gm), ([, address, metric]) => ({ address: address!, metric: Number(metric) }));
  return routes.sort((a, b) => a.metric - b.metric)[0]?.address ?? null;
}

const run = (file: string, args: string[]): Promise<string> => new Promise((resolve) => execFile(file, args, { timeout: 5000, windowsHide: true }, (_error, output) => resolve(String(output))));

async function defaultCard(interfaces: Interfaces): Promise<string | null> {
  if (process.platform === 'darwin') return readMacRoute(await run('/sbin/route', ['-n', 'get', 'default']));
  if (process.platform === 'win32') {
    const address = readWindowsRoute(await run(nodePath.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'route.exe'), ['print', '-4', '0.0.0.0']));
    return Object.keys(interfaces).find((name) => interfaces[name]!.some((one) => one.address === address)) ?? null;
  }
  return readLinuxRoute(await fs.readFile('/proc/net/route', 'utf8').catch(() => ''));
}

/** The address of this computer in the network it uses right now. Null without one, or while everything runs through a VPN. */
export async function findAddress(): Promise<string | null> {
  const interfaces = os.networkInterfaces();
  const card = await defaultCard(interfaces);
  return card === null ? null : addressOf(card, interfaces);
}
