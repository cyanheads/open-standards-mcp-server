/**
 * @fileoverview Tells page furniture from the other text that a PDF marks as an artifact. Headers, footers, and page numbers are dropped. The labels of a drawing, or a form that was never tagged, stay in the document.
 * @module src/services/sources/shared/pdf/furniture
 */

import type { PageBlock, TextBlock } from './page-block.js';
import type { PageContent } from './page-content.js';
import { linesOf, type TextLine, type TextRun } from './text-lines.js';

/** The text of one page with what its file marks as artifacts still apart. */
export interface PageText extends Pick<PageContent, 'edges' | 'page'> {
  artifacts: readonly TextRun[][];
  blocks: PageBlock[];
}

/** Headers and footers stand within this many points of the page's upper and lower edge: an inch, which is the narrowest margin that NIST sets. */
const MARGIN = 72;
/** The most that one header stands apart on two pages, in points. */
const SAME_PLACE = 8;

interface Artifact {
  isInMargin: boolean;
  line: TextLine;
  page: number;
}

/** A header's text without what changes from page to page. */
const pattern = (text: string) =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\d+|^[ivxl]+$/g, '#');

function readArtifacts({ artifacts, edges, page }: PageText): Artifact[] {
  return artifacts.flatMap((runs) => {
    const isTurned = runs.some((run) => run.isTurned);
    return linesOf(runs).map((line) => ({
      isInMargin:
        !isTurned && (line.baseline < edges.bottom + MARGIN || line.baseline > edges.top - MARGIN),
      line,
      page,
    }));
  });
}

/** Finds the artifacts that stand at one place on two pages or more. */
function repeated(artifacts: readonly Artifact[]): ReadonlySet<Artifact> {
  /** The page of the first artifact at a place, and whether another page has one there. */
  const places = new Map<string, { page: number; isRepeated: boolean }>();
  const cell = ({ line }: Artifact): [x: number, y: number] => [
    Math.round(line.start / SAME_PLACE),
    Math.round(line.baseline / SAME_PLACE),
  ];
  const key = (text: string, x: number, y: number) => `${x} ${y} ${text}`;
  for (const artifact of artifacts) {
    const at = key(pattern(artifact.line.text), ...cell(artifact));
    const place = places.get(at);
    if (place === undefined) places.set(at, { page: artifact.page, isRepeated: false });
    else if (place.page !== artifact.page) place.isRepeated = true;
  }
  const isRepeated = (artifact: Artifact) => {
    const text = pattern(artifact.line.text);
    const [x, y] = cell(artifact);
    // A place can lie on the border of two cells.
    for (const dx of [0, -1, 1]) {
      for (const dy of [0, -1, 1]) {
        const place = places.get(key(text, x + dx, y + dy));
        if (place && (place.isRepeated || place.page !== artifact.page)) return true;
      }
    }
    return false;
  };
  return new Set(artifacts.filter(isRepeated));
}

const firstLine = (block: PageBlock): TextLine | undefined =>
  block.kind === 'table'
    ? block.rows[0]?.cells.find((lines) => lines.length > 0)?.[0]
    : block.lines[0];

/** Finds the first block that begins below a height. A footnote is at the foot of the page wherever its tag is, so it doesn't count. */
function belowIn(blocks: readonly PageBlock[]): (height: number) => number {
  /** For each block, the lowest beginning up to it. It never rises, so a height can be looked up by halves. */
  const lowest: number[] = [];
  for (const block of blocks) {
    const above = lowest.at(-1) ?? Number.POSITIVE_INFINITY;
    const own = block.kind === 'note' ? undefined : firstLine(block)?.baseline;
    lowest.push(Math.min(above, own ?? above));
  }
  return (height) => {
    let [from, to] = [0, lowest.length];
    while (from < to) {
      const middle = Math.floor((from + to) / 2);
      if ((lowest[middle] ?? 0) < height) to = middle;
      else from = middle + 1;
    }
    return from;
  };
}

/** Whether text says something, and isn't only the bullets of a list or the marks of a formula. */
const hasWords = (lines: readonly TextLine[]) =>
  lines.some(({ text }) => /[\p{L}\p{N}]/u.test(text));

/**
 * The blocks of each page, with a `figure` for every artifact that isn't furniture. It stands before the first block below it.
 *
 * An artifact is furniture when it is in the top or bottom margin, or when another page has the same one at the same place, whatever its numbers. Bullets that a file draws as artifacts are dropped, as all bullets are.
 */
export function placeArtifacts(pages: readonly PageText[]): PageBlock[][] {
  const artifacts = pages.map(readArtifacts);
  const furniture = repeated(artifacts.flat());
  return pages.map(({ blocks, page }, i) => {
    const kept = (artifacts[i] ?? []).filter((each) => !each.isInMargin && !furniture.has(each));
    if (kept.length === 0) return blocks;
    const findBelow = belowIn(blocks);
    const figures = new Map<number, TextLine[]>();
    for (const { line } of kept) {
      const at = findBelow(line.baseline);
      const lines = figures.get(at) ?? [];
      lines.push(line);
      figures.set(at, lines);
    }
    return [...blocks, undefined].flatMap((block, at): PageBlock[] => {
      const lines = figures.get(at) ?? [];
      const figure: TextBlock = { kind: 'figure', lines, page, lastPage: page };
      return [...(hasWords(lines) ? [figure] : []), ...(block ? [block] : [])];
    });
  });
}
