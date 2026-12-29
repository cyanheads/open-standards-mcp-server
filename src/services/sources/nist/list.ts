/**
 * @fileoverview Reads NIST's lists of FIPS and SP 800 publications, and the page each publication has of its own, which alone says what replaced it.
 * @module src/services/sources/nist/list
 */

import type { CatalogEntry } from '../../../domain/model.js';
import { nistPublication } from '../../../domain/reference/urls.js';
import { isoDate } from '../../../domain/reference/versions.js';
import { broken } from '../shared/broken.js';
import { decodeHtml, type HtmlElement, walkHtml } from '../shared/html-walk.js';
import { oneLine } from '../shared/one-line.js';
import type { DetailEntry, ListedEntry, RelationTarget, SourceIo } from '../source-adapter.js';

const SITE = 'https://csrc.nist.gov';

/** Fewer rows than `least` is a broken page: there were 13 and 232 in December 2026. */
const LISTS = [
  { url: `${SITE}/publications/fips`, least: 10 },
  { url: `${SITE}/publications/sp800`, least: 200 },
] as const;

interface Link {
  title: string;
  /** Absolute. */
  url: string;
}

/** An element of a page with an id, and what is in it. */
interface Field {
  attributes: ReadonlyMap<string, string>;
  /** Its own when it is a link, and those inside it. */
  links: Link[];
  text: string;
}

/** A page's fields by id. NIST gives some ids to several elements. */
type Fields = ReadonlyMap<string, readonly Field[]>;

const ENDS_LINE: ReadonlySet<string> = new Set(['br', 'div', 'li', 'p']);
/** The links that show the long or the short form of an abstract. They stand inside it. */
const SWITCH = /^pub-detail-abs-(?:show|hide)$/;
/** What NIST plans for a publication. The paragraphs of most notes end the one that the note stands in, and the element with this id with it. So a note goes on to the next heading. */
const NOTE = 'pub-planning-note';

/** Lines of text without the white space of the markup. */
const linesOf = (text: string) => text.split('\n').map(oneLine).filter(Boolean).join('\n');

/** The elements of a page whose id says that they hold a part of a list or of a publication's record. */
function readFields(html: string, url: string): Fields {
  const fields = new Map<string, Field[]>();
  const openFields: { element: HtmlElement; field: Field }[] = [];
  const openLinks: { element: HtmlElement; link: Link }[] = [];
  let note: Field | undefined;
  const add = (text: string) => {
    if (note) note.text += text;
    for (const { field } of openFields) field.text += text;
    for (const { link } of openLinks) link.title += text;
  };
  const isWhole = walkHtml(html, {
    open(element) {
      const { attributes, id = '', tag } = element;
      if (tag === 'h4') note = undefined;
      if (tag === 'script' || tag === 'style' || SWITCH.test(id)) return 'skip';
      if (/^(?:pub|result|publications-results)-/.test(id)) {
        const field: Field = { attributes, links: [], text: '' };
        if (id === NOTE) note = field;
        else openFields.push({ element, field });
        const others = fields.get(id);
        if (others) others.push(field);
        else fields.set(id, [field]);
      }
      const href = attributes.get('href');
      const target = tag === 'a' && href ? URL.parse(href, url)?.href : undefined;
      if (target !== undefined) {
        const link = { title: '', url: target };
        openLinks.push({ element, link });
        for (const { field } of openFields) field.links.push(link);
      }
      return;
    },
    text: (text) => add(text.replace(/\s+/g, ' ')),
    close(element) {
      if (openFields.at(-1)?.element === element) openFields.pop();
      if (openLinks.at(-1)?.element === element) openLinks.pop();
      if (ENDS_LINE.has(element.tag)) add('\n');
    },
  });
  if (!isWhole) throw broken(url, 'A page of NIST was cut off.');
  for (const field of [...fields.values()].flat()) {
    field.text = linesOf(field.text);
    for (const link of field.links) link.title = oneLine(link.title);
  }
  return fields;
}

