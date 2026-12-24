/**
 * @fileoverview Finds tables on a PDF page that has no tags. Two layouts are proof of one: a bold row of column names above text that keeps to the columns, and a list whose rows have a short text on the left and its counterpart in a column on the right.
 * @module src/services/sources/shared/pdf/untagged-table
 */

import { readMark } from './list-marks.js';
import { type FontStyles, lineOf, type PageRow, piecesOf, rowsOf } from './page-rows.js';
import { readHeading } from './section-number.js';
import type { TextLine, TextRun } from './text-lines.js';

/** Rows this much further apart than their size begin a new paragraph or cell. */
export const LOOSE = 1.3;

/** Where a table stands among the rows of its page. */
export interface FoundTable {
  /** The first row after it. */
  end: number;
  first: number;
}

/** A table with a row of column names. */
export interface GridTable extends FoundTable {
  headerRows: number;
  kind: 'grid';
  rows: TextLine[][][];
}

/** A list in two columns without column names, such as acronyms or a glossary. */
export interface PairTable extends FoundTable {
  kind: 'pairs';
  pairs: {
    left: PageRow[];
    right: PageRow[];
  }[];
}

const CAPTION = /^(?:Algorithm|Exhibit|Fig(?:ure|\.)|Table)\s+[\dA-Z]/;

const startOf = (runs: readonly TextRun[]) => runs.find(({ text }) => /\S/.test(text))?.start ?? 0;
const endOf = (runs: readonly TextRun[]) => {
  const last = runs.findLast(({ text }) => /\S/.test(text));
  return last ? last.start + last.width : 0;
};

const textOf = (runs: readonly TextRun[]) =>
  runs
    .map(({ text }) => text)
    .join('')
    .trim();

interface Strip {
  end: number;
  start: number;
}

/** A table takes at most this many printed rows of a page. */
const MOST_ROWS = 300;
/** A gap between two columns is at least this wide, in points. */
const NARROWEST = 2;
/** Two starts this close, in points, are in one column. */
const SAME_COLUMN = 1.5;

/** What is left of some empty strips when a row is printed over them. */
function withoutRow(strips: readonly Strip[], row: PageRow): Strip[] {
  return row.runs
    .filter(({ text }) => /\S/.test(text))
    .reduce<Strip[]>(
      (left, { start, width }) =>
        left.flatMap((strip) =>
          [
            { start: strip.start, end: Math.min(strip.end, start) },
            { start: Math.max(strip.start, start + width), end: strip.end },
          ].filter((part) => part.end - part.start >= NARROWEST),
        ),
      [...strips],
    );
}

/** Of the empty strips between two column names, the one that the next column begins behind: text begins at its end in more rows than at the end of any other. */
function borderIn(strips: readonly Strip[], rows: readonly PageRow[]): number {
  const starts = rows.flatMap((row) => piecesOf(row).map(startOf));
  const uses = strips.map(
    ({ end }) => starts.filter((start) => Math.abs(start - end) <= SAME_COLUMN).length,
  );
  const [strip] = strips.toSorted((a, b) => {
    const difference = (uses[strips.indexOf(b)] ?? 0) - (uses[strips.indexOf(a)] ?? 0);
    return difference || b.end - b.start - (a.end - a.start);
  });
  return (strip?.end ?? 0) - NARROWEST / 2;
}

/** Whether more than a line's height is between two rows. */
const isApart = (above: PageRow, row: PageRow) =>
  above.baseline - row.baseline > Math.max(above.size, row.size) * LOOSE;

/** The rows of one column, as cells: each begins where the rows stand apart, and the first one below the name of the column where its bold font ends. */
function cellsOf(rows: readonly PageRow[]): PageRow[][] {
  const cells: PageRow[][] = [];
  let above: PageRow | undefined;
  for (const row of rows) {
    const isBelowName = cells.length === 1 && above?.isBold === true && !row.isBold;
    if (above === undefined || isApart(above, row) || isBelowName) cells.push([]);
    cells.at(-1)?.push(row);
    above = row;
  }
  return cells;
}

