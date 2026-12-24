/**
 * @fileoverview Reads the pages of a PDF that has no tags into blocks, from the places, sizes, and fonts of its text. What gives no evidence of being more is a paragraph, in the order of the page.
 * @module src/services/sources/shared/pdf/untagged-page
 */

import { sectionRole } from '../section-roles.js';
import { withoutPage } from './contents.js';
import type { PageText } from './furniture.js';
import { readMark, readOrdinal } from './list-marks.js';
import type { PageBlock, TextBlock } from './page-block.js';
import type { PageContent } from './page-content.js';
import {
  type FontStyles,
  lineOf,
  type PageRow,
  type PageRows,
  piecesOf,
  rowsOf,
  toRow,
  withoutFurniture,
} from './page-rows.js';
import { readHeading } from './section-number.js';
import { linesOf, type TextLine, type TextRun } from './text-lines.js';
import { type GridTable, LOOSE, type PairTable, tableAt } from './untagged-table.js';

/** What stands in the margin beside a row and is no part of its text. */
export interface RowMargin {
  /** The addresses it gives the row. Empty when it has a number that is no address. */
  ids: string[];
  /** The row's own text. Empty when the margin numbers a blank line. */
  runs: TextRun[];
}

/** What a publisher's documents have in common, and no file says of itself. */
export interface PdfLayout {
  /** Every list in two columns is a glossary: a term on the left, and its description on the right. */
  hasDefinitions?: boolean;
  /**
   * Begins the reading of one file. The function is called for each row of it, from the first to the last, and takes off what stands in the margin.
   *
   * A row that it gives nothing for is part of a drawing, a table, a header, or a footer.
   */
  readMargins?(): (row: PageRow) => RowMargin | undefined;
}

/** One page as PDF.js gives it. */
export interface UntaggedPage {
  content: PageContent;
  styles: FontStyles;
}

/** What the whole document says of one page's text. */
interface Measures {
  /** The size of the running text. */
  body: number;
  /** The sizes of its headings from that of a chapter's title down. A larger one, such as that of the document's title, is at the top, too. */
  headings: readonly number[];
  /** For each size of text, how far below each other its lines stand, where that is known. */
  leading: ReadonlyMap<number, number>;
}

const rounded = (size: number) => Math.round(size * 2) / 2;

/** The key that has been counted most. */
function most(counts: ReadonlyMap<number, number>): number {
  let [found, highest] = [0, 0];
  for (const [key, count] of counts) if (count > highest) [found, highest] = [key, count];
  return found;
}

const count = (counts: Map<number, number>, key: number, by = 1) =>
  counts.set(key, (counts.get(key) ?? 0) + by);

const CONTENTS_LINE = /\.{4,}\s*(?:(?:[A-Z]{1,2}-|\d+-)?\d+|[ivxl]+)$/i;
const CAPTION = /^(?:Algorithm|Exhibit|Fig(?:ure|\.)|Table)\s+[\dA-Z][-.\d]*[.:]?\s/;

/** Whether a row looks like a heading: a bold one that is larger than the running text or begins with a number such as 2.1, or one that is much larger. The number 1 alone can be that of a step. */
function isHeading(row: PageRow, body: number): boolean {
  const { text } = lineOf(row);
  if (row.isMono || !/\p{L}{2}|^\S+\s+\p{L}/u.test(text) || CAPTION.test(text)) return false;
  if (CONTENTS_LINE.test(text)) return false;
  const { number } = readHeading(text);
  // The names of two columns.
  if (number === undefined && piecesOf(row).length > 1) return false;
  return row.isBold
    ? row.size > body * 1.05 || (number?.includes('.') ?? false)
    : row.size > body * 1.25;
}

function measure(pages: readonly PageRows[]): Measures {
  const characters = new Map<number, number>();
  const gaps = new Map<number, Map<number, number>>();
  for (const { rows } of pages) {
    for (const [i, row] of rows.entries()) {
      const size = rounded(row.size);
      count(characters, size, lineOf(row).text.length);
      const next = rows[i + 1];
      if (next === undefined || rounded(next.size) !== size) continue;
      const ofSize = gaps.get(size) ?? new Map<number, number>();
      gaps.set(size, count(ofSize, rounded(row.baseline - next.baseline)));
    }
  }
  const body = most(characters);
  const headings = new Set<number>();
  /** The smallest size of a chapter's title, such as `3 Security` or `Appendix A`. */
  let top = Number.POSITIVE_INFINITY;
  for (const { rows } of pages) {
    for (const row of rows) {
      if (!isHeading(row, body)) continue;
      const size = rounded(row.size);
      headings.add(size);
      const { number } = readHeading(lineOf(row).text);
      if (number !== undefined && !number.includes('.')) top = Math.min(top, size);
    }
  }
  const sizes = [...headings].sort((a, b) => b - a);
  return {
    body,
    headings: sizes.some((size) => size === top) ? sizes.filter((size) => size <= top) : sizes,
    leading: new Map([...gaps].map(([size, ofSize]) => [size, most(ofSize)])),
  };
}

