/**
 * @fileoverview The source for Ecma's TC39 standards — ECMA-262, ECMA-402, and ECMA-426: their published editions, and the drafts that TC39 keeps.
 * @module src/services/sources/ecma
 */

import type {
  CatalogEntry,
  ParsedDocument,
  ParsedSection,
  SourceStamp,
} from '../../domain/model.js';
import { isoDate } from '../../domain/reference/versions.js';
import { nameKey } from '../../domain/text.js';
import { broken } from './shared/broken.js';
import { documentNotices } from './shared/document-notices.js';
import { fetchPage } from './shared/fetch-page.js';
import { contentsLinks, readPageSet } from './shared/html-pages.js';
import { type HtmlDocument, type HtmlPage, readHtml } from './shared/html-reader.js';
import { generatorOf } from './shared/html-walk.js';
import { bikeshed } from './shared/profiles/bikeshed.js';
import { ecmarkup } from './shared/profiles/ecmarkup.js';
import type {
  ListedEntry,
  ListLoad,
  ReadRequest,
  ReadResult,
  SourceAdapter,
  SourceIo,
} from './source-adapter.js';

/** The draft of ECMA-262 had 38 pages beside its first in December 2026. */
const LEAST_PAGES = 30;

/** One edition, as its title page prints it. */
interface Edition {
  /** `17`, `5.1`, `1`. */
  number: string;
  /** `YYYY-MM`. */
  published: string;
  title: string;
}

/** Fields shared by yearly and year-addressed Ecma standards. */
interface StandardBase {
  /** Short names of an edition, by what stands for it: `2026` or `17`. */
  aliases(name: string): string[];
  /** Where TC39 keeps the text of the next edition: the page to open, and the one to read. */
  draft: { textUrl: string; url: string };
  editions: string;
  /** `262`, `402`, `426`. */
  number: string;
  series: string;
  titleOf(year: number): string;
}

/** A standard published each June under `<editions>/<edition>.0/`. */
interface YearlyStandard extends StandardBase {
  /** Those from before there was one each June, which go by their number. */
  early: readonly Edition[];
  /** The first edition that goes by its year, and the last one known. */
  firstYearly: number;
  kind: 'yearly';
  latest: number;
  /** What the number of an edition is added to for its year. */
  yearZero: number;
}

/** A standard published without a yearly cadence under `<editions>/<year>/`. */
interface DatedStandard extends StandardBase {
  kind: 'dated';
  /** Known editions, in publication order. */
  known: readonly Edition[];
}

/** A standard and the editions of it that are known. Ecma publishes no list, so later ones are asked for. */
type Standard = YearlyStandard | DatedStandard;

const STANDARDS: readonly Standard[] = [
  {
    kind: 'yearly',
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
    kind: 'yearly',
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
  {
    kind: 'dated',
    number: '426',
    series: 'ECMA426',
    editions: 'https://tc39.es/ecma426',
    draft: { url: 'https://tc39.es/ecma426/', textUrl: 'https://tc39.es/ecma426/' },
    known: [
      {
        number: '1',
        published: '2024-12',
        title: 'Source map format specification',
      },
    ],
    titleOf: () => 'Source map format specification',
    aliases: () => [],
  },
];

/** `https://262.ecma-international.org/17.0/`, `…/5.1/`, or `https://tc39.es/ecma426/2024/`. */
function editionUrl(
  standard: Standard,
  { number, published }: Pick<Edition, 'number' | 'published'>,
): string {
  switch (standard.kind) {
    case 'yearly':
      return `${standard.editions}/${number.includes('.') ? number : `${number}.0`}/`;
    case 'dated':
      return `${standard.editions}/${published.slice(0, 4)}/`;
    default:
      return standard satisfies never;
  }
}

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
  /** `YYYY-MM`, or `YYYY-MM-DD` on a draft or Bikeshed edition. */
  published?: string;
  standard: string;
  /** The line as printed. */
  text: string;
}

