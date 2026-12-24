/**
 * @fileoverview The source for Ecma's ECMAScript standards, ECMA-262 and ECMA-402: their yearly editions, and the drafts of the next ones that TC39 keeps.
 * @module src/services/sources/ecma
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type { CatalogEntry, ParsedSection, SourceStamp } from '../../domain/model.js';
import { canonicalUrl } from '../../domain/reference/urls.js';
import { isoDate } from '../../domain/reference/versions.js';
import { documentNotices } from './shared/document-notices.js';
import { contentsLinks, readPageSet } from './shared/html-pages.js';
import { type HtmlDocument, type HtmlPage, readHtml } from './shared/html-reader.js';
import { decodeHtml } from './shared/html-walk.js';
import { ecmarkup } from './shared/profiles/ecmarkup.js';
import type {
  ListedEntry,
  ListLoad,
  ReadRequest,
  ReadResult,
  SourceAdapter,
  SourceIo,
} from './source-adapter.js';

const LIST = 'ecma';
/** The draft of ECMA-262 had 38 pages beside its first in December 2026. */
const LEAST_PAGES = 30;

/** One edition, as its title page prints it. */
interface Edition {
  /** `17`, `5.1`. */
  number: string;
  /** `YYYY-MM`. */
  published: string;
  title: string;
}

/** A standard and the editions of it that are known. Ecma publishes no list, so the next one is asked for. */
interface Standard {
  /** Short names of an edition, by what stands for it: `2026` or `17`. */
  aliases(name: string): string[];
  /** Where TC39 keeps the text of the next edition: the page to open, and the one to read. */
  draft: { textUrl: string; url: string };
  /** Those from before there was one each June, which go by their number. */
  early: readonly Edition[];
  editions: string;
  /** The first edition that goes by its year, and the last one known. */
  firstYearly: number;
  latest: number;
  /** `262`, `402`. */
  number: string;
  series: string;
  titleOf(year: number): string;
  /** What the number of an edition is added to for its year. */
  yearZero: number;
}

const STANDARDS: readonly Standard[] = [
  {
    number: '262',
    series: 'ECMA262',
    editions: 'https://262.ecma-international.org',
    draft: {
      url: 'https://tc39.es/ecma262/',
      textUrl: 'https://tc39.es/ecma262/multipage/',
    },
    early: [{ number: '5.1', published: '2011-06', title: 'ECMAScript® Language Specification' }],
    firstYearly: 6,
    latest: 17,
    yearZero: 2009,
    titleOf: (year) => `ECMAScript® ${year} Language Specification`,
    aliases: (name) => [`ES${name}`, `ECMAScript ${name}`],
  },
  {
    number: '402',
    series: 'ECMA402',
    editions: 'https://402.ecma-international.org',
    draft: { url: 'https://tc39.es/ecma402/', textUrl: 'https://tc39.es/ecma402/' },
    early: [
      {
        number: '1',
        published: '2012-12',
        title: 'ECMAScript Internationalization API Specification',
      },
    ],
    firstYearly: 2,
    latest: 13,
    yearZero: 2013,
    titleOf: (year) => `ECMAScript® ${year} Internationalization API Specification`,
    aliases: (name) => [`ECMAScript ${name} Internationalization API`],
  },
];

const broken = (url: string, message: string) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url });

/** `https://262.ecma-international.org/17.0/`, `…/5.1/`. The host alone leads to the latest edition. */
const editionUrl = ({ editions }: Standard, number: string) =>
  `${editions}/${number.includes('.') ? number : `${number}.0`}/`;

const draftId = ({ series }: Standard) => `${series}-draft`;

/** `17th`, `2nd`. */
function ordinal(number: string): string {
  const last = Number(number) % 100;
  const suffix = last > 10 && last < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][last % 10] ?? 'th');
  return number.includes('.') ? number : `${number}${suffix}`;
}

