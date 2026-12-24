/**
 * @fileoverview The source for W3C specifications: the list of them, those that a newer one supersedes, the dated publications of each, and their text.
 * @module src/services/sources/w3c
 */

import type { CatalogEntry, DocumentVersion, SourceStamp } from '../../domain/model.js';
import { w3cId } from '../../domain/reference/urls.js';
import { compareVersions } from '../../domain/reference/versions.js';
import { statusRule } from '../../domain/statuses.js';
import { visibleText } from './shared/html-reader.js';
import { walkHtml } from './shared/html-walk.js';
import type {
  ListedEntry,
  ListLoad,
  ReadRequest,
  ReadResult,
  SourceAdapter,
  SourceIo,
} from './source-adapter.js';
import {
  broken,
  readPublication,
  readPublications,
  readSpecification,
  readSpecifications,
  readSuperseded,
  readSupersededBy,
  type SpecificationRecord,
} from './w3c/api.js';
import { isDatedAddress, readPublicationText } from './w3c/document.js';

/** Fewer than these are a broken list: there were 1,726 specifications and 41 superseded ones in December 2026. */
const LEAST_SPECIFICATIONS = 1500;
const LEAST_SUPERSEDED = 30;

/** W3C's copies of two WHATWG standards, by their series. Their addresses lead to WHATWG, whose text is the one in force. */
const AT_WHATWG: ReadonlyMap<string, string> = new Map([
  ['html', 'whatwg-html'],
  ['dom', 'whatwg-dom'],
]);

const INDEXED: ReadonlySet<string> = new Set([
  'Recommendation',
  'Statement',
  'Candidate Recommendation Snapshot',
  'Candidate Recommendation Draft',
  'Working Draft',
  'First Public Working Draft',
]);

const lastPart = (address: string) => address.replace(/\/+$/, '').split('/').at(-1) ?? '';

/** `20081126` as `2008-11-26`. */
const isoDay = (digits: string) => digits.replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3');

/** The words of a piece of HTML, its paragraphs separated by spaces. */
function wordsOf(html: string): string {
  let words = '';
  walkHtml(html, {
    open({ tag }) {
      if (/^(?:br|dd|div|dt|li|ol|p|ul)$/.test(tag)) words += ' ';
      return;
    },
    close: () => undefined,
    text(text) {
      words += text;
    },
  });
  return visibleText(words).replace(/\s+/g, ' ').trim();
}

/** Which part of a specification a document is: "SOAP Version 1.2 Part 1: Messaging Framework". */
const partOf = ({ title }: Pick<ListedEntry, 'title'>) => /\bPart (\d+)\b/.exec(title)?.[1];

/** The version W3C gives. For SOAP and XML Schema that is the number of the part, and the title has the version, if any. */
function versionOf({ title, 'series-version': given }: SpecificationRecord): string | undefined {
  const version = given?.trim() || undefined;
  if (version === undefined || version !== partOf({ title })) return version;
  return /\b(\d+(?:\.\d+)+) Part \d/.exec(title)?.[1];
}

/** What a record says of its specification by itself. */
function toEntry(record: SpecificationRecord): ListedEntry {
  const { _links: links, shortlink: url, shortname, title } = record;
  const { href, title: status } = links['latest-version'];
  const series = lastPart(links.series.href);
  const inForce = AT_WHATWG.get(series);
  const version = versionOf(record);
  const abstract = wordsOf(record.description ?? '');
  const alias = lastPart(new URL(url).pathname);
  const wcag = /^WCAG(2)(\d)$/.exec(shortname);
  return {
    id: w3cId(shortname),
    body: 'w3c',
    aliases: [
      ...(alias.toLowerCase() === shortname.toLowerCase() ? [] : [alias]),
      ...(wcag ? [`WCAG ${wcag[1]}.${wcag[2]}`] : []),
    ],
    // A title is plain text in which an ampersand can still be written `&amp;`.
    title: wordsOf(title.replaceAll('<', '&lt;')),
    series: inForce ?? series,
    published: isoDay(lastPart(href)),
    status,
    url,
    textUrl: url,
    indexable: INDEXED.has(status) && inForce === undefined,
    ...(abstract !== '' && { abstract }),
    ...(version !== undefined && { version }),
    ...(inForce !== undefined && { editionInForce: inForce, newerInSeries: [inForce] }),
  };
}

const isYear = (version: string) => /^(?:19|20)\d\d$/.test(version);

/** Compares two printed versions. Undefined when they don't count alike: the `css` series holds levels, such as 2.1, and yearly snapshots. */
const compareInSeries = (a: string | undefined, b: string | undefined) =>
  a === undefined || b === undefined || isYear(a) !== isYear(b) ? undefined : compareVersions(a, b);

/** The version of an entry. Where W3C gives none, the level that ends its short name: `css-transitions-1`, `pointerevents4`. For a part that number is the part's. */
const levelOf = (entry: ListedEntry) =>
  entry.version ??
  (partOf(entry) === undefined ? /(?<![\d.])\d(?:\.\d+)?$/.exec(entry.id)?.[0] : undefined);

