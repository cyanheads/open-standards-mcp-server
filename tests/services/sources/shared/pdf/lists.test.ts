/**
 * @fileoverview The depth of list items, and paragraphs that are items or belong to one, by where their marks and their text stand.
 * @module tests/services/sources/shared/pdf/lists.test
 */

import { describe, expect, it } from 'vitest';
import { placeItems, splitItems } from '../../../../../src/services/sources/shared/pdf/lists.js';
import type { PageBlock } from '../../../../../src/services/sources/shared/pdf/page-block.js';
import { block, line, printedText, table } from '../../../../helpers/pdf-blocks.js';

const paragraph = (text: string, start = 72, given: { inItem?: boolean } = {}) =>
  block('paragraph', [line(text, { start })], given);
/** An item whose mark stands at `start` and its text 18 points further. */
const item = (text: string, start: number, marker?: string) =>
  block('list_item', [line(text, { start: start + 18 })], { start, ...(marker && { marker }) });

/** Each block as its kind, its depth, its number, and its text. */
const place = (...blocks: PageBlock[]) =>
  placeItems(blocks).map((each) =>
    each.kind === 'table'
      ? 'table'
      : [each.kind, each.depth ?? '-', each.marker ?? '-', printedText(each).trim()].join(' '),
  );

describe('steps', () => {
  it('are items when their numbers follow each other at one place', () => {
    // FIPS 186-5, page 43.
    expect(
      place(
        paragraph('Process:'),
        paragraph('1. N = len(n).'),
        paragraph('2. If N is invalid, stop.'),
        paragraph('(a) Obtain a string.', 90),
        paragraph('(b) Convert it.', 90),
        paragraph('3. Return.'),
      ),
    ).toEqual([
      'paragraph - - Process:',
      'list_item 1 1. N = len(n).',
      'list_item 1 2. If N is invalid, stop.',
      'list_item 2 (a) Obtain a string.',
      'list_item 2 (b) Convert it.',
      'list_item 1 3. Return.',
    ]);
  });

  it('are none when a number stands alone, comes out of turn, or stands elsewhere', () => {
    expect(place(paragraph('1. (q, FR, a)'), paragraph('Text'))).toEqual([
      'paragraph - - 1. (q, FR, a)',
      'paragraph - - Text',
    ]);
    expect(place(paragraph('1. One'), paragraph('3. Three'))[1]).toBe('paragraph - - 3. Three');
    expect(place(paragraph('2. Two'), paragraph('3. Three'))[1]).toBe('paragraph - - 3. Three');
    // Six points apart is one place, and seven are not.
    expect(place(paragraph('1. One'), paragraph('2. Two', 78))[1]).toBe('list_item 1 2. Two');
    expect(place(paragraph('1. One'), paragraph('2. Two', 79))[1]).toBe('paragraph - - 2. Two');
  });

  it('go on from an item that the file has tagged', () => {
    expect(place(item('One', 72, '1.'), paragraph('2. Two'))).toEqual([
      'list_item 1 1. One',
      'list_item 1 2. Two',
    ]);
  });

  it('count (i) as the letter behind (h), and as the first of (ii)', () => {
    const letters = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
    const all = place(...letters.map((letter) => paragraph(`(${letter}) Text`)));
    expect(all).toEqual(letters.map((letter) => `list_item 1 (${letter}) Text`));
    expect(place(paragraph('(i) One'), paragraph('(ii) Two'))).toEqual([
      'list_item 1 (i) One',
      'list_item 1 (ii) Two',
    ]);
  });

  it('can have their number on a line of its own', () => {
    const [first] = placeItems([
      block('paragraph', [line('1.'), line('Obtain a string.', { start: 90 })]),
      paragraph('2. Convert it.'),
    ]);
    expect(first).toMatchObject({ depth: 1, kind: 'list_item', marker: '1.', start: 72 });
    expect(first && printedText(first)).toBe('Obtain a string.');
  });
});

