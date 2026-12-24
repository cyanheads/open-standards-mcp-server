/**
 * @fileoverview Documents typed for a printer by a small typist: the sections, paragraphs, and lists that went in have to come out, wherever a page ended. Lines of any kind lose no word, and a long document costs no more for each line than a short one.
 * @module tests/fuzz/page-text
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { readPagedHtml, readPagedText } from '../../src/services/sources/shared/page-text.js';
import { documentWords, printedText, printedWords } from '../helpers/printed-page.js';

const source = { title: 'Listed title', url: 'https://example.org/doc' };

const WORDS =
  'memo gives each host some way to read what other hosts wrote before them and says which lines were kept or sent again after long delays while nothing else changed anywhere near'.split(
    ' ',
  );
const capital = ([first = '', ...rest]: readonly string[]) =>
  [first.charAt(0).toUpperCase() + first.slice(1), ...rest].join(' ');
const words = (minLength: number, maxLength: number) =>
  fc.array(fc.constantFrom(...WORDS), { minLength, maxLength }).map(capital);

interface Part {
  items: string[];
  /** Whether the RFC Editor marked its heading. */
  marked: boolean;
  /** 0 adds a section at the level of the one before, 1 below it, and 2 above it. */
  move: 0 | 1 | 2;
  text: string[];
  title: string;
}
const part: fc.Arbitrary<Part> = fc.record({
  items: fc.array(words(9, 30), { maxLength: 3 }),
  marked: fc.boolean(),
  move: fc.constantFrom(0, 1, 1, 2),
  text: fc.array(
    words(9, 60).map((text) => `${text}.`),
    { minLength: 1, maxLength: 4 },
  ),
  // Few titles, so that several sections have the same one, as "Purpose" is in RFC 905.
  title: fc.constantFrom(
    'Purpose',
    'Procedure',
    'Use of flow control',
    'Model',
    'Format of a line',
  ),
});

/** The numbers of the sections, by how each one moves. */
function numbersOf(parts: readonly Part[]): string[] {
  let open: number[] = [];
  return parts.map(({ move }) => {
    if (open.length === 0) open = [1];
    else if (move === 1 && open.length < 3) open = [...open, 1];
    else {
      const kept = move === 2 && open.length > 1 ? open.slice(0, -1) : open;
      open = [...kept.slice(0, -1), (kept.at(-1) ?? 0) + 1];
    }
    return open.join('.');
  });
}

/** Breaks a text into lines of at most 72 columns. */
function typed(text: string, first: string, indent: string): string[] {
  const lines = [first];
  for (const word of text.split(' ')) {
    const line = lines.at(-1) ?? '';
    const isEmpty = line === first || line === indent;
    if (!isEmpty && line.length + 1 + word.length > 72) lines.push(indent + word);
    else lines[lines.length - 1] = isEmpty ? line + word : `${line} ${word}`;
  }
  return lines;
}

interface TypedLine {
  number?: string;
  text: string;
}

function typeDocument(parts: readonly Part[], hasContents: boolean): TypedLine[] {
  const numbers = numbersOf(parts);
  const lines: TypedLine[] = [{ text: 'A. Author' }, { text: '' }];
  const add = (...texts: string[]) => lines.push(...texts.map((text) => ({ text })));
  if (hasContents) {
    add('Table of Contents', '');
    for (const [i, { title }] of parts.entries()) {
      add(`   ${numbers[i]}.  ${title} ${'.'.repeat(30)} ${i + 1}`);
    }
    add('');
  }
  for (const [i, { items, marked, text, title }] of parts.entries()) {
    const number = numbers[i] ?? '';
    lines.push({ text: `${number}.  ${title}`, ...(marked && { number }) });
    add('');
    for (const paragraph of text) add(...typed(paragraph, '   ', '   '), '');
    for (const item of items) add(...typed(item, '   o  ', '      '), '');
  }
  return lines;
}

/** Puts a footer and a header between pages of so many lines. No page ends in the first of an item's lines: the reader parts those. */
function paginate(lines: readonly TypedLine[], sizes: readonly number[]): TypedLine[][] {
  const pages: TypedLine[][] = [];
  for (let at = 0, page = 1; at < lines.length; page++) {
    let size = sizes[(page - 1) % sizes.length] ?? lines.length;
    const [last, next] = [lines[at + size - 1], lines[at + size]];
    if (last?.text.startsWith('   o  ') && next?.text !== '') size--;
    pages.push([
      ...(page === 1 ? [] : [{ text: '' }, { text: 'RFC 9999      A Protocol      May 1980' }]),
      { text: '' },
      ...lines.slice(at, at + size),
      { text: '' },
      { text: `Author                                          [Page ${page}]` },
    ]);
    at += size;
  }
  return pages;
}