/** Puts the cells of every column that begin at one height into one row. */
function gridOf(rows: readonly PageRow[], borders: readonly number[], styles: FontStyles) {
  const columns: TextRun[][] = Array.from({ length: borders.length + 1 }, () => []);
  for (const run of rows.flatMap(({ runs }) => runs)) {
    const at = borders.findIndex((border) => run.start < border);
    columns[at === -1 ? borders.length : at]?.push(run);
  }
  const cells = columns.flatMap((runs, column) =>
    cellsOf(rowsOf(runs, styles)).map((lines) => ({
      column,
      isBold: lines.every(({ isBold }) => isBold),
      lines,
      size: lines[0]?.size ?? 0,
      top: lines[0]?.baseline ?? 0,
    })),
  );
  const grid: { cells: TextLine[][]; isBold: boolean; top: number }[] = [];
  for (const { column, isBold, lines, size, top } of cells.toSorted((a, b) => b.top - a.top)) {
    let row = grid.at(-1);
    if (row === undefined || row.top - top > size / 2) {
      row = { cells: columns.map(() => []), isBold: true, top };
      grid.push(row);
    }
    row.cells[column] = [...(row.cells[column] ?? []), ...lines.map(lineOf)];
    row.isBold &&= isBold;
  }
  const body = grid.findIndex((row) => !row.isBold);
  return { headerRows: body === -1 ? grid.length : body, rows: grid.map((row) => row.cells) };
}

/** Whether the rows can be of one table with a header: neither a heading nor a caption begins. */
const continues = (row: PageRow, header: PageRow) =>
  row.size <= header.size + (row.isBold ? 0.5 : 1.5) &&
  (row.ids === undefined) === (header.ids === undefined) &&
  !CAPTION.test(lineOf(row).text);

/** The first of some rows, or the one below it when that has the second line of the names of more columns. */
function headerOf(rows: readonly PageRow[], first: number): PageRow | undefined {
  const [row, below] = [rows[first], rows[first + 1]];
  const goesOn =
    row?.isBold &&
    below?.isBold &&
    row.size === below.size &&
    !isApart(row, below) &&
    piecesOf(below).length > piecesOf(row).length;
  return goesOn ? below : row;
}

/** Makes one row of the first two, when each column has a text in one of them alone: names of two lines begin above those of one. */
function withOneHeader({ headerRows, rows }: Pick<GridTable, 'headerRows' | 'rows'>) {
  const [upper = [], lower = [], ...others] = rows;
  const isOne =
    headerRows > 1 && upper.every((lines, i) => lines.length === 0 || lower[i]?.length === 0);
  return isOne
    ? {
        headerRows: headerRows - 1,
        rows: [upper.map((lines, i) => [...lines, ...(lower[i] ?? [])]), ...others],
      }
    : { headerRows, rows };
}

/** Finds the table whose column names are in a row: bold pieces that stand apart, over at least one row that has a gap between every two of them. */
function findGrid(rows: readonly PageRow[], first: number, styles: FontStyles) {
  const header = headerOf(rows, first);
  if (header === undefined || !header.isBold) return;
  const pieces = piecesOf(header);
  const [title = []] = pieces;
  const isHeading = pieces.length === 2 && readHeading(`${textOf(title)} X`).number !== undefined;
  if (pieces.length < 2 || isHeading) return;
  let gaps = pieces
    .slice(1)
    .map((piece, i): Strip[] => [{ start: endOf(pieces[i] ?? []), end: startOf(piece) }]);
  let end = first;
  for (; end < Math.min(rows.length, first + MOST_ROWS); end++) {
    const row = rows[end];
    if (row === header) continue;
    if (row === undefined || !continues(row, header)) break;
    const left = gaps.map((strips) => withoutRow(strips, row));
    if (left.some((strips) => strips.length === 0)) break;
    gaps = left;
  }
  const body = rows.slice(first, end).filter((row) => row !== header);
  const borders = gaps.map((strips) => borderIn(strips, body));
  const printed = gridOf(rows.slice(first, end), borders, styles);
  const grid = header === rows[first] ? printed : withOneHeader(printed);
  // The boxes of a drawing have names side by side, too, with one text at a time below them.
  const filled = grid.rows[grid.headerRows]?.filter((lines) => lines.length > 0) ?? [];
  return filled.length > 1 ? ({ kind: 'grid', first, end, ...grid } as const) : undefined;
}

/** A list in two columns has at least this many rows with both. */
const FEWEST_PAIRS = 3;

