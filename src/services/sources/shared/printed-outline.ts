/**
 * @fileoverview Finds the lines of a printed document that are headings: the ones its own table of contents names, the ones the RFC Editor marked, and lines that are laid out like one.
 * @module src/services/sources/shared/printed-outline
 */

import { type ListedHeading, readContents } from './printed-contents.js';
import { indentOf, isBlank, isTitle, type Line } from './printed-lines.js';
import { sectionRole } from './section-roles.js';

/** `3.1. Title`, `B.2  Title`. */
const NUMBERED =
  /^(?<indent>\s*)(?<number>(?:\d{1,3}|[A-Z])(?:\.\d{1,3})*)(?<period>\.?)\s+(?<title>\S.*)$/;
const APPENDIX =
  /^\s*(?:appendix|annex)\s+(?<number>[A-Z](?:\.\d{1,3})*|[IVX]{1,4})(?!\w)[\s.:–-]*(?<title>.*)$/i;
const CHAPTER =
  /^\s*(?:chapter|section)\s+(?<number>\d{1,2})(?:\s?[.:]|\s+[–—-]{1,2}(?=\s))\s+(?<title>[A-Z].*)$/i;
const PART = /^\s*(?<number>[IVX]{1,5}(?:\.\d{1,2})*)\.?\s+(?:--?\s+)?(?<title>\S.*)$/;
const ROMAN = 'I II III IV V VI VII VIII IX X XI XII XIII XIV XV XVI XVII XVIII XIX XX'.split(' ');
const UNDERLINE = /^\s*(?:-{3,}|={3,}|_{3,}|~{3,})$/;

/** Headings that carry no number, compared without case and final punctuation. A line that says anything else is not taken for one. */
const UNNUMBERED: ReadonlySet<string> = new Set([
  'abstract',
  'acknowledgement',
  'acknowledgements',
  'acknowledgment',
  'acknowledgment of funding source',
  'acknowledgments',
  "author's address",
  "author's addresses",
  'author address',
  "authors' address",
  "authors' addresses",
  'authors addresses',
  'bibliography',
  "chair's address",
  'contents',
  'contributors',
  "contributors' addresses",
  'copyright',
  'copyright (c) notice',
  'copyright and license notice',
  'copyright notice',
  'copyright statement',
  'disclaimer of validity',
  'discussion',
  "editor's address",
  "editor's note",
  "editors' addresses",
  'expiration',
  'expiration date',
  'foreword',
  'full copyright statement',
  'full copyright statements',
  'iana considerations',
  'iesg note',
  'index',
  'informative references',
  'intellectual property',
  'intellectual property rights statement',
  'intellectual property statement',
  'introduction',
  'list of figures',
  'normative references',
  'notice',
  'preface',
  'references',
  'security considerations',
  'status of memo',
  'status of the memo',
  'status of this memo',
  'table of contents',
  'working group information',
]);

/** Only the first 120 characters count: every heading on the list is shorter. */
const unnumberedKey = (text: string) =>
  text
    .trimStart()
    .slice(0, 120)
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.:]+$/, '')
    .toLowerCase();

/** A document of several parts can have its references twice, and name them in its table of contents. */
const MAX_SAME_NAME = 3;

/** An entry of a table of contents ends in a page number, after dots or a gap. */
const isContentsEntry = (text: string) =>
  /(?:(?:\.\s?){4,}\s*[\divxl]+|\S\s{3,}\d{1,3}|\.{2,}\s*\d+)$/.test(text.slice(-100));

/** Dots that lead to a page number: an entry, whatever it stands under. */
const LEADER = /(?:\.\s?){4}\s*[\divxl]+$/i;

/**
 * Whether section `next` can come after `previous`: as its first child, or one more than an open number at any level. A document can leave numbers out, so up to three more is allowed below the top level.
 */
function follows(previous: string | undefined, next: string): boolean {
  const to = next.split('.');
  if (previous === undefined) return /^(?:[01AI]|1\.0|[1AI]\.1)$/.test(next);
  const from = previous.split('.');
  let same = 0;
  while (same < from.length && from[same] === to[same]) same++;
  const [part, below, ...rest] = to.slice(same);
  // The same number again, or a section around the last one.
  if (part === undefined || rest.length > 0) return false;
  const startsBelow = below === undefined || Number(below) <= 1;
  const last = from[same];
  if (last === undefined) return Number(part) <= (below === undefined ? 2 : 1) && startsBelow;
  const step = /^\d+$/.test(part)
    ? Number(part) - Number(last)
    : (part.codePointAt(0) ?? 0) - (last.codePointAt(0) ?? 0);
  return step >= 1 && step <= (same === 0 ? 1 : 3) && startsBelow;
}

