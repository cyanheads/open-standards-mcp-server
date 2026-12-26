/**
 * @fileoverview Turns a publisher's HTML pages into sections and blocks. What differs between families of markup is in a `Profile`. How lists, tables, notes, headings, and ids become blocks is decided here, once for all of them.
 * @module src/services/sources/shared/html-reader
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type {
  Block,
  BlockKind,
  MergedCell,
  ParsedSection,
  SectionRole,
} from '../../../domain/model.js';
import { splitSentences } from '../../../domain/sentences.js';
import { Formula } from './formula.js';
import { type HtmlElement, type HtmlVisitor, walkHtml } from './html-walk.js';
import { oneLine } from './one-line.js';
import {
  isConformance,
  markedInformative,
  sectionRole,
  statedInformative,
} from './section-roles.js';
import { superscript } from './superscript.js';
import { uniqueIds } from './unique-ids.js';

/** How an ordered list counts, as in the `type` of an `ol`. */
export type ListStyle = '1' | 'a' | 'A' | 'i' | 'I';

/** What an element says about everything in it. */
export interface Traits {
  /** Ordered items inside are steps of an algorithm. */
  algorithm?: boolean;
  /** The text stands beside the rules: a note or an example. On a `section` it is the section's own mark, and false ends what the sections around it say. */
  informative?: boolean;
  label?: Block['label'];
  /** Paragraphs inside are `note` blocks. */
  note?: boolean;
  /** A name of the profile's own for this part of the page. A heading inside gets the innermost one. */
  region?: string;
}

/**
 * What an element is to the reader. Most names are those of the HTML element it behaves like.
 *
 * - `block`: a paragraph, or a box around several.
 * - `inline`: a part of the text around it.
 * - `spaced`: `inline`, with a space before it that the publisher leaves to a style sheet.
 * - `skip`: left out with everything in it.
 * - `section`: opens a section when its first heading comes.
 * - `heading`: opens a section by its level when no section element waits for one.
 * - `number`: the printed number inside a heading.
 * - `keyword`: a requirement keyword that the author tagged.
 * - `dfn`: a term that is defined here.
 * - `dl`: `definitions`, or a list whose pairs are items: `branches` have the condition as their first line, and `numbered` ones have their printed number as the term.
 * - `caption`: becomes a paragraph of its own before the table or code it is in. Between a section element and its heading, it becomes the section's first paragraph.
 * - `line`: starts a line in code, indented by `indent` spaces, and is `spaced` elsewhere.
 * - `title`: the page's `<title>`, which isn't part of its text.
 */
export type Meaning = Readonly<Traits> &
  (
    | {
        readonly as:
          | 'block'
          | 'skip'
          | 'section'
          | 'number'
          | 'keyword'
          | 'ul'
          | 'li'
          | 'dt'
          | 'dd'
          | 'table'
          | 'tr'
          | 'td'
          | 'th'
          | 'thead'
          | 'caption'
          | 'br'
          | 'hr'
          | 'title';
      }
    /** Text that the publisher leaves to a style sheet: before and after the element's own, and between the elements in it. */
    | {
        readonly as: 'inline' | 'spaced';
        readonly after?: string;
        readonly before?: string;
        readonly between?: string;
        /** Of the code that the element is in, when the `pre` around it doesn't say. */
        readonly language?: string;
      }
    /** `term` is the term when the element's own text isn't it. */
    | { readonly as: 'dfn'; readonly term?: string }
    | { readonly as: 'heading'; readonly level: number }
    /** `style` and `start` come from the element's attributes when they are absent. */
    | { readonly as: 'ol'; readonly start?: number; readonly style?: ListStyle }
    | { readonly as: 'dl'; readonly holds: 'definitions' | 'branches' | 'numbered' }
    /** `isFolded`: white space in the source is only a space, and `line` and `br` start the lines. */
    | { readonly as: 'pre'; readonly isFolded?: boolean; readonly language?: string }
    | { readonly as: 'line'; readonly indent: number }
  );

/** A heading that has been read to its end. */
export interface PrintedHeading {
  /** The section element whose first heading this is. */
  container?: HtmlElement;
  /** The document's title, when a heading before this one was it. */
  documentTitle?: string;
  element: HtmlElement;
  /** Without its number. */
  heading: string;
  /** Every fragment that lands here, outermost first: the ids of the section element, the heading, and anchors before and in it. */
  ids: readonly string[];
  /** 1 to 6. */
  level: number;
  /** `3.1`, `B.3`: without a word before it or a period after it. */
  number?: string;
  region?: string;
  /** It stands in a section element that already has a heading. */
  repeated: boolean;
  /** Whole, as printed. */
  text: string;
}

/** What a heading does. `title` names the document, and a second title is a paragraph unless it repeats the first. */
export type HeadingMeaning =
  | { as: 'title' | 'paragraph' | 'skip' }
  | {
      as: 'section';
      /** The fragment to link to. */
      anchor?: string | undefined;
      /** Absent: `PrintedHeading.heading`. */
      heading?: string;
      /** The address people cite. The reader makes a repeated one unique. */
      id: string;
      /** Where the heading's own level says nothing. */
      level?: number;
      /** Absent: `PrintedHeading.number`. */
      number?: string;
      /** Absent: from the heading's words, then the section around it, then `body`. */
      role?: SectionRole;
    };

/** One family of markup. */
export interface Profile {
  /** The id to link to, of the ids that land in a block. Absent: the first. */
  blockAnchor?(ids: readonly string[]): string | undefined;
  /**
   * What an element is. Undefined: what HTML makes of it, by its tag.
   *
   * It is called once for every element, so it looks at the tag first, and it returns constants.
   *
   * @param open The kind of the block that text would go on, if one is open.
   */
  element(element: HtmlElement, open: BlockKind | undefined): Meaning | undefined;
  heading(heading: PrintedHeading): HeadingMeaning;
  /** An ordered list introduced as "steps", an "algorithm", or a "procedure" is one, marked or not. */
  introducedSteps?: boolean;
  /** Styles of ordered lists that name none, by how deep they are nested. They repeat. Absent: decimal numbers at every depth. */
  listStyles?: readonly ListStyle[];
  /** Every number is in an element marked `number`, so that a heading without one, such as "404 Not Found", has none. Absent: a number is looked for in the heading's text. */
  numbersAreMarked?: boolean;
  /** How a power is written. Absent: `^`. */
  power?: '^' | '**';
}

/** One page of a document. */
export interface HtmlPage {
  html: string;
  /** Without a fragment. */
  url: string;
}

