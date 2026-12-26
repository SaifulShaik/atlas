// Runs Atlas for the Mac app. The app holds the other end of stdin, so when it quits or crashes, Atlas stops too.
import { cli } from './dist/server/main.js';

process.stdin.resume();
process.stdin.on('end', () => {
  process.emit('SIGTERM');
  setTimeout(() => process.exit(0), 3000).unref();
});

cli(['--no-open']).catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
