/**
 * @fileoverview Bytes to text: strict UTF-8 first, then what the response and the page say, then Windows-1252 with every one of its punctuation marks.
 * @module tests/services/http/decode-text.test
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeText } from '../../../src/services/http/decode-text.js';

const MARK = [0xef, 0xbb, 0xbf];
/** `café — €` in UTF-8. */
const UTF8 = [0x63, 0x61, 0x66, 0xc3, 0xa9, 0x20, 0xe2, 0x80, 0x94, 0x20, 0xe2, 0x82, 0xac];
/** `é`, which can't stand alone in UTF-8, and `b`. */
const NOT_UTF8 = [0xe9, 0x62];
const decode = (bytes: number[], ...declarations: string[]) =>
  decodeText(Uint8Array.from(bytes), declarations);

describe('UTF-8', () => {
  it.each<[string, string[]]>([
    ['nothing is declared', []],
    ['another character set is declared', ['text/html; charset=ISO-8859-1']],
  ])('is what the bytes are when they can be, though %s', (_, declarations) => {
    expect(decode(UTF8, ...declarations)).toBe('café — €');
  });

  it('loses its byte order mark, and is empty for no bytes', () => {
    expect(decode([...MARK, ...UTF8])).toBe('café — €');
    expect(decode(MARK)).toBe('');
    expect(decode([])).toBe('');
  });

  it('is read behind its mark though it is broken, whatever is declared', () => {
    expect(decode([...MARK, ...UTF8, ...NOT_UTF8], 'text/html; charset=windows-1252')).toBe(
      'café — €\ufffdb',
    );
    // Two bytes of the mark are no mark.
    expect(decode([0xef, 0xbb, 0x62])).toBe('ï»b');
  });

  it('is read where it is declared, broken or not', () => {
    expect(decode(NOT_UTF8, 'text/html; charset=utf-8')).toBe('\ufffdb');
  });
});

describe('other character sets', () => {
  /** 0xE9 is `é` in Windows-1252, `И` in KOI8-R, and `й` in Windows-1251. */
  it.each<[string, string[], string]>([
    ['the Content-Type', ['text/html; charset=koi8-r'], 'И'],
    ['quotes, spaces, and capitals', ['text/html;Charset = "KOI8-R" ; x=1'], 'И'],
    ['the page', ['text/html', '<html><head><meta charset="windows-1251">'], 'й'],
    [
      'the page’s older way',
      ['', '<meta http-equiv="Content-Type" content="text/html; charset=windows-1251">'],
      'й',
    ],
    ['the Content-Type before the page', ['a; charset=koi8-r', '<meta charset=windows-1251>'], 'И'],
    ['the page after a name no runtime knows', ['a; charset=x-none', '<meta charset=koi8-r>'], 'И'],
    ['nothing after two such names', ['a; charset=x-none', '<meta charset="utf-99">'], 'é'],
    ['nothing', ['text/html', '<html>'], 'é'],
  ])('are declared by %s', (_, declarations, expected) => {
    expect(decode(NOT_UTF8, ...declarations)).toBe(`${expected}b`);
  });

  it('have characters of several bytes', () => {
    // `仕様`, "specification".
    expect(decode([0x8e, 0x64, 0x97, 0x6c], 'text/html; charset=Shift_JIS')).toBe('仕様');
  });

  it('keep the control characters that are theirs', () => {
    // 0x93 is a quotation mark in Windows-1252 alone.
    expect(decode([0x93, 0xe9], 'text/plain; charset=iso-8859-2')).toBe('\u0093é');
  });
});

describe('Windows-1252', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const EIGHTIES = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f';
  const NINETIES = '\u0090‘’“”•–—˜™š›œ\u009džŸ';

  it.each([
    [[]],
    // Both names mean it on the web.
    [['text/html; charset=windows-1252']],
    [['text/html; charset=ISO-8859-1']],
  ])('has every byte from 0x80 to 0x9F: declared as %j', (declarations) => {
    const bytes = Array.from({ length: 32 }, (_, i) => 0x80 + i);
    expect(decode(bytes, ...declarations)).toBe(EIGHTIES + NINETIES);
  });

  it('has them where the runtime reads it as Latin-1, as Node 24.0 does', () => {
    vi.stubGlobal(
      'TextDecoder',
      class extends TextDecoder {
        override decode(bytes: Uint8Array): string {
          return this.encoding === 'windows-1252'
            ? Buffer.from(bytes).toString('latin1')
            : super.decode(bytes);
        }
      },
    );
    const bytes = Array.from({ length: 32 }, (_, i) => 0x80 + i);
    expect(decode([...bytes, 0xe9])).toBe(`${EIGHTIES}${NINETIES}é`);
  });

  it('has the letters of Latin-1 above those', () => {
    expect(decode([0xa0, 0xa7, 0xb7, 0xc9, 0xd7, 0xdf, 0xff])).toBe('\u00a0§·É×ßÿ');
  });
});
