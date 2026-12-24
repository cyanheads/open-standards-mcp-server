/**
 * @fileoverview Properties of the scanners that read a parsed document: sentences cover their text, no keyword sentence is lost, a document doesn't differ from itself, every address finds its own place, and the cost follows the length.
 * @module tests/fuzz/statements
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { findAddress, indexAddresses, nearestSections } from '../../src/domain/address.js';
import {
  type ComparedDocument,
  diffStatements,
  pairSections,
  sectionChanged,
} from '../../src/domain/compare.js';
import { findKeywords } from '../../src/domain/keywords.js';
import type {
  Block,
  BodyId,
  Locator,
  ParsedDocument,
  ParsedSection,
  SectionRole,
} from '../../src/domain/model.js';
import { splitSentences } from '../../src/domain/sentences.js';
import { extractStatements, type NotListedReason } from '../../src/domain/statements.js';

const section = (id: string, more: Partial<ParsedSection> = {}): ParsedSection => ({
  id,
  heading: `Section ${id}`,
  level: 1,
  informative: false,
  role: 'body',
  url: `https://www.example.org/spec#${id}`,
  blocks: [],
  ...more,
});
const documentOf = (sections: ParsedSection[]): ParsedDocument => ({
  entryId: 'SPEC',
  version: '1',
  isLatest: true,
  partial: false,
  stamp: { readAt: '2026-12-24T00:00:00Z' },
  sections,
  convention: {
    quote: 'The key words "MUST" and "MAY" are to be read as in BCP 14.',
    url: '',
    caseRule: 'upper',
  },
});

describe('splitSentences', () => {
  /** Pieces that lead the splitter into each of its branches, in any order. */
  const piece = fc.constantFrom(
    ...[
      '. ',
      '.',
      '! ',
      '? ',
      '... ',
      '\n',
      '\u2028',
      ' ',
      '(',
      ') ',
      '[',
      ']',
      '"',
      '”',
      "'",
      '`',
    ],
    ...[
      'e.g. ',
      'No. 5',
      'etc. ',
      'J. ',
      'in B. ',
      '3.',
      'A.1.',
      'TLS 1.3',
      'x_y ',
      'The ',
      'Émile ',
    ],
  );
  const text = fc.oneof(
    fc.string({ unit: 'binary', maxLength: 300 }),
    fc.array(piece, { maxLength: 60 }).map((pieces) => pieces.join('')),
  );

  it('covers any text in order, without overlap, and leaves out white space alone', () => {
    fc.assert(
      fc.property(text, (value) => {
        let at = 0;
        for (const [start, end] of splitSentences(value)) {
          expect(start).toBeGreaterThanOrEqual(at);
          expect(value.slice(at, start)).toMatch(/^\s*$/);
          expect(value.slice(start, end)).toMatch(/^\S(?:.*\S)?$/s);
          at = end;
        }
        expect(value.slice(at)).toMatch(/^\s*$/);
      }),
      { numRuns: 1000 },
    );
  });

  it('gives back the sentences that a text was joined from', () => {
    const word = fc.constantFrom(
      'client',
      'MUST',
      'TLS 1.3',
      '(see Section 4.2. Or not)',
      '"a. b"',
      'e.g. HTTP/1.1',
    );
    const sentence = fc
      .tuple(fc.constantFrom('The', 'A', 'Servers', 'If'), fc.array(word, { maxLength: 6 }))
      .chain(([first, rest]) =>
        fc
          .constantFrom('token.', 'token?', 'token!', '(token).', '“token.”')
          .map((last) => [first, ...rest, last].join(' ')),
      );
    const space = fc.constantFrom(' ', '\n', '  ', '\r\n\t', '\u00A0');
    fc.assert(
      fc.property(fc.array(fc.tuple(sentence, space), { maxLength: 8 }), (parts) => {
        const joined = parts.flat().join('');
        expect(splitSentences(joined).map(([start, end]) => joined.slice(start, end))).toEqual(
          parts.map(([written]) => written),
        );
      }),
      { numRuns: 500 },
    );
  });
});