/** `ECMA-262, 17th edition, June 2026`, `6th Edition / June 2015`, and `7ᵗʰ Edition / June 2016`. */
const EDITION = /(\d+(?:\.\d)?)\p{L}* edition(?:, | \/ )(\p{L}+ \d{4})/iu;
const DRAFT = /^Draft ECMA-(\d+) \/ (\p{L}+ \d{1,2}, \d{4})$/iu;
/** `Stage 4: Finished, 11 December 2024` on the Bikeshed title page of ECMA-426 1st edition. */
const BIKESHED_STAGE = /^Stage 4: Finished,\s*(\d{1,2} \p{L}+ \d{4})$/iu;
/** `ECMA-426, 1st edition, Project Editors` in the Introduction of ECMA-426 1st edition. */
const BIKESHED_EDITION = /\b(ECMA-(\d+),\s*(\d+(?:\.\d)?)\p{L}* edition)\b/iu;

const isBikeshed = (html: string) => /^bikeshed\b/i.test(generatorOf(html) ?? '');

/** Undefined when the page isn't the title page of one of these standards. */
function titlePage({ sections, title = '' }: HtmlDocument): Printed | undefined {
  const head =
    sections
      .find(({ role }) => role === 'front')
      ?.blocks.slice(0, 6)
      .map(({ text }) => text) ?? [];
  const lines = [title, ...head];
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
  if (standard !== undefined && text !== undefined && edition !== undefined) {
    const published = isoDate(date);
    return {
      standard,
      edition,
      text: text.startsWith('ECMA') ? text : `ECMA-${standard}, ${text}`,
      ...(published !== undefined && { published }),
    };
  }
  const stageLine = head.find((each) => BIKESHED_STAGE.test(each));
  const stageDate = BIKESHED_STAGE.exec(stageLine ?? '')?.[1];
  const published = stageDate === undefined ? undefined : isoDate(stageDate);
  if (stageLine === undefined || published === undefined) return undefined;
  const intro = sections.find(
    ({ heading, id }) => id === 'intro' || /^introduction$/i.test(heading),
  );
  const introText = intro?.blocks.map((block) => block.text).join('\n') ?? '';
  const [, editionText, bikeshedStandard, bikeshedEdition] = BIKESHED_EDITION.exec(introText) ?? [];
  if (
    editionText === undefined ||
    bikeshedStandard === undefined ||
    bikeshedEdition === undefined
  ) {
    return undefined;
  }
  return {
    standard: bikeshedStandard,
    edition: bikeshedEdition,
    published,
    text: `${editionText}, ${stageLine}`,
  };
}

/** What a page says it is, for the message about one that is another. */
const pageName = (document: HtmlDocument, printed = titlePage(document)): string =>
  printed?.text ?? document.title ?? document.pageTitle ?? '';

/** Whether an Ecmarkup page was read to its end. Some editions leave out `</html>`, and none leaves out `</body>`. */
const isWholeEcmarkup = ({ html }: HtmlPage) => /<\/body>/i.test(html.slice(-1000));

/** Whether a Bikeshed page was read to its end. Bikeshed leaves out `</body>` and `</html>`, ending after `</main>` and its trailing scripts. */
function isWholeBikeshed({ html }: HtmlPage, { sections }: HtmlDocument): boolean {
  const lastHeading = Math.max(...['<h2', '<h3', '<h4'].map((tag) => html.lastIndexOf(tag)));
  const tail = lastHeading === -1 ? '' : html.slice(lastHeading);
  const closed =
    lastHeading !== -1 &&
    (/<\/(?:main|body|html)>/i.test(tail) || tail.includes('<script')) &&
    /<\/(?:main|script|body|html)>$/i.test(html.trimEnd());
  if (!closed) return false;
  const contents = sections.findLast(({ blocks, role }) => role === 'toc' && blocks.length > 0);
  const last = contents?.blocks.at(-1)?.text;
  const isThere = ({ heading, number }: ParsedSection) =>
    last === heading || last === `${number} ${heading}`;
  return last === undefined || sections.some(isThere);
}

const isWhole = (page: HtmlPage, document: HtmlDocument, usesBikeshed: boolean) =>
  usesBikeshed ? isWholeBikeshed(page, document) : isWholeEcmarkup(page);

