/**
 * @fileoverview Finds the printed rows of a PDF page that has no tags, from where its pieces of text stand, and which rows are headers and footers.
 * @module src/services/sources/shared/pdf/page-rows
 */

import type { PDFPageProxy } from 'unpdf/pdfjs';
import type { PageContent } from './page-content.js';
import type { RuledTable } from './ruled-table.js';
import { linesOf, type TextLine, type TextRun } from './text-lines.js';

/** What stands at one height of a page, or of one column of it, from left to right. */
export interface PageRow {
  baseline: number;
  end: number;
  /** The addresses that a publisher prints beside it: `line-401`. */
  ids?: string[];
  isBold: boolean;
  /** It is part of a drawing or a table, and of no running text. */
  isDrawn?: boolean;
  /** Set in a font whose letters all have one width. */
  isMono: boolean;
  /** It is running text, and no row of a table. */
  isText?: boolean;
  /** From left to right, the spaces between them included. */
  runs: TextRun[];
  /** The size that most of its characters have. */
  size: number;
  start: number;
}

/** One page with its rows, from the top to the bottom. */
export interface PageRows extends Pick<PageContent, 'edges' | 'page'> {
  rows: PageRow[];
  /** From the top to the bottom. Their text is in none of the rows. */
  tables: RuledTable[];
  /** Text that runs up or down the page, or at an angle, in the order it is drawn. */
  turned: TextRun[];
}

/** How a font looks. */
export interface FontStyle {
  isBold: boolean;
  isMono: boolean;
  /** Its letters are shapes, such as bullets. */
  isOrnament: boolean;
  /** How wide each letter is, by its code, in thousandths of the size. Absent for a font whose codes are its own. */
  widths?: readonly number[];
}

/** The fonts of a page by PDF.js's own names for them. */
export type FontStyles = ReadonlyMap<string, FontStyle>;

/** `Medi` and `MediItal` are the bold of Nimbus Roman. */
const BOLD = /bold|black|heavy|demi|-medi(?:ital)?\b/i;
const ORNAMENT = /dingbats|wingdings/i;
const MONO = /courier|consol|mono|typewriter|cmtt/i;

/** Reads how the fonts of some runs look, from the names they have in the file: `CAAAAA+Arial-BoldMT`. */
export async function readFontStyles(
  page: PDFPageProxy,
  runs: readonly TextRun[],
): Promise<FontStyles> {
  // PDF.js knows the names only after it has read how the whole page is drawn.
  await page.getOperatorList();
  const styles = new Map<string, FontStyle>();
  for (const { font: id } of runs) {
    if (styles.has(id)) continue;
    const font: unknown = page.commonObjs.has(id) ? page.commonObjs.get(id) : undefined;
    const isFont = typeof font === 'object' && font !== null;
    const name = isFont && 'name' in font && typeof font.name === 'string' ? font.name : '';
    // A program that makes a PDF can give its fonts names of its own.
    const isMarkedMono = isFont && 'isMonospace' in font && font.isMonospace === true;
    const widths: unknown = isFont && 'widths' in font ? font.widths : undefined;
    const isComposite = isFont && 'composite' in font && font.composite === true;
    styles.set(id, {
      isBold: BOLD.test(name),
      isMono: isMarkedMono || MONO.test(name),
      isOrnament: ORNAMENT.test(name),
      ...(Array.isArray(widths) && !isComposite && { widths }),
    });
  }
  return styles;
}

const visible = ({ text }: TextRun) => text.replace(/\s+/g, '').length;

/** Pieces of text whose heights differ by less than this part of their size stand in one row. */
const SAME_ROW = 0.35;
/** Text this much smaller than a row is an index, an exponent, or a mark of it. */
const SMALL = 0.85;
/** How far from the row's baseline such text can stand, in parts of the row's size. */
const NEAR_ROW = 0.6;

/** One row of the runs given, whatever their heights. */
export function toRow(runs: readonly TextRun[], styles: FontStyles): PageRow {
  const sorted = runs.toSorted((a, b) => a.start - b.start);
  const printed = sorted.filter((run) => visible(run) > 0);
  const characters = new Map<number, number>();
  for (const run of printed) {
    characters.set(run.size, (characters.get(run.size) ?? 0) + visible(run));
  }
  const [size = 0] = [...characters].reduce(
    (most, each) => (each[1] > most[1] ? each : most),
    [0, 0],
  );
  const main = printed.find((run) => run.size === size);
  return {
    baseline: main?.baseline ?? 0,
    end: Math.max(...printed.map((run) => run.start + run.width)),
    isBold: printed.every((run) => styles.get(run.font)?.isBold),
    isMono: printed.every((run) => styles.get(run.font)?.isMono),
    runs: sorted,
    size,
    start: printed[0]?.start ?? 0,
  };
}

