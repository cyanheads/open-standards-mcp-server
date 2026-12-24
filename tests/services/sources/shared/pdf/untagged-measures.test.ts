/**
 * @fileoverview What a whole document without tags says of its text: the size of the running text, those of its headings, and how far apart its lines stand. The usual text has 12 points.
 * @module tests/services/sources/shared/pdf/untagged-measures.test
 */

import { describe, expect, it } from 'vitest';
import type { PageRow } from '../../../../../src/services/sources/shared/pdf/page-rows.js';
import {
  CAPTION,
  CONTENTS_LINE,
  isHeading,
  measure,
  rounded,
} from '../../../../../src/services/sources/shared/pdf/untagged-measures.js';
import { pageOf, row, rowsDown } from '../../../../helpers/pdf-rows.js';

describe('CONTENTS_LINE', () => {
  it.each([
    // EDXL-DE 1.0, page 4, and its appendices.
    '1.1 PURPOSE ........................................................ 6',
    'APPENDIX B. EDXL-DE EXAMPLES.......................................37',
    // DITA 1.0, page 4, with spaced dots.
    'Definitions and background concepts . . . . . . 3',
    'Management metadata elements .... 19',
    'Foreword ............ iv',
    'Glossary ............ A-1',
    'Risk Assessment ..... 3-12',
    'Tables .............. AB-2',
  ])('reads "%s"', (text) => {
    expect(CONTENTS_LINE.test(text)).toBe(true);
  });

  it.each([
    'and so on... 5',
    'The address is 10.0.0.1',
    'Name ......... Type',
    'See the list ......... 5 of them',
    '1.6.1.4.1.311',
  ])('passes over "%s"', (text) => {
    expect(CONTENTS_LINE.test(text)).toBe(false);
  });
});

describe('CAPTION', () => {
  it('names a table, a figure, an algorithm, or an exhibit with its number', () => {
    const captions = [
      'Figure 2.1: Message Transfer between Nodes',
      'Fig. 3. Trust levels',
      'Table A-1. Settings',
      'Algorithm 7 ML-KEM.KeyGen',
      'Exhibit 4 A form',
    ];
    expect(captions.filter((text) => CAPTION.test(text))).toEqual(captions);
    const others = [
      'Figures 2 and 3 show it',
      'Table of Contents',
      'Table 4',
      'In Figure 2 we see',
    ];
    expect(others.filter((text) => CAPTION.test(text))).toEqual([]);
  });
});

/** Whether a row is a heading in a document whose text has 12 points. */
const heads = (text: Parameters<typeof row>[0], given: Parameters<typeof row>[2] = {}) =>
  isHeading(row(text, 400, given), 12);

describe('isHeading', () => {
  it('takes a bold row that is a twentieth larger than the text', () => {
    expect(heads('Design principles', { font: 'bold', size: 12.7 })).toBe(true);
    expect(heads('Design principles', { font: 'bold', size: 12.6 })).toBe(false);
  });

  it('takes a bold row of the text’s size only with a number of two parts', () => {
    expect(heads('2.1 Terminology', { font: 'bold' })).toBe(true);
    expect(heads('B.2 Examples', { font: 'bold' })).toBe(true);
    // It can be that of a step.
    expect(heads('1. Open the session', { font: 'bold' })).toBe(false);
    expect(heads('Terminology', { font: 'bold' })).toBe(false);
    expect(heads('2.1 Terminology')).toBe(false);
  });

  it('takes any other row that is a quarter larger than the text', () => {
    // WS-Security 1.0 sets "Appendix D: Notices" in 18 points and no bold font.
    expect(heads('Appendix D: Notices', { size: 15.1 })).toBe(true);
    expect(heads('Appendix D: Notices', { size: 15 })).toBe(false);
  });

  it('takes no row of a program', () => {
    expect(heads('<xs:schema>', { font: 'mono', size: 20 })).toBe(false);
  });

  it('takes no caption and no line of a contents list, however large', () => {
    const large = { font: 'bold', size: 16 };
    expect(heads('Figure 2.1: Message Transfer between Nodes', large)).toBe(false);
    expect(heads('1. INTRODUCTION ............................ 6', large)).toBe(false);
    expect(heads('1. INTRODUCTION', large)).toBe(true);
  });

  it('wants a word, or a letter behind a number', () => {
    const large = { font: 'bold', size: 16 };
    expect(['12', '— 5 —', 'X', 'A)'].filter((text) => heads(text, large))).toEqual([]);
    expect(['No', '4 X'].filter((text) => heads(text, large))).toEqual(['No', '4 X']);
  });

  it('takes the names of two columns for none, but a number apart from its title', () => {
    const large = { font: 'bold', size: 14 };
    expect(
      heads(
        [
          ['Element', 72],
          ['Description', 300],
        ],
        large,
      ),
    ).toBe(false);
    expect(
      heads(
        [
          ['3.2', 72],
          ['Data dictionary', 130],
        ],
        large,
      ),
    ).toBe(true);
  });
});

