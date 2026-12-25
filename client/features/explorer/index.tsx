import { AreaDot } from '../../ui/index.ts';
import { useAreas } from '../../store/vault.ts';

/** The tree of areas, folders and notes in the sidebar. */
export default function Explorer() {
  return (
    <ul>
      {useAreas().map((area) => (
        <li key={area.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '4px 10px' }}>
          <AreaDot id={area.id} /> {area.name}
        </li>
      ))}
    </ul>
  );
}