export interface HtmlDocument {
  /** Every page's `</html>` was read. A page that should have the tag and doesn't was cut off. */
  complete: boolean;
  /** The `<title>` of the first page that has one. */
  pageTitle?: string;
  /** Document order. */
  sections: ParsedSection[];
  /** The title printed in the document. */
  title?: string;
}

const range = (from: number, to: number) =>
  `${String.fromCodePoint(from)}-${String.fromCodePoint(to)}`;

/** Zero-width space, word joiner, byte order mark, soft hyphen, and the control characters that aren't white space in HTML. */
const INVISIBLE = new RegExp(
  `[${String.fromCodePoint(0x200b, 0x2060, 0xfeff, 0xad, 0x0b)}${range(0x00, 0x08)}${range(0x0e, 0x1f)}]+`,
  'g',
);

/** Drops the characters of a publisher's text that show nothing, so that they don't split a word. */
export const visibleText = (text: string) => text.replace(INVISIBLE, '');

/** Stands on either side of text that the publisher struck out, as in Markdown. Without it, withdrawn text reads as text that stands. */
const STRUCK = '~~';
const STRIKES: ReadonlySet<string> = new Set(['del', 's', 'strike']);

const withoutMarks = (text: string) => oneLine(text.replaceAll(STRUCK, ''));

/** The words of a text that stand. */
const standing = (text: string) => withoutMarks(text.replace(/~~[\s\S]*?~~/g, ''));

/** Whether a text says what a term is, in a sentence, and not only where it is defined or that it is a property. */
const saysWhatItIs = (text: string) =>
  splitSentences(text).some(([start, end]) => {
    const sentence = text.slice(start, end);
    return sentence.trimEnd().endsWith('.') && !/\b(?:is|are) defined (?:in|by)\b/i.test(sentence);
  });

/** An id made from words, for a heading that has none: `status-of-this-memo`. */
export function headingSlug(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');
}

/** Ids that a tool made for its own links. Nobody cites them. */
const GENERATED_ID = /^(?:ref-for-|_ref_|iref-|ref-link|issue-container-|h-note|dfn-panel-for)/;

const NUMBER = String.raw`(?:\d+|[A-Z])(?:\.\d+)*`;
/** The number at the end of a number element: `Success Criterion 1.4.11`, `§ 3.2`, `Appendix B.`. */
const MARKED_NUMBER = new RegExp(String.raw`(?:^|[^\p{L}\p{N}.])(${NUMBER})[\s.:)]*$`, 'u');
const NUMBERED_HEADINGS = [
  new RegExp(
    String.raw`^(?:appendix|annex|guideline|principle|success criterion)\s+(${NUMBER})\b[.:]?\s*(.*)$`,
    'i',
  ),
  /^(\d+(?:\.\d+)*)[.:]?\s+(.*)$/,
  /^([A-Z](?:\.\d+)+)[.:]?\s+(.*)$/,
  /^([A-Z])[.:]\s+(.*)$/,
];

/** Splits a printed heading into its number and its words. `marked` is the text of the number element, if there is one. */
function splitNumber(text: string, marked: string): { number?: string; heading: string } {
  if (marked !== '') {
    // A number is short, and the pattern looks for it from every position.
    const plain = marked.replace(/\s*\((?:non-?normative|informative|normative)\)/i, '').slice(-40);
    const number = MARKED_NUMBER.exec(plain)?.[1];
    const heading = oneLine(
      text.startsWith(marked) ? text.slice(marked.length) : text.replace(marked, ''),
    );
    return { heading: heading || text, ...(number !== undefined && { number }) };
  }
  for (const pattern of NUMBERED_HEADINGS) {
    const [, number, heading] = pattern.exec(text) ?? [];
    if (number !== undefined) return { number, heading: heading || text };
  }
  return { heading: text };
}

const ROMAN: readonly (readonly [number, string])[] = [
  [1000, 'm'],
  [900, 'cm'],
  [500, 'd'],
  [400, 'cd'],
  [100, 'c'],
  [90, 'xc'],
  [50, 'l'],
  [40, 'xl'],
  [10, 'x'],
  [9, 'ix'],
  [5, 'v'],
  [4, 'iv'],
  [1, 'i'],
];

/** The number of a list item as a browser shows it, without the period. */
function ordinal(value: number, style: ListStyle): string {
  // Letters and Roman numerals have no zero, and browsers write numbers past these in digits.
  if (style === '1' || value < 1 || value > 3999) return String(value);
  let written = '';
  let rest = value;
  if (style === 'a' || style === 'A') {
    for (; rest > 0; rest = Math.floor((rest - 1) / 26)) {
      written = String.fromCodePoint(97 + ((rest - 1) % 26)) + written;
    }
  } else {
    for (const [amount, letters] of ROMAN) {
      written += letters.repeat(Math.floor(rest / amount));
      rest %= amount;
    }
  }
  return style === 'A' || style === 'I' ? written.toUpperCase() : written;
}

const isListStyle = (style: string | undefined): style is ListStyle =>
  style !== undefined && /^[1aAiI]$/.test(style);

/** An attribute that holds a whole number. Undefined when it is absent or holds something else. */
function wholeNumber(element: HtmlElement, attribute: string): number | undefined {
  const value = Number.parseInt(element.attributes.get(attribute) ?? '', 10);
  return Number.isSafeInteger(value) ? value : undefined;
}

const SKIP: Meaning = { as: 'skip' };
const INLINE: Meaning = { as: 'inline' };
const BLOCK: Meaning = { as: 'block' };
const DEFINITIONS: Meaning = { as: 'dl', holds: 'definitions' };
const BRANCHES: Meaning = { as: 'dl', holds: 'branches' };

