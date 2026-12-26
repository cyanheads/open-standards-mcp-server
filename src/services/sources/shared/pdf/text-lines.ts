/**
 * @fileoverview Turns the pieces of text that a PDF page draws into lines, and lines into running text. Which piece stands on which line, where a space belongs, and what is raised come from positions and sizes alone.
 * @module src/services/sources/shared/pdf/text-lines
 */

import { oneLine } from '../one-line.js';
import { superscript } from '../superscript.js';

/** One piece of text as the page draws it. Lengths are in points. */
export interface TextRun {
  /** Position across the direction of writing. It falls from line to line. */
  baseline: number;
  /** PDF.js's own name for the font, which means nothing outside its document. */
  font: string;
  /** Part of a link whose text is a web address. */
  isAddress?: boolean;
  /** It runs up or down the page, or at an angle, so its baseline is no height on the page. */
  isTurned?: boolean;
  size: number;
  /** Position along the direction of writing. */
  start: number;
  text: string;
  width: number;
}

/** A raised number in a line, which can be the mark of a footnote. */
export interface RaisedNumber {
  /** Offsets into the line's text, with any `^` that was added. */
  end: number;
  number: string;
  start: number;
}

/** One printed line of a block. */
export interface TextLine {
  baseline: number;
  end: number;
  raised?: RaisedNumber[];
  size: number;
  start: number;
  text: string;
  /** The line break after it is inside a web address, so no space stands there. */
  tight?: boolean;
}

/** What `getTextContent()` gives for a piece of text. */
export interface TextItem {
  fontName: string;
  str: string;
  /** `[a, b, c, d, x, y]`. */
  transform: readonly number[];
  width: number;
}

/** Characters that no font shows: a file that holds one could not say which character it drew. */
const CONTROL = new RegExp(
  `[${String.fromCodePoint(1)}-${String.fromCodePoint(8)}${String.fromCodePoint(0x0e)}-${String.fromCodePoint(0x1f)}${String.fromCodePoint(0x7f)}-${String.fromCodePoint(0x9f)}]`,
  'g',
);
const NUL = String.fromCodePoint(0);
/** U+FFFD, for a character that can't be read. */
const UNREADABLE = String.fromCodePoint(0xfffd);

/** Reads one piece of text. Text that runs up or down the page gets the coordinates of its own direction, so that its lines are found like any others. */
export function readRun({ fontName, str, transform, width }: TextItem): TextRun {
  const [a = 0, b = 0, c = 0, d = 0, x = 0, y = 0] = transform;
  const length = Math.hypot(a, b) || 1;
  const [cos, sin] = [a / length, b / length];
  return {
    baseline: y * cos - x * sin,
    font: fontName,
    ...(Math.abs(sin) > 0.01 && { isTurned: true }),
    size: Math.hypot(c, d),
    start: x * cos + y * sin,
    text: str.replaceAll(NUL, '').replace(CONTROL, UNREADABLE),
    width,
  };
}

const visible = (text: string) => text.replace(/\s+/g, '').length;

/** The size that most characters have, to a tenth of a point. */
export function mainSize(runs: readonly TextRun[]): number {
  const characters = new Map<number, number>();
  for (const { size, text } of runs) {
    const rounded = Math.round(size * 10) / 10;
    characters.set(rounded, (characters.get(rounded) ?? 0) + visible(text));
  }
  let [main, most] = [0, 0];
  for (const [size, count] of characters) if (count > most) [main, most] = [size, count];
  return main;
}

/** Text this much smaller than the text around it is an index, an exponent, or a mark. */
const SMALL = 0.85;
/** How far above the baseline a small text stands to be raised, in parts of the main size. */
const RAISED = 0.15;
/** How far a piece of text can stand from a baseline and still be on its line. */
const SAME_LINE = 0.6;
/** A gap as wide as this between two pieces of text is a space. The narrowest space of the fonts seen is a fifth of the size. */
const SPACE = 0.18;

/** How far apart the baselines of two parts of a line can be. */
const SAME_BASELINE = 0.1;
/** How far a piece of text goes back to the left when it is out of order, and how far two pieces of a line can lie over each other. */
const BACK = 0.5;

const FOOTNOTE_MARK = /^\d{1,3}(?:\s*,\s*\d{1,3})*$/;

/** A text that grows piece by piece. No step looks at more of it than its end. */
class GrowingText {
  length = 0;
  readonly #pieces: string[] = [];

  add(piece: string): void {
    if (piece === '') return;
    this.#pieces.push(piece);
    this.length += piece.length;
  }

