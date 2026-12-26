import { go, useRoute } from '../../app/router.ts';
import { useToday } from '../../lib/useToday.ts';
import { useLooseEnds } from '../../store/tidy.ts';
import { inboxNotes, useVault } from '../../store/vault.ts';
import { Page, Segments } from '../../ui/index.ts';
import { Loose } from './Loose.tsx';
import { Sort } from './Sort.tsx';

const withCount = (label: string, count: number | undefined): string => (count ? `${label} (${count})` : label);

/** Gives every loose thought a place, and shows what could be tidier. */
export default function TidyView() {
  const loose = useRoute(({ route }) => route.view === 'tidy' && route.part === 'loose-ends');
  const waiting = useVault((state) => inboxNotes(state).length);
  const ends = useLooseEnds(useToday())?.count;
  return (
    <Page
      title="Tidy up"
      wide={!loose}
      actions={
        <Segments
          label="What to tidy"
          value={loose ? 'loose' : 'inbox'}
          options={[
            { value: 'inbox', label: withCount('Inbox', waiting) },
            { value: 'loose', label: withCount('Loose ends', ends) },
          ]}
          onChange={(part) => go({ view: 'tidy', part: part === 'loose' ? 'loose-ends' : undefined })}
        />
      }
    >
      {loose ? <Loose /> : <Sort />}
    </Page>
  );
}
