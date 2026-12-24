/**
 * @fileoverview What a whole PDF without tags says of the text on one page: how large the running text and the headings are, and how far apart its lines stand.
 * @module src/services/sources/shared/pdf/untagged-measures
 */

import { lineOf, type PageRow, type PageRows, piecesOf } from './page-rows.js';
import { readHeading } from './section-number.js';

/** What the whole document says of one page's text. */
export interface Measures {
  /** The size of the running text. */
  body: number;
  /** The sizes of its headings from that of a chapter's title down. A larger one, such as that of the document's title, is at the top, too. */
  headings: readonly number[];
  /** For each size of text, how far below each other its lines stand, where that is known. */
  leading: ReadonlyMap<number, number>;
}

/** A size to the half point, since a file seldom gives one size exactly. */
export const rounded = (size: number) => Math.round(size * 2) / 2;

/** The key that has been counted most. */
export function most(counts: ReadonlyMap<number, number>): number {
  let [found, highest] = [0, 0];
  for (const [key, count] of counts) if (count > highest) [found, highest] = [key, count];
  return found;
}

/** Adds to what has been counted for a key. */
export const count = (counts: Map<number, number>, key: number, by = 1) =>
  counts.set(key, (counts.get(key) ?? 0) + by);

/** Two texts that begin this close to each other, in points, are in one column. */
export const SAME_COLUMN = 3;

/** Leader dots and a page number. A run of dots is tried from its first one only. */
export const CONTENTS_LINE = /(?<!\.\s?)(?:\.\s?){4,}\s*(?:(?:[A-Z]{1,2}-|\d+-)?\d+|[ivxl]+)$/i;
export const CAPTION = /^(?:Algorithm|Exhibit|Fig(?:ure|\.)|Table)\s+[\dA-Z][-.\d]*[.:]?\s/;

/** Whether a row looks like a heading: a bold one that is larger than the running text or begins with a number such as 2.1, or one that is much larger. The number 1 alone can be that of a step. */
export function isHeading(row: PageRow, body: number): boolean {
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

/** Measures a document over all its pages. */
export function measure(pages: readonly PageRows[]): Measures {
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
