/**
 * @fileoverview Finds the tables of a PDF page whose cells have borders, and puts the page's text into them.
 * @module src/services/sources/shared/pdf/ruled-table
 */

import { ByHeight } from './by-height.js';
import { divideAt } from './divided-run.js';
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

/** Two borders this close, in points, are at one place on two pages. */
const SAME_BORDER = 2;

/** Whether the columns of two tables end at the same places. */
export const haveSameColumns = (columns: readonly number[], others: readonly number[]): boolean =>
  columns.length > 0 &&
  columns.length === others.length &&
  columns.every((end, i) => Math.abs(end - (others[i] ?? 0)) <= SAME_BORDER);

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
  return [...grids.values()].filter((grid) => grid.across.length > 0 && grid.down.length > 1);
}

/** The places of some lines, each once, in their order. */
function placesOf(rules: readonly Rule[]): number[] {
  const places: number[] = [];
  for (const at of rules.map((rule) => rule.at).toSorted((a, b) => a - b)) {
    if (at - (places.at(-1) ?? Number.NEGATIVE_INFINITY) > NEAR) places.push(at);
  }
  return places;
}

/** The field of a grid that a place is in. What stands on the last border is in the field before it. */
const fieldAt = (places: readonly number[], place: number) =>
  Math.min(
    places.findLastIndex((each) => each <= place),
    places.length - 2,
  );

/** The lines at each of some places. */
const linesAt = (places: readonly number[], rules: readonly Rule[]) =>
  places.map((place) => rules.filter(({ at }) => Math.abs(at - place) <= NEAR));

/** Where a line down the page begins or ends. */
interface LineEnd {
  height: number;
  /** From the left. */
  place: number;
}

const endsOf = (pieces: readonly Rule[]): LineEnd[] =>
  pieces
    .filter(({ end, start }) => end - start > SHORTEST)
    .flatMap(({ at: place, end, start }) => [
      { height: start, place },
      { height: end, place },
    ]);

/** Heights at which the borders of all the columns begin or end. A row does, too, even when no line goes across: a table that is divided by a page break can have none there. */
function rowEnds(xs: readonly number[], ends: readonly LineEnd[]): Rule[] {
  const [start = 0, end = 0] = [xs[0], xs.at(-1)];
  const rows: { at: number; columns: Set<number> }[] = [];
  for (const { height, place } of ends.toSorted((a, b) => a.height - b.height)) {
    const column = xs.findIndex((x) => Math.abs(x - place) <= NEAR);
    if (column === -1) continue;
    const row = rows.at(-1);
    if (row && height - row.at <= NEAR) row.columns.add(column);
    else rows.push({ at: height, columns: new Set([column]) });
  }
  return rows
    .filter(({ columns }) => columns.size === xs.length)
    .map(({ at }) => ({ at, end, start }));
}

/** What a page has for its tables. */
interface PageParts {
  /** The tables of the page before it. */
  above: readonly RuledTable[];
  ends: ByHeight<LineEnd>;
  /** By the middle of their letters. */
  runs: ByHeight<TextRun>;
  styles: FontStyles;
  /** Text that another table has already. */
  taken: ReadonlySet<TextRun>;
}

/** The height at which the middle of its small letters stands. */
const middleOf = ({ baseline, size }: TextRun) => baseline + size * 0.3;

/** Reads the text between the borders of a grid. Undefined when it is no table: one with a single column is a frame around text. */
function readGrid(
  { across, down }: Grid,
  { above, ends, runs, styles, taken }: PageParts,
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
  const unlined = rowEnds(xs, ends.between(lowest, highest)).filter(({ at }) =>
    lines.every((line) => Math.abs(line - at) > NEAR * 2),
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
  const add = (run: TextRun, field: number) => {
    const owner = owners[field] ?? field;
    const text = texts.get(owner);
    if (text) text.push(run);
    else texts.set(owner, [run]);
  };
  const own = new Set<TextRun>();
  for (const run of runs.between(bottom, top)) {
    // A piece of text can end with the space before the next cell.
    const x = run.start + Math.min(run.width, run.size) / 2;
    if (x < left || x > right || taken.has(run)) continue;
    own.add(run);
    const row = height - 1 - fieldAt(ys, middleOf(run));
    let rest = run;
    let column = fieldAt(xs, x);
    const last = run.start + run.width - NEAR;
    for (let next = column + 1; next < width && (xs[next] ?? 0) < last; next++) {
      const field = row * width + next;
      if (owners[field] === owners[field - 1]) continue;
      const parts = divideAt(rest, xs[next] ?? 0, styles.get(run.font));
      if (!parts) continue;
      add(parts[0], row * width + column);
      [, rest] = parts;
      column = next;
    }
    add(rest, row * width + column);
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
  const columnEnds = columns.map(({ end }) => end);
  // A drawing can have boxes side by side, too, with little in them. So can the rest of a row that a page break divides.
  const inColumns = rows.filter((row) => row.filter((lines) => lines.length > 0).length > 1);
  const isSparse = inColumns.length * 2 <= rows.length;
  const isRest = isSparse && above.some((table) => haveSameColumns(columnEnds, table.columns));
  if (rows.length === 0 || (isSparse && !isRest)) return undefined;
  const firstPlain = isRest
    ? 0
    : rows.findIndex((row) => !row.flat().every(({ isBold }) => isBold));
  // A single line across is the one below the names of the columns.
  const isNamed =
    unlined.length > 1 && lines.length === 3 && ys.indexOf(lines[1] ?? 0) === height - 1;
  return {
    bottom,
    top,
    columns: columnEnds,
    headerRows: firstPlain === -1 ? rows.length : Math.max(firstPlain, isNamed ? 1 : 0),
    rows: rows.map((row) => row.map((cell) => cell.map(lineOf))),
    runs: own,
  };
}

/** How large the area is that some lines are around. */
function areaOf({ down }: Grid): number {
  const [starts, ends, places] = [
    down.map(({ start }) => start),
    down.map(({ end }) => end),
    down.map(({ at }) => at),
  ];
  return (Math.max(...ends) - Math.min(...starts)) * (Math.max(...places) - Math.min(...places));
}

/**
 * The tables with borders on a page, from the top to the bottom. A table in a cell of another one follows it, and the cell doesn't have its text.
 *
 * @param above The tables of the page before, since a part of a row alone doesn't show that it is one.
 */
export function findRuledTables(
  rules: PageRules,
  runs: readonly TextRun[],
  styles: FontStyles,
  above: readonly RuledTable[] = [],
): RuledTable[] {
  if (rules.across.length + rules.down.length > MOST_RULES * 4) return [];
  const [across, down] = [merged(rules.across), merged(rules.down)];
  if (across.length + down.length > MOST_RULES) return [];
  const taken = new Set<TextRun>();
  const parts: PageParts = {
    above,
    ends: new ByHeight(endsOf(rules.down), ({ height }) => height),
    runs: new ByHeight(runs, middleOf),
    styles,
    taken,
  };
  const tables: RuledTable[] = [];
  // The inner one of two comes first.
  for (const grid of gridsOf(across, down).toSorted((a, b) => areaOf(a) - areaOf(b))) {
    const table = readGrid(grid, parts);
    if (table === undefined) continue;
    tables.push(table);
    for (const run of table.runs) taken.add(run);
  }
  return tables.sort((a, b) => b.top - a.top);
}