describe('extractStatements', () => {
  /** A sentence of a made-up document: `S7 MUST go.`, or `S7 goes.` without a keyword. */
  type Sentence = { keyword?: 'MUST' | 'MAY' | 'SHOULD NOT' };
  type Shape = {
    kind: 'paragraph' | 'item' | 'note' | 'code' | 'cell' | 'example';
    depth: number;
    sentences: Sentence[];
    /** The last sentence ends in a colon. */
    opens: boolean;
  };
  const sentence: fc.Arbitrary<Sentence> = fc.oneof(
    fc.constant({}),
    fc.constantFrom('MUST', 'MAY', 'SHOULD NOT').map((keyword) => ({ keyword }) as const),
  );
  const shape: fc.Arbitrary<Shape> = fc.record({
    kind: fc.constantFrom('paragraph', 'item', 'note', 'code', 'cell', 'example'),
    depth: fc.integer({ min: 1, max: 3 }),
    sentences: fc.array(sentence, { minLength: 1, maxLength: 3 }),
    opens: fc.boolean(),
  });
  /** A sentence with a list under it, since pieces in any order seldom make one. */
  const list = fc
    .tuple(shape, fc.array(shape, { minLength: 1, maxLength: 5 }))
    .map(([first, rest]): Shape[] => [
      { ...first, kind: 'paragraph', opens: true },
      ...rest.map((one): Shape => ({ ...one, kind: 'item' })),
    ]);
  const role = fc.constantFrom<SectionRole>(
    'body',
    'body',
    'body',
    'changes',
    'references',
    'back-index',
  );
  const shapes = fc.array(
    fc.record({
      role,
      informative: fc.constantFrom(false, false, false, true),
      shapes: fc
        .array(fc.oneof(list, fc.tuple(shape)), { maxLength: 5 })
        .map((groups) => groups.flat()),
    }),
    { minLength: 1, maxLength: 4 },
  );

  /** Writes the document, and keeps what each keyword sentence should come to. */
  function write(plan: { role: SectionRole; informative: boolean; shapes: Shape[] }[]) {
    let count = 0;
    /** Keyword sentences that must be listed, by name. */
    const listed = new Map<string, string>();
    const left = new Map<NotListedReason, number>();
    const sections = plan.map(({ role, informative, shapes }, s) => {
      const blocks = shapes.map(({ kind, depth, sentences, opens }): Block => {
        const aside = kind === 'note' || kind === 'example';
        let reason: NotListedReason | undefined;
        if (role === 'back-index') reason = 'repeated_in_appendix';
        else if (informative || aside) reason = 'informative_text';
        else if (role === 'references') reason = 'surrounding_text';
        else if (kind === 'code') reason = 'code_blocks';
        const texts = sentences.map(({ keyword }, i) => {
          const name = `S${count++}`;
          const end = opens && i === sentences.length - 1 ? ':' : '.';
          if (keyword === undefined) return `${name} goes${end}`;
          if (reason === undefined) listed.set(name, keyword);
          return `${name} ${keyword} go${end}`;
        });
        const held = sentences.filter(({ keyword }) => keyword !== undefined).length;
        // A block of code counts once.
        const units = kind === 'code' ? Math.min(held, 1) : held;
        if (reason !== undefined && units > 0) left.set(reason, (left.get(reason) ?? 0) + units);
        const text = texts.join(' ');
        if (kind === 'item') return { kind: 'list_item', text, depth };
        if (kind === 'note') return { kind, text, informative: true };
        if (kind === 'example') return { kind: 'paragraph', text, label: 'example' };
        if (kind === 'cell')
          return { kind: 'table', text: `Name\tRule\na\t${text}`, headerRows: 1 };
        return { kind, text };
      });
      return section(`${s + 1}`, { role, informative, blocks });
    });
    return { document: documentOf(sections), listed, left };
  }

  it('lists each keyword sentence once, or gives its keyword to the items below it, and counts the rest', () => {
    let passedOn = 0;
    fc.assert(
      fc.property(shapes, (plan) => {
        const { document, listed, left } = write(plan);
        const { statements, notListed } = extractStatements(document);

        const own = new Map<string, number>();
        const inherited = new Set<string>();
        for (const { text, keywords, context, sectionId } of statements) {
          const blocks = document.sections.find(({ id }) => id === sectionId)?.blocks ?? [];
          expect(blocks.filter((block) => block.text.includes(text))).toHaveLength(1);
          expect(keywords.length).toBeGreaterThan(0);
          const [keyword = ''] = keywords;
          const name = /\bS\d+(?= (?:MUST|MAY|SHOULD NOT) )/.exec(text)?.[0];
          if (name === undefined) {
            // It took its keyword from a sentence above it.
            const introduction = context.findLast((above) => above.includes(` ${keyword} `));
            expect(introduction).toMatch(/:$/);
            inherited.add(/^S\d+/.exec(introduction ?? '')?.[0] ?? '');
          } else {
            expect(keywords).toEqual([listed.get(name)]);
            own.set(name, (own.get(name) ?? 0) + 1);
          }
        }
        for (const name of listed.keys()) {
          // Listed by itself or passed on, and never both or twice.
          expect([name, (own.get(name) ?? 0) + (inherited.has(name) ? 1 : 0)]).toEqual([name, 1]);
        }
        expect(own.size + inherited.size).toBe(listed.size);
        expect(new Map(notListed.map(({ reason, count }) => [reason, count]))).toEqual(left);
        passedOn += inherited.size;
      }),
      { numRuns: 400 },
    );
    expect(passedOn).toBeGreaterThan(50);
  });
});