/** Bikeshed pages print no ECMA number in the `<title>`, so both the heading and `<title>` must name the standard. */
function hasExpectedTitle(document: HtmlDocument, expectedTitle: string): boolean {
  const expected = nameKey(expectedTitle);
  return (
    nameKey(document.title ?? '') === expected && nameKey(document.pageTitle ?? '') === expected
  );
}

function parsePage(page: HtmlPage) {
  const usesBikeshed = isBikeshed(page.html);
  const document = readHtml([page], usesBikeshed ? bikeshed : ecmarkup);
  return {
    document,
    printed: titlePage(document),
    usesBikeshed,
    whole: isWhole(page, document, usesBikeshed),
  };
}

function readEdition(
  page: HtmlPage,
  standard: Standard,
  edition: string,
  expectedYear?: number,
): { document: HtmlDocument; printed: Printed } {
  const { document, printed, usesBikeshed, whole } = parsePage(page);
  if (!whole) {
    throw broken(page.url, `Edition ${edition} of ECMA-${standard.number} was cut off.`);
  }
  const titleMatches =
    !usesBikeshed ||
    hasExpectedTitle(
      document,
      standard.titleOf(expectedYear ?? Number(printed?.published?.slice(0, 4) ?? 0)),
    );
  const yearMatches =
    !usesBikeshed ||
    expectedYear === undefined ||
    printed?.published?.startsWith(String(expectedYear)) === true;
  if (
    titleMatches &&
    yearMatches &&
    printed?.standard === standard.number &&
    printed.edition === edition
  ) {
    return { document, printed };
  }
  throw broken(
    page.url,
    `The page for edition ${edition} of ECMA-${standard.number} is another one, "${pageName(document, printed)}".`,
  );
}

/** Asks for the edition after the last one known. A 404 is the usual answer: it isn't out yet. */
async function findYearlyEdition(
  standard: YearlyStandard,
  number: string,
  io: SourceIo,
): Promise<Edition | undefined> {
  const year = standard.yearZero + Number(number);
  const url = editionUrl(standard, { number, published: `${year}-06` });
  const page = await fetchPage({ name: `edition ${number} of ECMA-${standard.number}`, url }, io);
  if (page.state !== 'ok') return undefined;
  const { published } = readEdition(page, standard, number, year).printed;
  if (published === undefined) throw broken(url, 'The edition has no date on its title page.');
  return { number, published: published.slice(0, 7), title: standard.titleOf(year) };
}

/** Asks for a year-addressed edition under `<editions>/<year>/`. A 404 means no edition came out that year. */
async function findDatedEdition(
  standard: DatedStandard,
  year: number,
  io: SourceIo,
): Promise<Edition | undefined> {
  const url = `${standard.editions}/${year}/`;
  const page = await fetchPage({ name: `${year} edition of ECMA-${standard.number}`, url }, io);
  if (page.state !== 'ok') return undefined;
  const { document, printed, usesBikeshed, whole } = parsePage(page);
  if (!whole) {
    throw broken(url, `The ${year} edition of ECMA-${standard.number} was cut off.`);
  }
  const titleMatches = !usesBikeshed || hasExpectedTitle(document, standard.titleOf(year));
  if (
    !titleMatches ||
    printed?.standard !== standard.number ||
    printed.edition === undefined ||
    printed.published?.startsWith(String(year)) !== true
  ) {
    throw broken(
      url,
      `The page for the ${year} edition of ECMA-${standard.number} is another one, "${pageName(document, printed)}".`,
    );
  }
  return {
    number: printed.edition,
    published: printed.published.slice(0, 7),
    title: standard.titleOf(year),
  };
}

