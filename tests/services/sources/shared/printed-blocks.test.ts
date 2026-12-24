import { describe, expect, it } from 'vitest';
import { readLayout } from '../../../../src/services/sources/shared/printed-blocks.js';

/** The blocks of some printed lines, on a page whose text stands three columns in. */
const read = (...lines: string[]) =>
  readLayout(lines, 3, false).map(({ kind, terms, text }) => [kind, ...(terms ?? []), text]);

describe('readLayout', () => {
  // RFC 713 is typed 52 columns wide.
  it('reads sentences as text on a page that is narrower than others', () => {
    const lines = [
      'This section considers a possible scheme for extending',
      'the concept of a data translator into a multi-purpose data',
      'transfer mechanism.',
    ];
    expect(read(...lines)).toEqual([['paragraph', lines.join(' ')]]);
  });

  it.each([
    [
      'a poem',
      [
        '   The time has come to speak of nets,',
        '   And of the queues',
        '   That never end at night.',
      ],
    ],
    [
      'a list of short lines',
      ['   LAST', '   Arguments: none of the ones above', '   Restrictions: a few of them.'],
    ],
    ['code', ['   if (a == b) return the value of x', '   else the value of y;']],
    ['formulas', ['   Key1 := H(K1, 0x01) + N1.2 * 7', '   Key2 := H(K2, 0x02) + N2.2 * 7.']],
  ])('keeps the lines of %s', (_, lines) => {
    const text = lines.map((line) => line.trim()).join('\n');
    expect(read(...lines)).toEqual([['code', text]]);
  });

  // RFC 5280 § 4.2.1.11, where a new page took the blank line.
  it('parts a sentence from the definition right below it', () => {
    const [rule, code] = [
      'Conforming CAs MUST mark this extension as critical.',
      'id-ce-policyConstraints OBJECT IDENTIFIER ::=  { id-ce 36 }',
    ];
    expect(read(`   ${rule}`, `   ${code}`)).toEqual([
      ['paragraph', rule],
      ['code', code],
    ]);
    expect(read('   -- the constraints', `   ${code}`)).toEqual([
      ['code', `-- the constraints\n${code}`],
    ]);
  });

  describe('a term with its description below', () => {
    // RFC 2616 § 14.9.1.
    it('may have the first line of that a column deeper', () => {
      expect(
        read(
          '   no-cache',
          '       If the no-cache directive does not specify a field-name, then a',
          '      cache MUST NOT use the response to satisfy a subsequent request',
          '      without successful revalidation.',
        ),
      ).toEqual([
        [
          'definition',
          'no-cache',
          'no-cache\nIf the no-cache directive does not specify a field-name, then a cache MUST NOT use the response to satisfy a subsequent request without successful revalidation.',
        ],
      ]);
    });

    // RFC 6749 § 4.2.2.
    it('may have a semicolon at the end of a line of words', () => {
      expect(
        read(
          '   scope',
          '         OPTIONAL, if identical to the scope requested by the client;',
          '         otherwise, REQUIRED.',
        ),
      ).toEqual([
        [
          'definition',
          'scope',
          'scope\nOPTIONAL, if identical to the scope requested by the client; otherwise, REQUIRED.',
        ],
      ]);
    });

    it.each([
      ['a comment', '   h16', '            ; 16 bits of address represented in hexadecimal'],
      [
        'a call',
        '   IF a response comes THEN',
        '        pause(time from the TTL field of the response);',
      ],
    ])('is no statement of code: %s', (_, first, second) => {
      expect(read(first, second)[0]?.[0]).toBe('code');
    });
  });

  /** The fields of each block, for lists. */
  const items = (...lines: string[]) =>
    readLayout(lines, 3, false).map(({ kind, depth, marker, text }) => [kind, depth, marker, text]);

  it('parts items of one kind that have no blank line between them', () => {
    expect(
      items(
        '   1. The first step has a line that is long enough to be full, and',
        '      it goes on below.',
        '   2. The second step.',
        '   10) The third step.',
      ),
    ).toEqual([
      [
        'list_item',
        1,
        '1.',
        'The first step has a line that is long enough to be full, and it goes on below.',
      ],
      ['list_item', 1, '2.', 'The second step.'],
      ['list_item', 1, '10)', 'The third step.'],
    ]);
  });

  it('is one item with another list in it that has no blank line before it', () => {
    const [outer, inner] = [
      'The outer item has a line that is long enough to be full and',
      '-  goes on in an inner one.',
    ];
    expect(items(`   -  ${outer}`, `      ${inner}`)).toEqual([
      ['list_item', 1, undefined, `${outer} - goes on in an inner one.`],
    ]);
  });

  // RFC 283 has it for a bullet, but in RFC 4861 § 4.2 it is the name of a flag, beside `M`.
  it('keeps a capital O for its mark', () => {
    expect(items('   O  Read it.')).toEqual([['list_item', 1, 'O', 'Read it.']]);
  });

  it.each([
    ['   o  Read it.', [1, undefined]],
    ['   *  Read it.', [1, undefined]],
    ['   -  Read it.', [1, undefined]],
    ['   +  Read it.', [1, undefined]],
    ['      o  Read it.', [2, undefined]],
    ['         (iii) Read it.', [3, '(iii)']],
    ['   b) Read it.', [1, 'b)']],
    ['   [7]  Read it.', [1, '[7]']],
  ])(
    'has the depth of an item, and its mark unless that is a bullet: "%s"',
    (line, [depth, marker]) => {
      expect(items(line)).toEqual([['list_item', depth, marker, 'Read it.']]);
    },
  );

  // RFC 7540 § 6.8 and RFC 5545.
  it.each([
    ['an application-', 'level protocol', 'an application-level protocol'],
    ['the up-', 'to-date copy', 'the up-to-date copy'],
    ['a security-', 'or privacy-sensitive field', 'a security- or privacy-sensitive field'],
    ['a one-', 'and two-way link', 'a one- and two-way link'],
    ['a sign -', 'and more', 'a sign - and more'],
  ])('joins "%s" and "%s"', (end, next, joined) => {
    const [first, last] = ['The whole of this line is as long as it can get with', 'inside it.'];
    expect(read(`   ${first} ${end}`, `   ${next} ${last}`)).toEqual([
      ['paragraph', `${first} ${joined} ${last}`],
    ]);
  });

  it('is text when no next word would have fitted within 63 columns', () => {
    // 3 + 50 + 1 + 10 columns is one more than 63, and with 49 it is 63.
    const second = `   ${'y'.repeat(10)} is the first word below`;
    expect(read(`   ${'x'.repeat(50)}`, second)[0]?.[0]).toBe('paragraph');
    expect(read(`   ${'x'.repeat(49)}`, second)[0]?.[0]).toBe('code');
  });

  it('is text when three lines are full for each one that is not', () => {
    // Each begins with a word of one letter, which would have fitted after the short line only.
    const [full, short, last] = [`   a ${'x'.repeat(58)}`, '   a short line', '   a last one'];
    expect(read(full, short, full, full, last)[0]?.[0]).toBe('paragraph');
    expect(read(full, short, full, last)[0]?.[0]).toBe('code');
  });

  describe('a reference in brackets', () => {
    const cite = (line: string, second = '   as the sections below it say.') =>
      items(line, second)[0];

    it.each([
      [
        'a citation',
        '[RFC6066] extends the handshake of the protocol in several',
        ['paragraph', undefined],
      ],
      [
        'a wide gap',
        '[RFC6066]  Eastlake, D., "Transport Layer Security Extensions",',
        ['list_item', '[RFC6066]'],
      ],
      [
        'a short mark before a capital',
        '[2] Not usable in any of the versions of this protocol here',
        ['list_item', '[2]'],
      ],
      [
        'a short mark before a word',
        '[2] and the versions of this protocol that came later on than it',
        ['paragraph', undefined],
      ],
      [
        'two letters',
        '[AB] Not usable in any of the versions of this protocol here',
        ['paragraph', undefined],
      ],
    ])('is a mark or the first word: %s', (_, line, [kind, marker]) => {
      expect([cite(`   ${line}`)?.[0], cite(`   ${line}`)?.[2]]).toEqual([kind, marker]);
    });

    it('is a mark over a hanging indentation, and in a list of references', () => {
      const line = '   [RFC6066] Eastlake, D., "Transport Layer Security (TLS) and more';
      expect(cite(line, '      Extensions", January 2011.')?.[2]).toBe('[RFC6066]');
      expect(cite(line)?.[2]).toBeUndefined();
      expect(readLayout([line, '   Extensions", January 2011.'], 3, true)[0]?.marker).toBe(
        '[RFC6066]',
      );
    });
  });

  it('reads lines with an even right edge as text up to gaps of three, and as a table from four', () => {
    const set = (gap: string) =>
      read(
        `   The kinds of errors that this class${gap}detects are the loss of a unit`,
        `   and its delivery out of sequence,${gap}and each of them has a place in`,
        `   the tables of the next section,${gap}where the timers are listed first`,
        '   and the units after them.',
      ).map(([kind]) => kind);
    expect(set('   ')).toEqual(['paragraph']);
    expect(set('    ')).toEqual(['code']);
  });

  it('reads a term with its description beside it', () => {
    expect(
      read(
        '   octet    A group of eight bits that is sent and read as one piece',
        '            of data.',
      ),
    ).toEqual([
      [
        'definition',
        'octet',
        'octet\nA group of eight bits that is sent and read as one piece of data.',
      ],
    ]);
  });

  it('reads a term behind a number, with its mark and depth', () => {
    expect(readLayout(['      2) Padding', '         Octets that say nothing.'], 3, false)).toEqual(
      [
        {
          kind: 'definition',
          depth: 2,
          marker: '2)',
          terms: ['Padding'],
          text: 'Padding\nOctets that say nothing.',
        },
      ],
    );
  });

  it('takes no term of more than 60 characters, or that ends a sentence', () => {
    const below = '         a word';
    const length = (count: number) => read(`${'x'.repeat(count)}`, below)[0]?.[0];
    expect([length(59), length(61)]).toEqual(['definition', 'code']);
    expect(read('   Read this.', below)[0]?.[0]).not.toBe('definition');
  });

  it.each([
    ['a table in lines', ['   | Name  | Value |', '   | alpha | 1     |']],
    ['a rule', ['   Name    Value', '   -----   -----']],
    ['an arrow', ['   client  ------>  server']],
    ['columns', ['   alpha     1     yes']],
    ['a statement', ['      length = 4']],
    ['one word in the text', ['      CONTINUE']],
    ['uneven lines', ['   if', '      then', '         done']],
  ])('keeps the layout of %s', (_, lines) => {
    const margin = Math.min(...lines.map((line) => line.length - line.trimStart().length));
    expect(read(...lines)).toEqual([['code', lines.map((line) => line.slice(margin)).join('\n')]]);
  });
});
