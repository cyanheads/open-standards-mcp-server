/**
 * @fileoverview The straight lines that a page draws: strokes, thin rectangles, and what is neither, each written here in the operators of a PDF, and the borders of a printed table.
 * @module tests/services/sources/shared/pdf/page-rules.test
 */

import { describe, expect, it } from 'vitest';
import type { Rule } from '../../../../../src/services/sources/shared/pdf/page-rules.js';
import { tablePages } from '../../../../helpers/table-pages.js';

/** A drawing that a page can call by its name, `/Fm Do`, with a transformation of its own. */
interface Form {
  matrix: string;
  operators: string;
}

/** A PDF of one page, 612 by 792 points, that draws nothing but some operators. */
function drawnPdf(operators: string, form: Form = { matrix: '1 0 0 1 0 0', operators: '' }) {
  const stream = (entries: string, text: string) =>
    `<< ${entries} /Length ${text.length} >>\nstream\n${text}\nendstream`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /XObject << /Fm 5 0 R >> >> >>',
    stream('', operators),
    stream(
      `/Type /XObject /Subtype /Form /BBox [0 0 612 792] /Matrix [${form.matrix}]`,
      form.operators,
    ),
  ];
  let file = '%PDF-1.7\n';
  const offsets = objects.map((body, i) => {
    const offset = file.length;
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const start = file.length;
  const entries = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`);
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${entries.join('')}`;
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return new TextEncoder().encode(file);
}

/** Rules as `at: start to end`, to a tenth of a point, in the order they are drawn. */
const shown = (rules: readonly Rule[]) =>
  rules.map((rule) => {
    const [at, start, end] = [rule.at, rule.start, rule.end].map((n) => Math.round(n * 10) / 10);
    return `${at}: ${start} to ${end}`;
  });

async function linesOf(operators: string, form?: Form) {
  const [page] = await tablePages(drawnPdf(operators, form));
  return { across: shown(page?.rules.across ?? []), down: shown(page?.rules.down ?? []) };
}

const ACROSS = { across: ['700: 100 to 300'], down: [] };
const NONE = { across: [], down: [] };
/** The four sides of a box from 100 to 300, and from 600 to 700. */
const BOX = {
  across: ['600: 100 to 300', '700: 100 to 300'],
  down: ['300: 600 to 700', '100: 600 to 700'],
};

describe('a stroke', () => {
  it('is a line across or down the page, whichever end it begins at', async () => {
    expect(await linesOf('100 700 m 300 700 l S')).toEqual(ACROSS);
    expect(await linesOf('300 700 m 100 700 l S')).toEqual(ACROSS);
    const down = { across: [], down: ['100: 600 to 700'] };
    expect(await linesOf('100 600 m 100 700 l S')).toEqual(down);
    expect(await linesOf('100 700 m 100 600 l S')).toEqual(down);
  });

  it('gives a line for each of its parts', async () => {
    expect(await linesOf('100 600 200 100 re S')).toEqual(BOX);
    const sides = '100 600 m 300 600 l 300 700 l 100 700 l';
    expect(await linesOf(`${sides} S`)).toEqual({ ...BOX, down: BOX.down.slice(0, 1) });
    // Two lines in one path have nothing between them.
    expect(await linesOf('100 700 m 300 700 l 100 600 m 300 600 l S')).toEqual({
      across: ['700: 100 to 300', '600: 100 to 300'],
      down: [],
    });
  });

  it('goes back to where it began when it is closed', async () => {
    const sides = '100 600 m 300 600 l 300 700 l 100 700 l';
    expect(await linesOf(`${sides} h S`)).toEqual(BOX);
    expect(await linesOf(`${sides} s`)).toEqual(BOX);
  });

  it('is read when its shape is filled, too', async () => {
    const sides = '100 600 m 300 600 l 300 700 l 100 700 l';
    // The small letter closes the shape, too.
    for (const operators of ['h B', 'h B*', 'b', 'b*']) {
      expect(await linesOf(`${sides} ${operators}`), operators).toEqual(BOX);
    }
  });

  it('is no line of a table when it goes at an angle or in a curve', async () => {
    expect(await linesOf('100 700 m 300 600 l S')).toEqual(NONE);
    // Up to three points it is as good as straight.
    expect(await linesOf('100 700 m 300 703 l S')).toEqual({
      across: ['701.5: 100 to 300'],
      down: [],
    });
    expect(await linesOf('100 700 m 300 703.1 l S')).toEqual(NONE);
    expect(await linesOf('100 700 m 103 600 l S')).toEqual({
      across: [],
      down: ['101.5: 600 to 700'],
    });
    // A box with round corners, and a line of its own behind it.
    const round = '110 600 m 290 600 l 300 600 300 600 300 610 c 300 700 l h';
    expect(await linesOf(`${round} S`)).toEqual(NONE);
    expect(await linesOf(`${round} 100 700 m 300 700 l S`)).toEqual(ACROSS);
    expect(await linesOf(`100 700 m 300 700 l ${round} S`)).toEqual(ACROSS);
  });
});

describe('a filled shape', () => {
  it('is a line when it is thin', async () => {
    for (const operator of ['f', 'F', 'f*']) {
      expect(await linesOf(`100 700 200 0.5 re ${operator}`), operator).toEqual({
        across: ['700.3: 100 to 300'],
        down: [],
      });
    }
    expect(await linesOf('100 600 0.5 100 re f')).toEqual({
      across: [],
      down: ['100.3: 600 to 700'],
    });
    // Its corners can come in any order.
    expect(await linesOf('300 701 m 100 701 l 100 700 l 300 700 l h f')).toEqual({
      across: ['700.5: 100 to 300'],
      down: [],
    });
  });

  it('is an area when it is wider than three points', async () => {
    expect(await linesOf('100 700 200 3 re f')).toEqual({
      across: ['701.5: 100 to 300'],
      down: [],
    });
    expect(await linesOf('100 700 200 3.1 re f')).toEqual(NONE);
    expect(await linesOf('100 600 3 100 re f')).toEqual({
      across: [],
      down: ['101.5: 600 to 700'],
    });
    expect(await linesOf('100 600 3.1 100 re f')).toEqual(NONE);
  });

  it('is both a line across and one down when it is the corner of a border', async () => {
    expect(await linesOf('100 700 1 1 re f')).toEqual({
      across: ['700.5: 100 to 101'],
      down: ['100.5: 700 to 701'],
    });
  });

  it('has four sides', async () => {
    // The head of an arrow, and half of one.
    expect(await linesOf('100 700 m 103 701.5 l 100 703 l h f')).toEqual(NONE);
    expect(await linesOf('100 700 m 300 700 l 200 702 l h f')).toEqual(NONE);
    expect(await linesOf('100 700 m 300 700 l f')).toEqual(NONE);
  });

  // Borders that meet at an angle, as a browser draws those of a cell.
  it('is a line when its ends are cut at an angle', async () => {
    const border = (left: number) =>
      linesOf(`${left} 700 m ${left + 0.6} 699.4 l 299.4 699.4 l 300 700 l h f`);
    const [first, second] = [await border(100.1), await border(100)];
    // 100.1 and 100.7 round to 100 and 101.
    expect(second).toEqual({ across: ['699.7: 100 to 300'], down: [] });
    expect(first).toEqual({ across: ['699.7: 100.1 to 300'], down: [] });
  });

  // More of them than a call can have arguments.
  it('can have any number of points', async () => {
    const corners = '9 0 l 9 1 l 0 1 l 0 0 l '.repeat(250_000);
    expect(await linesOf(`0 0 m ${corners} h f`)).toEqual({ across: ['0.5: 0 to 9'], down: [] });
  });
});

describe('what a page doesn’t draw', () => {
  it('is no line', async () => {
    expect(await linesOf('100 700 m 300 700 l n')).toEqual(NONE);
    expect(await linesOf('100 700 200 1 re n')).toEqual(NONE);
    // The area that everything after it is drawn in.
    expect(await linesOf('100 600 200 100 re W n 100 700 m 300 700 l S')).toEqual(ACROSS);
  });
});

describe('a transformation', () => {
  it('moves, stretches, and turns the lines after it', async () => {
    expect(await linesOf('1 0 0 1 50 200 cm 50 500 m 250 500 l S')).toEqual(ACROSS);
    // As Word writes it: from the upper edge down, in 300 dots to the inch.
    expect(await linesOf('0.24 0 0 -0.24 0 792 cm 500 1000 m 1000 1000 l S')).toEqual({
      across: ['552: 120 to 240'],
      down: [],
    });
    // A quarter turn to the left.
    expect(await linesOf('0 1 -1 0 400 0 cm 100 300 m 200 300 l S')).toEqual({
      across: [],
      down: ['100: 100 to 200'],
    });
    // Two of them are half a turn.
    const turn = '0 1 -1 0 0 0 cm';
    expect(await linesOf(`${turn} ${turn} -100 -700 m -300 -700 l S`)).toEqual(ACROSS);
    expect(await linesOf(`${turn} 2 0 0 2 0 0 cm 350 -50 m 350 -150 l S`)).toEqual(ACROSS);
    // The thickness is that on the page.
    expect(await linesOf('0.1 0 0 0.1 0 0 cm 1000 7000 2000 30 re f')).toEqual({
      across: ['701.5: 100 to 300'],
      down: [],
    });
  });

  it('is done before the ones above it', async () => {
    // Twice as large, and then 50 points to the right in the larger measure.
    const operators = '2 0 0 2 0 0 cm 1 0 0 1 50 0 cm 0 350 m 100 350 l S';
    expect(await linesOf(operators)).toEqual(ACROSS);
  });

  it('ends with the part of the page it was made for', async () => {
    const line = '100 700 m 300 700 l S';
    expect(await linesOf(`q 1 0 0 1 0 -100 cm ${line} Q ${line}`)).toEqual({
      across: ['600: 100 to 300', '700: 100 to 300'],
      down: [],
    });
    expect(
      await linesOf(`q 1 0 0 1 0 -100 cm q 1 0 0 1 0 -100 cm ${line} Q ${line} Q ${line}`),
    ).toEqual({
      across: ['500: 100 to 300', '600: 100 to 300', '700: 100 to 300'],
      down: [],
    });
  });

  it('can be that of a drawing in the page', async () => {
    const form = { matrix: '1 0 0 1 0 -100', operators: '100 700 m 300 700 l S' };
    expect(await linesOf('/Fm Do 100 700 m 300 700 l S', form)).toEqual({
      across: ['600: 100 to 300', '700: 100 to 300'],
      down: [],
    });
    // What the page did before it still holds behind it.
    expect(await linesOf('1 0 0 1 0 50 cm /Fm Do 100 700 m 300 700 l S', form)).toEqual({
      across: ['650: 100 to 300', '750: 100 to 300'],
      down: [],
    });
    // The page's own comes after it.
    expect(await linesOf('q 2 0 0 1 0 0 cm /Fm Do Q', form)).toEqual({
      across: ['600: 200 to 600'],
      down: [],
    });
  });
});

describe('the ebXML Registry Information Model 3.0, page 33', () => {
  it('has the borders of one row of names, and a line under a link', async () => {
    const pages = await tablePages('regrep-rim-3.0.pdf');
    const { across = [], down = [] } = pages[3]?.rules ?? {};
    // As pdfplumber measures them. Each border is a rectangle of a tenth of a point.
    const lines = across.toSorted((a, b) => b.at - a.at);
    const expected = [
      [213.3, 148.4, 215.4],
      [91.85, 72.3, 539.2],
      [69.15, 72.3, 539.2],
    ] as const;
    expect(lines).toHaveLength(expected.length);
    for (const [i, [at, start, end]] of expected.entries()) {
      expect(lines[i]?.at).toBeCloseTo(at, 1);
      expect(lines[i]?.start).toBeCloseTo(start, 1);
      expect(lines[i]?.end).toBeCloseTo(end, 1);
    }
    const places = down.toSorted((a, b) => a.at - b.at).map(({ at }) => at);
    expect(places).toHaveLength(7);
    for (const [i, place] of [72.35, 172.95, 251.75, 316.45, 368.15, 448.05, 539.15].entries()) {
      expect(places[i]).toBeCloseTo(place, 1);
    }
    expect(new Set(down.map(({ end, start }) => `${start.toFixed(1)} ${end.toFixed(1)}`))).toEqual(
      new Set(['69.1 91.8']),
    );
  });
});
