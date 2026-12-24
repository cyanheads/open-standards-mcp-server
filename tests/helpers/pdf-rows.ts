/**
 * @fileoverview Rows and pages of a PDF without tags, written down by their place, for tests of the steps between its pieces of text and its blocks.
 * @module tests/helpers/pdf-rows
 */

import {
  type FontStyle,
  type FontStyles,
  lineOf,
  type PageRow,
  type PageRows,
  toRow,
} from '../../src/services/sources/shared/pdf/page-rows.js';
import type { TextRun } from '../../src/services/sources/shared/pdf/text-lines.js';
import { run } from './pdf-blocks.js';

const font = (style: Partial<FontStyle> = {}): FontStyle => ({
  isBold: false,
  isMono: false,
  isOrnament: false,
  ...style,
});

/** The fonts of every page made here. `f1` is that of running text. */
export const STYLES: FontStyles = new Map([
  ['f1', font()],
  ['bold', font({ isBold: true })],
  ['mono', font({ isMono: true })],
  ['ornament', font({ isOrnament: true })],
]);

type Given = Partial<Omit<PageRow, 'baseline' | 'runs' | 'start'>> & { font?: string };

/** A row of one or more pieces of text, each with the place where it begins. */
export function row(
  pieces: string | readonly (readonly [text: string, start: number])[],
  baseline: number,
  { font: name = 'f1', size = 12, ...given }: Given = {},
): PageRow {
  const placed = typeof pieces === 'string' ? ([[pieces, 72]] as const) : pieces;
  const runs = placed.map(([text, start]) => run(text, start, baseline, { font: name, size }));
  return { ...toRow(runs, STYLES), ...given };
}

/** Rows below each other, `gap` points apart. */
export const rowsDown = (texts: readonly string[], top: number, gap = 14, given: Given = {}) =>
  texts.map((text, i) => row(text, top - i * gap, given));

/** A page of 612 by 792 points. */
export const pageOf = (rows: readonly PageRow[], page = 1): PageRows => ({
  edges: { bottom: 0, top: 792 },
  page,
  rows: [...rows],
  tables: [],
  turned: [],
});

/** The text of each row. */
export const textsOf = (rows: readonly PageRow[]): string[] =>
  rows.map((each) => lineOf(each).text);

/** The runs of an untagged page as PDF.js draws them. */
export const drawn = (runs: readonly TextRun[]) =>
  runs.map((each) => ({ type: 'text', run: each }) as const);