describe('several items in one block', () => {
  const at = (text: string, start: number) => line(text, { start });
  /** Each block as its kind, where its mark stands, its number, and its text. */
  const split = (given: ReturnType<typeof block>) =>
    splitItems(given).map((each) => [
      each.kind,
      each.start ?? '-',
      each.marker ?? '-',
      printedText(each).trim(),
    ]);

  it('are cut at each bullet that begins a line, wherever it stands', () => {
    // SP 800-82 Rev. 3, pages 6 and 220: one tag for a sentence and its list, or for a list and the one inside it.
    const given = block('paragraph', [
      at('Updates in this revision include:', 72),
      at('• Expansion in scope', 90),
      at('from industrial control', 108),
      at('o Cyber cover', 126),
      at('\uf08c Control number', 90),
    ]);
    expect(split(given)).toEqual([
      ['paragraph', '-', '-', 'Updates in this revision include:'],
      ['list_item', 90, '-', 'Expansion in scope\nfrom industrial control'],
      ['list_item', 126, '-', 'Cyber cover'],
      ['list_item', 90, '-', 'Control number'],
    ]);
    expect(split(block('paragraph', [at('• Chemical Sector', 90)]))).toEqual([
      ['list_item', 90, '-', 'Chemical Sector'],
    ]);
  });

  it('are cut at a number that follows the one of the item, or the first of its own', () => {
    // FIPS 140-3 § 10, and FIPS 201-3, page 4.
    const item = block('list_item', [at('adopted in a FIPS', 90), at('c. specified', 72)], {
      marker: 'b.',
      start: 72,
    });
    expect(split(item)).toEqual([
      ['list_item', 72, 'b.', 'adopted in a FIPS'],
      ['list_item', 72, 'c.', 'specified'],
    ]);
    const text = ['4. Identification that', 'a) is issued', 'b) is strong', '5. Agency'];
    const lines = text.map((each, i) => at(each, i === 0 || i === 3 ? 90 : 104));
    expect(split(block('paragraph', lines)).map(([kind, start, marker]) => [kind, start, marker]))
      // The line of the first number is an item, too.
      .toEqual([
        ['list_item', 90, '4.'],
        ['list_item', 104, 'a)'],
        ['list_item', 104, 'b)'],
        ['list_item', 90, '5.'],
      ]);
  });

  it('are none where a line of running text begins with a sign or a number', () => {
    const none = (...texts: string[]) => {
      const given = block('paragraph', texts);
      expect(splitItems(given)).toEqual([given]);
    };
    // SP 800-82 Rev. 3, page 92, FIPS 203, page 51, SP 800-30, page 14, and SP 800-38A, page 25.
    none('and engineering workstations', '– to improve monitoring');
    none('2. NIST, SP 800-2, SP 800-', '3. as published');
    none('risk: (i) framing;', '(ii) evaluating', 'the courses;', '(iv) verifying');
    none('* * * 1 1 0', '* * * 1 1 1');
    none('at the start', 'of each block', 'and the letter', 'o');
    // The next number, but not at the place of the first.
    const given = block('paragraph', [at('1. One', 72), at('2. Two', 79)]);
    expect(splitItems(given)).toEqual([given]);
    const heading = block('heading', ['Uses', '• One']);
    expect(splitItems(heading)).toEqual([heading]);
  });

  it('leave out a bullet that stands alone, and keep a number that does', () => {
    expect(split(block('paragraph', [at('and', 90), at('•', 90)]))).toEqual([
      ['paragraph', '-', '-', 'and'],
    ]);
    expect(split(block('paragraph', [at('1. One', 72), at('2.', 72)]))[1]).toEqual([
      'list_item',
      72,
      '2.',
      '',
    ]);
  });
});

describe('depth', () => {
  it('is that of the item whose text is in the same column, for one without a mark', () => {
    // FIPS 140-2 § 4.5: the file has the second of three bullets outside its tags.
    const unmarked = block('list_item', [line('Multiple-chip', { start: 90 })], {
      isUnmarked: true,
      start: 90,
    });
    expect(place(item('Single-chip', 72), unmarked, item('Standalone', 72))).toEqual([
      'list_item 1 - Single-chip',
      'list_item 1 - Multiple-chip',
      'list_item 1 - Standalone',
    ]);
    // In another column it is inside.
    const inside = block('list_item', [line('Deeper', { start: 108 })], {
      isUnmarked: true,
      start: 108,
    });
    expect(place(item('One', 72), inside)[1]).toBe('list_item 2 - Deeper');
  });

  it('is that of the mark for an item that has one, whatever column its text is in', () => {
    const inner = block('list_item', [line('Inner', { start: 90 })], { marker: 'a.', start: 80 });
    expect(place(item('Outer', 72), inner)).toEqual([
      'list_item 1 - Outer',
      'list_item 2 a. Inner',
    ]);
  });

  it('is how many items a mark stands inside, and falls back with it', () => {
    expect(
      place(
        item('a', 72),
        item('b', 90),
        item('c', 108),
        item('d', 90),
        item('e', 72),
        item('f', 90),
      ),
    ).toEqual([
      'list_item 1 - a',
      'list_item 2 - b',
      'list_item 3 - c',
      'list_item 2 - d',
      'list_item 1 - e',
      'list_item 2 - f',
    ]);
  });

  it('is the same for marks up to six points apart', () => {
    expect(place(item('a', 72), item('b', 78), item('c', 71))).toEqual([
      'list_item 1 - a',
      'list_item 1 - b',
      'list_item 1 - c',
    ]);
    expect(place(item('a', 72), item('b', 79))[1]).toBe('list_item 2 - b');
  });

  it('is that of its item for a paragraph in the column of the text, or tagged inside it', () => {
    expect(
      place(
        item('One', 72),
        paragraph('In the column', 90),
        paragraph('Three points off', 93),
        paragraph('Four points off', 94),
        paragraph('At the margin', 72),
        paragraph('Behind the list', 90),
      ),
    ).toEqual([
      'list_item 1 - One',
      'paragraph 1 - In the column',
      'paragraph 1 - Three points off',
      'paragraph - - Four points off',
      'paragraph - - At the margin',
      'paragraph - - Behind the list',
    ]);
    expect(place(item('One', 72), paragraph('Tagged inside', 120, { inItem: true }))[1]).toBe(
      'paragraph 1 - Tagged inside',
    );
  });

  it('is that of the outer item for a paragraph that goes back to its column', () => {
    expect(
      place(item('One', 72), item('Inner', 90), paragraph('Outer again', 90), item('Next', 90)),
    ).toEqual([
      'list_item 1 - One',
      'list_item 2 - Inner',
      'paragraph 1 - Outer again',
      'list_item 2 - Next',
    ]);
  });

  it('uses the second line when the first one begins at the mark', () => {
    const hanging = block('list_item', [line('One', { start: 72 }), line('more', { start: 90 })], {
      start: 72,
    });
    expect(place(hanging, paragraph('In the column', 90))[1]).toBe('paragraph 1 - In the column');
  });

  it('begins again behind a heading or a line of contents, not behind a table or a footnote', () => {
    const inner = item('Inner', 90);
    expect(place(item('One', 72), block('heading', ['Scope']), inner)[2]).toBe(
      'list_item 1 - Inner',
    );
    expect(place(item('One', 72), table([['a', 'b']]), inner)[2]).toBe('list_item 2 - Inner');
    expect(place(item('One', 72), block('note', ['See.']), inner)[2]).toBe('list_item 2 - Inner');
  });
});