interface Split {
  left: TextRun[];
  right: TextRun[];
}

/** The two parts of a row that can be one of a list in two columns. The label of a reference, `[XML]`, and the mark of a list item belong to the text beside them. */
function splitRow(row: PageRow): Split | undefined {
  const [left, right, ...more] = piecesOf(row);
  if (left === undefined || right === undefined || row.isMono) return undefined;
  const text = textOf(left);
  const isLabel = /^\[.*\]$/.test(text) || readMark({ ...lineOf(row), text }) !== undefined;
  if (isLabel || /\.{3}/.test(text) || readHeading(`${text} X`).number !== undefined) {
    return undefined;
  }
  return { left, right: [right, ...more].flat() };
}

/** Splits a row at two known columns. A long text on the left can end close to the one on the right. */
function splitAt(row: PageRow, left: number, right: number): Split | undefined {
  const at = row.runs.findIndex(
    ({ start, text }) => /\S/.test(text) && Math.abs(start - right) <= SAME_COLUMN,
  );
  const split = { left: row.runs.slice(0, at), right: row.runs.slice(at) };
  const isSplit =
    at > 0 &&
    Math.abs(row.start - left) <= SAME_COLUMN &&
    row.start < right - SAME_COLUMN &&
    endOf(split.left) <= right - NARROWEST;
  return isSplit ? split : undefined;
}

/** Finds the list in two columns that a row is in. On a new page it can begin with the end of an entry. */
function findPairs(rows: readonly PageRow[], first: number, styles: FontStyles) {
  const at = first === 0 ? rows.findIndex((row) => splitRow(row) !== undefined) : first;
  const opening = rows[at];
  const split = opening && splitRow(opening);
  if (split === undefined) return;
  const [left, right] = [startOf(split.left), startOf(split.right)];
  const isRight = (row: PageRow) => row.start >= right - SAME_COLUMN;
  if (!rows.slice(first, at).every(isRight)) return;

  const read: { isApart: boolean; row: PageRow; split?: Split }[] = [];
  let above: PageRow | undefined;
  for (const row of rows.slice(first, first + MOST_ROWS)) {
    const own = splitAt(row, left, right);
    const isApart = above !== undefined && above.baseline - row.baseline > row.size * LOOSE;
    const isInLeft = Math.abs(row.start - left) <= SAME_COLUMN && row.end < right;
    const isTermOnly = isInLeft && !isApart && !row.isBold;
    const isSame = above === undefined || Math.abs(above.size - row.size) <= 1.5;
    if (!isSame || !(own || isRight(row) || isTermOnly)) break;
    if (own) read.push({ isApart, row, split: own });
    else if (isTermOnly) read.push({ isApart, row, split: { left: row.runs, right: [] } });
    else read.push({ isApart, row });
    above = row;
  }
  const paired = read.filter((each) => each.split !== undefined);
  if (paired.length < FEWEST_PAIRS) return;
  // Where most entries stand apart, one that doesn't is the second line of the one above it.
  const apart = paired.filter(({ isApart }) => isApart).length;
  const standApart = apart > (paired.length - 1 - apart) * 3;
  const pairs: PairTable['pairs'] = [];
  for (const { isApart, row, split: own } of read) {
    const isNew = own !== undefined && own.right.length > 0 && (isApart || !standApart);
    if (isNew || pairs.length === 0) pairs.push({ left: [], right: [] });
    const pair = pairs.at(-1);
    const { ids } = row;
    const part = (runs: readonly TextRun[]) =>
      rowsOf(runs, styles).map((each) => ({ ...each, ...(ids && { ids }) }));
    pair?.left.push(...part(own?.left ?? []));
    pair?.right.push(...(own ? part(own.right) : [row]));
  }
  return { kind: 'pairs', first, end: first + read.length, pairs } as const;
}

/** The table that begins at a row, if one does. With `pairs` only a list in two columns is looked for, and column names above it are left to the text. */
export const tableAt = (
  rows: readonly PageRow[],
  first: number,
  styles: FontStyles,
  look: 'any' | 'pairs',
): GridTable | PairTable | undefined =>
  (look === 'any' ? findGrid(rows, first, styles) : undefined) ?? findPairs(rows, first, styles);
