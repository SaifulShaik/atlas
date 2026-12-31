import { lazy, type ReactNode } from 'react';
import { ON_PHONE, ONLY_ON_COMPUTER } from '../lib/phone.ts';
import { Empty } from '../ui/index.ts';
import type { Route } from './router.ts';

const Ask = lazy(() => import('../features/ask/index.tsx'));
const Brain = lazy(() => import('../features/brain/index.tsx'));
const Calendar = lazy(() => import('../features/calendar/index.tsx'));
const Company = lazy(() => import('../features/company/index.tsx'));
const Defects = lazy(() => import('../features/defects/index.tsx'));
const Fitness = lazy(() => import('../features/fitness/index.tsx'));
const Money = lazy(() => import('../features/money/index.tsx'));
const Notes = lazy(() => import('../features/notes/index.tsx'));
const Plugin = lazy(() => import('../features/plugins/index.tsx'));
const Review = lazy(() => import('../features/review/index.tsx'));
const Search = lazy(() => import('../features/search/index.tsx'));
const Settings = lazy(() => import('../features/settings/index.tsx'));
const Skills = lazy(() => import('../features/skills/index.tsx'));
const Start = lazy(() => import('../features/start/index.tsx'));
const Subscriptions = lazy(() => import('../features/subscriptions/index.tsx'));
const Tidy = lazy(() => import('../features/tidy/index.tsx'));
const Today = lazy(() => import('../features/today/index.tsx'));

/** Views read extra parts of the address, such as the chosen area, with useRoute(). */
export function renderView(route: Route): ReactNode {
  if (ON_PHONE && ONLY_ON_COMPUTER.has(route.view)) return <Empty title="This works only on your computer">Open Atlas there to do this.</Empty>;
  switch (route.view) {
    case 'brain':
      return <Brain />;
    case 'company':
      return <Company />;
    case 'note':
      return <Notes path={route.path} line={route.line} />;
    case 'today':
      return <Today />;
    case 'calendar':
      return <Calendar />;
    case 'tidy':
      return <Tidy />;
    case 'defects':
      return <Defects />;
    case 'subscriptions':
      return <Subscriptions />;
    case 'money':
      return <Money />;
    case 'start':
      return <Start />;
    case 'fitness':
      return <Fitness />;
    case 'ask':
      return <Ask />;
    case 'skills':
      return <Skills />;
    case 'review':
      return <Review />;
    case 'search':
      return <Search />;
    case 'settings':
      return <Settings />;
    case 'plugin':
      return <Plugin id={route.id} />;
  }
}
