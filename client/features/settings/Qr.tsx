import { useMemo } from 'react';
import { qrCode } from '../../../shared/qr.ts';
import css from './phone.module.css';

/** Always dark on white, in both themes: not every camera reads it the other way round. */
export function Qr({ text, label }: { text: string; label: string }) {
  const { size, squares } = useMemo(() => {
    const grid = qrCode(text);
    return { size: grid.length + 8, squares: grid.flatMap((row, y) => row.flatMap((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : []))).join('') };
  }, [text]);
  return (
    <svg className={css.qr} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <path d={`M0 0h${size}v${size}h-${size}z`} fill="#fff" />
      <path d={squares} fill="#000" />
    </svg>
  );
}
