/**
 * @fileoverview How the sections of two versions pair, one case for each rule and for what no rule may pair, and which requirement sentences count as changed.
 * @module tests/domain/compare
 */

import { describe, expect, it } from 'vitest';
import {
  type ComparedDocument,
  diffStatements,
  pairSections,
  type SectionRow,
  sectionChanged,
} from '../../src/domain/compare.js';
import type { BodyId, ParsedSection, Statement } from '../../src/domain/model.js';

const section = (
  id: string,
  heading: string,
  more: Partial<ParsedSection> = {},
): ParsedSection => ({
  id,
  heading,
  level: 1,
  informative: false,
  role: 'body',
  url: `https://www.example.org/spec#${id}`,
  blocks: [],
  ...more,
});
/** `name` is the entry's id, with its body and series: `ietf:RFC7230`, `w3c:WCAG21/WCAG`. */
const side = (name: string, sections: ParsedSection[], version = '1'): ComparedDocument => {
  const [, body = '', id = '', series] = /^(.+?):([^/]+)(?:\/(.+))?$/.exec(name) ?? [];
  return {
    document: {
      entryId: id,
      version,
      isLatest: false,
      partial: false,
      stamp: { readAt: '2026-12-24T00:00:00Z' },
      sections,
    },
    entry: { id, body: body as BodyId, ...(series !== undefined && { series }) },
  };
};
/** `matchedBy: old → new`, or the change and the section it is about. */
const written = (row: SectionRow) =>
  row.change === 'paired'
    ? `${row.matchedBy}: ${row.old.section.id} → ${row.new.section.id}`
    : `${row.change}: ${row.old ? `${row.old.section.id} →` : `→ ${row.new.section.id}`}`;
const pairs = (old: ComparedDocument, ...newer: ComparedDocument[]) =>
  pairSections(old, newer).map(written);

/** A control's section: its statement is a requirement whose id is an address of its block. */
const control = (id: string, heading: string, more: Partial<ParsedSection> = {}) =>
  section(id, heading, {
    blocks: [
      {
        kind: 'paragraph',
        text: 'Manage it.',
        ids: [`${id}_smt`],
        requirements: [{ id: `${id}_smt`, text: 'Manage it.' }],
      },
    ],
    ...more,
  });

