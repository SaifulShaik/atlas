import { useLayoutEffect } from 'react';
import { useRoute, type Route } from '../../app/router.ts';
import type { Session } from './session.ts';

let last: { route: Route; session: Session } | null = null;

/** Goes to the line in the address, once for every time someone follows a link to it. */
export function useJump(session: Session, jump: (line: number) => void): void {
  const route = useRoute((state) => state.route);
  useLayoutEffect(() => {
    if (route === last?.route || route.view !== 'note' || route.path !== session.path) return;
    // A new name changes the address too. That is no reason to move.
    const renamed = last?.session === session && last.route.view === 'note' && last.route.path !== route.path;
    last = { route, session };
    if (route.line && !renamed) jump(route.line);
  }, [route, session]);
}
