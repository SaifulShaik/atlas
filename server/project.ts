import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = nodePath.dirname(fileURLToPath(import.meta.url));

/** The project folder, both from source (server/) and from the build (dist/server/). */
export const PROJECT = nodePath.basename(nodePath.dirname(HERE)) === 'dist' ? nodePath.join(HERE, '../..') : nodePath.join(HERE, '..');
