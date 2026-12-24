/**
 * @fileoverview Pieces of text to lines, and lines to running text. The places are those of real pages where one is named.
 * @module tests/services/sources/shared/pdf/text-lines.test
 */

import { describe, expect, it } from 'vitest';
import {
  dividedWord,
  type HyphenRule,
  joinLines,
  linesOf,
  readRun,
} from '../../../../../src/services/sources/shared/pdf/text-lines.js';
import { line, run } from '../../../../helpers/pdf-blocks.js';

const texts = (lines: readonly { text: string }[]) => lines.map(({ text }) => text);

describe('readRun', () => {
  const at = (str: string, transform: number[]) =>
    readRun({ fontName: 'g_d0_f1', str, transform, width: 30 });

  it('takes the place and the size from the transform', () => {
    expect(at('Scope', [12, 0, 0, 12, 72, 700])).toEqual({
      baseline: 700,
      font: 'g_d0_f1',
      size: 12,
      start: 72,
      text: 'Scope',
      width: 30,
    });
  });

  it('gives text that runs up the margin the coordinates of its own direction', () => {
    // SP 800-207: "This publication is available free of charge from: …", from the bottom up.
    const first = at('This publication', [0, 9, -9, 0, 20, 232]);
    const next = at('is available', [0, 9, -9, 0, 20, 310]);
    expect(first).toMatchObject({ isTurned: true, size: 9 });
    expect([first.baseline, first.start]).toEqual([-20, 232]);
    expect([next.baseline, next.start]).toEqual([-20, 310]);
  });

  it('drops U+0000, and writes U+FFFD for every other control character', () => {
    const codes = (...all: number[]) => String.fromCodePoint(...all);
    // SP 800-34 draws a bullet as U+0083.
    expect(
      at(`a${codes(0)}b${codes(0x83)}c${codes(1)}d${codes(0x7f)}`, [12, 0, 0, 12, 0, 0]).text,
    ).toBe(`ab${codes(0xfffd)}c${codes(0xfffd)}d${codes(0xfffd)}`);
    expect(at('a\tb\nc', [12, 0, 0, 12, 0, 0]).text).toBe('a\tb\nc');
  });
});

