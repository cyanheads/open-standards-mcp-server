/**
 * @fileoverview The source for CloudEvents: its core specification, bindings, formats, and extensions, each a document of its own, as the publisher's README lists them.
 * @module src/services/sources/cloudevents
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type { CatalogEntry, ParsedDocument, SourceStamp } from '../../domain/model.js';
import { compareVersions, isLaterVersion } from '../../domain/reference/versions.js';
import { blobUrl, type GitHubFile, headCommit, rawUrl, requireFile } from './shared/github.js';
import {
  linkedPages,
  listStamp,
  printedText,
  readRepositoryDocument,
  releasesOf,
  repositoryVersions,
} from './shared/github-documents.js';
import { type LinkedCell, linkedBlocks, readMarkdown } from './shared/markdown-reader.js';
import type {
  ListedEntry,
  ListLoad,
  SourceAdapter,
  SourceIo,
  StatedChange,
} from './source-adapter.js';

const REPO = 'cloudevents/spec';
const LEAST_DOCUMENTS = 18;
const LEAST_RELEASES = 3;

/** What a document calls itself, by its part of the id, where that isn't its name in the README with "for CloudEvents" after it. */
const TITLES: ReadonlyMap<string, string> = new Map([
  ['AVRO', 'Avro Event Format for CloudEvents'],
  ['AVRO-COMPACT', 'Avro Compact Event Format for CloudEvents'],
  ['HTTP-WEBHOOK', 'HTTP 1.1 Web Hooks for Event Delivery'],
  ['EXTENSIONS', 'CloudEvents Extension Attributes'],
  ['PROPRIETARY-SPECS', 'CloudEvent Specs for Proprietary Protocols and Encodings'],
  ['CESQL', 'CloudEvents SQL Expression Language'],
  ['SUBSCRIPTIONS', 'CloudEvents Subscriptions API'],
]);

/** Names that people use and the README doesn't. */
const OTHER_NAMES: ReadonlyMap<string, readonly string[]> = new Map([
  ['CESQL', ['CESQL', 'CloudEvents SQL']],
]);

/** Documents without versions that are about other systems and not about CloudEvents itself. */
const NOT_INDEXED: ReadonlySet<string> = new Set(['ADAPTERS', 'PROPRIETARY-SPECS']);

/** Whether a document's file is a README that introduces the files beside it. */
const hasPages = ({ id }: Pick<CatalogEntry, 'id'>) =>
  id === 'CLOUDEVENTS-EXTENSIONS' || id === 'CLOUDEVENTS-ADAPTERS';

const broken = (file: GitHubFile, message: string) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url: rawUrl(file) });

/** Documents released together share a tag: `ce@v1.0.2` for most of them, `cesql@v1.0.0` for the SQL dialect. `ce@stable` moves, and the names from before 1.0 have no family. */
function tagParts(tag: string): { family: string; version: string } | undefined {
  const [, family, version] = /^([a-z]+)@v(\d+(?:\.\d+)+)$/.exec(tag) ?? [];
  return family !== undefined && version !== undefined ? { family, version } : undefined;
}

const familyOf = (tag: string) => tagParts(tag)?.family;

/** A document at a release. */
interface Publication {
  /** The document's name in the README. */
  name: string;
  path: string;
  tag: string;
  version: string;
}

/** One row of the README's tables. */
interface Row {
  /** The path on `main`. */
  draft?: string;
  /** False when the publisher keeps one text and releases none. */
  isVersioned: boolean;
  name: string;
  /** What tells the document's id from the others: `HTTP`, and nothing for the core. */
  part: string;
  release?: Publication;
}

/** `HTTP` for `cloudevents/bindings/http-protocol-binding.md`. A file named `spec` or `README` takes the name of its folder. */
function partOf(path: string): string {
  const [file = '', folder = 'cloudevents'] = path.replace(/\.md$/, '').split('/').toReversed();
  const name = file === 'spec' || file === 'README' ? folder : file;
  if (name === 'cloudevents') return '';
  return name.replace(/-(?:protocol-binding|format)$/, '').toUpperCase();
}

