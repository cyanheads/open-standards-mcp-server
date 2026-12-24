/**
 * @fileoverview Makes one table of the parts that stand on several pages of a PDF without tags, and one word of what a narrow column divides.
 * @module src/services/sources/shared/pdf/joined-tables
 */

import type { PageText } from './furniture.js';
import type { PageBlock, TableBlock } from './page-block.js';
import type { TextLine } from './text-lines.js';

const textOf = (cells: readonly TextLine[][]) =>
  cells.map((lines) => lines.map(({ text }) => text).join(' ')).join('\t');

const WORD = /[\p{L}\p{N}][\p{L}\p{N}_:/.-]*[\p{L}\p{N}]/gu;

/** Two borders this close, in points, are at one place. */
const SAME_BORDER = 2;

/** Whether two tables with borders have the same columns, and the second has no names above them. */
const hasSameColumns = (
  { columns: above = [] }: TableBlock,
  { columns = [], headerRows }: TableBlock,
) =>
  headerRows === 0 &&
  columns.length > 0 &&
  columns.length === above.length &&
  columns.every((end, i) => Math.abs(end - (above[i] ?? 0)) <= SAME_BORDER);

/** Whether a page break divides a row: the next page has more text for it and nothing in its first cell. */
function isDivided(above: TableBlock, table: TableBlock): boolean {
  const [first = [], ...others] = table.rows[0]?.cells ?? [];
  const last = above.rows.at(-1)?.cells.slice(1) ?? [];
  return (
    first.length === 0 &&
    others.some((lines, i) => {
      const line = last[i]?.at(-1);
      return lines.length > 0 && line !== undefined && !/[.:;?!)\]"”]\s*$/.test(line.text);
    })
  );
}

/** Makes one table of two when a page ends with the first and the next goes on with it: it begins with the same column names, which are then left out, or has the same borders and no names. */
export function joinTables(pages: readonly PageText[]): void {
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
    const isNamed = headers.get(table) !== '' && headers.get(table) === headers.get(above);
    if (!isNamed && !hasSameColumns(above, table)) continue;
    // The number says that the two are one. Its rows go on counting from page to page.
    const from = (above.rows.at(-1)?.index ?? 0) + (!isNamed && isDivided(above, table) ? 0 : 1);
    above.rowsInTree = Math.max(above.rowsInTree, 2);
    table.rows = table.rows
      .slice(table.headerRows)
      .map((row, at) => ({ ...row, index: from + at }));
    table.headerRows = 0;
    table.rowsInTree = above.rowsInTree;
  }
}

/** Puts the words together that a narrow column of a table divides without a hyphen: `contentVersionI nfo`. The document has the word elsewhere, or it is an address. */
export function mendWords(blocks: readonly PageBlock[]): void {
  const words = new Set<string>();
  for (const block of blocks) {
    const lines =
      block.kind === 'table' ? block.rows.flatMap(({ cells }) => cells.flat()) : block.lines;
    for (const { text } of lines) for (const word of text.match(WORD) ?? []) words.add(word);
  }
  for (const block of blocks) {
    if (block.kind !== 'table' || block.columns === undefined) continue;
    for (const { cells } of block.rows) {
      for (const [column, lines] of cells.entries()) {
        const border = block.columns[column] ?? Number.POSITIVE_INFINITY;
        for (const [i, line] of lines.entries()) {
          const next = lines[i + 1];
          if (next === undefined || border - line.end > line.size * 1.6) continue;
          const [before = ''] = /\S+$/.exec(line.text) ?? [];
          const [after = ''] = /^\S+/.exec(next.text) ?? [];
          const [whole] = (before + after).match(WORD) ?? [];
          const isAddress = /^\w+:\S{8}/.test(before) && before === line.text.trim();
          const isWord = whole !== undefined && whole.length > before.length && words.has(whole);
          if (before !== '' && after !== '' && (isAddress || isWord)) line.tight = true;
        }
      }
    }
  }
}