/** Whether an entry comes after another of its series: by their versions, and by their dates where one has none. */
function isLater(entry: ListedEntry, other: ListedEntry): boolean {
  const [level, otherLevel] = [levelOf(entry), levelOf(other)];
  if (level !== undefined && otherLevel !== undefined) {
    return (compareInSeries(level, otherLevel) ?? 0) > 0;
  }
  // XML Schema has two parts of each version, and a note about them.
  return partOf(entry) === partOf(other) && (entry.published ?? '') > (other.published ?? '');
}

/** Finished standards, then those nearly finished, then the rest. */
function standing({ status }: ListedEntry): number {
  if (status === 'Recommendation') return 0;
  if (status.startsWith('Candidate Recommendation')) return 1;
  return statusRule('w3c', status)?.isCurrent === false ? 3 : 2;
}

/** The entry that a reference to the series means: the highest version of the best standing, and the newest where versions don't tell. Of several parts it is the first. */
const byDefault = (a: ListedEntry, b: ListedEntry) =>
  standing(a) - standing(b) ||
  -(
    compareInSeries(a.version, b.version) ||
    Number(a.version !== undefined) - Number(b.version !== undefined) ||
    Number(partOf(a) === '1') - Number(partOf(b) === '1') ||
    (a.published ?? '').localeCompare(b.published ?? '', 'en')
  );

function bySeries(entries: readonly ListedEntry[]): Map<string, ListedEntry[]> {
  return Map.groupBy(entries, ({ series = '' }) => series);
}

/** Later versions of an entry in its series that W3C hasn't retired. */
const laterIn = (entry: ListedEntry, series: readonly ListedEntry[]) =>
  series
    .filter(
      (other) =>
        other !== entry &&
        statusRule('w3c', other.status)?.isCurrent !== false &&
        isLater(other, entry),
    )
    .map(({ id }) => id);

/** Adds what an entry is among the others of its series. W3C's copies of WHATWG's standards have nothing to add: the series is WHATWG's. */
function inSeries(entries: readonly ListedEntry[], listed = entries): ListedEntry[] {
  const all = bySeries(listed);
  const own = bySeries(entries);
  return entries.map((entry) => {
    const { editionInForce, series = '' } = entry;
    if (editionInForce !== undefined) return entry;
    const newer = laterIn(entry, all.get(series) ?? []);
    // A series has one default, and the main list gives it when it has the series.
    const [usual] = (all.get(series) ?? own.get(series) ?? []).toSorted(byDefault);
    return {
      ...entry,
      ...(newer.length > 0 && { newerInSeries: newer }),
      ...(usual === entry && { seriesDefault: true }),
    };
  });
}

/** Links an entry by the history of its publications when a newer one has the same short address, as the first two editions of PNG do. */
function withOwnAddresses(
  entries: readonly ListedEntry[],
  listed: readonly ListedEntry[] = [],
): ListedEntry[] {
  const newest = new Map<string, ListedEntry>();
  for (const entry of [...listed, ...entries]) {
    const address = entry.url.toLowerCase();
    const held = newest.get(address);
    if ((held?.published ?? '') < (entry.published ?? '')) newest.set(address, entry);
  }
  return entries.map((entry) => {
    if (newest.get(entry.url.toLowerCase())?.id === entry.id) return entry;
    const url = `https://www.w3.org/standards/history/${shortNameOf(entry)}/`;
    return { ...entry, url, textUrl: url };
  });
}

async function readList(io: SourceIo) {
  const list = await readSpecifications(io);
  const names = new Set(list.rows.map(({ shortname }) => shortname.toLowerCase()));
  if (names.size < LEAST_SPECIFICATIONS || names.size !== list.rows.length) {
    throw broken(
      'https://api.w3.org/specifications',
      `W3C's list came back with ${names.size} specifications in ${list.rows.length} rows.`,
    );
  }
  return list;
}

const loaded = (readAt: string, entries: ListedEntry[]): ListLoad => ({
  state: 'loaded',
  stamp: { readAt } satisfies SourceStamp,
  entries,
});

async function loadSpecifications(io: SourceIo): Promise<ListLoad> {
  const { readAt, rows } = await readList(io);
  return loaded(readAt, inSeries(withOwnAddresses(rows.map(toEntry))));
}