const HTML_MEANINGS: ReadonlyMap<string, Meaning> = new Map<string, Meaning>([
  ...'annotation annotation-xml audio base button canvas datalist dialog iframe input link meta noembed noframes noscript object script select style svg template textarea video'
    .split(' ')
    .map((tag): [string, Meaning] => [tag, SKIP]),
  ...'address article aside blockquote center details dir div fieldset figcaption figure footer form header hgroup legend main nav p search summary tbody tfoot'
    .split(' ')
    .map((tag): [string, Meaning] => [tag, BLOCK]),
  ...[1, 2, 3, 4, 5, 6].map((level): [string, Meaning] => [`h${level}`, { as: 'heading', level }]),
  ['section', { as: 'section' }],
  ['pre', { as: 'pre' }],
  ['listing', { as: 'pre' }],
  ['plaintext', { as: 'pre' }],
  ['xmp', { as: 'pre' }],
  ['ul', { as: 'ul' }],
  ['menu', { as: 'ul' }],
  ['ol', { as: 'ol' }],
  ['li', { as: 'li' }],
  ['dt', { as: 'dt' }],
  ['dd', { as: 'dd' }],
  ['dfn', { as: 'dfn' }],
  ['table', { as: 'table' }],
  ['thead', { as: 'thead' }],
  ['tr', { as: 'tr' }],
  ['td', { as: 'td' }],
  ['th', { as: 'th' }],
  ['caption', { as: 'caption' }],
  ['br', { as: 'br' }],
  ['hr', { as: 'hr' }],
  ['title', { as: 'title' }],
]);

/** What HTML itself makes of an element. */
function meaningInHtml(element: HtmlElement): Meaning {
  // The switch of a specification's algorithm: each `dt` is a case.
  if (element.tag === 'dl') return element.has('switch') ? BRANCHES : DEFINITIONS;
  return HTML_MEANINGS.get(element.tag) ?? INLINE;
}

/** Text as it comes in, in pieces. No piece is empty. */
class Run {
  readonly #pieces: string[] = [];
  #isStruck = false;
  /** The piece that ended the last struck text. */
  #strikeEnd: number | undefined;

  get length(): number {
    return this.#pieces.length;
  }

  add(text: string): void {
    if (text !== '') this.#pieces.push(text);
  }

  /** Adds text that is struck out. White space before it stands outside the mark, and struck text that follows other struck text goes on with it. */
  addStruck(text: string): void {
    if (this.#isStruck || !/\S/.test(text)) {
      this.add(text);
      return;
    }
    this.#isStruck = true;
    const last = this.#pieces.findLastIndex((piece) => /\S/.test(piece));
    if (last !== -1 && last === this.#strikeEnd) {
      this.#pieces[last] = '';
      this.add(text);
      return;
    }
    const words = text.trimStart();
    this.add(text.slice(0, text.length - words.length));
    this.add(STRUCK);
    this.add(words);
  }

  /** Ends the struck text, if some is open, before the white space at its end. */
  endStrike(): void {
    if (!this.#isStruck) return;
    this.#isStruck = false;
    let space = '';
    for (let last = this.#pieces.pop(); last !== undefined; last = this.#pieces.pop()) {
      const words = last.trimEnd();
      space = last.slice(words.length) + space;
      this.add(words);
      if (words !== '') break;
    }
    this.#strikeEnd = this.#pieces.length;
    this.add(STRUCK);
    this.add(space);
  }

  /** The end of the text that stood here before the piece at `start`. */
  before(start: number): string {
    return this.#pieces[start - 1]?.slice(-9) ?? '';
  }

  /** Whether a word could follow without a space. True of a run without text. */
  endsWithSpace(): boolean {
    return /^$|\s$/.test(this.before(this.length));
  }

  since(start: number): string {
    return this.#pieces.slice(start).join('');
  }

  replaceSince(start: number, text: string): void {
    this.#pieces.length = start;
    this.add(text);
  }

  toString(): string {
    return this.#pieces.join('');
  }
}

/** Spans are followed over the first 100 columns. */
const MAX_COLUMNS = 100;

/** The cells of a table, with an empty one wherever a span covers a place. */
class Grid {
  readonly #rows: { cells: string[]; isInHead: boolean; onlyHeaders: boolean }[] = [];
  /** For each column, the first row that no cell above reaches. */
  readonly #coveredUntil: number[] = [];
  readonly #spans: { column: number; columns: number; endRow: number; startRow: number }[] = [];

  startRow(isInHead: boolean): void {
    this.#rows.push({ cells: [], isInHead, onlyHeaders: true });
  }