/** Two texts that begin this close to each other, in points, are in one column. */
const SAME_COLUMN = 3;

/** A document whose programs would be a larger part than this is typed in their font. SAML's schemas make up two thirds of one of its parts. */
const MOST_CODE = 0.85;
/** A contents list has at least this many lines on its page. */
const FEWEST_CONTENTS = 3;
/** A title of a contents list takes at most this many lines. */
const LONGEST_TITLE = 6;

/** The columns of a font whose letters have one width, in parts of its size. */
const MONO_WIDTH = 0.6;

/** A row of a program, with the space between its pieces as wide as on the page. */
function codeLine(row: PageRow): TextLine {
  let text = '';
  for (const run of row.runs) {
    const column = Math.round((run.start - row.start) / (row.size * MONO_WIDTH));
    text = text.padEnd(column) + run.text;
  }
  return { ...lineOf(row), text: text.trimEnd() };
}

/** The number at the end of a row, when it stands apart from the text. */
const pageNumberOf = (row: PageRow): string | undefined => {
  const pieces = piecesOf(row);
  const text = pieces.length > 1 ? pieces.at(-1)?.map((run) => run.text) : undefined;
  return /^\s*(\d{1,3}|[ivxl]+)\s*$/.exec(text?.join('') ?? '')?.[1];
};

/** The rows of a page that are lines of a contents list without leader dots: under its heading, with their page numbers in one column. */
function plainContents(rows: readonly PageRow[]): ReadonlySet<PageRow> {
  const first = rows.findIndex((row) => sectionRole(lineOf(row).text.trim()) === 'toc');
  const numbered = first === -1 ? [] : rows.slice(first).filter((row) => pageNumberOf(row));
  const ends = new Map<number, number>();
  for (const { end } of numbered) count(ends, Math.round(end));
  const column = most(ends);
  const lines = numbered.filter(({ end }) => Math.abs(end - column) <= SAME_COLUMN);
  return new Set(lines.length >= FEWEST_CONTENTS ? lines : []);
}

type Draft = Omit<TextBlock, 'lastPage' | 'page'>;

/** Puts the rows of a column into blocks. */
class Flow {
  readonly blocks: Draft[] = [];
  readonly #contents: ReadonlySet<PageRow>;
  readonly #measures: Measures;
  #above: PageRow | undefined;

  constructor(measures: Measures, contents: ReadonlySet<PageRow> = new Set()) {
    this.#measures = measures;
    this.#contents = contents;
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
    const isContents = CONTENTS_LINE.test(line.text) || this.#contents.has(row);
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
    if (ids) block.ids = [...(block.ids ?? []), ...ids];
  }