describe('pairSections', () => {
  describe('by publisher', () => {
    it('follows what the publisher says replaced a section, before any other rule', () => {
      const old = side('nist:SP800-53r4', [
        control('ac-3.6', 'Object Security Attributes', {
          replacedBy: [{ document: 'sp800-53R5', section: 'AC-4.6' }],
        }),
        control('ac-4.6', 'Metadata'),
      ]);
      const newer = side('nist:SP800-53r5', [
        control('ac-3.6', 'Other'),
        control('ac-4.6', 'Metadata'),
      ]);
      // `ac-4.6` is taken by then, and its heading and id find nothing else.
      expect(pairs(old, newer)).toEqual([
        'added: → ac-3.6',
        'publisher: ac-3.6 → ac-4.6',
        'unpaired: ac-4.6 →',
      ]);
    });

    it('takes the first target that the new side has, and none inside the old document', () => {
      const old = side('nist:SP800-53r4', [
        control('ac-2.10', 'Termination', {
          replacedBy: [
            { document: 'SP800-53r4', section: 'ac-2' },
            { document: 'SP800-53r5', section: 'ac-99' },
            { document: 'SP800-53r5', section: 'ac-2' },
          ],
        }),
        control('ac-7', 'Attempts', { replacedBy: [{ document: 'SP800-53r4', section: 'ac-2' }] }),
      ]);
      expect(pairs(old, side('nist:SP800-53r5', [control('ac-2', 'Account Management')]))).toEqual([
        'publisher: ac-2.10 → ac-2',
        'removed: ac-7 →',
      ]);
      // A move inside one version of an entry says nothing of the next.
      const moved = section('a', 'A', { replacedBy: [{ document: 'mcp', section: 'b' }] });
      expect(
        pairs(
          side('mcp:mcp', [moved, section('b', 'B')]),
          side('mcp:mcp', [section('b', 'B')], '2'),
        ),
      ).toEqual(['removed: a →', 'anchor: b → b']);
    });
  });

  describe('by identifier', () => {
    it('pairs a control by its id, and a criterion by its number, under any heading', () => {
      expect(
        pairs(
          side('nist:SP800-53r4', [control('ac-1', 'Access Control Policy and Procedures')]),
          side('nist:SP800-53r5', [control('ac-1', 'Policy and Procedures')]),
        ),
      ).toEqual(['identifier: ac-1 → ac-1']);
      // WCAG 2.0 and 2.1 give one criterion two anchors.
      const criterion = (id: string, heading: string) =>
        section(id, heading, { number: '1.1.1', conformanceLevel: 'A' });
      expect(
        pairs(
          side('w3c:WCAG20/WCAG', [criterion('text-equiv-all', 'Non-text Content:')]),
          side('w3c:WCAG21/WCAG', [criterion('non-text-content', 'Alternatives')]),
        ),
      ).toEqual(['identifier: text-equiv-all → non-text-content']);
    });

    it('pairs a criterion with the place it left when it was withdrawn (WCAG 2.2 § 4.1.1)', () => {
      const old = section('parsing', 'Parsing', { number: '4.1.1', conformanceLevel: 'A' });
      const gone = section('4.1.1', 'Parsing (Obsolete and removed)', {
        number: '4.1.1',
        withdrawn: true,
      });
      expect(pairs(side('w3c:WCAG21', [old]), side('w3c:WCAG22', [gone]))).toEqual([
        'identifier: parsing → 4.1.1',
      ]);
    });

    it('takes no section number for one', () => {
      expect(
        pairs(
          side('ietf:RFC7231', [section('3', 'Representations', { number: '3' })]),
          side('ietf:RFC9110', [section('3', 'Terminology', { number: '3' })]),
        ),
      ).toEqual(['removed: 3 →', 'added: → 3']);
      const criterion = section('contrast', 'Contrast', {
        number: '1.4.3',
        conformanceLevel: 'AA',
      });
      const chapter = section('goals', 'Goals', { number: '1.4.3' });
      expect(pairs(side('w3c:A', [criterion]), side('w3c:B', [chapter]))).toEqual([
        'removed: contrast →',
        'added: → goals',
      ]);
    });
  });

  describe('by anchor', () => {
    const renamed = (more: Partial<ParsedSection> = {}) =>
      [
        [section('4.1', 'Old name', { anchor: 'fetch-method', number: '4.1', ...more })],
        [section('4.2', 'New name', { anchor: 'fetch-method', number: '4.2', ...more })],
      ] as const;

    it('pairs within one entry and one series, for a body whose anchors are names', () => {
      const [old, newer] = renamed();
      expect(pairs(side('whatwg:fetch', [...old]), side('whatwg:fetch', [...newer], '2'))).toEqual([
        'anchor: 4.1 → 4.2',
      ]);
      expect(
        pairs(side('graphql:2021/graphql', [...old]), side('graphql:2026/graphql', [...newer])),
      ).toEqual(['anchor: 4.1 → 4.2']);
      expect(
        pairs(
          side('opentelemetry:OTEL-TRACE-SDK', [...old], '1.63.0'),
          side('opentelemetry:OTEL-TRACE-SDK', [...newer], '1.64.0'),
        ),
      ).toEqual(['anchor: 4.1 → 4.2']);
    });

    it('does not in another series, without a series, or where an anchor holds a number', () => {
      const [old, newer] = renamed();
      const apart = ['removed: 4.1 →', 'added: → 4.2'];
      expect(pairs(side('w3c:A/one', [...old]), side('w3c:B/two', [...newer]))).toEqual(apart);
      expect(pairs(side('w3c:A', [...old]), side('w3c:B', [...newer]))).toEqual(apart);
      expect(pairs(side('ietf:A', [...old]), side('ietf:A', [...newer]))).toEqual(apart);
      expect(pairs(side('oasis:A/s', [...old]), side('oasis:B/s', [...newer]))).toEqual(apart);
    });

    it('uses neither an anchor with a count in it nor the one it counts from', () => {
      const old = [
        section('a', 'A', { anchor: 'examples' }),
        section('b', 'B', { anchor: 'examples-2' }),
        section('c', 'C', { anchor: 'example①' }),
        section('d', 'D', { anchor: 'example' }),
        section('e', 'E', { anchor: 'level-3' }),
      ];
      const newer = old.map(({ id, anchor = '' }) => section(`${id}2`, `New ${id}`, { anchor }));
      const rows = pairs(side('w3c:X', old), side('w3c:X', newer));
      // Nothing is called `level`, so that number is part of the name.
      expect(rows.filter((row) => !/^(?:added|removed)/.test(row))).toEqual(['anchor: e → e2']);
      expect(rows).toHaveLength(9);
    });

    it('uses an anchor that occurs once, and an id with its page where pages share one', () => {
      const twice = [section('a', 'A', { anchor: 'x' }), section('b', 'B', { anchor: 'x' })];
      expect(
        pairs(side('w3c:X', twice), side('w3c:X', [section('c', 'C', { anchor: 'x' })])),
      ).toEqual(['removed: a →', 'removed: b →', 'added: → c']);
      const page = (path: string, heading: string) =>
        section(`${path}#errors`, heading, { anchor: 'errors' });
      expect(
        pairs(
          side('mcp:mcp', [page('server/tools', 'A'), page('basic/index', 'B')]),
          side('mcp:mcp', [page('basic/index', 'C'), page('server/tools', 'D')], '2'),
        ),
      ).toEqual([
        'anchor: basic/index#errors → basic/index#errors',
        'anchor: server/tools#errors → server/tools#errors',
      ]);
    });

    it('takes an id for the anchor that is missing, unless it is a number', () => {
      const old = [section('intro', 'A'), section('5', 'B', { number: '5' })];
      const newer = [section('intro', 'C'), section('5', 'D', { number: '5' })];
      expect(pairs(side('commonmark:spec', old), side('commonmark:spec', newer))).toEqual([
        'anchor: intro → intro',
        'removed: 5 →',
        'added: → 5',
      ]);
    });
  });

  describe('by heading', () => {
    it('pairs a heading that each side has once, however it is numbered, set, and nested', () => {
      const old = [
        section('5', 'Request Fields', { number: '5' }),
        section('5.1', 'The “Accept” Header', { number: '5.1', parent: '5' }),
        section('6', 'Responses', { number: '6' }),
      ];
      const newer = [
        section('9', 'RESPONSES', { number: '9' }),
        // It moved to another parent.
        section('9.4', 'The "accept" header', { number: '9.4', parent: '9' }),
        section('12', 'Request fields', { number: '12' }),
      ];
      expect(pairs(side('ietf:RFC7231', old), side('ietf:RFC9110', newer))).toEqual([
        'heading: 6 → 9',
        'heading: 5.1 → 9.4',
        'heading: 5 → 12',
      ]);
    });

    it('pairs a repeated one under parents that paired, all the way down', () => {
      const tree = (prefix: string, names: [string, string]) => [
        section(`${prefix}1`, names[0]),
        section(`${prefix}1.1`, 'Grammar', { parent: `${prefix}1` }),
        section(`${prefix}1.1.1`, 'Examples', { parent: `${prefix}1.1` }),
        section(`${prefix}2`, names[1]),
        section(`${prefix}2.1`, 'Grammar', { parent: `${prefix}2` }),
        section(`${prefix}2.1.1`, 'Examples', { parent: `${prefix}2.1` }),
      ];
      expect(
        pairs(
          side('ietf:A', tree('a', ['Via', 'Host'])),
          side('ietf:B', tree('b', ['Host', 'Via'])),
        ),
      ).toEqual([
        'heading: a2 → b1',
        'heading_path: a2.1 → b1.1',
        'heading_path: a2.1.1 → b1.1.1',
        'heading: a1 → b2',
        'heading_path: a1.1 → b2.1',
        'heading_path: a1.1.1 → b2.1.1',
      ]);
    });

    it('pairs a repeated one at the top level with the one at the top level', () => {
      const old = [
        section('1', 'Fields'),
        section('1.1', 'Notes', { parent: '1' }),
        section('2', 'Notes'),
      ];
      const newer = [
        section('7', 'Terms'),
        section('7.1', 'Notes', { parent: '7' }),
        section('8', 'Notes'),
      ];
      expect(pairs(side('ietf:A', old), side('ietf:B', newer))).toEqual([
        'removed: 1 →',
        'unpaired: 1.1 →',
        'added: → 7',
        'unpaired: → 7.1',
        'heading_path: 2 → 8',
      ]);
    });

    it('leaves a repeated heading that nothing tells apart, on both sides', () => {
      const old = [
        section('1', 'Fields'),
        section('1.1', 'Example', { parent: '1' }),
        section('1.2', 'Example', { parent: '1' }),
      ];
      const newer = [section('4', 'Fields'), section('4.1', 'Example', { parent: '4' })];
      expect(pairs(side('ietf:A', old), side('ietf:B', newer))).toEqual([
        'heading: 1 → 4',
        'unpaired: 1.1 →',
        'unpaired: 1.2 →',
        'unpaired: → 4.1',
      ]);
      expect(pairs(side('ietf:B', newer), side('ietf:A', old))).toEqual([
        'heading: 4 → 1',
        'unpaired: 4.1 →',
        'unpaired: → 1.1',
        'unpaired: → 1.2',
      ]);
    });

    it('leaves one that the other side has twice, whichever side that is', () => {
      const once = [section('3', 'Fields'), section('3.1', 'Example', { parent: '3' })];
      const twice = [
        section('4', 'Hosts'),
        section('4.1', 'Example', { parent: '4' }),
        section('5', 'Ports'),
        section('5.1', 'Example', { parent: '5' }),
      ];
      const unpaired = (rows: string[]) => rows.filter((row) => !/^(?:added|removed)/.test(row));
      expect(unpaired(pairs(side('ietf:A', once), side('ietf:B', twice)))).toEqual([
        'unpaired: 3.1 →',
        'unpaired: → 4.1',
        'unpaired: → 5.1',
      ]);
      expect(unpaired(pairs(side('ietf:B', twice), side('ietf:A', once)))).toEqual([
        'unpaired: 4.1 →',
        'unpaired: 5.1 →',
        'unpaired: → 3.1',
      ]);
    });

    it('counts how often a heading occurs over the whole side, the sections that paired included', () => {
      const old = [
        section('intro', 'Overview', { anchor: 'intro' }),
        section('x', 'Overview', { anchor: 'x', parent: 'gone' }),
        section('gone', 'Gone', { anchor: 'gone' }),
      ];
      const newer = [
        section('intro', 'Overview', { anchor: 'intro' }),
        section('y', 'Overview', { anchor: 'y', parent: 'new' }),
        section('new', 'New', { anchor: 'new' }),
      ];
      expect(pairs(side('w3c:X', old), side('w3c:X', newer))).toEqual([
        'anchor: intro → intro',
        'unpaired: x →',
        'removed: gone →',
        'unpaired: → y',
        'added: → new',
      ]);
    });
  });

  it('pairs with whichever of several successors has the section, and names it', () => {
    const old = side('ietf:RFC7230', [
      section('2.1', 'Client/Server Messaging'),
      section('3', 'Message Format'),
      section('3.1', 'Example', { parent: '3' }),
      section('4', 'Example'),
    ]);
    const semantics = side('ietf:RFC9110', [
      section('3', 'Terminology'),
      section('3.3', 'Client/Server Messaging', { parent: '3' }),
    ]);
    const http11 = side('ietf:RFC9112', [
      section('3', 'Message Format'),
      section('3.1', 'Example', { parent: '3' }),
    ]);
    const rows = pairSections(old, [semantics, http11]);
    expect(rows.map((row) => [written(row), row.new?.document.entryId])).toEqual([
      ['added: → 3', 'RFC9110'],
      ['heading: 2.1 → 3.3', 'RFC9110'],
      ['heading: 3 → 3', 'RFC9112'],
      ['heading_path: 3.1 → 3.1', 'RFC9112'],
      ['unpaired: 4 →', undefined],
    ]);
    expect(rows[1]?.old?.document.entryId).toBe('RFC7230');
  });

  it('puts a removed section after the one it followed, and one that followed none first', () => {
    const old = ['p', 'a', 'q', 'r', 'b'].map((id) => section(id, id));
    const newer = ['b', 'n', 'a'].map((id) => section(`${id}2`, id));
    expect(pairs(side('ietf:A', old), side('ietf:B', newer))).toEqual([
      'removed: p →',
      'heading: b → b2',
      'added: → n2',
      'heading: a → a2',
      'removed: q →',
      'removed: r →',
    ]);
  });
});

