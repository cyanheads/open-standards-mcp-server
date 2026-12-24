/**
 * @fileoverview Finds the tables of a PDF page whose cells have borders, and puts the page's text into them.
 * @module src/services/sources/shared/pdf/ruled-table
 */

import { type FontStyles, lineOf, rowsOf } from './page-rows.js';
import type { PageRules, Rule } from './page-rules.js';
import type { TextLine, TextRun } from './text-lines.js';

/** A table with borders, where it stands on its page. */
export interface RuledTable {
  /** Of its lower border. */
  bottom: number;
  /** Where its columns end, in points from the left. */
  columns: readonly number[];
  headerRows: number;
  rows: TextLine[][][];
  runs: ReadonlySet<TextRun>;
  /** Of its upper border. */
  top: number;
}

/** Lines this close, in points, are one, and lines this far apart touch. */
const NEAR = 2.5;
/** Borders are longer than this, in points. */
const SHORTEST = 6;
/** A column narrower than this has no text, in points: a border can be drawn double. */
const NARROWEST = 12;
/** On a page with more lines than this no table is looked for, and none is larger than so many fields. */
const MOST_RULES = 3000;
const MOST_FIELDS = 10_000;

/** Puts the pieces of each line together, from the first to the last. */
function merged(rules: readonly Rule[]): Rule[] {
  const lines: Rule[] = [];
  const places: Rule[][] = [];
  for (const rule of rules.toSorted((a, b) => a.at - b.at)) {
    const place = places.at(-1);
    if (place?.[0] && rule.at - place[0].at <= NEAR) place.push(rule);
    else places.push([rule]);
  }
  for (const place of places) {
    let open: Rule | undefined;
    for (const rule of place.toSorted((a, b) => a.start - b.start)) {
      if (open && rule.start - open.end <= NEAR) open.end = Math.max(open.end, rule.end);
      else {
        open = { ...rule };
        lines.push(open);
      }
    }
  }
  return lines.filter(({ end, start }) => end - start > SHORTEST);
}

const covers = ({ end, start }: Rule, place: number) =>
  place >= start - NEAR && place <= end + NEAR;

interface Grid {
  across: Rule[];
  down: Rule[];
}

/** The lines that touch each other, directly or through others. */
function gridsOf(across: readonly Rule[], down: readonly Rule[]): Grid[] {
  const lines = [...across, ...down];
  const groups = lines.map((_, i) => i);
  const groupOf = (i: number): number => {
    let at = i;
    while (groups[at] !== at) at = groups[at] ?? at;
    // Every line on the way leads straight to the group from now on.
    for (let from = i; groups[from] !== at; ) {
      const next = groups[from] ?? at;
      groups[from] = at;
      from = next;
    }
    return at;
  };
  for (const [i, row] of across.entries()) {
    for (const [j, column] of down.entries()) {
      if (covers(row, column.at) && covers(column, row.at)) {
        groups[groupOf(across.length + j)] = groupOf(i);
      }
    }
  }
  const grids = new Map<number, Grid>();
  for (const [i, line] of lines.entries()) {
    const group = groupOf(i);
    const grid = grids.get(group) ?? { across: [], down: [] };
    grids.set(group, grid);
    (i < across.length ? grid.across : grid.down).push(line);
  }
  return [...grids.values()].filter((grid) => grid.across.length > 1 && grid.down.length > 1);
}

/** The places of some lines, each once, in their order. */
function placesOf(rules: readonly Rule[]): number[] {
  const places: number[] = [];
  for (const at of rules.map((rule) => rule.at).toSorted((a, b) => a - b)) {
    if (at - (places.at(-1) ?? Number.NEGATIVE_INFINITY) > NEAR) places.push(at);
  }
  return places;
}

/** The field of a grid that a place is in. */
const fieldAt = (places: readonly number[], place: number) =>
  places.findLastIndex((each) => each <= place);

/** The lines at each of some places. */
const linesAt = (places: readonly number[], rules: readonly Rule[]) =>
  places.map((place) => rules.filter(({ at }) => Math.abs(at - place) <= NEAR));

/** Heights at which the borders of all the columns begin or end. A row does, too, even when no line goes across: a table that is divided by a page break can have none there. */
function rowEnds(xs: readonly number[], pieces: readonly Rule[]): Rule[] {
  const [start = 0, end = 0] = [xs[0], xs.at(-1)];
  const own = pieces.filter((piece) => piece.end - piece.start > SHORTEST);
  const ends = own.flatMap((piece) => {
    const column = xs.findIndex((x) => Math.abs(x - piece.at) <= NEAR);
    return column === -1
      ? []
      : [
          { at: piece.start, column },
          { at: piece.end, column },
        ];
  });
  const rows: { at: number; columns: Set<number> }[] = [];
  for (const { at, column } of ends.toSorted((a, b) => a.at - b.at)) {
    const row = rows.at(-1);
    if (row && at - row.at <= NEAR) row.columns.add(column);
    else rows.push({ at, columns: new Set([column]) });
  }
  return rows
    .filter(({ columns }) => columns.size === xs.length)
    .map(({ at }) => ({ at, end, start }));
}

