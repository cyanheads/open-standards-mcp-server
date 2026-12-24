/**
 * @fileoverview The limits of the PDF reader, files that aren't whole or aren't PDFs, how callers wait for each other, and how it tells a file with tags from one without.
 * @module tests/services/sources/shared/pdf-reader.test
 */

import { setImmediate as nextTurn } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { MOST_BYTES, readPdf } from '../../../../src/services/sources/shared/pdf-reader.js';
import { fixtureBytes } from '../../../helpers/fixtures.js';
import { blockLines, headLine } from '../../../helpers/pdf-pages.js';
import { type SmallText, smallPdf } from '../../../helpers/small-pdf.js';

const URL = 'https://nvlpubs.nist.gov/file.pdf';

const read = (bytes: Uint8Array, signal = new AbortController().signal) =>
  readPdf({ bytes, signal, url: URL });

const sentence = (n: number): SmallText => ({ tag: 'P', text: `This is page ${n}.`, y: 700 });
/** A file of so many pages. Only the last has a sentence, which names it. */
const pagesOf = (count: number) =>
  smallPdf({
    pages: Array.from({ length: count }, (_, i) => (i === count - 1 ? [sentence(count)] : [])),
  });

const DAMAGED = {
  data: { reason: 'source_unavailable', url: URL },
  message: "The publisher's file could not be read as a PDF.",
};

/** The lines of all blocks, in order. */
async function linesOf(bytes: Uint8Array): Promise<string[]> {
  const reading = await read(bytes);
  if (reading.state !== 'read') throw new Error(reading.why);
  return reading.sections.flatMap(blockLines);
}

describe('limits', () => {
  it('reads 1,000 pages and refuses one more', async () => {
    expect(await linesOf(pagesOf(1000))).toEqual(['p1000 text This is page 1000.']);
    expect(await read(pagesOf(1001))).toEqual({ state: 'unreadable', why: 'too_long' });
  });

  it('refuses a file over 25 MB without opening it, and opens one of 25 MB', async () => {
    expect(MOST_BYTES).toBe(26_214_400);
    const over = new Uint8Array(26_214_401);
    expect(await read(over)).toEqual({ state: 'unreadable', why: 'too_large' });
    expect(over.byteLength).toBe(26_214_401);
    // It holds only spaces, which a reader has to open to find out. Zeros would take it four times as long.
    await expect(read(new Uint8Array(26_214_400).fill(0x20))).rejects.toMatchObject(DAMAGED);
  });
});

describe('a file that has no text to give', () => {
  it('says so of pages without text', async () => {
    expect(await read(smallPdf({ pages: [[], []] }))).toEqual({
      state: 'unreadable',
      why: 'no_text',
    });
  });

  it('says so of a scan with the letters of a program laid invisibly over its pictures', async () => {
    expect(await read(fixtureBytes('nist/sp800-16.pdf'))).toEqual({
      state: 'unreadable',
      why: 'no_text',
    });
  });
});

describe('a file that is damaged', () => {
  const page = '<html><body><h1>Service unavailable</h1></body></html>';
  const whole = fixtureBytes('nist/fips198-1.pdf');

  it.each([
    ['an empty body', new Uint8Array()],
    ['a page that says there is an error', new TextEncoder().encode(page)],
    ['a file cut in the middle', whole.slice(0, whole.length / 2)],
    ['a file without its last hundred bytes', whole.slice(0, -100)],
  ])('refuses %s as `source_unavailable`', async (_, bytes) => {
    await expect(read(bytes)).rejects.toMatchObject(DAMAGED);
  });

  it('refuses a file when one of its pages is missing, so that no section looks removed', async () => {
    const pages = [[sentence(1)], undefined, [sentence(3)]];
    await expect(read(smallPdf({ pages }))).rejects.toMatchObject(DAMAGED);
  });

  it('refuses a file that asks for a password', async () => {
    const file = new TextDecoder('latin1').decode(pagesOf(1));
    const key = `<${'ab'.repeat(32)}>`;
    const locked = file.replace(
      'trailer\n<<',
      `trailer\n<< /Encrypt << /Filter /Standard /V 1 /R 2 /P -4 /O ${key} /U ${key} >> /ID [(a) (a)]`,
    );
    expect(locked).not.toBe(file);
    await expect(read(new TextEncoder().encode(locked))).rejects.toMatchObject({
      ...DAMAGED,
      cause: { name: 'PasswordException' },
    });
  });

  it('is told from a mistake of the program while it reads a page', async () => {
    const mistake = new TypeError('A mistake in the program.');
    const layout = {
      get hasRuledTables(): never {
        throw mistake;
      },
    };
    const bytes = smallPdf({ pages: [[{ text: 'It has no tags.', y: 700 }]] });
    const { signal } = new AbortController();
    await expect(readPdf({ bytes, layout, signal, url: URL })).rejects.toBe(mistake);
    // The turn goes on to the next file all the same.
    expect((await read(pagesOf(1))).state).toBe('read');
  });
});

