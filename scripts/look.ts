/**
 * Takes a picture of one view:
 *   node scripts/look.ts /today
 *   node scripts/look.ts /company --theme light --size 1100x800 --vault demo --name company-light
 */
import { parseArgs } from 'node:util';
import { withApp, type VaultKind } from '../tests/helpers/browser.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    theme: { type: 'string', default: 'dark' },
    size: { type: 'string', default: '1440x900' },
    vault: { type: 'string', default: 'sample' },
    name: { type: 'string' },
    out: { type: 'string' },
    wait: { type: 'string', default: '900' },
    built: { type: 'boolean' },
  },
});
const path = positionals[0] ?? '/';
const [width = 1440, height = 900] = values.size.split('x').map(Number);

await withApp({ path, theme: values.theme as 'dark' | 'light', size: [width, height], vault: values.vault as VaultKind, out: values.out, built: values.built }, async ({ page, shot }) => {
  await page.waitForTimeout(Number(values.wait));
  console.log(await shot(values.name ?? (path.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'brain')));
});
process.exit(0);
