/**
 * @fileoverview Reads the OpenID Foundation's list of specifications, and makes one entry of the pages that are versions of the same one.
 * @module src/services/sources/openid/list
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type { SourceStamp } from '../../../domain/model.js';
import { readUrl } from '../../../domain/reference/urls.js';
import { compareVersions } from '../../../domain/reference/versions.js';
import { normaliseText } from '../../../domain/text.js';
import { visibleText } from '../shared/html-reader.js';
import { walkHtml } from '../shared/html-walk.js';
import type { ListedEntry, ListLoad, SourceIo } from '../source-adapter.js';

const LIST = 'https://openid.net/developers/specs/';

/** Fewer pages than this are a broken list: there were 89 in December 2026. */
const LEAST_PAGES = 75;

export const FINAL = 'Final';
export const WITH_ERRATA = 'Final, incorporating errata';
export const IMPLEMENTERS_DRAFT = "Implementer's Draft";
export const OBSOLETE = 'Obsolete';

/** What the headings of the list mean. A page under several of them has the status of the first one here. */
const STATUS_BY_HEADING: ReadonlyMap<string, string> = new Map([
  ['errata corrections', WITH_ERRATA],
  ['final specifications', FINAL],
  ["implementer's drafts", IMPLEMENTERS_DRAFT],
  ['obsolete drafts', OBSOLETE],
]);

/** Short names that no title on the list has, by series. */
const SHORT_NAMES: ReadonlyMap<string, readonly string[]> = new Map([
  ['authorization-api', ['AuthZEN']],
  ['fapi-security-profile', ['FAPI 2.0']],
  ['openid-4-verifiable-credential-issuance', ['OpenID4VCI', 'OID4VCI']],
  ['openid-4-verifiable-presentations', ['OpenID4VP', 'OID4VP']],
  ['openid-caep', ['CAEP']],
  ['openid-client-initiated-backchannel-authentication-core', ['CIBA']],
  ['openid-connect-self-issued-v2', ['SIOPv2']],
  ['openid-financial-api-part-1', ['FAPI 1.0 Baseline']],
  ['openid-sharedsignals-framework', ['Shared Signals Framework', 'SSF']],
  ['openid-financial-api-part-2', ['FAPI 1.0 Advanced']],
]);

/** A page the list links to. */
export interface ListedPage {
  /** The specification it is a version of. */
  id: string;
  status: string;
  /** What the end of its file name says: `final`, `id3`, `errata2`, `03`. Absent for the page that changes when errata are approved. */
  suffix?: string;
  /** The words of the links to it. Where they only say what kind of draft it is, those of the link before. */
  titles: string[];
  url: string;
}

export const broken = (url: string, message: string) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url });

/** What an address says of the page there. Undefined for one that isn't a specification's. */
export function pageAt(href: string): Pick<ListedPage, 'id' | 'suffix' | 'url'> | undefined {
  const address = URL.parse(href, LIST);
  if (address?.hostname !== 'openid.net' || !/^\/specs\/[^/]+\.html$/.test(address.pathname)) {
    return undefined;
  }
  // The list still has links that begin `http:`.
  const url = `https://openid.net${address.pathname}`;
  const target = readUrl(url)?.target;
  if (target?.kind !== 'id') return undefined;
  const { id, version: suffix } = target;
  return { id, url, ...(suffix !== undefined && { suffix }) };
}

const wordsOf = (text: string) => visibleText(text).replace(/\s+/g, ' ').trim();

const isOnlyStage = (words: string) => /^implementer's draft$/i.test(normaliseText(words));

function statusUnder(headings: readonly string[]): string {
  const known = [...STATUS_BY_HEADING].find(([heading]) =>
    headings.some((printed) => normaliseText(printed).toLowerCase() === heading),
  );
  return known?.[1] ?? headings[0] ?? '';
}

/** Every page of a specification that the list links to, in its order. */
function pagesIn(html: string): ListedPage[] {
  type Found = Omit<ListedPage, 'status'> & { listedUnder: string[]; citedUnder: string[] };
  const found = new Map<string, Found>();
  let heading = '';
  let title = '';
  let text = '';
  let listing: Found | undefined;
  const isWhole = walkHtml(html, {
    open({ attributes, tag }) {
      if (/^h[1-6]$/.test(tag)) text = '';
      const href = tag === 'a' ? attributes.get('href') : undefined;
      const at = href === undefined ? undefined : pageAt(href);
      if (at === undefined) return;
      const page = found.get(at.url) ?? { ...at, listedUnder: [], citedUnder: [], titles: [] };
      found.set(at.url, page);
      // A link into a page is a citation in the description of another specification: a final one can cite a draft.
      if (href?.includes('#')) {
        page.citedUnder.push(heading);
        return;
      }
      page.listedUnder.push(heading);
      listing = page;
      text = '';
      return;
    },
    close({ tag }) {
      if (/^h[1-6]$/.test(tag)) heading = wordsOf(text);
      if (tag !== 'a' || listing === undefined) return;
      const words = wordsOf(text);
      if (words !== '' && !isOnlyStage(words)) title = words;
      listing.titles.push(title);
      listing = undefined;
    },
    text(piece) {
      text += piece;
    },
  });
  if (!isWhole) throw broken(LIST, "OpenID's list of specifications was cut off.");
  return [...found.values()].map(({ citedUnder, listedUnder, ...page }) => ({
    ...page,
    status: statusUnder(listedUnder.length > 0 ? listedUnder : citedUnder),
  }));
}

