/**
 * @fileoverview Rewrites a page that Microsoft Word exported as the HTML its look stands for. Word sets lists, code, notes, and appendix headings as paragraphs, and tells them apart only by class, font, and margin.
 * @module src/services/sources/shared/word-html
 */

import { generatorOf, type HtmlElement, type HtmlVisitor, walkHtml } from './html-walk.js';

export interface WordOptions {
  /** Whether a paragraph in bold with a left margin opens a passage that stands beside the rules. The passage runs up to a heading or a paragraph without a margin, and becomes a `blockquote`. */
  opensAside?(text: string): boolean;
}

/** Whether Word wrote the page. */
export const isWordExport = (html: string) => /^microsoft word\b/i.test(generatorOf(html) ?? '');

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
        look.isSpacer = value === '7.0pt "times new roman"';
        break;
      case 'font-family':
        look.isMono = TYPEWRITER.test(value);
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

/** The look of each `p.Code` and `span.CODEtemp` that a style sheet names. */
function readStyleSheet(css: string): Map<string, Look> {
  const looks = new Map<string, Look>();
  for (const rule of css.split('}')) {
    const brace = rule.indexOf('{');
    if (brace === -1) continue;
    const look = readLook(rule.slice(brace + 1));
    for (const selector of rule.slice(0, brace).split(',')) {
      // A comment can stand before the first selector.
      const name = selector.trim().split(/\s+/).at(-1) ?? '';
      looks.set(name, { ...looks.get(name), ...look });
    }
  }
  return looks;
}

/** What the text at one point of the page looks like. */
type Surroundings = Readonly<Required<Pick<Look, 'isBold' | 'isMarked' | 'isMono' | 'isSpacer'>>>;

const PLAIN: Surroundings = { isBold: false, isMarked: false, isMono: false, isSpacer: false };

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
const APPENDIX_HEADING = /^AppendixHeading([1-6])$/;
const CONTENTS_LINE = /^(?:MsoToc\d|MsoTableofFigures)$/;
const CONTENTS_HEADING = /^(?:table of )?contents$|^(?:list|table) of (?:figures|tables)\b/i;
/** How far apart two margins of one list can be, in points. */
const SAME_MARGIN = 3;

const escaped = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

const idTag = (id: string) => `<a id="${escaped(id)}"></a>`;

/** What stands before the gap of a list item: a bullet, a number, or neither. */
function markerKind(text: string): 'bullet' | 'number' | undefined {
  // The second level of Word's bullets is an "o".
  if (text === 'o' || /^[^\p{L}\p{N}]$/u.test(text)) return 'bullet';
  return /^\(?(?:\d{1,3}(?:\.\d{1,3}){0,5}|[a-z]{1,2}|[ivxlcdm]{1,7})(?:[.)]|\.\))$/i.test(text)
    ? 'number'
    : undefined;
}

/** A piece of a line: text, or a tag that stands in it. */
interface Piece {
  html: string;
  isText: boolean;
}

/** The text of one paragraph, heading, cell, or list item, as HTML. */
class Line {
  #pieces: Piece[] = [];
  #isMarking = false;

  /** Neighbouring highlights are one, and space between them belongs to it. */
  text(text: string, isMarked: boolean): void {
    if (isMarked !== this.#isMarking && /\S/.test(text)) this.#mark(isMarked);
    this.#pieces.push({ html: escaped(text), isText: true });
  }

  tag(html: string): void {
    this.#pieces.push({ html, isText: false });
  }

  /** Forgets the text so far. Ids stay. */
  clearText(): void {
    this.#mark(false);
    this.#pieces = this.#pieces.filter(({ html, isText }) => !isText && html.startsWith('<a '));
  }

  /** The line, which is empty again after it. */
  take(): string {
    this.#mark(false);
    const html = this.#pieces.map((piece) => piece.html).join('');
    this.#pieces = [];
    return html;
  }

  #mark(isMarked: boolean): void {
    if (isMarked === this.#isMarking) return;
    this.#isMarking = isMarked;
    this.tag(isMarked ? '<mark>' : '</mark>');
  }
}

interface Paragraph {
  className: string;
  /** All of its text is bold. */
  isBold: boolean;
  /** White space in it counts: it is a `pre`. */
  isExact: boolean;
  /** All of its text, spaces included, is in a typewriter font. */
  isMono: boolean;
  line: Line;
  /** It links to a place on this page. */
  links: boolean;
  margin: number;
  /** Printed before a list item. Empty for a bullet. */
  marker?: string;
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
  #row: Row | undefined;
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
    const isComplete = walkHtml(html, this);
    this.#endParagraph();
    this.#closeAll();
    return `<html><body>${this.#out.join('')}</body>${isComplete ? '</html>' : ''}`;
  }

