/**
 * @fileoverview Puts the footnotes of a page behind the blocks that refer to them, and takes their marks out of the text.
 * @module src/services/sources/shared/pdf/notes
 */

import type { PageBlock, TextBlock } from './page-block.js';
import type { RaisedNumber, TextLine } from './text-lines.js';

/** One raised number that can be the mark of a footnote. */
interface Mark {
  /** The place of its block on the page. */
  block: number;
  line: TextLine;
  raised: RaisedNumber;
  /** How surely it is a mark and no exponent. */
  weight: 1 | 2;
}

const linesIn = (block: PageBlock): TextLine[] =>
  block.kind === 'table' ? block.rows.flatMap(({ cells }) => cells.flat()) : block.lines;

/** A line without the given raised numbers. */
function withoutMarks(line: TextLine, marks: ReadonlySet<RaisedNumber>): TextLine {
  const { raised: _, ...rest } = line;
  const pieces: string[] = [];
  let at = 0;
  for (const each of [...marks].sort((a, b) => a.start - b.start)) {
    pieces.push(line.text.slice(at, each.start));
    at = each.end;
  }
  return { ...rest, text: pieces.join('') + line.text.slice(at) };
}

/** A paragraph that begins with a raised number, as the footnote it is when the page has a mark for it. Some files, FIPS 203 among them, give their footnotes no other tag. */
function asNote(block: PageBlock): (TextBlock & { marker: string }) | undefined {
  if (block.kind !== 'paragraph') return undefined;
  const [first, ...others] = block.lines;
  const mark = first?.raised?.[0];
  if (first === undefined || mark?.start !== 0) return undefined;
  const line = withoutMarks(first, new Set([mark]));
  if (!/\S/.test(line.text)) return undefined;
  return { ...block, kind: 'note', lines: [line, ...others], marker: mark.number };
}

/** A bracket, a year, `800-53`, `800-38A`, or `FIPS 198`. */
const EITHER =
  /[)\]]$|[\p{L}-][\p{L}\d.-]*\d\p{L}?$|(?<!\d)(?:19|20)\d\d$|\b(?:Appendix|FIPS|Figure|Part|PUB|RFC|Section|SP|Table) [\d.-]*\d$/u;

/**
 * What stands before a raised number says what it is. After a word or the end of a sentence it is a mark, and after a plain number it is an exponent. A closing bracket and the number of a document can have either, and so can a single letter when the raised number is as high as few exponents are.
 */
