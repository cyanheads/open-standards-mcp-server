/**
 * @fileoverview Reads documents that were typed for a printer: RFC 1 to 8649, whose HTML is one `pre` for each printed page, and plain-text Internet-Drafts. Sections, lists, and paragraphs are told apart by layout alone.
 * @module src/services/sources/shared/page-text
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type { Block, ParsedSection } from '../../../domain/model.js';
import { headingSlug, visibleText } from './html-reader.js';
import { walkHtml } from './html-walk.js';
import { sectionRole, statedInformative } from './section-roles.js';

/** One printed line. */
interface Line {
  /** Set when the line holds text that the RFC Editor marked as a heading. That is right most of the time. */
  heading?: { anchor?: string; level: number; end: number };
  ids: string[];
  /** Printed in grey: the RFC Editor marks most page headers and footers that way. */
  isGrey: boolean;
  /** Part of a page's header or footer. */
  isLeftOut: boolean;
  /** Position of its page in the document. */
  page: number;
  /** Tabs are 8 spaces, and spaces at its end are dropped. */
  text: string;
}

/** A document's lines, with what is known of each page. */
interface PrintedPages {
  lines: Line[];
  /** The fragment of each page that has one: `page-12`, `page-iii`. */
  pageIds: (string | undefined)[];
}

/** What is known of a document before its text is read. */
export interface PagedSource {
  /** For a page that marks no title. */
  title: string;
  /** Without a fragment. */
  url: string;
}

export interface PagedDocument {
  /** Document order. */
  sections: ParsedSection[];
  /** From the RFC Editor's markup. Absent in plain text. */
  title?: string;
}

const isBlank = ({ text }: Line) => text === '';
const indentOf = (text: string) => text.length - text.trimStart().length;

const newLine = (page: number): Line => ({
  ids: [],
  isGrey: false,
  isLeftOut: false,
  page,
  text: '',
});

/** Reads the lines out of the RFC Editor's page. Only text in a `pre` is the document's. */
function linesFromHtml(html: string): PrintedPages {
  const lines: Line[] = [];
  const pageIds: (string | undefined)[] = [undefined];
  let line = newLine(0);
  let preDepth = 0;
  let greyDepth = 0;
  let heading: { anchor?: string; level: number } | undefined;
  const endLine = (page: number) => {
    lines.push(line);
    line = newLine(page);
  };
  walkHtml(html, {
    open(element) {
      const { id, tag } = element;
      if (tag === 'pre') {
        preDepth++;
        if (element.has('newpage')) {
          pageIds.push(undefined);
          endLine(pageIds.length - 1);
        }
        return;
      }
      if (preDepth === 0) return;
      const level =
        tag === 'span' ? /^h([1-6])$/.exec(element.attributes.get('class') ?? '') : null;
      if (level) heading = { level: Number(level[1]) };
      if (tag === 'span' && element.has('grey')) greyDepth++;
      if (id === undefined) return;
      if (heading && element.has('selflink')) {
        heading.anchor = id;
        if (line.heading) line.heading.anchor = id;
      } else if (id.startsWith('page-')) pageIds[pageIds.length - 1] ??= id;
      else line.ids.push(id);
      return;
    },
    close(element) {
      if (element.tag === 'pre') preDepth--;
      else if (element.tag === 'span' && element.has('grey')) greyDepth--;
      else if (/^h[1-6]$/.test(element.attributes.get('class') ?? '')) heading = undefined;
    },
    text(text) {
      if (preDepth === 0) return;
      for (const [i, piece] of visibleText(text).split('\n').entries()) {
        if (i > 0) endLine(line.page);
        line.text += piece;
        if (!/\S/.test(piece)) continue;
        if (greyDepth > 0) line.isGrey = true;
        if (heading) {
          line.heading ??= { ...heading, end: 0 };
          line.heading.end = line.text.length;
        }
      }
    },
  });
  lines.push(line);
  return { lines, pageIds };
}