describe('several callers', () => {
  it('reads one file after another, first come first', async () => {
    const done: string[] = [];
    const reading = (name: string, pages: number) =>
      read(pagesOf(pages)).then(() => done.push(name));
    // The first one takes far longer than the others.
    await Promise.all([reading('long', 200), reading('short', 1), reading('last', 1)]);
    expect(done).toEqual(['long', 'short', 'last']);
  });

  it('lets a caller leave while it waits, and reads for those behind it', async () => {
    const leaving = new AbortController();
    const reason = new Error('The caller has gone.');
    const first = read(pagesOf(50));
    const second = read(pagesOf(1), leaving.signal);
    const third = read(pagesOf(1));
    leaving.abort(reason);
    await expect(second).rejects.toBe(reason);
    expect((await first).state).toBe('read');
    expect((await third).state).toBe('read');
  });

  it('stops between two pages when the caller leaves, and gives the turn to the next', async () => {
    const leaving = new AbortController();
    const reason = new Error('The caller has gone.');
    const before = read(pagesOf(1));
    // It has waited for its turn when it is cancelled. Those behind it must still get theirs.
    const long = read(pagesOf(1000), leaving.signal);
    const behind = [read(pagesOf(1)), read(pagesOf(2))];
    await before;
    await nextTurn();
    leaving.abort(reason);
    await expect(long).rejects.toBe(reason);
    expect((await Promise.all(behind)).map(({ state }) => state)).toEqual(['read', 'read']);
  });

  it('refuses a call that was cancelled before it began, and leaves its bytes alone', async () => {
    const reason = new Error('The caller has gone.');
    const bytes = pagesOf(1);
    const size = bytes.byteLength;
    await expect(read(bytes, AbortSignal.abort(reason))).rejects.toBe(reason);
    expect(bytes.byteLength).toBe(size);
  });

  it('gives the turn on after a damaged file', async () => {
    const damaged = read(new Uint8Array());
    const next = read(pagesOf(1));
    await expect(damaged).rejects.toMatchObject(DAMAGED);
    expect((await next).state).toBe('read');
  });
});

describe('tags', () => {
  /** A heading by its tag alone, with 10 letters in tags and as many as given outside. */
  const mixed = (outside: number) =>
    smallPdf({
      pages: [
        [
          { text: 'x'.repeat(outside), y: 720 },
          { tag: 'H1', text: 'Background', y: 700 },
        ],
      ],
    });

  it('goes by the tags when more than half of the text is in them', async () => {
    const reading = await read(mixed(9));
    expect(reading.state === 'read' && reading.sections.map(headLine)).toEqual([
      '# Front matter (front, front) p1',
      '# Background (background, body) p1',
    ]);
  });

  it('goes by the layout when no more than half is, as in a scan with a few tags', async () => {
    const reading = await read(mixed(10));
    expect(reading.state === 'read' && reading.sections.map(headLine)).toEqual([
      '# Front matter (front, body) p1',
    ]);
  });

  it('looks at pages from the whole file, since a cover can lack what the rest has', async () => {
    const cover: SmallText[] = [{ text: 'x'.repeat(40), y: 700 }];
    const rest = Array.from({ length: 15 }, (_, i) => [
      { tag: 'H1', text: `Chapter about ${'abcdefghijklmno'[i]}`, y: 700 },
    ]);
    const reading = await read(smallPdf({ pages: [cover, ...rest] }));
    expect(reading.state === 'read' && reading.sections.slice(0, 2).map(headLine)).toEqual([
      '# Front matter (front, front) p1',
      '# Chapter about a (chapter-about-a, body) p2',
    ]);
  });

  it('keeps the text of a page without tags in a file that has them', async () => {
    const pages = [[sentence(1)], [{ text: 'An insert.', y: 700 }], [sentence(3)]];
    expect(await linesOf(smallPdf({ pages }))).toEqual([
      'p1 text This is page 1.',
      'p2 text An insert.',
      'p3 text This is page 3.',
    ]);
  });
});
