// The page's own build, and whether a newer one is out (MI-161). A deploy replaces the page's
// chunks, whose names are hashes: a page opened before it asks for one that is no longer there,
// and its import fails. The build writes its id into the page (__BUILD__, vite.config.mjs) and
// into /version.json beside it; the page reads that file again when it comes back to the
// foreground, and now and then while it is seen, and says so when it differs. It never reloads by
// itself: what the user is typing stays.
import { useSyncExternalStore } from 'react';

/** This page's build: '' where Vite does not build it (its dev server, the tests). */
// eslint-disable-next-line no-undef
export const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : '';

/** How often a page that is seen reads /version.json, at most. */
const EVERY_MS = 10 * 60 * 1000;
const AT_MOST_MS = 60 * 1000;

let newer = false;
let asked = 0;
const heard = new Set();
const tell = () => heard.forEach((f) => f());

/** A newer version is out: every page that listens says so. */
export function markNewVersion() {
  if (newer) return;
  newer = true;
  tell();
}

/** Whether a newer version is out, for a component. */
export const useNewVersion = () =>
  useSyncExternalStore(
    (f) => {
      heard.add(f);
      return () => heard.delete(f);
    },
    () => newer,
  );

/**
 * Whether an error is a chunk of the page that did not load: the import of a module that is no
 * longer there, as each browser says it, or Vite's preload of one.
 */
export function isChunkError(err) {
  const text = `${err?.name ?? ''} ${err?.message ?? err ?? ''}`;
  return /dynamically imported module|Importing a module script failed|Unable to preload|ChunkLoadError|Loading chunk|Failed to load module script/i.test(text);
}

/**
 * Reads /version.json and compares it with this page's build. A page with no build (the dev
 * server), a file that is not there or not JSON, or no network: nothing to say.
 */
export async function checkVersion({ force = false } = {}) {
  if (newer || (!BUILD && !force)) return newer;
  const now = Date.now();
  if (!force && now - asked < AT_MOST_MS) return newer;
  asked = now;
  try {
    const res = await fetch('/version.json', { cache: 'no-store' });
    if (!res.ok) return newer;
    const { build } = await res.json();
    if (typeof build === 'string' && build && build !== BUILD) markNewVersion();
  } catch {
    // Offline, or no such file: the next look will tell.
  }
  return newer;
}

/** Follows the version while the page is open: on focus, on coming back into sight, and now and then. */
export function followVersion() {
  if (typeof window === 'undefined') return () => {};
  const look = () => {
    if (document.visibilityState !== 'hidden') checkVersion();
  };
  // A chunk that Vite could not preload, or an import that failed where nothing caught it.
  const preload = () => markNewVersion();
  const rejected = (e) => isChunkError(e.reason) && markNewVersion();
  document.addEventListener('visibilitychange', look);
  window.addEventListener('focus', look);
  window.addEventListener('vite:preloadError', preload);
  window.addEventListener('unhandledrejection', rejected);
  const timer = setInterval(look, EVERY_MS);
  // Under Node (the tests) the timer keeps no process alive.
  timer?.unref?.();
  return () => {
    document.removeEventListener('visibilitychange', look);
    window.removeEventListener('focus', look);
    window.removeEventListener('vite:preloadError', preload);
    window.removeEventListener('unhandledrejection', rejected);
    clearInterval(timer);
  };
}

/** For the tests: as a page that has just opened. */
export function resetVersion() {
  newer = false;
  asked = 0;
  tell();
}