  open(element: HtmlElement): 'skip' | undefined {
    const { tag } = element;
    if (tag === 'script' || tag === 'object' || tag === 'svg') return 'skip';
    const look = this.#lookOf(element);
    if (look.isHidden) return 'skip';
    const around = this.#around;
    const { isBold, isMarked, isMono, isSpacer } = look;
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

  text(raw: string): void {
    const { isBold, isMarked, isMono } = this.#around;
    if (this.#styleSheet === undefined) {
      this.#css += raw;
      return;
    }
    const isBlank = !/\S/.test(raw);
    if (this.#kept > 0) {
      const cell = this.#row?.cells.at(-1);
      if (cell && !isBlank) {
        cell.isBold &&= isBold;
        cell.hasText = true;
      }
      this.#keptLine.text(raw, isMarked);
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
    // The line breaks of the source between two elements are in no font.
    if (!isBlank || /[^ \n]/.test(text)) paragraph.isMono &&= isMono;
    paragraph.text += text;
    paragraph.line.text(text, isMarked);
  }

  /** What the style sheet and the element's own attribute say together. */
  #lookOf({ attributes, tag }: HtmlElement): Look {
    const name = attributes.get('class') ?? '';
    const style = attributes.get('style') ?? '';
    const key = `${tag}.${name}{${style}`;
    let look = this.#looks.get(key);
    if (look === undefined) {
      look = {
        ...this.#styleSheet?.get(tag),
        ...this.#styleSheet?.get(`${tag}.${name}`),
        ...(style !== '' && readLook(style)),
      };
      if (this.#styleSheet) this.#looks.set(key, look);
    }
    return look;
  }

  #begin(element: HtmlElement, look: Look): (() => void) | undefined {
    const { attributes, tag } = element;
    if (tag === 'body') this.#styleSheet ??= readStyleSheet(this.#css);
    if (this.#styleSheet === undefined) return undefined;
    if (this.#kept > 0) return this.#beginKept(element);
    if (OPENS_KEPT.test(tag)) {
      this.#endParagraph();
      this.#prepareFor(tag, look.margin ?? 0);
      return this.#beginKept(element);
    }
    if (tag === 'p' || tag === 'pre') {
      this.#endParagraph();
      this.#startParagraph(attributes.get('class') ?? '', look.margin ?? 0, tag === 'pre');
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

  #beginInline({ attributes, tag }: HtmlElement, line: Line | undefined): (() => void) | undefined {
    if (tag === 'br') {
      line?.tag('<br>');
      if (this.#paragraph) this.#paragraph.text += '\n';
    }
    if (tag === 'a' && attributes.get('href')?.startsWith('#') && this.#paragraph) {
      this.#paragraph.links = true;
    }
    if (tag !== 'sup' || line === undefined) return undefined;
    line.tag('<sup>');
    return () => line.tag('</sup>');
  }

  #beginKept(element: HtmlElement): (() => void) | undefined {
    const { attributes, tag } = element;
    if (!KEPT.test(tag)) {
      if (element.id !== undefined) this.#keptLine.tag(idTag(element.id));
      return this.#beginInline(element, this.#keptLine);
    }
    const given = KEPT_ATTRIBUTES.map((name) => [name, attributes.get(name)] as const)
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => ` ${name}="${escaped(value ?? '')}"`);
    const id = element.id === undefined ? '' : ` id="${escaped(element.id)}"`;
    this.#endKeptLine();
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
      if (HEADING.test(tag)) {
        const heading = this.#out
          .slice(start)
          .join('')
          .replace(/<[^>]*>/g, '');
        if (/^\s*(?:\d|appendix\b)/i.test(heading)) this.#isTitlePage = false;
      }
      if (tag === 'table') this.#tables--;
      const cell = isCell ? this.#row?.cells.at(-1) : undefined;
      if (cell) cell.close = this.#out.length;
      this.#out.push(`</${tag}>`);
      if (tag === 'tr' && isOuter) this.#endRow();
    };
  }

  #endKeptLine(): void {
    const html = this.#keptLine.take();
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
    if (this.#paragraph) this.#paragraph.line.tag(idTag(element.id));
    else this.#out.push(idTag(element.id));
  }

  #startParagraph(className: string, margin: number, isExact: boolean): void {
    this.#paragraph = {
      className,
      isBold: true,
      isExact,
      isMono: true,
      line: new Line(),
      links: false,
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
    if (APPENDIX_HEADING.test(paragraph.className)) return;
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
    const text = paragraph.text.replace(/\s+/g, ' ').trim();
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
    if (this.#isInContents && (CONTENTS_LINE.test(className) || paragraph.links)) {
      this.#out.push(`<li>${line.take()}</li>`);
      return;
    }
    this.#endContents();
    if (this.#isInAside && margin <= 0) this.#closeAside();
    else if (margin > 0 && paragraph.isBold && this.#options.opensAside?.(text)) this.#openAside();

    if (marker !== undefined) {
      this.#closeCode();
      this.#closeDefinitions();
      this.#openItem(margin, marker);
      this.#out.push(isNote ? `<blockquote>${line.take()}</blockquote>` : line.take());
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
    this.#out.push(isNote ? `<blockquote>${line.take()}</blockquote>` : `<p>${line.take()}</p>`);
  }

  /** Writes a paragraph that is a heading, or the document's title. */
  #beginsPart({ className, isBold, line }: Paragraph, text: string): boolean {
    const isTitle = className === 'MsoTitle';
    const level = APPENDIX_HEADING.exec(className)?.[1];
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
 * - `h1.word-title`, `h1.word-contents`, and `h1` to `h6` for headings that are set as paragraphs.
 * - `ul`, and `dl.word-list` with each printed number as its `dt`, nested by left margin.
 * - `pre` for lines in a typewriter font. A blank line in another font ends it.
 * - `dl` for terms and their definitions, `blockquote` for notes, `th` for a row in bold.
 * - `mark` for text highlighted in yellow.
 *
 * Every other class, font, and box is dropped. Text that Word hides, the page numbers of its contents, is left out. `</html>` is there when the page had it.
 */
export function rewriteWordHtml(html: string, options: WordOptions = {}): string {
  return new Rewriter(options).rewrite(html);
}
