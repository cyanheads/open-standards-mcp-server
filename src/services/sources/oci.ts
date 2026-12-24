/**
 * @fileoverview The source for the Open Container Initiative: the releases and drafts of its image, distribution, and runtime specifications, each with all of its files.
 * @module src/services/sources/oci
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type { ParsedDocument, SourceStamp } from '../../domain/model.js';
import { compareVersions, isLaterVersion } from '../../domain/reference/versions.js';
import { blobUrl, headCommit, rawUrl } from './shared/github.js';
import {
  type LinkedPage,
  linkedPages,
  listStamp,
  printedText,
  type Release,
  readRepositoryDocument,
  releasesOf,
  repositoryVersions,
} from './shared/github-documents.js';
import { markdownBlocks } from './shared/markdown-reader.js';
import type {
  ListedEntry,
  ListLoad,
  SourceAdapter,
  SourceIo,
  StatedChange,
} from './source-adapter.js';

const broken = (url: string, message: string) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url });

/** One of the three specifications, each with a repository and releases of its own. */
interface Specification {
  /** Files that belong to it and that its main file doesn't link. */
  furtherPages?: readonly LinkedPage[];
  /** Releases are never taken back, so that fewer than there were in December 2026 are a broken list. */
  leastReleases: number;
  /** What its ids, its repository, and people call it. */
  name: 'distribution' | 'image' | 'runtime';
  title: string;
}

const SPECIFICATIONS: readonly Specification[] = [
  { name: 'image', title: 'Image Format Specification', leastReleases: 5 },
  {
    name: 'distribution',
    title: 'Distribution Specification',
    leastReleases: 4,
    furtherPages: [
      { id: 'extensions', path: 'extensions/README.md', isOptional: true },
      { id: 'extensions/_oci', path: 'extensions/_oci.md', isOptional: true },
    ],
  },
  { name: 'runtime', title: 'Runtime Specification', leastReleases: 7 },
];

const repositoryOf = ({ name }: Specification) => `opencontainers/${name}-spec`;
const seriesOf = ({ name }: Specification) => `OCI-${name.toUpperCase()}`;
const MAIN_FILE = 'spec.md';

/** `1.1.1` of `v1.1.1`, and undefined for a candidate: some aren't marked as pre-releases. */
const versionOf = (tag: string) => /^v(\d+\.\d+\.\d+)$/.exec(tag)?.[1];

/** A release with the version its tag is for. */
interface VersionedRelease extends Release {
  version: string;
}

/** Highest version first. A patch of an older version can be the later one by date. */
const versionedReleases = (releases: readonly Release[]): VersionedRelease[] =>
  releases
    .flatMap((release) => {
      const version = versionOf(release.tag);
      return version === undefined ? [] : [{ ...release, version }];
    })
    .toSorted((a, b) => compareVersions(b.version, a.version) ?? 0);

/** What GitHub has of one specification. */
interface Repository {
  /** Where `main` is. */
  commit: string;
  readAt: string;
  releases: VersionedRelease[];
  specification: Specification;
}

async function readRepository(specification: Specification, io: SourceIo): Promise<Repository> {
  const repo = repositoryOf(specification);
  const [releases, head] = await Promise.all([
    releasesOf(repo, io),
    headCommit({ repo }, undefined, io),
  ]);
  if ('state' in head) throw new Error(`Nothing was compared with ${repo}.`);
  const versioned = versionedReleases(releases);
  if (versioned.length < specification.leastReleases) {
    throw broken(
      `https://github.com/${repo}/releases`,
      `GitHub lists only ${versioned.length} releases of ${repo}.`,
    );
  }
  return { specification, releases: versioned, commit: head.commit, readAt: head.stamp.readAt };
}

/** `1.1` of `1.1.1`. */
const minorOf = (version: string) => version.replace(/\.\d+$/, '');

