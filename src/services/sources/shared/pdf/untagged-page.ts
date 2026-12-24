/**
 * @fileoverview Reads the pages of a PDF that has no tags into blocks, from the places, sizes, and fonts of its text. What gives no evidence of being more is a paragraph, in the order of the page.
 * @module src/services/sources/shared/pdf/untagged-page
 */

import { withoutPage } from './contents.js';
import type { PageText } from './furniture.js';
import { joinTables, mendWords } from './joined-tables.js';
import { type Ordinal, readMark, readOrdinal } from './list-marks.js';
import type { PageBlock, TableBlock, TextBlock } from './page-block.js';
import type { PageContent } from './page-content.js';
import {
  type FontStyles,
  lineOf,
  type PageRow,
  type PageRows,
  rowsOf,
  toRow,
  withoutFurniture,
} from './page-rows.js';
import type { PageRules } from './page-rules.js';
import { findRuledTables, type RuledTable } from './ruled-table.js';
import { readHeading } from './section-number.js';
import { linesOf, type TextLine, type TextRun } from './text-lines.js';
import { inOneColumn, plainContents } from './untagged-contents.js';
import {
  CAPTION,
  CONTENTS_LINE,
  isHeading,
  type Measures,
  measure,
  rounded,
  SAME_COLUMN,
} from './untagged-measures.js';
import { type GridTable, LOOSE, type PairTable, tableAt } from './untagged-table.js';

/** What stands in the margin beside a row and is no part of its text. */
export interface RowMargin {
  /** The addresses it gives the row. Empty when it has a number that is no address. */
  ids: string[];
  /** Set when only running text has such a margin, so that the row is in no table. */
  isText?: boolean;
  /** The row's own text. Empty when the margin numbers a blank line. */
  runs: TextRun[];
}

/** What a publisher's documents have in common, and no file says of itself. */
export interface PdfLayout {
  /** Every list in two columns is a glossary: a term on the left, and its description on the right. */
  hasDefinitions?: boolean;
  /** Its programs can be set in the font of the text. Of those, XML is recognised. */
  hasPlainPrograms?: boolean;
  /** The cells of its tables have borders. */
  hasRuledTables?: boolean;
  /** Its paragraphs can follow each other without a gap. */
  hasTightParagraphs?: boolean;
  /** Its files are read by their layout, also when they have tags. */
  ignoresTags?: boolean;
  /** Its contents lists and outlines can leave out the notices, the acknowledgments, and the revision history. */
  omitsUsualParts?: boolean;
  /**
   * Begins the reading of one file, given all its pages. The function is called for each row of it, from the first to the last, and takes off what stands in the margin.
   *
   * A row that it gives nothing for is part of a drawing, a table, a header, or a footer.
   */
  readMargins?(pages: readonly PageRows[]): (row: PageRow) => RowMargin | undefined;
}

/** One page as PDF.js gives it. */
export interface UntaggedPage {
  content: PageContent;
  /** Absent when the layout has no tables with borders. */
  rules?: PageRules;
  styles: FontStyles;
}

/** A document whose programs would be a larger part than this is typed in their font. SAML's schemas make up two thirds of one of its parts. */
const MOST_CODE = 0.85;
/** The line that says who holds the copyright is a paragraph of its own, also right below another one. */
const COPYRIGHT_LINE = /^\s*Copyright\s+(?:©|\(C\))/i;
/** A title of a contents list takes at most this many lines. Those of the figures in the AI RMF have up to seven. */
const LONGEST_TITLE = 10;

/** The columns of Courier, in parts of its size. */
const MONO_WIDTH = 0.6;
/** Those of a narrower font, such as Computer Modern Typewriter, are at least so wide. */
const NARROW_WIDTH = 0.48;

/** How wide the letters of a program are, in points, by its longest piece in a row. */
function letterWidth({ runs, size }: PageRow): number {
  const [longest] = runs.toSorted((a, b) => b.text.length - a.text.length);
  const measured = longest ? longest.width / longest.text.length / size : 0;
  const isNarrow = measured >= NARROW_WIDTH && measured < MONO_WIDTH * 0.95;
  return size * (isNarrow ? measured : MONO_WIDTH);
}