/** Reads the lines of a text file whose pages are separated by form feeds. */
function linesFromText(text: string): PrintedPages {
  const pages = text.replace(/\r\n?/g, '\n').split('\f');
  const lines = pages.flatMap((page, i) =>
    page.split('\n').map((line): Line => ({ ...newLine(i), text: visibleText(line) })),
  );
  return { lines, pageIds: pages.map(() => undefined) };
}

const FOOTER = /\[page\s+([\divxlc]+)\]/i;

/** Header lines differ from page to page only in their numbers. */
const withoutDigits = (text: string) => text.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();

/**
 * Marks the header and footer of every page.
 *
 * A header is the unbroken run of at most three lines at the top of a page other than the first, when one of them is grey or stands at the top of another page too. A footer is one of a page's last two lines when it holds `[Page 12]`, or the last one when it is grey.
 */
function leaveOutPageFurniture({ lines, pageIds }: PrintedPages): void {
  const pages: Line[][] = pageIds.map(() => []);
  for (const line of lines) pages[line.page]?.push(line);

  const headers = pages.slice(1).flatMap((page) => {
    const first = page.findIndex((line) => !isBlank(line));
    if (first === -1 || first > 2) return [];
    const end = page.findIndex((line, i) => i > first && isBlank(line));
    const run = page.slice(first, end === -1 ? undefined : end);
    return run.length > 3 ? [] : [run];
  });
  const times = new Map<string, number>();
  for (const run of headers) {
    for (const text of new Set(run.map((line) => withoutDigits(line.text)))) {
      times.set(text, (times.get(text) ?? 0) + 1);
    }
  }
  const isRepeated = (line: Line) => (times.get(withoutDigits(line.text)) ?? 0) > 1;
  for (const run of headers) {
    if (!run.some((line) => line.isGrey || isRepeated(line))) continue;
    for (const line of run) {
      // A heading can follow the header without a blank line. A header with a year in it can be marked as one.
      const isHeading = line.heading !== undefined && !/\d{4}/.test(line.text);
      if (!isHeading || line.isGrey || isRepeated(line)) line.isLeftOut = true;
    }
  }

  for (const [i, page] of pages.entries()) {
    const last = page.filter((line) => !isBlank(line) && !line.isLeftOut).slice(-2);
    const footer = last.findLast((line) => FOOTER.test(line.text)) ?? last.at(-1);
    if (footer === undefined) continue;
    const printed = FOOTER.exec(footer.text)?.[1];
    if (printed === undefined && !footer.isGrey) continue;
    footer.isLeftOut = true;
    if (printed !== undefined) pageIds[i] ??= `page-${printed.toLowerCase()}`;
  }
}

/** `3.1. Title`, `B.2  Title`. */
const NUMBERED =
  /^(?<indent>\s*)(?<number>(?:\d{1,3}|[A-Z])(?:\.\d{1,3})*)(?<period>\.?)\s+(?<title>\S.*)$/;
const APPENDIX =
  /^\s*(?:appendix|annex)\s+(?<number>[A-Z](?:\.\d{1,3})*|[IVX]{1,4})(?!\w)[\s.:–-]*(?<title>.*)$/i;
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

/** An entry of a table of contents ends in a page number, after dots or a gap. */
const isContentsEntry = (text: string) =>
  /(?:(?:\.\s?){4,}\s*[\divxl]+|\S\s{3,}\d{1,3}|\.{2,}\s*\d+)$/.test(text.slice(-100));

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
interface FoundHeading {
  anchor?: string | undefined;
  heading: string;
  number?: string;
  /** What stands after the heading on its line, and is the start of the section's text. */
  rest?: string;
}