  /** Its last two characters, without the white space after them. */
  lastTwo(): string {
    let end = '';
    for (let i = this.#pieces.length - 1; i >= 0 && end.length < 2; i--) {
      end = (this.#pieces[i] + end).trimEnd();
    }
    return end.slice(-2);
  }

  /** Takes off the white space at its end. */
  trimEnd(): void {
    for (let last = this.#pieces.pop(); last !== undefined; last = this.#pieces.pop()) {
      this.length -= last.length;
      const kept = last.trimEnd();
      if (kept === '') continue;
      this.add(kept);
      return;
    }
  }

  toString(): string {
    return this.#pieces.join('');
  }
}

/** The text of pieces that stand on one line. */
function writeLine(
  runs: readonly TextRun[],
  baseline: number,
  size: number,
): Pick<TextLine, 'raised' | 'text'> {
  const raised: RaisedNumber[] = [];
  const text = new GrowingText();
  let pending = '';
  let end: number | undefined;
  /** The last character written. */
  let last = '';
  const settle = () => {
    if (pending === '') return;
    // An exponent can stand after a thin space, and after a letter that couldn't be read: "k -1" is k^(-1).
    const power = superscript(text.lastTwo().replace(UNREADABLE, 'x'), pending);
    const isPower = power.startsWith('^');
    if (isPower) text.trimEnd();
    const start = text.length;
    const written = isPower ? power : pending;
    text.add(isPower && /\s$/.test(pending) ? `${power} ` : written);
    const number = pending.trim();
    // The space after a footnote's mark is the sentence's.
    if (FOOTNOTE_MARK.test(number)) {
      raised.push({ start, end: start + written.trimEnd().length, number });
    }
    pending = '';
  };
  for (const run of runs) {
    const hasGap = end !== undefined && run.start - end > size * SPACE;
    const space = hasGap && !/\s/.test(last) && !/^\s/.test(run.text) ? ' ' : '';
    const isRaised =
      run.size < size * SMALL &&
      run.baseline - baseline > size * RAISED &&
      (text.length > 0 || FOOTNOTE_MARK.test(run.text.trim()));
    if (isRaised && /\S/.test(run.text)) pending += (pending === '' ? '' : space) + run.text;
    else {
      settle();
      text.add(space + run.text);
    }
    last = run.text.at(-1) ?? last;
    end = run.start + run.width;
  }
  settle();
  return { text: text.toString(), ...(raised.length > 0 && { raised }) };
}

/** The pieces of text that stand on one line. */
interface Row {
  baseline: number;
  /** The baseline is that of text in the main size. */
  isSettled: boolean;
  runs: TextRun[];
}

/** Rows in the order they are drawn. A piece that stands above or below the row before it, or goes back to the left, starts a new one, unless it is small enough to be an index or an exponent. */
function rowsOf(runs: readonly TextRun[], size: number): Row[] {
  const rows: Row[] = [];
  let end = 0;
  for (const run of runs) {
    let row = rows.at(-1);
    if (!/\S/.test(run.text)) {
      row?.runs.push(run);
      continue;
    }
    const isSmall = run.size < size * SMALL;
    const isOnRow =
      row !== undefined &&
      Math.abs(run.baseline - row.baseline) <= size * SAME_LINE &&
      (isSmall || run.start >= end - size * 4);
    if (row === undefined || !isOnRow) {
      row = { baseline: run.baseline, isSettled: !isSmall, runs: [] };
      rows.push(row);
      end = run.start;
    } else if (!row.isSettled && !isSmall) {
      row.baseline = run.baseline;
      row.isSettled = true;
    }
    row.runs.push(run);
    end = Math.max(end, run.start + run.width);
  }
  return rows;
}

const isVisible = ({ text }: TextRun) => /\S/.test(text);

/** How far to the right pieces of text go. Without a piece, no gap after them is narrow enough. */
const endOf = (runs: readonly TextRun[]) =>
  runs.reduce((end, run) => Math.max(end, run.start + run.width), -Infinity);

/** Whether a line is drawn out of order. A formula can be drawn sign by sign, all brackets first, with one blank as wide as the whole of it. */
function isScrambled(runs: readonly TextRun[], size: number): boolean {
  return runs
    .filter(isVisible)
    .some((run, i, all) => run.start < (all[i - 1]?.start ?? -Infinity) - size * BACK);
}

/** The pieces of a line from left to right, with the blanks that stand in a gap. Undefined when that is no order of them, since some lie over others. */
function leftToRight(runs: readonly TextRun[], size: number): TextRun[] | undefined {
  const blanks = runs
    .filter((run) => !isVisible(run) && run.width <= size)
    .sort((a, b) => a.start - b.start);
  let next = 0;
  const sorted: TextRun[] = [];
  let end = -Infinity;
  for (const run of runs.filter(isVisible).sort((a, b) => a.start - b.start)) {
    const isSmall = run.size < size * SMALL;
    if (!isSmall && run.start < end - size * BACK) return undefined;
    const last = sorted.at(-1);
    const gap = last && run.start - last.start - last.width;
    while (last && (blanks[next]?.start ?? Infinity) <= last.start) next++;
    const blank = blanks[next];
    const isBetween = blank !== undefined && blank.start < run.start;
    if (isBetween && gap !== undefined && gap > size * SAME_BASELINE) sorted.push(blank);
    sorted.push(run);
    if (!isSmall) end = run.start + run.width;
  }
  return sorted;
}

/** Whether a small number is all there is in a row. */
const isLoneMark = ({ isSettled, runs }: Pick<Row, 'isSettled' | 'runs'>): boolean =>
  !isSettled &&
  FOOTNOTE_MARK.test(
    runs
      .map(({ text }) => text)
      .join('')
      .trim(),
  );

/** Whether two whole words of two rows touch: labels in two boxes of a drawing, and not one line. */
function doWordsTouch(runs: readonly TextRun[], a: Row, size: number): boolean {
  return runs.some((run, i) => {
    const next = runs[i + 1];
    return (
      next !== undefined &&
      a.runs.includes(run) !== a.runs.includes(next) &&
      /\p{L}{3}$/u.test(run.text) &&
      /^\p{L}{3}/u.test(next.text) &&
      next.start - run.start - run.width <= size * SPACE
    );
  });
}

/** Pieces of a line that is put in order. A line has fewer letters. */
const MOST_PIECES = 300;

/** Joins two rows that are one line, of which the file draws a later part first. */
function joinRows(a: Row, b: Row, size: number): Row | undefined {
  const reach = a.isSettled === b.isSettled ? SAME_BASELINE : SAME_LINE;
  if (Math.abs(a.baseline - b.baseline) > size * reach) return undefined;
  if (a.runs.length + b.runs.length > MOST_PIECES) return undefined;
  // The mark of a footnote stays apart, which is what shows it to be one.
  if (isLoneMark(a)) return undefined;
  const runs = [...a.runs, ...b.runs];
  const sorted = leftToRight(runs, size);
  if (sorted === undefined || doWordsTouch(sorted, a, size)) return undefined;
  const { baseline } = a.isSettled ? a : b;
  return { baseline, isSettled: a.isSettled || b.isSettled, runs };
}

/** Whether a row fills a gap in another one, so that it is a part of it, and neither a line of a second column nor a label of a drawing. */
function fillsGap(row: Row, other: Row, size: number): boolean {
  // Small signs over each other belong to several lines, as in the formulas of FIPS 180-4, page 30.
  if (!row.isSettled || !other.isSettled) return false;
  if (Math.abs(row.baseline - other.baseline) > size * SAME_BASELINE) return false;
  if (row.runs.length + other.runs.length > MOST_PIECES) return false;
  const pieces = row.runs.filter(isVisible);
  const start = Math.min(...pieces.map((run) => run.start));
  const around = other.runs.filter(isVisible);
  const before = around.filter((run) => run.start < start);
  const after = around.filter((run) => run.start > start).map((run) => run.start);
  return Math.min(...after) - endOf(before) <= endOf(pieces) - start + size * 2;
}

/** Lines that a sign can be drawn after, and still belong to the first of them. */
const MOST_LATE = 40;

/** The rows of a text, each of them whole. */
function wholeRows(runs: readonly TextRun[], size: number): Row[] {
  const rows: Row[] = [];
  for (const row of rowsOf(runs, size)) {
    let at = rows.length - 1;
    const last = rows[at];
    let joined = last && joinRows(last, row, size);
    const first = Math.max(0, rows.length - MOST_LATE);
    while (joined === undefined && --at >= first) {
      const other = rows[at];
      if (other && fillsGap(row, other, size)) joined = joinRows(other, row, size);
    }
    if (joined) rows[at] = joined;
    else rows.push(row);
  }
  return rows;
}

/**
 * Puts text that has no place of its own into the lines it stands on: the file of FIPS 180-4 has "Ch(x, y, z)" in no tag, and "= (4.2)" of the same line in one.
 *
 * `size` is that of the page's text.
 *
 * @param texts The texts that have a place. Pieces are added to them.
 * @returns What stands on no line of theirs.
 */
export function placeOnLines(
  loose: readonly TextRun[],
  texts: Iterable<TextRun[]>,
  size: number,
): TextRun[] {
  const rows = wholeRows(loose, size);
  const placed = new Set<Row>();
  for (const text of texts) {
    for (const row of rows) {
      if (placed.has(row)) continue;
      const at = text.findLastIndex(
        (run) =>
          /\S/.test(run.text) && Math.abs(run.baseline - row.baseline) <= size * SAME_BASELINE,
      );
      const line = text.filter(({ baseline }) => baseline === text[at]?.baseline);
      if (at === -1 || leftToRight([...line, ...row.runs], size) === undefined) continue;
      text.splice(at + 1, 0, ...row.runs);
      placed.add(row);
    }
  }
  return rows.flatMap((row) => (placed.has(row) ? [] : row.runs));
}

/**
 * The lines of one block, in the order the page draws them, each from left to right.
 *
 * `size` is that of the text around it, for a block too short to show its own.
 */
export function linesOf(runs: readonly TextRun[], size = mainSize(runs)): TextLine[] {
  const rows = wholeRows(runs, size);
  return rows.flatMap(({ baseline, isSettled, runs: drawn }, i): TextLine[] => {
    const inOrder = (isScrambled(drawn, size) && leftToRight(drawn, size)) || drawn;
    const [first] = inOrder;
    if (first === undefined) return [];
    const { text, ...written } = writeLine(inOrder, baseline, size);
    // A file can draw the mark of a footnote after the whole line it stands in.
    const isMark = i > 0 && isLoneMark({ isSettled, runs: drawn });
    const raised = isMark ? [{ start: 0, end: text.length, number: text.trim() }] : written.raised;
    const visible = inOrder.filter(isVisible);
    const last = visible.at(-1);
    const next = rows[i + 1]?.runs[0];
    const tight = next?.isAddress === true && last?.isAddress === true;
    return [
      {
        baseline,
        end: endOf(visible),
        size,
        start: first.start,
        text,
        ...(raised && { raised }),
        ...(tight && { tight }),
      },
    ];
  });
}

/** Whether a document writes a word that a line's end divides with its hyphen or without. */
export interface HyphenRule {
  /** `division` of `sub-` and `division`: true for `subdivision`. */
  isDivided(before: string, after: string): boolean;
}

const LAST_WORD = /(\p{L}+(?:-\p{L}+)*)-$/u;
/** `core` of `core-2.0-os` and `services` of `services@lists` are no words, but parts of a name that keeps its hyphens. */
const FIRST_WORD = /^(\p{L}+(?:-\p{L}+)*)(?![\p{L}\p{N}@]|-\p{N})/u;
const CAPITALS = /^\p{Lu}{2,}$/u;
/** Set by a typesetting program where it divided a word. */
const SOFT_HYPHEN = String.fromCodePoint(0xad);

/** The word that a line's end divides, in two parts. */
export function dividedWord(
  line: string,
  next: string,
): readonly [before: string, after: string] | undefined {
  const before = LAST_WORD.exec(line.trimEnd().slice(-60))?.[1];
  const after = FIRST_WORD.exec(next.trimStart().slice(0, 60))?.[1];
  if (before === undefined || after === undefined) return undefined;
  // A capital begins a name, unless the whole word is in capitals.
  const isName = /^\p{Lu}/u.test(after) && !(CAPITALS.test(before) && CAPITALS.test(after));
  return isName ? undefined : [before, after];
}

/**
 * Joins lines into running text, with one space for any run of white space.
 *
 * A hyphen at a line's end stays, unless it is a soft one or `hyphens` says that the word has none. The space stays in "security- or privacy-related".
 */
export function joinLines(
  lines: readonly Pick<TextLine, 'text' | 'tight'>[],
  hyphens: HyphenRule,
): string {
  const pieces: string[] = [];
  let isTight = false;
  for (const { text, tight = false } of lines) {
    const next = oneLine(text);
    if (next === '') continue;
    const last = pieces.pop();
    if (last !== undefined) {
      const divided = dividedWord(last, next);
      if (last.endsWith(SOFT_HYPHEN) || (divided && hyphens.isDivided(...divided))) {
        pieces.push(last.slice(0, -1));
      } else {
        const isJoined =
          isTight ||
          (/[\p{L}\p{N}][-–—]$/u.test(last.slice(-3)) &&
            /^[\p{L}\p{N}]/u.test(next) &&
            !/^(?:and|or|nor|to)\s/.test(next));
        pieces.push(last, isJoined ? '' : ' ');
      }
    }
    pieces.push(next);
    isTight = tight;
  }
  return pieces.join('').replaceAll(SOFT_HYPHEN, '');
}