/** A line that opens a section. */
export interface FoundHeading {
  anchor?: string | undefined;
  heading: string;
  number?: string;
  /** What stands after the heading on its line, and is the start of the section's text. */
  rest?: string;
  /** For a heading without a number: the address of the section it belongs to, when the table of contents says so. */
  within?: string;
}

/** Finds the lines that are headings. */
export class Outline {
  readonly headings = new Map<number, FoundHeading>();
  /** Lines that finish a heading or underline one. */
  readonly continuations = new Set<number>();
  /** The tables of contents, with their headings. */
  readonly tableLines = new Set<number>();
  /** The indentation of most lines. */
  readonly body: number;
  readonly #lines: readonly Line[];
  /** For each line, the nearest one before and after it that isn't left out. */
  readonly #before: number[] = [];
  readonly #after: number[] = [];
  /** What the document's table of contents names, by line. */
  readonly #listed: ReadonlyMap<number, ListedHeading>;
  readonly #listedNumbers: ReadonlySet<string>;
  /** How many lines say the same, by `unnumberedKey()`. */
  readonly #times = new Map<string, number>();
  /** Section numbers that the RFC Editor marked somewhere, so that they aren't looked for in plain lines. */
  readonly #marked: ReadonlySet<string>;
  readonly #hasMarks: boolean;
  /** Numbers and letters are counted apart: numbered sections can go on after the appendices. */
  #lastNumber: string | undefined;
  #lastLetter: string | undefined;
  /** The document numbers its parts I, II, and III. */
  readonly #hasParts: boolean;
  #lastPart: string | undefined;
  /** Each part has a section 1 of its own, whose address is `II.1`. */
  readonly #startsAgain: boolean;
  #isInContents = false;
  #isInReferences = false;
  /** Lines at the margin are headings, and so are centred ones in capitals. */
  readonly #readsMargin: boolean;
  #hasCentred = false;
  /** The numbers that begin a line to the left of the text. */
  readonly #atMargin = new Set<string>();

