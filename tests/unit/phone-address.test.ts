import { describe, expect, it } from 'vitest';
import { addressOf, isPrivate, mayListen, readLinuxRoute, readMacRoute, readWindowsRoute } from '../../server/phone/address.ts';

const card = (address: string, more: object = {}) => ({ address, family: 'IPv4' as const, internal: false, mac: '02:00:00:00:00:01', netmask: '255.255.255.0', cidr: null, ...more });

describe('where Atlas may listen for a phone', () => {
  it.each(['10.0.0.5', '172.16.0.1', '172.31.255.254', '192.168.1.20'])('%s is private', (address) => {
    expect(isPrivate(address)).toBe(true);
    expect(mayListen(address)).toBe(true);
  });

  it.each(['0.0.0.0', '::', '::1', '', '8.8.8.8', '172.15.0.1', '172.32.0.1', '192.169.1.1', '100.64.0.1', '169.254.1.1', '224.0.0.1', '255.255.255.255', '127.0.0.2', '10.0.0', '10.0.0.0.1', '10.0.0.256', '010.0.0.1', '10.0.0.5 ', 'localhost', '192.168.1.1.example.com'])('%j is refused', (address) => {
    expect(mayListen(address)).toBe(false);
  });
});

describe('which network card counts', () => {
  it('takes the private address of a real one', () => {
    expect(addressOf('en0', { en0: [{ ...card('fe80::1'), family: 'IPv6', scopeid: 1 } as never, card('192.168.1.20')] })).toBe('192.168.1.20');
  });

  it('takes no tunnel, no bridge and no public address', () => {
    expect(addressOf('utun4', { utun4: [card('10.8.0.2')] })).toBeNull();
    expect(addressOf('docker0', { docker0: [card('172.17.0.1')] })).toBeNull();
    expect(addressOf('en0', { en0: [card('10.8.0.2', { mac: '00:00:00:00:00:00' })] })).toBeNull();
    expect(addressOf('en0', { en0: [card('10.8.0.2', { netmask: '255.255.255.255' })] })).toBeNull();
    expect(addressOf('en0', { en0: [card('8.8.8.8')] })).toBeNull();
    expect(addressOf('en0', {})).toBeNull();
  });

  it('finds the card of the default route on each system', () => {
    expect(readMacRoute('   route to: default\n    gateway: 192.168.1.1\n  interface: en0\n      flags: <UP>')).toBe('en0');
    expect(readMacRoute('route: writing to routing socket: not in table')).toBeNull();
    const linux = 'Iface\tDestination\tGateway\tFlags\tRefCnt\tUse\tMetric\tMask\tMTU\nwlan0\t00000000\t0101A8C0\t0003\t0\t0\t600\t00000000\t0\neth0\t00000000\t0101A8C0\t0003\t0\t0\t100\t00000000\t0\neth0\t0001A8C0\t00000000\t0001\t0\t0\t100\t00FFFFFF\t0\n';
    expect(readLinuxRoute(linux)).toBe('eth0');
    expect(readLinuxRoute('')).toBeNull();
    const windows = 'IPv4-Routentabelle\n===\nAktive Routen:\n     Netzwerkziel    Netzwerkmaske          Gateway    Schnittstelle Metrik\n          0.0.0.0          0.0.0.0      192.168.1.1     192.168.1.20     35\n          0.0.0.0          0.0.0.0         10.0.0.1        10.0.0.7     50\n';
    expect(readWindowsRoute(windows)).toBe('192.168.1.20');
    expect(readWindowsRoute('nothing')).toBeNull();
  });
});
