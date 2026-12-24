/**
 * @fileoverview Finds the lines of a contents list on a page without tags, and puts a list in two columns into one.
 * @module src/services/sources/shared/pdf/untagged-contents
 */

import { sectionRole } from '../section-roles.js';
import { type FontStyles, lineOf, type PageRow, piecesOf, toRow } from './page-rows.js';
import type { TextRun } from './text-lines.js';
import { CONTENTS_LINE, count, most, SAME_COLUMN } from './untagged-measures.js';

/** A contents list has at least this many lines on its page. */
const FEWEST_CONTENTS = 3;

/** The number at the end of a row, when it stands apart from the text. */
const pageNumberOf = (row: PageRow): string | undefined => {
  const pieces = piecesOf(row);
  const text = pieces.length > 1 ? pieces.at(-1)?.map((run) => run.text) : undefined;
  return /^\s*(\d{1,3}|[ivxl]+)\s*$/.exec(text?.join('') ?? '')?.[1];
};

/** The rows of a page that are lines of a contents list without leader dots: under its heading, with their page numbers in one column. */
export function plainContents(rows: readonly PageRow[]): ReadonlySet<PageRow> {
  const first = rows.findIndex((row) => sectionRole(lineOf(row).text.trim()) === 'toc');
  const numbered = first === -1 ? [] : rows.slice(first).filter((row) => pageNumberOf(row));
  const ends = new Map<number, number>();
  for (const { end } of numbered) count(ends, Math.round(end));
  const column = most(ends);
  const lines = numbered.filter(({ end }) => Math.abs(end - column) <= SAME_COLUMN);
  return new Set(lines.length >= FEWEST_CONTENTS ? lines : []);
}

/** A line of a contents list with another one beside it. */
const TWO_ENTRIES = /(?<!\.\s?)(?:\.\s?){3,}\s*(?:\d{1,3}|[ivxl]+)\s+\S/;
const PAGE_NUMBER = /\.\s*(?:\d{1,3}|[ivxl]+)\s*$/;
/** A page number and the dot before it are among the last characters of what precedes an entry. */
const LONGEST_NUMBER = 40;

/** Where the entry on the right begins: behind the page number of the one on the left. */
function rightEntry(runs: readonly TextRun[]): number | undefined {
  let before = '';
  for (const { start, text } of runs) {
    if (/\S/.test(text) && PAGE_NUMBER.test(before)) return start;
    before = (before + text).slice(-LONGEST_NUMBER);
  }
  return;
}

/** Puts the right half of a contents list that is set in two columns below the left one. */
export function inOneColumn(rows: readonly PageRow[], styles: FontStyles): readonly PageRow[] {
  const isDouble = (row: PageRow) => TWO_ENTRIES.test(lineOf(row).text);
  const double = rows.filter(isDouble);
  if (double.length < FEWEST_CONTENTS) return rows;
  const starts = double.flatMap(({ runs }) => rightEntry(runs) ?? []);
  if (starts.length === 0) return rows;
  const border = Math.min(...starts) - SAME_COLUMN;
  const first = rows.findIndex(isDouble);
  const last = rows.findLastIndex((row) => CONTENTS_LINE.test(lineOf(row).text));
  const part = (isOwn: (run: TextRun) => boolean) =>
    rows.slice(first, last + 1).flatMap((row) => {
      const runs = row.runs.filter(isOwn);
      return runs.some(({ text }) => /\S/.test(text)) ? [toRow(runs, styles)] : [];
    });
  return [
    ...rows.slice(0, first),
    ...part(({ start }) => start < border),
    ...part(({ start }) => start >= border),
    ...rows.slice(last + 1),
  ];
}
