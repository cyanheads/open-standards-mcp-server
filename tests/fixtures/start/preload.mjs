/**
 * @fileoverview Runs in a server before its own code, in place of the network. One page is served: the list of CommonMark's versions. Each request is printed to stderr as `asks {address}`, with its `Authorization` behind it when it has one, and any other one is never answered.
 */

import { readFileSync } from 'node:fs';

const PAGES = new Map([['https://spec.commonmark.org/', '../commonmark/index.html']]);

globalThis.fetch = async (url, { headers, signal }) => {
  const authorization = new Headers(headers).get('authorization');
  process.stderr.write(`asks ${url}${authorization === null ? '' : ` ${authorization}`}\n`);
  const page = PAGES.get(String(url));
  if (page !== undefined) {
    const body = readFileSync(new URL(page, import.meta.url));
    return new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  return new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
};

// Node reads TypeScript, and leaves the names of the files it imports to a hook.
if (!process.versions.bun) {
  const { registerHooks } = await import('node:module');
  registerHooks({
    resolve: (name, context, next) =>
      next(
        name.startsWith('.') && !context.parentURL?.includes('/node_modules/')
          ? name.replace(/\.js$/, '.ts')
          : name,
        context,
      ),
  });
}