/** A row of a program, with the space between its pieces as wide as on the page. */
function codeLine(row: PageRow): TextLine {
  const width = letterWidth(row);
  let text = '';
  for (const run of row.runs) {
    const column = Math.round((run.start - row.start) / width);
    text = text.padEnd(column) + run.text;
  }
  return { ...lineOf(row), text: text.trimEnd() };
}

type Draft = Omit<TextBlock, 'lastPage' | 'page'>;

const TAG = /^\s*<(?:[/?!]|[\w:.-]+(?:[\s/>]|$))/;

/** Whether a paragraph is XML and nothing else. One that only names an element, as in `<Subject>`, is text. */
function isXml({ kind, lines }: Draft): boolean {
  const text = lines.map((line) => line.text).join('\n');
  return (
    kind === 'paragraph' &&
    TAG.test(text) &&
    /(?:>[?*+]?|\])\s*$/.test(text) &&
    /<[/?!]|\/>|=\s*["”'’]/.test(text)
  );
}

/** `Freed, Multipurpose Internet Mail Extensions` or `Kristol et al. HTTP State Management`, behind an initial. */
const AUTHOR = /^\s*\p{Lu}[\p{L}'’-]+(?:,\s|\s+et\s+al\b)/u;

/** What the rows of a page say of each of them. */
interface PageMap {
  contents: ReadonlySet<PageRow>;
  /** How far to the right the rows go that begin at a place. */
  edges: ReadonlyMap<number, number>;
}

function mapOf(rows: readonly PageRow[]): PageMap {
  const edges = new Map<number, number>();
  for (const { end, isDrawn = false, start } of rows) {
    const place = Math.round(start);
    if (!isDrawn) edges.set(place, Math.max(edges.get(place) ?? 0, end));
  }
  return { contents: plainContents(rows), edges };
}

/** Puts the rows of a column into blocks. */
class Flow {
  readonly blocks: Draft[] = [];
  readonly #isPlain: boolean;
  readonly #isTight: boolean;
  readonly #map: PageMap;
  readonly #measures: Measures;
  #above: PageRow | undefined;
  /** How far to the right the lines of the open block go. */
  #reach = 0;

  constructor(
    measures: Measures,
    { hasPlainPrograms = false, hasTightParagraphs = false }: PdfLayout = {},
    map: PageMap = { contents: new Set(), edges: new Map() },
  ) {
    this.#map = map;
    this.#measures = measures;
    this.#isPlain = hasPlainPrograms;
    this.#isTight = hasTightParagraphs;
  }

  /** Whether more than a line's height is between two rows. */
  #isApart(row: PageRow): boolean {
    if (this.#above === undefined) return true;
    const size = Math.max(this.#above.size, row.size);
    const leading = this.#measures.leading.get(rounded(size)) ?? 0;
    const limit = Math.max(size * LOOSE, Math.min(leading, size * 2.2) * 1.15);
    return this.#above.baseline - row.baseline > limit;
  }

  add(row: PageRow): void {
    const line = lineOf(row);
    const isApart = this.#isApart(row);
    const block = this.blocks.at(-1);
    const isOpen = block !== undefined && this.#above !== undefined;
    const isContents = CONTENTS_LINE.test(line.text) || this.#map.contents.has(row);
    if (isContents) this.#addContents(row, line, isOpen && !isApart);
    else if (isHeading(row, this.#measures.body)) this.#addHeading(row, line);
    else if (isOpen && !isApart && this.#goesOn(block, row)) {
      this.#extend(block, block.kind === 'code' ? codeLine(row) : line, row);
    } else if (isOpen && block.kind === 'code' && this.#isAfterBlankLine(row)) {
      block.lines.push({ ...line, text: '' });
      this.#extend(block, codeLine(row), row);
    } else this.#begin(row, line);
    this.#above = row;
  }

  /** Ends the open block, before something that is no text of this column. */
  close(): void {
    this.#above = undefined;
  }

  #extend(block: Draft, line: TextLine, { ids }: PageRow): void {
    block.lines.push(line);
    this.#reach = Math.max(this.#reach, line.end);
    if (ids) block.ids = [...(block.ids ?? []), ...ids];
  }

  #push(block: Draft, { ids }: PageRow): void {
    this.blocks.push({ ...block, ...(ids && { ids }) });
    this.#reach = Math.max(...block.lines.map(({ end }) => end));
  }

  /** Whether a row is a further line of the open block, given that no gap is between them. */
  #goesOn(block: Draft, row: PageRow): boolean {
    const [first] = block.lines;
    const last = block.lines.at(-1);
    if (first === undefined || last === undefined || block.kind === 'heading') return false;
    if (Math.abs(row.size - last.size) > 1 && row.size !== first.size) return false;
    if (block.kind === 'code') return row.isMono;
    if (block.kind === 'contents') return false;
    // A name in the running text can fill a line by itself.
    if (row.isMono && (row.size !== last.size || Math.abs(row.start - last.start) > SAME_COLUMN)) {
      return false;
    }
    const isInXml =
      this.#isPlain &&
      TAG.test(first.text) &&
      (/^\s*[<>]|=\s*["”'’]|>\s*$/.test(lineOf(row).text) || row.start > first.start + row.size);
    if (this.#isTight && !isInXml && this.#hasRoom(row)) return false;
    // In running text a footnote's mark can stand at the beginning of a line, too.
    const isNextNote = block.kind === 'note' && beginsNote(row);
    const { text } = lineOf(row);
    const isSetApart = CAPTION.test(text) || COPYRIGHT_LINE.test(text);
    return !this.#beginsItem(block, row) && !isNextNote && !isSetApart;
  }

  /** Whether the row above leaves room for the first word of a row, so that a new line was wanted there. The right edge is at least as far as any line of the block goes, or any line of the page that begins where the row does. */
  #hasRoom(row: PageRow): boolean {
    const above = this.#above;
    // The label of a reference can stand on a line of its own.
    if (above === undefined || /^\s*\[[^\]]*\]\s*$/.test(lineOf(above).text)) return false;
    const { text } = lineOf(row);
    const [word = ''] = text.trimStart().split(' ', 1);
    const letter = (row.end - row.start) / Math.max(1, text.length);
    const edge = Math.max(this.#map.edges.get(Math.round(row.start)) ?? row.end, this.#reach);
    return above.end + (word.length + 3) * letter < edge;
  }

  /** Whether a row in the middle of a block begins an item. A bullet does. A dash or a number can stand at the beginning of any line, so it must stand out from the text above, or be the number after the one above, or the first of a list inside the item. */
  #beginsItem(block: Draft, row: PageRow): boolean {
    const mark = readMark(lineOf(row));
    if (mark === undefined) return false;
    const { number } = mark;
    if (number === undefined && !/^[*·–—-]/.test(lineOf(row).text.trim())) return true;
    const isBeside = block.lines.some(({ start }) => Math.abs(start - row.start) <= SAME_COLUMN);
    if (block.kind !== 'list_item') return !isBeside;
    if (Math.abs((block.start ?? 0) - row.start) > SAME_COLUMN) {
      const isInside = block.lines.every(({ start }) => row.start > start + SAME_COLUMN);
      return isInside && number !== undefined && readOrdinal(number).some(isFirst);
    }
    if (number === undefined || block.marker === undefined) return number === block.marker;
    const before = readOrdinal(block.marker);
    return readOrdinal(number).some(({ style, value }) =>
      before.some((each) => each.style === style && each.value === value - 1),
    );
  }

  /** Whether one blank line is between a row and the program above it. */
  #isAfterBlankLine(row: PageRow): boolean {
    const [above, leading] = [this.#above, this.#measures.leading.get(rounded(row.size))];
    if (above === undefined || leading === undefined || !row.isMono) return false;
    const drop = above.baseline - row.baseline;
    return above.size === row.size && drop > leading * 1.5 && drop < leading * 2.5;
  }

  #begin(row: PageRow, line: TextLine): void {
    if (row.isMono) {
      this.#push({ kind: 'code', lines: [codeLine(row)] }, row);
      return;
    }
    const [raised] = line.raised ?? [];
    if (raised?.start === 0 && line.text.length > raised.end) {
      // The number of a footnote stands apart from its text.
      const { raised: _, ...plain } = line;
      const text = line.text.slice(raised.end).trimStart();
      this.#push({ kind: 'note', lines: [{ ...plain, text }], marker: raised.number }, row);
      return;
    }
    const mark = readMark(line);
    if (mark === undefined || !/\S/.test(mark.rest.text)) {
      this.#push({ kind: 'paragraph', lines: [line] }, row);
      return;
    }
    const { number, rest } = mark;
    if (number !== undefined && this.#isInitial(number, rest)) {
      this.#push({ kind: 'paragraph', lines: [line] }, row);
      return;
    }
    // The text of an item begins behind its mark, where its next lines do. A blank can be in either, or in none.
    let left = letters(line.text) - letters(rest.text);
    const text = row.runs.find((run) => {
      const isBehind = left === 0 && letters(run.text) > 0;
      left -= letters(run.text);
      return isBehind;
    });
    const start = text?.start ?? line.start;
    this.#push(
      {
        kind: 'list_item',
        lines: [{ ...rest, start }],
        start: row.start,
        ...(number !== undefined && { marker: number }),
      },
      row,
    );
  }

  /** Whether a letter is the first name of an author, as at the beginning of a reference, and not the number after the one above. */
  #isInitial(number: string, { text }: TextLine): boolean {
    if (!/^[B-Z]\.$/.test(number) || !AUTHOR.test(text)) return false;
    const before = this.blocks.findLast(({ kind }) => kind === 'list_item')?.marker ?? '';
    return before.charCodeAt(0) !== number.charCodeAt(0) - 1;
  }

  /** A title can go on in the row below it, which has no number of its own. */
  #addHeading(row: PageRow, line: TextLine): void {
    const block = this.blocks.at(-1);
    const above = this.#above;
    const goesOn =
      block?.kind === 'heading' &&
      above !== undefined &&
      Math.abs(above.size - row.size) <= 0.5 &&
      above.isBold === row.isBold &&
      above.baseline - row.baseline < row.size * 1.6 &&
      readHeading(line.text).number === undefined &&
      !/^appendix\b/i.test(line.text.trim());
    if (goesOn) this.#extend(block, line, row);
    else {
      const level = Math.max(1, this.#measures.headings.indexOf(rounded(row.size)) + 1);
      this.#push({ kind: 'heading', level, lines: [line] }, row);
    }
  }

  /** A title too long for one line of a contents list has its page number behind the last. */
  #addContents(row: PageRow, line: TextLine, isNear: boolean): void {
    const block = this.blocks.at(-1);
    const [before] = this.blocks.slice(-2, -1);
    const isWrapped =
      isNear &&
      block !== undefined &&
      block.kind !== 'contents' &&
      block.kind !== 'heading' &&
      block.lines.length < LONGEST_TITLE &&
      (before === undefined || before.kind === 'contents' || before.kind === 'heading') &&
      readHeading(withoutPage(line.text)).number === undefined;
    if (isWrapped) {
      this.#extend(block, line, row);
      block.kind = 'contents';
    } else this.#push({ kind: 'contents', lines: [line] }, row);
  }
}

