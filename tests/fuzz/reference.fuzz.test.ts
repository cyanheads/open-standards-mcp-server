/**
 * @fileoverview Properties of the citation parser: it reads any text, typography never changes what a citation names, and no other host passes for a publisher's.
 * @module tests/fuzz/reference
 */

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Locator, ReferenceTarget } from '../../src/domain/model.js';
import { parseReference } from '../../src/domain/reference/parse.js';
import { resolveReference } from '../../src/domain/reference/resolve.js';
import { normaliseText } from '../../src/domain/text.js';
import { expectCostRatio } from '../helpers/cpu-cost.js';
import { catalog } from '../helpers/small-catalog.js';

const split = (text: string) => {
  const citation = parseReference(text);
  return citation && [citation.target, citation.locator];
};

/** Pieces that lead the parser into each of its branches, in any order. */
const piece = fc.constantFrom(
  ...['§', '#', ' ', 'section ', 'appendix ', 'page ', 'line ', 'example ', 'control ', 'SC '],
  ...[' of ', ' in ', ' from ', ' as of ', '@', '(', ')', '[', ']', '"', '“', '`', '<', '>', '.'],
  ...['RFC ', '9110', '15.6.4', 'AC-2', '(3)', 'MQTT-3.1.0-2', 'MCP ', 'server/tools', 'SAML '],
  ...['SP 800-38A ', 'Addendum', 'Second Edition', 'E2', 'FIPS 186-5 ', 'IPD', '2PD'],
  ...['EID 7138', 'RFC Errata', 'SNMPv2c', 'MIME 1.0', 'HTTP/1.0', 'IGMPv1', 'BGP-4'],
  ...[
    'https://',
    'www.rfc-editor.org/rfc/rfc9110',
    'csrc.nist.gov/publications/detail/sp/800-53/rev-5/draft',
    '%E0',
    '-',
    '2026-07',
    'draft-a-07',
    '\u0301',
  ],
);
const anyText = fc.oneof(
  fc.string({ unit: 'binary', maxLength: 600 }),
  fc.string({ unit: 'grapheme', maxLength: 600 }),
  fc.array(piece, { maxLength: 40 }).map((pieces) => pieces.join('')),
);

describe('any text', () => {
  const lookup = catalog();

  it('is read, and answered with a document, candidates, or a reason', async () => {
    await fc.assert(
      fc.property(anyText, (text) => {
        const citation = parseReference(text);
        if (!citation) return;
        const { target, locator } = citation;
        if (target.kind === 'name') expect(target.key).not.toBe('');
        if (locator) expect(locator.value).not.toBe('');
        const result = resolveReference(citation, lookup);
        if (result.outcome === 'found') expect(result.entries.length).toBeGreaterThan(0);
        else if (result.outcome === 'ambiguous') {
          expect(new Set(result.candidates.map(({ id }) => id)).size).toBeGreaterThan(1);
        }
      }),
      { numRuns: 600 },
    );
  });

  it('says the same before and after its typography is made plain', async () => {
    await fc.assert(
      fc.property(anyText, (text) => {
        expect(parseReference(normaliseText(text))).toEqual(parseReference(text));
      }),
      { numRuns: 500 },
    );
  });
});

