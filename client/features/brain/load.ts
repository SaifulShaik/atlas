import type { BrainDots } from './dots.ts';

export interface Brain {
  dots: BrainDots;
  /** Dots that make good places for notes. */
  spots: Uint16Array;
}

let brain: Promise<Brain> | null = null;

async function build(): Promise<Brain> {
  const [{ weaveDots }, { findSpots }] = await Promise.all([import('./dots.ts'), import('./place.ts')]);
  const dots = weaveDots();
  return { dots, spots: findSpots(dots) };
}

/** Makes the brain once, beside the page so that nothing stutters. Everyone gets the same one. */
export function loadBrain(): Promise<Brain> {
  brain ??= new Promise<Brain>((resolve, reject) => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Brain>) => {
      resolve(data);
      worker.terminate();
    };
    worker.onerror = () => {
      worker.terminate();
      reject(new Error('The worker did not start.'));
    };
  }).catch(build);
  return brain;
}
