/**
 * @fileoverview The source for the OpenID Foundation: the list of its specifications, the versions of each, and the text of one version from its page.
 * @module src/services/sources/openid
 */

import type { CatalogEntry, DocumentVersion } from '../../domain/model.js';
import { canonicalUrl } from '../../domain/reference/urls.js';
import {
  broken,
  FINAL,
  IMPLEMENTERS_DRAFT,
  type ListedPage,
  loadOpenIdList,
  pageAt,
  readPagesOf,
} from './openid/list.js';
import {
  isAbout,
  readSpecificationPage,
  type SpecificationPage,
  statusOf,
  versionOf,
} from './openid/page.js';
import { documentNotices } from './shared/document-notices.js';
import { decodeHtml } from './shared/html-walk.js';
import type {
  HttpBody,
  ListedEntry,
  ReadRequest,
  ReadResult,
  SourceAdapter,
  SourceIo,
} from './source-adapter.js';

/** Reads the answer for an address, which must be the specification itself. */
function pageIn(
  answer: HttpBody<Uint8Array>,
  { entry, url }: { entry: Pick<CatalogEntry, 'id' | 'title'>; url: string },
): SpecificationPage | { newId: string } {
  if (canonicalUrl(answer.url) !== canonicalUrl(url)) {
    throw broken(url, `The address of ${entry.id} leads to ${answer.url}.`);
  }
  const page = readSpecificationPage(decodeHtml(answer.body, answer.contentType), url);
  if (!('newId' in page) && !isAbout(page, entry)) {
    throw broken(url, `The page for ${entry.id} is "${page.title}".`);
  }
  return page;
}

/** The date of a specification, and the title of one that the list only cites. A page can also say that its specification has a new name. */
async function detail(
  target: { entry: CatalogEntry } | { id: string },
  io: SourceIo,
): Promise<ListedEntry | undefined> {
  if ('id' in target) return undefined;
  const { currency, detailReadAt: _, ...entry } = target.entry;
  const { id, textUrl: url } = entry;
  if (url === undefined) return undefined;
  const answer = await io.http.bytes({ url, expect: [404] }, io);
  if (answer.state === 'status') return undefined;
  const page = pageIn(answer, { entry, url });
  const { status } = currency;
  if ('newId' in page) return { ...entry, status, supersededBy: [page.newId] };
  const { published, title } = page;
  return {
    ...entry,
    status,
    title: entry.title === id ? title : entry.title,
    ...(published !== undefined && { published }),
  };
}

type VersionPage = Pick<ListedPage, 'status' | 'suffix' | 'url'>;

/** What a page is as a version of its specification. Undefined when it isn't there. */
async function readVersion(
  entry: CatalogEntry,
  { status, suffix, url }: VersionPage,
  io: SourceIo,
): Promise<DocumentVersion | undefined> {
  const answer = await io.http.bytes({ url, expect: [404] }, io);
  const page = answer.state === 'status' ? undefined : pageIn(answer, { entry, url });
  if (page === undefined || 'newId' in page) return undefined;
  const { published } = page;
  const version = versionOf(page, suffix, status);
  return {
    version,
    isLatest: url === entry.textUrl,
    status: statusOf(version, status),
    url,
    textUrl: url,
    ...(published !== undefined && { published }),
  };
}

const numberOf = (kind: 'errata' | 'id', { version }: DocumentVersion) =>
  version.startsWith(kind) ? Number(version.slice(kind.length)) : 0;

