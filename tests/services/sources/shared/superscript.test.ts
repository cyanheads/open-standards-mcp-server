/**
 * @fileoverview Raised text in plain text: a power keeps its meaning, and every other raised text is left as it is.
 * @module tests/services/sources/shared/superscript
 */

import { describe, expect, it } from 'vitest';
import { superscript } from '../../../../src/services/sources/shared/superscript.js';

const MINUS = String.fromCodePoint(0x2212);
const SOFT_HYPHEN = String.fromCodePoint(0xad);

describe('superscript', () => {
  it.each([
    ['a number over a digit', '2', '62', '^62'],
    ['a number over a letter', 'x', '2', '^2'],
    ['a number over a round bracket', '(a+b)', '2', '^2'],
    ['a number over a square bracket', 'a[0]', '2', '^2'],
    ['a variable of one letter', '2', 'n', '^n'],
    ['a sign', '2', '-57', '^(-57)'],
    ['a minus sign that is no hyphen', '10', `${MINUS}3`, `^(${MINUS}3)`],
    ['a plus sign', '10', '+3', '^(+3)'],
    ['a sum that starts with a variable', '2', 'n-1', '^(n-1)'],
    ['a sum that starts with a number', '2', '8*n', '^(8*n)'],
    ['white space around the number', '10', ' 3\n', '^3'],
    ['a character without width before it', `2${SOFT_HYPHEN}`, '14', '^14'],
    ['a word over a number', '2', 'bits', '^bits'],
    ['words over a number', '2', 'bits - 1', '^(bits - 1)'],
    ['a name with a digit in it over a number', '× 2', 'e2', '^e2'],
    ['a name with an underscore over a number', '2', 'n_max', '^(n_max)'],
    ['a word over a hexadecimal number', 'than 0x10', 'length', '^length'],
    ['words that have their own brackets', '256', '(3 − counter)', '^(3 − counter)'],
    ['words with brackets around some of them', '2', '(ℎ+𝑎)/2', '^((ℎ+𝑎)/2)'],
    ['words of which the bracket closes later', '2', '(ℎ', '^(ℎ'],
  ])('writes %s as a power', (_, before, raised, written) => {
    expect(superscript(before, raised)).toBe(written);
  });

  it.each([
    ['the ending of an ordinal', '1', 'st'],
    ['the ending of an ordinal in capitals', '4', 'TH'],
    ['the ending of the second', '2', 'nd'],
    ['the ending of the third', '3', 'rd'],
    ['a mark', 'Bluetooth', '®'],
    ['a word over a word', 'value', 'bits'],
    ['a word over a name that ends in a digit', 'T2', 'low'],
    ['a word over a name with a number sign', 'name#0', 'FO30'],
    ['a word over a number and a space', '2 ', 'bits'],
    ['the mark of a note', 'in 2109', '[note 4]'],
    ['a trade mark', '95', 'TM'],
    ['a number after a space', '10 ', '3'],
    ['a number after a comma', 'as shown,', '3'],
    ['a number after a curly bracket', '{x}', '2'],
    ['a number with nothing before it', '', '1'],
    ['a sign without a number', 'a', '+'],
    ['nothing', '2', ' '],
  ])('leaves %s as it is', (_, before, raised) => {
    expect(superscript(before, raised)).toBe(raised);
  });

  describe('on pages that write powers with two asterisks', () => {
    it.each([
      ['a number', '2', '53', '**53'],
      ['words over a number', '2', 'bits - 1', '**(bits - 1)'],
      ['a variable over a letter', 'x', 'n', '**n'],
    ])('writes %s', (_, before, raised, written) => {
      expect(superscript(before, raised, '**')).toBe(written);
    });

    it.each([
      ['a word over a word', 'value', 'bits'],
      ['the ending of an ordinal', '5', 'th'],
      ['a mark over a number', '2', '®'],
    ])('leaves %s as it is', (_, before, raised) => {
      expect(superscript(before, raised, '**')).toBe(raised);
    });
  });
});
