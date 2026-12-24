/**
 * @fileoverview The source for the OpenAPI Initiative: the releases of the OpenAPI, Arazzo, and Overlay Specifications, and the text of one release from its page.
 * @module src/services/sources/openapi
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type { CatalogEntry, ParsedSection, SourceStamp } from '../../domain/model.js';
import { canonicalUrl } from '../../domain/reference/urls.js';
import { compareVersions, isoDate } from '../../domain/reference/versions.js';
import { documentNotices } from './shared/document-notices.js';
import { readHtml, visibleText } from './shared/html-reader.js';
import { decodeHtml, walkHtml } from './shared/html-walk.js';
import { respec } from './shared/profiles/respec.js';
import type {
  HttpBody,
  ListedEntry,
  ListLoad,
  ReadRequest,
  ReadResult,
  SourceAdapter,
  SourceIo,
} from './source-adapter.js';

/** One specification of the three, whose releases have a list of their own. */
interface Family {
  /** Its folder on the host. */
  folder: string;
  /** Releases are never taken back, so that fewer than there were in December 2026 are a broken list. */
  leastReleases: number;
  /** Its name in every title. */
  name: string;
  series: string;
  /** Another short name for it. */
  shortName?: string;
}

const FAMILIES: ReadonlyMap<string, Family> = new Map([
  [
    'openapi',
    { series: 'OPENAPI', folder: 'oas', name: 'OpenAPI', shortName: 'OAS', leastReleases: 11 },
  ],
  ['arazzo', { series: 'ARAZZO', folder: 'arazzo', name: 'Arazzo', leastReleases: 3 }],
  ['overlay', { series: 'OVERLAY', folder: 'overlay', name: 'Overlay', leastReleases: 3 }],
]);

const HOST = 'https://spec.openapis.org';

const broken = (url: string, message: string) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url });

const newestFirst = (a: string, b: string) => compareVersions(b, a) ?? 0;

/** `3.1` of `3.1.2`. */
const minorOf = (version: string) => version.split('.').slice(0, 2).join('.');

/** The versions a list links to, newest first, and the specification's name as the page has it. */
function releasesIn(html: string, { folder, leastReleases, name }: Family, url: string) {
  const releasePage = new RegExp(`^/${folder}/v([^/]+)\\.html$`);
  const versions = new Set<string>();
  let title = '';
  let isInTitle = false;
  const isWhole = walkHtml(html, {
    open({ attributes, tag }) {
      if (tag === 'h1' && title === '') isInTitle = true;
      const href = tag === 'a' ? attributes.get('href') : undefined;
      const address = href === undefined ? undefined : URL.parse(href, url);
      const version = releasePage.exec(address?.pathname ?? '')?.[1];
      // `3.3.0-rc1` is a candidate, not a release.
      if (version === undefined || /^[\d.]+-\w/.test(version)) return;
      if (!/^\d+(?:\.\d+)+$/.test(version)) {
        throw broken(url, `The list of ${name} releases has one named "${version}".`);
      }
      versions.add(version);
      return;
    },
    close({ tag }) {
      if (tag === 'h1') isInTitle = false;
    },
    text(piece) {
      if (isInTitle) title += piece;
    },
  });
  const printed = visibleText(title).replace(/\s+/g, ' ').trim();
  if (!isWhole || versions.size < leastReleases || !printed.includes(name)) {
    throw broken(url, `The list of ${name} releases came back with ${versions.size} of them.`);
  }
  return { title: printed, versions: [...versions].toSorted(newestFirst) };
}

/** One entry for each release. A later patch takes the place of the one before it, and a later minor version stands beside it. */
function toEntries(
  { folder, name, series, shortName }: Family,
  { title, versions }: ReturnType<typeof releasesIn>,
): ListedEntry[] {
  const idOf = (version: string) => `${series}-${version}`;
  // The first of each minor version is its newest patch.
  const inForce = new Map<string, string>();
  for (const version of versions) {
    if (!inForce.has(minorOf(version))) inForce.set(minorOf(version), version);
  }
  return versions.map((version, i): ListedEntry => {
    const url = `${HOST}/${folder}/v${version}.html`;
    const minor = minorOf(version);
    const patch = inForce.get(minor);
    const isNewestPatch = patch === version;
    const newer = [...inForce.values()].filter((other) => newestFirst(other, version) < 0);
    const names = shortName === undefined ? [name] : [name, shortName];
    return {
      id: idOf(version),
      body: 'openapi',
      aliases: [
        ...(shortName === undefined ? [] : [`${shortName} ${version}`]),
        ...(isNewestPatch && minor !== version ? names.map((each) => `${each} ${minor}`) : []),
      ],
      title: `${title} v${version}`,
      series,
      version,
      status: 'Published',
      url,
      textUrl: url,
      indexable: true,
      ...(i === 0 && { seriesDefault: true }),
      ...(newer.length > 0 && { newerInSeries: newer.map(idOf) }),
      ...(!isNewestPatch && patch !== undefined && { editionInForce: idOf(patch) }),
    };
  });
}