  constructor(lines: readonly Line[], readsMargin = false) {
    this.#lines = lines;
    this.#readsMargin = readsMargin;
    // The title is set like the headings where nothing marks it.
    this.#hasCentred = lines.some((line) => isTitle(line) && !line.isLeftOut);
    let kept = -1;
    for (const [i, line] of lines.entries()) {
      this.#before.push(kept);
      if (!line.isLeftOut) kept = i;
    }
    kept = lines.length;
    for (let i = lines.length - 1; i >= 0; i--) {
      this.#after[i] = kept;
      if (!lines[i]?.isLeftOut) kept = i;
    }
    const indents = new Map<number, number>();
    for (const line of lines) {
      if (line.isLeftOut || isBlank(line)) continue;
      const indent = indentOf(line.text);
      indents.set(indent, (indents.get(indent) ?? 0) + 1);
    }
    this.body = [...indents].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0;
    this.#hasMarks = lines.some((line) => (line.heading?.level ?? 1) > 1);
    this.#marked = new Set(
      lines.flatMap(({ heading }) =>
        heading?.anchor ? [heading.anchor.replace(/^(?:section|appendix)-/, '')] : [],
      ),
    );
    for (const line of lines) {
      const key = line.isLeftOut ? '' : unnumberedKey(line.text);
      if (key !== '') this.#times.set(key, (this.#times.get(key) ?? 0) + 1);
    }
    const { headings, tables } = readContents(lines);
    for (const { heading, end } of tables) {
      for (let i = heading; i < end; i++) this.tableLines.add(i);
    }
    const alone = lines.filter(
      (line, i) =>
        !line.isLeftOut && !isBlank(line) && this.#isBlankBefore(i) && !this.tableLines.has(i),
    );
    this.#hasParts = [/^\s*I\.?\s+[A-Z]/, /^\s*II\.?\s+[A-Z]/].every((part) =>
      alone.some(({ text }) => part.test(text)),
    );
    for (const [i, line] of lines.entries()) {
      const { number, title } = NUMBERED.exec(line.text)?.groups ?? {};
      const isHeading =
        !line.isLeftOut && /^[A-Z]/.test(title ?? '') && indentOf(line.text) < this.body;
      if (number && isHeading && this.#isBlankBefore(i)) this.#atMargin.add(number);
    }
    this.#startsAgain =
      this.#hasParts && alone.filter(({ text }) => /^\s*1\.\s+[A-Z]/.test(text)).length > 1;
    this.#listed = headings;
    this.#listedNumbers = new Set([...headings.values()].flatMap(({ number }) => number ?? []));
    const tableEnds = new Map(tables.map(({ heading, end }) => [heading, end]));
    let isAfterTable = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line === undefined || line.isLeftOut || isBlank(line)) continue;
      const tableEnd = tableEnds.get(i);
      if (tableEnd !== undefined) {
        const { number, title = line.text } = NUMBERED.exec(line.text)?.groups ?? {};
        this.#add(i, { heading: title.trim().replace(/:$/, ''), ...(number && { number }) });
        this.#isInContents = false;
        i = tableEnd - 1;
      } else if (!isTitle(line) || this.#listed.has(i)) {
        this.#read(i, line);
        if (isAfterTable && !this.headings.has(i)) this.#opensText(i, line);
      }
      isAfterTable = tableEnd !== undefined;
    }
  }

  /** RFC 1058 goes on after its table of contents with "Overview", which the table doesn't name. */
  #opensText(at: number, line: Line): void {
    const text = line.text.trim();
    const isTitle = /^[A-Z][^.,;:]{2,50}$/.test(text) && !/\s{3}/.test(text);
    if (!isTitle || indentOf(line.text) >= this.body) return;
    if (this.#isBlankBefore(at) && this.#isBlankAfter(at)) this.#add(at, { heading: text });
  }

  /** Tries the kinds of heading in turn. */
  #read(at: number, line: Line): void {
    if (this.continuations.has(at) || this.#isListed(at, line)) return;
    if (this.#continuesHeading(at, line) || this.#isUnderlined(at, line)) return;
    if (this.#isInContents ? isContentsEntry(line.text) : LEADER.test(line.text.slice(-60))) return;
    if (this.#isAppendix(at, line) || this.#isChapter(at, line) || this.#isPart(at, line)) return;
    if (this.#isUnnumbered(at, line) || this.#isAtMargin(at, line)) return;
    const { number, period, title, indent } = NUMBERED.exec(line.text)?.groups ?? {};
    if (number === undefined || title === undefined || this.#listedNumbers.has(number)) return;
    // A numbered list of references goes on where the sections the table of contents names end.
    if (this.#listedNumbers.size > 3 && this.#isInReferences && !number.includes('.')) return;
    const second = line.heading ? undefined : this.#secondLine(at, number, title);
    const isAccepted = line.heading
      ? this.#isMarkedHeading(at, number, title, period !== '')
      : (second !== undefined || this.#isBlankAfter(at)) &&
        this.#isPlainHeading(at, number, title, period !== '', indent?.length ?? 0);
    if (!isAccepted) return;
    if (second !== undefined) {
      this.continuations.add(second);
      const heading = `${title.trim()} ${this.#lines[second]?.text.trim() ?? ''}`;
      this.#add(at, { heading, number });
      return;
    }
    const end = line.heading?.end ?? line.text.length;
    const rest = line.text.slice(end).trim();
    const printed = NUMBERED.exec(line.text.slice(0, end))?.groups?.title ?? title;
    this.#add(at, {
      anchor: line.heading?.anchor,
      heading: printed.trim(),
      number,
      ...(rest !== '' && { rest }),
    });
  }

  #add(at: number, heading: FoundHeading): void {
    this.headings.set(at, heading);
    const { number } = heading;
    const isNested = number?.includes('.') || (this.#startsAgain && this.#lastPart !== undefined);
    this.#isInReferences = !isNested && sectionRole(heading.heading) === 'references';
    this.#isInContents = number === undefined && /contents|list of figures/i.test(heading.heading);
    if (number === undefined) return;
    if (/^\d/.test(number)) {
      this.#lastNumber = number;
      if (this.#startsAgain && this.#lastPart) heading.number = `${this.#lastPart}.${number}`;
    } else if (this.#hasParts && /^[IVX]+(?:\.|$)/.test(number)) this.#lastPart = number;
    else if (/^[A-Z](?:\.|$)/.test(number)) this.#lastLetter = number;
  }

  #isListed(at: number, line: Line): boolean {
    const listed = this.#listed.get(at);
    if (listed === undefined) return false;
    const { continuations, ...heading } = listed;
    // The mark ends where the heading does.
    const end = line.heading?.anchor === undefined ? undefined : line.heading.end;
    const rest = end === undefined ? '' : line.text.slice(end).trim();
    if (rest !== '' && heading.heading.endsWith(rest)) {
      heading.heading = heading.heading.slice(0, -rest.length).trimEnd();
      heading.rest = rest;
    }
    // The table can print less of a long heading than the text does.
    if (continuations.length === 0 && line.heading === undefined && heading.number) {
      const second = this.#secondLine(at, heading.number, heading.heading);
      if (second !== undefined) {
        heading.heading += ` ${this.#lines[second]?.text.trim() ?? ''}`;
        continuations.push(second);
      }
    }
    this.#add(at, { ...heading, anchor: line.heading?.anchor });
    for (const line of continuations) this.continuations.add(line);
    return true;
  }

  /** RFC 1011 has "OTHER REFERENCES:" under each of its protocols: a line that comes back so often names no section. */
  #isLabel({ text }: Line): boolean {
    return (this.#times.get(unnumberedKey(text)) ?? 0) > MAX_SAME_NAME;
  }

  #isBlankBefore(at: number): boolean {
    const line = this.#lines[this.#before[at] ?? -1];
    return line === undefined || isBlank(line);
  }

  #isBlankAfter(at: number): boolean {
    const line = this.#lines[this.#after[at] ?? -1];
    return line === undefined || isBlank(line);
  }

  /** The second line of a long heading is marked as one and has no number of its own. */
  #continuesHeading(at: number, line: Line): boolean {
    if (!line.heading || line.heading.anchor !== undefined) return false;
    if (NUMBERED.test(line.text) || APPENDIX.test(line.text)) return false;
    let first = this.#before[at] ?? -1;
    while (this.continuations.has(first)) first = this.#before[first] ?? -1;
    const heading = this.headings.get(first);
    if (heading === undefined) return false;
    heading.heading += ` ${line.text.trim()}`;
    this.continuations.add(at);
    return true;
  }

  /** RFC 768 underlines its headings with dashes. */
  #isUnderlined(at: number, line: Line): boolean {
    const rule = this.#lines[at + 1];
    if (line.heading || !rule || rule.isLeftOut || !UNDERLINE.test(rule.text)) return false;
    const heading = line.text.trim();
    const isFitting =
      indentOf(rule.text) === indentOf(line.text) &&
      Math.abs(rule.text.trim().length - heading.length) <= 2;
    if (!isFitting || !this.#isBlankBefore(at) || !this.#isBlankAfter(at + 1)) return false;
    if (NUMBERED.test(line.text)) return false;
    this.#add(at, { heading });
    this.continuations.add(at + 1);
    return true;
  }

  #isUnnumbered(at: number, line: Line): boolean {
    const key = unnumberedKey(line.text);
    const isKnown = UNNUMBERED.has(key) || sectionRole(key) !== undefined;
    if (line.heading || !isKnown || this.#isLabel(line)) return false;
    if (!this.#isBlankBefore(at)) return false;
    const indent = indentOf(line.text);
    // Some documents start the text right below these.
    const isTight =
      indent === 0 &&
      /^(?:abstract|status of|copyright|table of|full copy|acknowl|author)/.test(key);
    if (!this.#isBlankAfter(at) && !isTight) return false;
    const isInsideText = this.body > 0 && indent >= this.body;
    if (this.#isInContents && isInsideText && !/abstract|introduction/.test(key)) return false;
    // These lines say nothing else, wherever they stand.
    const isLegal =
      /^(?:(?:full )?copyright statement|disclaimer of validity|intellectual property statement)$/.test(
        key,
      );
    const isPlaced =
      indent < this.body ||
      indent === 0 ||
      indent >= 20 ||
      ((this.headings.size === 0 || isLegal) && indent <= this.body);
    if (!isPlaced) return false;
    this.#add(at, { heading: line.text.trim().replace(/:$/, '') });
    return true;
  }

  /** RFC 987 heads its parts "Chapter 1 -- Overview", and numbers the sections in them 1.1 and 1.2. */
  #isChapter(at: number, line: Line): boolean {
    const { number, title } = CHAPTER.exec(line.text)?.groups ?? {};
    if (number === undefined || title === undefined) return false;
    if (this.#listedNumbers.has(number) || !this.#follows(number)) return false;
    if (!this.#isBlankBefore(at) || !this.#isBlankAfter(at)) return false;
    this.#add(at, { anchor: line.heading?.anchor, heading: title.trim(), number });
    return true;
  }

  /** `II.  THE PROTOCOL`, `IV.2 -- Printing Conventions`. */
  #isPart(at: number, line: Line): boolean {
    const { number = '', title = '' } = PART.exec(line.text)?.groups ?? {};
    if (!this.#hasParts || number === '' || this.#listedNumbers.has(number)) return false;
    if (!this.#isBlankBefore(at) || !this.#isBlankAfter(at)) return false;
    const [part = '', ...below] = number.split('.');
    const [open = '', ...last] = this.#lastPart?.split('.') ?? [];
    // Before the first part, `open` is in no list, which gives -1.
    const isNext =
      below.length === 0
        ? ROMAN.indexOf(part) === ROMAN.indexOf(open) + 1
        : part === open && follows(last.join('.') || '0', below.join('.'));
    if (!isNext || /^[a-z]|[^A-Z][.,;]$/.test(title)) return false;
    this.headings.set(at, { anchor: line.heading?.anchor, heading: title.trim(), number });
    this.#lastPart = number;
    if (this.#startsAgain) this.#lastNumber = undefined;
    return true;
  }

  #isAppendix(at: number, line: Line): boolean {
    const { number: printed, title = '' } = APPENDIX.exec(line.text)?.groups ?? {};
    if (printed === undefined) return false;
    const number = printed.toUpperCase();
    if (this.#listedNumbers.has(number)) return false;
    if (!line.heading) {
      const indent = indentOf(line.text);
      const isAlone = this.#isBlankBefore(at) && indent <= this.body;
      const isShort = !/[.,;]$/.test(line.text) && line.text.trim().length < 76;
      if (!isAlone || !isShort || this.#isInContents || this.#marked.has(number)) return false;
      const isAtMargin = indent < this.body && this.#isBlankAfter(at);
      if (this.#hasMarks && title === '' && !isAtMargin) return false;
      if (this.headings.size > 0 && !/^(?:[A-Z]|$)/.test(title)) return false;
    }
    const below = title === '' ? this.#titleBelow(at, number) : undefined;
    const heading = title.trim() || below || `Appendix ${number}`;
    this.#add(at, { anchor: line.heading?.anchor, heading, number });
    return true;
  }

  /** RFC 821 prints "APPENDIX A" on one line and its title alone on the next. */
  #titleBelow(at: number, number: string): string | undefined {
    let i = this.#after[at] ?? -1;
    while (this.#lines[i] && isBlank(this.#lines[i] as Line)) i = this.#after[i] ?? -1;
    const title = this.#lines[i]?.text.trim();
    if (title === undefined || !this.#isBlankAfter(i)) return undefined;
    // "A.1  Hello messages" is the first section of the appendix.
    const isTitle = /^[A-Z].*[^.,;:]$/.test(title) && !title.startsWith(`${number}.`);
    if (title.length > 60 || !isTitle) return undefined;
    this.continuations.add(i);
    return title;
  }

  /**
   * A line that stands alone to the left of the text it is over: RFC 854 and RFC 1149 have no other headings.
   *
   * Elsewhere such a line is a title inside a numbered section, whose number is the address people cite.
   */
  #isAtMargin(at: number, line: Line): boolean {
    const text = line.text.trim();
    const indent = indentOf(line.text);
    // RFC 739 centres its headings in capitals. The first line set that way is the title.
    const isCentred = indent >= 15 && /[A-Z]{4}/.test(text) && !/[a-z\d]/.test(text);
    if (isCentred && !this.#hasCentred) {
      this.#hasCentred = true;
      return false;
    }
    if (!this.#readsMargin || line.heading || this.#isLabel(line)) return false;
    if (indent >= this.body && !isCentred) return false;
    if (!this.#isBlankBefore(at) || !this.#isBlankAfter(at)) return false;
    if (text.length > 70 || !/^[A-Z]/.test(text) || /[.,;]$|\s{3,}/.test(text)) return false;
    if (!/[A-Za-z]{3}/.test(text) || UNDERLINE.test(text)) return false;
    // "The title of the full report is:" begins a sentence.
    if (text.endsWith(':') && (text.match(/(?<!\S)[a-z]{2,}/g)?.length ?? 0) > 2) return false;
    let i = this.#after[at] ?? -1;
    while (this.#lines[i] && isBlank(this.#lines[i] as Line)) i = this.#after[i] ?? -1;
    const below = this.#lines[i];
    if (below === undefined || indentOf(below.text) <= indent !== isCentred) return false;
    this.#add(at, { heading: text.replace(/:$/, '') });
    return true;
  }

  #follows(number: string): boolean {
    const last = /^\d/.test(number) ? this.#lastNumber : this.#lastLetter;
    return follows(last, number);
  }

  /** The second line of a long heading that isn't marked. The first one is full, and the second is indented further. */
  #secondLine(at: number, number: string, title: string): number | undefined {
    const next = this.#after[at] ?? -1;
    const [line, second] = [this.#lines[at], this.#lines[next]];
    if (line === undefined || second === undefined || isBlank(second)) return undefined;
    const isWrapped =
      number.includes('.') &&
      line.text.length >= 55 &&
      indentOf(second.text) > indentOf(line.text) &&
      title.length + second.text.trim().length <= 120;
    return isWrapped && this.#isBlankAfter(next) ? next : undefined;
  }

  /** The RFC Editor's tool also marks lines that only begin with a number, such as "28 Aug 1980". */
  #isMarkedHeading(at: number, number: string, title: string, hasPeriod: boolean): boolean {
    // "04 c c a where a is the amount of data" is a line of a figure, and "1  487.6  288.7  86" a row of RFC 619's table.
    if (!/[A-Za-z]/.test(title)) return false;
    if (this.#follows(number) && !/^[a-z]\s[a-z]\s/.test(title)) return true;
    return (
      this.#isBlankBefore(at) &&
      this.#isBlankAfter(at) &&
      /^[^a-z]/.test(title) &&
      !/[,;]$/.test(title) &&
      /[A-Za-z]{3}/.test(title) &&
      (hasPeriod || !/^\d{3}/.test(number))
    );
  }

  #isPlainHeading(
    at: number,
    number: string,
    title: string,
    hasPeriod: boolean,
    indent: number,
  ): boolean {
    const isTopLevel = !number.includes('.');
    if (this.#marked.has(number) || !this.#isBlankBefore(at)) return false;
    if (isTopLevel && !/^\d/.test(number)) return false;
    if (title.length > 70 || !/[A-Za-z]{2}|^[A-Z]\.\d+$/.test(title) || /\s{4,}/.test(title)) {
      return false;
    }
    // A document without numbered sections can have a numbered list.
    if (this.#readsMargin && isTopLevel) return false;
    // To the left of the text there are only headings, such as "4.2.1.  http URI Scheme".
    if (isTopLevel || indent >= this.body) {
      if (/[.;,:]$/.test(title) && !/\b(?:etc|Inc)\.$/.test(title)) return false;
      // `ftpServer` can start a heading. Another word in lowercase starts the rest of a sentence.
      if (/^[a-z]/.test(title) && !/^[a-z]+[A-Z]/.test(title)) return false;
    }
    const isCentred = indent >= 20;
    // "2.  Write it" in the column of the text is an item when "2.  Model" stands at the margin.
    if (isTopLevel && indent === this.body && this.#atMargin.has(number)) return false;
    if (isTopLevel && indent > this.body) {
      if (!hasPeriod || (!isCentred && this.headings.size > 0 && this.#lastNumber !== undefined)) {
        return false;
      }
    }
    if (this.#isInContents && indent > 0 && indent >= this.body && !isCentred) return false;
    if (!this.#follows(number)) return false;
    // In a document with marks, a first section that has none is more often an item of a list.
    const isFirst = this.#lastNumber === undefined && this.#lastLetter === undefined;
    return !(this.#hasMarks && isTopLevel && indent > 0 && !isCentred && isFirst);
  }
}