  addCell(text: string, isHeader: boolean, columns: number, rows: number): void {
    if (this.#rows.length === 0) this.startRow(false);
    const at = this.#rows.length - 1;
    const row = this.#rows[at];
    if (row === undefined) return;
    const { cells } = row;
    this.#cover(cells, at);
    row.onlyHeaders &&= isHeader;
    const first = cells.length;
    const width = Math.max(1, Math.min(columns, MAX_COLUMNS - first));
    cells.push(text);
    for (let i = 1; i < width; i++) cells.push('');
    const endRow = rows === 0 ? Number.POSITIVE_INFINITY : at + rows;
    if (width > 1 || rows !== 1) {
      this.#spans.push({ startRow: at, endRow, column: first + 1, columns: width });
    }
    if (rows === 1) return;
    const end = Math.min(first + width, MAX_COLUMNS);
    for (let i = first; i < end; i++) {
      this.#coveredUntil[i] = endRow;
    }
  }

  /** Rows without text are left out, and merged-cell coordinates count from 1 in the rows that stay. */
  read(): { headerRows: number; mergedCells: MergedCell[]; text: string } {
    const kept: { isHeader: boolean; text: string }[] = [];
    const keptBefore = new Int32Array(this.#rows.length + 1);
    for (const [at, { cells, isInHead, onlyHeaders }] of this.#rows.entries()) {
      keptBefore[at] = kept.length;
      if (cells.every((cell) => cell === '')) continue;
      this.#cover(cells, at);
      kept.push({ text: cells.join('\t'), isHeader: isInHead || onlyHeaders });
    }
    keptBefore[this.#rows.length] = kept.length;
    const totalRows = this.#rows.length;
    const mergedCells: MergedCell[] = [];
    for (const { column, columns, endRow, startRow } of this.#spans) {
      const firstKept = keptBefore[startRow] ?? 0;
      const lastKept = keptBefore[Math.min(endRow, totalRows)] ?? kept.length;
      const rows = lastKept - firstKept;
      if (rows > 0 && (rows > 1 || columns > 1)) {
        mergedCells.push({ row: firstKept + 1, column, rows, columns });
      }
    }
    const body = kept.findIndex(({ isHeader }) => !isHeader);
    return {
      text: kept.map(({ text }) => text).join('\n'),
      headerRows: body === -1 ? kept.length : body,
      mergedCells,
    };
  }

  /** Adds an empty cell for each place up to the next free one. */
  #cover(cells: string[], row: number): void {
    while ((this.#coveredUntil[cells.length] ?? 0) > row) cells.push('');
  }
}

/** One item of a list. */
interface Item {
  isStep: boolean;
  marker?: string | undefined;
  /** Its first text has been read. Later text of the item is a paragraph. */
  used: boolean;
}

interface List {
  /** The number of the next item. Absent for bullets. */
  next?: number;
  /** What the publisher printed before the next item. */
  printed?: string;
  style: ListStyle;
}

/** What surrounds the text at one point of the page. Elements that change nothing share one. */
interface Surroundings {
  readonly algorithm: boolean;
  /** Number of enclosing lists. */
  readonly depth: number;
  /** What the pairs of the nearest `dl` are. */
  readonly holds: 'definitions' | 'branches' | 'numbered';
  readonly informative: boolean;
  readonly item: Item | undefined;
  readonly label: Block['label'];
  readonly list: List | undefined;
  readonly note: boolean;
  /** Number of enclosing ordered lists. */
  readonly orderedDepth: number;
  readonly region: string | undefined;
}

const PAGE: Surroundings = {
  algorithm: false,
  depth: 0,
  holds: 'definitions',
  informative: false,
  item: undefined,
  label: undefined,
  list: undefined,
  note: false,
  orderedDepth: 0,
  region: undefined,
};

/** A block that is still being read. */
interface OpenBlock {
  /** `isElsewhere`: the term is a link to another document. */
  defines: { id?: string; isElsewhere: boolean; term: string }[];
  /** Structure inside only separates words: a caption, a term. */
  flat: boolean;
  grid?: Grid;
  ids: string[];
  /** White space counts, unless `isFolded`. */
  isCode: boolean;
  isFolded?: boolean | undefined;
  item?: Item | undefined;
  keywords: string[];
  kind: BlockKind;
  language?: string | undefined;
  /** The section element it was read in, when that had no heading yet. */
  opens?: SectionElement | undefined;
  run: Run;
  /** How far a definition has come. Undefined once its description has text. */
  stage?: 'term' | 'after_term' | 'before_description' | undefined;
  surroundings: Surroundings;
  terms: string[];
}

/** A section with what later headings need to know of it. */
interface OpenSection {
  headingLevel: number;
  section: ParsedSection;
  up: OpenSection | undefined;
}

/** An open section element. */
interface SectionElement {
  /** The section that was open when it began, and is again when it ends. */
  before: OpenSection | undefined;
  element: HtmlElement;
  informative: boolean | undefined;
  /** Undefined until its first heading. */
  opened: OpenSection | undefined;
  /** What is printed above its heading. */
  opening: Block[];
}

interface OpenHeading {
  element: HtmlElement;
  ids: string[];
  level: number;
  number: Run;
  /** How many `number` elements are open. */
  numberDepth: number;
  region: string | undefined;
  run: Run;
}

/** Called when the element closes. */
type End = (() => void) | undefined;

interface OpenElement {
  between: string | undefined;
  end: End;
  /** An element was opened in it. */
  hasElement: boolean;
  outer: Surroundings;
}

class Reader implements HtmlVisitor {
  readonly #profile: Profile;
  readonly #sections: ParsedSection[] = [];
  readonly #uniqueId = uniqueIds();
  readonly #open: OpenElement[] = [];
  readonly #sectionElements: SectionElement[] = [];
  /** Kinds of inline element that are being read. One inside another of its kind adds nothing. */
  readonly #marks = new Set<string>();
  /** How many elements around the text strike it out. */
  #struckDepth = 0;
  /** What is read inside a `math` element. */
  #formula: Formula | undefined;
  /** The last text in the open `dfn` that is a link to another document. */
  #linkedTerm: string | undefined;
  readonly #frontTexts = new Set<string>();
  #surroundings = PAGE;
  #block: OpenBlock | undefined;
  #heading: OpenHeading | undefined;
  #section: OpenSection | undefined;
  #front: ParsedSection | undefined;
  /** Ids that stood between blocks. They belong to what comes next. */
  #pendingIds: string[] = [];
  #introducesSteps = false;
  #isBeforeHeadings = true;
  #isFirstPage = true;
  #url = '';
  /** The ids of this page's headings so far. A page can repeat one, and a link opens its first place. */
  #headingIds = new Set<string>();
  #title: string | undefined;
  #pageTitle: string | undefined;
  /** Where text goes inside the page's `<title>`. */
  #pageTitleRun: Run | undefined;

  constructor(profile: Profile) {
    this.#profile = profile;
    // Kept for what stands before the first heading.
    this.#uniqueId('front');
  }

  /** @returns Whether the page's `</html>` was read. */
  read({ html, url }: HtmlPage): boolean {
    this.#url = url;
    this.#headingIds = new Set();
    this.#isBeforeHeadings = true;
    const isComplete = walkHtml(html, this);
    this.#flush();
    this.#settleIds();
    this.#isFirstPage = false;
    return isComplete;
  }

  finish(): Pick<HtmlDocument, 'pageTitle' | 'sections' | 'title'> {
    const pageTitle = this.#pageTitle;
    if (this.#front) this.#front.heading = this.#title ?? pageTitle ?? '';
    return {
      sections: this.#sections,
      ...(this.#title !== undefined && { title: this.#title }),
      ...(pageTitle !== undefined && { pageTitle }),
    };
  }

  /** Ids at the end of a page belong to the last text on it. */
  #settleIds(): void {
    const ids = this.#pendingIds;
    this.#pendingIds = [];
    const section = this.#sections.at(-1);
    const last = section?.blocks.at(-1) ?? section;
    if (last && ids.length > 0) last.ids = [...(last.ids ?? []), ...ids];
  }

  open(element: HtmlElement): 'skip' | undefined {
    if (element.attributes.has('hidden')) return 'skip';
    const meaning = this.#profile.element(element, this.#block?.kind) ?? meaningInHtml(element);
    if (meaning.as === 'skip') return 'skip';
    const around = this.#open.at(-1);
    if (around?.between !== undefined) {
      if (around.hasElement) this.text(around.between);
      around.hasElement = true;
    }
    const outer = this.#surroundings;
    this.#surroundings = this.#inside(outer, meaning);
    const between = 'between' in meaning ? meaning.between : undefined;
    const end = this.#begin(element, meaning);
    const isStrike = STRIKES.has(element.tag);
    this.#open.push({
      between,
      end: isStrike ? this.#strikeOut(end) : end,
      hasElement: false,
      outer,
    });
    return;
  }

  #strikeOut(end: End): End {
    this.#struckDepth++;
    return () => {
      end?.();
      this.#struckDepth--;
      if (this.#struckDepth === 0) (this.#heading ?? this.#block)?.run.endStrike();
    };
  }

  #addTo(run: Run, text: string): void {
    if (this.#struckDepth > 0) run.addStruck(text);
    else run.add(text);
  }

  #begin(element: HtmlElement, meaning: Meaning): End {
    const block = this.#block;
    if (this.#formula || element.tag === 'math') return this.#readFormula(element);
    if (meaning.as === 'title') return this.#readPageTitle();
    if (this.#heading) return this.#openInHeading(this.#heading, element, meaning);
    if (block?.grid) return this.#openInTable(block, block.grid, element, meaning);
    return this.#openInText(element, meaning);
  }

  close(): void {
    const element = this.#open.pop();
    if (element === undefined) return;
    element.end?.();
    this.#surroundings = element.outer;
  }

  text(raw: string): void {
    if (this.#formula) {
      this.#formula.text(raw);
      return;
    }
    const text = visibleText(raw);
    if (text === '') return;
    if (this.#pageTitleRun) {
      this.#pageTitleRun.add(text);
      return;
    }
    if (this.#heading) {
      const spaced = text.replace(/\s+/g, ' ');
      this.#addTo(this.#heading.run, spaced);
      if (this.#heading.numberDepth > 0) this.#heading.number.add(spaced);
      return;
    }
    const isBlank = !/\S/.test(text);
    if (this.#block?.stage === 'after_term') {
      if (isBlank) return;
      this.#flush();
    }
    if (this.#block === undefined && isBlank) return;
    this.#block ??= this.#startText();
    const block = this.#block;
    if (block.stage === 'before_description' && !isBlank) block.stage = undefined;
    if (block.isCode && !block.isFolded) this.#addTo(block.run, text);
    else {
      const folded = text.replace(/\s+/g, ' ');
      const isAfterSpace = block.isFolded && block.run.endsWithSpace();
      this.#addTo(block.run, isAfterSpace ? folded.trimStart() : folded);
    }
  }

  #inside(outer: Surroundings, meaning: Meaning): Surroundings {
    const { algorithm, informative, label, note, region } = meaning;
    const isSection = meaning.as === 'section';
    const change = algorithm ?? informative ?? label ?? note ?? region;
    if (!isSection && change === undefined) return outer;
    return {
      ...outer,
      algorithm: algorithm ?? outer.algorithm,
      informative: isSection ? outer.informative : (informative ?? outer.informative),
      label: label ?? outer.label,
      note: note ?? outer.note,
      region: region ?? outer.region,
      // A list isn't continued by a section inside one of its items.
      ...(isSection && { item: undefined, list: undefined, depth: 0, orderedDepth: 0 }),
    };
  }

  #readPageTitle(): End {
    const run = new Run();
    this.#pageTitleRun = run;
    return () => {
      this.#pageTitleRun = undefined;
      this.#pageTitle ??= oneLine(String(run)) || undefined;
    };
  }

  #readFormula(element: HtmlElement): End {
    this.#keepId(element, (this.#heading ?? this.#block)?.ids ?? this.#pendingIds);
    if (this.#formula) {
      const formula = this.#formula;
      formula.open(element);
      return () => formula.close();
    }
    const formula = new Formula();
    this.#formula = formula;
    return () => {
      this.#formula = undefined;
      this.text(String(formula));
    };
  }

  #openInHeading(heading: OpenHeading, element: HtmlElement, meaning: Meaning): End {
    this.#keepId(element, heading.ids);
    if (meaning.as === 'number') {
      heading.numberDepth++;
      return () => {
        heading.numberDepth--;
      };
    }
    if (element.tag === 'sup') return this.#readPower(() => heading.run);
    if (meaning.as !== 'inline' && meaning.as !== 'dfn' && meaning.as !== 'keyword') {
      heading.run.add(' ');
    }
    return undefined;
  }

  #openInTable(block: OpenBlock, grid: Grid, element: HtmlElement, meaning: Meaning): End {
    if (meaning.as === 'caption' && !this.#marks.has('cell')) return this.#readCaption(element);
    this.#keepId(element, block.ids);
    switch (meaning.as) {
      case 'inline':
      case 'line':
      case 'spaced':
      case 'number':
      case 'keyword':
      case 'dfn':
        return this.#openInline(element, meaning);
      case 'thead':
        if (this.#marks.has('cell')) break;
        this.#marks.add('thead');
        return () => {
          this.#marks.delete('thead');
        };
      case 'tr':
        if (this.#marks.has('cell')) break;
        this.#endCell(block, grid, false, 1, 1);
        grid.startRow(this.#marks.has('thead'));
        return () => this.#endCell(block, grid, false, 1, 1);
      case 'td':
      case 'th': {
        if (this.#marks.has('cell')) break;
        this.#endCell(block, grid, false, 1, 1);
        this.#marks.add('cell');
        return () => {
          this.#marks.delete('cell');
          const columns = wholeNumber(element, 'colspan') ?? 1;
          const rows = wholeNumber(element, 'rowspan') ?? 1;
          this.#endCell(block, grid, meaning.as === 'th', columns, Math.max(0, rows), true);
        };
      }
      default:
        break;
    }
    // Everything else, a table in a cell included, only separates words here.
    block.run.add(' ');
    return () => block.run.add(' ');
  }

  /** Moves the text read so far into a cell. Text that stands in a table outside its cells makes one of its own. */
  #endCell(
    { run }: OpenBlock,
    grid: Grid,
    isHeader: boolean,
    columns: number,
    rows: number,
    isCell = false,
  ): void {
    run.endStrike();
    const text = oneLine(String(run));
    run.replaceSince(0, '');
    if (isCell || text !== '') grid.addCell(text, isHeader, columns, rows);
  }

  #openInText(element: HtmlElement, meaning: Meaning): End {
    const block = this.#block;
    switch (meaning.as) {
      case 'inline':
      case 'line':
      case 'spaced':
      case 'number':
      case 'keyword':
      case 'dfn':
        this.#keepId(element, this.#block?.ids ?? this.#pendingIds);
        return this.#openInline(element, meaning);
      case 'br':
        if (block) block.run.add(block.flat ? ' ' : '\n');
        return undefined;
      case 'dt':
        return this.#readTerm(element);
      case 'dd':
        return this.#readDescription(element);
      case 'caption':
        return this.#readCaption(element);
      default:
        break;
    }
    if (block?.flat || block?.isCode) {
      this.#keepId(element, block.ids);
      this.#separate();
      return () => this.#separate();
    }
    // The rows and cells of a table that only lays out the page are boxes.
    if (['block', 'thead', 'tr', 'td', 'th'].includes(meaning.as)) {
      this.#separate();
      this.#keepId(element, this.#block?.ids ?? this.#pendingIds);
      return () => this.#separate();
    }
    this.#flush();
    if (meaning.as === 'heading') return this.#readHeading(element, meaning.level);
    this.#keepId(element, this.#pendingIds);
    switch (meaning.as) {
      case 'section':
        return this.#readSection(element, meaning.informative);
      case 'ul':
        this.#startList({ style: '1' });
        break;
      case 'ol':
        this.#startList(this.#orderedList(element, meaning));
        break;
      case 'li':
        this.#startItem(element);
        break;
      case 'dl':
        this.#surroundings = { ...this.#surroundings, holds: meaning.holds };
        if (meaning.holds !== 'definitions') this.#startList({ style: '1' });
        break;
      case 'pre':
        this.#block = this.#startBlock('code', {
          isCode: true,
          isFolded: meaning.isFolded,
          language: meaning.language,
        });
        break;
      case 'table':
        this.#block = this.#startBlock('table', { grid: new Grid() });
        break;
      default:
        break;
    }
    return () => this.#flush();
  }

  #openInline(element: HtmlElement, meaning: Meaning): End {
    const { as } = meaning;
    if (element.tag === 'sup') return this.#readPower(() => this.#block?.run);
    if (as === 'spaced' || as === 'line') {
      const { isCode = false, run } = this.#block ?? {};
      if (as === 'line' && isCode) run?.add(`\n${' '.repeat(meaning.indent)}`);
      else if (run?.endsWithSpace() === false) run.add(' ');
    }
    if (meaning.as === 'inline' || meaning.as === 'spaced') {
      const { after, before, language } = meaning;
      if (this.#block?.isCode) this.#block.language ??= language;
      if (element.tag === 'a' && this.#marks.has('dfn') && this.#leadsElsewhere(element)) {
        return this.#readLinkedTerm();
      }
      if (before !== undefined) this.text(before);
      return after === undefined ? undefined : () => this.text(after);
    }
    if (as !== 'keyword' && as !== 'dfn') return undefined;
    if (this.#marks.has(as)) return undefined;
    this.#marks.add(as);
    if (as === 'dfn') this.#linkedTerm = undefined;
    const read = this.#readSince();
    return () => {
      this.#marks.delete(as);
      const block = this.#block;
      if (block === undefined) return;
      const text = read();
      // XSLT 3.0 marks a term with an empty link that names it.
      if (text === '' && !(meaning.as === 'dfn' && meaning.term)) return;
      if (as === 'keyword') block.keywords.push(text);
      else if (this.#struckDepth === 0) {
        const term = (meaning.as === 'dfn' && meaning.term) || text;
        const isElsewhere = this.#linkedTerm === text;
        const { id } = element;
        block.defines.push({ term, isElsewhere, ...(id !== undefined && { id }) });
      }
    };
  }

  /** Gives the standing text that comes from now on in the open block, or in the one it opens. */
  #readSince(): () => string {
    const outer = this.#block;
    const start = outer?.run.length ?? 0;
    return () => standing(this.#block?.run.since(this.#block === outer ? start : 0) ?? '');
  }

  #readLinkedTerm(): End {
    const read = this.#readSince();
    return () => {
      this.#linkedTerm = read();
    };
  }

  /** Whether a link leads out of the document, whose pages are beside each other. */
  #leadsElsewhere({ attributes }: HtmlElement): boolean {
    const href = attributes.get('href') ?? '';
    const folder = this.#url.slice(0, this.#url.lastIndexOf('/') + 1);
    return /^https?:\/\//i.test(href) && !href.startsWith(folder);
  }

  #readPower(run: () => Run | undefined): End {
    if (this.#marks.has('sup')) return undefined;
    this.#marks.add('sup');
    const outer = run();
    const start = outer?.length ?? 0;
    return () => {
      this.#marks.delete('sup');
      const inner = run();
      if (inner === undefined || inner !== outer) return;
      const raised = inner.since(start);
      inner.replaceSince(start, superscript(inner.before(start), raised, this.#profile.power));
    };
  }

  /** Text that belongs before the block it stands in. */
  #readCaption(element: HtmlElement): End {
    const outer = this.#block;
    const around = this.#sectionElements.at(-1);
    const opens = around?.opened ? undefined : around;
    // The ids before a heading are the heading's.
    const ids = opens ? this.#pendingIds : [];
    if (opens) this.#pendingIds = [];
    this.#block = this.#startBlock('paragraph', { flat: true, opens });
    this.#keepId(element, this.#block.ids);
    return () => {
      this.#flush();
      this.#pendingIds.unshift(...ids);
      this.#block = outer;
    };
  }

  #readTerm(element: HtmlElement): End {
    const { holds, list } = this.#surroundings;
    const before = this.#block;
    if (before && (before.flat || before.isCode) && before.stage === undefined) {
      this.#separate();
      return () => this.#separate();
    }
    const continues = holds !== 'numbered' && before?.stage === 'after_term';
    if (!continues) this.#flush();
    if (holds === 'numbered') {
      // The term is the item's number, so it isn't text.
      this.#block = this.#startBlock('paragraph', { flat: true });
      const { ids, run } = this.#block;
      this.#keepId(element, ids);
      return () => {
        this.#block = undefined;
        // The list's own id came in with them.
        this.#pendingIds.unshift(...ids);
        if (list) list.printed = oneLine(String(run));
      };
    }
    this.#block ??= this.#startBlock(holds === 'branches' ? 'list_item' : 'definition', {});
    const block = this.#block;
    if (continues) block.run.add('\n');
    block.stage = 'term';
    block.flat = true;
    this.#keepId(element, block.ids);
    const start = block.run.length;
    return () => {
      block.stage = 'after_term';
      block.flat = false;
      const term = oneLine(block.run.since(start));
      if (term !== '') block.terms.push(term);
    };
  }

  #readDescription(element: HtmlElement): End {
    const block = this.#block;
    if (block && (block.flat || block.isCode)) {
      this.#separate();
      return () => this.#separate();
    }
    if (block?.stage === 'after_term') {
      block.run.add('\n');
      block.stage = 'before_description';
      this.#keepId(element, block.ids);
    } else {
      this.#flush();
      this.#keepId(element, this.#pendingIds);
      const { holds, list } = this.#surroundings;
      if (holds === 'numbered' && list?.printed) {
        const item: Item = { isStep: false, marker: list.printed, used: false };
        this.#surroundings = { ...this.#surroundings, item };
        list.printed = '';
      }
    }
    return () => this.#flush();
  }

