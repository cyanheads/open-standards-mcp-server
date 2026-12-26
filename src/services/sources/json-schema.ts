/**
 * @fileoverview The source for JSON Schema: the Core, Validation, and Hyper-Schema documents of each release, and the text of one from its page, or from the PDF or text file that a few have in place of one.
 * @module src/services/sources/json-schema
 */

import type {
  Block,
  CatalogEntry,
  DocumentVersion,
  ParsedSection,
  SourceStamp,
} from '../../domain/model.js';
import { isoDate, versionName } from '../../domain/reference/versions.js';
import { broken } from './shared/broken.js';
import { documentNotices } from './shared/document-notices.js';
import { type FetchedPage, fetchPage } from './shared/fetch-page.js';
import { readHtml, visibleText } from './shared/html-reader.js';
import { walkHtml } from './shared/html-walk.js';
import { oneLine } from './shared/one-line.js';
import { readPagedText } from './shared/page-text.js';
import { readPdf } from './shared/pdf-reader.js';
import { xml2rfcProfile } from './shared/profiles/xml2rfc-legacy.js';
import type {
  ListedEntry,
  ListLoad,
  ReadRequest,
  ReadResult,
  SourceAdapter,
  SourceIo,
} from './source-adapter.js';

const LIST_URL = 'https://json-schema.org/specification-links';

/** Releases are never taken back, so that fewer documents than there were in December 2026 are a broken list. */
const LEAST_DOCUMENTS = 26;

/** The heading over the releases, each of which has a heading of its own. */
const RELEASES = 'Published Drafts';

interface Part {
  /** Its part of an id. */
  code: 'CORE' | 'VALIDATION' | 'HYPERSCHEMA';
  /** What the end of a file name has for it. Until draft-05 it was called `hyper-schema`. */
  file: RegExp;
  name: string;
}

const PARTS: readonly Part[] = [
  { code: 'CORE', name: 'JSON Schema Core', file: /-json-schema-\d\d$/ },
  { code: 'VALIDATION', name: 'JSON Schema Validation', file: /-json-schema-validation-\d\d$/ },
  {
    code: 'HYPERSCHEMA',
    name: 'JSON Hyper-Schema',
    file: /-json-(?:schema-hyperschema|hyper-schema)-\d\d$/,
  },
];

/** A document the list links to. */
interface ListedDocument {
  /** The publisher put a corrected printing in its place. */
  isObsolete: boolean;
  /** Its name as an Internet-Draft, which is on its title page too: `draft-bhutton-json-schema-01`. */
  name: string;
  part: Part;
  /** `2020-12`, `draft-07`. */
  release: string;
  /** Ends in `.pdf` or `.txt` for a file of that kind, and is a page's otherwise. */
  url: string;
}

interface Release {
  /** In the order of the list, the ones a corrected printing replaced included. */
  documents: ListedDocument[];
  /** `2020-12`, `draft-07`. */
  name: string;
  /** `Draft 2020-12`, `Draft 7`. */
  status: string;
}

const DOCUMENT = /^\/(?:draft\/(\d{4}-\d\d)|(draft-\d\d))\/([^/]+)\.(?:html|pdf|txt)$/;

/** The document an address leads to. Undefined for a schema, a page about a release, and an address on another host. */
function documentAt(href: string): Omit<ListedDocument, 'isObsolete'> | undefined {
  const address = URL.parse(href, LIST_URL);
  // A link into a document is one to its list of changes.
  if (address?.hostname !== 'json-schema.org' || address.hash !== '') return undefined;
  const [, dated, numbered, name = ''] = DOCUMENT.exec(address.pathname) ?? [];
  const release = dated ?? numbered;
  if (release === undefined) return undefined;
  const part = PARTS.find(({ file }) => file.test(name));
  if (part === undefined) {
    throw broken(LIST_URL, `JSON Schema's list has a document of an unknown kind, "${name}".`);
  }
  // The host sends an address that ends in `.html` on to the one without it.
  const url = `https://json-schema.org${address.pathname.replace(/\.html$/, '')}`;
  return { name, part, release, url };
}

/** A release by its heading: `2020-12`, `Draft 2019-09 (formerly known as Draft 8)`, `Draft 7`. */
function releaseNamed(heading: string): Release {
  const printed = heading.replace(/ \(.*\)$/, '');
  const name = versionName('json-schema', 'JSONSCHEMA', printed) ?? '';
  if (!/^(?:\d{4}-\d\d|draft-\d\d)$/.test(name)) {
    throw broken(LIST_URL, `JSON Schema's list has a release named "${heading}".`);
  }
  return { name, status: `Draft ${printed.replace(/^Draft /, '')}`, documents: [] };
}