/** What a title page says of its edition. */
interface Printed {
  edition?: string;
  /** `YYYY-MM`, or `YYYY-MM-DD` on a draft. */
  published?: string;
  standard: string;
  /** The line as printed. */
  text: string;
}

/** `ECMA-262, 17th edition, June 2026`, `6th Edition / June 2015`, and `7ᵗʰ Edition / June 2016`. */
const EDITION = /(\d+(?:\.\d)?)\p{L}* edition(?:, | \/ )(\p{L}+ \d{4})/iu;
const DRAFT = /^Draft ECMA-(\d+) \/ (\p{L}+ \d{1,2}, \d{4})$/iu;

/** Undefined when the page isn't the title page of one of these standards. */
function titlePage({ sections, title = '' }: HtmlDocument): Printed | undefined {
  const front = sections.find(({ role }) => role === 'front')?.blocks.map(({ text }) => text) ?? [];
  const lines = [title, ...front.slice(0, 6)];
  for (const line of lines) {
    const [text, standard, date = ''] = DRAFT.exec(line) ?? [];
    const published = isoDate(date);
    if (text !== undefined && standard !== undefined) {
      return { standard, text, ...(published !== undefined && { published }) };
    }
  }
  const standard = /\bECMA-(\d+)/i.exec(lines.join('\n'))?.[1];
  const line = lines.find((each) => EDITION.test(each));
  const [text, edition, date = ''] = EDITION.exec(line ?? '') ?? [];
  if (standard === undefined || text === undefined || edition === undefined) return undefined;
  const published = isoDate(date);
  return {
    standard,
    edition,
    text: text.startsWith('ECMA') ? text : `ECMA-${standard}, ${text}`,
    ...(published !== undefined && { published }),
  };
}

/** What a page says it is, for the message about one that is another. */
const pageName = (document: HtmlDocument): string =>
  titlePage(document)?.text ?? document.title ?? document.pageTitle ?? '';

/** Whether a page was read to its end. Some editions leave out `</html>`, and none leaves out this. */
const isWhole = ({ html }: HtmlPage) => /<\/body>/i.test(html.slice(-1000));

function readEdition(page: HtmlPage, { number }: Standard, edition: string): HtmlDocument {
  const document = readHtml([page], ecmarkup);
  if (!isWhole(page)) throw broken(page.url, `Edition ${edition} of ECMA-${number} was cut off.`);
  const printed = titlePage(document);
  if (printed?.standard === number && printed.edition === edition) return document;
  throw broken(
    page.url,
    `The page for edition ${edition} of ECMA-${number} is another one, "${pageName(document)}".`,
  );
}

/** Asks for the edition after the last one known. A 404 is the usual answer: it isn't out yet. */
async function findEdition(
  standard: Standard,
  number: string,
  io: SourceIo,
): Promise<Edition | undefined> {
  const url = editionUrl(standard, number);
  const answer = await io.http.bytes({ url, expect: [404] }, io);
  if (answer.state === 'status') return undefined;
  if (canonicalUrl(answer.url) !== canonicalUrl(url)) {
    throw broken(url, `The address leads to ${answer.url}.`);
  }
  const page = { html: decodeHtml(answer.body, answer.contentType), url };
  const published = titlePage(readEdition(page, standard, number))?.published;
  if (published === undefined) throw broken(url, 'The edition has no date on its title page.');
  return { number, published, title: standard.titleOf(standard.yearZero + Number(number)) };
}

async function editionsOf(standard: Standard, io: SourceIo): Promise<Edition[]> {
  const { early, firstYearly, latest, titleOf, yearZero } = standard;
  const yearly = Array.from({ length: latest - firstYearly + 1 }, (_, i): Edition => {
    const year = yearZero + firstYearly + i;
    return { number: String(firstYearly + i), published: `${year}-06`, title: titleOf(year) };
  });
  const editions = [...early, ...yearly];
  for (let next = latest + 1; ; next++) {
    const edition = await findEdition(standard, String(next), io);
    if (edition === undefined) return editions;
    editions.push(edition);
  }
}