  #orderedList(element: HtmlElement, meaning: Extract<Meaning, { as: 'ol' }>): List {
    const styles = this.#profile.listStyles ?? ['1'];
    const { orderedDepth } = this.#surroundings;
    const type = element.attributes.get('type');
    const style =
      meaning.style ?? (isListStyle(type) ? type : (styles[orderedDepth % styles.length] ?? '1'));
    return { next: meaning.start ?? wholeNumber(element, 'start') ?? 1, style };
  }

  #startList(list: List): void {
    const outer = this.#surroundings;
    const isOrdered = list.next !== undefined;
    this.#surroundings = {
      ...outer,
      list,
      depth: outer.depth + 1,
      orderedDepth: outer.orderedDepth + (isOrdered ? 1 : 0),
      algorithm: outer.algorithm || (isOrdered && this.#introducesSteps),
      item: undefined,
    };
  }

  #startItem(element: HtmlElement): void {
    const { algorithm, depth, list } = this.#surroundings;
    const item: Item = { isStep: false, used: false };
    if (list?.next !== undefined) {
      const value = wholeNumber(element, 'value') ?? list.next;
      list.next = value + 1;
      item.marker = `${ordinal(value, list.style)}.`;
      item.isStep = algorithm;
    }
    this.#surroundings = { ...this.#surroundings, item, depth: Math.max(1, depth) };
  }

  #readSection(element: HtmlElement, informative: boolean | undefined): End {
    const open: SectionElement = {
      element,
      informative,
      before: this.#section,
      opened: undefined,
      opening: [],
    };
    this.#sectionElements.push(open);
    return () => {
      this.#flush();
      this.#sectionElements.pop();
      if (open.opened) this.#section = open.before;
      else for (const block of open.opening) this.#store(block);
    };
  }

  #readHeading(element: HtmlElement, level: number): End {
    const heading: OpenHeading = {
      element,
      level,
      ids: this.#pendingIds,
      number: new Run(),
      numberDepth: 0,
      region: this.#surroundings.region,
      run: new Run(),
    };
    this.#pendingIds = [];
    this.#keepId(element, heading.ids);
    this.#heading = heading;
    return () => {
      this.#heading = undefined;
      this.#endHeading(heading);
    };
  }

  #endHeading({ element, ids, level, number: marked, region, run }: OpenHeading): void {
    run.endStrike();
    const written = oneLine(String(run));
    const text = withoutMarks(written);
    if (text === '') {
      this.#pendingIds = ids;
      return;
    }
    const isStruck = standing(written) === '';
    const waiting = this.#sectionElements.at(-1);
    const split =
      marked.length === 0 && this.#profile.numbersAreMarked
        ? { heading: isStruck ? text : written }
        : splitNumber(isStruck ? text : written, oneLine(String(marked)));
    const printed: PrintedHeading = {
      ...split,
      ...(isStruck && { heading: STRUCK + split.heading + STRUCK }),
      element,
      ids,
      level,
      text,
      repeated: waiting?.opened !== undefined,
      ...(waiting && !waiting.opened && { container: waiting.element }),
      ...(this.#title !== undefined && { documentTitle: this.#title }),
      ...(region !== undefined && { region }),
    };
    const meaning = this.#profile.heading(printed);
    switch (meaning.as) {
      case 'skip':
        this.#pendingIds = ids;
        return;
      case 'title':
        this.#pendingIds = ids;
        this.#title ??= text;
        if (this.#title === text) return;
        break;
      case 'section':
        // "Note regarding the ARIA 1.1 none role" is the first line of its box, and what follows the box isn't about it.
        if (printed.container || !(this.#surroundings.note || this.#surroundings.label)) {
          this.#openSection(printed, meaning);
          return;
        }
        break;
      case 'paragraph':
        break;
      default:
        meaning satisfies never;
    }
    this.#pendingIds = ids;
    this.#block = this.#startText();
    this.#block.run.add(text);
    this.#flush();
  }

  #openSection(printed: PrintedHeading, meaning: Extract<HeadingMeaning, { as: 'section' }>): void {
    const { heading = printed.heading, number = printed.number } = meaning;
    const isFirst = (id: string) => !this.#headingIds.has(id);
    const ids = [...new Set(printed.ids)].filter(isFirst);
    const anchor = meaning.anchor && [meaning.anchor, ...ids].find(isFirst);
    for (const id of ids) this.#headingIds.add(id);
    const headingLevel = meaning.level ?? printed.level;
    const waiting = printed.container ? this.#sectionElements.at(-1) : undefined;
    this.#storeOpenings(waiting);
    const around = this.#sectionElements.findLast(({ opened }) => opened)?.opened;
    let up = this.#section;
    while (up !== undefined && up !== around && up.headingLevel >= headingLevel) up = up.up;
    up ??= around;
    const parent = up?.section;
    // "Appendices" is a list of them, and also a heading over them.
    const inherited = parent?.role === 'toc' ? 'body' : parent?.role;
    const role =
      meaning.role ??
      sectionRole(withoutMarks(heading), { number, parent: inherited }) ??
      inherited ??
      'body';
    const inheritsMark = !(role === 'body' && isConformance(heading));
    const section: ParsedSection = {
      id: this.#uniqueId(meaning.id || headingSlug(heading) || 'section'),
      heading,
      level: (parent?.level ?? 0) + 1,
      informative:
        waiting?.informative ??
        markedInformative(printed.text) ??
        (inheritsMark && (parent?.informative ?? false)),
      role,
      url: this.#link(anchor, parent),
      blocks: waiting?.opening ?? [],
      ...(number !== undefined && { number }),
      ...(anchor && { anchor }),
      ...(parent && { parent: parent.id }),
      ...(ids.length > 0 && { ids }),
    };
    this.#sections.push(section);
    const opened: OpenSection = { headingLevel, section, up };
    if (waiting) waiting.opened = opened;
    this.#section = opened;
    this.#isBeforeHeadings = false;
    this.#introducesSteps = false;
  }

  /** A section without a fragment of its own opens at the one around it. */
  #link(anchor: string | undefined, around: ParsedSection | undefined): string {
    if (anchor) return `${this.#url}#${encodeURI(anchor)}`;
    return around?.url.startsWith(`${this.#url}#`) ? around.url : this.#url;
  }

  #keepId({ id }: HtmlElement, ids: string[]): void {
    if (id !== undefined && !GENERATED_ID.test(id)) ids.push(id);
  }

  #startBlock(
    kind: BlockKind,
    given: Partial<
      Pick<OpenBlock, 'flat' | 'grid' | 'isCode' | 'isFolded' | 'item' | 'language' | 'opens'>
    >,
  ): OpenBlock {
    const ids = this.#pendingIds;
    this.#pendingIds = [];
    return {
      defines: [],
      flat: false,
      ids,
      isCode: false,
      keywords: [],
      kind,
      run: new Run(),
      surroundings: this.#surroundings,
      terms: [],
      ...given,
    };
  }

  /** The block that text opens when none is open. */
  #startText(): OpenBlock {
    const { item, note } = this.#surroundings;
    if (item && !item.used) {
      item.used = true;
      return this.#startBlock('list_item', { item });
    }
    return this.#startBlock(note ? 'note' : 'paragraph', {});
  }

  /** The edge of an element that stands on lines of its own. */
  #separate(): void {
    const block = this.#block;
    if (block === undefined || block.stage === 'before_description') return;
    if (block.flat) block.run.add(' ');
    else if (block.isCode) {
      if (block.run.length > 0 && !block.run.before(block.run.length).endsWith('\n')) {
        block.run.add('\n');
      }
    } else this.#flush();
  }

  /** Ends the open block and stores it. A block without text gives its ids to the next one. */
  #flush(): void {
    const open = this.#block;
    if (open === undefined) return;
    this.#block = undefined;
    const { grid, ids, item, surroundings } = open;
    open.run.endStrike();
    if (grid) this.#endCell(open, grid, false, 1, 1);
    const table = grid?.read();
    const text = table?.text ?? (open.isCode ? codeText(open.run) : proseText(open.run));
    if (text === '') {
      this.#pendingIds.push(...ids);
      return;
    }
    const isDescribed =
      open.kind === 'definition' ||
      (open.defines.some(({ isElsewhere }) => isElsewhere) && saysWhatItIs(text));
    // A list of the terms that a document takes from others defines none of them.
    const defines = open.defines.flatMap(({ isElsewhere, ...term }) =>
      isElsewhere && !isDescribed ? [] : [term],
    );
    const anchor = this.#profile.blockAnchor ? this.#profile.blockAnchor(ids) : ids[0];
    const block: Block = {
      kind: open.kind,
      text,
      ...(anchor !== undefined && { anchor }),
      ...(ids.length > 0 && { ids: [...new Set(ids)] }),
      ...(item?.marker !== undefined && { marker: item.marker }),
      ...(item?.isStep && { algorithm: true }),
      ...(surroundings.depth > 0 && { depth: surroundings.depth }),
      ...(surroundings.informative && { informative: true }),
      ...(surroundings.label && { label: surroundings.label }),
      ...(defines.length > 0 && { defines }),
      ...(open.keywords.length > 0 && { keywords: open.keywords }),
      ...(open.kind === 'definition' && open.terms.length > 0 && { terms: open.terms }),
      ...(open.language !== undefined && { language: open.language }),
      ...(table && { headerRows: table.headerRows }),
      ...(table && table.mergedCells.length > 0 && { mergedCells: table.mergedCells }),
    };
    if (open.opens && !open.opens.opened) {
      open.opens.opening.push(block);
      return;
    }
    this.#storeOpenings();
    this.#store(block);
  }

  /** Text before the first heading of a section element belongs to the section around it, and so does what was printed above that text. */
  #storeOpenings(waiting?: SectionElement): void {
    for (const element of this.#sectionElements) {
      if (element.opened || element === waiting) continue;
      for (const block of element.opening.splice(0)) this.#store(block);
    }
  }

  #store(block: Block): void {
    const { kind, text } = block;
    this.#introducesSteps =
      (this.#profile.introducedSteps ?? false) &&
      text.endsWith(':') &&
      /\b(?:steps?|algorithm|procedure)\b/i.test(text);
    const section = this.#isBeforeHeadings ? undefined : this.#section?.section;
    if (section === undefined) {
      // Every page of a document prints the same lines above its text.
      if (!this.#isFirstPage && this.#frontTexts.has(text)) return;
      this.#frontTexts.add(text);
      this.#frontSection().blocks.push(block);
      return;
    }
    section.blocks.push(block);
    if (section.blocks.length > 3 || (kind !== 'paragraph' && kind !== 'note')) return;
    const stated = statedInformative(text);
    if (stated === undefined) return;
    section.informative = stated;
    // MQTT 3.1.1 says it of its chapter 5 in § 5.1.
    const chapter = this.#section?.up?.section;
    const isFirst = chapter !== undefined && this.#sections.at(-2) === chapter;
    if (isFirst && chapter.blocks.length === 0 && /^this chapter\b/i.test(text)) {
      chapter.informative = stated;
    }
  }

  #frontSection(): ParsedSection {
    if (this.#front === undefined) {
      this.#front = {
        id: 'front',
        heading: '',
        level: 1,
        informative: false,
        role: 'front',
        url: this.#url,
        blocks: [],
      };
      this.#sections.push(this.#front);
    }
    return this.#front;
  }
}

