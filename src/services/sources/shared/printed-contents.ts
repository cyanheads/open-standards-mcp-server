/**
 * @fileoverview Reads the table of contents a document prints of itself, and finds the heading of each section it names. Lines of the table are not headings, whatever they look like.
 * @module src/services/sources/shared/printed-contents
 */

import { indentOf, isBlank, type Line } from './printed-lines.js';
import { sectionRole } from './section-roles.js';

/** A number or letter at the start of a line, and what follows it. */
interface NumberedLine {
  /** Without a final period. Letters are in upper case. */
  number: string;
  /** Empty when the title is on the next line. */
  title: string;
}

/** A heading that the table of contents names. */
export interface ListedHeading {
  /** Lines that finish the heading. */
  continuations: number[];
  /** As the heading prints it, not the table. */
  heading: string;
  /** The address. A letter or number that starts again in each part has its part's in front: `III.B`. */
  number?: string;
  /** What stands after the heading on its line, and is the start of the section's text. */
  rest?: string;
  /** For a title without a number: the address of the section it is listed under. */
  within?: string;
}

export interface DocumentContents {
  /** By line. */
  headings: ReadonlyMap<number, ListedHeading>;
  /** From the heading of each table to the line after its last entry. */
  tables: readonly { heading: number; end: number }[];
}

interface Entry {
  /** Set for a numbered section, and different from `number` when numbers start again in each part. */
  address?: string;
  key: string;
  number?: string;
  within?: string;
}

interface FoundEntry {
  hasPage: boolean;
  indent: number;
  number?: string;
  /** The column its number ends in. */
  numberEnd: number;
  title: string;
}

const NUMBERED_LINE =
  /^\s*(?:(?<kind>appendix|annex|section|chapter|part)\s+)?(?<number>(?:\d{1,3}|[A-Z]|[IVX]{2,5})(?:\.(?:\d{1,3}|[A-Z](?![A-Za-z])))*)(?![\w,])(?:[.:)]*\s*(?:--?\s+|\s)|[.)]+(?=[A-Z][a-z])|[.:)]?$)\s*(?<title>.*)$/i;

/** Splits a line that begins with a section number, as headings and contents entries do. */
function numberedLine(text: string): NumberedLine | undefined {
  const { kind, number, title = '' } = NUMBERED_LINE.exec(text)?.groups ?? {};
  if (number === undefined) return undefined;
  // "a" and "i" begin items and sentences.
  if (kind === undefined && /[a-z]/.test(number)) return undefined;
  // Appendix 1 is not section 1.
  const isAppendix = /^a/i.test(kind ?? '') && /^\d/.test(number);
  return {
    number: isAppendix ? `Appendix ${number}` : number.toUpperCase(),
    title: title.trim(),
  };
}

/** The letters and digits of a title, to compare it as a table and a heading print it. */
const titleKey = (title: string) =>
  title
    .slice(0, 200)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * What is left of a contents entry without its page number. Undefined when it has none: after dots, or after a gap of two spaces.
 *
 * One space is enough before a number that can come next in the table, when `lastPage` is the one of the entry before.
 */
function withoutPageNumber(text: string, lastPage?: number): string | undefined {
  const [found, page = ''] =
    /[\s.](\d{1,3}|[ivxl]{1,6}|[A-Z]?-?\d{1,3}-\d{1,3})$/i.exec(text.slice(-10)) ?? [];
  if (found === undefined) return undefined;
  const gapEnd = text.length - page.length;
  let end = gapEnd;
  while (end > 0 && /[\s._]/.test(text.charAt(end - 1))) end--;
  const gap = text.slice(end, gapEnd);
  const isNext = lastPage !== undefined && Number(page) >= lastPage && Number(page) < lastPage + 9;
  const isGap = isNext || /\.\s?\./.test(gap) || (end > 0 && /\s{2}/.test(gap));
  return isGap ? text.slice(0, end) : undefined;
}

