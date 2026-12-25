import { titleOf } from '../../../shared/paths.ts';
import { Empty, Page } from '../../ui/index.ts';

/** Tabs, the editor and the side panel of the open note. */
export default function NotesView({ path }: { path: string; line?: number }) {
  return (
    <Page title={titleOf(path)}>
      <Empty title="Nothing here yet" />
    </Page>
  );
}