/** The releases on the list, newest first. A table above them links the same documents, each of which must have its place in a release. */
function releasesIn(html: string): Release[] {
  const releases: Release[] = [];
  const linked = new Set<string>();
  let isUnderReleases = false;
  let isObsolete = false;
  let heading = '';
  const isWhole = walkHtml(html, {
    open({ attributes, tag }) {
      if (/^h[1-4]$/.test(tag)) heading = '';
      const href = tag === 'a' ? attributes.get('href') : undefined;
      const document = href === undefined ? undefined : documentAt(href);
      if (document === undefined) return;
      linked.add(document.url);
      const release = isUnderReleases ? releases.at(-1) : undefined;
      if (release === undefined) return;
      if (release.name !== document.release) {
        throw broken(LIST_URL, `JSON Schema's list has ${document.name} under ${release.status}.`);
      }
      release.documents.push({ ...document, isObsolete });
      return;
    },
    close({ tag }) {
      if (!/^h[1-4]$/.test(tag)) return;
      const words = oneLine(visibleText(heading));
      if (tag === 'h1' || tag === 'h2') isUnderReleases = words === RELEASES;
      if (tag === 'h3' && isUnderReleases) releases.push(releaseNamed(words));
      isObsolete = tag === 'h4' && words.startsWith('Obsolete ');
    },
    text(piece) {
      heading += piece;
    },
  });
  if (!isWhole) throw broken(LIST_URL, "JSON Schema's list was cut off.");
  const placed = new Set(releases.flatMap(({ documents }) => documents.map(({ url }) => url)));
  if (placed.size < LEAST_DOCUMENTS) {
    throw broken(LIST_URL, `JSON Schema's list came back with ${placed.size} documents.`);
  }
  const unplaced = [...linked].find((url) => !placed.has(url));
  if (unplaced !== undefined) {
    throw broken(LIST_URL, `JSON Schema's list has ${unplaced} under no release.`);
  }
  for (const { documents, status } of releases) {
    const codes = documents.filter((each) => !each.isObsolete).map(({ part }) => part.code);
    if (codes.length > 0 && codes.length === new Set(codes).size) continue;
    throw broken(LIST_URL, `JSON Schema's list has ${codes.join(', ') || 'nothing'} as ${status}.`);
  }
  return releases;
}

const seriesOf = ({ code }: Part) => `JSONSCHEMA-${code}`;

/** One entry for each document of each release. The newest release that has a part is the one in force for it, which for Hyper-Schema isn't the newest of all. */
function toEntries(releases: readonly Release[]): ListedEntry[] {
  const inForce = new Map<string, string>();
  return releases.flatMap(({ documents, name: release, status }) =>
    documents
      .filter(({ isObsolete }) => !isObsolete)
      .map(({ name, part, url }): ListedEntry => {
        const series = seriesOf(part);
        const id = `${series}-${release}`;
        const newest = inForce.get(series);
        if (newest === undefined) inForce.set(series, id);
        return {
          id,
          body: 'json-schema',
          aliases: [`${part.name} ${status}`, `${part.name} ${release}`, name],
          title: `${part.name} ${status}`,
          series,
          version: release,
          status,
          url,
          textUrl: url,
          indexable: true,
          ...(newest === undefined
            ? { seriesDefault: true }
            : { editionInForce: newest, newerInSeries: [newest] }),
        };
      }),
  );
}

/** `JSONSCHEMA-2020-12` for the two documents people mean by a release. */
function toGroups(entries: readonly ListedEntry[]): { id: string; members: string[] }[] {
  const ids = new Set(entries.map(({ id }) => id));
  const releases = new Set(entries.map(({ version }) => version));
  return [...releases]
    .map((release) => ({
      id: `JSONSCHEMA-${release}`,
      members: [`JSONSCHEMA-CORE-${release}`, `JSONSCHEMA-VALIDATION-${release}`],
    }))
    .filter(({ members }) => members.every((id) => ids.has(id)));
}

async function loadReleases(have: SourceStamp | undefined, io: SourceIo): Promise<ListLoad> {
  const answer = await io.http.text({ url: LIST_URL, have }, io);
  if (answer.state === 'unchanged') return answer;
  const entries = toEntries(releasesIn(answer.body));
  return { state: 'loaded', stamp: answer.stamp, entries, groups: toGroups(entries) };
}

/** The date on the title page: the line `Published:` since 2020-12, and the only line that is a date before. Draft 4 gives the year alone. */
function dateOf(sections: readonly ParsedSection[]): string | undefined {
  const lines = sections.filter(({ role }) => role === 'front').flatMap(({ blocks }) => blocks);
  for (const { text } of lines) {
    const date = isoDate(text.replace(/^Published:\n/, ''));
    if (date !== undefined) return date;
  }
  return undefined;
}

