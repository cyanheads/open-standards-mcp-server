/**
 * @fileoverview Tables of any size, drawn in any way: with borders, every text is in the cell it was put in, and without them no text of a table is lost.
 * @module tests/fuzz/pdf-tables
 */

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { PageRow } from '../../src/services/sources/shared/pdf/page-rows.js';
import type { Rule } from '../../src/services/sources/shared/pdf/page-rules.js';
import { findRuledTables } from '../../src/services/sources/shared/pdf/ruled-table.js';
import type { TextRun } from '../../src/services/sources/shared/pdf/text-lines.js';
import { tableAt } from '../../src/services/sources/shared/pdf/untagged-table.js';
import { run } from '../helpers/pdf-blocks.js';
import { row, STYLES } from '../helpers/pdf-rows.js';
import { shownRows } from '../helpers/table-pages.js';

/** How the borders of a table are drawn: as one line, in a piece for each cell, or as two lines a point apart. */
const DRAWN = ['whole', 'pieces', 'double'] as const;

/** The first place, and one behind each step from there. */
function placesFrom(first: number, steps: readonly number[]): number[] {
  const places = [first];
  let last = first;
  for (const step of steps) {
    last += step;
    places.push(last);
  }
  return places;
}

const table = fc
  .record({
    drawn: fc.constantFrom(...DRAWN),
    heights: fc.array(fc.integer({ max: 60, min: 15 }), { maxLength: 8, minLength: 1 }),
    /** Whether lines go across between the rows. Those of a table without them are drawn in pieces down the page. */
    isLined: fc.boolean(),
    seed: fc.integer(),
    widths: fc.array(fc.integer({ max: 150, min: 20 }), { maxLength: 6, minLength: 2 }),
  })
  .map(({ drawn, heights, isLined, seed, widths }) => {
    const xs = placesFrom(72, widths);
    const ys = placesFrom(
      720,
      heights.map((height) => -height),
    );
    return { drawn: isLined ? drawn : 'pieces', isLined, seed, xs, ys } as const;
  });

/** The pieces between some places that follow each other. */
const between = (at: number, places: readonly number[]): Rule[] =>
  places.slice(1).map((place, i) => {
    const before = places[i] ?? place;
    return { at, end: Math.max(before, place), start: Math.min(before, place) };
  });

function bordersOf(at: number, places: readonly number[], drawn: (typeof DRAWN)[number]): Rule[] {
  if (drawn === 'pieces') return between(at, places);
  const whole = between(at, [places[0] ?? 0, places.at(-1) ?? 0]);
  return drawn === 'whole' ? whole : [...whole, ...whole.map((rule) => ({ ...rule, at: at + 1 }))];
}

/** The same things in another order. */
const shuffled = <T>(things: readonly T[], seed: number): T[] =>
  things
    .map((thing, i) => ({ place: Math.sin(seed + i * 7919), thing }))
    .sort((a, b) => a.place - b.place)
    .map(({ thing }) => thing);

describe('a table with borders', () => {
  it('has every text in the cell it stands in', async () => {
    await fc.assert(
      fc.property(table, ({ drawn, isLined, seed, xs, ys }) => {
        const lined = isLined ? ys : [ys[0] ?? 0, ys.at(-1) ?? 0];
        const rules = {
          across: shuffled(
            lined.flatMap((y) => bordersOf(y, xs, drawn)),
            seed,
          ),
          down: shuffled(
            xs.flatMap((x) => bordersOf(x, ys, drawn)),
            seed,
          ),
        };
        /** Two cells of every row have a text, and about half of the others. Some go on over the next column, and in a high row on a second line. */
        const cells = ys.slice(1).map((bottom, i) => {
          const isHigh = (ys[i] ?? 0) - bottom >= 30;
          return xs.slice(1).map((_, j) => {
            const own = Math.sin(seed + i * 31 + j);
            if (j >= 2 && own < 0) return [];
            const first = `r${i}c${j}${own > 0.5 ? ' and more of it' : ''}`;
            return isHigh && own > 0 ? [first, 'below'] : [first];
          });
        });
        const runs = cells.flatMap((row, i) =>
          row.flatMap((lines, j) =>
            lines.map((text, at) =>
              run(text, (xs[j] ?? 0) + 3, (ys[i] ?? 0) - 9 - at * 12, { size: 8 }),
            ),
          ),
        );
        const outside = [run('above', 80, 730), run('below', 80, (ys.at(-1) ?? 0) - 12)];
        const found = findRuledTables(rules, shuffled([...runs, ...outside], seed), STYLES);
        expect(found.map(({ rows }) => shownRows(rows))).toEqual([
          cells.map((texts) => texts.map((lines) => lines.join(' / ')).join(' | ')),
        ]);
        expect(found[0]?.runs).toEqual(new Set(runs));
      }),
      { numRuns: 300 },
    );
  });
});

const letters = (texts: readonly string[]) =>
  [...texts.join('').replace(/\s/g, '')].sort().join('');

/** Rows whose texts stand in a few columns, or a little beside them, and in every font. */
const rows = fc
  .array(
    fc.record({
      drop: fc.constantFrom(10, 14, 15.6, 20, 30),
      font: fc.constantFrom('f1', 'f1', 'f1', 'bold', 'mono'),
      pieces: fc.uniqueArray(
        fc.record({
          place: fc.constantFrom(72, 73, 110, 200, 201.4, 230, 330),
          text: fc.constantFrom(
            'id',
            'Name',
            '[1]',
            '2.1',
            'required',
            'a text of words',
            '•',
            'x ...',
          ),
        }),
        { maxLength: 4, minLength: 1, selector: ({ place }) => place },
      ),
    }),
    { maxLength: 14, minLength: 2 },
  )
  .map((given) => {
    let top = 740;
    return given.map(({ drop, font, pieces }): PageRow => {
      top -= drop;
      return row(
        pieces.map(({ place, text }) => [text, place] as const),
        top,
        { font },
      );
    });
  });

describe('a table without borders', () => {
  it('has all the text of its rows, and no other', async () => {
    let tables = 0;
    await fc.assert(
      fc.property(rows, (page) => {
        for (const first of page.keys()) {
          const found = tableAt(page, first, STYLES, 'any');
          if (found === undefined) continue;
          tables++;
          expect(found.first).toBe(first);
          expect(found.end).toBeGreaterThan(first);
          const own = page.slice(first, found.end).flatMap(({ runs }): TextRun[] => runs);
          const read =
            found.kind === 'grid'
              ? shownRows(found.rows).map((each) => each.replace(/ [|/] /g, ''))
              : found.pairs.flatMap(({ left, right }) =>
                  [...left, ...right].flatMap(({ runs }) => runs.map(({ text }) => text)),
                );
          expect(letters(read)).toBe(letters(own.map(({ text }) => text)));
        }
      }),
      { numRuns: 1000 },
    );
    expect(tables).toBeGreaterThan(200);
  });
});
