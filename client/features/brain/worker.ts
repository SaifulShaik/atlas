import { weaveDots } from './dots.ts';
import { findSpots } from './place.ts';

const dots = weaveDots();
const spots = findSpots(dots);
postMessage({ dots, spots }, { transfer: [dots.positions.buffer, dots.normals.buffer, dots.rise.buffer, dots.regions.buffer, spots.buffer] });
