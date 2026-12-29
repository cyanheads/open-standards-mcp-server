/**
 * @fileoverview The source for OpenTelemetry: the core specification documents from `open-telemetry/opentelemetry-specification` and OTLP from `open-telemetry/opentelemetry-proto`, each at its latest release tag with older release tags loaded on demand.
 * @module src/services/sources/opentelemetry
 */

import type {
  CatalogEntry,
  DocumentVersion,
  KeywordConvention,
  ParsedDocument,
  ParsedSection,
  SourceStamp,
} from '../../domain/model.js';
import { compareVersions, isAfterUpTo, isLaterVersion } from '../../domain/reference/versions.js';
import { nameKey } from '../../domain/text.js';
import { broken } from './shared/broken.js';
import { documentNotices, keywordConvention } from './shared/document-notices.js';
import {
  blobUrl,
  fileAt,
  type GitHubFile,
  rawUrl,
  readFile,
  repositoryFiles,
  requireFile,
} from './shared/github.js';
import { listStamp, printedText, type Release, readReleases } from './shared/github-documents.js';
import { markdownBlocks, readMarkdown } from './shared/markdown-reader.js';
import type {
  ListedEntry,
  ListLoad,
  ReadRequest,
  ReadResult,
  SourceAdapter,
  SourceIo,
  StatedChange,
} from './source-adapter.js';

const SPEC_REPO = 'open-telemetry/opentelemetry-specification';
const PROTO_REPO = 'open-telemetry/opentelemetry-proto';
const SPEC_README_PATH = 'specification/README.md';
const OTLP_PATH = 'docs/specification.md';
/** Specification files expected after skipping redirect stubs and empty directory shells. */
const LEAST_SPEC_DOCUMENTS = 10;
/** Page size requested from GitHub's releases endpoint. */
const RELEASES_PER_PAGE = 100;
/** Upper bound on on-demand release pagination in `versions()` and `statedChanges()`. */
const MAX_RELEASE_PAGES = 3;
/** Matches `HostQueue`'s open-request limit so a cold list load does not flood the shared queue. */
const LIST_CONCURRENCY = 4;

/** `1.64.0` of `v1.64.0`, `0.3` of `0.3`, and undefined for pre-release candidates. */
const versionOf = (tag: string) => /^v?(\d+(?:\.\d+)+)$/.exec(tag)?.[1];

interface VersionedRelease extends Release {
  version: string;
}

/** Releases with numeric tags, highest version first. */
const versionedReleases = (releases: readonly Release[]): VersionedRelease[] =>
  releases
    .flatMap((release) => {
      const version = versionOf(release.tag);
      return version === undefined ? [] : [{ ...release, version }];
    })
    .toSorted((a, b) => compareVersions(b.version, a.version) ?? 0);

/**
 * Fetches releases on demand, paginating past page 1 only when page 1 is full and `stopAt` has not been satisfied. Never called by `loadList()`.
 */
async function allReleases(
  repo: string,
  io: SourceIo,
  stopAt?: (page: readonly Release[]) => boolean,
): Promise<VersionedRelease[]> {
  const seen = new Map<string, Release>();
  for (let page = 1; page <= MAX_RELEASE_PAGES; page++) {
    const { rawCount, releases } = await readReleases(repo, io, page);
    for (const release of releases) {
      if (!seen.has(release.tag)) seen.set(release.tag, release);
    }
    if (rawCount < RELEASES_PER_PAGE || stopAt?.(releases)) break;
  }
  return versionedReleases([...seen.values()]);
}

/** Whether a Markdown file opens with a Hugo front-matter HTML comment declaring a `redirect:`. */
export function isRedirectStub(text: string): boolean {
  const plain = text.replace(/^\uFEFF/, '');
  let at = 0;
  while (at < plain.length) {
    while (at < plain.length && /\s/.test(plain[at] ?? '')) at++;
    if (!plain.startsWith('<!--', at)) return false;
    const end = plain.indexOf('-->', at + 4);
    if (end === -1) return false;
    const comment = plain.slice(at + 4, end);
    if (/^[ \t]*redirect:[ \t]*\S/m.test(comment)) return true;
    at = end + 3;
  }
  return false;
}

/**
 * The document-level status from the front section (`role === 'front'`), leaving section-level status lines untouched.
 *
 * Returns `'Not stated'` when the front section has no `Status:` line or leaves it empty (as OTLP does before its per-signal bullet list). An unrecognised explicit status word is returned verbatim so currency is never guessed.
 */