const HEADING =
  /^(?:\d{1,2}\.? )?(?:(?:brief|short|detailed|full) )?(?:table of )?contents(?: of this (?:document|memo))?[.:]?(?: page)?$/i;

function isContentsHeading(text: string): boolean {
  const plain = text.slice(0, 200).trim().replace(/\s+/g, ' ');
  return HEADING.test(plain) || /^t ?a ?b ?l ?e ?o ?f ?c ?o ?n ?t ?e ?n ?t ?s$/i.test(plain);
}

/** Figures and tables are listed after the sections. They have captions, not headings. */
const CAPTION = /^(?:figure|fig\.|table|exhibit)\s+[\dA-Z]/i;
const CAPTIONS = /^(?:list of )?(?:figures|tables|illustrations|exhibits)$/i;
/** Stands over a column or a group of entries. */
const GROUP = /^(?:page|section|appendix|part|chapter)s?(?: (?:no\.?|numbers?))?$/i;

/** A table goes on over this many lines that name no section, such as "Part Two". */
const MAX_OTHER_LINES = 5;
const MIN_ENTRIES = 3;
/** How many tables of a document have their headings looked for. */
const MAX_TABLES = 12;
/** How many entries with one number, or with one title and no number, are looked for: a misprint gives a number twice. */
const MAX_SAME_ENTRIES = 8;

/** A line as it would be read if it were a heading. */
interface NumberedTitle {
  line: number;
  /** Absent when the line is read as a title from its first word on. */
  number?: string;
  title: string;
}

/** A document's lines, looked up by what a contents entry says. */
class HeadingLines {
  readonly #lines: readonly Line[];
  readonly #byNumber = new Map<string, { line: number; title: string }[]>();
  readonly #byTitle = new Map<string, NumberedTitle[]>();