/** The text of the first element with an id. Undefined when it is blank. */
const textIn = (fields: Fields, id: string) => fields.get(id)?.[0]?.text || undefined;

/** The texts of the elements numbered from 0: `pub-author-0`, `pub-author-1`. */
function textsIn(fields: Fields, name: string): string[] {
  const texts: string[] = [];
  for (let i = 0; ; i++) {
    const [field] = fields.get(`${name}-${i}`) ?? [];
    if (!field) return texts.filter(Boolean);
    texts.push(field.text);
  }
}

const pathOf = (url: string) => new URL(url).pathname.toLowerCase().split('/').filter(Boolean);
/** Undefined for an address that is of no FIPS or SP. */
const idAt = (url: string) => nistPublication(pathOf(url))?.id;

/** `7/19/2013` or `03-02-2020`, month first. */
function americanDate(text: string): string | undefined {
  const [, month = '', day = '', year] = /(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(text) ?? [];
  return isoDate(`${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`);
}

/** `SP 800-53 Rev. 5 (Initial Public Draft)` in its two parts. */
function splitDisplay(display: string): { printed: string; stage?: string } {
  const [, printed, stage] = /^(.*\S) ?\(([^()]+)\)$/.exec(display) ?? [];
  return printed === undefined || stage === undefined ? { printed: display } : { printed, stage };
}

/** The names a publication goes by: `SP 800-53 Rev. 5`, `NIST SP 800-53 Rev. 5`, `SP 800-53r5`, and `SP 800-53 Revision 5`. */
function namesOf(printed: string, id: string): string[] {
  const own = printed.replace(/^NIST /, '');
  const joined = id.replace(/^(?:SP|FIPS)(?=\d)/, '$& ');
  // NIST prints the addendum to SP 800-38A under the name of the publication it adds to.
  if (joined.endsWith('-sup')) return [joined, joined.replace(/-sup$/, ' Addendum')];
  return [...new Set([own, `NIST ${own}`, joined, own.replace(/\bRev\. ?(?=\d)/, 'Revision ')])];
}

const isDraft = ({ status }: ListedEntry) => status !== 'Final';
const orderOf = ({ version }: ListedEntry) => Number(version ?? 0);

/** One row of a list. */
function toEntry(fields: Fields, row: string, url: string): ListedEntry {
  const [link] = fields.get(`pub-title-link-${row}`)?.[0]?.links ?? [];
  const publication = link && nistPublication(pathOf(link.url));
  const display = textIn(fields, `pub-full-display-sm-${row}`);
  const listed = textIn(fields, `pub-status-${row}`);
  const published = americanDate(textIn(fields, `pub-release-date-${row}`) ?? '');
  if (!link?.title || !publication || !display || !listed || !published) {
    throw broken(url, `Row ${row} of NIST's list can't be read.`);
  }
  const { printed, stage } = splitDisplay(display);
  return {
    ...publication,
    body: 'nist',
    title: link.title,
    url: link.url,
    aliases: namesOf(printed, publication.id),
    // The words in brackets say how far along a draft is.
    status: listed === 'Draft' ? (stage ?? listed) : listed,
    published,
    indexable: listed === 'Final',
  };
}

async function readList(
  { least, url }: (typeof LISTS)[number],
  io: SourceIo,
): Promise<{ entries: ListedEntry[]; readAt: string }> {
  const { body, contentType, stamp } = await io.http.bytes({ url }, io);
  const fields = readFields(decodeHtml(body, contentType), url);
  const [table] = fields.get('publications-results-table') ?? [];
  const stated = Number(table?.attributes.get('data-total-records'));
  const rows = [...fields.keys()].flatMap((id) => /^result-(\d+)$/.exec(id)?.[1] ?? []);
  if (rows.length !== stated || rows.length < least) {
    throw broken(url, `NIST's list came back with ${rows.length} of ${stated} rows.`);
  }
  return { entries: rows.map((row) => toEntry(fields, row, url)), readAt: stamp.readAt };
}

/** Adds what the documents of one series are to each other. */
function relate(members: readonly ListedEntry[]): ListedEntry[] {
  // Finished ones first, and in each half the newest first.
  const ranked = members.toSorted(
    (a, b) => Number(isDraft(a)) - Number(isDraft(b)) || orderOf(b) - orderOf(a),
  );
  return ranked.map((entry, i) => {
    const newer = ranked.filter((other) => orderOf(other) > orderOf(entry));
    return {
      ...entry,
      ...(newer.length > 0 && { newerInSeries: newer.map(({ id }) => id) }),
      ...(i === 0 && { seriesDefault: true }),
    };
  });
}

/** A number that NIST gave only to parts or volumes stands for all of them: SP 800-57 is Parts 1, 2, and 3. So does one whose only document of its own is a draft: SP 800-60 is Volumes 1 and 2 until Rev. 2 is final. */
function partGroups(series: ReadonlyMap<string, readonly ListedEntry[]>) {
  const groups = new Map<string, string[]>();
  for (const [name, [usual]] of [...series].sort(([a], [b]) => a.localeCompare(b))) {
    const whole = /^(SP\d+-\d+)(?:pt|v)\d+$/.exec(name)?.[1];
    if (whole === undefined || !usual) continue;
    if (series.get(whole)?.some((member) => !isDraft(member))) continue;
    const members = groups.get(whole);
    if (members) members.push(usual.id);
    else groups.set(whole, [usual.id]);
  }
  return [...groups].map(([id, members]) => ({ id, members }));
}

/** What a publication's own page says. */
interface PublicationPage {
  abstract?: string;
  authors: string[];
  /** As printed, with its stage: `SP 800-38D Rev. 1 (2nd Preliminary Draft)`. */
  display: string;
  keywords: string[];
  /** What the page says of its standing above the title: "Withdrawn on August 01, 2025. Superseded by SP 800-63B-4". */
  message?: string;
  published?: string;
  publisherNote?: string;
  /** What the page names as its replacements. */
  replacements: Link[];
  textUrl?: string;
  title: string;
  /** Where the page is. */
  url: string;
  withdrawnOn?: string;
}

/** `April 2013 (Updated 1/22/2015)` is the date of the update, since the page's text is that printing. */
function printedDate(text: string): string | undefined {
  const [first = '', note = ''] = text.split('(');
  const words = /[A-Z][a-z]{2,8}\.? \d{1,2}, \d{4}/.exec(note)?.[0];
  return (
    americanDate(note) ??
    isoDate(words ?? '') ??
    isoDate(first.trim()) ??
    americanDate(first) ??
    /\b(?:19|20)\d\d\b/.exec(first)?.[0]
  );
}

/** The number that a printed name and an id share: `800-73` of `SP 800-73-5` and `SP800-73pt1-5`. */
const numberIn = (name: string) => /\d+(?:-\d+)?/.exec(name)?.[0];

/**
 * Reads a publication's page. Undefined when NIST has none at the address.
 *
 * @throws McpError with `data.reason: 'source_unavailable'` for a page that is no publication's, or another one's.
 */
async function readPage(url: string, io: SourceIo): Promise<PublicationPage | undefined> {
  const answer = await io.http.bytes({ url, expect: [404] }, io);
  if (answer.state === 'status') return undefined;
  const fields = readFields(decodeHtml(answer.body, answer.contentType), url);
  const display = textIn(fields, 'pub-header-full-display');
  const title = textIn(fields, 'pub-title');
  const asked = idAt(url);
  if (display === undefined || title === undefined) {
    throw broken(url, "A page on NIST's site is not a publication's.");
  }
  if (idAt(answer.url) !== asked || (asked && numberIn(display) !== numberIn(asked))) {
    throw broken(url, `The page for ${asked ?? 'a publication'} is for ${display}.`);
  }
  // A call for comments has "N/A".
  const abstract = ['pub-detail-abstract-info', 'pub-detail-abstract-all']
    .map((id) => textIn(fields, id))
    .find((text) => text !== undefined && !/^n\/a$/i.test(text));
  const message = [...fields.keys()].find((id) => /^pub-[a-z]+-message$/.test(id));
  const publisherNote = textIn(fields, NOTE);
  const published = printedDate(textIn(fields, 'pub-release-date') ?? '');
  const withdrawnOn = isoDate(textIn(fields, 'pub-withdrawn-date') ?? '');
  // An errata spreadsheet can have the same id.
  const text = fields
    .get('pub-local-download-link')
    ?.flatMap(({ links }) => links)
    .find((link) => /\.pdf$/i.test(new URL(link.url).pathname));
  return {
    display,
    title,
    url: answer.url,
    // "Elaine Newton (NIST)"
    authors: textsIn(fields, 'pub-author').map((author) => author.replace(/ \([^()]*\)$/, '')),
    keywords: textsIn(fields, 'pub-keyword'),
    replacements: ['pub-superseded-container', 'pub-obsoleted-message'].flatMap(
      (id) => fields.get(id)?.[0]?.links ?? [],
    ),
    ...(abstract !== undefined && { abstract }),
    ...(message !== undefined && { message: textIn(fields, message) ?? message }),
    ...(publisherNote !== undefined && { publisherNote }),
    ...(published !== undefined && { published }),
    ...(text && { textUrl: text.url }),
    ...(withdrawnOn !== undefined && { withdrawnOn }),
  };
}

/** The last printing of a publication, and what replaced it. */
interface Standing {
  page: PublicationPage;
  supersededBy: RelationTarget[];
}

/** What following replacements from one page gave: its own standing, and the standing of any other publication read on the way. */
interface Followed extends Standing {
  also: Standing[];
}

/** The ends of the replacement chain reachable from `start` through the pages already fetched. */
function supersededFrom(
  start: PublicationPage,
  pages: ReadonlyMap<string, PublicationPage>,
  isKnown: (id: string) => boolean,
): RelationTarget[] {
  const own = idAt(start.url);
  const seen = new Set([start.url]);
  const others = new Set<string>();
  const ends = new Map<string, RelationTarget>();
  const queue: PublicationPage[] = [start];
  for (const current of queue) {
    for (const { title, url } of current.replacements) {
      const id = idAt(url);
      if (id === undefined) {
        ends.set(url, { title, url });
      } else {
        if (id !== own) others.add(id);
        if (id !== own && isKnown(id)) {
          ends.set(id, id);
        } else if (!seen.has(url)) {
          const found = pages.get(url);
          if (found) {
            queue.push(found);
            seen.add(found.url);
          }
          if (id !== own && !found?.replacements.length) ends.set(id, id);
        }
      }
      seen.add(url);
    }
  }
  // Two publications that replace each other have no end.
  return ends.size > 0 ? [...ends.values()] : [...others];
}

/**
 * Follows the pages that replaced `first` to those that nothing replaced.
 *
 * Each update of a publication has a page of its own under the same id and withdraws the one before it, so the last page with the id of `first` is the publication as it stands. A page is read once, and one of a publication that `isKnown` holds isn't read at all: the catalog follows it from there. Every other publication whose page was read comes back in `also` at its newest printing, with its own reachable replacements.
 */
async function follow(
  first: PublicationPage,
  isKnown: (id: string) => boolean,
  io: SourceIo,
): Promise<Followed> {
  const own = idAt(first.url);
  const seen = new Set([first.url]);
  const pages = new Map<string, PublicationPage>([[first.url, first]]);
  const fetched = new Map<string, PublicationPage[]>();
  const missingUpdate = new Set<string>();
  let page = first;
  let current = [first];
  while (current.length > 0) {
    const next: { fromId: string | undefined; id: string; url: string }[] = [];
    for (const from of current) {
      const fromId = idAt(from.url);
      for (const { url } of from.replacements) {
        const id = idAt(url);
        if (id !== undefined && !(id !== own && isKnown(id)) && !seen.has(url)) {
          next.push({ fromId, id, url });
        }
        seen.add(url);
      }
    }
    const read = await Promise.all(
      next.map(async ({ fromId, id, url }) => ({
        fromId,
        id,
        url,
        found: await readPage(url, io),
      })),
    );
    current = [];
    for (const { found, fromId, id, url } of read) {
      if (found) {
        pages.set(url, found);
        pages.set(found.url, found);
        seen.add(found.url);
        current.push(found);
        if (id === own) page = found;
        else {
          const list = fetched.get(id);
          if (list) list.push(found);
          else fetched.set(id, [found]);
        }
      } else if (id === own) {
        // Its last printing alone says when it was withdrawn and what replaced it.
        throw broken(first.url, `NIST has no page for the newest printing of ${own}.`);
      } else if (fromId === id) {
        missingUpdate.add(id);
      }
    }
  }
  const also: Standing[] = [];
  for (const [id, printings] of fetched) {
    if (missingUpdate.has(id)) continue;
    const latest =
      printings.findLast((each) => !each.replacements.some(({ url }) => idAt(url) === id)) ??
      printings.at(-1);
    if (latest) also.push({ page: latest, supersededBy: supersededFrom(latest, pages, isKnown) });
  }
  return { page, supersededBy: supersededFrom(first, pages, isKnown), also };
}

/** What a page says of its publication's standing, as `src/domain/statuses.ts` spells it. Anything else is passed on as it is printed, and then nobody calls the publication current. */
function statusOf({ page, supersededBy }: Standing, listed: string | undefined): string {
  const { display, message = '', withdrawnOn } = page;
  if (withdrawnOn !== undefined || /^Withdrawn\b/i.test(message)) return 'Withdrawn';
  // "Obsoleted on February 03, 2023 by FIPS 186-5" says no more than the replacement does.
  if (message !== '' && supersededBy.length === 0) return message;
  return listed ?? splitDisplay(display).stage ?? 'Final';
}

/** `entry` with what the publication's page says, or an entry made from the page alone. */
function complete(entry: ListedEntry | undefined, standing: Standing): ListedEntry {
  const { page, supersededBy } = standing;
  const { abstract, authors, keywords, publisherNote, textUrl, withdrawnOn } = page;
  const { id = '', ...publication } = nistPublication(pathOf(page.url)) ?? {};
  const known = entry ?? {
    ...publication,
    id,
    body: 'nist' as const,
    title: page.title,
    aliases: namesOf(splitDisplay(page.display).printed, id),
    // Only what is out of force has a page and is in neither list.
    indexable: false,
  };
  // The list has the exact day where the page has a month, unless a later printing has come out.
  const published = (entry?.url === page.url && entry.published) || page.published;
  return {
    ...known,
    url: page.url,
    status: statusOf(standing, entry?.status),
    ...(abstract !== undefined && { abstract }),
    ...(authors.length > 0 && { authors }),
    ...(keywords.length > 0 && { keywords }),
    ...(published !== undefined && { published }),
    ...(publisherNote !== undefined && { publisherNote }),
    ...(supersededBy.length > 0 && { supersededBy }),
    ...(textUrl !== undefined && { textUrl }),
    ...(withdrawnOn !== undefined && { withdrawnOn }),
  };
}

/** What NIST's two lists hold. */
export interface PublicationLists {
  entries: ListedEntry[];
  groups: { id: string; members: string[] }[];
  /** ISO 8601. */
  readAt: string;
}

/**
 * Reads both lists. They name no replacements and still show FIPS 140-2 as final, so the page of each final publication with a later final one in its series is read too.
 *
 * @throws McpError with `data.reason: 'source_unavailable'` when a list has fewer rows than it states, a row can't be read, or one of those pages can't.
 */
export async function loadPublications(io: SourceIo): Promise<PublicationLists> {
  const lists = await Promise.all(LISTS.map((list) => readList(list, io)));
  const byId = new Map<string, ListedEntry>();
  for (const entry of lists.flatMap(({ entries }) => entries)) {
    const other = byId.get(entry.id);
    // Of two printings of one publication, the entry is the newest.
    if (!other || (other.published ?? '') < (entry.published ?? '')) byId.set(entry.id, entry);
  }
  const series = new Map(
    [...Map.groupBy(byId.values(), (entry) => entry.series ?? entry.id)].map(([name, members]) => [
      name,
      relate(members),
    ]),
  );
  const isFinal = (id: string) => byId.get(id)?.status === 'Final';
  const entries = await Promise.all(
    [...series.values()].flat().map(async (entry) => {
      if (isDraft(entry) || !entry.newerInSeries?.some(isFinal)) return entry;
      const page = await readPage(entry.url, io);
      if (!page) throw broken(entry.url, `NIST lists ${entry.id} and has no page for it.`);
      return complete(entry, await follow(page, (id) => byId.has(id), io));
    }),
  );
  return {
    entries,
    groups: partGroups(series),
    readAt: lists.map(({ readAt }) => readAt).sort()[0] ?? '',
  };
}

const ID =
  /^(?:FIPS(\d+(?:-\d+)?)|SP(\d+)-(\d+)([A-Z])?((?:pt|v)\d+)?(-sup)?(?:-(\d+|e\d+)|((?:r|ver)\d+))?)(?:-([a-z\d]+))?$/i;

/** The addresses to try for the page of an id, the likeliest first. A first printing can be gone when its updates are not. */
function pagesOf(id: string): string[] {
  const [, fips, family, number, letter, part, sup, edition, revision, stage] = ID.exec(id) ?? [];
  if (fips === undefined && family === undefined) return [];
  const publication =
    fips === undefined
      ? ['sp', family, number, letter, part, sup?.slice(1), edition, revision]
      : ['fips', fips];
  const base = `${SITE}/pubs/${publication.filter(Boolean).join('/').toLowerCase()}`;
  return stage === undefined
    ? [`${base}/final`, `${base}/upd1/final`, `${base}/upd2/final`]
    : [`${base}/${stage.toLowerCase()}`];
}

/** An entry as a list gave it: its standing in the list's terms. */
const asListed = ({
  currency: { newerInSeries, status },
  detailReadAt: _,
  ...entry
}: CatalogEntry): ListedEntry => ({
  ...entry,
  status,
  ...(newerInSeries.length > 0 && {
    newerInSeries: newerInSeries.flatMap(({ document }) => document ?? []),
  }),
});

/**
 * Completes an entry from its publication's page, or finds a publication the lists leave out, as they do every withdrawn one. Undefined: NIST has no page for it.
 *
 * `supersededBy` holds the ends of the chain of replacements, and `also` holds the other publications whose pages were read along the way.
 */
export async function readPublication(
  target: { entry: CatalogEntry } | { id: string },
  io: SourceIo,
): Promise<DetailEntry | undefined> {
  const entry = 'entry' in target ? asListed(target.entry) : undefined;
  // The AI RMF has no page on NIST's site for publications.
  if (entry && !entry.url.startsWith(`${SITE}/`)) return entry;
  for (const url of 'id' in target ? pagesOf(target.id) : [target.entry.url]) {
    const page = await readPage(url, io);
    if (!page) continue;
    const { also, ...standing } = await follow(page, () => false, io);
    const extras = also.map((item) => complete(undefined, item));
    return {
      ...complete(entry, standing),
      ...(extras.length > 0 && { also: extras }),
    };
  }
  return undefined;
}