/** The pages of the errata sets and implementer's drafts before the highest one found, and of the final text before any errata. The list names only the newest of each, and the addresses of all follow one pattern. */
function earlierPages(id: string, found: readonly DocumentVersion[]): VersionPage[] {
  const highest = (kind: 'errata' | 'id') =>
    Math.max(0, ...found.map((version) => numberOf(kind, version)));
  const names: string[] = [];
  for (let set = highest('errata') - 1; set >= 0; set--) {
    names.push(set === 0 ? 'final' : `errata${set}`);
  }
  for (let draft = highest('id') - 1; draft > 0; draft--) names.push(`id${draft}`);
  return names
    .filter((name) => !found.some(({ version }) => version === name))
    .map((name) => ({
      status: name.startsWith('id') ? IMPLEMENTERS_DRAFT : FINAL,
      suffix: name,
      url: `https://openid.net/specs/${id}-${name.replace('id', 'ID')}.html`,
    }));
}

/** Finished texts by their errata sets, then drafts. */
const stageOf = (version: DocumentVersion) =>
  version.version === 'final' ? 0 : numberOf('errata', version) || -1;

/** Whether two pages were printed on one day, which makes them one text of their specification. A month alone doesn't tell. */
const isSameDay = (a: DocumentVersion, b: DocumentVersion | undefined) =>
  a.published?.length === 10 && a.published === b?.published;

/** Every version that OpenID still has a page of, each under the name the page gives itself. The latest draft can stand there as an implementer's draft too: then both are the latest. */
async function versions(entry: CatalogEntry, io: SourceIo): Promise<DocumentVersion[]> {
  const found: DocumentVersion[] = [];
  const add = async (page: VersionPage) => {
    const version = await readVersion(entry, page, io);
    if (version === undefined) return;
    // After the latest, the page without a suffix can hold the text of one that has it.
    const isCopy = page.suffix === undefined;
    const isKnown = found.some(
      (other) => other.version === version.version || (isCopy && isSameDay(other, version)),
    );
    if (!isKnown) found.push(version);
  };
  for (const page of await readPagesOf(entry.id, io)) await add(page);
  for (const page of earlierPages(entry.id, found)) await add(page);
  const latest = found.find(({ isLatest }) => isLatest);
  return found
    .map((version) => (isSameDay(version, latest) ? { ...version, isLatest: true } : version))
    .toSorted(
      (a, b) =>
        stageOf(b) - stageOf(a) || (b.published ?? '').localeCompare(a.published ?? '', 'en'),
    );
}

async function read({ entry, have, version }: ReadRequest, io: SourceIo): Promise<ReadResult> {
  const { id, textUrl } = entry;
  const url = version ? version.textUrl : textUrl;
  if (url === undefined) return { state: 'no_such_version' };
  const isLatest = url === textUrl;
  const answer = await io.http.bytes({ url, have, expect: [404] }, io);
  if (answer.state === 'unchanged') return { state: 'unchanged' };
  if (answer.state === 'status') {
    return isLatest ? { state: 'unreadable', why: 'broken_link' } : { state: 'no_such_version' };
  }
  const page = pageIn(answer, { entry, url });
  if ('newId' in page) return { state: 'unreadable', why: 'no_text' };

  const listed = version?.status ?? entry.currency.status;
  const name = versionOf(page, pageAt(url)?.suffix, listed);
  if (version !== undefined && version.version !== name) {
    throw broken(url, `The page for ${id} at ${version.version} holds ${name}.`);
  }
  const { published, sections } = page;
  return {
    state: 'read',
    document: {
      entryId: id,
      version: name,
      isLatest,
      partial: false,
      sections,
      stamp: answer.stamp,
      statusText: [statusOf(name, listed), published].filter(Boolean).join(', '),
      ...documentNotices(sections),
    },
  };
}

/** OpenID's specifications. Their versions are drafts, the final text, and the texts with a set of errata merged in. */
export const openidAdapter: SourceAdapter = {
  parserVersion: 1,
  lists: [{ id: 'openid', bodies: ['openid'], refreshHours: 24 }],
  loadList(id, have, io) {
    return id === 'openid'
      ? loadOpenIdList(have, io)
      : Promise.reject(new Error(`The OpenID source has no list "${id}".`));
  },
  detail,
  versions,
  read,
};
