/**
 * @fileoverview Says how deep each item of a list is, and which paragraphs are items or belong to one. A file's own tags put steps in paragraphs and body text in lists, so numbers that follow each other and the places of the marks decide.
 * @module src/services/sources/shared/pdf/lists
 */

import { readMark, readOrdinal } from './list-marks.js';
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

/**
 * Finds the paragraphs that are steps: `1.`, `2.`, `3.` in order and at one place on the page. One number alone proves nothing.
 *
 * Returns their places among the blocks.
 */
function findSteps(blocks: readonly PageBlock[]): Set<number> {
  const steps = new Set<number>();
  const open = new Map<string, Sequence>();
  for (const [at, block] of blocks.entries()) {
    if (block.kind !== 'paragraph' && block.kind !== 'list_item') continue;
    const [line] = block.lines;
    const isItem = block.kind === 'list_item';
    const number = isItem ? block.marker : line && readMark(line)?.number;
    const start = (isItem ? block.start : undefined) ?? line?.start ?? 0;
    for (const { style, value } of readOrdinal(number ?? '')) {
      const sequence = open.get(style);
      const isNext = sequence?.last === value - 1 && Math.abs(sequence.start - start) <= SAME_LEVEL;
      if (sequence && isNext) {
        sequence.last = value;
        sequence.members.push(at);
        for (const member of sequence.members.splice(0)) steps.add(member);
      } else if (value === 1) open.set(style, { last: 1, members: [at], start });
    }
  }
  return steps;
}

/** A list item that is still open, by where its mark and its text stand. */
interface OpenItem {
  start: number;
  /** Absent when no line shows it. */
  textStart?: number;
}

/** Makes an item of a paragraph that begins with its number. */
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
      const start = block.start ?? lineStart;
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
