/**
 * @fileoverview The source for WHATWG's living standards: the list of them, the text of each as it is now, at a commit, or as a Review Draft, and the commits between two texts.
 * @module src/services/sources/whatwg
 */

import { z } from '@cyanheads/mcp-ts-core';
import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type {
  CatalogEntry,
  DocumentVersion,
  KeywordConvention,
  ParsedDocument,
  ParsedSection,
  SourceStamp,
} from '../../domain/model.js';
import { canonicalUrl } from '../../domain/reference/urls.js';
import { isoDate } from '../../domain/reference/versions.js';
import { nameKey } from '../../domain/text.js';
import { documentNotices } from './shared/document-notices.js';
import { isCommit } from './shared/github.js';
import { contentsLinks, readPageSet } from './shared/html-pages.js';
import { type HtmlDocument, type HtmlPage, readHtml } from './shared/html-reader.js';
import { decodeHtml } from './shared/html-walk.js';
import { bikeshed } from './shared/profiles/bikeshed.js';
import type {
  ListedEntry,
  ListLoad,
  ReadRequest,
  ReadResult,
  SourceAdapter,
  SourceIo,
  StatedChange,
} from './source-adapter.js';

const LIST = 'whatwg';
const INDEX = 'https://raw.githubusercontent.com/w3c/webref/main/ed/index.json';
const API = 'https://api.github.com/repos/whatwg';

/** Fewer than these are a broken list: there were 27 standards in December 2026. */
const LEAST_STANDARDS = 20;
/** The HTML Standard's contents linked 60 pages then. */
const LEAST_PAGES = 45;
/** GitHub's largest page. */
const COMMITS = 100;

/**
 * How a standard that says nothing of its keywords means them: as the Infra Standard does, for "any document that uses this standard".
 *
 * These are its paragraphs in § 2.1 and the first of § 3.1, kept here so that no text waits for another one to be read.
 */
const INFRA_CONVENTION: KeywordConvention = {
  caseRule: 'any',
  url: 'https://infra.spec.whatwg.org/#conformance',
  quote:
    'The keywords "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" are to be interpreted as described in RFC 2119. [RFC2119]\nThese keywords have equivalent meaning when written in lowercase and cannot appear in non-normative content.\nAll of the above is applicable to both this standard and any document that uses this standard. Documents using this standard are encouraged to limit themselves to "must", "must not", "should", and "may", and to use these in their lowercase form as that is generally considered to be more readable.\nAlgorithms, and requirements phrased in the imperative as part of algorithms (such as "strip any leading spaces" or "return false") are to be interpreted with the meaning of the keyword (e.g., "must") used in introducing the algorithm or step. If no such keyword is used, must is implied.',
};

const broken = (url: string, message: string, cause?: unknown) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url }, { cause });

const Index = z.object({ results: z.array(z.looseObject({ organization: z.string() })) });
const Standards = z.array(
  z.object({
    /** `21 December 2026`. */
    date: z.string(),
    nightly: z.object({ status: z.string().min(1) }),
    /** The commit. Absent for the HTML Standard, whose generator doesn't write it. */
    revision: z
      .string()
      .regex(/^[0-9a-f]{40}$/)
      .nullish(),
    shortname: z.string().regex(/^[a-z0-9-]+$/),
    shortTitle: z.string().min(1),
    title: z.string().min(1),
    url: z.url(),
  }),
);
type Standard = z.infer<typeof Standards>[number];

function toEntry(standard: Standard): ListedEntry {
  const { nightly, revision, shortname, shortTitle, title, url } = standard;
  const published = isoDate(standard.date);
  if (published === undefined) {
    throw broken(INDEX, `Webref's date for ${title} can't be read: ${standard.date}.`);
  }
  const { hostname, pathname } = new URL(url);
  const id = `whatwg-${shortname}`;
  return {
    id,
    body: 'whatwg',
    // A second page on a host is not what the host's name means.
    aliases: [shortTitle, ...(pathname.endsWith('.html') ? [] : [hostname])],
    title,
    series: id,
    seriesDefault: true,
    published,
    status: nightly.status,
    url,
    textUrl: url,
    indexable: true,
    ...(revision && { version: revision }),
  };
}

async function loadStandards(have: SourceStamp | undefined, io: SourceIo): Promise<ListLoad> {
  const answer = await io.http.json({ url: INDEX, have }, io);
  if (answer.state === 'unchanged') return answer;
  const index = Index.safeParse(answer.body);
  if (!index.success) throw broken(INDEX, "Webref's index can't be read.", index.error);
  const rows = index.data.results.filter(({ organization }) => organization === 'WHATWG');
  const standards = Standards.safeParse(rows);
  if (!standards.success) {
    throw broken(INDEX, "Webref's rows for WHATWG can't be read.", standards.error);
  }
  if (rows.length < LEAST_STANDARDS) {
    throw broken(INDEX, `Webref's index came back with only ${rows.length} WHATWG standards.`);
  }
  return { state: 'loaded', stamp: answer.stamp, entries: standards.data.map(toEntry) };
}

