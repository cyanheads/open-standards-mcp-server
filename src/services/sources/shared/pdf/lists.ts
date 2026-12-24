/**
 * @fileoverview Says how deep each item of a list is, and which paragraphs are items or belong to one. A file's own tags put steps in paragraphs and body text in lists, so numbers that follow each other and the places of the marks decide.
 * @module src/services/sources/shared/pdf/lists
 */

import { beginsItem, readMark, readOrdinal } from './list-marks.js';
import type { PageBlock, TextBlock } from './page-block.js';

/** Two marks this close, in points, are at one level. */
const SAME_LEVEL = 6;
/** Text this close to the text of an item is in its column. */
const SAME_COLUMN = 3;

/** Numbers that have followed each other so far, one list of them. */
interface Sequence {
  last: number;
  members: number[];
  start: number;
}

/** Finds numbers that follow each other at one place on the page. One number alone proves nothing. */
class Steps {
  /** The places of the numbers that are steps. */
  readonly found = new Set<number>();
  readonly #open = new Map<string, Sequence>();

  /** `begins` says that a list can begin with this number, whatever it is. */
  add(at: number, number: string, start: number, begins = false): void {
    for (const { style, value } of readOrdinal(number)) {
      const sequence = this.#open.get(style);
      const isNext = sequence?.last === value - 1 && Math.abs(sequence.start - start) <= SAME_LEVEL;
      if (sequence && isNext) {
        sequence.last = value;
        sequence.members.push(at);
        for (const member of sequence.members.splice(0)) this.found.add(member);
      } else if (value === 1 || begins) {
        this.#open.set(style, { last: value, members: [at], start });
      }
    }
  }
}

/** The places of the paragraphs that are steps: `1.`, `2.`, `3.` in order. */
function findSteps(blocks: readonly PageBlock[]): Set<number> {
  const steps = new Steps();
  for (const [at, block] of blocks.entries()) {
    if (block.kind !== 'paragraph' && block.kind !== 'list_item') continue;
    const [line] = block.lines;
    const isItem = block.kind === 'list_item';
    const number = isItem ? block.marker : line && readMark(line)?.number;
    const start = (isItem ? block.start : undefined) ?? line?.start ?? 0;
    steps.add(at, number ?? '', start);
  }
  return steps.found;
}

/** A list item that is still open, by where its mark and its text stand. */
interface OpenItem {
  start: number;
  /** Absent when no line shows it. */
  textStart?: number;
}

/** Makes an item of a paragraph that begins with its mark. */
function toItem(block: TextBlock): TextBlock {
  const [first, ...rest] = block.lines;
  const marked = first && readMark(first);
  if (!marked) return block;
  const { inItem: _, ...plain } = block;
  return {
    ...plain,
    kind: 'list_item',
    lines: /\S/.test(marked.rest.text) ? [marked.rest, ...rest] : rest,
    start: first.start,
    ...(marked.number !== undefined && { marker: marked.number }),
  };
}

/** The lines of a block that begin an item: after a bullet, or with the number that follows the one before it. */
function findItems({ kind, lines, marker, start }: TextBlock): number[] {
  const found: number[] = [];
  const steps = new Steps();
  for (const [at, line] of lines.entries()) {
    if (at === 0 && kind === 'list_item') {
      steps.add(at, marker ?? '', start ?? line.start, true);
      continue;
    }
    if (beginsItem(line)) found.push(at);
    // "SP 800-" at the end of a line and "53." at the beginning of the next are one number.
    const isRest = /[-–—]\s*$/.test(lines[at - 1]?.text ?? '');
    if (!isRest) steps.add(at, readMark(line)?.number ?? '', line.start, at === 0);
  }
  return [...found, ...steps.found].sort((a, b) => a - b);
}

/** Makes a block of each item that stands in one block with others: a file can have one tag for a whole list. */
export function splitItems(block: TextBlock): TextBlock[] {
  if (block.kind !== 'paragraph' && block.kind !== 'list_item') return [block];
  const items = findItems(block);
  if (items.length === 0) return [block];
  const { lastPage, lines, page } = block;
  const cuts = items.filter((at) => at > 0);
  const first = { ...block, lines: lines.slice(0, cuts[0]) };
  const blocks = [
    items[0] === 0 && block.kind === 'paragraph' ? toItem(first) : first,
    ...cuts.map((at, i) =>
      toItem({ kind: 'paragraph', lastPage, lines: lines.slice(at, cuts[i + 1]), page }),
    ),
  ];
  // A bullet can stand alone, with its text in the next block.
  return blocks.filter((each) => each.lines.length > 0 || each.marker !== undefined);
}

/** Sets `kind` and `depth` of the list items and paragraphs of one section. */
export function placeItems(blocks: readonly PageBlock[]): PageBlock[] {
  const steps = findSteps(blocks);
  const open: OpenItem[] = [];
  return blocks.map((given, at) => {
    if (given.kind === 'table' || given.kind === 'note' || given.kind === 'figure') return given;
    const block = steps.has(at) && given.kind === 'paragraph' ? toItem(given) : given;
    const [first, second] = block.lines;
    const lineStart = first?.start ?? 0;
    if (block.kind === 'list_item') {
      // The mark can be missing from the tags, or stand on the page before. The text is in its column all the same.
      const beside = block.isUnmarked
        ? open.findLast(
            ({ textStart = -Infinity }) => Math.abs(textStart - lineStart) <= SAME_COLUMN,
          )
        : undefined;
      const start = beside?.start ?? block.start ?? lineStart;
      while ((open.at(-1)?.start ?? 0) > start + SAME_LEVEL) open.pop();
      if (Math.abs((open.at(-1)?.start ?? Number.NEGATIVE_INFINITY) - start) <= SAME_LEVEL) {
        open.pop();
      }
      const textStart = lineStart > start + SAME_COLUMN ? lineStart : second?.start;
      open.push({ start, ...(textStart !== undefined && { textStart }) });
      return { ...block, depth: open.length };
    }
    if (block.kind !== 'paragraph') {
      open.length = 0;
      return block;
    }
    const { inItem, ...plain } = block;
    const isInside = ({ start, textStart }: OpenItem) =>
      inItem
        ? lineStart > start + SAME_COLUMN
        : textStart !== undefined &&
          textStart > start + SAME_COLUMN &&
          Math.abs(lineStart - textStart) <= SAME_COLUMN;
    const depth = open.findLastIndex(isInside) + 1;
    if (depth > 0) open.length = depth;
    else if (lineStart <= (open[0]?.start ?? 0) + SAME_LEVEL) open.length = 0;
    return { ...plain, ...(depth > 0 && { depth, inItem: true }) };
  });
}
