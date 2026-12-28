/** Where the service worker looks for these. It leaves this one alone when the app updates. */
const CACHE = 'bleachers-match';

/**
 * Puts whole pages on the phone, with every file they need, so they open with no signal. The
 * service worker only keeps pages that were loaded from an address, and a match is opened by
 * tapping its card. Replaces the pages kept before.
 *
 * Only for the built app: there a file's name changes with what's in it, so a kept one can't be
 * out of date.
 */
export async function keepPages(paths: string[]): Promise<boolean> {
  if (process.env.NODE_ENV !== 'production' || !('caches' in window)) return false;
  const cache = await caches.open(CACHE);

  const pages = await Promise.all(
    paths.map(async (path) => {
      const res = await fetch(path, { cache: 'reload' });
      if (!res.ok) throw new Error(`${path} answered ${res.status}`);
      return { path, res, html: await res.clone().text() };
    }),
  );

  const files = new Set<string>();
  const add = (url: string) => files.add(new URL(url, location.origin).href);
  for (const { html } of pages) {
    for (const [url] of html.matchAll(/\/_next\/static\/[^"'\\\s)]+/g)) add(url);
  }
  // What pages ask for by themselves once they're running, fonts among them.
  for (const { name } of performance.getEntriesByType('resource')) {
    if (name.startsWith(`${location.origin}/_next/static/`)) add(name);
  }

  // The files first, so a page is never here without them.
  await Promise.all(
    [...files].map(async (url) => {
      if (!(await cache.match(url))) await cache.add(url);
    }),
  );
  await Promise.all(pages.map(({ path, res }) => cache.put(path, res)));

  for (const { path } of pages) add(path);
  for (const request of await cache.keys()) {
    if (!files.has(request.url)) await cache.delete(request);
  }
  return true;
}

export async function forgetPages(): Promise<void> {
  if ('caches' in window) await caches.delete(CACHE);
}