const addressOf = ({ textUrl, url }: CatalogEntry) => textUrl ?? url;

/** The HTML Standard. The others are one page. */
const isMultipage = (url: string) => new URL(url).pathname === '/multipage/';

/** `fetch` of `https://fetch.spec.whatwg.org/`, which is the name of its repository too. */
const repositoryOf = (entry: CatalogEntry) => new URL(addressOf(entry)).hostname.split('.')[0];

/** Where an older text is. A snapshot of the HTML Standard is one page. */
function snapshotUrl(entry: CatalogEntry, folder: string): string {
  const { origin, pathname } = new URL(addressOf(entry));
  return `${origin}/${folder}/${/[^/]+\.html$/.exec(pathname)?.[0] ?? ''}`;
}

const commitUrl = (entry: CatalogEntry, sha: string) =>
  snapshotUrl(entry, `commit-snapshots/${sha}`);

/** The commit a page was made from, as its link to the snapshot or its generator gives it. */
const commitOf = (html: string): string | undefined =>
  /\/commit-snapshots\/([0-9a-f]{40})\//.exec(html)?.[1] ??
  /<meta content="?([0-9a-f]{40})"? name="?revision\b/.exec(html)?.[1];

/** `Living Standard — Last Updated 21 December 2026`, from above the first heading. */
function statusLine(sections: readonly ParsedSection[]): string | undefined {
  const front = sections.find(({ role }) => role === 'front');
  return front?.blocks.find(({ text }) => /\b\d{1,2} \p{L}+ \d{4}$/u.test(text))?.text;
}

const dateIn = (line = '') => isoDate(/\d{1,2} \p{L}+ \d{4}$/u.exec(line)?.[0] ?? '');

/** Fails unless the page is the standard that was asked for. */
function checkName(document: HtmlDocument, entry: CatalogEntry, url: string): void {
  const names = new Set([entry.title, ...entry.aliases].map(nameKey));
  const { pageTitle = '', title = '' } = document;
  if (names.has(nameKey(title)) || names.has(nameKey(pageTitle))) return;
  throw broken(url, `The page for ${entry.id} is another one, "${title || pageTitle}".`);
}

/** Whether something follows the text of the last section: the scripts that Bikeshed puts there, or the end tag that closes the page. No page has `</html>`. */
function isClosed(html: string): boolean {
  const lastHeading = Math.max(...['<h2', '<h3', '<h4'].map((tag) => html.lastIndexOf(tag)));
  return html.includes('<script', lastHeading) || /<\/[a-z][a-z0-9]*>$/i.test(html.trimEnd());
}

/** Fails when the page ends inside its last section, or before the last one that its own contents name. */
function checkEnd(
  { sections }: HtmlDocument,
  html: string,
  entry: CatalogEntry,
  url: string,
): void {
  if (!isClosed(html)) throw broken(url, `The page of ${entry.id} was cut off.`);
  const contents = sections.findLast(({ blocks, role }) => role === 'toc' && blocks.length > 0);
  const last = contents?.blocks.at(-1)?.text;
  const isThere = ({ heading, number }: ParsedSection) =>
    last === heading || last === `${number} ${heading}`;
  if (last === undefined || sections.some(isThere)) return;
  throw broken(url, `The page of ${entry.id} was cut off before "${last}".`);
}

function toDocument(
  entry: CatalogEntry,
  read: Pick<ParsedDocument, 'isLatest' | 'partial' | 'sections' | 'stamp' | 'version'>,
): ParsedDocument {
  const notices = documentNotices(read.sections);
  return {
    entryId: entry.id,
    ...read,
    statusText: statusLine(read.sections) ?? entry.currency.status,
    ...notices,
    convention: notices.convention ?? INFRA_CONVENTION,
  };
}

/** The address of every id of the HTML Standard, by its own file for old links. An empty name is the first page. */
async function pagesOfIds(base: string, io: SourceIo): Promise<ReadonlyMap<string, string>> {
  const url = `${base}fragment-links.json`;
  const { body } = await io.http.json({ url }, io);
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw broken(url, "The HTML Standard's list of its ids can't be read.");
  }
  const pages = new Map<string, string>();
  for (const [id, name] of Object.entries(body)) {
    if (typeof name !== 'string') {
      throw broken(url, "The HTML Standard's list of its ids can't be read.");
    }
    pages.set(id, name === '' ? base : `${base}${name}.html`);
  }
  return pages;
}

