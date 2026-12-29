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

/** Where rows end, in whole points, with the number of rows that do. */
function endsOf(rows: readonly PageRow[]): Map<number, number> {
  const ends = new Map<number, number>();
  for (const { end } of rows) count(ends, Math.round(end));
  return ends;
}

const endsAt =
  (columns: readonly number[]) =>
  ({ end }: PageRow): boolean =>
    columns.some((column) => Math.abs(end - column) <= SAME_COLUMN);

/** The rows of a page that are lines of a contents list and don't show it by leader dots: those under its heading whose page numbers stand apart in one column, and those with a title that leaves no room for the dots. */
export function plainContents(rows: readonly PageRow[]): ReadonlySet<PageRow> {
  const first = rows.findIndex((row) => sectionRole(lineOf(row).text.trim()) === 'toc');
  const below = first === -1 ? [] : rows.slice(first);
  const numbered = below.filter((row) => pageNumberOf(row));
  const lines = numbered.filter(endsAt([most(endsOf(numbered))]));
  if (lines.length >= FEWEST_CONTENTS) return new Set(lines);
  const isDotted = (row: PageRow) => CONTENTS_LINE.test(lineOf(row).text);
  const dotted = below.filter(isDotted);
  const columns = [...endsOf(dotted)].flatMap(([end, uses]) =>
    uses < FEWEST_CONTENTS ? [] : [end],
  );
  const isListed = (row: PageRow) => endsAt(columns)(row) && LAST_NUMBER.test(lineOf(row).text);
  const last = below.findLastIndex(isDotted);
  // The first row that is none ends the list.
  const end = below.findIndex((row, i) => i > last && !isListed(row));
  return new Set(below.slice(0, end === -1 ? undefined : end).filter(isListed));
}

/** The page number at the end of a line. */
const LAST_NUMBER = /(?:\s|\.)(?:\d{1,3}|[ivxl]+)$/;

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

/** Where the entries on the right begin that stand beside others at the same height. */
function besideOthers(rows: readonly PageRow[]): number[] {
  const double = rows.filter((row) => TWO_ENTRIES.test(lineOf(row).text));
  return double.length < FEWEST_CONTENTS
    ? []
    : double.flatMap(({ runs }) => rightEntry(runs) ?? []);
}

/** Where the entries on the right begin when they stand at other heights than those on the left. */
function betweenOthers(rows: readonly PageRow[]): number[] {
  const entries = rows
    .flatMap(piecesOf)
    .filter((runs) =>
      CONTENTS_LINE.test(
        runs
          .map(({ text }) => text)
          .join('')
          .trim(),
      ),
    )
    .map((runs) => toRow(runs, new Map()));
  const left = Math.min(...entries.map(({ end }) => end)) + SAME_COLUMN;
  const starts = entries.map(({ start }) => start).filter((start) => start > left);
  const others = entries.filter(({ end }) => end <= left);
  return Math.min(starts.length, others.length) < FEWEST_CONTENTS ? [] : starts;
}

/** Puts the right half of a contents list that is set in two columns below the left one. */
export function inOneColumn(rows: readonly PageRow[], styles: FontStyles): readonly PageRow[] {
  const beside = besideOthers(rows);
  const starts = beside.length > 0 ? beside : betweenOthers(rows);
  if (starts.length === 0) return rows;
  const border = Math.min(...starts) - SAME_COLUMN;
  const isListed = (row: PageRow) => {
    const { text } = lineOf(row);
    return CONTENTS_LINE.test(text) || TWO_ENTRIES.test(text);
  };
  const first = rows.findIndex(isListed);
  if (first === -1) return rows;
  const last = rows.findLastIndex(isListed);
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
