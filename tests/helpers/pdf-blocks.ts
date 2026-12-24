/**
 * @fileoverview Pieces of text, lines, and blocks of a PDF page, written down by their place, for tests of the steps between a page and its sections. The usual page has text of 12 points from 72 to 540.
 * @module tests/helpers/pdf-blocks
 */

import type { TableBlock, TextBlock } from '../../src/services/sources/shared/pdf/page-block.js';
import type { TextLine, TextRun } from '../../src/services/sources/shared/pdf/text-lines.js';

/** A piece of text at a place. Its letters are half as wide as they are high. */
export const run = (
  text: string,
  start: number,
  baseline: number,
  given: Partial<TextRun> = {},
): TextRun => {
  const { size = 12 } = given;
  return { baseline, font: 'f1', size, start, text, width: (text.length * size) / 2, ...given };
};

/** A line that reaches the right edge of the text. */
export const line = (text: string, given: Partial<TextLine> = {}): TextLine => ({
  baseline: 400,
  end: 540,
  size: 12,
  start: 72,
  text,
  ...given,
});

type Given = Partial<Omit<TextBlock, 'kind' | 'lines'>>;

/** A block of one kind. Its lines are 14 points apart, down from the baseline of the first. */
export function block(
  kind: TextBlock['kind'],
  lines: readonly (TextLine | string)[],
  { page = 1, lastPage = page, ...given }: Given = {},
): TextBlock {
  let baseline = 414;
  return {
    kind,
    lastPage,
    lines: lines.map((each) => {
      const made = typeof each === 'string' ? line(each, { baseline: baseline - 14 }) : each;
      ({ baseline } = made);
      return made;
    }),
    page,
    ...given,
  };
}

/** A table with one line in each cell that has text. */
export const table = (
  rows: readonly (readonly string[])[],
  given: Partial<Omit<TableBlock, 'kind' | 'rows'>> & { from?: number } = {},
): TableBlock => {
  const {
    from = 0,
    page = 1,
    lastPage = page,
    headerRows = 0,
    rowsInTree = rows.length,
    ...rest
  } = given;
  return {
    headerRows,
    kind: 'table',
    lastPage,
    page,
    rows: rows.map((cells, i) => ({
      cells: cells.map((text) => (text === '' ? [] : [line(text)])),
      index: from + i,
    })),
    rowsInTree,
    ...rest,
  };
};

/** The text of a block's lines, one under another, and of a table's cells, separated by bars. */
export const printedText = (given: TableBlock | TextBlock): string =>
  given.kind === 'table'
    ? given.rows
        .map(({ cells }) => cells.map((lines) => lines.map(({ text }) => text).join(' ')).join('|'))
        .join('\n')
    : given.lines.map(({ text }) => text).join('\n');