/** The HTML Standard as it is now, from its pages. */
async function readPages(
  { addresses = [], entry }: ReadRequest,
  first: HtmlPage & { stamp: SourceStamp; version: string },
  opening: HtmlDocument,
  io: SourceIo,
): Promise<ReadResult> {
  const { stamp, url, version } = first;
  const contents = contentsLinks(first);
  const count = new Set(contents.map(({ page }) => page)).size;
  if (count < LEAST_PAGES) {
    throw broken(url, `The contents of ${entry.id} came back with only ${count} pages.`);
  }
  const updated = statusLine(opening.sections);
  const { partial, sections } = await readPageSet(
    {
      first,
      contents,
      profile: bikeshed,
      pageOfIds: () => pagesOfIds(url, io),
      check(page, document) {
        const line = statusLine(document.sections);
        if (line !== updated) {
          throw broken(
            page.url,
            `${entry.id} changed while it was read: ${updated}, then ${line}.`,
          );
        }
        // Each page ends with the links to those beside it.
        if (!page.html.trimEnd().endsWith('</nav>')) {
          throw broken(page.url, `A page of ${entry.id} was cut off.`);
        }
      },
    },
    addresses,
    io,
  );
  const document = toDocument(entry, { version, isLatest: true, partial, sections, stamp });
  return { state: 'read', document };
}

/** The text as it is now. */
async function readLiving(request: ReadRequest, io: SourceIo): Promise<ReadResult> {
  const { entry, have } = request;
  const url = addressOf(entry);
  const answer = await io.http.bytes({ url, have, expect: [404] }, io);
  if (answer.state === 'unchanged') return { state: 'unchanged' };
  if (answer.state === 'status') return { state: 'unreadable', why: 'broken_link' };
  if (canonicalUrl(answer.url) !== canonicalUrl(url)) {
    throw broken(url, `The address of ${entry.id} leads to ${answer.url}.`);
  }
  const page = { html: decodeHtml(answer.body, answer.contentType), url };
  const document = readHtml([page], bikeshed);
  checkName(document, entry, url);
  const version = commitOf(page.html);
  if (version === undefined) throw broken(url, `The page of ${entry.id} doesn't name its commit.`);
  const { stamp } = answer;
  if (isMultipage(url)) return readPages(request, { ...page, stamp, version }, document, io);
  checkEnd(document, page.html, entry, url);
  const { sections } = document;
  return {
    state: 'read',
    document: toDocument(entry, { version, isLatest: true, partial: false, sections, stamp }),
  };
}

/** The whole id of a commit from its first digits, which the addresses of snapshots don't take. One API request. Undefined when no commit has them. */
async function wholeCommit(
  entry: CatalogEntry,
  start: string,
  io: SourceIo,
): Promise<string | undefined> {
  const url = `${API}/${repositoryOf(entry)}/commits/${start}`;
  const accept = 'application/vnd.github.sha';
  const answer = await io.http.text({ url, accept, expect: [404, 422] }, io);
  if (answer.state === 'status') return undefined;
  const commit = answer.body.trim();
  if (!isCommit(commit)) throw broken(url, `GitHub gave no commit for ${start}.`);
  return commit;
}

/** The text at a commit, or a Review Draft by its month. */
async function readOlder(entry: CatalogEntry, name: string, io: SourceIo): Promise<ReadResult> {
  const isReviewDraft = /^\d{4}-\d{2}$/.test(name);
  if (!isReviewDraft && !/^[0-9a-f]{7,40}$/.test(name)) return { state: 'no_such_version' };
  // WHATWG asks crawlers to leave these texts alone, so only a call that names one reads it.
  if (io.priority === 'fill') return { state: 'unreadable', why: 'no_text' };
  const version = isReviewDraft || isCommit(name) ? name : await wholeCommit(entry, name, io);
  if (version === undefined) return { state: 'no_such_version' };
  const url = isReviewDraft
    ? snapshotUrl(entry, `review-drafts/${version}`)
    : commitUrl(entry, version);
  const answer = await io.http.bytes({ url, expect: [404] }, io);
  if (answer.state === 'status') return { state: 'no_such_version' };
  if (canonicalUrl(answer.url) !== canonicalUrl(url)) {
    throw broken(url, `The address of ${entry.id} at ${version} leads to ${answer.url}.`);
  }
  const html = decodeHtml(answer.body, answer.contentType);
  const document = readHtml([{ html, url }], bikeshed);
  checkName(document, entry, url);
  checkEnd(document, html, entry, url);
  const { sections } = document;
  const line = statusLine(sections);
  const isAsked = isReviewDraft
    ? /^Review Draft\b/.test(line ?? '') && dateIn(line)?.startsWith(version) === true
    : html.includes(version) || commitOf(html) === undefined;
  if (!isAsked) throw broken(url, `The page for ${entry.id} at ${version} is of another version.`);
  const { stamp } = answer;
  return {
    state: 'read',
    document: toDocument(entry, { version, isLatest: false, partial: false, sections, stamp }),
  };
}

