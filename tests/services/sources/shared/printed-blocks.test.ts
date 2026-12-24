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
});