/** The editions of a standard and its draft, in the order they came. */
function toEntries(standard: Standard, editions: readonly Edition[]): ListedEntry[] {
  const { aliases, draft, firstYearly, number: standardNumber, series, titleOf } = standard;
  const nameOf = ({ number, published }: Edition) =>
    Number(number) >= firstYearly ? published.slice(0, 4) : number;
  const idOf = (edition: Edition) => `${series}-${nameOf(edition)}`;
  const latest = editions.at(-1);
  if (latest === undefined) return [];
  const inForce = idOf(latest);
  const listed = editions.map((edition): ListedEntry => {
    const { number, published, title } = edition;
    const url = editionUrl(standard, number);
    // "ES5" is said of 5.1, which replaced the fifth edition.
    const [whole = number] = number.split('.');
    const names = new Set([nameOf(edition), number, whole].flatMap(aliases));
    const isLatest = edition === latest;
    return {
      id: idOf(edition),
      body: 'ecma',
      aliases: [...names, `ECMA-${standardNumber} ${ordinal(number)} edition`],
      title,
      series,
      version: number,
      published,
      status: 'Ecma Standard',
      url,
      textUrl: url,
      indexable: isLatest,
      ...(isLatest
        ? { seriesDefault: true, newerInSeries: [draftId(standard)] }
        : { editionInForce: inForce, newerInSeries: [inForce] }),
    };
  });
  return [
    ...listed,
    {
      id: draftId(standard),
      body: 'ecma',
      aliases: [`ECMA-${standardNumber} draft`],
      title: titleOf(Number(latest.published.slice(0, 4)) + 1),
      series,
      status: 'Draft',
      indexable: false,
      ...draft,
    },
  ];
}

async function loadEditions(io: SourceIo): Promise<ListLoad> {
  const entries = await Promise.all(
    STANDARDS.map(async (standard) => toEntries(standard, await editionsOf(standard, io))),
  );
  return {
    state: 'loaded',
    stamp: { readAt: new Date().toISOString() },
    entries: entries.flat(),
  };
}

const read = (
  entry: CatalogEntry,
  {
    version,
    ...rest
  }: {
    partial: boolean;
    sections: ParsedSection[];
    stamp: SourceStamp;
    statusText: string;
    version: string;
  },
): ReadResult => ({
  state: 'read',
  document: {
    entryId: entry.id,
    version,
    isLatest: true,
    ...rest,
    ...documentNotices(rest.sections),
  },
});

/** The page of each id in the draft of ECMA-262, from the script with which its pages send on old links. Empty when the script is gone or has another form: then every page is read. */
async function pagesOfIds(base: string, io: SourceIo): Promise<ReadonlyMap<string, string>> {
  const url = new URL('../assets/js/multipage.js', base).href;
  const pages = new Map<string, string>();
  const answer = await io.http.text({ url, expect: [404] }, io);
  if (answer.state === 'status') return pages;
  const { body } = answer;
  const start = body.indexOf("JSON.parse('{");
  const end = body.indexOf("}')", start);
  if (start === -1 || end === -1) return pages;
  let names: unknown;
  try {
    names = JSON.parse(body.slice(start + "JSON.parse('".length, end + 1).replaceAll("\\'", "'"));
  } catch {
    return pages;
  }
  for (const [name, ids] of Object.entries(names ?? {})) {
    if (!Array.isArray(ids)) continue;
    const page = name === 'index' ? base : `${base}${name}.html`;
    // A production stands in its chapter and again in an annex. The script takes the first.
    for (const id of ids) if (typeof id === 'string' && !pages.has(id)) pages.set(id, page);
  }
  return pages;
}