describe('sectionChanged', () => {
  const text = (...texts: string[]) => ({
    blocks: texts.map((value) => ({ kind: 'paragraph' as const, text: value })),
  });
  const old = section('1.4.3', 'Contrast (Minimum)', {
    conformanceLevel: 'AA',
    ...text('A ratio of 4.5:1. Or more.'),
  });

  it.each([
    ['white space and paragraphs', text('A  ratio of\n4.5:1.', 'Or more. ')],
    [
      'the number and the address',
      { id: '9', number: '9', url: 'https://x.example/', anchor: 'c' },
    ],
    ['the case and punctuation of the heading', { heading: 'Contrast – minimum' }],
  ])('sees no change in %s', (_, more) => {
    expect(sectionChanged(old, { ...old, ...more })).toBe(false);
  });

  // GraphQL counts its examples through the whole document.
  it('sees no change in the number of an example, and one in what it shows', () => {
    const example = (number: number, shown: string) => ({
      ...old,
      ...text(`Example № ${number}\n${shown}`),
    });
    expect(sectionChanged(example(12, '{ user }'), example(14, '{ user }'))).toBe(false);
    expect(sectionChanged(example(12, '{ user 12 }'), example(12, '{ user 14 }'))).toBe(true);
  });

  it.each([
    ['its text', text('A ratio of 4.5:1. Or less.')],
    ['its heading', { heading: 'Contrast' }],
    ['its conformance level', { conformanceLevel: 'AAA' as const }],
    ['its withdrawal', { withdrawn: true }],
  ])('sees a change in %s', (_, more) => {
    expect(sectionChanged(old, { ...old, ...more })).toBe(true);
    expect(sectionChanged({ ...old, ...more }, old)).toBe(true);
  });
});

