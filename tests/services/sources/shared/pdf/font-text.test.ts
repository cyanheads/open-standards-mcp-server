/**
 * @fileoverview Characters that mean something only in their font. The expected ones are read from Adobe's Symbol encoding.
 * @module tests/services/sources/shared/pdf/font-text.test
 */

import { describe, expect, it } from 'vitest';
import {
  markDoubledLetters,
  needsFontName,
  readSymbols,
} from '../../../../../src/services/sources/shared/pdf/font-text.js';
import { run } from '../../../../helpers/pdf-blocks.js';

const at = (...codes: number[]) => String.fromCodePoint(...codes);

describe('readSymbols', () => {
  it.each([
    [0xf020, ' '],
    [0xf022, '∀'],
    [0xf061, 'α'],
    [0xf077, 'ω'],
    [0xf07e, '∼'],
    [0xf0a3, '≤'],
    [0xf0b3, '≥'],
    [0xf0bb, '≈'],
    [0xf0c5, '⊕'],
    [0xf0ce, '∈'],
    [0xf0d8, '¬'],
    [0xf0d9, '∧'],
    [0xf0da, '∨'],
    [0xf0e5, '∑'],
    [0xf0ef, '⎪'],
    [0xf0f1, '〉'],
    [0xf0f2, '∫'],
    [0xf0fe, '⎭'],
  ])('writes code %s of Symbol as Unicode has it', (code, expected) => {
    expect(readSymbols(`x${at(code)}y`, 'Symbol')).toBe(`x${expected}y`);
  });

  it('leaves a code that the encoding does not have', () => {
    for (const code of [0xf07f, 0xf09f, 0xf0f0]) {
      expect(readSymbols(at(code), 'Symbol')).toBe(at(code));
    }
  });

  it('knows the font by its name, with the prefix of a subset or a style', () => {
    for (const font of [
      'Symbol',
      'SymbolMT',
      'ABCDEE+Symbol',
      'ABCDEE+SymbolMT',
      'Symbol,Italic',
    ]) {
      expect(readSymbols(at(0xf0c5), font)).toBe('⊕');
    }
    // A bullet of another font stays private-use, so that the reader is told.
    for (const font of ['Wingdings', 'SymbolNeu', 'MySymbol', undefined]) {
      expect(readSymbols(at(0xf0c5), font)).toBe(at(0xf0c5));
    }
  });

  it('writes the pieces of tall brackets in any font', () => {
    const pieces = at(0xf8e6, 0xf8eb, 0xf8ec, 0xf8ed, 0xf8ee, 0xf8f4, 0xf8f6, 0xf8fb, 0xf8fe);
    expect(readSymbols(pieces, 'Times')).toBe('⏐⎛⎜⎝⎡⎪⎞⎦⎭');
    expect(readSymbols(at(0xf8e4, 0xf8ff), 'Times')).toBe(at(0xf8e4, 0xf8ff));
  });
});

describe('needsFontName', () => {
  it('asks for the name only for the codes of a symbol font', () => {
    expect([0xf01f, 0xf020, 0xf0fe, 0xf0ff].map((code) => needsFontName(`a${at(code)}`))).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(needsFontName('a ⊕ b')).toBe(false);
  });
});

describe('markDoubledLetters', () => {
  const texts = (runs: ReturnType<typeof run>[]) =>
    markDoubledLetters(runs).map(({ text }) => text);

  it('writes U+FFFD for each pair of a font that gives every formula letter twice', () => {
    // FIPS 186-5, page 24: "0 < k < n".
    expect(texts([run('0 < 𝑑𝑑 < 𝑛𝑛', 72, 700), run('𝑘𝑘𝑘𝑘', 72, 686)])).toEqual(['0 < � < �', '��']);
  });

  it('leaves a font alone that has one letter by itself, wherever it stands', () => {
    expect(texts([run('𝑑𝑑', 72, 700), run('𝑛', 72, 686)])).toEqual(['𝑑𝑑', '𝑛']);
    expect(texts([run('𝑑𝑑', 72, 700), run('𝑛', 72, 686, { font: 'f2' })])).toEqual(['�', '𝑛']);
  });

  it('leaves plain letters alone', () => {
    expect(texts([run('𝑑𝑑', 72, 700), run('too well', 72, 686)])).toEqual(['�', 'too well']);
  });
});
