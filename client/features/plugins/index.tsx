import { Empty, Page } from '../../ui/index.ts';

/** A view that a plugin draws itself. */
export default function PluginView({ id }: { id: string }) {
  return (
    <Page title={id}>
      <Empty title="Nothing here yet" />
    </Page>
  );
}