/** The releases of a specification, highest first, and its draft. */
function toEntries({ commit, releases, specification }: Repository): ListedEntry[] {
  const { name, title } = specification;
  const repo = repositoryOf(specification);
  const series = seriesOf(specification);
  const idOf = (version: string) => `${series}-${version}`;
  const entryAt = (version: string, ref: string, shownAt: string) => ({
    id: idOf(version),
    body: 'oci' as const,
    series,
    title: `OCI ${title} ${version}`,
    aliases: [
      `OCI ${name}-spec ${version}`,
      `Open Container Initiative ${title} ${version}`,
    ],
    url: blobUrl({ repo, ref: shownAt, path: MAIN_FILE }),
    textUrl: rawUrl({ repo, ref, path: MAIN_FILE }),
  });
  const released = releases.map((release): ListedEntry => {
    const { published, tag, version } = release;
    const [highest = release] = releases;
    const isHighest = release === highest;
    const newer = idOf(isHighest ? 'draft' : highest.version);
    const minor = minorOf(version);
    const newestPatch = releases.find((other) => minorOf(other.version) === minor);
    const entry = entryAt(version, tag, tag);
    return {
      ...entry,
      aliases: [...entry.aliases, ...(release === newestPatch ? [`OCI ${name} ${minor}`] : [])],
      version,
      published,
      status: 'Release',
      seriesDefault: isHighest,
      indexable: isHighest,
      newerInSeries: [newer],
      ...(!isHighest && { editionInForce: newer }),
    };
  });
  const draft = entryAt('draft', commit, 'main');
  return [...released, { ...draft, status: 'Draft', seriesDefault: false, indexable: false }];
}

/** The list `oci`. Two API requests for each specification. */
async function loadSpecifications(have: SourceStamp | undefined, io: SourceIo): Promise<ListLoad> {
  const repositories = await Promise.all(
    SPECIFICATIONS.map((specification) => readRepository(specification, io)),
  );
  const made = repositories.map(({ commit, releases }) => [
    commit,
    releases.map(({ published, tag }) => [tag, published]),
  ]);
  const earliest = Math.min(...repositories.map(({ readAt }) => Date.parse(readAt)));
  const stamp = listStamp(made, new Date(earliest).toISOString());
  if (have?.etag === stamp.etag) return { state: 'unchanged', stamp };
  const entries = repositories.flatMap(toEntries);
  const members = entries.filter(({ seriesDefault }) => seriesDefault).map(({ id }) => id);
  return { state: 'loaded', stamp, entries, groups: [{ id: 'OCI', members }] };
}

/** The specification that an entry is of, with its version: `1.1.1` or `draft`. */
function placeOf(entryId: string): { specification: Specification; version: string } | undefined {
  const [, series, version] = /^(OCI-[A-Z]+)-(.+)$/.exec(entryId) ?? [];
  const specification = SPECIFICATIONS.find((each) => seriesOf(each) === series);
  return specification && version !== undefined ? { specification, version } : undefined;
}

/** The notes of every release after the older version, up to the newer one, oldest first. One API request. */
async function statedChanges(
  older: ParsedDocument,
  newer: ParsedDocument,
  io: SourceIo,
): Promise<{ changes: StatedChange[]; more?: string }> {
  const [from, to] = [placeOf(older.entryId), placeOf(newer.entryId)];
  if (!from || !to || from.specification !== to.specification || from.version === 'draft') {
    return { changes: [] };
  }
  const repo = repositoryOf(to.specification);
  const releases = versionedReleases(await releasesOf(repo, io));
  const changes = releases
    .filter(
      ({ version }) =>
        isLaterVersion(version, from.version) && !isLaterVersion(version, to.version),
    )
    .toReversed()
    .map(({ notes, tag }) => {
      const url = `https://github.com/${repo}/releases/tag/${tag}`;
      return { title: tag, url, text: printedText(markdownBlocks(notes, url)) };
    });
  return { changes, more: `https://github.com/${repo}/releases` };
}

/** The OCI specifications. A release never changes, and the version of a draft is a commit. */
export const ociAdapter: SourceAdapter = {
  parserVersion: 1,
  lists: [{ id: 'oci', bodies: ['oci'], refreshHours: 24 }],
  loadList(id, have, io) {
    return id === 'oci'
      ? loadSpecifications(have, io)
      : Promise.reject(new Error(`The OCI source has no list "${id}".`));
  },
  read(request, io) {
    const { furtherPages = [] } = placeOf(request.entry.id)?.specification ?? {};
    return readRepositoryDocument(request, io, (text, main) => [
      ...linkedPages(text, main),
      ...furtherPages,
    ]);
  },
  versions: (entry, io) => repositoryVersions(entry, io, { hasPages: true }),
  async versionAt(entry, until, io) {
    const [version] = await repositoryVersions(entry, io, { hasPages: true, until });
    return version;
  },
  statedChanges,
};
