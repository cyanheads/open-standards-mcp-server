/**
 * @fileoverview The marks before the items of a list, and what their numbers count.
 * @module tests/services/sources/shared/pdf/list-marks.test
 */

import { describe, expect, it } from 'vitest';
import {
  numberOf,
  readMark,
  readOrdinal,
} from '../../../../../src/services/sources/shared/pdf/list-marks.js';
import { line } from '../../../../helpers/pdf-blocks.js';

/** Bullets as files have them: with a letter, a private-use character of Word, and one that can't be read. */
const BULLETS = ['•', '▪', '–', '-', 'o', '§', String.fromCodePoint(0xf0b7), '�'];

describe('numberOf', () => {
  it('has no number for a bullet, and keeps any other label', () => {
    expect(BULLETS.map((label) => numberOf(`${label} `))).toEqual(BULLETS.map(() => ''));
    expect(['1. ', '(a)', 'A.', '[12]', 'o.'].map(numberOf)).toEqual([
      '1.',
      '(a)',
      'A.',
      '[12]',
      'o.',
    ]);
  });
});

describe('readMark', () => {
  const read = (text: string) => {
    const marked = readMark(line(text));
    return marked && [marked.number, marked.rest.text];
  };

  it('takes a bullet off, and names no number', () => {
    for (const bullet of BULLETS) {
      expect(read(`${bullet} The key.`)).toEqual([undefined, 'The key.']);
    }
  });

  it.each([
    ['1. Scope', '1.', ' Scope'],
    ['12) Scope', '12)', ' Scope'],
    ['(iii) Scope', '(iii)', ' Scope'],
    ['b. Scope', 'b.', ' Scope'],
    ['[NIST.1] Dworkin', '[NIST.1]', ' Dworkin'],
    ['3.', '3.', ''],
    ['  2. Scope', '2.', ' Scope'],
  ])('takes the number off "%s"', (text, number, rest) => {
    expect(read(text)).toEqual([number, rest]);
  });

  it.each([
    'one way',
    '1.5 volts',
    'e.g. this',
    '2024. A year',
    '-negative',
    '(q, FR, a)',
    'as [1] says',
    '',
  ])('finds no mark in "%s"', (text) => {
    expect(read(text)).toBeUndefined();
  });

  it('moves the places of raised numbers with the text', () => {
    const marked = readMark(line('1. Fixed.2', { raised: [{ end: 10, number: '2', start: 9 }] }));
    expect(marked?.rest).toMatchObject({
      raised: [{ end: 8, number: '2', start: 7 }],
      text: ' Fixed.2',
    });
  });
});

describe('readOrdinal', () => {
  it.each([
    ['1.', [{ style: '1.', value: 1 }]],
    ['(12)', [{ style: '(1)', value: 12 }]],
    ['c)', [{ style: 'a)', value: 3 }]],
    ['ii.', [{ style: 'i.', value: 2 }]],
    ['XII.', [{ style: 'I.', value: 12 }]],
    // The ninth letter, or the first Roman number.
    [
      '(i)',
      [
        { style: '(a)', value: 9 },
        { style: '(i)', value: 1 },
      ],
    ],
    [
      'V.',
      [
        { style: 'A.', value: 22 },
        { style: 'I.', value: 5 },
      ],
    ],
    ['xiii.', []],
    ['[12]', []],
    ['ab.', []],
    ['', []],
  ])('reads "%s"', (number, expected) => {
    expect(readOrdinal(number)).toEqual(expected);
  });
});