/** The text of the next edition as it is today, from one page or from many. TC39's two servers give one file different validators, so it is read in full each time. */
async function readDraft(
  { addresses = [], entry }: ReadRequest,
  { number }: Standard,
  io: SourceIo,
): Promise<ReadResult> {
  const url = entry.textUrl ?? entry.url;
  const answer = await io.http.bytes({ url, expect: [404] }, io);
  if (answer.state === 'status') return { state: 'unreadable', why: 'broken_link' };
  if (canonicalUrl(answer.url) !== canonicalUrl(url)) {
    throw broken(url, `The address of ${entry.id} leads to ${answer.url}.`);
  }
  const first = { html: decodeHtml(answer.body, answer.contentType), url };
  const document = readHtml([first], ecmarkup);
  const printed = titlePage(document);
  if (printed?.standard !== number || printed.edition !== undefined) {
    throw broken(url, `The page of ${entry.id} is another one, "${pageName(document)}".`);
  }
  const { published: version, text: statusText } = printed;
  if (version === undefined || !isWhole(first)) {
    throw broken(url, `The page of ${entry.id} was cut off, or has no date.`);
  }
  const { stamp } = answer;
  if (!new URL(url).pathname.endsWith('/multipage/')) {
    return read(entry, { version, partial: false, stamp, statusText, sections: document.sections });
  }
  const contents = contentsLinks(first);
  const count = new Set(contents.map(({ page }) => page)).size;
  if (count < LEAST_PAGES) {
    throw broken(url, `The menu of ${entry.id} came back with only ${count} pages.`);
  }
  const { partial, sections } = await readPageSet(
    {
      first,
      contents,
      profile: ecmarkup,
      pageOfIds: () => pagesOfIds(url, io),
      check(page) {
        if (!isWhole(page)) throw broken(page.url, `A page of ${entry.id} was cut off.`);
      },
    },
    addresses,
    io,
  );
  return read(entry, { version, partial, stamp, statusText, sections });
}

/** An edition, whose text never changes. */
async function readPublished(
  { entry, have }: ReadRequest,
  standard: Standard,
  io: SourceIo,
): Promise<ReadResult> {
  const { textUrl: url = entry.url, version } = entry;
  if (version === undefined) throw new Error(`${entry.id} has no edition.`);
  const answer = await io.http.bytes({ url, have, expect: [404] }, io);
  if (answer.state === 'unchanged') return { state: 'unchanged' };
  if (answer.state === 'status') return { state: 'unreadable', why: 'broken_link' };
  if (canonicalUrl(answer.url) !== canonicalUrl(url)) {
    throw broken(url, `The address of ${entry.id} leads to ${answer.url}.`);
  }
  const page = { html: decodeHtml(answer.body, answer.contentType), url };
  const document = readEdition(page, standard, version);
  const statusText = titlePage(document)?.text ?? entry.currency.status;
  const { stamp } = answer;
  return read(entry, { version, partial: false, stamp, statusText, sections: document.sections });
}

/** ECMA-262 and ECMA-402. Every edition is an entry of its own with one text, and so is each draft, which changes from day to day. */
export const ecmaAdapter: SourceAdapter = {
  parserVersion: 1,
  lists: [{ id: LIST, bodies: ['ecma'], refreshHours: 24 }],
  loadList(id, _have, io) {
    return id === LIST
      ? loadEditions(io)
      : Promise.reject(new Error(`The Ecma source has no list "${id}".`));
  },
  read(request, io) {
    const { entry, version } = request;
    // TC39 keeps no older text of a draft at an address of its own.
    if (version && !version.isLatest) return Promise.resolve({ state: 'no_such_version' });
    const standard = STANDARDS.find(({ series }) => series === entry.series);
    if (!standard) return Promise.reject(new Error(`${entry.id} is not one of Ecma's standards.`));
    return entry.id === draftId(standard)
      ? readDraft(request, standard, io)
      : readPublished(request, standard, io);
  },
};
