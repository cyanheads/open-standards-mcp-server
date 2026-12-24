/**
 * @fileoverview Turns the pieces of text that a PDF page draws into lines, and lines into running text. Which piece stands on which line, where a space belongs, and what is raised come from positions and sizes alone.
 * @module src/services/sources/shared/pdf/text-lines
 */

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

/** The size that most characters have. */
function mainSize(runs: readonly TextRun[]): number {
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

const FOOTNOTE_MARK = /^\d{1,3}(?:\s*,\s*\d{1,3})*$/;

/** The text of pieces that stand on one line. */
function writeLine(
  runs: readonly TextRun[],
  baseline: number,
  size: number,
): Pick<TextLine, 'raised' | 'text'> {
  const raised: RaisedNumber[] = [];
  let text = '';
  let pending = '';
  let end: number | undefined;
  const settle = () => {
    if (pending === '') return;
    // An exponent can stand after a thin space, and after a letter that couldn't be read: "k -1" is k^(-1).
    const base = text.trimEnd();
    const power = superscript(base.slice(-2).replace(UNREADABLE, 'x'), pending);
    const isPower = power.startsWith('^');
    if (isPower) text = base;
    const start = text.length;
    text += isPower ? power + (/\s$/.test(pending) ? ' ' : '') : pending;
    const number = pending.trim();
    // The space after a footnote's mark is the sentence's.
    if (FOOTNOTE_MARK.test(number)) raised.push({ start, end: text.trimEnd().length, number });
    pending = '';
  };
  for (const run of runs) {
    const before = pending || text;
    const hasGap = end !== undefined && run.start - end > size * SPACE;
    const space = hasGap && !/\s$/.test(before) && !/^\s/.test(run.text) ? ' ' : '';
    const isRaised =
      run.size < size * SMALL &&
      run.baseline - baseline > size * RAISED &&
      (text !== '' || FOOTNOTE_MARK.test(run.text.trim()));
    if (isRaised && /\S/.test(run.text)) pending += (pending === '' ? '' : space) + run.text;
    else {
      settle();
      text += space + run.text;
    }
    end = run.start + run.width;
  }
  settle();
  return { text, ...(raised.length > 0 && { raised }) };
}

/**
 * The lines of one block, in the order the page draws them. Text that stands above or below the line before it starts a new one, unless it is small enough to be an index or an exponent.
 *
 * `size` is that of the text around it, for a block too short to show its own.
 */
export function linesOf(runs: readonly TextRun[], size = mainSize(runs)): TextLine[] {
  const lines: TextLine[] = [];
  let open: TextRun[] = [];
  let baseline = 0;
  let end = 0;
  /** The baseline is that of text in the main size. */
  let isSettled = false;
  const close = (next?: TextRun) => {
    const [first] = open;
    if (first !== undefined) {
      const { text, ...written } = writeLine(open, baseline, size);
      const number = text.trim();
      // A file can draw the mark of a footnote after the whole line it stands in.
      const isMark =
        lines.length > 0 &&
        FOOTNOTE_MARK.test(number) &&
        open.every((run) => run.size < size * SMALL || !/\S/.test(run.text));
      const raised = isMark ? [{ start: 0, end: text.length, number }] : written.raised;
      const last = open.findLast((run) => /\S/.test(run.text));
      const tight = next?.isAddress === true && last?.isAddress === true;
      lines.push({
        baseline,
        end,
        size,
        start: first.start,
        text,
        ...(raised && { raised }),
        ...(tight && { tight }),
      });
    }
    open = [];
  };
  for (const run of runs) {
    if (!/\S/.test(run.text)) {
      if (open.length > 0) open.push(run);
      continue;
    }
    const isSmall = run.size < size * SMALL;
    const isOnLine =
      open.length > 0 &&
      Math.abs(run.baseline - baseline) <= size * SAME_LINE &&
      (isSmall || run.start >= end - size * 4);
    if (!isOnLine) {
      close(run);
      baseline = run.baseline;
      end = run.start;
      isSettled = !isSmall;
    } else if (!isSettled && !isSmall) {
      baseline = run.baseline;
      isSettled = true;
    }
    open.push(run);
    end = Math.max(end, run.start + run.width);
  }
  close();
  return lines;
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
    const next = text.replace(/\s+/g, ' ').trim();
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