const asHtml = (pages: readonly TypedLine[][]) =>
  pages
    .map((lines, i) => {
      const id = i === 0 ? '' : `<span id="page-${i + 1}" ></span>`;
      const printed = lines.map(({ number, text }) =>
        number === undefined
          ? text
          : `<span class="h2"><a class="selflink" id="section-${number}" href="#section-${number}">${number}</a>${text.slice(number.length)}</span>`,
      );
      return `<pre class='newpage'>${id}${printed.join('\n')}</pre>`;
    })
    .join('\n<hr class="noprint"/>');

describe('a typed document', () => {
  it('has its sections, paragraphs, and items again, wherever its pages end', () => {
    let insideText = 0;
    let withContents = 0;
    fc.assert(
      fc.property(
        fc.array(part, { minLength: 3, maxLength: 9 }),
        fc.boolean(),
        fc.array(fc.integer({ min: 5, max: 40 }), { minLength: 1, maxLength: 4 }),
        (parts, hasContents, sizes) => {
          const numbers = numbersOf(parts);
          const pages = paginate(typeDocument(parts, hasContents), sizes);
          if (hasContents) withContents++;
          if (pages.some((lines) => /^ {3}.*[a-z]$/.test(lines.at(-3)?.text ?? ''))) insideText++;

          const text = pages.map((lines) => lines.map((line) => line.text).join('\n')).join('\n\f');
          const pageOf = (i: number) => {
            const heading = `${numbers[i]}.  ${parts[i]?.title}`;
            return pages.findIndex((lines) => lines.some((line) => line.text === heading)) + 1;
          };
          const read = [readPagedText(text, source), readPagedHtml(asHtml(pages), source)];
          for (const [form, { sections }] of read.entries()) {
            const found = sections.filter(({ number }) => number !== undefined);
            expect(
              found.map(({ id, heading, level, parent, url }) => [id, heading, level, parent, url]),
            ).toEqual(
              parts.map(({ marked, title }, i) => {
                const number = numbers[i] ?? '';
                const page = pageOf(i);
                const landing = marked ? `#section-${number}` : page > 1 ? `#page-${page}` : '';
                return [
                  number,
                  title,
                  number.split('.').length,
                  number.includes('.') ? number.replace(/\.\d+$/, '') : undefined,
                  source.url + (form === 0 ? '' : landing),
                ];
              }),
            );
            expect(found.map(({ blocks }) => blocks.map(({ kind, text }) => [kind, text]))).toEqual(
              parts.map(({ items, text }) => [
                ...text.map((paragraph) => ['paragraph', paragraph]),
                ...items.map((item) => ['list_item', item]),
              ]),
            );
          }
        },
      ),
      { numRuns: 400 },
    );
    expect(insideText).toBeGreaterThan(100);
    expect(withContents).toBeGreaterThan(100);
  });
});

/** Pieces of lines that some rule looks for. */
const piece = fc.constantFrom(
  ...[
    '',
    ' ',
    '   ',
    '      ',
    '                      ',
    '\t',
    '1.',
    '2.',
    '3.1',
    'A.',
    'II.',
    'o',
    '-',
    '(a)',
  ],
  ...[
    '[RFC1]',
    '[2]',
    '-----',
    '+---+',
    '|',
    '::=',
    '....',
    '. . . .',
    '  7',
    '12',
    '=',
    ';',
    '{',
    '&',
    '<b>',
  ],
  ...[
    'Contents',
    'Table of Contents',
    'Figures',
    'Abstract',
    'References',
    'Appendix B',
    'Chapter 1 --',
  ],
  ...[
    'words',
    'of some length',
    'Title Case',
    'CAPITALS HERE',
    'multi-',
    'Ends here.',
    'Ünïcode',
    '日本',
  ],
);
const line = fc.oneof(
  { weight: 1, arbitrary: fc.constant('') },
  {
    weight: 3,
    arbitrary: fc.array(piece, { minLength: 1, maxLength: 7 }).map((all) => all.join(' ')),
  },
);
/** Words that no heading gains from a table of contents: numbers and the letters of parts can be added. */
const plain = (all: readonly string[]) => all.filter((word) => /\p{L}{3}/u.test(word));