function weigh(before: string, number: string): Mark['weight'] | undefined {
  const end = before.trimEnd().slice(-24);
  // Its place at the beginning of a line says nothing.
  if (end === '') return 1;
  if (/\p{L}{2}$|[.,;:!?"'”’]$/u.test(end)) return 2;
  return EITHER.test(end) || (/\p{L}$/u.test(end) && Number(number) >= 10) ? 1 : undefined;
}

/** A mark that a file sets as a paragraph of its own, with the place of the block that it stands above a line of. */
function readLoneMark(block: PageBlock, blocks: readonly PageBlock[]): Mark | undefined {
  const [line] = block.kind === 'paragraph' ? block.lines : [];
  if (line === undefined || linesIn(block).length > 1 || !/^\s*\d{1,3}\s*$/.test(line.text)) {
    return undefined;
  }
  const isUnder = (base: TextLine) => {
    const rise = line.baseline - base.baseline;
    return (
      line.size < base.size * 0.85 &&
      rise > base.size * 0.15 &&
      rise < base.size * 0.6 &&
      line.start > base.start &&
      line.start < base.end + base.size
    );
  };
  const at = blocks.findIndex((each) => each.kind !== 'note' && linesIn(each).some(isUnder));
  const raised = { start: 0, end: line.text.length, number: line.text.trim() };
  return at === -1 ? undefined : { block: at, line, raised, weight: 2 };
}

/** The marks of each footnote. Two that are sure are both marks, but only one of the others can be. */
function findMarks(
  blocks: readonly PageBlock[],
  numbers: ReadonlySet<string>,
): Map<string, Mark[]> {
  const found = new Map<string, Mark[]>();
  for (const [at, block] of blocks.entries()) {
    if (block.kind === 'note') continue;
    const lone = numbers.size > 0 ? readLoneMark(block, blocks) : undefined;
    if (lone && numbers.has(lone.raised.number)) {
      found.set(lone.raised.number, [...(found.get(lone.raised.number) ?? []), lone]);
      continue;
    }
    for (const line of linesIn(block)) {
      for (const raised of line.raised ?? []) {
        const each = raised.number.split(',').map((number) => number.trim());
        const weight = weigh(line.text.slice(0, raised.start), raised.number);
        if (weight === undefined || !each.every((number) => numbers.has(number))) continue;
        for (const number of each) {
          const marks = found.get(number) ?? [];
          marks.push({ block: at, line, raised, weight });
          found.set(number, marks);
        }
      }
    }
  }
  for (const [number, marks] of found) {
    const sure = marks.filter(({ weight }) => weight === 2);
    if (sure.length > 0) found.set(number, sure);
    else if (marks.length > 1) found.delete(number);
  }
  return found;
}

/** The blocks of a page with every footnote as a `note`, and the marks of each. */
function findNotes(blocks: readonly PageBlock[]): {
  marks: Map<string, Mark[]>;
  settled: readonly PageBlock[];
} {
  const tagged = new Set(
    blocks.flatMap((block) => (block.kind === 'note' && block.marker ? [block.marker] : [])),
  );
  const untagged = blocks.map((block) => {
    const note = asNote(block);
    return note && !tagged.has(note.marker) ? note : undefined;
  });
  const numbers = new Set([...tagged, ...untagged.flatMap((note) => note?.marker ?? [])]);
  const marks = findMarks(
    blocks.map((block, i) => untagged[i] ?? block),
    numbers,
  );
  const settled = blocks.map((block, i) => {
    const note = untagged[i];
    const [mark] = marks.get(note?.marker ?? '') ?? [];
    const isSmaller = (note?.lines[0]?.size ?? 0) < (mark?.line.size ?? 0);
    if (note && isSmaller) return note;
    if (note) marks.delete(note.marker);
    return block;
  });
  return { marks, settled };
}

/**
 * Moves each footnote of a page behind the block that holds its mark, or to the end of the page when no mark is found. Tags can hold them anywhere, even before the text.
 *
 * The mark is taken out of the text, since "fixed.2 The input" isn't two sentences to a reader of plain text. A raised number that is no footnote's mark stays.
 */
export function placeNotes(blocks: readonly PageBlock[]): PageBlock[] {
  const { marks, settled } = findNotes(blocks);
  if (!settled.some(({ kind }) => kind === 'note')) return [...blocks];

  const cut = new Map<TextLine, Set<RaisedNumber>>();
  for (const { line, raised } of [...marks.values()].flat()) {
    cut.set(line, (cut.get(line) ?? new Set()).add(raised));
  }
  /** The notes to put behind each block, by its place. */
  const behind = new Map<number, PageBlock[]>();
  const last = settled.findLastIndex(({ kind }) => kind !== 'note');
  let at = last;
  for (const block of settled) {
    if (block.kind !== 'note') continue;
    // A note without a number is a further paragraph of the one before it.
    if (block.marker !== undefined) at = marks.get(block.marker)?.[0]?.block ?? last;
    const notes = behind.get(at) ?? [];
    notes.push(block);
    behind.set(at, notes);
  }

  const clean = (lines: readonly TextLine[]) =>
    lines.flatMap((line) => {
      const marked = cut.get(line);
      if (marked === undefined) return [line];
      const cleaned = withoutMarks(line, marked);
      return /\S/.test(cleaned.text) ? [cleaned] : [];
    });
  return [
    ...(behind.get(-1) ?? []),
    ...settled.flatMap((block, i): PageBlock[] => {
      if (block.kind === 'note') return [];
      const cleaned: PageBlock =
        block.kind === 'table'
          ? { ...block, rows: block.rows.map((row) => ({ ...row, cells: row.cells.map(clean) })) }
          : { ...block, lines: clean(block.lines) };
      const isEmpty = cleaned.kind !== 'table' && cleaned.lines.length === 0;
      return [...(isEmpty ? [] : [cleaned]), ...(behind.get(i) ?? [])];
    }),
  ];
}
