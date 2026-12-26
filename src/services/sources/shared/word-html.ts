/**
 * @fileoverview Rewrites a page that Microsoft Word, OpenOffice, or LibreOffice exported as the HTML its look stands for. They set lists, code, notes, and some headings as paragraphs, and tell them apart only by class, font, and margin.
 * @module src/services/sources/shared/word-html
 */

import { type HtmlElement, type HtmlVisitor, walkHtml } from './html-walk.js';
import { oneLine } from './one-line.js';

export interface WordOptions {
  /** Whether a paragraph in bold with a left margin opens a passage that stands beside the rules. The passage runs up to a heading or a paragraph without a margin, and becomes a `blockquote`. */
  opensAside?(text: string): boolean;
}

/** OpenOffice's filter for OpenDocument files names itself in a comment, and the others in a `meta` tag. HTML Tidy writes one of its own above theirs. */
const OPEN_DOCUMENT = /<!--\s*this file was converted to xhtml by (?:open|libre)office\b/i;
const WORD = /<meta\b[^<>]*\bcontent="?microsoft word\b/i;
const OPEN_OFFICE = /<meta\b[^<>]*\bcontent="?(?:openoffice|libreoffice)\b/i;
/** Characters at the start of a page that name its generator. */
const HEAD = 20_000;

/** Whether a word processor wrote the page. */
export function isOfficeExport(html: string): boolean {
  const head = html.slice(0, HEAD);
  return WORD.test(head) || OPEN_OFFICE.test(head) || OPEN_DOCUMENT.test(head);
}

/** What the characters of a symbol font show. Its bullets stay as they are. */
type SymbolFont = ReadonlyMap<string, string>;

/** The characters from U+00A1 on, with a space for those that aren't mapped. */
const symbolFont = (shown: string): SymbolFont =>
  new Map(
    Array.from(
      shown,
      (character, i) => [String.fromCodePoint(0xa1 + i), character] as const,
    ).filter(([, character]) => character !== ' '),
  );

const SYMBOL_FONTS: ReadonlyMap<string, SymbolFont> = new Map([
  [
    'symbol',
    symbolFont(
      'ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂ ÷≠≡≈… ⎯↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊⟨®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪ ⟩∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭',
    ),
  ],
  [
    'wingdings',
    new Map([
      [String.fromCodePoint(0xdf), '←'],
      [String.fromCodePoint(0xe0), '→'],
      [String.fromCodePoint(0xe8), '➔'],
      [String.fromCodePoint(0xf0), '⇨'],
      [String.fromCodePoint(0xfb), '✗'],
      [String.fromCodePoint(0xfc), '✓'],
      [String.fromCodePoint(0xfd), '☒'],
      [String.fromCodePoint(0xfe), '☑'],
    ]),
  ],
]);

/** What a style sheet or a `style` attribute says that has a meaning here. */
interface Look {
  isBold?: boolean;
  isHidden?: boolean;
  /** Highlighted in yellow. */
  isMarked?: boolean;
  /** Set in a typewriter font. */
  isMono?: boolean;
  /** The gap Word puts after the bullet or number of a list item. */
  isSpacer?: boolean;
  /** Left margin in points. */
  margin?: number;
  /** Null in a font of letters. */
  symbols?: SymbolFont | null;
}

const POINTS: ReadonlyMap<string, number> = new Map([
  ['pt', 1],
  ['in', 72],
  ['cm', 72 / 2.54],
  ['mm', 72 / 25.4],
  ['pc', 12],
  ['px', 0.75],
]);

function points(length: string): number {
  const [, amount, unit = ''] = /^(-?[\d.]+)([a-z]{2})?$/.exec(length) ?? [];
  return Number(amount ?? 0) * (POINTS.get(unit) ?? 0) || 0;
}

