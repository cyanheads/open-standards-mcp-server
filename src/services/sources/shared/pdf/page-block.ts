/**
 * @fileoverview The blocks of a PDF between two steps: as a page gives them, with their lines still apart, and before they are put into sections.
 * @module src/services/sources/shared/pdf/page-block
 */

import type { TextLine } from './text-lines.js';

interface OnPages {
  /** The addresses that the publisher prints beside its lines, in their order: `line-401`. */
  ids?: string[];
  /** The page it ends on. */
  lastPage: number;
  /** The page it begins on, counted from 1. */
  page: number;
}

/** Any block but a table. */
export interface TextBlock extends OnPages {
  /** For a list item: how many items it is inside, and itself. */
  depth?: number;
  /** A block after the first one of a list item. */
  inItem?: boolean;
  /** The layout shows that it goes on with the last definition of the page before. */
  isTail?: boolean;
  /** A list item without a mark of any kind, as when it began on the page before. */
  isUnmarked?: boolean;
  /**
   * - `contents`: a line of a table of contents.
   * - `definition`: an entry of a glossary whose term stands apart, in `term`.
   * - `figure`: the labels in a drawing.
   */
  kind:
    | 'code'
    | 'contents'
    | 'definition'
    | 'figure'
    | 'heading'
    | 'list_item'
    | 'note'
    | 'paragraph';
  /** For a heading: its depth, 1 at the top. */
  level?: number;
  lines: TextLine[];
  /** The number of a list item or a footnote. */
  marker?: string;
  /** For a list item: where its mark stands, in points from the left. */
  start?: number;
  /** For a definition: the lines of its term. */
  term?: TextLine[];
}

/** A cell span in a tagged PDF table, by row indices in the tag tree. */
export interface TableSpan {
  /** 1-based column index. */
  column: number;
  columns: number;
  /** Exclusive row index in the tag tree. */
  endIndex: number;
  /** Inclusive row index in the tag tree. */
  startIndex: number;
}

/** A table, or the rows of one that stand on a page. */
export interface TableBlock extends OnPages {
  /** Where its columns end, in points from the left, when it has borders. */
  columns?: readonly number[];
  headerRows: number;
  kind: 'table';
  rows: {
    cells: TextLine[][];
    /** The row's place in the whole table. */
    index: number;
    /** Where this row starts, when appended from a later page. */
    page?: number;
  }[];
  /** How many rows the whole table has. */
  rowsInTree: number;
  /** Cells that span more than one row or column in the tag tree. */
  spans?: TableSpan[];
}

export type PageBlock = TableBlock | TextBlock;