/** A tree of sections with few headings, so that many repeat, and with addresses of each kind. */
const sections = fc
  .array(
    fc.record({
      heading: fc.constantFrom('Overview', 'Examples', 'Errors', 'overview', '“Errors”', 'Tokens'),
      up: fc.nat(3),
      isNumbered: fc.boolean(),
      texts: fc.array(fc.constantFrom('A client MUST ask.', 'It is so.', 'Servers MAY wait:'), {
        maxLength: 3,
      }),
    }),
    { minLength: 1, maxLength: 14 },
  )
  .map((plans) => {
    const above: string[] = [];
    return plans.map(({ heading, up, isNumbered, texts }, i) => {
      above.length = Math.max(0, above.length - up);
      const parent = above.at(-1);
      const id = isNumbered ? `${i + 1}.${i}` : `part-${i}`;
      above.push(id);
      return section(id, {
        heading,
        level: above.length,
        blocks: texts.map((text, b) => ({ kind: 'paragraph', text, anchor: `p-${i}-${b}` })),
        ...(isNumbered ? { number: id, anchor: `section-${id}` } : {}),
        ...(parent !== undefined && { parent }),
      });
    });
  });

describe('comparison', () => {
  const side = (list: ParsedSection[], body: BodyId, id = 'SPEC'): ComparedDocument => ({
    document: { ...documentOf(list), entryId: id },
    entry: { id, body },
  });
  const headingOf = ({ heading, parent = '' }: ParsedSection) =>
    `${parent}/${heading.toLowerCase().replace(/[“”]/g, '')}`;

  it('finds nothing between a document and itself, but siblings that share a heading', () => {
    fc.assert(
      fc.property(sections, fc.constantFrom<BodyId>('w3c', 'ietf'), (list, body) => {
        const same = structuredClone(list);
        const rows = pairSections(side(list, body), [side(same, body)]);
        const counts = Map.groupBy(list, headingOf);
        for (const row of rows) {
          expect(['paired', 'unpaired']).toContain(row.change);
          if (row.change === 'paired') {
            expect(row.new.section.id).toBe(row.old.section.id);
            expect(sectionChanged(row.old.section, row.new.section)).toBe(false);
          } else if (row.old) {
            const { section: lone } = row.old;
            const isTwin = (counts.get(headingOf(lone))?.length ?? 0) > 1;
            const isBelowOne = rows.some(
              (r) => r.change === 'unpaired' && r.old?.section.id === lone.parent,
            );
            expect(isTwin || isBelowOne).toBe(true);
          }
        }
        // W3C's anchors are names, so nothing is left there at all.
        if (body === 'w3c') expect(rows).toHaveLength(list.length);
        const [old, newer] = [list, same].map((l) => extractStatements(documentOf(l)).statements);
        expect(diffStatements(old ?? [], newer ?? [])).toEqual({ added: [], removed: [] });
      }),
      { numRuns: 400 },
    );
  });

  it('has every section of either side in one row, those of the new side in their order', () => {
    fc.assert(
      fc.property(sections, sections, sections, (list, first, second) => {
        const newer = [side(first, 'ietf', 'A'), side(second, 'ietf', 'B')];
        const rows = pairSections(side(list, 'ietf'), newer);
        const old = rows.flatMap((row) => (row.old ? [row.old.section] : []));
        expect(old).toHaveLength(list.length);
        expect(new Set(old)).toEqual(new Set(list));
        const placed = rows.flatMap((row) => (row.new ? [row.new.section] : []));
        expect(placed).toEqual([...first, ...second]);
      }),
      { numRuns: 300 },
    );
  });
});