describe('lines of any kind', () => {
  it('lose no word, on one page', () => {
    fc.assert(
      fc.property(fc.array(line, { minLength: 1, maxLength: 60 }), (lines) => {
        const text = lines.join('\n');
        fc.pre(/\S/.test(text));
        const { sections } = readPagedText(text, source);
        expect(plain(documentWords(sections))).toEqual(plain(printedWords(text)));
        const ids = sections.map(({ id }) => id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const { id, level, parent } of sections) {
          const above = sections.find((section) => section.id === parent);
          expect([id, level]).toEqual([id, (above?.level ?? 0) + 1]);
        }
      }),
      { numRuns: 1500 },
    );
  });

  it('are the same in HTML as in a text file', () => {
    const escaped = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
    fc.assert(
      fc.property(fc.array(line, { minLength: 1, maxLength: 40 }), (lines) => {
        const text = lines.join('\n');
        fc.pre(/\S/.test(text));
        const html = `<pre>${escaped(text)}</pre>`;
        expect(printedText(html)).toBe(text);
        expect(readPagedHtml(html, source)).toEqual(readPagedText(text, source));
      }),
      { numRuns: 500 },
    );
  });
});

/** The document, and the least CPU time of three runs in milliseconds. A run on a busy machine takes more, and never less. */
function readTimed(text: string) {
  const runs = Array.from({ length: 3 }, () => {
    const before = process.cpuUsage();
    const document = readPagedText(text, source);
    const { system, user } = process.cpuUsage(before);
    return { cost: (system + user) / 1000, document };
  });
  return runs.reduce((least, run) => (run.cost < least.cost ? run : least));
}

describe('the cost of a document', () => {
  const repeated = (text: string, times: number) => text.repeat(times);
  const LINE = '   some words in a line of text that is about as long as a line of-\n';
  const contents = (entries: number) =>
    Array.from({ length: entries }, (_, i) => `  ${i + 1}.  Title ${i} ........ ${i + 1}\n`).join(
      '',
    );

  // Each has another number of lines or columns, and another outcome that shows it was read to its end.
  it.each<[string, number, (size: number) => string, (size: number) => (string | number)[]]>([
    [
      'one page of lines without a blank one',
      6_000,
      (size) => repeated(LINE, size),
      (size) => [1, 1, 'paragraph', 64 * size],
    ],
    [
      'one line',
      25_000,
      (size) => repeated('ab ', size / 2) + repeated('x', size / 2),
      (size) => [1, 1, 'paragraph', 2 * size],
    ],
    [
      'one line of numbers and gaps',
      25_000,
      (size) => `1. A${repeated('    1. A', size / 8)}`,
      (size) => [1, 1, 'code', size + 4],
    ],
    [
      'paragraphs',
      5_000,
      (size) => repeated('   Words are read in lines.\n\n', size),
      (size) => [1, size, 'paragraph', 24 * size],
    ],
    [
      'entries of a table with one title',
      2_500,
      (size) =>
        `Contents\n${repeated('  1. Same .... 5\n', size)}\n${repeated('1. Same\n\n', size)}`,
      () => [],
    ],
    [
      'entries and their headings',
      240,
      (size) =>
        `Contents\n${contents(size)}\n${Array.from({ length: size }, (_, i) => `${i + 1}.  Title ${i}\n\n   Text.\n\n`).join('')}`,
      (size) => [size + 1],
    ],
    [
      'pages',
      2_500,
      (size) => repeated('RFC 1  A Protocol\n\n   Words are read.\n\n[Page 1]\n\f', size),
      (size) => [1, size],
    ],
  ])('grows with its length: %s', (_, small, make, expected) => {
    const costs = [small, 4 * small].map((size) => {
      const {
        cost,
        document: { sections },
      } = readTimed(make(size));
      const [first] = sections[0]?.blocks ?? [];
      const outcome = [
        sections.length,
        sections[0]?.blocks.length,
        first?.kind,
        sections[0]?.blocks.reduce((sum, { text }) => sum + text.length, 0),
      ];
      const wanted = expected(size);
      expect(outcome.slice(0, wanted.length)).toEqual(wanted);
      return cost;
    });
    // Four times the length costs four times as much, and sixteen times as much when it grows with the square.
    const [once = 0, fourfold = 0] = costs;
    expect(once).toBeGreaterThan(0);
    expect(fourfold / once).toBeLessThan(9);
  });

  it('leaves room on the stack for a page of 120,000 lines', () => {
    const { sections } = readPagedText(repeated(LINE, 120_000), source);
    expect(sections.map(({ blocks }) => blocks.map(({ text }) => text.length))).toEqual([
      [64 * 120_000],
    ]);
  });
});