async function loadReleases(
  family: Family,
  have: SourceStamp | undefined,
  io: SourceIo,
): Promise<ListLoad> {
  const url = `${HOST}/${family.folder}/`;
  const answer = await io.http.text({ url, have }, io);
  if (answer.state === 'unchanged') return answer;
  const entries = toEntries(family, releasesIn(answer.body, family, url));
  return { state: 'loaded', stamp: answer.stamp, entries };
}

/** The date on the title page, such as `10 September 2026`. */
function dateOf(sections: readonly ParsedSection[]): string | undefined {
  const lines = sections.filter(({ role }) => role === 'front').flatMap(({ blocks }) => blocks);
  for (const { text } of lines) {
    const date = isoDate(text);
    if (date !== undefined) return date;
  }
  return undefined;
}

/** Under "Definitions" a heading is a term, which its first paragraph defines. The publisher's tool gave each an id of its own. */
function markDefinitions(sections: readonly ParsedSection[]): void {
  const definitions = sections.find(({ heading, parent }) => !parent && heading === 'Definitions');
  if (definitions === undefined) return;
  for (const { blocks, heading, ids = [], parent } of sections) {
    const [first] = blocks;
    const isTerm = parent === definitions.id && ids.some((id) => id.startsWith('dfn-'));
    if (!isTerm || first?.kind !== 'paragraph') continue;
    first.kind = 'definition';
    first.terms = [heading];
  }
}

/** Reads the answer for a release, whose page must be that release and whole. */
function sectionsIn(
  answer: HttpBody<Uint8Array>,
  { id, series, version }: Omit<CatalogEntry, 'currency'>,
  url: string,
): ParsedSection[] {
  if (canonicalUrl(answer.url) !== canonicalUrl(url)) {
    throw broken(url, `The address of ${id} leads to ${answer.url}.`);
  }
  const html = decodeHtml(answer.body, answer.contentType);
  const {
    complete,
    pageTitle = '',
    sections,
    title = pageTitle,
  } = readHtml([{ html, url }], respec);
  if (!complete) throw broken(url, `The page of ${id} was cut off.`);
  const [, name = '', printed] = /^(?:The )?(\w+) Specification v(\d[\d.]*)$/.exec(title) ?? [];
  if (name.toUpperCase() !== series || printed !== version) {
    throw broken(url, `The page for ${id} is "${title}".`);
  }
  markDefinitions(sections);
  return sections;
}

/** The date of a release, which is on its own page and on no list. */
async function detail(
  target: { entry: CatalogEntry } | { id: string },
  io: SourceIo,
): Promise<ListedEntry | undefined> {
  if ('id' in target) return undefined;
  const { currency, detailReadAt: _, ...entry } = target.entry;
  const { textUrl: url } = entry;
  if (url === undefined) return undefined;
  const answer = await io.http.bytes({ url, expect: [404] }, io);
  if (answer.state === 'status') return undefined;
  const published = dateOf(sectionsIn(answer, entry, url));
  return {
    ...entry,
    status: currency.status,
    ...(published !== undefined && { published }),
  };
}

async function read({ entry, have }: ReadRequest, io: SourceIo): Promise<ReadResult> {
  const { currency, id, textUrl: url, version } = entry;
  if (url === undefined || version === undefined) {
    throw new Error(`${id} has no address or no version in the catalog.`);
  }
  const answer = await io.http.bytes({ url, have, expect: [404] }, io);
  if (answer.state === 'unchanged') return { state: 'unchanged' };
  if (answer.state === 'status') return { state: 'unreadable', why: 'broken_link' };
  const sections = sectionsIn(answer, entry, url);
  return {
    state: 'read',
    document: {
      entryId: id,
      version,
      isLatest: true,
      partial: false,
      sections,
      stamp: answer.stamp,
      statusText: [currency.status, dateOf(sections)].filter(Boolean).join(', '),
      ...documentNotices(sections),
    },
  };
}

/** The releases of OpenAPI, Arazzo, and Overlay, each of which has one text that never changes. */
export const openapiAdapter: SourceAdapter = {
  parserVersion: 1,
  lists: [...FAMILIES].map(([id, { series }]) => ({
    id,
    bodies: ['openapi'],
    ids: new RegExp(`^${series}(?:-|$)`, 'i'),
    refreshHours: 24,
  })),
  loadList(id, have, io) {
    const family = FAMILIES.get(id);
    return family
      ? loadReleases(family, have, io)
      : Promise.reject(new Error(`The OpenAPI source has no list "${id}".`));
  },
  detail,
  read,
};
