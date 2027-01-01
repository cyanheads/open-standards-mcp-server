/**
 * @fileoverview Share validated release pages between files in one repository, never their document URLs.
 * @module src/services/sources/opentelemetry/release-pages
 */
import { SharedLoads, SYSTEM_CLOCK, sourceIo } from '../../catalog/shared-loads.js';
import { broken } from '../shared/broken.js';
import { type ReleasesPage, readReleases } from '../shared/github-documents.js';
import type { HostClient, SourceIo } from '../source-adapter.js';

const KEEP_MS = 5 * 60_000;
interface History {
  loads: SharedLoads<ReleasesPage>;
  pages: Map<number, { until: number; page: ReleasesPage }>;
}

const servers = new WeakMap<HostClient, Map<string, History>>();
function historyOf(io: SourceIo, repo: string) {
  let repositories = servers.get(io.http);
  if (!repositories) {
    repositories = new Map();
    servers.set(io.http, repositories);
  }
  let history = repositories.get(repo);
  if (!history) {
    history = { pages: new Map(), loads: new SharedLoads(SYSTEM_CLOCK) };
    repositories.set(repo, history);
  }
  return history;
}

/** Discovery always checks the head independently. A changed first page can shift every subsequent page. */
export function seedReleases(repo: string, page: ReleasesPage, io: SourceIo): void {
  const history = historyOf(io, repo);
  const previous = history.pages.get(1)?.page;
  if (
    previous?.rawCount !== page.rawCount ||
    previous.releases.some(({ tag }, i) => tag !== page.releases[i]?.tag) ||
    previous.releases.length !== page.releases.length
  ) {
    history.pages = new Map();
    history.loads = new SharedLoads(SYSTEM_CLOCK);
  }
  history.pages.set(1, { page, until: Date.now() + KEEP_MS });
}

/** Each waiter keeps its own cancellation and deadline. Discard traversals spanning a change of head. */
export async function* releasePages(repo: string, io: SourceIo) {
  const history = historyOf(io, repo);
  let pages = history.pages;
  for (let number = 1; ; number++) {
    io.signal.throwIfAborted();
    if (Date.now() >= io.deadlineAt)
      throw new DOMException('The release read timed out.', 'TimeoutError');
    if (pages !== history.pages)
      throw broken(
        `https://github.com/${repo}/releases`,
        'The release list changed during this read. Try again.',
      );
    const cached = pages.get(number);
    if (cached && cached.until > Date.now()) {
      yield cached.page;
      continue;
    }
    const answer = await history.loads.join(
      String(number),
      io,
      { name: `Releases of ${repo}`, limitMs: 120_000, goesOnAlone: false },
      async (scope) => {
        const page = await readReleases(repo, sourceIo(scope, io.http), number);
        scope.signal.throwIfAborted();
        if (pages === history.pages) {
          if (number === 1) seedReleases(repo, page, io);
          else pages.set(number, { page, until: Date.now() + KEEP_MS });
        }
        return page;
      },
    );
    if (answer.state === 'late')
      throw new DOMException('The release read timed out.', 'TimeoutError');
    if (number === 1) pages = history.pages;
    if (pages !== history.pages || (number === 1 && pages.get(1)?.page !== answer.value))
      throw broken(
        `https://github.com/${repo}/releases`,
        'The release list changed during this read. Try again.',
      );
    yield answer.value;
  }
}