/** Core gives each of its terms a heading, and explains it in the first paragraph there. The section is "Definitions" or "Core terminology", and `definitions` is a keyword. A heading for several, such as "Root Schema and Subschemas", doesn't say which of them that paragraph is about. */
function markDefinitions(sections: readonly ParsedSection[]): void {
  const within = new Set<string>();
  for (const { blocks, heading, id, parent } of sections) {
    const isTerm = parent !== undefined && within.has(parent);
    if (isTerm || /^(?:Definitions|Core [Tt]erminology)$/.test(heading)) within.add(id);
    const [first] = blocks;
    if (!isTerm || first?.kind !== 'paragraph' || /, | and /.test(heading)) continue;
    first.kind = 'definition';
    first.terms = [heading];
  }
}

/** What the file of a document says, whichever kind it is. */
interface DocumentText {
  abstract?: string;
  published?: string;
  sections: ParsedSection[];
  title: string;
}

const nameAt = (url: string) => url.replace(/^.*\/|\.(?:pdf|txt)$/g, '');

const frontOf = (sections: readonly ParsedSection[]) =>
  sections.filter(({ role }) => role === 'front').flatMap(({ blocks }) => blocks);

const joined = (blocks: readonly Block[]) => blocks.map(({ text }) => text).join('\n\n');

/** Reads a page, which must be that document and whole. */
function readPage(page: FetchedPage): DocumentText {
  const { html, url } = page;
  const profile = xml2rfcProfile(html);
  if (profile === undefined) throw broken(url, `The page at ${url} is not a specification.`);
  const { complete, pageTitle = '', sections, title: heading = '' } = readHtml([page], profile);
  if (!complete) throw broken(url, `The page at ${url} was cut off.`);
  const name = nameAt(url);
  const printed = [heading, ...frontOf(sections).map(({ text }) => text)].flatMap((text) =>
    text.split(/\s+/),
  );
  const title = oneLine(visibleText(pageTitle));
  if (!printed.includes(name) || title === '') {
    throw broken(url, `The page for ${name} is "${title}", without that name on it.`);
  }
  const abstract = sections.find(({ heading }) => heading === 'Abstract')?.blocks;
  const published = dateOf(sections);
  return {
    sections,
    title,
    ...(abstract && { abstract: joined(abstract) }),
    ...(published !== undefined && { published }),
  };
}

/** Reads what a text file or a PDF was printed from. Its title page ends the title with the document's name, and has the date beside or between the lines on when it expires. */
function readPrinted(sections: ParsedSection[], url: string): DocumentText {
  const name = nameAt(url);
  const front = frontOf(sections);
  const lines = front.map(({ text }) => oneLine(text));
  const title = lines.find((line) => line.endsWith(` ${name}`))?.slice(0, -name.length - 1);
  if (title === undefined) throw broken(url, `The file for ${name} is not that document.`);
  const dates = lines.join(' ').replace(/\bExpires:? [A-Z][a-z]+ \d+, \d{4} ?/g, '');
  const published = isoDate(/\b[A-Z][a-z]+ \d{1,2}, \d{4}\b/.exec(dates)?.[0] ?? '');
  // In most of the PDFs it is no heading, but a line of the title page.
  const start = lines.indexOf('Abstract') + 1;
  const end = lines.findIndex((line) => /^(?:Note to Readers|Status of This Memo)$/i.test(line));
  const abstract =
    sections.find(({ heading }) => heading === 'Abstract')?.blocks ??
    (start > 0 && end > start ? front.slice(start, end) : undefined);
  return {
    sections,
    title,
    ...(abstract && { abstract: joined(abstract) }),
    ...(published !== undefined && { published }),
  };
}

/** Leaves out what a PDF repeats: the foot of each page of the Internet-Draft it shows, "Wright Expires April 16, 2017 [Page 4]", and in draft-03 the heading above each section with a link to the contents, "5.1. type TOC". */
function withoutRepeats(sections: readonly ParsedSection[], name: string): ParsedSection[] {
  const isRepeat = (text: string, { heading, number }: ParsedSection) =>
    / Expires [A-Z][a-z]+ \d+, \d{4} \[Page \d+\]$/.test(text) ||
    ['', heading, `${number}. ${heading}`, `Appendix ${number}. ${heading}`].some(
      (own) => text === `${own} TOC`.trim(),
    );
  const [front, ...others] = sections.map((section) => ({
    ...section,
    blocks: section.blocks.filter(({ text }) => !isRepeat(text, section)),
  }));
  if (front === undefined) return [];
  // The title of draft-03 reads as a heading, and runs into the name below it.
  const title = others.find(({ blocks, heading }) => blocks.length === 0 && heading.endsWith(name));
  if (title === undefined) return [front, ...others];
  const text = `${title.heading.slice(0, -name.length)}\n${name}`;
  front.blocks.push({ kind: 'paragraph', text, page: 1 });
  return [
    front,
    ...others
      .filter((section) => section !== title)
      .map(({ parent, ...section }) => ({
        ...section,
        ...(parent !== undefined && parent !== title.id && { parent }),
      })),
  ];
}

