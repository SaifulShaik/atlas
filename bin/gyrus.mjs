#!/usr/bin/env node
import { existsSync } from 'node:fs';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 18)) {
  console.error(`\n  Gyrus needs Node 22.18 or newer. You have ${process.versions.node}.\n  Get it at https://nodejs.org\n`);
  process.exit(1);
}

const built = new URL('../dist/server/main.js', import.meta.url);
const { cli } = await import(existsSync(built) ? built.href : new URL('../server/main.ts', import.meta.url).href);
cli().catch((error) => {
  console.error(`\n  ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