/** The specifications that the main list leaves out because a newer one supersedes them. W3C names them only on the newer one. */
async function loadSuperseded(io: SourceIo): Promise<ListLoad> {
  const { readAt, rows } = await readList(io);
  const listed = rows.map(toEntry);
  const listedIds = new Set(listed.map(({ id }) => id));
  const older = new Map<string, { entry: ListedEntry; by: string[] }>();
  for (const { _links: links, shortname } of rows) {
    if (!links.supersedes) continue;
    for (const record of await readSuperseded(shortname, io)) {
      const entry = toEntry(record);
      const found = older.get(entry.id) ?? { entry, by: [] };
      found.by.push(w3cId(shortname));
      older.set(entry.id, found);
    }
  }
  const missing = [...older.values()].filter(({ entry }) => !listedIds.has(entry.id));
  if (missing.length < LEAST_SUPERSEDED) {
    throw broken(
      'https://api.w3.org/specifications',
      `W3C's records name only ${missing.length} superseded specifications.`,
    );
  }
  const entries = missing.map(({ entry, by }) => ({ ...entry, supersededBy: by }));
  return loaded(readAt, inSeries(withOwnAddresses(entries, listed), listed));
}

/** The short names an id can stand for, likeliest first: `w3c-xml` is `xml`, and `w3c-vision` is a short name itself. */
function shortNames(id: string, url?: string): string[] {
  const bare = /^w3c-(\p{L}+)$/u.exec(id)?.[1];
  if (bare === undefined) return [id];
  return url !== undefined && lastPart(url).toLowerCase() === id.toLowerCase()
    ? [id, bare]
    : [bare, id];
}

const shortNameOf = ({ id, url }: Pick<CatalogEntry, 'id' | 'url'>) => shortNames(id, url)[0] ?? id;

/** A retired document whose dated name begins `SPSD-` calls itself by the longer name. */
const statusOf = (status: string, uri: string) =>
  status === 'Retired' && /\/SPSD-/.test(uri) ? 'Superseded Recommendation' : status;

async function detail(
  target: { entry: CatalogEntry } | { id: string },
  io: SourceIo,
): Promise<ListedEntry | undefined> {
  if ('entry' in target) {
    const { currency, detailReadAt: _, ...entry } = target.entry;
    if (entry.published === undefined) return undefined;
    const latest = await readPublication(shortNameOf(target.entry), entry.published, io);
    if (latest === undefined) return undefined;
    return { ...entry, status: statusOf(latest.status, latest.uri), textUrl: latest.uri };
  }
  if (!/^[\w.-]+$/.test(target.id)) return undefined;
  for (const name of shortNames(target.id)) {
    const record = await readSpecification(name, io);
    if (record === undefined) continue;
    const entry = toEntry(record);
    const latest = await readPublication(record.shortname, entry.published ?? '', io);
    const by = await readSupersededBy(record.shortname, io);
    return {
      ...entry,
      ...(latest && { status: statusOf(latest.status, latest.uri), textUrl: latest.uri }),
      ...(by.length > 0 && { supersededBy: by.map(({ shortname }) => w3cId(shortname)) }),
    };
  }
  return undefined;
}

async function versions(entry: CatalogEntry, io: SourceIo): Promise<DocumentVersion[]> {
  const found = await readPublications(shortNameOf(entry), io);
  if (found === undefined || found.length === 0) {
    throw broken(entry.url, `W3C has no record of the publications of ${entry.id}.`);
  }
  return found
    .toSorted((a, b) => b.date.localeCompare(a.date, 'en'))
    .map(({ date, status, uri }, i) => ({
      version: date,
      published: date,
      status: statusOf(status, uri),
      isLatest: i === 0,
      url: uri,
      textUrl: uri,
    }));
}

/** Reads the dated address and never the short one, which can lead to another version or another publisher. */
async function read(request: ReadRequest, io: SourceIo): Promise<ReadResult> {
  const { entry, version } = request;
  const date = version?.version ?? entry.published;
  if (date === undefined || !/^\d{4}-\d\d-\d\d$/.test(date)) return { state: 'no_such_version' };
  const isLatest = version?.isLatest ?? true;
  const known = version?.textUrl ?? (isLatest ? entry.textUrl : undefined);
  if (isDatedAddress(known, date)) {
    const status = version?.status ?? entry.currency.status;
    return readPublicationText(request, { date, isLatest, status, uri: known }, io);
  }
  const publication = await readPublication(shortNameOf(entry), date, io);
  if (publication === undefined) return { state: 'no_such_version' };
  const { status, uri } = publication;
  const latest = { date, isLatest, status: statusOf(status, uri), uri };
  return readPublicationText(request, latest, io);
}

/** W3C's specifications. Each has dated publications, whose text never changes. */
export const w3cAdapter: SourceAdapter = {
  parserVersion: 1,
  lists: [
    // Its copies of HTML and DOM name WHATWG's entries as the ones in force.
    { id: 'w3c', bodies: ['w3c'], needs: ['whatwg'], refreshHours: 24 },
    { id: 'w3c-superseded', bodies: ['w3c'], needs: ['w3c'], refreshHours: 168 },
  ],
  loadList(id, _have, io) {
    switch (id) {
      case 'w3c':
        return loadSpecifications(io);
      case 'w3c-superseded':
        return loadSuperseded(io);
      default:
        return Promise.reject(new Error(`The W3C source has no list "${id}".`));
    }
  },
  detail,
  versions,
  read,
};