/** A longer text is no mark when it stands under the letters of a row, and not in a gap between them. */
const LONGEST_MARK = 3;

/** Whether some text of a small row stands under the text of another, as a footer does that the last line of a page nearly touches. */
function isBeneath(small: PageRow, row: PageRow): boolean {
  const printed = row.runs.filter((run) => visible(run) > 0);
  return small.runs.some((run) => {
    if (visible(run) <= LONGEST_MARK) return false;
    const end = run.start + run.width;
    const covered = printed.reduce(
      (sum, { start, width }) =>
        sum + Math.max(0, Math.min(end, start + width) - Math.max(run.start, start)),
      0,
    );
    return covered > run.width / 2;
  });
}

/** Whether a row is an exponent or a mark that stands a little above or below another row. */
function belongsTo(small: PageRow, row: PageRow): boolean {
  return (
    small.size < row.size * SMALL &&
    Math.abs(small.baseline - row.baseline) <= row.size * NEAR_ROW &&
    small.start > row.start - row.size * 3 &&
    small.end < row.end + row.size * 3 &&
    !isBeneath(small, row)
  );
}

/** Puts pieces of text into rows, from the top to the bottom. */
export function rowsOf(runs: readonly TextRun[], styles: FontStyles): PageRow[] {
  const groups: TextRun[][] = [];
  let last: TextRun | undefined;
  for (const run of runs.toSorted((a, b) => b.baseline - a.baseline)) {
    if (last && last.baseline - run.baseline <= Math.max(last.size, run.size) * SAME_ROW) {
      groups.at(-1)?.push(run);
    } else {
      groups.push([run]);
      last = run;
    }
  }
  const rows = groups
    .filter((group) => group.some((run) => visible(run) > 0))
    .map((group) => toRow(group, styles));
  /** The row that each mark goes into. It can be a mark itself, as in 2 to the power of 2 to the power of n. */
  const owners = new Map<PageRow, PageRow>();
  for (const [i, row] of rows.entries()) {
    const [owner] = [rows[i - 1], rows[i + 1]]
      .filter((each): each is PageRow => each !== undefined && belongsTo(row, each))
      .toSorted(
        (a, b) => Math.abs(a.baseline - row.baseline) - Math.abs(b.baseline - row.baseline),
      );
    if (owner) owners.set(row, owner);
  }
  const marks = new Map<PageRow, PageRow[]>();
  for (const [mark, first] of owners) {
    let owner = first;
    // Each is larger than the one before, so this ends.
    for (let next = owners.get(owner); next; next = owners.get(owner)) owner = next;
    marks.set(owner, [...(marks.get(owner) ?? []), mark]);
  }
  const kept = rows.filter((row) => !owners.has(row));
  return kept.map((row) => {
    const own = marks.get(row);
    return own ? toRow([...row.runs, ...own.flatMap((mark) => mark.runs)], styles) : row;
  });
}

/** The row as one line of text. */
export function lineOf({ runs, size }: PageRow): TextLine {
  const [first, ...others] = linesOf(runs, size);
  if (first === undefined) return { baseline: 0, end: 0, size, start: 0, text: '' };
  // An index far from its letter can stand on a line of its own.
  if (others.length === 0) return first;
  const lines = [first, ...others];
  return {
    ...first,
    end: Math.max(...lines.map(({ end }) => end)),
    text: lines.map(({ text }) => text).join(' '),
  };
}

/** The pieces of a row that stand apart by more than one and a half letters, as cells do. */
export function piecesOf({ runs, size }: PageRow): TextRun[][] {
  const pieces: TextRun[][] = [];
  let end = Number.NEGATIVE_INFINITY;
  for (const run of runs) {
    // A gap can come as a space of its width.
    if (visible(run) === 0) continue;
    if (run.start - end > size * 1.5) pieces.push([]);
    pieces.at(-1)?.push(run);
    end = Math.max(end, run.start + run.width);
  }
  return pieces;
}