/** The place in the repository that a cell links. Undefined for a cell without a link. */
function placeIn(
  cell: LinkedCell | undefined,
  file: GitHubFile,
): { path?: string; ref: string } | undefined {
  const [link] = cell?.links ?? [];
  if (!link) return undefined;
  const { href } = link;
  const [, ref, path] =
    /^https:\/\/github\.com\/cloudevents\/spec\/(?:blob|tree)\/([^/#]+)(?:\/([^#]+))?/.exec(href) ??
    [];
  if (ref !== undefined) return { ref, ...(path !== undefined && { path }) };
  if (/^(?:\.\/)?[\w-]+(?:[./][\w-]+)*(?:#.*)?$/.test(href)) {
    return { ref: file.ref, path: href.replace(/^\.\/|#.*$/g, '') };
  }
  throw broken(file, `CloudEvents' README lists a document outside its repository: ${href}.`);
}

/** The release that a cell links. The SQL dialect's links only a tag, and its file is where the draft is. */
function releaseIn(
  cell: LinkedCell | undefined,
  { draft, name }: Pick<Row, 'draft' | 'name'>,
  file: GitHubFile,
): Publication | undefined {
  const place = placeIn(cell, file);
  if (!place) return undefined;
  // `v1.0.2` and `ce@v1.0.2` are one commit.
  const tag = place.ref.replace(/^(?=v\d)/, 'ce@');
  const { version } = tagParts(tag) ?? {};
  const { path = draft } = place;
  if (version === undefined || path === undefined) {
    throw broken(file, `CloudEvents' README has no release of ${name} at "${place.ref}".`);
  }
  return { name, path, tag, version };
}

/** The rows of a README that link a document. The others are the headings of groups. */
function rowsIn(text: string, file: GitHubFile): Row[] {
  return linkedBlocks({ text, isMdx: false, url: rawUrl(file) }).flatMap(({ rows = [] }) => {
    const [header = [], ...body] = rows;
    const latest = header.findIndex((cell) => cell.text === 'Latest Release');
    const working = header.findIndex((cell) => cell.text === 'Working Draft');
    if (latest === -1 || working === -1) return [];
    return body.flatMap((row): Row[] => {
      const name = row[0]?.text ?? '';
      const draft = placeIn(row[working], file)?.path;
      const named = { name, ...(draft !== undefined && { draft }) };
      const release = releaseIn(row[latest], named, file);
      const path = draft ?? release?.path;
      if (path === undefined) return [];
      const isVersioned = row[working]?.text !== 'Not versioned';
      return [{ ...named, isVersioned, part: partOf(path), ...(release && { release }) }];
    });
  });
}

/** The entries of one document: its releases, highest first, then its draft or the text that has no versions. */
function toEntries(
  { draft, isVersioned, name, part, release: latest }: Row,
  earlier: readonly Publication[],
  { commit, dates }: { commit: string; dates: ReadonlyMap<string, string> },
): ListedEntry[] {
  const series = part === '' ? 'CLOUDEVENTS' : `CLOUDEVENTS-${part}`;
  const idOf = (version: string) => `${series}-${version}`;
  const isWholeName = /^(?:CloudEvents|CE)\b/.test(name);
  const whole = isWholeName ? name : `CloudEvents ${name}`;
  // People say "CloudEvents HTTP binding" and "CloudEvents JSON format".
  const short = whole.replace(/ (?:Protocol(?= Binding$)|Event(?= Format$))/, '');
  const names = [...new Set([whole, short, ...(OTHER_NAMES.get(part) ?? [])])];
  const common = {
    body: 'cloudevents' as const,
    series,
    title: TITLES.get(part) ?? (isWholeName ? name : `${name} for CloudEvents`),
  };
  const releases = [
    ...(latest ? [latest] : []),
    ...earlier.filter(({ version }) => version !== latest?.version),
  ].toSorted((a, b) => compareVersions(b.version, a.version) ?? 0);
  const usual = latest ?? releases[0];

  const entries = releases.map(({ path, tag, version }): ListedEntry => {
    const file = { repo: REPO, ref: tag, path };
    const published = dates.get(tag);
    const isLatest = version === latest?.version;
    const newer = isLatest ? draft && idOf('draft') : latest && idOf(latest.version);
    return {
      ...common,
      id: idOf(version),
      aliases: names.map((each) => `${each} ${version}`),
      version,
      status: isLatest ? 'Latest Release' : 'Release',
      seriesDefault: version === usual?.version,
      indexable: isLatest,
      url: blobUrl(file),
      textUrl: rawUrl(file),
      ...(published !== undefined && { published }),
      ...(newer !== undefined && { newerInSeries: [newer] }),
      ...(!isLatest && newer !== undefined && { editionInForce: newer }),
    };
  });
  if (draft === undefined) return entries;
  const isUsual = usual === undefined;
  return [
    ...entries,
    {
      ...common,
      id: isVersioned ? idOf('draft') : series,
      aliases: [
        ...(isVersioned ? names.map((each) => `${each} draft`) : []),
        ...(isUsual ? names : []),
      ],
      status: isVersioned ? 'Working Draft' : 'Not versioned',
      seriesDefault: isUsual,
      indexable: !isVersioned && !NOT_INDEXED.has(part),
      url: blobUrl({ repo: REPO, ref: 'main', path: draft }),
      textUrl: rawUrl({ repo: REPO, ref: commit, path: draft }),
    },
  ];
}

async function readRows(ref: string, io: SourceIo): Promise<Row[]> {
  const file = { repo: REPO, ref, path: 'README.md' };
  const { text } = await requireFile(file, io);
  const rows = rowsIn(text, file);
  if (!rows.some(({ part, release }) => part === '' && release)) {
    throw broken(file, `CloudEvents' README at ${ref} has no release of the specification.`);
  }
  return rows;
}

/** The list `cloudevents`. Two API requests, and the README of `main` and of each release when one of them has changed. */
async function loadDocuments(have: SourceStamp | undefined, io: SourceIo): Promise<ListLoad> {
  const [all, head] = await Promise.all([
    releasesOf(REPO, io),
    headCommit({ repo: REPO }, undefined, io),
  ]);
  if ('state' in head) throw new Error(`Nothing was compared with ${REPO}.`);
  const { commit } = head;
  const releases = all.filter(({ tag }) => tagParts(tag) !== undefined);
  const dates = new Map(releases.map(({ published, tag }) => [tag, published]));
  const stamp = listStamp([commit, ...dates], head.stamp.readAt);
  if (have?.etag === stamp.etag) return { state: 'unchanged', stamp };

  const readme = { repo: REPO, ref: commit, path: 'README.md' };
  const tags = [...dates.keys()];
  const together = tags.filter((tag) => familyOf(tag) === 'ce');
  if (together.length < LEAST_RELEASES) {
    throw broken(readme, `GitHub lists only ${together.length} releases of CloudEvents.`);
  }
  const [rows, ...then] = await Promise.all([
    readRows(commit, io),
    ...together.map((tag) => readRows(tag, io)),
  ]);
  if (rows.length < LEAST_DOCUMENTS) {
    throw broken(readme, `CloudEvents' README lists only ${rows.length} documents.`);
  }
  const documents = new Map(rows.map((row) => [row.part, row]));
  const earlier = then.flat().flatMap(({ release }) => release ?? []);
  for (const { name, path } of earlier) {
    const part = partOf(path);
    // It was released, and `main` lists it no longer.
    if (!documents.has(part)) documents.set(part, { name, part, isVersioned: true });
  }
  // A document with tags of its own has the same file at each, and no README lists its earlier releases.
  for (const tag of tags) {
    const { family, version } = tagParts(tag) ?? {};
    const alone = rows.find(({ release }) => release && familyOf(release.tag) === family)?.release;
    if (family !== 'ce' && alone && version !== undefined) earlier.push({ ...alone, tag, version });
  }
  const byPart = Map.groupBy(earlier, ({ path }) => partOf(path));
  return {
    state: 'loaded',
    stamp,
    entries: [...documents.values()].flatMap((row) =>
      toEntries(row, byPart.get(row.part) ?? [], { commit, dates }),
    ),
  };
}

/** A document that has versions, and one of them: `CLOUDEVENTS-HTTP`, `1.0.2` or `draft`. */
function placeOf(entryId: string): { series: string; version: string } | undefined {
  const [, series, version] = /^(CLOUDEVENTS(?:-.+)?)-(\d+(?:\.\d+)+|draft)$/.exec(entryId) ?? [];
  return series !== undefined && version !== undefined ? { series, version } : undefined;
}

/** The notes of every release after the older version, up to the newer one, oldest first. The SQL dialect has its own, and those of all other documents are together in one file. */
async function statedChanges(
  older: ParsedDocument,
  newer: ParsedDocument,
  io: SourceIo,
): Promise<{ changes: StatedChange[] }> {
  const [from, to] = [placeOf(older.entryId), placeOf(newer.entryId)];
  if (!from || !to || from.series !== to.series || from.version === 'draft') return { changes: [] };
  const folder = from.series === 'CLOUDEVENTS-CESQL' ? 'cesql' : 'cloudevents';
  // The releases so far have the file in another folder or not at all.
  const file = { repo: REPO, ref: 'main', path: `${folder}/RELEASE_NOTES.md` };
  const { text } = await requireFile(file, io);
  const sections = readMarkdown([{ text, isMdx: false, url: blobUrl(file) }], 'github');
  const releases = sections.flatMap((section) => {
    const version = /^v(\d+(?:\.\d+)+)\b/.exec(section.heading)?.[1];
    return version === undefined ? [] : [{ section, version }];
  });
  if (releases.length === 0) throw broken(file, "CloudEvents' release notes name no version.");
  const changes = releases
    .filter(
      ({ version }) =>
        isLaterVersion(version, from.version) && !isLaterVersion(version, to.version),
    )
    .map(({ section: { blocks, heading, url } }) => ({
      title: heading,
      url,
      text: printedText(blocks),
    }));
  return { changes: changes.toReversed() };
}

/** The CloudEvents documents. A release never changes, and the version of a draft, or of a document without versions, is a commit. */
export const cloudeventsAdapter: SourceAdapter = {
  parserVersion: 1,
  lists: [{ id: 'cloudevents', bodies: ['cloudevents'], refreshHours: 24 }],
  loadList(id, have, io) {
    return id === 'cloudevents'
      ? loadDocuments(have, io)
      : Promise.reject(new Error(`The CloudEvents source has no list "${id}".`));
  },
  read(request, io) {
    return readRepositoryDocument(request, io, hasPages(request.entry) ? linkedPages : undefined);
  },
  versions: (entry, io) => repositoryVersions(entry, io, { hasPages: hasPages(entry) }),
  async versionAt(entry, until, io) {
    const [version] = await repositoryVersions(entry, io, { hasPages: hasPages(entry), until });
    return version;
  },
  statedChanges,
};