/** Reads the text between the borders of a grid. Undefined when it is no table: one with a single column is a frame around text. */
function readGrid(
  { across, down }: Grid,
  pieces: readonly Rule[],
  runs: readonly TextRun[],
  styles: FontStyles,
): RuledTable | undefined {
  const [xs, lines] = [placesOf(down), placesOf(across)];
  const [left = 0, right = 0] = [xs[0], xs.at(-1)];
  // The boxes of a drawing are of different widths.
  const spansAll = (place: number) =>
    across.reduce(
      (sum, { at, end, start }) => sum + (Math.abs(at - place) <= NEAR ? end - start : 0),
      0,
    ) >
    (right - left) * 0.9;
  const [lowest, highest] = [
    Math.min(...down.map(({ start }) => start)) - NEAR,
    Math.max(...down.map(({ end }) => end)) + NEAR,
  ];
  const unlined = rowEnds(xs, pieces).filter(
    ({ at }) =>
      at >= lowest && at <= highest && lines.every((line) => Math.abs(line - at) > NEAR * 2),
  );
  const rules = [...across, ...unlined];
  const ys = placesOf(rules);
  const [bottom = 0, top = 0] = [ys[0], ys.at(-1)];
  const isClosed = [bottom, top].every(
    (place) => spansAll(place) || unlined.some(({ at }) => at === place),
  );
  if (!isClosed) return undefined;
  const [width, height] = [xs.length - 1, ys.length - 1];
  if (width < 2 || height < 1 || width * height > MOST_FIELDS) return undefined;

  /** For each field, the one that its cell begins with. Rows are counted from the top. */
  const owners = Array.from({ length: width * height }, (_, i) => i);
  const middle = (places: readonly number[], at: number) =>
    ((places[at] ?? 0) + (places[at + 1] ?? 0)) / 2;
  const [borders, levels] = [linesAt(xs, down), linesAt(ys, rules)];
  const isOpen = (beside: readonly Rule[] = [], place: number) =>
    !beside.some((rule) => covers(rule, place));
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const field = row * width + column;
      if (column > 0 && isOpen(borders[column], middle(ys, height - 1 - row))) {
        owners[field] = owners[field - 1] ?? field;
      } else if (row > 0 && isOpen(levels[height - row], middle(xs, column))) {
        owners[field] = owners[field - width] ?? field;
      }
    }
  }

  const texts = new Map<number, TextRun[]>();
  const own = new Set<TextRun>();
  for (const run of runs) {
    // A piece of text can end with the space before the next cell.
    const x = run.start + Math.min(run.width, run.size) / 2;
    const y = run.baseline + run.size * 0.3;
    if (x < left || x > right || y < bottom || y > top) continue;
    own.add(run);
    const field = (height - 1 - fieldAt(ys, y)) * width + fieldAt(xs, x);
    const owner = owners[field] ?? field;
    const text = texts.get(owner);
    if (text) text.push(run);
    else texts.set(owner, [run]);
  }
  const columns = xs.slice(1).flatMap((end, column) => {
    const isEmpty = !Array.from({ length: height }).some((_, row) =>
      texts.has(row * width + column),
    );
    return isEmpty && end - (xs[column] ?? 0) < NARROWEST ? [] : [{ column, end }];
  });
  const cells = Array.from({ length: height }, (_, row) =>
    columns.map(({ column }) => rowsOf(texts.get(row * width + column) ?? [], styles)),
  );
  // A row can have borders of its own on one side only, and no text.
  const rows = cells.filter((row) => row.some((lines) => lines.length > 0));
  // A drawing can have boxes side by side, too, with little in them.
  const inColumns = rows.filter((row) => row.filter((lines) => lines.length > 0).length > 1);
  if (inColumns.length * 2 <= rows.length) return undefined;
  const firstPlain = rows.findIndex((row) => !row.flat().every(({ isBold }) => isBold));
  // A single line across is the one below the names of the columns.
  const isNamed =
    unlined.length > 1 && lines.length === 3 && ys.indexOf(lines[1] ?? 0) === height - 1;
  return {
    bottom,
    top,
    columns: columns.map(({ end }) => end),
    headerRows: firstPlain === -1 ? rows.length : Math.max(firstPlain, isNamed ? 1 : 0),
    rows: rows.map((row) => row.map((cell) => cell.map(lineOf))),
    runs: own,
  };
}

/** The tables with borders on a page, from the top to the bottom. */
export function findRuledTables(
  rules: PageRules,
  runs: readonly TextRun[],
  styles: FontStyles,
): RuledTable[] {
  if (rules.across.length + rules.down.length > MOST_RULES * 4) return [];
  const [across, down] = [merged(rules.across), merged(rules.down)];
  if (across.length + down.length > MOST_RULES) return [];
  return gridsOf(across, down)
    .flatMap((grid) => readGrid(grid, rules.down, runs, styles) ?? [])
    .toSorted((a, b) => b.top - a.top);
}