describe('a citation', () => {
  const rfc = (number: number): ReferenceTarget => ({
    kind: 'id',
    body: 'ietf',
    id: `RFC${number}`,
  });
  const sp = (series: string, version?: string): ReferenceTarget => ({
    kind: 'series',
    body: 'nist',
    series,
    ...(version !== undefined && { version }),
  });
  const known: [string, ReferenceTarget, Locator?][] = [
    ['RFC 9110, Section 15.6.4', rfc(9110), { kind: 'number', value: '15.6.4' }],
    ['Section 15.6.4 of RFC-9110', rfc(9110), { kind: 'number', value: '15.6.4' }],
    ['RFC 9110 pages 12-14', rfc(9110), { kind: 'page', value: '12-14' }],
    ['SP 800-53 AC-2 (3)', sp('SP800-53'), { kind: 'control', value: 'ac-2.3' }],
    ['NIST SP 800-57 Part 1 Rev. 5', sp('SP800-57pt1', '5')],
    ['SP 800-38Er1', sp('SP800-38E', '1')],
    ['SP 800-38A Addendum', { kind: 'id', body: 'nist', id: 'SP800-38A-sup' }],
    ['SP 800-21 Second Edition', { kind: 'id', body: 'nist', id: 'SP800-21-e2' }],
    ['FIPS 186-5 IPD', { kind: 'id', body: 'nist', id: 'FIPS186-5-ipd' }],
    [
      'draft-ietf-oauth-v2-1-07',
      { kind: 'id', body: 'ietf', id: 'draft-ietf-oauth-v2-1', version: '07' },
    ],
    [
      'WCAG 2.2 SC 1.4.11',
      { kind: 'series', body: 'w3c', series: 'wcag', version: '2.2' },
      { kind: 'criterion', value: '1.4.11' },
    ],
    ['TLS 1.3 §4.2', { kind: 'name', key: 'tls 1.3' }, { kind: 'number', value: '4.2' }],
    [
      'MQTT 5.0 [MQTT-3.1.0-2]',
      { kind: 'series', body: 'oasis', series: 'MQTT', version: '5.0' },
      { kind: 'requirement', value: 'MQTT-3.1.0-2' },
    ],
    ['OTLP 1.11.1', { kind: 'id', body: 'opentelemetry', id: 'OTLP', version: '1.11.1' }],
    [
      'OTEL-TRACE-SDK 1.63.0',
      { kind: 'id', body: 'opentelemetry', id: 'OTEL-TRACE-SDK', version: '1.63.0' },
    ],
  ];
  const space = fc.constantFrom(' ', '  ', '\u00A0', '\u2009', '\u202F', '\u3000', '\t', '\n');
  const dash = fc.constantFrom(
    '-',
    '\u2010',
    '\u2011',
    '\u2012',
    '\u2013',
    '\u2014',
    '\u2212',
    '\uFF0D',
  );
  const invisible = fc.constantFrom('', '', '', '\u200B', '\u00AD', '\u2060', '\uFEFF');
  const around = fc.constantFrom(
    ...[
      ['', ''],
      ['"', '"'],
      ['“', '”'],
      ['‘', '’'],
      ['`', '`'],
      ['(', ')'],
      ['(see ', ')'],
    ],
    ...[
      ['cf. ', ''],
      ['', '.'],
      ['  ', ';\n'],
      ['', ','],
    ],
  );

  it('names the same place with other spaces, dashes, quotes, and capitals', async () => {
    const typed = fc.constantFrom(...known).chain(([plain, target, locator]) =>
      fc
        .tuple(
          fc.tuple(
            ...[...plain].map((char) =>
              fc
                .tuple(char === ' ' ? space : char === '-' ? dash : fc.constant(char), invisible)
                .map((parts) => parts.join('')),
            ),
          ),
          around,
          fc.constantFrom('as written', 'lower', 'upper'),
        )
        .map(([chars, [before = '', after = ''], letters]) => {
          const body = chars.join('');
          const cased =
            letters === 'lower'
              ? body.toLowerCase()
              : letters === 'upper'
                ? body.toUpperCase()
                : body;
          return { text: `${before}${cased}${after}`, expected: [target, locator] };
        }),
    );
    await fc.assert(
      fc.property(typed, ({ text, expected }) => {
        expect(split(text)).toEqual(expected);
      }),
      { numRuns: 600 },
    );
  });

  it('of any RFC and section names that RFC and that section', async () => {
    const number = fc.integer({ min: 1, max: 99_999 });
    const section = fc.array(fc.integer({ min: 1, max: 99 }), { minLength: 2, maxLength: 5 });
    await fc.assert(
      fc.property(number, section, (rfcNumber, numbers) => {
        const place = numbers.join('.');
        const expected = [rfc(rfcNumber), { kind: 'number', value: place }];
        expect(split(`RFC ${rfcNumber} §${place}`)).toEqual(expected);
        expect(split(`Section ${place} of [RFC${rfcNumber}]`)).toEqual(expected);
        expect(split(`RFC${rfcNumber} ${place}`)).toEqual(expected);
      }),
    );
  });
});

describe('an address', () => {
  it('on a host that only holds a publisher’s name names no document of it', async () => {
    const label = fc.stringMatching(/^[a-z][a-z0-9]{0,12}$/);
    const host = fc.constantFrom(
      'www.rfc-editor.org',
      'datatracker.ietf.org',
      'fetch.spec.whatwg.org',
    );
    await fc.assert(
      fc.property(host, label, label, (publisher, a, b) => {
        for (const address of [
          `https://${publisher}.${a}.example/rfc/rfc9110`,
          `https://${publisher}@${a}.example/rfc/rfc9110`,
          `https://${a}.example/${publisher}/rfc/rfc9110`,
          `https://${a}${b}-${publisher.replace(/^www\./, '')}/rfc/rfc9110`,
        ]) {
          expect(parseReference(address)?.target.kind).toBe('url');
        }
      }),
    );
  });
});

describe('the cost of a citation', () => {
  // Four times the text takes 4 to 5 times as long in linear time, and 8 for the words when each of them is tried.
  it.each([
    ['names', 'word ', undefined],
    ['identifiers', 'RFC 9110 ', 'RFC9110'],
    ['words that announce a page', 'p ', undefined],
    ['anchors', '#a ', undefined],
  ])('grows with its length, for a run of %s', (_, unit, mentioned) => {
    const text = (length: number) => unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
    for (const length of [125, 500]) {
      const citation = parseReference(text(length));
      expect(citation?.target.kind).toBe('name');
      const [first] = citation?.mentions ?? [];
      expect(first?.target.kind === 'id' ? first.target.id : undefined).toBe(mentioned);
    }
    expectCostRatio(
      6.5,
      () => parseReference(text(125)),
      () => parseReference(text(500)),
    );
  });
});