describe('linesOf', () => {
  it('begins a line where the text goes down, and puts a space in a gap', () => {
    // Widths are 6 points a letter: "Key" ends at 90.
    const lines = linesOf([
      run('Key', 72, 700),
      run('pair', 93, 700),
      run('check', 117.5, 700),
      run('To check', 72, 686),
    ]);
    expect(texts(lines)).toEqual(['Key paircheck', 'To check']);
    expect(lines[0]).toMatchObject({ baseline: 700, end: 147.5, size: 12, start: 72 });
    expect(lines[1]).toMatchObject({ baseline: 686, end: 120, start: 72 });
  });

  it('puts no second space beside one that the file has', () => {
    const lines = linesOf([run('Key ', 72, 700), run('pair', 110, 700), run(' check', 150, 700)]);
    expect(texts(lines)).toEqual(['Key pair check']);
  });

  it('writes a small raised number behind a number or a letter as a power', () => {
    const power = (base: string, raised: string, rise = 5, size = 8) =>
      texts(
        linesOf([run(`${base}`, 72, 700), run(raised, 72 + base.length * 6, 700 + rise, { size })]),
      )[0];
    expect(power('modulo 2', 'w')).toBe('modulo 2^w');
    expect(power('10', '3')).toBe('10^3');
    expect(power('a string of 2', '384k+32')).toBe('a string of 2^(384k+32)');
    expect(power('set to 2', '−t')).toBe('set to 2^(−t)');
    expect(power('the t', 'th')).toBe('the tth');
    // 85% of the size of the text is no longer small, and 15% of it is no longer raised.
    expect(power('10', '3', 5, 10.1)).toBe('10^3');
    expect(power('10', '3', 5, 10.2)).toBe('103');
    expect(power('10', '3', 1.9)).toBe('10^3');
    expect(power('10', '3', 1.8)).toBe('103');
    // An index stands lower.
    expect(power('H', '0', -3)).toBe('H0');
  });

  it('joins an exponent over a thin space, and keeps the space behind it', () => {
    const lines = linesOf([
      run('k ', 72, 700),
      run('-1', 84, 705, { size: 8 }),
      run(' ', 92, 705, { size: 8 }),
      run('mod n', 100, 700),
    ]);
    expect(texts(lines)).toEqual(['k^(-1) mod n']);
  });

  it('names each raised number with its place, since it can be the mark of a footnote', () => {
    const [first] = linesOf([
      run('is fixed.', 72, 700),
      run('2', 126, 705, { size: 8 }),
      run(' The input', 130, 700),
    ]);
    expect(first).toMatchObject({
      raised: [{ end: 10, number: '2', start: 9 }],
      text: 'is fixed.2 The input',
    });
    const [several] = linesOf([run('modules', 72, 700), run('7, 8', 114, 705, { size: 8 })]);
    // The place holds the signs of a power, too.
    expect(several).toMatchObject({
      raised: [{ end: 14, number: '7, 8', start: 7 }],
      text: 'modules^(7, 8)',
    });
    // A word is no mark, and neither is a number of four digits.
    const [word] = linesOf([run('Bluetooth', 72, 700), run('TM', 126, 705, { size: 8 })]);
    expect(word).not.toHaveProperty('raised');
  });

  it('puts a line on the baseline of its full-size text when a small mark comes first', () => {
    const [first, ...rest] = linesOf([
      run('15', 72, 705, { size: 7 }),
      run('The primes in this column', 80, 700),
      run('correspond', 235, 700),
    ]);
    expect(rest).toEqual([]);
    expect(first).toMatchObject({
      baseline: 700,
      raised: [{ end: 2, number: '15', start: 0 }],
      text: '15The primes in this column correspond',
    });
  });

  it('knows a mark that the file draws after the whole line it stands in', () => {
    // SP 800-88 Rev. 2, page 12.
    const lines = linesOf([
      run('encryption modules validated', 72, 700),
      run('to the current standard', 72, 686),
      run('7', 180, 705, { size: 8 }),
    ]);
    expect(texts(lines)).toEqual(['encryption modules validated', 'to the current standard', '7']);
    expect(lines[2]?.raised).toEqual([{ end: 1, number: '7', start: 0 }]);
    // Alone in its block it is only a number.
    expect(linesOf([run('7', 180, 705, { size: 8 })])[0]).not.toHaveProperty('raised');
  });

  it('puts the pieces of a line in order when the file draws them in another', () => {
    // FIPS 180-4, equation 4.2: brackets, a blank as wide as all of it, letters, signs.
    const drawn = [
      run(')', 299.5, 266, { width: 4 }),
      run('(', 263.8, 266, { width: 4 }),
      run(' ', 263.9, 266, { width: 73 }),
      run('z', 294.2, 266, { width: 5 }),
      run('x', 276.5, 266, { width: 6 }),
      run('∧', 284.1, 266, { width: 7 }),
      run('¬', 267.9, 266, { width: 8 }),
    ];
    const [formula, ...rest] = linesOf(drawn);
    expect(rest).toEqual([]);
    expect(formula).toMatchObject({ end: 303.5, start: 263.8 });
    expect(formula?.text.replaceAll(' ', '')).toBe('(¬x∧z)');
    // Letters that touch get no space from the wide blank.
    const wide = [run('b', 107.8, 700), run(' ', 100.1, 700, { width: 14 }), run('a', 100, 700)];
    expect(texts(linesOf(wide))).toEqual(['ab']);
    // An index drawn before its letter: FIPS 180-4 § 5.3.1, H with 0 below and (0) above.
    const hash = [run('(0)', 80, 705, { size: 7, width: 9 }), run('H', 71, 700, { width: 8 })];
    expect(texts(linesOf([run('The value', 72, 720), ...hash]))).toEqual(['The value', 'H(0)']);
  });

  it('takes an index or an exponent drawn first, or far away, into the line of its letter', () => {
    const small = (text: string, start: number, baseline: number, width: number) =>
      run(text, start, baseline, { size: 7, width });
    // The line is on the baseline of its full-size text.
    const [line, ...rest] = linesOf([small('(0)', 114, 705, 9), run('where H', 72, 700)], 12);
    expect(rest).toEqual([]);
    expect(line).toMatchObject({ baseline: 700, text: 'where H(0)' });
    // The limits of a sum lie under and over its sign.
    const sum = [run('∑', 100, 700, { width: 10 }), run('x', 112, 700), small('i=1', 97, 694, 14)];
    expect(texts(linesOf([...sum, small('n', 103, 706, 4)], 12))).toEqual(['i=1∑n x']);
    // The next line stands closer than an index can, and is no part of the one before.
    const first = [small('i=1', 200, 694, 14), run('x', 120, 700), run('y', 40, 696)];
    expect(texts(linesOf(first, 12))).toEqual(['x i=1', 'y']);
    // Two lines of a fraction are no index.
    expect(texts(linesOf([run('a', 200, 700), run('b', 72, 695)]))).toEqual(['a', 'b']);
  });

  it('writes a power behind any white space, and after a piece without text', () => {
    const joiner = String.fromCodePoint(0x2060);
    const power = [
      run('n', 72, 700),
      run(joiner, 78, 700, { width: 0 }),
      run(' ', 78, 700),
      run(' ', 79, 700),
      run('2 ', 82, 705, { size: 8 }),
      run('bits', 95, 700),
    ];
    expect(texts(linesOf(power))).toEqual([`n${joiner}^2 bits`]);
    const mark = [
      run('is fixed.', 72, 700),
      run('2 ', 126, 705, { size: 8 }),
      run('The', 134, 700),
    ];
    expect(linesOf(mark)[0]?.raised).toEqual([{ end: 10, number: '2', start: 9 }]);
    const empty = [run('Key ', 72, 700), run('', 100, 700), run('pair', 110, 700)];
    expect(texts(linesOf(empty))).toEqual(['Key pair']);
  });

  it('puts a piece that is drawn later into the gap that waits for it', () => {
    // FIPS 180-4 § 2.2.2, page 5.
    const lines = linesOf([
      run('an integer with 0', 72, 700),
      run('n < w', 192, 700),
      run('is defined by', 72, 686),
      run('≤', 180, 700, { width: 7 }),
    ]);
    expect(texts(lines)).toEqual(['an integer with 0 ≤ n < w', 'is defined by']);
  });

  it('looks for the gap in the last forty lines', () => {
    const later = (count: number) => {
      const between = Array.from({ length: count }, (_, i) => run(`line ${i}`, 72, 686 - 14 * i));
      const sign = run('≤', 180, 700, { width: 7 });
      return texts(
        linesOf([run('an integer with 0', 72, 700), run('n < w', 192, 700), ...between, sign]),
      );
    };
    expect(later(39)[0]).toBe('an integer with 0 ≤ n < w');
    expect(later(39)).toHaveLength(40);
    expect(later(40)[0]).toBe('an integer with 0 n < w');
    expect(later(40).at(-1)).toBe('≤');
  });

  it('leaves a piece alone that is far from the others, lies over them, or stands beside a line', () => {
    const first = [run('20', 72, 700), run('24', 400, 700), run('below', 72, 686)];
    expect(texts(linesOf([...first, run('label', 200, 700)]))).toEqual(['20 24', 'below', 'label']);
    // A number drawn twice at one place.
    const same = [run('1 024 2 048', 72, 700), run('1 024 2 048', 72, 700)];
    expect(texts(linesOf(same))).toEqual(['1 024 2 048', '1 024 2 048']);
    // A mark that stands before the line it is drawn after, and one that is drawn first.
    const mark = run('7', 60, 705, { size: 8 });
    expect(texts(linesOf([run('as shown', 72, 700), run('in 2 ways', 72, 686), mark]))).toEqual([
      'as shown',
      'in 2 ways',
      '7',
    ]);
    // One that is drawn before the line it stands in: FIPS 180-4, page 19.
    const early = [run('7', 180, 705, { size: 8 }), run('denoted', 72, 700)];
    expect(texts(linesOf(early, 12))).toEqual(['7', 'denoted']);
    // Nothing stands before it, so there is no gap.
    const after = [run('24', 200, 700), run('below', 72, 686), run('20', 72, 700)];
    expect(texts(linesOf(after))).toEqual(['24', 'below', '20']);
    // An index between two others, which can be that of another line.
    const small = (text: string, start: number) => run(text, start, 705, { size: 7, width: 5 });
    const indexes = [small('(', 80), small('−1)', 92), run('H', 72, 650), small('i', 86)];
    expect(texts(linesOf(indexes, 12))).toEqual(['( −1)', 'H', 'i']);
    // The second of two columns.
    const column = [run('one', 72, 700), run('two', 72, 686), run('three', 300, 700)];
    expect(texts(linesOf(column))).toEqual(['one', 'two', 'three']);
    // A drawing with every label drawn twice.
    const twice = [run('Maintenance', 72, 700), run('Maintenance', 72, 700)];
    expect(texts(linesOf(twice))).toEqual(['Maintenance', 'Maintenance']);
    // Labels of two boxes that touch.
    const boxes = [run('Acquisition', 126, 700), run('Developme', 72, 700)];
    expect(texts(linesOf(boxes))).toEqual(['Acquisition', 'Developme']);
  });

  it('keeps a space that the file sets in a narrow gap, and adds none where letters touch', () => {
    const word = (text: string, start: number) => run(text, start, 700, { width: 30 });
    const space = (start: number) => run(' ', start, 700, { width: 1 });
    // Right to left, with gaps of 1.6 points: narrower than what counts as a space by itself.
    const words = [
      word('array', 135.2),
      space(133.4),
      word('be an', 103.6),
      space(102),
      word('will', 72),
    ];
    expect(texts(linesOf(words))).toEqual(['will be an array']);
    const letters = [word('ze', 102), space(101), word('si', 72)];
    expect(texts(linesOf(letters))).toEqual(['size']);
  });

  it('marks a line break inside a web address', () => {
    const lines = linesOf([
      run('https://doi.org/10.6028/', 72, 700, { isAddress: true }),
      run('NIST.SP.800-207', 72, 686, { isAddress: true }),
      run('is the address', 72, 672),
    ]);
    expect(lines.map(({ tight }) => tight)).toEqual([true, undefined, undefined]);
  });

  it('gives no line for text without a letter to show', () => {
    expect(linesOf([])).toEqual([]);
    expect(linesOf([run(' ', 72, 700), run('', 80, 700)])).toEqual([]);
  });
});

