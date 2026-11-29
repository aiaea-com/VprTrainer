import { useEffect, useState } from 'react';
import { CommonActions, StackRouter } from '@react-navigation/routers';
import { publication } from './publication.ts';

export const trainingRoot = '/workshops/ru-ru/grade4/russian/trainings';
export const programPath = (id: string) => {
  const index = publication.findIndex(test => test.id === id);
  return index < 0 ? undefined : `${trainingRoot}/${index + 1}`;
};
const intermediate = ['/', '/workshops', '/workshops/ru-ru', '/workshops/ru-ru/grade4',
  '/workshops/ru-ru/grade4/russian', trainingRoot];
export function workshopRoute(path: string): { grade: string; subject: string; testId?: string; missing: boolean } {
  const base = { grade: path.startsWith('/workshops/ru-ru/grade4') ? '4' : '',
    subject: path.startsWith('/workshops/ru-ru/grade4/russian') ? 'ru' : '' };
  if (intermediate.includes(path)) return { ...base, missing: false };
  const match = path.match(/^\/workshops\/ru-ru\/grade4\/russian\/trainings\/([1-8])$/);
  return { ...base, testId: match ? publication[Number(match[1]) - 1].id : undefined, missing: !match };
}
const router = StackRouter({ initialRouteName: 'Workshop' });
const options = { routeNames: ['Workshop'], routeParamList: { Workshop: undefined }, routeGetIdList: {} };
function readPath() {
  const legacy = new URLSearchParams(location.search).get('test');
  const canonical = legacy && programPath(legacy);
  if (canonical) history.replaceState(null, '', canonical);
  return location.pathname.replace(/\/$/, '') || '/';
}
/** React Navigation owns route actions/state; History owns the browser stack. No native views. */
export function useWorkshopNavigation() {
  const [state, setState] = useState(() => {
    const initial = router.getInitialState(options);
    return router.getRehydratedState(router.getStateForAction(initial, CommonActions.navigate('Workshop', { path: readPath() }), options) ?? initial, options);
  });
  const update = (path: string) => setState(current => router.getRehydratedState(router.getStateForAction(current,
    CommonActions.navigate('Workshop', { path }), options) ?? current, options));
  useEffect(() => {
    const pop = () => update(readPath()); window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);
  const params = state.routes[state.index].params as { path?: string } | undefined;
  return { path: params?.path ?? '/', navigate: (path: string) => {
    if (path === location.pathname && !location.search) return;
    history.pushState(null, '', path); update(path);
  } };
}