/** The pages in a copy of the list. A list without one of its usual headings is broken: its pages would get a wrong status. */
function checkedPages(html: string): ListedPage[] {
  const pages = pagesIn(html);
  if (pages.length < LEAST_PAGES) {
    throw broken(LIST, `OpenID's list came back with ${pages.length} pages.`);
  }
  for (const status of STATUS_BY_HEADING.values()) {
    if (pages.some((page) => page.status === status)) continue;
    throw broken(LIST, `OpenID's list has no heading for "${status}", or nothing under it.`);
  }
  return pages;
}

/** The pages of one specification, the latest text first. */
export async function readPagesOf(id: string, io: SourceIo): Promise<ListedPage[]> {
  const answer = await io.http.text({ url: LIST }, io);
  return latestFirst(checkedPages(answer.body).filter((page) => page.id === id));
}

const numberIn = ({ suffix }: ListedPage) => Number(/\d+$/.exec(suffix ?? '')?.[0] ?? 0);

/**
 * Where a page stands among those of its specification. The page without a suffix has the text in force once it is listed as finished, errata included. Before that, a finished one has a suffix. Among drafts the page without one is the newest again.
 */
function placeOf({ status, suffix = '' }: ListedPage): number {
  if (suffix === '') return status === FINAL || status === WITH_ERRATA ? 0 : 3;
  if (suffix.startsWith('errata')) return 1;
  if (suffix === 'final') return 2;
  return suffix.startsWith('id') ? 4 : 5;
}

const latestFirst = (pages: readonly ListedPage[]) =>
  pages.toSorted((a, b) => placeOf(a) - placeOf(b) || numberIn(b) - numberIn(a));

/** The first name the list gives that says nothing of a stage. Without one the file name stands in, until the page itself has been read. */
function titleOf(id: string, pages: readonly ListedPage[]): string {
  const titles = pages.flatMap((page) => page.titles);
  const plain = titles.find((title) => !/\berrata\b|\bimplementer/i.test(title)) ?? titles[0];
  return plain?.replace(/ Final Specification$/, '') ?? id;
}

/** `openid-connect-core` and `1.0` of `openid-connect-core-1_0`. A few names end without a number. */
function splitId(id: string): { series: string; version?: string } {
  const [, series, number] = /^(.+)-(\d+(?:_\d+)+)$/.exec(id) ?? [];
  return series === undefined || number === undefined
    ? { series: id }
    : { series, version: number.replaceAll('_', '.') };
}

function toEntry({ id, status, url }: ListedPage, pages: readonly ListedPage[]): ListedEntry {
  const { series, version } = splitId(id);
  return {
    id,
    body: 'openid',
    aliases: [...(SHORT_NAMES.get(series) ?? [])],
    title: titleOf(id, pages),
    series,
    status,
    url,
    textUrl: url,
    indexable: status !== OBSOLETE,
    ...(version !== undefined && { version }),
  };
}

function standing({ status }: ListedEntry): number {
  if (status === FINAL || status === WITH_ERRATA) return 0;
  return status === IMPLEMENTERS_DRAFT ? 1 : 2;
}

const newestFirst = (a: ListedEntry, b: ListedEntry) =>
  compareVersions(b.version ?? '', a.version ?? '') ?? 0;

/** Adds what an entry is among the numbers of its specification. */
function inSeries(entries: readonly ListedEntry[]): ListedEntry[] {
  const series = Map.groupBy(entries, (entry) => entry.series);
  return entries.map((entry) => {
    const members = (series.get(entry.series) ?? []).toSorted(newestFirst);
    const [usual] = members.toSorted((a, b) => standing(a) - standing(b));
    const newer = members.slice(0, members.indexOf(entry)).map(({ id }) => id);
    return {
      ...entry,
      ...(newer.length > 0 && { newerInSeries: newer }),
      ...(usual === entry && { seriesDefault: true }),
    };
  });
}

/** Loads the list. A specification's date is on its own page only, so no entry has one. */
export async function loadOpenIdList(
  have: SourceStamp | undefined,
  io: SourceIo,
): Promise<ListLoad> {
  const answer = await io.http.text({ url: LIST, have }, io);
  if (answer.state === 'unchanged') return answer;
  const specifications = Map.groupBy(checkedPages(answer.body), ({ id }) => id);
  const entries = [...specifications.values()].flatMap((pages) =>
    latestFirst(pages)
      .slice(0, 1)
      .map((latest) => toEntry(latest, pages)),
  );
  return { state: 'loaded', stamp: answer.stamp, entries: inSeries(entries) };
}