describe('dividedWord', () => {
  it.each([
    ['of the encapsula-', 'tion key', ['encapsula', 'tion']],
    ['a non-crypto-', 'graphic hash', ['non-crypto', 'graphic']],
    ['the NIST-RECOM-', 'MENDED curves', undefined],
    ['RECOM-', 'MENDED', ['RECOM', 'MENDED']],
    ['the Diffie-', 'Hellman key', undefined],
    ['core-', '2.0-os', undefined],
    ['see SP 800-', '57, Part 1', undefined],
    ['mail to ws-', 'services@lists.example', undefined],
    ['the end', 'of a line', undefined],
  ])('finds the word in "%s" and "%s"', (before, after, expected) => {
    expect(dividedWord(before, after)).toEqual(expected);
  });
});

describe('joinLines', () => {
  const join = (texts: string[], isDivided: HyphenRule['isDivided'] = () => false) =>
    joinLines(
      texts.map((text) => ({ text })),
      { isDivided },
    );
  const SOFT = String.fromCodePoint(0xad);

  it('joins lines with one space, and makes one of any run of white space', () => {
    const wide = `the  key${String.fromCodePoint(0xa0)}pair `;
    expect(join([wide, '', '  is\tnew'])).toBe('the key pair is new');
  });

  it('drops a soft hyphen always, and a hyphen only when the document writes the word without', () => {
    expect(join([`encapsula${SOFT}`, 'tion key'])).toBe('encapsulation key');
    expect(join([`a ma${SOFT}trix`])).toBe('a matrix');
    const isDivided: HyphenRule['isDivided'] = (a, b) => `${a}${b}` === 'subdivision';
    expect(join(['a sub-', 'division'], isDivided)).toBe('a subdivision');
    expect(join(['a non-', 'negative integer'], isDivided)).toBe('a non-negative integer');
  });

  it('keeps the space behind a hyphen that stands for a word left out', () => {
    expect(join(['security-', 'or privacy-related'])).toBe('security- or privacy-related');
    expect(join(['see SP 800-', '57, Part 1'])).toBe('see SP 800-57, Part 1');
    expect(join(['pages 10–', '12'])).toBe('pages 10–12');
    expect(join(['a dash -', 'and more'])).toBe('a dash - and more');
  });

  it('puts no space where a web address goes on', () => {
    const lines = [
      line('https://doi.org/10.6028/', { tight: true }),
      line('NIST.SP.800-207'),
      line('now'),
    ];
    expect(joinLines(lines, { isDivided: () => false })).toBe(
      'https://doi.org/10.6028/NIST.SP.800-207 now',
    );
  });
});
