/**
 * @fileoverview Joins the blocks that a page break, a footnote, or a tag cuts in two. A sentence that is left in two pieces can still be read, and two that are joined wrongly can't, so every rule asks for proof from both sides.
 * @module src/services/sources/shared/pdf/join-blocks
 */

import { FUNCTION_WORDS } from '../../../../domain/text.js';
import { readMark } from './list-marks.js';
import type { PageBlock, TableBlock, TextBlock } from './page-block.js';
import type { TextLine } from './text-lines.js';

/** A block that ends like this is finished. */
const FINISHED = /[.:;?!)\]”"’]\s*$/;

/** Words that no sentence ends with. "; and" at the end of an item is another matter: the next item comes after it. */
const UNENDED =
  /(?<![;,:]\s)\b(?:an?|and|Appendices|Appendix|are|as|at|be|between|by|for|from|in|into|is|of|on|or|Sections?|than|that|the|to|under|using|with)\s*$/;
/** What a page can begin with before the running text goes on. */
const CAPTION = /^\s*(?:Algorithm|Exhibit|Figure|Table)\s+[\dA-Z]/;

const isText = (block: PageBlock | undefined): block is TextBlock =>
  block?.kind === 'paragraph' || block?.kind === 'list_item';

/** Lines that begin this close to each other, in points, are in one column. */
const SAME_COLUMN = 3;
/** A line of running text that ends before this part of the page's right edge is the last of its paragraph. */
const FULL_LINE = 0.8;

const later = (ends: Map<number, number>, key: number, end: number) =>
  ends.set(key, Math.max(ends.get(key) ?? 0, end));

/** How far the running text of each page goes to the right. */
export class LineEnds {
  readonly #ofPage = new Map<number, number>();
  /** For each page, by the baseline in whole points. */
  readonly #ofLine = new Map<number, Map<number, number>>();