describe('addresses', () => {
  it('give every section and every block of a document its own place', () => {
    fc.assert(
      fc.property(sections, (list) => {
        const index = indexAddresses(list);
        const find = (value: string, kind: Locator['kind'] = 'text') =>
          findAddress(index, { kind, value });
        for (const own of list) {
          expect(find(own.id)).toEqual([{ section: own }]);
          if (own.number)
            expect(find(`Section ${own.number}.`, 'number')).toEqual([{ section: own }]);
          expect(find(own.heading).map((place) => place.section)).toContain(own);
          for (const [first, { anchor = '' }] of own.blocks.entries()) {
            const place = { section: own, blocks: { first, end: first + 1 } };
            expect(find(anchor.toUpperCase(), 'anchor')).toEqual([place]);
          }
        }
      }),
      { numRuns: 300 },
    );
  });

  it('are places of the document for any text, and candidates are five of its sections at most', () => {
    const kind = fc.constantFrom<Locator['kind']>(
      ...([
        'number',
        'anchor',
        'page',
        'line',
        'control',
        'criterion',
        'requirement',
        'example',
        'text',
      ] as const),
    );
    const value = fc.oneof(
      fc.string({ unit: 'binary', maxLength: 40 }),
      fc
        .array(
          fc.constantFrom(
            '1',
            '.',
            '2',
            '-',
            'AC-2',
            '(3)',
            'p',
            '#',
            'part-',
            'Errors',
            ' ',
            'section-',
            '/',
          ),
          {
            maxLength: 8,
          },
        )
        .map((pieces) => pieces.join('')),
    );
    fc.assert(
      fc.property(sections, kind, value, (list, k, v) => {
        const index = indexAddresses(list);
        for (const { section: at, blocks } of findAddress(index, { kind: k, value: v })) {
          expect(list).toContain(at);
          if (!blocks) continue;
          expect(blocks.first).toBeLessThan(blocks.end);
          expect(blocks.end).toBeLessThanOrEqual(at.blocks.length);
        }
        const near = nearestSections(index, { kind: k, value: v });
        expect(near.length).toBeLessThanOrEqual(5);
        expect(new Set(near).size).toBe(near.length);
        for (const candidate of near) expect(list).toContain(candidate);
      }),
      { numRuns: 500 },
    );
  });
});