describe('measure', () => {
  const text = 'Running text that fills the whole width of the page from edge to edge.';

  it('takes for the running text the size that most characters have, not most rows', () => {
    const labels = rowsDown(['a', 'b', 'c', 'd', 'e'], 300, 14, { size: 8 });
    expect(measure([pageOf([...rowsDown([text, text], 700), ...labels])]).body).toBe(12);
    // Over all pages, and to the half point.
    const pages = [
      pageOf([row(text, 700, { size: 9 })]),
      pageOf([row(text, 700, { size: 11.9 })], 2),
      pageOf([row(text, 700, { size: 12.1 })], 3),
    ];
    expect(measure(pages).body).toBe(12);
    expect([11.74, 11.76].map(rounded)).toEqual([11.5, 12]);
  });

  it('finds how far apart the lines of each size stand most often', () => {
    const rows = [
      ...rowsDown([text, text, text, text], 700, 14),
      // The gap between two paragraphs, two times.
      row(text, 630),
      row(text, 602),
      ...rowsDown(['one', 'two', 'three'], 500, 9.4, { size: 8 }),
      // A row alone between others of another size has no neighbour.
      row('Title', 300, { size: 16 }),
    ];
    expect([...measure([pageOf(rows)]).leading]).toEqual([
      [12, 14],
      [8, 9.5],
    ]);
  });

  it('does not measure from one page to the next, or to text of another size', () => {
    const pages = [pageOf([row(text, 60)]), pageOf([row(text, 720)], 2)];
    expect([...measure(pages).leading]).toEqual([]);
    const labels = [500, 470, 440].flatMap((top) => [
      row(text, top),
      row('A label', top - 9, { size: 8 }),
    ]);
    const { leading } = measure([pageOf([...rowsDown([text, text], 700), ...labels])]);
    expect([...leading]).toEqual([[12, 14]]);
  });

  const heading = (title: string, size: number, baseline = 400): PageRow =>
    row(title, baseline, { font: 'bold', size });

  it('lists the sizes of the headings from the largest down', () => {
    const rows = [
      heading('Scope', 14),
      heading('Security', 18),
      heading('Threats', 14),
      heading('Details', 13),
      row(text, 300),
    ];
    expect(measure([pageOf(rows)]).headings).toEqual([18, 14, 13]);
    expect(measure([pageOf([row(text, 300)])]).headings).toEqual([]);
  });

  it('begins with the size of a numbered chapter, and leaves out that of the title page', () => {
    const chapter = pageOf([heading('1.1 Scope', 14), row(text, 300)], 2);
    const title = pageOf([heading('Web Services Security', 26), heading('OASIS Standard', 20)]);
    expect(measure([title, chapter]).headings).toEqual([26, 20, 14]);
    const numbered = pageOf([heading('1 Introduction', 18), ...chapter.rows], 2);
    expect(measure([title, numbered]).headings).toEqual([18, 14]);
    // Of two sizes, the smaller one: 1 is in 18 points, and Appendix A in 16.
    const appendix = pageOf([heading('Appendix A. Notices', 16)], 3);
    expect(measure([title, numbered, appendix]).headings).toEqual([16, 14]);
    expect(measure([title, appendix, numbered]).headings).toEqual([16, 14]);
  });
});
