import type { BrainCanvasProps } from './types.ts';

/** The dotted brain. Load it with lazy(): it brings the 3D library with it. */
export default function BrainCanvas({ label, className }: BrainCanvasProps) {
  return <div role="img" aria-label={label} className={className} />;
}