  constructor(lines: readonly Line[]) {
    this.#lines = lines;
    const add = <T>(map: Map<string, T[]>, key: string, value: T) => {
      const held = map.get(key);
      if (held) held.push(value);
      else map.set(key, [value]);
    };
    for (const [i, line] of lines.entries()) {
      if (line.isLeftOut || isBlank(line)) continue;
      const found: NumberedTitle[] = [{ line: i, title: line.text.trim() }];
      const numbered = numberedLine(line.text);
      if (numbered) {
        found.push({ line: i, ...numbered });
        add(this.#byNumber, numbered.number, { line: i, ...numbered });
      }
      if (line.text.length > 120) continue;
      for (const heading of found) {
        const key = titleKey(heading.title);
        if (key.length > 1) add(this.#byTitle, key, heading);
      }
    }
  }

  withNumber = (number: string): readonly NumberedTitle[] => this.#byNumber.get(number) ?? [];
  withTitle = (key: string): readonly NumberedTitle[] => this.#byTitle.get(key) ?? [];
  isRepeatedAfter = (key: string, line: number) => (this.withTitle(key).at(-1)?.line ?? -1) > line;

  /** Whether the line before or after this one is blank or part of a page's header or footer. */
  isEdge(line: number, step: -1 | 1): boolean {
    const other = this.#lines[line + step];
    return other === undefined || other.isLeftOut || isBlank(other);
  }
}

/** Reads the entries under a contents heading. Undefined when they don't make a table. */
function readTable(
  lines: readonly Line[],
  heading: number,
  document: HeadingLines,
): { end: number; found: FoundEntry[] } | undefined {
  const found: FoundEntry[] = [];
  const keys = new Set<string>();
  let last: FoundEntry | undefined;
  /** The line before this one isn't blank. */
  let isAdjacent = false;
  /** Under "List of Figures", until the next group. */
  let areCaptions = false;
  let others = 0;
  /** How many entries have a page number, and the last of those. */
  let pages = 0;
  let lastPage: number | undefined;
  let end = heading + 1;
  for (let i = heading + 1; i < lines.length && others <= MAX_OTHER_LINES; i++) {
    const line = lines[i];
    if (line === undefined || line.isLeftOut) continue;
    if (isBlank(line)) {
      isAdjacent = false;
      continue;
    }
    const text = line.text.replace(/^(\s*)[*o+-]\s+(?=\S)/, '$1');
    const head = withoutPageNumber(text, pages >= MIN_ENTRIES ? lastPage : undefined);
    const hasPage = head !== undefined;
    if (!hasPage && isContentsHeading(text)) break;
    if (hasPage) {
      pages++;
      others = 0;
      const page = Number(/\d+$/.exec(text)?.[0]);
      if (page > 0) lastPage = page;
    }
    const isInList = hasPage || pages < MIN_ENTRIES;
    const printed = (head ?? text).trim();
    const numbered = numberedLine(printed);
    const indent = indentOf(text);
    const isUnfinished = isAdjacent && last?.hasPage === false && !numbered;
    isAdjacent = true;
    if (isUnfinished && last && indent >= last.indent + (last.number === undefined ? 1 : 0)) {
      last.title += ` ${printed}`;
      last.hasPage = hasPage;
      if (isInList) end = i + 1;
      if (!hasPage) others++;
      continue;
    }
    const { number, title } = numbered ?? { number: undefined, title: printed };
    const isGroup = !hasPage && GROUP.test(printed);
    if (isGroup || (!hasPage && CAPTIONS.test(printed))) {
      areCaptions = !isGroup;
      last = undefined;
      continue;
    }
    if (areCaptions || CAPTION.test(printed)) {
      if (hasPage) end = i + 1;
      else others++;
      last = undefined;
      continue;
    }
    const key = titleKey(title);
    if (!hasPage) {
      // The first heading of the text itself.
      const isRepeated = number !== undefined && keys.has(`${number} ${key}`);
      if (isRepeated || (found[0] && key === titleKey(found[0].title))) break;
    }
    const isLikeTitle = /^[^a-z]|^[a-z]+[A-Z\d]/.test(title) && !/[.,;:]$/.test(title);
    const isEntry =
      hasPage ||
      (number !== undefined && (isLikeTitle || !isInList)) ||
      (isLikeTitle && key !== '' && document.isRepeatedAfter(key, i));
    // In a table with page numbers, a line without one is the first half of a title or no entry.
    if (isEntry && isInList) others = 0;
    else others++;
    if (!isEntry) {
      last = undefined;
      continue;
    }
    keys.add(`${number ?? ''} ${key}`);
    const numberEnd = /^\s*\S+/.exec(text)?.[0].length ?? 0;
    last = { hasPage, indent, numberEnd, title, ...(number !== undefined && { number }) };
    found.push(last);
    if (isInList) end = i + 1;
  }
  while (pages >= MIN_ENTRIES && found.at(-1)?.hasPage === false) found.pop();
  const first = found.find(({ number }) => number !== undefined)?.number;
  if (found.length < MIN_ENTRIES || (first && !/^(?:[01AI](?![\dA-Z])|I\b)/.test(first))) {
    return undefined;
  }
  return { end, found };
}

/** Gives every entry the address its section is cited by. */
function toEntries(found: readonly FoundEntry[]): Entry[] {
  const parts: { address: string; indent: number; numberEnd: number }[] = [];
  const entries: (Entry & { part?: string })[] = [];
  const simple = new Set<string>();
  let startsAgain = false;
  for (const { indent, number, numberEnd, title } of found) {
    const key = titleKey(title);
    // Numbers can be set flush right, as "III." over " IV." is.
    const isBeside = (part: { indent: number; numberEnd: number }) =>
      part.indent >= indent || (number !== undefined && part.numberEnd >= numberEnd);
    let part = parts.at(-1);
    while (part && isBeside(part)) {
      parts.pop();
      part = parts.at(-1);
    }
    const isOwnPart = sectionRole(title) !== undefined || /^(?:iana|security) cons/i.test(title);
    if (number === undefined) {
      if (isOwnPart) parts.length = 0;
      entries.push({ key, ...(part && !isOwnPart && { within: part.address }) });
      continue;
    }
    if (part && !number.includes('.')) {
      if (simple.has(number)) startsAgain = true;
      simple.add(number);
      entries.push({ address: number, key, number, part: part.address });
      parts.push({ address: `${part.address}.${number}`, indent, numberEnd });
    } else {
      entries.push({ address: number, key, number });
      parts.push({ address: number, indent, numberEnd });
    }
  }
  return entries.map(({ part, ...entry }) =>
    startsAgain && part !== undefined ? { ...entry, address: `${part}.${entry.address}` } : entry,
  );
}

/** One line that can be the heading of an entry. */
interface Candidate {
  heading: ListedHeading;
  line: number;
  weight: number;
}

/** How many letters two keys have in common at their beginning. */
function commonStart(a: string, b: string): number {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return i;
}

/** Finds the lines that can be headings of `entry`. The heading of an entry is worth more the closer it is to it and the more it stands alone. */
function candidatesFor(
  entry: Entry,
  lines: readonly Line[],
  document: HeadingLines,
  isInTable: (line: number) => boolean,
): Candidate[] {
  const { address, key, number, within } = entry;
  const candidates: Candidate[] = [];
  const consider = (line: number, title: string, cited: string | undefined) => {
    const isNumbered = cited !== undefined;
    const printed = lines[line];
    if (printed === undefined || isInTable(line)) return;
    if (withoutPageNumber(printed.text) !== undefined) return;
    const isMarked = printed.heading?.anchor !== undefined;
    const [isAfterBlank, isBeforeBlank] = [document.isEdge(line, -1), document.isEdge(line, 1)];
    let heading = title;
    let own = titleKey(title);
    const continuations: number[] = [];
    // The rest of a long heading, or the title of "APPENDIX A" on the line below it.
    for (let i = line + 1; own !== key && key.startsWith(own) && i < line + 6; i++) {
      const next = lines[i];
      if (next === undefined) break;
      if (next.isLeftOut || (own === '' && isBlank(next))) continue;
      const more = titleKey(next.text);
      const isMore = more !== '' && (key.startsWith(own + more) || (own + more).startsWith(key));
      if (!isMore || isInTable(i)) break;
      own += more;
      heading = `${heading} ${next.text.trim()}`.trim();
      continuations.push(i);
    }
    const common = commonStart(own, key);
    const shorter = Math.min(own.length, key.length);
    let agreement = 0;
    if (own === key) agreement = 6;
    else if (common === shorter && common >= 4) agreement = 4;
    else if (common >= 5) agreement = 2;
    const needsRoom = agreement < 6 || !isNumbered;
    const hasRoom = isMarked || (isAfterBlank && (agreement === 4 || isBeforeBlank || !isNumbered));
    if (agreement === 0 || (needsRoom && !hasRoom) || heading === '') return;
    const weight =
      (isNumbered ? 10 : 5) +
      agreement +
      (isMarked ? 3 : 0) +
      (isAfterBlank ? 2 : 0) +
      (isBeforeBlank ? 1 : 0);
    candidates.push({
      line,
      weight,
      heading: {
        continuations,
        // The table of RFC 1305 has "H.  Appendix H. Analysis of Errors…", and that of RFC 4122 "Appendix A - Sample Implementation".
        heading: heading.replace(
          /^appendix ([A-Z])(?:[.:]| ?[–—-]+)? +(?=\S)/i,
          (whole, letter: string) => (letter.toUpperCase() === cited ? '' : whole),
        ),
        ...(cited !== undefined && { number: cited }),
        ...(cited === undefined && within !== undefined && { within }),
      },
    });
  };
  if (number !== undefined) {
    for (const { line, title } of document.withNumber(number)) consider(line, title, address);
  }
  if (candidates.length === 0 && key.length >= 4) {
    // The text can print another number than the table, or none. Its own is the one people cite.
    for (const { line, number: own, title } of document.withTitle(key)) {
      if (/^[\p{L}\p{N}]/u.test(title)) consider(line, title, own ?? address);
    }
  }
  return candidates;
}

/** Best chains that end at or before each line: a Fenwick tree of maxima. */
class BestChains {
  readonly #tree: (Chain | undefined)[];

  constructor(size: number) {
    this.#tree = Array.from({ length: size + 1 });
  }

  before(line: number): Chain | undefined {
    let best: Chain | undefined;
    for (let i = line; i > 0; i -= i & -i) {
      const chain = this.#tree[i];
      if (chain && chain.weight > (best?.weight ?? 0)) best = chain;
    }
    return best;
  }

  add(chain: Chain): void {
    for (let i = chain.at.line + 1; i < this.#tree.length; i += i & -i) {
      if (chain.weight > (this.#tree[i]?.weight ?? 0)) this.#tree[i] = chain;
    }
  }
}

interface Chain {
  at: Candidate;
  previous?: Chain | undefined;
  weight: number;
}

/** Picks a heading for each entry so that the headings stand in the order of the entries, with the most weight in all. */
function matchInOrder(options: readonly (readonly Candidate[])[], size: number): Candidate[] {
  const best = new BestChains(size);
  let whole: Chain | undefined;
  for (const candidates of options) {
    const chains = candidates.map((at): Chain => {
      const previous = best.before(at.line);
      return { at, previous, weight: at.weight + (previous?.weight ?? 0) };
    });
    for (const chain of chains) {
      best.add(chain);
      if (chain.weight > (whole?.weight ?? 0)) whole = chain;
    }
  }
  const matched: Candidate[] = [];
  for (let chain = whole; chain; chain = chain.previous) matched.push(chain.at);
  return matched;
}

/** Finds the tables of contents of a document and the headings they name, in time proportional to its length. */
export function readContents(lines: readonly Line[]): DocumentContents {
  const document = new HeadingLines(lines);
  const tables: { heading: number; end: number; entries: Entry[] }[] = [];
  const inTable = new Set<number>();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line === undefined || line.isLeftOut || !isContentsHeading(line.text)) continue;
    const table = readTable(lines, i, document);
    if (table === undefined) continue;
    tables.push({ heading: i, end: table.end, entries: toEntries(table.found) });
    for (let at = i; at < table.end; at++) inTable.add(at);
    i = table.end - 1;
  }

  const headings = new Map<number, ListedHeading>();
  const known = new Set<string>();
  // A document can print a short table before a long one.
  const longest = tables.toSorted((a, b) => b.entries.length - a.entries.length);
  for (const { entries } of longest.slice(0, MAX_TABLES)) {
    const times = new Map<string, number>();
    const wanted = entries.filter(({ address, key }) => {
      const name = address ?? `"${key}"`;
      const before = times.get(name) ?? 0;
      times.set(name, before + 1);
      return !known.has(name) && before < MAX_SAME_ENTRIES;
    });
    const options = wanted.map((entry) =>
      candidatesFor(entry, lines, document, (line) => inTable.has(line) || headings.has(line)),
    );
    const matched = matchInOrder(options, lines.length);
    for (const { line, heading } of matched) headings.set(line, heading);
    const placed = new Set(matched);
    // A table can name the appendices before the references that are printed before them.
    for (const candidates of options) {
      const [only] = candidates;
      if (only === undefined || candidates.some((candidate) => placed.has(candidate))) continue;
      if (candidates.length > 1 || only.weight < 18 || headings.has(only.line)) continue;
      headings.set(only.line, only.heading);
    }
    for (const { address, key } of wanted) known.add(address ?? `"${key}"`);
  }
  return { headings, tables };
}