/** Headers stand within an inch of the page's upper edge, and footers within an inch and a quarter of the lower one. */
const TOP_MARGIN = 72;
const BOTTOM_MARGIN = 90;
/** How far apart in height the same header can be on two pages, in points. */
const SAME_HEIGHT = 3;
/** A header stands on at least this part of the pages, since a new chapter can have a new one, and on three. */
const LEAST_PART = 0.05;
const LEAST_PAGES = 3;
/** Outside the margins, a row that is no running text is one on at least this part of the pages. */
const LEAST_OUTSIDE = 0.5;
/** Where at least this part of the pages has a header, any other text at its height is one, too, such as the title of a short chapter. */
const SAME_PLACE = 0.5;

/** A header's text without what changes from page to page. */
const pattern = (text: string) => text.replace(/\s+/g, '').replace(/\d+|^[ivxl]+$/gi, '#');

/** The texts that can show a row to be a header: the whole of it, and its first piece when others stand apart from that, such as the title of the page's section. */
function patternsOf(row: PageRow): string[] {
  const whole = pattern(lineOf(row).text);
  const [first = []] = piecesOf(row);
  const opening = pattern(first.map(({ text }) => text).join(''));
  return opening.length < 6 || opening === whole ? [whole] : [whole, opening];
}

/** Two pieces of a header stand at one height, but for this many points. */
const ONE_HEIGHT = 1;

/** The last line of a page that has run into its footer: what stands a little higher than the footer's first piece. */
function besideFurniture(row: PageRow): PageRow[] {
  const [[first] = []] = piecesOf(row);
  const { baseline = row.baseline } = first ?? {};
  const own = row.runs.filter((run) => Math.abs(run.baseline - baseline) > ONE_HEIGHT);
  if (own.every((run) => visible(run) <= LONGEST_MARK)) return [];
  const { isBold, isMono } = row;
  return [{ ...row, ...toRow(own, new Map()), isBold, isMono }];
}

/** Leaves out the rows that many pages have at one height of their upper or lower margin, whatever their numbers. A page can have a wider margin than most. */
export function withoutFurniture(pages: readonly PageRows[]): PageRows[] {
  /** How often each text stands at each height. */
  const uses = new Map<string, number>();
  const placeOf = (row: PageRow) => Math.round(row.baseline / SAME_HEIGHT);
  const inMargin = ({ edges }: PageRows, { baseline }: PageRow) =>
    baseline > edges.top - TOP_MARGIN || baseline < edges.bottom + BOTTOM_MARGIN;
  for (const page of pages) {
    for (const row of page.rows) {
      if (!inMargin(page, row) && !row.isDrawn) continue;
      for (const text of patternsOf(row)) {
        const key = `${placeOf(row)} ${text}`;
        uses.set(key, (uses.get(key) ?? 0) + 1);
      }
    }
  }
  const usesOf = (row: PageRow) => {
    const place = placeOf(row);
    const counts = patternsOf(row).map((text) =>
      [place - 1, place, place + 1].reduce(
        (total, near) => total + (uses.get(`${near} ${text}`) ?? 0),
        0,
      ),
    );
    return Math.max(...counts);
  };
  const isRepeated = (page: PageRows, row: PageRow) => {
    if (!inMargin(page, row) && !row.isDrawn) return false;
    const part = inMargin(page, row) ? LEAST_PART : LEAST_OUTSIDE;
    return usesOf(row) >= Math.max(LEAST_PAGES, pages.length * part);
  };
  const repeated = new Set(
    pages.flatMap((page) => page.rows.filter((row) => isRepeated(page, row))),
  );
  /** On how many pages a header stands at each height. */
  const places = new Map<number, number>();
  for (const { rows } of pages) {
    for (const place of new Set(rows.filter((row) => repeated.has(row)).map(placeOf))) {
      places.set(place, (places.get(place) ?? 0) + 1);
    }
  }
  const isInPlace = (row: PageRow) =>
    (places.get(placeOf(row)) ?? 0) >= Math.max(LEAST_PAGES, pages.length * SAME_PLACE);
  return pages.map((page) => ({
    ...page,
    rows: page.rows.flatMap((row) =>
      repeated.has(row) || (inMargin(page, row) && isInPlace(row))
        ? besideFurniture(row).filter((rest) => !isRepeated(page, rest))
        : [row],
    ),
  }));
}
