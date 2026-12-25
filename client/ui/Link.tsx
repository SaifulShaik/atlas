import type { ComponentProps, MouseEvent } from 'react';
import type { NotePath } from '../../shared/types.ts';
import { titleOf } from '../../shared/paths.ts';
import { go, toHref, type Route } from '../app/router.ts';
import { openNote } from '../store/tabs.ts';
import { useUi } from '../store/ui.ts';

const plain = (event: MouseEvent): boolean => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/** A real link to a place in the app, so it can be copied, focused and opened in a new window. */
export function A({ to, onClick, ...rest }: Omit<ComponentProps<'a'>, 'href'> & { to: Route }) {
  return (
    <a
      href={toHref(to)}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || !plain(event)) return;
        event.preventDefault();
        useUi.setState({ drawerOpen: false });
        if (to.view === 'note') openNote(to.path, { line: to.line });
        else go(to);
      }}
      {...rest}
    />
  );
}

/** A link to a note. Cmd or Ctrl opens it in a new tab inside the app. */
export function NoteLink({ path, line, onClick, children, ...rest }: Omit<ComponentProps<'a'>, 'href'> & { path: NotePath; line?: number }) {
  return (
    <a
      href={toHref({ view: 'note', path, line })}
      data-note={path}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || event.button !== 0 || event.shiftKey || event.altKey) return;
        event.preventDefault();
        useUi.setState({ drawerOpen: false });
        openNote(path, { newTab: event.metaKey || event.ctrlKey, line });
      }}
      {...rest}
    >
      {children ?? titleOf(path)}
    </a>
  );
}