/** Finds the lines that are headings. */
class Outline {
  readonly headings = new Map<number, FoundHeading>();
  /** Lines that finish a heading or underline one. */
  readonly continuations = new Set<number>();
  readonly #lines: readonly Line[];
  /** For each line, the nearest one before and after it that isn't left out. */
  readonly #before: number[] = [];
  readonly #after: number[] = [];
  /** The indentation of most lines. */
  readonly body: number;
  /** Section numbers that the RFC Editor marked somewhere, so that they aren't looked for in plain lines. */
  readonly #marked: ReadonlySet<string>;
  readonly #hasMarks: boolean;
  /** Numbers and letters are counted apart: numbered sections can go on after the appendices. */
  #lastNumber: string | undefined;
  #lastLetter: string | undefined;
  #isInContents = false;
  /** Lines at the margin are headings. */
  readonly #readsMargin: boolean;

  constructor(lines: readonly Line[], readsMargin = false) {
    this.#lines = lines;
    this.#readsMargin = readsMargin;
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
    for (const [i, line] of lines.entries()) {
      if (!line.isLeftOut && !isBlank(line) && !isTitle(line)) this.#read(i, line);
    }
  }

  /** Tries the kinds of heading in turn. */
  #read(at: number, line: Line): void {
    if (this.#continuesHeading(at, line) || this.#isUnderlined(at, line)) return;
    if (this.#isUnnumbered(at, line)) return;
    if (this.#isInContents && isContentsEntry(line.text)) return;
    if (this.#isAppendix(at, line) || this.#isAtMargin(at, line)) return;
    const { number, period, title, indent } = NUMBERED.exec(line.text)?.groups ?? {};
    if (number === undefined || title === undefined) return;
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
    this.#isInContents = number === undefined && /contents|list of figures/i.test(heading.heading);
    if (number === undefined) return;
    if (/^\d/.test(number)) this.#lastNumber = number;
    else this.#lastLetter = number;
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
    if (line.heading || !UNNUMBERED.has(key) || !this.#isBlankBefore(at)) return false;
    const indent = indentOf(line.text);
    // Some documents start the text right below these.
    const isTight =
      indent === 0 &&
      /^(?:abstract|status of|copyright|table of|full copy|acknowl|author)/.test(key);
    if (!this.#isBlankAfter(at) && !isTight) return false;
    const isInsideText = this.body > 0 && indent >= this.body;
    if (this.#isInContents && isInsideText && !/abstract|introduction/.test(key)) return false;
    const isPlaced =
      indent < this.body ||
      indent === 0 ||
      indent >= 20 ||
      (this.headings.size === 0 && indent <= this.body);
    if (!isPlaced) return false;
    this.#add(at, { heading: line.text.trim().replace(/:$/, '') });
    return true;
  }

  #isAppendix(at: number, line: Line): boolean {
    const { number: printed, title = '' } = APPENDIX.exec(line.text)?.groups ?? {};
    if (printed === undefined) return false;
    const number = printed.toUpperCase();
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
    if (!this.#readsMargin || indent >= this.body || line.heading) return false;
    if (!this.#isBlankBefore(at) || !this.#isBlankAfter(at)) return false;
    if (text.length > 70 || !/^[A-Z]/.test(text) || /[.,;]$|\s{3,}/.test(text)) return false;
    if (!/[A-Za-z]{3}/.test(text) || UNDERLINE.test(text)) return false;
    let i = this.#after[at] ?? -1;
    while (this.#lines[i] && isBlank(this.#lines[i] as Line)) i = this.#after[i] ?? -1;
    const below = this.#lines[i];
    if (below === undefined || indentOf(below.text) <= indent) return false;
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
    if (this.#follows(number)) return true;
    return (
      this.#isBlankBefore(at) &&
      this.#isBlankAfter(at) &&
      /^[^a-z]/.test(title) &&
      !/[,;]$/.test(title) &&
      /[A-Za-z]{3}/.test(title) &&
      (hasPeriod || number.includes('.') || !/^\d{3}/.test(number))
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
    if (title.length > 70 || !/[A-Za-z]{2}/.test(title) || /\s{4,}/.test(title)) return false;
    // To the left of the text there are only headings, such as "4.2.1.  http URI Scheme".
    if (isTopLevel || indent >= this.body) {
      if (/[.;,:]$/.test(title) && !/\b(?:etc|Inc)\.$/.test(title)) return false;
      // `ftpServer` can start a heading. Another word in lowercase starts the rest of a sentence.
      if (/^[a-z]/.test(title) && !/^[a-z]+[A-Z]/.test(title)) return false;
    }
    const isCentred = indent >= 20;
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

/** The title is marked as a heading of the first level that has no anchor. */
const isTitle = ({ heading }: Line) => heading?.level === 1 && heading.anchor === undefined;

const BULLET = /^(\s*)(o|\*|-|\+|•|\d{1,3}[.)]|\(?[a-z0-9]{1,3}\)|\[[\w.-]+\])(\s+)(?=\S)/i;

/** Items of one list have the same kind of mark. */
function kindOfMark(mark: string): string {
  if (/^\d/.test(mark)) return 'number';
  if (mark.startsWith('(')) return 'in brackets';
  if (mark.startsWith('[')) return 'reference';
  return mark.length > 1 ? 'letter' : mark;
}

/** Marks that are only a sign for "item". */
const isSign = (mark: string) => /^[o*+•-]$/.test(mark);

/**
 * Joins the lines of a paragraph. A word that was split at a hyphen is made whole: "application-" and "level" are "application-level".
 *
 * The space stays in "security- or privacy-sensitive".
 */
function joinLines(lines: readonly string[]): string {
  let text = '';
  let last = '';
  for (const line of lines) {
    const next = line.replace(/\s+/g, ' ').trim();
    if (next === '') continue;
    const isSplit =
      /[\p{L}\p{N}]-$/u.test(last.slice(-4)) &&
      /^[\p{L}\p{N}]/u.test(next) &&
      !/^(?:and|or|nor|to)\s/.test(next);
    text += text === '' || isSplit ? next : ` ${next}`;
    last = next;
  }
  return text;
}

/** Where a typist would have broken a line. The page is 72 columns wide, and the last 9 were often left empty. */
const FILL_COLUMN = 63;

/** Whether the lines were broken because they were full: the next word would not have fitted, on all lines or on three for every one that fails. */
function isFilled(lines: readonly string[]): boolean {
  let full = 0;
  let short = 0;
  for (const [i, line] of lines.entries()) {
    const next = lines[i + 1];
    if (next === undefined) break;
    const word = /\S+/.exec(next)?.[0] ?? '';
    const isFull =
      line.length + 1 + word.length > FILL_COLUMN || (line.length > 52 && /[.:?!]$/.test(line));
    if (isFull) full++;
    else short++;
  }
  return short === 0 || full >= 3 * short;
}

const DRAWN = /[+|]\s*[-=]{2,}|[-=]{5,}|^\s*\|.*\|\s*$|\+-|<-{2,}|-{2,}>|::=/;
/** Two words with a gap of three or more spaces between them, which text has only after a sentence. */
const hasColumns = (line: string) =>
  /\S\s{3,}\S/.test(
    line
      .trim()
      .replace(/([.?!:])\s{2,}/g, '$1 ')
      .replace(BULLET, ''),
  );

type LayoutBlock = Pick<Block, 'kind' | 'text'> &
  Pick<Partial<Block>, 'depth' | 'marker' | 'terms'>;

/** Items that follow each other without blank lines, or one item. */
function readItems(lines: readonly string[], body: number): LayoutBlock[] | undefined {
  const [, indent, mark] = BULLET.exec(lines[0] ?? '') ?? [];
  if (indent === undefined || mark === undefined) return undefined;
  const items: string[][] = [];
  for (const line of lines) {
    const [, otherIndent, other] = BULLET.exec(line) ?? [];
    const isNext =
      other !== undefined && otherIndent === indent && kindOfMark(other) === kindOfMark(mark);
    if (isNext) items.push([line]);
    else items.at(-1)?.push(line);
  }
  const isText = items.every(
    (item) => new Set(item.slice(1).map(indentOf)).size <= 2 && isFilled(item),
  );
  if (!isText || lines.filter(hasColumns).length > lines.length / 3) return undefined;
  const depth = 1 + Math.max(0, Math.round((indent.length - body) / 3));
  return items.map(([first = '', ...rest]) => {
    const [whole = '', , printed = ''] = BULLET.exec(first) ?? [];
    return {
      kind: 'list_item',
      text: joinLines([first.slice(whole.length), ...rest]),
      depth,
      ...(!isSign(printed) && { marker: printed }),
    };
  });
}

/** A term, with its description beside it or below it at a deeper indentation. */
function readDefinition(lines: readonly string[]): LayoutBlock | undefined {
  const [first = '', ...rest] = lines;
  const [second = ''] = rest;
  const indent = indentOf(second);
  const isProse = isFilled(rest) && !/[{};=]|::/.test(second) && /[a-z]{2}/.test(second);
  if (!isProse) return undefined;
  const definition = (term: string, description: readonly string[]): LayoutBlock => ({
    kind: 'definition',
    terms: [term],
    text: `${term}\n${joinLines(description)}`,
  });
  const beside = /^\s*(\S.{0,38}?)\s{2,}(?=\S)/.exec(first);
  const [head, term = ''] = beside ?? [];
  if (head?.length === indent && !/[.?!]$/.test(term) && isFilled(lines)) {
    return definition(term, [first.slice(head.length), ...rest]);
  }
  const alone = first.trim();
  const word = /\S+/.exec(second)?.[0] ?? '';
  const isTerm =
    indent >= indentOf(first) + 2 &&
    alone.length <= 60 &&
    first.length + word.length < 62 &&
    !/[.,;=]$/.test(first);
  return isTerm ? definition(alone, rest) : undefined;
}

/** What a run of lines between blank ones is. Lines that aren't clearly text keep their layout. */
function readLayout(lines: readonly string[], body: number): LayoutBlock[] {
  const margin = Math.min(...lines.map(indentOf));
  const asCode: LayoutBlock[] = [
    { kind: 'code', text: lines.map((line) => line.slice(margin)).join('\n') },
  ];
  if (lines.some((line) => DRAWN.test(line))) return asCode;
  const items = readItems(lines, body);
  if (items) return items;
  const isUniform = new Set(lines.slice(1).map(indentOf)).size <= 1;
  if (!isUniform) return asCode;
  const definition = lines.length > 1 ? readDefinition(lines) : undefined;
  if (definition) return [definition];
  if (!isFilled(lines)) return asCode;
  const [first = ''] = lines;
  const asParagraph: LayoutBlock[] = [{ kind: 'paragraph', text: joinLines(lines) }];
  // Text set to an even right edge has gaps anywhere.
  const isJustified = lines.length >= 3 && lines.slice(0, -1).every((line) => line.length >= 66);
  if (isJustified) return asParagraph;
  if (lines.filter(hasColumns).length > (lines.length > 2 ? lines.length / 3 : 0)) return asCode;
  const isSnippet =
    lines.length === 1 &&
    margin >= body + 3 &&
    !/[.:?!]$/.test(first) &&
    /[=<>{}/;"]|^\s*\S+$/.test(first);
  return isSnippet || /[{};]$/.test(first) ? asCode : asParagraph;
}

/** A line of a person's address without the e-mail address. Empty when nothing else but its label was there. */
function withoutEmail(line: string): string {
  if (!line.includes('@')) return line;
  const kept = line
    .split(/(\s+)/)
    .filter((word) => !/[^\s@]@[^\s@]/.test(word))
    .join('')
    .trimEnd();
  return /^\W*(?:(?:e-?mail|internet|arpanet|net)\W*(?:address\W*)?)?$/i.test(kept) ? '' : kept;
}

/** Lines between blank ones, which can go on over a page break. */
interface Chunk {
  ids: string[];
  lines: string[];
}

/** Builds the sections. */
class PagedReader {
  readonly #lines: readonly Line[];
  readonly #pageIds: PrintedPages['pageIds'];
  readonly #outline: Outline;
  readonly #body: number;
  readonly #url: string;
  readonly #hasAnchors: boolean;
  readonly #sections: ParsedSection[] = [];
  readonly #byNumber = new Map<string, ParsedSection>();
  readonly #usedIds = new Map([['front', 1]]);
  #section: ParsedSection | undefined;
  #chunk: Chunk = { ids: [], lines: [] };
  /** The open section holds the authors' or contributors' addresses. */
  #listsPeople = false;
  #page = -1;
  /** Fragments that wait for the next heading or block. */
  #pendingIds: string[] = [];

  constructor(
    { lines, pageIds }: PrintedPages,
    outline: Outline,
    url: string,
    hasAnchors: boolean,
  ) {
    this.#lines = lines;
    this.#pageIds = pageIds;
    this.#outline = outline;
    this.#body = outline.body;
    this.#url = url;
    this.#hasAnchors = hasAnchors;
  }

  read(title: string): ParsedSection[] {
    const lines = this.#lines;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line === undefined || line.isLeftOut || this.#outline.continuations.has(i)) continue;
      const heading = this.#outline.headings.get(i);
      if (heading) {
        this.#endChunk(title);
        this.#take(line);
        this.#startSection(heading, line);
        if (heading.rest !== undefined) this.#chunk.lines.push(heading.rest);
      } else if (!isBlank(line)) {
        this.#take(line);
        const text = this.#listsPeople ? withoutEmail(line.text) : line.text;
        if (text === '') continue;
        this.#chunk.ids.push(...this.#pendingIds.splice(0));
        this.#chunk.lines.push(text);
      } else if (this.#chunk.lines.length > 0) {
        const next = this.#continuation(i);
        if (next === undefined) this.#endChunk(title);
        else i = next - 1;
      }
    }
    this.#endChunk(title);
    return this.#sections;
  }

  /** Notes the fragments that lead to a line, its page's among them when it is the first one there. */
  #take({ ids, page }: Line): void {
    if (page !== this.#page) {
      this.#page = page;
      const id = this.#pageIds[page];
      if (id !== undefined) this.#pendingIds.push(id);
    }
    this.#pendingIds.push(...ids);
  }

  /** The line on the next page that carries on the open paragraph, if one does. */
  #continuation(at: number): number | undefined {
    const lines = this.#lines;
    let i = at;
    while (lines[i]?.isLeftOut || (lines[i] && isBlank(lines[i] as Line))) i++;
    const next = lines[i];
    const last = this.#chunk.lines.at(-1);
    if (next === undefined || last === undefined) return undefined;
    if (next.page === lines[at - 1]?.page) return undefined;
    if (this.#outline.headings.has(i) || this.#outline.continuations.has(i)) return undefined;
    const isEnd = /[.:;!?)"\]]$/.test(last) && !/^\s*[a-z(]/.test(next.text);
    const isItem = /^\s*(?:o|\*|-|\+|\d+\.|\(\w+\)|\w\))\s/.test(next.text);
    const isDrawn = /^\s*[|+]|[|+]$/.test(last);
    if (isEnd || isItem || isDrawn || last.trim().length < 35) return undefined;
    return indentOf(last) === indentOf(next.text) ? i : undefined;
  }

  #startSection({ anchor, heading, number }: FoundHeading, line: Line): void {
    const pageId = this.#pageIds[line.page];
    const parent = this.#parentOf(number);
    const landing = this.#hasAnchors ? (anchor ?? pageId) : undefined;
    const ids = [...(anchor === undefined ? [] : [anchor]), ...this.#pendingIds.splice(0)];
    const section: ParsedSection = {
      id: this.#uniqueId(number ?? (headingSlug(heading) || 'section')),
      heading,
      level: (parent?.level ?? 0) + 1,
      informative: parent?.informative ?? false,
      role: sectionRole(heading) ?? parent?.role ?? 'body',
      url: landing === undefined ? this.#url : `${this.#url}#${encodeURI(landing)}`,
      blocks: [],
      ...(number !== undefined && { number }),
      ...(landing !== undefined && { anchor: landing }),
      ...(parent && { parent: parent.id }),
      ...(ids.length > 0 && { ids }),
    };
    this.#sections.push(section);
    this.#section = section;
    this.#listsPeople =
      (section.role === 'boilerplate' || section.role === 'acknowledgements') &&
      /\baddress(?:es)?\b|\bcontributors?\b/i.test(heading);
    if (number !== undefined) this.#byNumber.set(number, section);
  }

  /** The section with the longest number that begins this one. */
  #parentOf(number: string | undefined): ParsedSection | undefined {
    const parts = number?.split('.') ?? [];
    while (parts.length > 1) {
      parts.pop();
      const parent = this.#byNumber.get(parts.join('.'));
      if (parent) return parent;
    }
    return undefined;
  }

  #uniqueId(id: string): string {
    const times = (this.#usedIds.get(id) ?? 0) + 1;
    this.#usedIds.set(id, times);
    return times === 1 ? id : `${id}~${times}`;
  }

  #endChunk(title: string): void {
    const { ids, lines } = this.#chunk;
    if (lines.length === 0) return;
    this.#chunk = { ids: [], lines: [] };
    this.#section ??= this.#frontSection(title);
    const section = this.#section;
    for (const [i, layout] of readLayout(lines, this.#body).entries()) {
      const anchor = this.#hasAnchors && i === 0 ? ids[0] : undefined;
      section.blocks.push({
        ...layout,
        ...(anchor !== undefined && { anchor }),
        ...(i === 0 && ids.length > 0 && { ids }),
      });
      if (section.blocks.length <= 3) {
        section.informative = statedInformative(layout.text) ?? section.informative;
      }
    }
  }

  #frontSection(title: string): ParsedSection {
    const front: ParsedSection = {
      id: 'front',
      heading: title,
      level: 1,
      informative: false,
      role: 'front',
      url: this.#url,
      blocks: [],
    };
    this.#sections.push(front);
    return front;
  }
}

function readPages(
  pages: PrintedPages,
  { title: listed, url }: PagedSource,
  hasAnchors: boolean,
): PagedDocument {
  for (const line of pages.lines) {
    line.text = line.text.replaceAll('\t', '        ').replace(/\s/g, ' ').trimEnd();
  }
  if (pages.lines.every(isBlank)) {
    throw serviceUnavailable('The publisher sent a page without any text.', {
      reason: 'source_unavailable',
      url,
    });
  }
  leaveOutPageFurniture(pages);
  const title = pages.lines
    .filter((line) => isTitle(line) && !line.isLeftOut)
    .map((line) => line.text.trim())
    .filter((text) => !/^-+$/.test(text))
    .join(' ');
  const numbered = new Outline(pages.lines);
  const hasNumbers = [...numbered.headings.values()].some(({ number }) => number !== undefined);
  const outline = hasNumbers ? numbered : new Outline(pages.lines, true);
  const sections = new PagedReader(pages, outline, url, hasAnchors).read(title || listed);
  for (const section of sections) if (holdsTheText(section, sections)) section.role = 'body';
  return { sections, ...(title !== '' && { title }) };
}

/** Whether a section that should only introduce the document holds its text, because no heading after it was printed: a letter, or a list of abstracts under "Copyright Notice". */
const holdsTheText = (section: ParsedSection, sections: readonly ParsedSection[]) =>
  (section.role === 'front' && sections.length === 1) ||
  (section.role === 'boilerplate' &&
    section.blocks.length > 12 &&
    /^(?:status of|copyright)/i.test(section.heading));

/** Reads the RFC Editor's HTML of RFC 1 to 8649. A link into it names a section, or the page a section starts on when the section has no anchor. */
export const readPagedHtml = (html: string, source: PagedSource): PagedDocument =>
  readPages(linesFromHtml(html), source, true);

/** Reads a text file as it was sent to a printer. Its sections have no anchors, since nothing in a text file can be linked to. */
export const readPagedText = (text: string, source: PagedSource): PagedDocument =>
  readPages(linesFromText(text), source, false);