const TYPEWRITER = /^["']?(?:courier|consolas|lucida console|monaco|menlo|monospace)/;

/** Reads the value of `font-family`, or the `face` of a `font`. */
const readFont = (family: string): Pick<Look, 'isMono' | 'symbols'> => ({
  isMono: TYPEWRITER.test(family),
  symbols: SYMBOL_FONTS.get(/^["']?([a-z]+)/.exec(family)?.[1] ?? '') ?? null,
});

/** Reads declarations such as `margin-left:.5in;font-family:"Courier New"`. */
function readLook(declarations: string): Look {
  const look: Look = {};
  for (const declaration of declarations.split(';')) {
    const colon = declaration.indexOf(':');
    const value = declaration
      .slice(colon + 1)
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    switch (declaration.slice(0, colon).trim().toLowerCase()) {
      case 'background':
      case 'background-color':
        look.isMarked = value.startsWith('yellow');
        break;
      case 'display':
        look.isHidden = value === 'none';
        break;
      case 'font':
        look.isSpacer = /^7(?:\.0)?pt "?times new roman"?$/.test(value);
        break;
      case 'font-family':
        Object.assign(look, readFont(value));
        break;
      case 'font-weight':
        look.isBold = /^(?:bold|[6-9]00)/.test(value);
        break;
      case 'margin': {
        // One to four lengths, clockwise from the top. The left one can stand for the right one.
        const lengths = value.split(' ');
        look.margin = points(lengths[3] ?? lengths[1] ?? lengths[0] ?? '');
        break;
      }
      case 'margin-left':
        look.margin = points(value);
        break;
      default:
        break;
    }
  }
  return look;
}

/** The look of each `p.Code`, `span.CODEtemp`, and `.P9` that a style sheet names. */
function readStyleSheet(css: string): Map<string, Look> {
  const looks = new Map<string, Look>();
  for (const rule of css.split('}')) {
    const brace = rule.indexOf('{');
    if (brace === -1) continue;
    const look = readLook(rule.slice(brace + 1));
    for (const selector of rule.slice(0, brace).split(',')) {
      // A comment can stand before the first selector.
      const [name = '', ...classes] = (selector.trim().split(/\s+/).at(-1) ?? '').split('.');
      const key = [name.toLowerCase(), ...classes].join('.');
      looks.set(key, { ...looks.get(key), ...look });
    }
  }
  return looks;
}

/** What the text at one point of the page looks like. */
type Surroundings = Readonly<
  Required<Pick<Look, 'isBold' | 'isMarked' | 'isMono' | 'isSpacer' | 'symbols'>>
>;

const PLAIN: Surroundings = {
  isBold: false,
  isMarked: false,
  isMono: false,
  isSpacer: false,
  symbols: null,
};

const LEFT_OUT = /^(?:script|object|svg)$/;
const BOLD = /^(?:b|strong|h[1-6])$/;
const MONO = /^(?:code|kbd|pre|samp|tt)$/;
const HEADING = /^h[1-6]$/;
/** Elements that end the paragraph before them. */
const BLOCK =
  /^(?:address|article|aside|blockquote|body|center|div|dd|dl|dt|figure|footer|header|hr|html|main|nav|section)$/;
/** Elements that keep their meaning, with everything in them. */
const KEPT =
  /^(?:h[1-6]|ul|ol|li|table|thead|tbody|tfoot|tr|td|th|caption|p|pre|dl|dt|dd|blockquote)$/;
const OPENS_KEPT = /^(?:h[1-6]|ul|ol|table)$/;
const KEPT_ATTRIBUTES = ['colspan', 'rowspan', 'start', 'type', 'value'] as const;

/** Paragraphs of code whose class doesn't always name a font. */
const CODE = /^(?:Code|Codesmall|SourceCode|WW-PlainText|Example|Examplesmall|MsoPlainText)$/;
/** `AppendixHeading1`, and `Heading1WP` in the parts of WS-Security 1.1.1. */
const HEADING_CLASS = /^(?:Appendix)?Heading([1-6])(?:\D|$)/;
const CONTENTS_LINE = /^(?:MsoToc\d|MsoTableofFigures)$/;
const CONTENTS_HEADING = /^(?:table of )?contents$|^(?:list|table) of (?:figures|tables)\b/i;
/** How far apart two margins of one list can be, in points. */
const SAME_MARGIN = 3;

/** The class that has a meaning. HTML Tidy adds `c12`, and OpenOffice cuts the frame around several paragraphs into `Code_borderStart` and `Code_borderEnd`. */
const classOf = ({ attributes }: HtmlElement): string =>
  (attributes.get('class') ?? '')
    .split(/\s+/)
    .find((name) => !/^c\d+$/.test(name))
    ?.replace(/_border(?:Start|End)$/, '') ?? '';

/** OpenDocument's words for a requirement keyword and for a term that is defined. */
const MARKED_WORDS: ReadonlyMap<string, readonly [string, string]> = new Map([
  ['ISO_20_Keyword', ['<em class="keyword">', '</em>']],
  ['Def', ['<dfn>', '</dfn>']],
]);

/** `1.2`, `A.1`: the number of a heading, and nothing else. */
const NUMBER = /^\s*(?:(?:appendix|annex)\s+)?(?:\d{1,3}|[A-Z])(?:\.\d{1,3})*\.?\s*$/i;
const NUMBERED = /^\s*(?:\d|(?:appendix|annex)\b|[A-Z]\.(?:\d|\s))/i;
/** A line of the contents: `2.1.4. Abstract Messaging Operations 16`, `Appendix A. Acknowledgements 13`. */
const CONTENTS_ENTRY =
  /^((?:(?:appendix|annex) [A-Z]|\d{1,3}|[A-Z](?=\.))(?:\.\d{1,3})*\.?) ?(\D.*?)(?:\s*\d{1,4})?$/i;

/** The tables that are a frame around something else: they have one cell. Tables are counted from 0, in the order of the page. */
function framesIn(html: string): Set<number> {
  const frames = new Set<number>();
  const open: { at: number; cells: number }[] = [];
  let count = 0;
  walkHtml(html, {
    open({ tag }) {
      if (LEFT_OUT.test(tag)) return 'skip';
      const table = open.at(-1);
      if (tag === 'table') open.push({ at: count++, cells: 0 });
      else if (table && (tag === 'td' || tag === 'th')) table.cells++;
      return;
    },
    close({ tag }) {
      const table = tag === 'table' ? open.pop() : undefined;
      if (table?.cells === 1) frames.add(table.at);
    },
    text: () => undefined,
  });
  return frames;
}

const escaped = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

const idTag = (id: string) => `<a id="${escaped(id)}"></a>`;

/** A heading's words, to compare it with its line in the contents. */
const headingKey = (heading: string) => heading.replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();

/** What stands before the gap of a list item: a bullet, a number, or neither. */
function markerKind(text: string): 'bullet' | 'number' | undefined {
  // The second level of Word's bullets is an "o".
  if (text === 'o' || /^[^\p{L}\p{N}]$/u.test(text)) return 'bullet';
  return /^\(?(?:\d{1,3}(?:\.\d{1,3}){0,5}|[a-z]{1,2}|[ivxlcdm]{1,7})(?:[.)]|\.\))$/i.test(text)
    ? 'number'
    : undefined;
}

/**
 * The id of the element around the bold text that opens a paragraph or a list item, where a document can print a term. Many elements of a page have it.
 *
 * `readHtml()` keeps ids that begin so out of `Block.ids`, and gives them to the terms in `Block.defines`.
 */
export const LEAD_ID = '_ref_lead';
const LEAD = `<b id="${LEAD_ID}">`;

/** A piece of a line: text, a tag that stands in it, or a tag of the lead. */
interface Piece {
  html: string;
  kind: 'text' | 'tag' | 'lead';
}

/** The text of one paragraph, heading, cell, or list item, as HTML. */
class Line {
  #pieces: Piece[] = [];
  #isMarking = false;
  /** How far the bold text at the beginning has come. */
  #lead: 'awaited' | 'open' | 'over' = 'awaited';

  /** Neighbouring highlights are one, and space between them belongs to it. So it is with the bold text at the beginning. */
  text(text: string, isMarked: boolean, isBold: boolean): void {
    if (/\S/.test(text)) {
      if (isMarked !== this.#isMarking) this.#mark(isMarked);
      if (!isBold) this.#endLead();
      else if (this.#lead === 'awaited') {
        this.#pieces.push({ html: LEAD, kind: 'lead' });
        this.#lead = 'open';
      }
    }
    this.#pieces.push({ html: escaped(text), kind: 'text' });
  }

  /** Writes a tag that holds no text: `br`, or an anchor with its end tag. */
  point(html: string): void {
    this.#pieces.push({ html, kind: 'tag' });
  }

  /** Writes the start or the end of an element. The lead ends before it, so that no two elements overlap. */
  tag(html: string): void {
    if (this.#lead === 'open') this.#endLead();
    this.#pieces.push({ html, kind: 'tag' });
  }

  /** Forgets the text so far. Ids stay. */
  clearText(): void {
    this.#mark(false);
    this.#pieces = this.#pieces.filter(
      ({ html, kind }) => kind === 'tag' && html.startsWith('<a '),
    );
    this.#lead = 'awaited';
  }

  /** The line, which is empty again after it. */
  take({ keepsLead = false } = {}): string {
    this.#mark(false);
    this.#endLead();
    const html = this.#pieces
      .filter(({ kind }) => keepsLead || kind !== 'lead')
      .map((piece) => piece.html)
      .join('');
    this.#pieces = [];
    this.#lead = 'awaited';
    return html;
  }

  #endLead(): void {
    if (this.#lead === 'open') this.#pieces.push({ html: '</b>', kind: 'lead' });
    this.#lead = 'over';
  }

  #mark(isMarked: boolean): void {
    if (isMarked === this.#isMarking) return;
    this.#isMarking = isMarked;
    this.tag(isMarked ? '<mark>' : '</mark>');
  }
}

interface Paragraph {
  className: string;
  /** The anchors in it. */
  ids: string[];
  /** All of its text is bold. */
  isBold: boolean;
  /** White space in it counts: it is a `pre`. */
  isExact: boolean;
  /** All of its text is in a typewriter font. The font of spaces counts when there is nothing else. */
  isMono: boolean;
  line: Line;
  margin: number;
  /** Printed before a list item. Empty for a bullet. */
  marker?: string;
  /** The place on this page that its first link leads to. */
  target?: string;
  text: string;
}

/** A level of a list that is made from paragraphs. */
interface Level {
  isNumbered: boolean;
  margin: number;
}

interface Row {
  /** Where each cell's tags are in the output, and whether its text is all bold. */
  cells: { close: number; hasText: boolean; isBold: boolean; open: number }[];
}

class Rewriter implements HtmlVisitor {
  readonly #options: WordOptions;
  readonly #out: string[] = [];
  readonly #open: { around: Surroundings; end: (() => void) | undefined }[] = [];
  readonly #looks = new Map<string, Look>();
  #styleSheet: Map<string, Look> | undefined;
  #css = '';
  #around: Surroundings = PLAIN;
  #paragraph: Paragraph | undefined;
  /** How many elements that keep their meaning are open. */
  #kept = 0;
  #keptLine = new Line();
  #tables = 0;
  #tablesSeen = 0;
  #frames: ReadonlySet<number> = new Set();
  /** Left margin of the frame around the paragraphs, in points. */
  #inset = 0;
  #row: Row | undefined;
  /** The text of the open heading. */
  #heading: string | undefined;
  /** The numbers that the contents give each heading, in order, by its words. */
  readonly #listed = new Map<string, string[]>();
  /** The numbered headings that the contents link to, by the anchor. */
  readonly #targets = new Map<string, string>();
  #isOpenDocument = false;
  #isOpenOffice = false;
  /** Where the items of the open lists begin in the output. OpenDocument's filter prints the number of an item as text. */
  readonly #items: number[] = [];
  /** What is printed before the open item, while it is read. */
  #printed: string | undefined;
  readonly #levels: Level[] = [];
  #isInAside = false;
  #isInCode = false;
  #isInContents = false;
  #isInDefinitions = false;
  #hasTitle = false;
  /** No numbered heading has come yet. */
  #isTitlePage = true;

  constructor(options: WordOptions) {
    this.#options = options;
  }

  rewrite(html: string): string {
    const head = html.slice(0, HEAD);
    this.#isOpenDocument = OPEN_DOCUMENT.test(head);
    this.#isOpenOffice = this.#isOpenDocument || OPEN_OFFICE.test(head);
    this.#frames = framesIn(html);
    const isComplete = walkHtml(html, this);
    this.#endParagraph();
    this.#closeAll();
    return `<html><body>${this.#out.join('')}</body>${isComplete ? '</html>' : ''}`;
  }

  open(element: HtmlElement): 'skip' | undefined {
    const { tag } = element;
    if (LEFT_OUT.test(tag)) return 'skip';
    const look = this.#lookOf(element);
    if (look.isHidden) return 'skip';
    const around = this.#around;
    const { isBold, isMarked, isMono, isSpacer, symbols } = look;
    if (
      BOLD.test(tag) ||
      MONO.test(tag) ||
      (isBold ?? isMarked ?? isMono ?? isSpacer) !== undefined
    ) {
      this.#around = {
        isBold: isBold ?? (BOLD.test(tag) || around.isBold),
        isMarked: isMarked ?? around.isMarked,
        isMono: isMono ?? (MONO.test(tag) || around.isMono),
        isSpacer: isSpacer ?? around.isSpacer,
        symbols: symbols === undefined ? around.symbols : symbols,
      };
      if (isSpacer) this.#readMarker();
    }
    this.#open.push({ around, end: this.#begin(element, look) });
    return;
  }

  close(): void {
    const element = this.#open.pop();
    if (element === undefined) return;
    element.end?.();
    this.#around = element.around;
  }

  text(written: string): void {
    const { isBold, isMarked, isMono, symbols } = this.#around;
    if (this.#styleSheet === undefined) {
      this.#css += written;
      return;
    }
    const raw = symbols
      ? written.replace(/[\u00a1-\u00fe]/g, (character) => symbols.get(character) ?? character)
      : written;
    if (this.#printed !== undefined) {
      this.#printed += raw;
      return;
    }
    if (this.#heading !== undefined) this.#heading += raw;
    const isBlank = !/\S/.test(raw);
    if (this.#kept > 0) {
      const cell = this.#row?.cells.at(-1);
      if (cell && !isBlank) {
        cell.isBold &&= isBold;
        cell.hasText = true;
      }
      const canLead = this.#tables === 0 && this.#heading === undefined;
      this.#keptLine.text(raw, isMarked, isBold && canLead);
      return;
    }
    if (this.#paragraph === undefined) {
      if (isBlank) return;
      this.#startParagraph('', 0, false);
    }
    const paragraph = this.#paragraph;
    if (paragraph === undefined) return;
    const text = paragraph.isExact ? raw : raw.replace(/[ \t\n\r\f]+/g, ' ');
    if (!isBlank) paragraph.isBold &&= isBold;
    const isEmpty = !/\S/.test(paragraph.text);
    if (!isBlank) paragraph.isMono = (isEmpty || paragraph.isMono) && isMono;
    // The line breaks of the source between two elements are in no font.
    else if (isEmpty && /[^ \n]/.test(text)) paragraph.isMono &&= isMono;
    paragraph.text += text;
    paragraph.line.text(text, isMarked, isBold);
  }

  /** What the style sheet and the element's own attribute say together. */
  #lookOf({ attributes, tag }: HtmlElement): Look {
    const names = attributes.get('class') ?? '';
    const style = attributes.get('style') ?? '';
    const face = tag === 'font' ? (attributes.get('face') ?? '') : '';
    const key = `${tag}.${names}{${style}}${face}`;
    let look = this.#looks.get(key);
    if (look === undefined) {
      look = {
        ...this.#styleSheet?.get(tag),
        ...(face !== '' && readFont(face.toLowerCase())),
      };
      for (const name of names.split(/\s+/)) {
        Object.assign(look, this.#styleSheet?.get(`.${name}`));
        Object.assign(look, this.#styleSheet?.get(`${tag}.${name}`));
      }
      if (style !== '') Object.assign(look, readLook(style));
      if (this.#styleSheet) this.#looks.set(key, look);
    }
    return look;
  }

  #begin(element: HtmlElement, look: Look): (() => void) | undefined {
    const { tag } = element;
    if (tag === 'body') this.#styleSheet ??= readStyleSheet(this.#css);
    if (this.#styleSheet === undefined) return undefined;
    const isFrame = tag === 'table' && this.#frames.has(this.#tablesSeen++);
    if (this.#kept > 0) return this.#beginKept(element);
    if (isFrame) {
      const around = this.#inset;
      this.#endParagraph();
      this.#inset += Math.max(0, look.margin ?? 0);
      return () => {
        this.#endParagraph();
        this.#inset = around;
      };
    }
    if (OPENS_KEPT.test(tag)) {
      this.#endParagraph();
      this.#prepareFor(tag, look.margin ?? 0);
      return this.#beginKept(element);
    }
    if (tag === 'p' || tag === 'pre') {
      this.#endParagraph();
      this.#startParagraph(classOf(element), (look.margin ?? 0) + this.#inset, tag === 'pre');
      this.#keepId(element);
      return () => this.#endParagraph();
    }
    if (BLOCK.test(tag)) {
      this.#endParagraph();
      this.#keepId(element);
      return () => this.#endParagraph();
    }
    this.#keepId(element);
    return this.#beginInline(element, this.#paragraph?.line);
  }

  #beginInline(element: HtmlElement, line: Line | undefined): (() => void) | undefined {
    const { attributes, tag } = element;
    if (tag === 'br') {
      line?.point('<br>');
      if (this.#paragraph) this.#paragraph.text += '\n';
    }
    const href = tag === 'a' ? attributes.get('href') : undefined;
    if (href?.startsWith('#') && this.#paragraph) this.#paragraph.target ??= href.slice(1);
    if (line === undefined) return undefined;
    const [start, end] =
      tag === 'sup' ? ['<sup>', '</sup>'] : (MARKED_WORDS.get(classOf(element)) ?? []);
    if (start === undefined || end === undefined) return undefined;
    line.tag(start);
    return () => line.tag(end);
  }

  /** A part of a heading, a cell, or an item. */
  #beginKeptInline(element: HtmlElement): (() => void) | undefined {
    const { attributes, id, tag } = element;
    if (id !== undefined) this.#keptLine.point(idTag(id));
    if (tag === 'a' && this.#heading !== undefined) {
      const start = this.#heading.length;
      return () => {
        // OpenDocument sets the number of a heading apart by a margin alone.
        if (NUMBER.test(this.#heading?.slice(start) ?? '')) this.text(' ');
      };
    }
    if (this.#isOpenDocument && /\bfloat:\s*left\b/.test(attributes.get('style') ?? '')) {
      this.#printed = '';
      return () => this.#endPrinted();
    }
    return this.#beginInline(element, this.#keptLine);
  }

  /** Puts the printed number of an item where the reader looks for it. */
  #endPrinted(): void {
    const printed = this.#printed?.trim() ?? '';
    this.#printed = undefined;
    // An appendix heading is an item of a list of its own.
    if (this.#heading !== undefined) this.text(`${printed} `);
    if (this.#heading !== undefined) return;
    const item = this.#items.at(-1);
    if (item === undefined || markerKind(printed) === 'bullet') return;
    if (this.#out[item] === '<dt></dt><dd>') this.#out[item] = `<dt>${escaped(printed)}</dt><dd>`;
    else this.#keptLine.text(`${printed} `, false, false);
  }

  /** Writes a list of OpenDocument's as numbered pairs, for its items print numbers such as `B.2.1)`. */
  #beginPrintedList(tag: string): (() => void) | undefined {
    this.#endKeptLine();
    this.#kept++;
    if (tag === 'li') this.#items.push(this.#out.length);
    this.#out.push(tag === 'li' ? '<dt></dt><dd>' : '<dl class="word-list">');
    return () => {
      this.#endKeptLine();
      this.#kept--;
      if (tag === 'li') this.#items.pop();
      this.#out.push(tag === 'li' ? '</dd>' : '</dl>');
    };
  }

  /** Gives a heading that has no number the one it has in the contents. OpenOffice leaves it out of the heading. */
  #numberHeading(start: number): void {
    const heading = this.#heading ?? '';
    this.#heading = undefined;
    const words = headingKey(heading);
    const number = NUMBERED.test(heading) ? undefined : this.#listed.get(words)?.shift();
    if (number !== undefined) this.#out.splice(start, 0, `${escaped(number)} `);
    if (number !== undefined || NUMBERED.test(heading)) this.#isTitlePage = false;
    this.#isInContents = this.#isTitlePage && CONTENTS_HEADING.test(heading.trim());
  }

  #beginKept(element: HtmlElement): (() => void) | undefined {
    const { attributes, parent, tag } = element;
    if (!KEPT.test(tag)) return this.#beginKeptInline(element);
    const isPrinted = tag === 'ol' || (tag === 'li' && parent?.tag === 'ol');
    if (this.#isOpenDocument && isPrinted) return this.#beginPrintedList(tag);
    const given = KEPT_ATTRIBUTES.map((name) => [name, attributes.get(name)] as const)
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => ` ${name}="${escaped(value ?? '')}"`);
    const id = element.id === undefined ? '' : ` id="${escaped(element.id)}"`;
    this.#endKeptLine();
    if (HEADING.test(tag)) this.#heading = '';
    this.#kept++;
    if (tag === 'table') this.#tables++;
    const isOuter = this.#tables === 1;
    if (tag === 'tr' && isOuter) this.#row = { cells: [] };
    const isCell = (tag === 'td' || tag === 'th') && isOuter;
    if (isCell) {
      this.#row?.cells.push({ open: this.#out.length, close: -1, isBold: true, hasText: false });
    }
    this.#out.push(`<${tag}${id}${given.join('')}>`);
    const start = this.#out.length;
    return () => {
      this.#endKeptLine();
      this.#kept--;
      if (HEADING.test(tag)) this.#numberHeading(start);
      if (tag === 'table') this.#tables--;
      const cell = isCell ? this.#row?.cells.at(-1) : undefined;
      if (cell) cell.close = this.#out.length;
      this.#out.push(`</${tag}>`);
      if (HEADING.test(tag) && this.#isInContents) this.#out.push('<ul>');
      if (tag === 'tr' && isOuter) this.#endRow();
    };
  }

  #endKeptLine(): void {
    const html = this.#keptLine.take({ keepsLead: true });
    if (html !== '') this.#out.push(html);
  }

  /** A row in bold is a header, whatever its cells are. */
  #endRow(): void {
    const cells = this.#row?.cells ?? [];
    this.#row = undefined;
    if (!cells.some(({ hasText }) => hasText) || !cells.every(({ isBold }) => isBold)) return;
    for (const { close, open } of cells) {
      this.#out[open] = (this.#out[open] ?? '').replace(/^<td/, '<th');
      if (close !== -1) this.#out[close] = '</th>';
    }
  }

  #keepId(element: HtmlElement): void {
    if (element.id === undefined) return;
    if (this.#paragraph) {
      this.#paragraph.line.point(idTag(element.id));
      this.#paragraph.ids.push(element.id);
    } else this.#out.push(idTag(element.id));
  }

  #startParagraph(className: string, margin: number, isExact: boolean): void {
    this.#paragraph = {
      className,
      isBold: true,
      isExact,
      isMono: true,
      ids: [],
      line: new Line(),
      margin,
      text: '',
    };
  }

  /** At the gap that follows a bullet or a number. */
  #readMarker(): void {
    const paragraph = this.#paragraph;
    if (paragraph === undefined || paragraph.marker !== undefined) return;
    const printed = paragraph.text.trim();
    const kind = markerKind(printed);
    if (kind === undefined || CODE.test(paragraph.className)) return;
    if (HEADING_CLASS.test(paragraph.className)) return;
    paragraph.marker = kind === 'bullet' ? '' : printed;
    paragraph.text = '';
    paragraph.isBold = true;
    paragraph.isMono = true;
    paragraph.line.clearText();
  }

  #endParagraph(): void {
    const paragraph = this.#paragraph;
    if (paragraph === undefined) return;
    this.#paragraph = undefined;
    const { className, line, margin, marker } = paragraph;
    const isNote = className === 'Note';
    const text = oneLine(paragraph.text);
    const isCode =
      (paragraph.isMono && paragraph.text !== '') || CODE.test(className) || paragraph.isExact;
    if (text === '') {
      if (isCode && this.#isInCode) this.#out.push('\n');
      else this.#closeCode();
      const ids = line.take().match(/<a id="[^"]*"><\/a>/g);
      if (ids) this.#out.push(...ids);
      return;
    }
    if (this.#beginsPart(paragraph, text)) return;
    const { target } = paragraph;
    const isEntry =
      CONTENTS_LINE.test(className) || target !== undefined || /\s\d{1,4}$/.test(text);
    if (this.#isInContents && isEntry) {
      this.#out.push(`<li>${line.take()}</li>`);
      const [, number, words = ''] = CONTENTS_ENTRY.exec(text) ?? [];
      if (target && number) this.#targets.set(target, headingKey(`${number} ${words}`));
      const listed = this.#listed.get(headingKey(words));
      if (listed && number) listed.push(number);
      else if (number) this.#listed.set(headingKey(words), [number]);
      return;
    }
    this.#endContents();
    if (this.#isInAside && margin <= 0) this.#closeAside();
    else if (margin > 0 && paragraph.isBold && this.#options.opensAside?.(text)) this.#openAside();

    if (marker !== undefined) {
      this.#closeCode();
      this.#closeDefinitions();
      this.#openItem(margin, marker);
      const html = line.take({ keepsLead: !isNote });
      this.#out.push(isNote ? `<blockquote>${html}</blockquote>` : html);
      return;
    }
    if (className === 'Definitionterm' || (className === 'Definition' && this.#isInDefinitions)) {
      this.#writeDefinition(className === 'Definition' ? 'dd' : 'dt', line);
      return;
    }
    this.#closeDefinitions();
    this.#keepItem(margin);
    if (isCode && !(paragraph.isExact && !paragraph.isMono)) {
      this.#out.push(this.#isInCode ? '\n' : '<pre>');
      this.#isInCode = true;
      this.#out.push(
        line
          .take()
          .replace(/\u00a0/g, ' ')
          .replace(/^ (?=\S)| $/g, ''),
      );
      return;
    }
    this.#closeCode();
    const html = line.take({ keepsLead: !isNote });
    this.#out.push(isNote ? `<blockquote>${html}</blockquote>` : `<p>${html}</p>`);
  }

  /** Writes a paragraph that is a heading, or the document's title. */
  #beginsPart({ className, ids, isBold, line }: Paragraph, text: string): boolean {
    // OpenOffice gives a title no class. It is the first text of the page.
    const isTitle = className === 'MsoTitle' || (this.#isOpenOffice && !this.#hasTitle);
    const key = headingKey(text);
    // BIAS sets half of its headings as bold text, without a class. The number says how deep one is.
    const isListed = ids.some((id) => this.#targets.get(id) === key);
    const level = HEADING_CLASS.exec(className)?.[1] ?? (isListed ? '2' : undefined);
    const isContents =
      CONTENTS_HEADING.test(text) && this.#isTitlePage && (isBold || className === 'Notices');
    const isNotices = /^notices$/i.test(text) && this.#isTitlePage && isBold;
    if (!isTitle && level === undefined && !isContents && !isNotices && className !== 'Notices') {
      return false;
    }
    this.#closeAll();
    if (isTitle) this.#out.push(this.#hasTitle ? '<p>' : '<h1 class="word-title">');
    else this.#out.push(`<h${level ?? 1}${isContents ? ' class="word-contents"' : ''}>`);
    this.#out.push(line.take());
    if (isTitle) this.#out.push(this.#hasTitle ? '</p>' : '</h1>');
    else this.#out.push(`</h${level ?? 1}>`);
    if (isTitle) this.#hasTitle = true;
    if (level !== undefined) this.#isTitlePage = false;
    if (isContents) {
      this.#isInContents = true;
      this.#out.push('<ul>');
    }
    return true;
  }

  /** Ends what can't go on before a heading, a list, or a table that Word marked as one. */
  #prepareFor(tag: string, margin: number): void {
    if (tag === 'table') {
      this.#closeCode();
      this.#closeDefinitions();
      this.#endContents();
      this.#keepItem(margin);
      return;
    }
    this.#closeAll();
  }

  /** Opens an item of the list that has this margin. A larger one is a list inside the open item. */
  #openItem(margin: number, marker: string): void {
    const isNumbered = marker !== '';
    let top = this.#levels.at(-1);
    while (top && top.margin > margin + SAME_MARGIN) {
      this.#closeLevel();
      top = this.#levels.at(-1);
    }
    if (top && top.margin >= margin - SAME_MARGIN) {
      if (top.isNumbered === isNumbered) this.#out.push(isNumbered ? '</dd>' : '</li>');
      else {
        this.#closeLevel();
        top = undefined;
      }
    } else top = undefined;
    if (top === undefined) {
      this.#levels.push({ margin, isNumbered });
      this.#out.push(isNumbered ? '<dl class="word-list">' : '<ul>');
    }
    this.#out.push(isNumbered ? `<dt>${escaped(marker)}</dt><dd>` : '<li>');
  }

  /** Text as far in as an open item belongs to it, and ends the items further in. */
  #keepItem(margin: number): void {
    for (let top = this.#levels.at(-1); top; top = this.#levels.at(-1)) {
      if (margin > 0 && margin >= top.margin - SAME_MARGIN) return;
      this.#closeCode();
      this.#closeLevel();
    }
  }

  #closeLevel(): void {
    this.#out.push(this.#levels.pop()?.isNumbered ? '</dd></dl>' : '</li></ul>');
  }

  #writeDefinition(tag: 'dd' | 'dt', line: Line): void {
    if (!this.#isInDefinitions) {
      this.#closeCode();
      this.#keepItem(0);
      this.#out.push('<dl>');
      this.#isInDefinitions = true;
    }
    this.#out.push(`<${tag}>${line.take()}</${tag}>`);
  }

  #openAside(): void {
    this.#closeAll();
    this.#out.push('<blockquote>');
    this.#isInAside = true;
  }

  #closeAside(): void {
    if (!this.#isInAside) return;
    this.#closeCode();
    this.#closeDefinitions();
    while (this.#levels.length > 0) this.#closeLevel();
    this.#out.push('</blockquote>');
    this.#isInAside = false;
  }

  #closeCode(): void {
    if (this.#isInCode) this.#out.push('</pre>');
    this.#isInCode = false;
  }

  #closeDefinitions(): void {
    if (this.#isInDefinitions) this.#out.push('</dl>');
    this.#isInDefinitions = false;
  }

  #endContents(): void {
    if (this.#isInContents) this.#out.push('</ul>');
    this.#isInContents = false;
  }

  #closeAll(): void {
    this.#closeCode();
    this.#closeDefinitions();
    while (this.#levels.length > 0) this.#closeLevel();
    this.#closeAside();
    this.#endContents();
  }
}

/**
 * The page with elements in place of Word's styles.
 *
 * - `h1.word-title`, `h1.word-contents`, and `h1` to `h6` for headings that are set as paragraphs: by their class, or since a line of the contents with the same number and words links to them.
 * - `ul`, and `dl.word-list` with each printed number as its `dt`, nested by left margin.
 * - `pre` for lines in a typewriter font. A blank line in another font ends it.
 * - `dl` for terms and their definitions, `blockquote` for notes, `th` for a row in bold.
 * - `mark` for text highlighted in yellow, `em.keyword` and `dfn` for the words that OpenDocument marks so.
 * - `b` with the id `LEAD_ID` for the bold text that opens a paragraph or a list item, up to the first letter that isn't bold.
 *
 * Every other class, font, and box is dropped, and so is a table that is a frame around one cell. A letter in a symbol font becomes the symbol it shows. Text that Word hides, the page numbers of its contents, is left out. `</html>` is there when the page had it.
 */
export function rewriteWordHtml(html: string, options: WordOptions = {}): string {
  return new Rewriter(options).rewrite(html);
}