/** How many characters a text has, but for blanks. */
const letters = (text: string) => text.replace(/\s+/g, '').length;

const isFirst = ({ value }: Ordinal) => value === 1;

/** Whether a row begins with a small raised number, as a footnote does. */
const beginsNote = (row: PageRow) => {
  const [first] = lineOf(row).raised ?? [];
  return first?.start === 0;
};

/** Whether a row is part of a drawing. What names the drawing is text. */
const isInDrawing = (row: PageRow) => row.isDrawn === true && !CAPTION.test(lineOf(row).text);

/** The blocks of a page, from its rows. */
class UntaggedPageReader {
  readonly blocks: PageBlock[] = [];
  readonly #layout: PdfLayout;
  readonly #measures: Measures;
  readonly #page: number;

  constructor(page: number, measures: Measures, layout: PdfLayout) {
    this.#page = page;
    this.#measures = measures;
    this.#layout = layout;
  }

  read({ rows: printed, tables }: PageRows, drawn: readonly TextRun[], styles: FontStyles): void {
    const rows = inOneColumn(printed, styles);
    const ruled = [...tables];
    const map = mapOf(rows);
    /** The place of each piece of text in the order it is drawn. */
    const order = new Map(drawn.map((run, i) => [run, i]));
    let flow = new Flow(this.#measures, this.#layout, map);
    const settle = () => {
      this.#addText(flow.blocks);
      flow = new Flow(this.#measures, this.#layout, map);
    };
    for (let at = 0; at < rows.length; ) {
      const row = rows[at];
      if (row === undefined) break;
      const [next] = ruled;
      if (next && row.baseline < next.bottom) {
        settle();
        this.#addRuled(next);
        ruled.shift();
        continue;
      }
      const { hasDefinitions = false } = this.#layout;
      const isText =
        map.contents.has(row) || isHeading(row, this.#measures.body) || row.isText === true;
      const table = isText
        ? undefined
        : tableAt(rows, at, styles, hasDefinitions ? 'pairs' : 'any');
      if (table) {
        settle();
        if (table.kind === 'grid') this.#addGrid(table);
        else if (hasDefinitions) this.#addDefinitions(table, at === 0);
        else this.#addPairs(table);
        at = table.end;
      } else if (isInDrawing(row)) {
        settle();
        const drawing: PageRow[] = [];
        for (let each: PageRow | undefined = row; each; each = rows[at]) {
          if (!isInDrawing(each) || (next && each.baseline < next.bottom)) break;
          drawing.push(each);
          at++;
        }
        // The lines of a program in a box have no numbers either.
        if (drawing.every(({ isMono }) => isMono)) {
          for (const each of drawing) flow.add(each);
          settle();
        } else this.#addFigure(drawing, order);
      } else {
        flow.add(row);
        if (row.isDrawn) settle();
        at++;
      }
    }
    settle();
    for (const table of ruled) this.#addRuled(table);
  }

  #addText(blocks: readonly Draft[]): void {
    for (const block of blocks) {
      const own = { ...block, page: this.#page, lastPage: this.#page };
      const isProgram = this.#layout.hasPlainPrograms === true && isXml(block);
      this.blocks.push(isProgram ? { ...own, kind: 'code' } : own);
    }
  }

  /** The labels of a drawing in the order they are drawn, which goes from one to the next where the rows of the page don't. */
  #addFigure(rows: readonly PageRow[], order: ReadonlyMap<TextRun, number>): void {
    const placeOf = (run: TextRun) => order.get(run) ?? 0;
    this.addDrawing(rows.flatMap(({ runs }) => runs).sort((a, b) => placeOf(a) - placeOf(b)));
  }

  /** Adds the labels of a drawing as one block. */
  addDrawing(runs: readonly TextRun[]): void {
    if (runs.length > 0) this.#addText([{ kind: 'figure', lines: linesOf(runs) }]);
  }

  #addTable(
    headerRows: number,
    cells: TextLine[][][],
    { columns, ids = [] }: Pick<TableBlock, 'columns' | 'ids'> = {},
  ): void {
    this.blocks.push({
      kind: 'table',
      headerRows,
      page: this.#page,
      lastPage: this.#page,
      rows: cells.map((row, index) => ({ cells: row, index })),
      rowsInTree: cells.length,
      ...(columns && { columns }),
      ...(ids.length > 0 && { ids: [...ids] }),
    });
  }

  #addGrid({ headerRows, rows }: GridTable): void {
    this.#addTable(headerRows, rows);
  }