describe('cost', () => {
  /** The CPU time of one call, in microseconds. */
  function cost(work: () => unknown): number {
    const start = process.cpuUsage();
    work();
    const { user, system } = process.cpuUsage(start);
    return user + system;
  }
  /** Eight times the input takes 8 to 18 times as long in linear time, since memory costs too, and over 40 in quadratic. The least of several rounds counts. The two sizes take turns, so that a slower core or a busy machine meets both. */
  function expectLinear<T>(
    size: number,
    make: (size: number) => T,
    scan: (input: T) => unknown,
    rounds = 6,
  ) {
    const [small, large] = [make(size), make(8 * size)];
    scan(large);
    let [least, most] = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
    for (let round = 0; round < rounds; round++) {
      for (let i = 0; i < 4; i++)
        least = Math.min(
          least,
          cost(() => scan(small)),
        );
      most = Math.min(
        most,
        cost(() => scan(large)),
      );
    }
    expect(most).toBeLessThan(28 * least);
  }
  /** Counts how often the scan reads a field of an item, which time alone shows only through the noise of memory: ten times the items are read ten times as often. */
  function expectReadInProportion<T extends object>(
    make: (size: number) => T[],
    scan: (items: T[]) => unknown,
  ) {
    const reads = (size: number) => {
      let count = 0;
      const get = (target: T, key: string | symbol) => {
        count++;
        return Reflect.get(target, key);
      };
      scan(make(size).map((item) => new Proxy(item, { get })));
      return count;
    };
    const small = reads(200);
    expect(small).toBeGreaterThan(200);
    expect(reads(2_000)).toBeLessThan(11 * small);
  }
  const oneBlock = (block: Block) => documentOf([section('1', { blocks: [block] })]);
  const listed = (document: ParsedDocument) => extractStatements(document).statements.length;

  it.each([
    ['sentences', 'A MUST b. ', 1],
    ['open brackets', '(a. ', 0],
    ['brackets', '(a. b) ', 0],
    ['initials', 'J. A ', 0],
    ['ellipses', '... ', 0],
    ['marks without white space', 'a.', 0],
  ])('of splitting follows the length of a text of %s', (_, unit, each) => {
    const make = (count: number) => unit.repeat(count);
    for (const count of [10_000, 80_000]) {
      const found = splitSentences(make(count)).length;
      if (each > 0) expect(found).toBe(each * count);
      else expect(found).toBeGreaterThan(0);
    }
    expectLinear(10_000, make, splitSentences);
  });

  it.each([
    ['keywords', 'MUST '],
    ['negated ones', 'is not generally recommended '],
    ['ones about a noun', 'an optional '],
  ])('of finding keywords follows the length of a text of %s', (_, unit) => {
    const make = (count: number) => unit.repeat(count);
    for (const count of [3_000, 24_000]) expect(findKeywords(make(count))).toHaveLength(count);
    expectLinear(3_000, make, findKeywords);
  });

  it.each([
    ['sentences', (n: number): Block => ({ kind: 'paragraph', text: 'A MUST b. '.repeat(n) })],
    [
      'tagged keywords',
      (n: number): Block => ({
        kind: 'paragraph',
        text: 'A MUST b. '.repeat(n),
        keywords: Array.from({ length: n }, () => 'MUST'),
      }),
    ],
    ['rows', (n: number): Block => ({ kind: 'table', headerRows: 0, text: 'a\tMUST\n'.repeat(n) })],
  ])('of listing follows the length of a block of %s', (_, block) => {
    for (const size of [2_000, 16_000]) expect(listed(oneBlock(block(size)))).toBe(size);
    expectLinear(2_000, (size) => oneBlock(block(size)), extractStatements);
  });

  it('of listing follows the number of items', () => {
    const make = (count: number) => [
      { kind: 'paragraph', text: 'A MUST:' } satisfies Block,
      ...Array.from(
        { length: count },
        (_, i): Block => ({ kind: 'list_item', text: `b${i}`, depth: 1 }),
      ),
    ];
    const list = (blocks: Block[]) => listed(documentOf([section('1', { blocks })]));
    for (const count of [200, 2_000]) expect(list(make(count))).toBe(count);
    expectReadInProportion(make, list);
  });

  describe('of listing a sentence with many keywords', () => {
    const struck = (count: number) =>
      oneBlock({ kind: 'paragraph', text: '~~a~~ MUST '.repeat(count) });
    const numbered = (count: number) => {
      const texts = Array.from({ length: count }, (_, i) => `a${i}`);
      return oneBlock({
        kind: 'paragraph',
        text: `${texts.join(' MUST ')} MUST`,
        requirements: texts.map((text, i) => ({ id: `M-${i}`, text })),
      });
    };

    it.each([1_000, 8_000])('reads each of %i beside struck parts', (count) => {
      const [all] = extractStatements(struck(count)).statements;
      expect(all?.keywords).toHaveLength(count);
    });

    it.each([1_000, 8_000])('reads each of %i beside numbered parts', (count) => {
      expect(listed(numbered(count))).toBe(count + 1);
    });

    // Eight times the text takes about eight times as long. It takes over 40 where each keyword is compared with every struck part.
    it('follows its length beside struck parts', () => {
      expectLinear(1_000, struck, extractStatements, 3);
    });

    // The same for the parts that the publisher numbered.
    it('follows its length beside numbered parts', () => {
      expectLinear(1_000, numbered, extractStatements, 3);
    });
  });

  it.each([
    ['numbers', 'Section 1, 1, and 1 '],
    ['open citations', '[aaa'],
    ['deep numbers', 'Appendix A.1.1.1.1.1.1.1.1.1.1.'],
  ])('of comparing follows the length of a sentence of %s', (_, unit) => {
    const make = (count: number) => {
      const { statements } = extractStatements(
        oneBlock({ kind: 'list_item', text: `It MUST be ${unit.repeat(count)}` }),
      );
      expect(statements).toHaveLength(1);
      return statements;
    };
    const lacking = (statements: ReturnType<typeof make>) => diffStatements(statements, []);
    for (const count of [2_000, 16_000]) expect(lacking(make(count)).removed).toHaveLength(1);
    expectLinear(2_000, make, lacking);
  });

  it.each([
    ['one heading', () => 'Example', 'unpaired', 2],
    ['headings of their own', (i: number) => `Heading ${i}`, 'paired', 1],
  ])('of pairing follows the number of sections with %s', (_, heading, change, rows) => {
    const make = (count: number) =>
      Array.from({ length: count }, (__, i) => section(`s${i}`, { heading: heading(i) }));
    const pair = (list: ParsedSection[]) => {
      const side = { document: documentOf(list), entry: { id: 'SPEC', body: 'ietf' as const } };
      return pairSections(side, [side]);
    };
    for (const count of [200, 2_000]) {
      const found = pair(make(count));
      expect(found).toHaveLength(rows * count);
      expect(found.filter((row) => row.change === change)).toHaveLength(rows * count);
    }
    expectReadInProportion(make, pair);
  });

  it('of looking an address up follows the number of sections', () => {
    const make = (count: number) =>
      Array.from({ length: count }, (_, i) =>
        section(`s${i}`, {
          number: `1.${i}`,
          heading: `Heading ${i}`,
          blocks: [{ kind: 'paragraph', text: 'a', ids: [`line-${i}`] }],
        }),
      );
    const look = (list: ParsedSection[]) => {
      const index = indexAddresses(list);
      const last = `${list.length - 1}`;
      return [
        ...findAddress(index, { kind: 'text', value: `heading ${last}` }).map(
          (place) => place.section.id,
        ),
        ...findAddress(index, { kind: 'line', value: last }).map((place) => place.section.id),
        ...nearestSections(index, { kind: 'number', value: `1.${list.length}` }).map(
          ({ id }) => id,
        ),
      ];
    };
    for (const count of [200, 2_000]) {
      expect(look(make(count))).toEqual([1, 1, 1, 2, 3, 4, 5].map((back) => `s${count - back}`));
    }
    expectReadInProportion(make, look);
  });
});
