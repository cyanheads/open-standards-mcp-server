/**
 * @fileoverview The source for the GraphQL specification: the list of its releases and the working draft, and the text of one of them from its page.
 * @module src/services/sources/graphql
 */

import type { CatalogEntry, ParsedSection, SourceStamp } from '../../domain/model.js';
import { isoDate } from '../../domain/reference/versions.js';
import { broken } from './shared/broken.js';
import { documentNotices } from './shared/document-notices.js';
import { type FetchedPage, fetchPage } from './shared/fetch-page.js';
import { readHtml, visibleText } from './shared/html-reader.js';
import { walkHtml } from './shared/html-walk.js';
import { oneLine } from './shared/one-line.js';
import { isSpecMd, specMd } from './shared/profiles/spec-md.js';
import type {
  ListedEntry,
  ListLoad,
  ReadRequest,
  ReadResult,
  SourceAdapter,
  SourceIo,
} from './source-adapter.js';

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
      editions.push(
        editionIn(
          cells.map((cell) => oneLine(visibleText(cell))),
          href ?? '',
        ),
      );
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

/** Reads the page of an edition, which must be that edition and whole. */
function sectionsIn(page: FetchedPage, { id, title }: CatalogEntry): ParsedSection[] {
  const { html, url } = page;
  if (!isSpecMd(html)) throw broken(url, `The page at ${url} is not a specification.`);
  const document = readHtml([page], specMd);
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
  const page = await fetchPage({ name: id, url, have }, io);
  if (page.state !== 'ok') return page;
  const sections = sectionsIn(page, entry);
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
      stamp: page.stamp,
      statusText: [currency.status, published].filter(Boolean).join(', '),
      ...notices,
      ...(isBsd && { licence: { name: 'BSD 3-Clause', url } }),
    },
  };
}

/** The releases of the GraphQL specification, each with one text that never changes, and the working draft, which does. */
export const graphqlAdapter: SourceAdapter = {
  parserVersion: 2,
  lists: [{ id: 'graphql', bodies: ['graphql'], ids: /^GRAPHQL(?:-|$)/i, refreshHours: 24 }],
  loadList: (_id, have, io) => loadEditions(have, io),
  read,
};