export function statusIn(sections: readonly ParsedSection[]): string {
  const [front] = sections;
  if (front?.role !== 'front') return 'Not stated';
  const line = front.blocks.find(({ text }) => /^Status\s*:/i.test(text));
  if (!line) return 'Not stated';
  const rest =
    line.text
      .replace(/^Status\s*:\s*/i, '')
      .split('\n', 1)[0]
      ?.trim() ?? '';
  if (rest === '') return 'Not stated';
  // An undefined Markdown reference link like `[Stable][]` stays literal in `readMarkdown()`'s text.
  const unwrapped = rest.replace(/^\[([^\]]+)\]\[[^\]]*\]/, '$1').trim();
  const term = unwrapped.split(/[,.]|\s+except\b/i, 1)[0]?.trim() ?? '';
  return term === '' ? 'Not stated' : term;
}

const relativeSpecPath = (path: string) =>
  path
    .replace(/^specification\//, '')
    .replace(/\.md$/i, '')
    .replace(/(?:^|\/)README$/i, '');

/** `OTEL` for `specification/README.md`, `OTEL-COMMON` for `specification/common/README.md`, `OTEL-TRACE-SDK-EXPORTERS-STDOUT` for `specification/trace/sdk_exporters/stdout.md`. */
export function specEntryId(path: string): string {
  const trimmed = relativeSpecPath(path);
  return trimmed === '' ? 'OTEL' : `OTEL-${trimmed.replace(/[/_]/g, '-').toUpperCase()}`;
}

/** Space-separated words from the path under `specification/`, dropping trailing `/README`. */
function pathWordsOf(path: string): string {
  return relativeSpecPath(path)
    .replace(/[/_-]+/g, ' ')
    .trim();
}

/** Top-level directory under `specification/` for nested files, such as `trace` or `metrics`. */
function groupOf(path: string): string | undefined {
  const parts = path.split('/');
  return parts.length >= 3 ? parts[1] : undefined;
}

const capitalise = (word: string) =>
  word === '' ? word : `${word.charAt(0).toUpperCase()}${word.slice(1)}`;

/** Runs `work` over `items` with at most `limit` in flight, preserving order. Aborts and settles sibling workers on the first error. */
async function mapBounded<T, R>(
  items: readonly T[],
  limit: number,
  signal: AbortSignal,
  work: (item: T, batchSignal: AbortSignal) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  const stop = new AbortController();
  const batchSignal = AbortSignal.any([signal, stop.signal]);
  let next = 0;
  let firstError: unknown;
  let failed = false;
  const worker = async () => {
    while (!failed) {
      batchSignal.throwIfAborted();
      const index = next++;
      const item = items[index];
      if (item === undefined) return;
      try {
        results[index] = await work(item, batchSignal);
      } catch (error) {
        if (!failed) {
          failed = true;
          firstError = error;
          stop.abort(error);
        }
        return;
      }
    }
  };
  await Promise.allSettled(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (failed) throw firstError;
  signal.throwIfAborted();
  return results;
}

interface ScannedSpec {
  file: GitHubFile;
  heading: string;
  id: string;
  path: string;
  status: string;
}

/** The list `opentelemetry`. Two API requests on an unchanged refresh, and one tree API request plus the raw Markdown files when either latest release tag has changed. */
async function loadDocuments(have: SourceStamp | undefined, io: SourceIo): Promise<ListLoad> {
  const [spec, proto] = await Promise.all([
    readReleases(SPEC_REPO, io),
    readReleases(PROTO_REPO, io),
  ]);
  const [latestSpec] = versionedReleases(spec.releases);
  const [latestProto] = versionedReleases(proto.releases);
  if (!latestSpec) {
    throw broken(
      `https://github.com/${SPEC_REPO}/releases`,
      `GitHub lists no releases of ${SPEC_REPO}.`,
    );
  }
  if (!latestProto) {
    throw broken(
      `https://github.com/${PROTO_REPO}/releases`,
      `GitHub lists no releases of ${PROTO_REPO}.`,
    );
  }
  const earliest = Math.min(Date.parse(spec.stamp.readAt), Date.parse(proto.stamp.readAt));
  const stamp = listStamp(
    [latestSpec.tag, latestSpec.published, latestProto.tag, latestProto.published],
    new Date(earliest).toISOString(),
  );
  if (have?.etag === stamp.etag) return { state: 'unchanged', stamp };

  const { paths } = await repositoryFiles({ repo: SPEC_REPO, ref: latestSpec.tag }, io);
  const mdPaths = paths
    .filter((path) => path.startsWith('specification/') && /\.md$/i.test(path))
    .toSorted();
  if (!mdPaths.includes(SPEC_README_PATH)) {
    throw broken(
      `https://github.com/${SPEC_REPO}/tree/${encodeURI(latestSpec.tag)}/specification`,
      `${SPEC_REPO} at ${latestSpec.tag} has no ${SPEC_README_PATH}.`,
    );
  }

  const otlpFile: GitHubFile = { repo: PROTO_REPO, ref: latestProto.tag, path: OTLP_PATH };
  const scanned = await mapBounded(
    [...mdPaths, OTLP_PATH],
    LIST_CONCURRENCY,
    io.signal,
    async (path, batchSignal): Promise<ScannedSpec | undefined> => {
      const isOtlp = path === OTLP_PATH;
      const file: GitHubFile = isOtlp ? otlpFile : { repo: SPEC_REPO, ref: latestSpec.tag, path };
      const { text } = await requireFile(file, { ...io, signal: batchSignal });
      if (!isOtlp && isRedirectStub(text)) return undefined;
      const sections = readMarkdown([{ text, isMdx: false, url: blobUrl(file) }], 'github');
      if (!sections.some(({ blocks }) => blocks.length > 0)) return undefined;
      const heading = sections[0]?.heading;
      if (!heading) {
        throw broken(rawUrl(file), `The OpenTelemetry file ${path} has no title.`);
      }
      return {
        file,
        heading,
        id: isOtlp ? 'OTLP' : specEntryId(path),
        path,
        status: statusIn(sections),
      };
    },
  );

  const otlp = scanned.pop();
  if (!otlp) {
    throw broken(rawUrl(otlpFile), `The OTLP specification at ${latestProto.tag} has no text.`);
  }
  const specDocs = scanned.filter((doc): doc is ScannedSpec => doc !== undefined);
  if (specDocs.length < LEAST_SPEC_DOCUMENTS) {
    throw broken(
      `https://github.com/${SPEC_REPO}/tree/${encodeURI(latestSpec.tag)}/specification`,
      `Only ${specDocs.length} specification documents were found in ${SPEC_REPO} at ${latestSpec.tag}.`,
    );
  }

  const seenIds = new Set<string>(['OTLP']);
  const headingCounts = new Map<string, number>();
  for (const doc of specDocs) {
    if (seenIds.has(doc.id)) {
      throw broken(
        rawUrl(doc.file),
        `Two OpenTelemetry specification files share the id ${doc.id}.`,
      );
    }
    seenIds.add(doc.id);
    const key = doc.heading.toLowerCase();
    headingCounts.set(key, (headingCounts.get(key) ?? 0) + 1);
  }

  const specEntries = specDocs.map(({ file, heading, id, path, status }): ListedEntry => {
    const group = groupOf(path);
    const isDuplicateHeading = (headingCounts.get(heading.toLowerCase()) ?? 0) > 1;
    const baseTitle =
      isDuplicateHeading && group !== undefined ? `${capitalise(group)} ${heading}` : heading;
    const title = /\bopentelemetry\b/i.test(baseTitle) ? baseTitle : `OpenTelemetry ${baseTitle}`;
    const words = pathWordsOf(path);
    const pathAlias = words === '' ? undefined : `OpenTelemetry ${words}`;
    const knownKeys = new Set([nameKey(id), nameKey(title)]);
    const aliases =
      pathAlias !== undefined && !knownKeys.has(nameKey(pathAlias)) ? [pathAlias] : [];
    return {
      id,
      body: 'opentelemetry',
      title,
      aliases,
      status,
      version: latestSpec.version,
      published: latestSpec.published,
      indexable: true,
      url: blobUrl(file),
      textUrl: rawUrl(file),
      ...(group !== undefined && { group }),
    };
  });

  const otlpEntry: ListedEntry = {
    id: 'OTLP',
    body: 'opentelemetry',
    title: otlp.heading,
    aliases: ['OTLP Specification'],
    status: otlp.status,
    version: latestProto.version,
    published: latestProto.published,
    indexable: true,
    url: blobUrl(otlpFile),
    textUrl: rawUrl(otlpFile),
  };

  return { state: 'loaded', stamp, entries: [...specEntries, otlpEntry] };
}

/** Reads `specification/README.md` at `ref` and extracts OpenTelemetry's uppercase-only BCP 14 convention. */
async function specConvention(ref: string, io: SourceIo): Promise<KeywordConvention | undefined> {
  const file: GitHubFile = { repo: SPEC_REPO, ref, path: SPEC_README_PATH };
  const answer = await readFile(file, io);
  if (answer.state !== 'ok') return undefined;
  const sections = readMarkdown(
    [{ text: answer.body, isMdx: false, url: blobUrl(file) }],
    'github',
  );
  return keywordConvention(sections);
}

/** Reads one OpenTelemetry specification document or OTLP at its latest or requested release tag. */
async function read({ entry, have, version }: ReadRequest, io: SourceIo): Promise<ReadResult> {
  const listed = fileAt(entry.textUrl ?? '');
  if (!listed) return { state: 'unreadable', why: 'no_text' };
  const listedVersion = entry.version ?? listed.ref.replace(/^v(?=\d)/i, '');
  const requested = version?.version.replace(/^v(?=\d)/i, '') ?? listedVersion;
  const isListed = requested === listedVersion;
  // Release tags are fixed.
  if (have && isListed) return { state: 'unchanged' };

  let target: GitHubFile;
  let fallbackRef: string | undefined;
  if (isListed) {
    target = listed;
  } else {
    const fromVersion = version?.textUrl ? fileAt(version.textUrl) : undefined;
    if (fromVersion && fromVersion.repo === listed.repo && fromVersion.path === listed.path) {
      target = fromVersion;
    } else if (/^\d+(?:\.\d+)+$/.test(requested)) {
      target = { ...listed, ref: `v${requested}` };
      // Early specification releases (`0.1`, `0.2`, `0.3`) omit the leading `v`.
      if (/^\d+\.\d+$/.test(requested)) fallbackRef = requested;
    } else {
      return { state: 'no_such_version' };
    }
  }

  let answer = await readFile(target, io);
  if (answer.state === 'status' && fallbackRef !== undefined) {
    target = { ...listed, ref: fallbackRef };
    answer = await readFile(target, io);
  }
  if (answer.state === 'status') {
    return isListed ? { state: 'unreadable', why: 'broken_link' } : { state: 'no_such_version' };
  }
  if (answer.state === 'too_large') return { state: 'unreadable', why: 'too_large' };
  if (answer.state !== 'ok') return { state: 'unchanged' };

  const sections = readMarkdown(
    [{ text: answer.body, isMdx: false, url: blobUrl(target) }],
    'github',
  );
  const notices = documentNotices(sections);
  const isSpecReadme = target.repo === SPEC_REPO && target.path === SPEC_README_PATH;
  // Non-404 errors reading the shared README propagate fail-closed so a transient outage never caches a document without its uppercase BCP 14 convention.
  const convention =
    notices.convention ??
    (isSpecReadme
      ? undefined
      : await specConvention(target.repo === SPEC_REPO ? target.ref : 'main', io));
  return {
    state: 'read',
    document: {
      entryId: entry.id,
      version: requested,
      isLatest: version?.isLatest ?? isListed,
      sections,
      partial: false,
      stamp: answer.stamp,
      ...notices,
      ...(convention && { convention }),
    },
  };
}

/** All release tags of an entry's repository, highest version first. */
async function versions(entry: CatalogEntry, io: SourceIo): Promise<DocumentVersion[]> {
  const file = fileAt(entry.textUrl ?? '');
  if (!file) throw new Error(`${entry.id} has no file.`);
  const releases = await allReleases(file.repo, io);
  return releases.map(({ published, tag, version }, i) => ({
    version,
    published,
    isLatest: i === 0,
    url: blobUrl({ repo: file.repo, ref: tag, path: file.path }),
    textUrl: rawUrl({ repo: file.repo, ref: tag, path: file.path }),
  }));
}

/** GitHub release notes for every release after `older.version` up to `newer.version`, oldest first. */
async function statedChanges(
  older: ParsedDocument,
  newer: ParsedDocument,
  io: SourceIo,
): Promise<{ changes: StatedChange[]; more?: string }> {
  if (older.entryId !== newer.entryId || !isLaterVersion(newer.version, older.version)) {
    return { changes: [] };
  }
  const repo = newer.entryId === 'OTLP' ? PROTO_REPO : SPEC_REPO;
  const releases = await allReleases(repo, io, (page) =>
    page.some(({ tag }) => {
      const version = versionOf(tag);
      return version !== undefined && !isLaterVersion(version, older.version);
    }),
  );
  const changes = releases
    .filter(({ version }) => isAfterUpTo(version, older.version, newer.version))
    .toReversed()
    .map(({ notes, tag }) => {
      const url = `https://github.com/${repo}/releases/tag/${tag}`;
      return { title: tag, url, text: printedText(markdownBlocks(notes, url)) };
    });
  return { changes, more: `https://github.com/${repo}/releases` };
}

/** The OpenTelemetry specification and OTLP, read at their GitHub release tags. */
export const opentelemetryAdapter: SourceAdapter = {
  parserVersion: 1,
  lists: [{ id: 'opentelemetry', bodies: ['opentelemetry'], refreshHours: 24 }],
  loadList: (_id, have, io) => loadDocuments(have, io),
  read,
  versions,
  statedChanges,
};