/** Lines are kept, each without the white space around it. */
const proseText = (run: Run) =>
  String(run)
    .split('\n')
    .map(oneLine)
    .filter((line) => line !== '')
    .join('\n');

/** Line breaks and indentation are kept. A tab is 8 spaces. */
const codeText = (run: Run) => {
  const lines = String(run)
    .replaceAll('\t', '        ')
    .split('\n')
    .map((line) => line.trimEnd());
  const first = lines.findIndex((line) => line !== '');
  const last = lines.findLastIndex((line) => line !== '');
  return first === -1 ? '' : lines.slice(first, last + 1).join('\n');
};

/**
 * Reads one document from its pages, in the order given.
 *
 * Text before the first heading of a page goes to one section with the id `front`, whose heading is the document's title.
 *
 * @throws McpError with `data.reason: 'source_unavailable'` when no heading opens a section: the page isn't the document.
 */
export function readHtml(pages: readonly HtmlPage[], profile: Profile): HtmlDocument {
  const reader = new Reader(profile);
  let complete = true;
  for (const page of pages) complete = reader.read(page) && complete;
  const document = reader.finish();
  if (document.sections.every(({ role }) => role === 'front')) {
    throw serviceUnavailable("The publisher's page came back without the document's headings.", {
      reason: 'source_unavailable',
      url: pages[0]?.url,
    });
  }
  return { ...document, complete };
}