const Commits = z.array(
  z.object({
    sha: z.string().regex(/^[0-9a-f]{40}$/),
    html_url: z.url(),
    commit: z.object({
      committer: z.object({ date: z.iso.datetime() }),
      message: z.string(),
    }),
  }),
);

async function readCommits(
  repository: string | undefined,
  query: Record<string, string>,
  io: SourceIo,
): Promise<z.infer<typeof Commits>> {
  const url = `${API}/${repository}/commits?${new URLSearchParams(query)}`;
  const { body } = await io.http.json({ url }, io);
  const parsed = Commits.safeParse(body);
  if (!parsed.success) {
    throw broken(url, `GitHub's list of commits to ${repository} can't be read.`, parsed.error);
  }
  return parsed.data;
}

/** The last commit up to the end of the day, by the date it was committed and not the one it was written. Of today, it is the text as it is now. */
async function versionAt(
  entry: CatalogEntry,
  date: string,
  io: SourceIo,
): Promise<DocumentVersion | undefined> {
  const latest = entry.version ?? entry.published;
  if (latest !== undefined && date >= new Date().toISOString().slice(0, 10)) {
    const { published, textUrl, url } = entry;
    return {
      version: latest,
      isLatest: true,
      url,
      ...(published !== undefined && { published }),
      ...(textUrl !== undefined && { textUrl }),
    };
  }
  const query = { until: `${date}T23:59:59Z`, per_page: '1' };
  const [found] = await readCommits(repositoryOf(entry), query, io);
  if (found === undefined) return undefined;
  const url = commitUrl(entry, found.sha);
  return {
    version: found.sha,
    published: found.commit.committer.date.slice(0, 10),
    isLatest: found.sha === entry.version,
    url,
    textUrl: url,
  };
}

/** The day before a text was made: its page gives a date without a time zone. */
function sinceDate({ statusText }: ParsedDocument): string | undefined {
  const date = dateIn(statusText);
  if (date === undefined) return undefined;
  return new Date(Date.parse(`${date}T00:00:00Z`) - 24 * 60 * 60 * 1000).toISOString();
}

/** The commits after the older text, newest first, 100 at most. */
async function statedChanges(
  older: ParsedDocument,
  newer: ParsedDocument,
  io: SourceIo,
): Promise<{ changes: StatedChange[]; more?: string }> {
  // `whatwg-bluetooth-scanning` is a file in the repository of Web Bluetooth.
  const page = newer.sections.find(({ url }) => URL.canParse(url))?.url ?? '';
  const repository = URL.canParse(page) ? new URL(page).hostname.split('.')[0] : undefined;
  const since = sinceDate(older);
  const until = dateIn(newer.statusText);
  if (repository === undefined || since === undefined) return { changes: [] };
  const found = await readCommits(
    repository,
    {
      since,
      per_page: String(COMMITS),
      // A Review Draft names no commit.
      ...(isCommit(newer.version)
        ? { sha: newer.version }
        : until !== undefined && { until: `${until}T23:59:59Z` }),
    },
    io,
  );
  const end = found.findIndex(({ sha }) => sha === older.version);
  const changes = (end === -1 ? found : found.slice(0, end)).map(({ commit, html_url: url }) => {
    const [title = '', ...rest] = commit.message.split('\n');
    return { title: title.trim(), text: rest.join('\n').trim(), url };
  });
  if (end !== -1 || found.length < COMMITS) return { changes };
  const isComparable = isCommit(older.version) && isCommit(newer.version);
  const all = `https://github.com/whatwg/${repository}`;
  return {
    changes,
    more: isComparable
      ? `${all}/compare/${older.version}...${newer.version}`
      : `${all}/commits/main/?since=${since.slice(0, 10)}`,
  };
}

/** WHATWG's standards. Each is edited in place, and an older text is a version of its entry: a commit, or a Review Draft by its month. */
export const whatwgAdapter: SourceAdapter = {
  parserVersion: 1,
  lists: [{ id: LIST, bodies: ['whatwg'], refreshHours: 24 }],
  loadList(id, have, io) {
    return id === LIST
      ? loadStandards(have, io)
      : Promise.reject(new Error(`The WHATWG source has no list "${id}".`));
  },
  read(request, io) {
    const { entry, version } = request;
    return version === undefined || version.isLatest
      ? readLiving(request, io)
      : readOlder(entry, version.version.toLowerCase(), io);
  },
  versionAt,
  statedChanges,
};