async function editionsOf(standard: Standard, io: SourceIo): Promise<Edition[]> {
  switch (standard.kind) {
    case 'yearly': {
      const { early, firstYearly, latest, titleOf, yearZero } = standard;
      const yearly = Array.from({ length: latest - firstYearly + 1 }, (_, i): Edition => {
        const year = yearZero + firstYearly + i;
        return { number: String(firstYearly + i), published: `${year}-06`, title: titleOf(year) };
      });
      const editions = [...early, ...yearly];
      for (let next = latest + 1; ; next++) {
        const edition = await findYearlyEdition(standard, String(next), io);
        if (edition === undefined) return editions;
        editions.push(edition);
      }
    }
    case 'dated': {
      const editions = [...standard.known];
      const latestYear = Number(editions.at(-1)?.published.slice(0, 4));
      const currentYear = new Date().getUTCFullYear();
      // Non-yearly standards can have 404 years between editions, so probe through the current year without stopping.
      for (let year = latestYear + 1; year <= currentYear; year++) {
        const edition = await findDatedEdition(standard, year, io);
        if (edition !== undefined) editions.push(edition);
      }
      return editions;
    }
    default:
      return standard satisfies never;
  }
}

/** The editions of a standard and its draft, in the order they came. */
function toEntries(standard: Standard, editions: readonly Edition[]): ListedEntry[] {
  const { aliases, draft, number: standardNumber, series, titleOf } = standard;
  const nameOf = ({ number, published }: Edition) =>
    standard.kind === 'dated' || Number(number) >= standard.firstYearly
      ? published.slice(0, 4)
      : number;
  const idOf = (edition: Edition) => `${series}-${nameOf(edition)}`;
  const latest = editions.at(-1);
  if (latest === undefined) return [];
  const inForce = idOf(latest);
  const listed = editions.map((edition): ListedEntry => {
    const { number, published, title } = edition;
    const url = editionUrl(standard, edition);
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

/** Boilerplate headings under which an Ecma edition prints its copyright notice. */
const LICENCE_HEADINGS: ReadonlySet<string> = new Set([
  'copyright and software license',
  'copyright notice',
]);

/** Editions and drafts that print Ecma's standard Copyright License and Disclaimer instead of the Alternative Copyright Notice (`BODIES.ecma`). */
function licenceFor(
  entry: CatalogEntry,
  sections: readonly ParsedSection[],
  legal: string | undefined,
): ParsedDocument['licence'] {
  if (!legal?.includes('Copyright License and Disclaimer')) return undefined;
  const terms = sections.find(
    ({ heading, role }) => role === 'boilerplate' && LICENCE_HEADINGS.has(nameKey(heading)),
  );
  return {
    name: 'Ecma copyright notice and disclaimer',
    url: terms?.url ?? entry.textUrl ?? entry.url,
  };
}

function read(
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
): ReadResult {
  const notices = documentNotices(rest.sections);
  const licence = licenceFor(entry, rest.sections, notices.legal);
  return {
    state: 'read',
    document: {
      entryId: entry.id,
      version,
      isLatest: true,
      ...rest,
      ...notices,
      ...(licence && { licence }),
    },
  };
}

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
  const first = await fetchPage({ name: entry.id, url }, io);
  if (first.state !== 'ok') return first;
  const { document, printed, whole } = parsePage(first);
  if (printed?.standard !== number || printed.edition !== undefined) {
    throw broken(url, `The page of ${entry.id} is another one, "${pageName(document, printed)}".`);
  }
  const { published: version, text: statusText } = printed;
  if (version === undefined || !whole) {
    throw broken(url, `The page of ${entry.id} was cut off, or has no date.`);
  }
  const { stamp } = first;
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
        if (!isWholeEcmarkup(page)) throw broken(page.url, `A page of ${entry.id} was cut off.`);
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
  const page = await fetchPage({ name: entry.id, url, have }, io);
  if (page.state !== 'ok') return page;
  const year = entry.published === undefined ? undefined : Number(entry.published.slice(0, 4));
  const { document, printed } = readEdition(page, standard, version, year);
  const { stamp } = page;
  return read(entry, {
    version,
    partial: false,
    stamp,
    statusText: printed.text,
    sections: document.sections,
  });
}

/** ECMA-262, ECMA-402, and ECMA-426. Every edition is an entry of its own with one text, and so is each draft, which changes from day to day. */
export const ecmaAdapter: SourceAdapter = {
  parserVersion: 3,
  lists: [{ id: 'ecma', bodies: ['ecma'], refreshHours: 24 }],
  loadList: (_id, _have, io) => loadEditions(io),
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
