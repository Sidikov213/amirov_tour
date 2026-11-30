/** Tiny hash router: #/  ·  #/record  ·  #/edit/<projectId> */
import { useEffect, useState } from 'react';

export type Route = { name: 'home' } | { name: 'record' } | { name: 'edit'; id: string };

/** decodeURIComponent that never throws: a truncated or garbled link keeps its raw text. */
function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export function parseRoute(hash: string): Route {
  const h = hash.replace(/^#\/?/, '');
  const [head, arg] = h.split('/');
  if (head === 'record') return { name: 'record' };
  if (head === 'edit' && arg) return { name: 'edit', id: safeDecode(arg) };
  return { name: 'home' };
}

export function routeToHash(r: Route): string {
  if (r.name === 'record') return '#/record';
  if (r.name === 'edit') return `#/edit/${encodeURIComponent(r.id)}`;
  return '#/';
}

const sameRoute = (a: Route, b: Route): boolean => routeToHash(a) === routeToHash(b);

/**
 * Asked before the route changes (in-app navigation and the browser's Back/Forward). Return false to
 * stay, e.g. after a confirm() about edits that could not be saved.
 */
export type LeaveGuard = (from: Route, to: Route) => boolean;

let leaveGuard: LeaveGuard | null = null;
/** The route the app currently shows (kept by useRoute). */
let shown: Route = typeof location !== 'undefined' ? parseRoute(location.hash) : { name: 'home' };
/** Set while navigate() dispatches its own hashchange (the guard already ran). */
let navigating = false;
/**
 * In-memory route used when the host refuses or rewrites URL changes (e.g. a sandboxed iframe such as a
 * claude.ai Artifact, which only keeps plain "#name" hashes). Cleared as soon as the real URL changes again.
 */
let memoryHash: string | null = null;

function currentHash(): string {
  return memoryHash ?? (typeof location !== 'undefined' ? location.hash : '');
}

function writeHash(hash: string, replace: boolean): void {
  try {
    if (replace) history.replaceState(null, '', hash);
    else history.pushState(null, '', hash);
  } catch {
    /* history API blocked (sandboxed frame) */
  }
  memoryHash = location.hash === hash ? null : hash;
}

/** Install the leave guard (one at a time). Returns a function that removes it. */
export function setLeaveGuard(guard: LeaveGuard): () => void {
  leaveGuard = guard;
  return () => {
    if (leaveGuard === guard) leaveGuard = null;
  };
}

function mayLeave(to: Route): boolean {
  if (!leaveGuard || sameRoute(shown, to)) return true;
  try {
    return leaveGuard(shown, to);
  } catch (e) {
    console.error('Glint: leave guard failed', e);
    return true;
  }
}

export function navigate(r: Route, replace = false): void {
  if (!mayLeave(r)) return;
  writeHash(routeToHash(r), replace);
  navigating = true;
  try {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } finally {
    navigating = false;
  }
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => (shown = parseRoute(currentHash())));
  useEffect(() => {
    const on = (e: Event) => {
      // A real Back/Forward or typed URL wins over the in-memory fallback.
      if (!navigating && e.type === 'popstate') memoryHash = null;
      const next = parseRoute(currentHash());
      if (sameRoute(next, shown)) return; // popstate + hashchange both fire for one Back
      if (!navigating && !mayLeave(next)) {
        // Back/Forward or a typed URL: put the current screen's URL back (one new entry, nothing lost).
        writeHash(routeToHash(shown), false);
        return;
      }
      shown = next;
      setRoute(next);
    };
    window.addEventListener('hashchange', on);
    window.addEventListener('popstate', on);
    return () => {
      window.removeEventListener('hashchange', on);
      window.removeEventListener('popstate', on);
    };
  }, []);
  return route;
}