  #addRuled({ columns, headerRows, rows }: RuledTable): void {
    this.#addTable(headerRows, rows, { columns });
  }

  #addPairs({ pairs }: PairTable): void {
    this.#addTable(
      0,
      pairs.map(({ left, right }) => [left.map(lineOf), right.map(lineOf)]),
      { ids: [...new Set(pairs.flatMap(({ left, right }) => [...left, ...right]).flatMap(idsOf))] },
    );
  }

  /** A term belongs to the first block of its description. On a new page the first description can go on with the last one of the page before. */
  #addDefinitions({ pairs }: PairTable, isAtTop: boolean): void {
    for (const [i, { left, right }] of pairs.entries()) {
      const flow = new Flow(this.#measures);
      for (const row of right) flow.add(row);
      const [first, ...others] = flow.blocks;
      if (left.length === 0) {
        const isTail = isAtTop && i === 0 && first?.kind === 'paragraph';
        this.#addText([...(first ? [{ ...first, ...(isTail && { isTail }) }] : []), ...others]);
        continue;
      }
      const term = left.map(lineOf);
      const ids = left.flatMap(idsOf);
      if (first?.kind === 'paragraph') {
        this.#addText([{ ...first, kind: 'definition', term }, ...others]);
      } else {
        const own: Draft = { kind: 'definition', lines: [], term };
        this.#addText([{ ...own, ...(ids.length > 0 && { ids }) }, ...flow.blocks]);
      }
    }
  }
}

