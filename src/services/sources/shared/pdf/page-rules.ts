/**
 * @fileoverview Reads the straight lines that a PDF page draws along and down the page, such as the borders of its tables.
 * @module src/services/sources/shared/pdf/page-rules
 */

import { getResolvedPDFJS } from 'unpdf';
import type { PDFPageProxy } from 'unpdf/pdfjs';

/** A straight line of a drawing, in points. `at` is its height when it goes along the page, and its place from the left when it goes down. */
export interface Rule {
  at: number;
  end: number;
  start: number;
}

export interface PageRules {
  across: Rule[];
  down: Rule[];
}

/** A wider shape than this is an area and no line, in points. */
const WIDEST = 3;

type Matrix = readonly [number, number, number, number, number, number];

const UNCHANGED: Matrix = [1, 0, 0, 1, 0, 0];

const isMatrix = (value: unknown): value is Matrix =>
  (Array.isArray(value) || value instanceof Float32Array) &&
  value.length === 6 &&
  [...value].every((part) => typeof part === 'number');

/** The transformation that first does `inner` and then `outer`. */
const combine = (outer: Matrix, inner: Matrix): Matrix => [
  outer[0] * inner[0] + outer[2] * inner[1],
  outer[1] * inner[0] + outer[3] * inner[1],
  outer[0] * inner[2] + outer[2] * inner[3],
  outer[1] * inner[2] + outer[3] * inner[3],
  outer[0] * inner[4] + outer[2] * inner[5] + outer[4],
  outer[1] * inner[4] + outer[3] * inner[5] + outer[5],
];

interface Point {
  x: number;
  y: number;
}

/** How PDF.js writes a path: the number of a step, then the coordinates it needs. */
const STEPS = [
  { name: 'move', numbers: 2 },
  { name: 'line', numbers: 2 },
  { name: 'curve', numbers: 6 },
  { name: 'curve', numbers: 4 },
  { name: 'close', numbers: 0 },
] as const;

/** The lines of a path, each as its points. Undefined for one with a curve. */
function pointsOf(path: ArrayLike<number>, matrix: Matrix): (Point[] | undefined)[] {
  const parts: (Point[] | undefined)[] = [];
  for (let i = 0; i < path.length; ) {
    const step = STEPS[path[i] ?? -1];
    if (step === undefined) return parts;
    const [x = 0, y = 0] = [path[i + 1], path[i + 2]];
    const point = {
      x: matrix[0] * x + matrix[2] * y + matrix[4],
      y: matrix[1] * x + matrix[3] * y + matrix[5],
    };
    if (step.name === 'move') parts.push([point]);
    else if (step.name === 'line') parts.at(-1)?.push(point);
    else if (step.name === 'curve') parts[parts.length - 1] = undefined;
    else {
      const [first] = parts.at(-1) ?? [];
      if (first) parts.at(-1)?.push(first);
    }
    i += 1 + step.numbers;
  }
  return parts;
}

/** The lower left and the upper right corner of what some points take up. */
function cornersOf(points: readonly Point[]): [Point, Point] {
  const low = { x: Number.POSITIVE_INFINITY, y: Number.POSITIVE_INFINITY };
  const high = { x: Number.NEGATIVE_INFINITY, y: Number.NEGATIVE_INFINITY };
  for (const { x, y } of points) {
    low.x = Math.min(low.x, x);
    low.y = Math.min(low.y, y);
    high.x = Math.max(high.x, x);
    high.y = Math.max(high.y, y);
  }
  return [low, high];
}

/** Reads the lines of a page. A border can be a stroke, or a rectangle too thin to be an area. */
export async function readPageRules(page: PDFPageProxy): Promise<PageRules> {
  const { OPS } = await getResolvedPDFJS();
  const { argsArray, fnArray } = await page.getOperatorList();
  const strokes: unknown[] = [OPS.stroke, OPS.closeStroke];
  const fills: unknown[] = [OPS.fill, OPS.eoFill];
  const both: unknown[] = [
    OPS.fillStroke,
    OPS.eoFillStroke,
    OPS.closeFillStroke,
    OPS.closeEOFillStroke,
  ];
  const rules: PageRules = { across: [], down: [] };
  const add = (a: Point, b: Point) => {
    const [left, right] = a.x < b.x ? [a.x, b.x] : [b.x, a.x];
    const [low, high] = a.y < b.y ? [a.y, b.y] : [b.y, a.y];
    // The corner of a border is a small square, and belongs to both of its lines.
    if (high - low <= WIDEST) rules.across.push({ at: (low + high) / 2, start: left, end: right });
    if (right - left <= WIDEST) rules.down.push({ at: (left + right) / 2, start: low, end: high });
  };

  const saved: Matrix[] = [];
  let matrix = UNCHANGED;
  for (const [i, operator] of fnArray.entries()) {
    const values: unknown[] = argsArray[i] ?? [];
    if (operator === OPS.save) saved.push(matrix);
    else if (operator === OPS.restore || operator === OPS.paintFormXObjectEnd) {
      matrix = saved.pop() ?? UNCHANGED;
    } else if (operator === OPS.transform) {
      if (isMatrix(values)) matrix = combine(matrix, values);
    } else if (operator === OPS.paintFormXObjectBegin) {
      saved.push(matrix);
      if (isMatrix(values[0])) matrix = combine(matrix, values[0]);
    } else if (operator === OPS.constructPath) {
      const [painted, paths] = values;
      const path: unknown = Array.isArray(paths) ? paths[0] : undefined;
      if (!(path instanceof Float32Array)) continue;
      const isStroke = strokes.includes(painted) || both.includes(painted);
      if (!isStroke && !fills.includes(painted)) continue;
      for (const points of pointsOf(path, matrix)) {
        if (points === undefined) continue;
        if (isStroke) {
          for (const [at, point] of points.entries()) {
            const before = points[at - 1];
            if (before) add(before, point);
          }
          continue;
        }
        // The ends of a border can be cut at an angle, where it meets the next one. An area with three corners is part of an arrow.
        const [first] = points;
        const last = points.at(-1);
        const isClosed = points.length > 1 && first?.x === last?.x && first?.y === last?.y;
        if (points.length - (isClosed ? 1 : 0) >= 4) add(...cornersOf(points));
      }
    }
  }
  return rules;
}
