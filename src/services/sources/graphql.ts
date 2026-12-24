/**
 * @fileoverview The source for the GraphQL specification: the list of its releases and the working draft, and the text of one of them from its page.
 * @module src/services/sources/graphql
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type { CatalogEntry, ParsedSection, SourceStamp } from '../../domain/model.js';
import { canonicalUrl } from '../../domain/reference/urls.js';
import { isoDate } from '../../domain/reference/versions.js';
import { documentNotices } from './shared/document-notices.js';
import { readHtml, visibleText } from './shared/html-reader.js';
import { decodeHtml, walkHtml } from './shared/html-walk.js';
import { isSpecMd, specMd } from './shared/profiles/spec-md.js';
import type {
  HttpBody,
  ListedEntry,
  ListLoad,
  ReadRequest,
  ReadResult,
  SourceAdapter,
  SourceIo,
} from './source-adapter.js';

const LIST = 'graphql';
const LIST_URL = 'https://spec.graphql.org/';

/** Releases are never taken back, so that fewer than there were in December 2026 are a broken list. */
const LEAST_RELEASES = 8;

const SERIES = 'GRAPHQL';
const DRAFT = `${SERIES}-draft`;

/** One row of the list. */
interface Edition {
  /** The publisher marks one row "Latest Release". */
  isLatest: boolean;
  /** `September 2026`, `Working Draft`. */
  name: string;
  /** `YYYY-MM-DD`. */
  published: string;
  url: string;
  /** `2026-09`. Absent for the draft. */
  version?: string;
}

const broken = (url: string, message: string) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url });

const wordsOf = (text: string) => visibleText(text).replace(/\s+/g, ' ').trim();

/** Reads a row: what it is, the edition's name and link, and its date. */
function editionIn(cells: readonly string[], href: string): Edition {
  const [mark, name = '', printedDate = ''] = cells;
  const [, folder = ''] = /^\/([^/]+)\/?$/.exec(URL.parse(href, LIST_URL)?.pathname ?? '') ?? [];
  const isDraft = folder === 'draft';
  const version = isDraft ? undefined : isoDate(folder);
  // `Thu, Nov 12, 2026`.
  const published = isoDate(printedDate.replace(/^[a-z]+, /i, ''));
  if (published === undefined || (version === undefined && !isDraft)) {
    throw broken(LIST_URL, `GraphQL's list has a row that can't be read: ${cells.join(' | ')}.`);
  }
  return {
    isLatest: mark === 'Latest Release',
    name,
    published,
    // An address without the final slash is sent on to the one with it.
    url: `${LIST_URL}${folder}/`,
    ...(version !== undefined && { version }),
  };
}

/** The releases on the list, newest first, and the draft. */
function editionsIn(html: string): { draft: Edition; latest: Edition; releases: Edition[] } {
  const editions: Edition[] = [];
  let cells: string[] = [];
  let href: string | undefined;
  const isWhole = walkHtml(html, {
    open({ attributes, tag }) {
      if (tag === 'tr') {
        cells = [];
        href = undefined;
      }
      if (tag === 'td') cells.push('');
      // The first link is the edition, and the next one its release notes.
      if (tag === 'a') href ??= attributes.get('href');
      return;
    },
    close({ tag }) {
      if (tag !== 'tr' || cells.length === 0) return;
      editions.push(editionIn(cells.map(wordsOf), href ?? ''));
    },
    text(piece) {
      const last = cells.length - 1;
      if (last >= 0) cells[last] += piece;
    },
  });
  const releases = editions
    .filter(({ version }) => version !== undefined)
    .toSorted((a, b) => b.published.localeCompare(a.published, 'en'));
  if (!isWhole || releases.length < LEAST_RELEASES) {
    throw broken(LIST_URL, `GraphQL's list came back with ${releases.length} releases.`);
  }
  const [draft, ...otherDrafts] = editions.filter(({ version }) => version === undefined);
  const [latest, ...otherLatest] = releases.filter(({ isLatest }) => isLatest);
  if (!draft || !latest || otherDrafts.length > 0 || otherLatest.length > 0) {
    throw broken(LIST_URL, "GraphQL's list doesn't mark one latest release and one draft.");
  }
  return { draft, latest, releases };
}