  /** `blocks` are those of the whole document, before any are joined. */
  constructor(blocks: readonly PageBlock[]) {
    for (const block of blocks) {
      if (!isText(block)) continue;
      const lines = this.#ofLine.get(block.page) ?? new Map<number, number>();
      this.#ofLine.set(block.page, lines);
      for (const { baseline, end } of block.lines) {
        later(this.#ofPage, block.page, end);
        later(lines, Math.round(baseline), end);
      }
    }
  }

  /** Whether a line goes on to the right edge of the text, so that its paragraph can go on below. */
  isFull({ end }: TextLine, page: number): boolean {
    return end >= (this.#ofPage.get(page) ?? 0) * FULL_LINE;
  }

  /** Whether another block holds more text to the right on the same line. */
  isCut({ baseline, end, size }: TextLine, page: number): boolean {
    const lines = this.#ofLine.get(page);
    const at = Math.round(baseline);
    return [at - 1, at, at + 1].some((near) => (lines?.get(near) ?? 0) > end + size);
  }
}

/** Whether the second block goes on with a sentence that the first one leaves open. */
function goesOn(first: TextBlock, second: TextBlock, ends: LineEnds): boolean {
  const last = first.lines.at(-1);
  const next = second.lines[0];
  if (last === undefined || next === undefined) return false;
  if (FINISHED.test(last.text) || Math.abs(last.size - next.size) > 0.5) return false;
  if (readMark(next) !== undefined) return false;
  const isOnSamePage = second.page === first.lastPage;
  const drop = last.baseline - next.baseline;
  if (isOnSamePage && Math.abs(drop) <= next.size * 0.6) {
    const isBeside = Math.abs(next.start - last.end) <= next.size * 2;
    return second.kind !== 'list_item' && isBeside && /^\s*[\p{Ll}([]/u.test(next.text);
  }

  // A formula on a line of its own can begin with a lowercase letter, too, but it is short and stands apart from the column of the text.
  const isRunning =
    Math.abs(next.start - last.start) <= SAME_COLUMN || ends.isFull(next, second.page);
  const isOpen = ends.isFull(last, first.lastPage) && !ends.isCut(last, first.lastPage);
  // A long line without spaces is data, not a sentence.
  if (!isRunning || !isOpen || !/\S\s+\S+\s+\S/.test(last.text)) return false;
  if (isOnSamePage) {
    const isNextLine = drop > 0 && drop < next.size * 1.6;
    return second.kind !== 'list_item' && isNextLine && /^\s*\p{Ll}/u.test(next.text);
  }
  // Where no item of a list has a mark, a new page can begin with a new item.
  const isNewItem = second.kind === 'list_item' && !(second.isUnmarked && !first.isUnmarked);
  if (second.page !== first.lastPage + 1 || isNewItem) return false;
  // A number by itself is the page's own.
  if (/^\s*(?:\p{Ll}|\d(?!\d*\s*$)|[(“])/u.test(next.text)) return true;
  // `A.3.1` is one word: its letter is no article.
  const [word = ''] = /^\s*\p{Lu}(?:[\p{L}\p{N}]|\.\d)*/u.exec(next.text) ?? [];
  return (
    UNENDED.test(last.text.slice(-24)) &&
    word !== '' &&
    !FUNCTION_WORDS.has(word.trim().toLowerCase()) &&
    !CAPTION.test(next.text)
  );
}

/** Whether both are parts of one table. Every page it touches gives its whole number of rows. */
const isSameTable = (first: TableBlock, second: TableBlock): boolean =>
  second.page === first.lastPage + 1 &&
  second.rowsInTree === first.rowsInTree &&
  first.rowsInTree > 1 &&
  (first.rows.at(-1)?.index ?? 0) <= (second.rows[0]?.index ?? 0);

/** Whether a program goes on at the top of the next page. */
const isSameCode = (first: PageBlock, second: PageBlock): boolean =>
  first.kind === 'code' && second.kind === 'code' && second.page === first.lastPage + 1;

/** Adds the lines of a block that goes on with another. */
function addLines(block: TextBlock, { ids, lastPage, lines }: TextBlock): void {
  block.lines.push(...lines);
  block.lastPage = lastPage;
  if (ids) block.ids = [...(block.ids ?? []), ...ids];
}

/** Adds the rows of the next page. The row that the page break divides is one row again. */
function addRows(table: TableBlock, { ids, page, lastPage, rows, spans }: TableBlock): void {
  const last = table.rows.at(-1);
  const [first] = rows;
  const isDivided = last !== undefined && first !== undefined && last.index === first.index;
  if (isDivided) {
    table.rows[table.rows.length - 1] = {
      ...last,
      cells: Array.from({ length: Math.max(last.cells.length, first.cells.length) }, (_, i) => [
        ...(last.cells[i] ?? []),
        ...(first.cells[i] ?? []),
      ]),
    };
  }
  for (const row of isDivided ? rows.slice(1) : rows) table.rows.push({ page, ...row });
  table.lastPage = lastPage;
  if (ids) table.ids = [...(table.ids ?? []), ...ids];
  if (spans && !table.spans) table.spans = spans;
}

/**
 * Joins the blocks of one section. Footnotes and drawings between two pieces come after the joined block.
 */
export function joinBlocks(blocks: readonly PageBlock[], ends: LineEnds): PageBlock[] {
  const joined: PageBlock[] = [];
  /** The last block of running text, and the last footnote. */
  let open: PageBlock | undefined;
  let note: TextBlock | undefined;
  for (const block of blocks) {
    if (block.kind === 'note' && note && !block.marker && goesOn(note, block, ends)) {
      addLines(note, block);
      continue;
    }
    if (block.kind === 'table' && open?.kind === 'table' && isSameTable(open, block)) {
      addRows(open, block);
      continue;
    }
    if (block.kind !== 'table' && open && open.kind !== 'table') {
      const isRest = isText(block) && isText(open) && goesOn(open, block, ends);
      if (isRest || block.isTail || isSameCode(open, block)) {
        addLines(open, block);
        continue;
      }
    }
    const own: PageBlock =
      block.kind === 'table'
        ? { ...block, rows: [...block.rows] }
        : { ...block, lines: [...block.lines] };
    joined.push(own);
    if (own.kind === 'note') note = own;
    else if (own.kind !== 'figure') open = own;
  }
  return joined;
}