describe('diffStatements', () => {
  const statement = (text: string, more: Partial<Statement> = {}): Statement => ({
    text,
    context: [],
    keywords: ['MUST'],
    strength: 'must',
    basis: 'keyword',
    sectionId: '1',
    ...more,
  });
  const differ = (old: string, newer: string) => {
    const [before, after] = [statement(old), statement(newer, { sectionId: '9' })];
    const { removed, added } = diffStatements([before], [after]);
    // Verbatim, and as they were given.
    expect(removed.length).toBe(added.length);
    if (removed.length > 0) expect([removed[0], added[0]]).toEqual([before, after]);
    return removed.length > 0;
  };

  it('gives the sentences of one side alone, in their order', () => {
    const [a, b, c, d] = ['A MUST a.', 'B MUST b.', 'C MUST c.', 'D MUST d.'].map((t) =>
      statement(t),
    );
    if (!a || !b || !c || !d) throw new Error('four statements');
    expect(diffStatements([d, a, b, c], [b])).toEqual({ removed: [d, a, c], added: [] });
    expect(diffStatements([b], [c, a, b])).toEqual({ removed: [], added: [c, a] });
  });

  it('counts how often one occurs', () => {
    const one = statement('A client MUST ask.');
    const again = statement('A client MUST ask.', { sectionId: '2' });
    expect(diffStatements([one, again], [one])).toEqual({ removed: [again], added: [] });
    expect(diffStatements([one], [again, one, again])).toEqual({
      removed: [],
      added: [one, again],
    });
  });

  it.each([
    ['Clients MUST follow Section 5.3.', 'Clients MUST follow Section 9.1.2.'],
    ['It MUST be as in Section 5.3 of [RFC7230].', 'It MUST be as in Section 7.1 of [RFC9110].'],
    [
      'See Sections 4.1, 4.2, and 4.3 and Appendix B; it MUST.',
      'See Sections 6 and 7 and Appendix A.2; it MUST.',
    ],
    ['It MUST be as § 9.2 has it.', 'It MUST be as §10 has it.'],
    ['It MUST follow [12] and [3].', 'It MUST follow [14] and [5].'],
    ['The client’s "a" MUST  be sent.', "The client's “a” MUST be\nsent."],
  ])('takes a renumbered reference and typography for no change: %s', (old, newer) => {
    expect(differ(old, newer)).toBe(false);
  });

  it.each([
    ['It MUST follow [RFC5246].', 'It MUST follow [RFC8446].'],
    ['It MUST follow RFC 5246, Section 7.', 'It MUST follow RFC 8446, Section 7.'],
    ['It MUST be 1.2 or later.', 'It MUST be 1.3 or later.'],
    ['It MUST call [[Get]].', 'It MUST call [[Set]].'],
    ['It MUST last [Assignment: a time].', 'It MUST last [Assignment: a period].'],
    ['It MUST use TLS.', 'It MUST NOT use TLS.'],
    ['Section headers MUST be short.', 'Section headers MUST be long.'],
  ])('takes another document, value, or word for one: %s', (old, newer) => {
    expect(differ(old, newer)).toBe(true);
  });

  it('compares an item that took its keyword together with its introduction', () => {
    const under = (introduction: string, more: Partial<Statement> = {}) =>
      statement('send A.', {
        context: [introduction],
        keywords: ['SHOULD'],
        strength: 'should',
        ...more,
      });
    const servers = under('Servers SHOULD (Section 2):');
    const receivers = under('Receivers SHOULD (Section 3):');
    expect(diffStatements([servers], [receivers])).toEqual({
      removed: [servers],
      added: [receivers],
    });
    expect(diffStatements([servers], [under('Servers SHOULD (Section 4):')])).toEqual({
      removed: [],
      added: [],
    });
    const stricter = under('Servers SHOULD (Section 2):', { strength: 'must' });
    expect(diffStatements([servers], [stricter])).toEqual({
      removed: [servers],
      added: [stricter],
    });
  });

  it('compares a sentence with a keyword of its own, and a control, without what stands around it', () => {
    const own = (context: string[]) =>
      statement('It MUST\nNOT end.', { context, keywords: ['MUST NOT'] });
    expect(diffStatements([own(['scope'])], [own([])])).toEqual({ removed: [], added: [] });
    const part = (context: string[]) =>
      statement('Define the accounts.', { context, keywords: [], basis: 'control' });
    expect(diffStatements([part(['The organization:'])], [part([])])).toEqual({
      removed: [],
      added: [],
    });
  });

  it('pairs unpadded NIST requirement numbers (3.5.3, 3.5.1e) with zero-padded Rev. 3 numbers (03.05.03, 03.05.01E)', () => {
    const rev2: ComparedDocument = {
      entry: { body: 'nist', id: 'SP800-171r2', series: 'SP800-171' },
      document: {
        entryId: 'SP800-171r2',
        isLatest: false,
        partial: false,
        stamp: { readAt: '2026-12-25T00:00:00Z' },
        version: '2',
        sections: [
          {
            id: '3.5.3',
            number: '3.5.3',
            heading: '',
            level: 3,
            role: 'body',
            informative: false,
            url: 'https://nist.test/#3.5.3',
            blocks: [
              {
                kind: 'paragraph',
                text: '3.5.3 Use multifactor authentication.',
                ids: ['3.5.3'],
                requirements: [{ id: '3.5.3', text: '3.5.3 Use multifactor authentication.' }],
              },
            ],
          },
          {
            id: '3.5.1e',
            number: '3.5.1e',
            heading: '',
            level: 3,
            role: 'body',
            informative: false,
            url: 'https://nist.test/#3.5.1e',
            blocks: [
              {
                kind: 'paragraph',
                text: '3.5.1e Identify and authenticate.',
                ids: ['3.5.1e'],
                requirements: [{ id: '3.5.1e', text: '3.5.1e Identify and authenticate.' }],
              },
            ],
          },
        ],
      },
    };
    const rev3: ComparedDocument = {
      entry: { body: 'nist', id: 'SP800-171r3', series: 'SP800-171' },
      document: {
        entryId: 'SP800-171r3',
        isLatest: true,
        partial: false,
        stamp: { readAt: '2026-12-25T00:00:00Z' },
        version: '3',
        sections: [
          {
            id: '03.05.03',
            number: '03.05.03',
            heading: 'Multifactor Authentication',
            level: 2,
            role: 'body',
            informative: false,
            url: 'https://nist.test/#03.05.03',
            blocks: [
              {
                kind: 'paragraph',
                text: 'Implement multifactor authentication.',
                ids: ['03.05.03_smt'],
                requirements: [
                  { id: '03.05.03_smt', text: 'Implement multifactor authentication.' },
                ],
              },
            ],
          },
          {
            id: '03.05.01E',
            number: '03.05.01E',
            heading: 'Enhanced Auth',
            level: 2,
            role: 'body',
            informative: false,
            url: 'https://nist.test/#03.05.01E',
            blocks: [
              {
                kind: 'paragraph',
                text: 'Identify and authenticate systems.',
                ids: ['03.05.01E_smt'],
                requirements: [{ id: '03.05.01E_smt', text: 'Identify and authenticate systems.' }],
              },
            ],
          },
        ],
      },
    };
    const rows = pairSections(rev2, [rev3]);
    expect(
      rows.map((row) =>
        row.change === 'paired'
          ? [row.matchedBy, row.old.section.id, row.new.section.id]
          : [row.change],
      ),
    ).toEqual([
      ['identifier', '3.5.3', '03.05.03'],
      ['identifier', '3.5.1e', '03.05.01E'],
    ]);
  });
});