const idOf = ({ version }: Edition) => (version === undefined ? DRAFT : `${SERIES}-${version}`);

function toEntry(edition: Edition, latest: Edition): ListedEntry {
  const { name, published, url, version } = edition;
  const id = idOf(edition);
  const title = `GraphQL ${name}`;
  const common = {
    id,
    body: 'graphql',
    title,
    series: SERIES,
    published,
    url,
    textUrl: url,
    indexable: true,
  } as const;
  if (version === undefined) {
    return { ...common, aliases: ['GraphQL', 'GraphQL draft'], status: 'Working Draft' };
  }
  const inForce = idOf(latest);
  return {
    ...common,
    aliases: ['GraphQL', name.replace(' ', '')],
    status: 'Release',
    version,
    ...(id === inForce
      ? { seriesDefault: true, newerInSeries: [DRAFT] }
      : { editionInForce: inForce, newerInSeries: [inForce] }),
  };
}

async function loadEditions(have: SourceStamp | undefined, io: SourceIo): Promise<ListLoad> {
  const answer = await io.http.text({ url: LIST_URL, have }, io);
  if (answer.state === 'unchanged') return answer;
  const { draft, latest, releases } = editionsIn(answer.body);
  const entries = [...releases, draft].map((edition) => toEntry(edition, latest));
  return { state: 'loaded', stamp: answer.stamp, entries };
}

/** Reads the answer for an edition, whose page must be that edition and whole. */
function sectionsIn(
  answer: HttpBody<Uint8Array>,
  { id, title }: CatalogEntry,
  url: string,
): ParsedSection[] {
  if (canonicalUrl(answer.url) !== canonicalUrl(url)) {
    throw broken(url, `The address of ${id} leads to ${answer.url}.`);
  }
  const html = decodeHtml(answer.body, answer.contentType);
  if (!isSpecMd(html)) throw broken(url, `The page at ${url} is not a specification.`);
  const document = readHtml([{ html, url }], specMd);
  if (!document.complete) throw broken(url, `The page of ${id} was cut off.`);
  // "September 2026 Edition", "Working Draft – October 2016", and for the draft "Current Working Draft".
  const printed = document.sections.find(({ role }) => role === 'front')?.blocks[0]?.text ?? '';
  const name = id === DRAFT ? 'Current Working Draft' : title.replace(/^GraphQL /, '');
  if (!printed.includes(name)) {
    throw broken(url, `The page for ${id} is "${document.title}", "${printed}".`);
  }
  return document.sections;
}

async function read({ entry, have, version }: ReadRequest, io: SourceIo): Promise<ReadResult> {
  const { currency, id, published, textUrl: url } = entry;
  // An older text of the draft has no page.
  if (version && !version.isLatest) return { state: 'no_such_version' };
  const name = entry.version ?? published;
  if (url === undefined || name === undefined) {
    throw new Error(`${id} has no address or no date in the catalog.`);
  }
  const answer = await io.http.bytes({ url, have, expect: [404] }, io);
  if (answer.state === 'unchanged') return { state: 'unchanged' };
  if (answer.state === 'status') return { state: 'unreadable', why: 'broken_link' };
  const sections = sectionsIn(answer, entry, url);
  const notices = documentNotices(sections);
  // Facebook gave the releases before 2018 under the BSD licence, whose text is on the title page.
  const isBsd = notices.legal?.includes('Redistribution and use in source and binary forms');
  return {
    state: 'read',
    document: {
      entryId: id,
      version: name,
      isLatest: true,
      partial: false,
      sections,
      stamp: answer.stamp,
      statusText: [currency.status, published].filter(Boolean).join(', '),
      ...notices,
      ...(isBsd && { licence: { name: 'BSD 3-Clause', url } }),
    },
  };
}

/** The releases of the GraphQL specification, each with one text that never changes, and the working draft, which does. */
export const graphqlAdapter: SourceAdapter = {
  parserVersion: 1,
  lists: [{ id: LIST, bodies: ['graphql'], ids: /^GRAPHQL(?:-|$)/i, refreshHours: 24 }],
  loadList(id, have, io) {
    return id === LIST
      ? loadEditions(have, io)
      : Promise.reject(new Error(`The GraphQL source has no list "${id}".`));
  },
  read,
};