const idsOf = ({ ids = [] }: PageRow): readonly string[] => ids;

/** In a font of ornaments the letters l, m, and n are a disc, a circle, and a square. */
const withBullets = (run: TextRun, styles: FontStyles): TextRun =>
  styles.get(run.font)?.isOrnament ? { ...run, text: run.text.replace(/[lmn]/g, '•') } : run;

/** The rows of each page, without what stands in its margins. */
function readRows(
  pages: readonly UntaggedPage[],
  drawn: readonly (readonly TextRun[])[],
  layout: PdfLayout,
): PageRows[] {
  let tables: RuledTable[] = [];
  const printed = pages.map(({ content: { edges, page }, rules, styles }, i): PageRows => {
    const runs = drawn[i] ?? [];
    const upright = runs.filter(({ isTurned }) => !isTurned);
    tables = rules ? findRuledTables(rules, upright, styles, tables) : [];
    const inTables = new Set(tables.flatMap((table) => [...table.runs]));
    return {
      edges,
      page,
      rows: rowsOf(
        upright.filter((run) => !inTables.has(run)),
        styles,
      ),
      tables,
      turned: runs.filter(({ isTurned, text }) => isTurned && /\S/.test(text)),
    };
  });
  const readMargin = layout.readMargins?.(printed);
  const found =
    readMargin === undefined
      ? printed
      : printed.map((page, i) => ({
          ...page,
          rows: page.rows.flatMap((row): PageRow[] => {
            const margin = readMargin(row);
            if (margin === undefined) return [{ ...row, isDrawn: true }];
            const { ids, isText = false, runs } = margin;
            const styles = pages[i]?.styles ?? new Map();
            return runs.some(({ text }) => /\S/.test(text))
              ? [
                  {
                    ...toRow(runs, styles),
                    ...(ids.length > 0 && { ids }),
                    ...(isText && { isText }),
                  },
                ]
              : [];
          }),
        }));
  const rows = found.flatMap((page) => page.rows);
  // SP 800-16 is set in Courier throughout, so that the font says nothing of a program there.
  const isTyped = rows.filter(({ isMono }) => isMono).length > rows.length * MOST_CODE;
  return withoutFurniture(
    isTyped
      ? found.map((page) => ({
          ...page,
          rows: page.rows.map((row) => ({ ...row, isMono: false })),
        }))
      : found,
  );
}

/** Reads the pages of a whole document, since a page alone doesn't show which of its text is a header, or how large the running text is. */
export function readUntaggedPages(
  pages: readonly UntaggedPage[],
  layout: PdfLayout = {},
): PageText[] {
  /** The text of each page in the order it is drawn. */
  const drawn = pages.map(({ content, styles }) =>
    content.items.flatMap((item) => (item.type === 'text' ? [withBullets(item.run, styles)] : [])),
  );
  const rows = readRows(pages, drawn, layout);
  const measures = measure(rows);
  const read = rows.map((own, i): PageText => {
    const { edges, page, turned } = own;
    const { styles = new Map() } = pages[i] ?? {};
    const reader = new UntaggedPageReader(page, measures, layout);
    reader.read(own, drawn[i] ?? [], styles);
    reader.addDrawing(turned);
    return { artifacts: [], blocks: reader.blocks, edges, page };
  });
  joinTables(read);
  mendWords(read.flatMap(({ blocks }) => blocks));
  return read;
}