/** Reads the file of a document. Every other state is what reading the document gives then. */
async function readFile(
  {
    have,
    id,
    title,
    url,
  }: { have?: SourceStamp | undefined; id: string; title: string; url: string },
  io: SourceIo,
): Promise<
  | (DocumentText & { stamp: SourceStamp; state: 'ok' })
  | Extract<ReadResult, { state: 'unchanged' | 'unreadable' }>
> {
  const done = (text: DocumentText, stamp: SourceStamp) => {
    markDefinitions(text.sections);
    return { ...text, stamp, state: 'ok' } as const;
  };
  if (url.endsWith('.pdf')) {
    const answer = await io.http.bytes({ url, have, expect: [404] }, io);
    if (answer.state === 'unchanged') return { state: 'unchanged' };
    if (answer.state === 'status') return { state: 'unreadable', why: 'broken_link' };
    const reading = await readPdf({ bytes: answer.body, signal: io.signal, url });
    if (reading.state === 'unreadable') return reading;
    return done(readPrinted(withoutRepeats(reading.sections, nameAt(url)), url), answer.stamp);
  }
  const page = await fetchPage({ name: id, url, have }, io);
  if (page.state !== 'ok') return page;
  const text = url.endsWith('.txt')
    ? readPrinted(readPagedText(page.html, { title, url }).sections, url)
    : readPage(page);
  return done(text, page.stamp);
}

/** What a document says of itself that the list leaves out: its title, its date, and its abstract. */
async function detail(
  target: { entry: CatalogEntry } | { id: string },
  io: SourceIo,
): Promise<ListedEntry | undefined> {
  if ('id' in target) return undefined;
  const { currency, detailReadAt: _, ...entry } = target.entry;
  const { textUrl: url } = entry;
  if (url === undefined) return undefined;
  const file = await readFile({ id: entry.id, title: entry.title, url }, io);
  if (file.state !== 'ok') return undefined;
  const { abstract, published, title } = file;
  return {
    ...entry,
    status: currency.status,
    title,
    ...(published !== undefined && { published }),
    ...(abstract !== undefined && { abstract }),
  };
}

/** The document in force in its release, and the printings it corrected, under the names they have as Internet-Drafts. */
async function versions(entry: CatalogEntry, io: SourceIo): Promise<DocumentVersion[]> {
  const { body: html } = await io.http.text({ url: LIST_URL }, io);
  const documents = releasesIn(html)
    .flatMap((release) => release.documents)
    .filter(({ part, release }) => entry.id === `${seriesOf(part)}-${release}`)
    .toSorted((a, b) => b.name.localeCompare(a.name, 'en'));
  return documents.map(({ isObsolete, name, release, url }) => ({
    version: isObsolete ? name : release,
    isLatest: !isObsolete,
    status: isObsolete ? 'Obsolete' : entry.currency.status,
    url,
    textUrl: url,
    ...(!isObsolete && entry.published !== undefined && { published: entry.published }),
  }));
}

async function read({ entry, have, version }: ReadRequest, io: SourceIo): Promise<ReadResult> {
  const { currency, id, title } = entry;
  const name = version?.version ?? entry.version;
  if (name === undefined) throw new Error(`${id} has no version in the catalog.`);
  const url = version ? version.textUrl : entry.textUrl;
  if (url === undefined) return { state: 'unreadable', why: 'no_text' };
  const file = await readFile({ id, title, url, have }, io);
  if (file.state !== 'ok') return file;
  const { published, sections, stamp } = file;
  return {
    state: 'read',
    document: {
      entryId: id,
      version: name,
      isLatest: url === entry.textUrl,
      partial: false,
      sections,
      stamp,
      statusText: [version?.status ?? currency.status, published].filter(Boolean).join(', '),
      ...documentNotices(sections),
    },
  };
}

/** The documents of JSON Schema. They are Internet-Drafts in form and published releases in fact, so that none is a draft here. */
export const jsonSchemaAdapter: SourceAdapter = {
  parserVersion: 2,
  lists: [
    { id: 'json-schema', bodies: ['json-schema'], ids: /^JSONSCHEMA(?:-|$)/i, refreshHours: 24 },
  ],
  loadList: (_id, have, io) => loadReleases(have, io),
  detail,
  versions,
  read,
};
