import { lazy, type ComponentType } from 'react';

// Wraps React.lazy so a stale chunk 404 (typical after a deploy that
// replaced the build's hashed assets while the user's tab still holds
// the previous index.html) triggers exactly one hard reload to pick up
// the fresh chunk URLs. A sessionStorage flag guards against an infinite
// reload loop if the chunk is genuinely missing.
const RELOAD_FLAG = 'chunk-reload-attempted';

const factories: (() => Promise<unknown>)[] = [];

// Once the first page is up, fetches the other pages' chunks one at a time while the browser is idle, so opening a menu for the first
// time does not wait for a download with nothing on screen changing. Stops at the first failure: the click then loads it as usual.
// Off in dev, where every page would be compiled on each start.
function preloadPages() {
  const whenIdle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 200));
  const next = () => {
    const load = factories.shift();
    if (load) whenIdle(() => { load().then(next, () => {}); });
  };
  next();
}
let firstPage = import.meta.env.PROD;

function isChunkLoadError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'ChunkLoadError') return true;
  return /Loading chunk|Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i.test(
    err.message,
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
) {
  factories.push(factory);
  return lazy(async () => {
    try {
      const mod = await factory();
      sessionStorage.removeItem(RELOAD_FLAG);
      if (firstPage) { firstPage = false; preloadPages(); }
      return mod;
    } catch (err) {
      if (!isChunkLoadError(err)) throw err;
      if (sessionStorage.getItem(RELOAD_FLAG)) throw err;
      sessionStorage.setItem(RELOAD_FLAG, '1');
      window.location.reload();
      return new Promise<{ default: T }>(() => {});
    }
  });
}
