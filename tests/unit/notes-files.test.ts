import { afterEach, expect, it } from 'vitest';
import { testServer, type TestServer } from '../helpers/server.ts';

let app: TestServer;
afterEach(() => app?.close());

it('finds a picture by its name alone, nearest first, only when a note asks for it', async () => {
  app = await testServer({ 'Sales/Acme.md': 'x', 'Product/Old/Shots/chart.svg': 'far', 'Files/logo.svg': 'files', 'Sales/logo.svg': 'near' });
  const get = async (address: string): Promise<string | number> => {
    const response = await fetch(`${app.url}/api/files/${address}`, { headers: { 'x-atlas': '1' } });
    return response.ok ? response.text() : response.status;
  };
  expect(await get('logo.svg?from=Sales%2FAcme.md')).toBe('near');
  expect(await get('logo.svg?from=Product%2FOther.md')).toBe('files');
  expect(await get('chart.svg?from=Sales%2FAcme.md')).toBe('far');
  expect(await get('Files/logo.svg?from=Sales%2FAcme.md')).toBe('files');
  expect(await get('logo.svg')).toBe(404);
  expect(await get('none.svg?from=Sales%2FAcme.md')).toBe(404);
  expect(await get('logo.svg?from=..%2F..%2Fx.md')).toBe(400);
});
