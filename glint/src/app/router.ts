/** Tiny hash router: #/  ·  #/record  ·  #/edit/<projectId> */
import { useEffect, useState } from 'react';

export type Route = { name: 'home' } | { name: 'record' } | { name: 'edit'; id: string };

export function parseRoute(hash: string): Route {
  const h = hash.replace(/^#\/?/, '');
  const [head, arg] = h.split('/');
  if (head === 'record') return { name: 'record' };
  if (head === 'edit' && arg) return { name: 'edit', id: decodeURIComponent(arg) };
  return { name: 'home' };
}

export function routeToHash(r: Route): string {
  if (r.name === 'record') return '#/record';
  if (r.name === 'edit') return `#/edit/${encodeURIComponent(r.id)}`;
  return '#/';
}

export function navigate(r: Route, replace = false): void {
  const hash = routeToHash(r);
  if (replace) history.replaceState(null, '', hash);
  else history.pushState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute(location.hash));
  useEffect(() => {
    const on = () => setRoute(parseRoute(location.hash));
    window.addEventListener('hashchange', on);
    window.addEventListener('popstate', on);
    return () => {
      window.removeEventListener('hashchange', on);
      window.removeEventListener('popstate', on);
    };
  }, []);
  return route;
}