  #push(block: Draft, { ids }: PageRow): void {
    this.blocks.push({ ...block, ...(ids && { ids }) });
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
    // In running text a footnote's mark can stand at the beginning of a line, too.
    const isNextNote = block.kind === 'note' && beginsNote(row);
    return !this.#beginsItem(block, row) && !isNextNote && !CAPTION.test(lineOf(row).text);
  }

  /** Whether a row in the middle of a block begins an item. A bullet does. A dash or a number can stand at the beginning of any line, so it must stand out from the text above, or be the number after the one above. */
  #beginsItem(block: Draft, row: PageRow): boolean {
    const mark = readMark(lineOf(row));
    if (mark === undefined) return false;
    const { number } = mark;
    if (number === undefined && !/^[*·–—-]/.test(lineOf(row).text.trim())) return true;
    const isBeside = block.lines.some(({ start }) => Math.abs(start - row.start) <= SAME_COLUMN);
    if (block.kind !== 'list_item') return !isBeside;
    if (Math.abs((block.start ?? 0) - row.start) > SAME_COLUMN) return false;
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
    // The text of an item begins behind its mark, where its next lines do.
    const printed = line.text.length - rest.text.length;
    let read = 0;
    const text = row.runs.find((run) => {
      const isBehind = read >= printed && /\S/.test(run.text);
      read += run.text.trimEnd().length;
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

/** Whether a row begins with a small raised number, as a footnote does. */
const beginsNote = (row: PageRow) => {
  const [first] = lineOf(row).raised ?? [];
  return first?.start === 0;
};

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

  read(rows: readonly PageRow[], drawn: readonly TextRun[], styles: FontStyles): void {
    const contents = plainContents(rows);
    let flow = new Flow(this.#measures, contents);
    const settle = () => {
      this.#addText(flow.blocks);
      flow = new Flow(this.#measures, contents);
    };
    for (let at = 0; at < rows.length; ) {
      const row = rows[at];
      if (row === undefined) break;
      const { hasDefinitions = false } = this.#layout;
      const isText = contents.has(row) || isHeading(row, this.#measures.body);
      const table = isText
        ? undefined
        : tableAt(rows, at, styles, hasDefinitions ? 'pairs' : 'any');
      if (table) {
        settle();
        if (table.kind === 'grid') this.#addGrid(table);
        else if (hasDefinitions) this.#addDefinitions(table, at === 0);
        else this.#addPairs(table);
        at = table.end;
      } else if (row.isDrawn && !CAPTION.test(lineOf(row).text)) {
        settle();
        const end = rows.findIndex((each, i) => i > at && !each.isDrawn);
        const figure = rows.slice(at, end === -1 ? undefined : end);
        this.#addFigure(figure, drawn);
        at += figure.length;
      } else {
        flow.add(row);
        if (row.isDrawn) settle();
        at++;
      }
    }
    settle();
  }

  #addText(blocks: readonly Draft[]): void {
    for (const block of blocks) {
      this.blocks.push({ ...block, page: this.#page, lastPage: this.#page });
    }
  }

  /** The labels of a drawing in the order they are drawn, which goes from one to the next where the rows of the page don't. */
  #addFigure(rows: readonly PageRow[], drawn: readonly TextRun[]): void {
    const own = new Set(rows.flatMap(({ runs }) => runs));
    this.addDrawing(drawn.filter((run) => own.has(run)));
  }

  /** Adds the labels of a drawing as one block. */
  addDrawing(runs: readonly TextRun[]): void {
    if (runs.length > 0) this.#addText([{ kind: 'figure', lines: linesOf(runs) }]);
  }

  #addTable(headerRows: number, cells: TextLine[][][], ids: readonly string[] = []): void {
    this.blocks.push({
      kind: 'table',
      headerRows,
      page: this.#page,
      lastPage: this.#page,
      rows: cells.map((row, index) => ({ cells: row, index })),
      rowsInTree: cells.length,
      ...(ids.length > 0 && { ids: [...ids] }),
    });
  }

  #addGrid({ headerRows, rows }: GridTable): void {
    this.#addTable(headerRows, rows);
  }

  #addPairs({ pairs }: PairTable): void {
    this.#addTable(
      0,
      pairs.map(({ left, right }) => [left.map(lineOf), right.map(lineOf)]),
      [...new Set(pairs.flatMap(({ left, right }) => [...left, ...right]).flatMap(idsOf))],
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

/** The rows of each page, without what stands in its margins. */
function readRows(pages: readonly UntaggedPage[], layout: PdfLayout): PageRows[] {
  const readMargin = layout.readMargins?.();
  const found = pages.map(({ content: { edges, items, page }, styles }): PageRows => {
    const runs = items.flatMap((item) => (item.type === 'text' ? [item.run] : []));
    const rows = rowsOf(
      runs.filter(({ isTurned }) => !isTurned),
      styles,
    );
    return {
      edges,
      page,
      turned: runs.filter(({ isTurned, text }) => isTurned && /\S/.test(text)),
      rows:
        readMargin === undefined
          ? rows
          : rows.flatMap((row): PageRow[] => {
              const margin = readMargin(row);
              if (margin === undefined) return [{ ...row, isDrawn: true }];
              const { ids, runs: own } = margin;
              return own.some(({ text }) => /\S/.test(text))
                ? [{ ...toRow(own, styles), ...(ids.length > 0 && { ids }) }]
                : [];
            }),
    };
  });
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

const textOf = (cells: readonly TextLine[][]) =>
  cells.map((lines) => lines.map(({ text }) => text).join(' ')).join('\t');

/** Makes one table of two when a page ends with the first and the next begins with the same column names, which are then left out. */
function joinTables(pages: readonly PageText[]): void {
  const headers = new Map<PageBlock, string>();
  for (const [i, { blocks }] of pages.entries()) {
    const above = pages[i - 1]?.blocks.at(-1);
    for (const block of blocks) {
      if (block.kind !== 'table') continue;
      const names = block.rows.slice(0, block.headerRows).map(({ cells }) => textOf(cells));
      headers.set(block, names.join('\n'));
    }
    const [table] = blocks;
    if (above?.kind !== 'table' || table?.kind !== 'table') continue;
    if (!headers.get(table) || headers.get(table) !== headers.get(above)) continue;
    // The number says that the two are one. Its rows go on counting from page to page.
    const from = (above.rows.at(-1)?.index ?? 0) + 1;
    table.rows = table.rows
      .slice(table.headerRows)
      .map((row, at) => ({ ...row, index: from + at }));
    table.headerRows = 0;
    table.rowsInTree = above.rowsInTree;
  }
}

/** Reads the pages of a whole document, since a page alone doesn't show which of its text is a header, or how large the running text is. */
export function readUntaggedPages(
  pages: readonly UntaggedPage[],
  layout: PdfLayout = {},
): PageText[] {
  const rows = readRows(pages, layout);
  const measures = measure(rows);
  const read = rows.map(({ edges, page, rows: own, turned }, i): PageText => {
    const { content, styles = new Map() } = pages[i] ?? {};
    const reader = new UntaggedPageReader(page, measures, layout);
    const drawn = content?.items.flatMap((item) => (item.type === 'text' ? [item.run] : [])) ?? [];
    reader.read(own, drawn, styles);
    reader.addDrawing(turned);
    return { artifacts: [], blocks: reader.blocks, edges, page };
  });
  joinTables(read);
  return read;
}
