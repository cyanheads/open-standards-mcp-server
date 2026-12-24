/**
 * @fileoverview What a call reads of a document: which blocks its addresses give, each once and in the order they were named, and how a limit cuts them into pages.
 * @module tests/domain/reading.test
 */

import { describe, expect, it } from 'vitest';
import type { Place } from '../../src/domain/address.js';
import type { Block, ParsedSection, SectionRole } from '../../src/domain/model.js';
import {
  childrenOf,
  outlineOf,
  pageOf,
  pathOf,
  type Span,
  spansOf,
  wholeText,
} from '../../src/domain/reading.js';

/** A section with `size` paragraphs, or with the blocks given. */
function section(
  id: string,
  size: number | Block[],
  more: Partial<ParsedSection> = {},
): ParsedSection {
  const above = id.includes('.') ? id.slice(0, id.lastIndexOf('.')) : undefined;
  return {
    id,
    number: id,
    heading: `Heading ${id}`,
    level: id.split('.').length,
    ...(above !== undefined && { parent: above }),
    informative: false,
    role: 'body',
    url: `https://text.test/#${id}`,
    blocks:
      typeof size === 'number'
        ? Array.from({ length: size }, (_, i) => ({ kind: 'paragraph', text: `${id}/${i}` }))
        : size,
    ...more,
  };
}

const whole = (of: ParsedSection): Place => ({ section: of });
const part = (of: ParsedSection, first: number, end = first + 1): Place => ({
  section: of,
  blocks: { first, end },
});

/** `1:0-3` is the first three blocks of section 1. */
const written = (spans: readonly Span[]) =>
  spans.map(({ end, first, section: { id } }) => `${id}:${first}-${end}`);

describe('spansOf', () => {
  const one = section('1', 9);
  const two = section('2', 4);

  it('gives a section whole and a block alone, in the order they were named', () => {
    expect(written(spansOf([part(two, 1), whole(one), part(two, 3)]))).toEqual([
      '2:1-2',
      '1:0-9',
      '2:3-4',
    ]);
    expect(spansOf([])).toEqual([]);
  });

  it('adds to one block the list it introduces, and to several blocks nothing', () => {
    const steps = section('3', [
      { kind: 'paragraph', text: 'Before.' },
      { kind: 'paragraph', text: 'Run these steps:' },
      { kind: 'list_item', text: 'First.', depth: 1 },
      { kind: 'list_item', text: 'Second.', depth: 1 },
      { kind: 'paragraph', text: 'After.' },
    ]);
    expect(written(spansOf([part(steps, 1)]))).toEqual(['3:1-4']);
    expect(written(spansOf([part(steps, 0, 2)]))).toEqual(['3:0-2']);
  });

  it.each<[string, [number, number][], string[]]>([
    [
      'the same twice',
      [
        [2, 4],
        [2, 4],
      ],
      ['1:2-4'],
    ],
    [
      'one inside another',
      [
        [1, 6],
        [2, 4],
      ],
      ['1:1-6'],
    ],
    [
      'one around another',
      [
        [2, 4],
        [1, 6],
      ],
      ['1:1-6'],
    ],
    [
      'an overlap',
      [
        [2, 5],
        [4, 7],
      ],
      ['1:2-7'],
    ],
    [
      'what follows directly',
      [
        [2, 4],
        [4, 6],
      ],
      ['1:2-6'],
    ],
    [
      'what comes directly before',
      [
        [4, 6],
        [2, 4],
      ],
      ['1:2-6'],
    ],
    [
      'a gap of one block',
      [
        [2, 4],
        [5, 7],
      ],
      ['1:2-4', '1:5-7'],
    ],
    [
      'a bridge between two',
      [
        [0, 2],
        [6, 8],
        [2, 6],
      ],
      ['1:0-8'],
    ],
    [
      'a bridge between three',
      [
        [0, 2],
        [4, 6],
        [8, 9],
        [1, 9],
      ],
      ['1:0-9'],
    ],
  ])('joins what shares or touches: %s', (_, ranges, expected) => {
    expect(written(spansOf(ranges.map(([first, end]) => part(one, first, end))))).toEqual(expected);
  });

  it('leaves blocks of the same numbers in two sections apart', () => {
    expect(written(spansOf([part(one, 1, 3), part(two, 1, 3)]))).toEqual(['1:1-3', '2:1-3']);
  });

  it('keeps what was joined where the first of it was named', () => {
    const spans = spansOf([part(one, 0, 2), whole(two), part(one, 6, 8), part(one, 2, 6)]);
    expect(written(spans)).toEqual(['1:0-8', '2:0-4']);
  });

  // The blocks named first come first, however the ones between them were joined.
  it('keeps that place when a later one had been joined before', () => {
    const places = [part(one, 0, 2), whole(two), part(one, 6, 8), part(one, 2, 3), part(one, 3, 6)];
    expect(written(spansOf(places))).toEqual(['1:0-8', '2:0-4']);
  });

  it('gives a heading without text once', () => {
    const heading = section('4', 0);
    expect(written(spansOf([whole(heading), whole(two), whole(heading)]))).toEqual([
      '4:0-0',
      '2:0-4',
    ]);
  });

  it('adds what is nested in a section at any depth, and nothing beside it', () => {
    const sections = ['1', '1.1', '1.1.1', '1.2', '2', '2.1', '10', '10.1'].map((id) =>
      section(id, 2),
    );
    const at = (id: string) => sections.find((each) => each.id === id) as ParsedSection;
    const read = (...places: Place[]) => written(spansOf(places, sections));
    expect(read(whole(at('1')))).toEqual(['1:0-2', '1.1:0-2', '1.1.1:0-2', '1.2:0-2']);
    expect(read(whole(at('1.1')))).toEqual(['1.1:0-2', '1.1.1:0-2']);
    // A block has nothing nested in it.
    expect(read(part(at('1'), 1))).toEqual(['1:1-2']);
    // What was named by itself first stays first, and comes once.
    expect(read(whole(at('1.1.1')), whole(at('1')))).toEqual([
      '1.1.1:0-2',
      '1:0-2',
      '1.1:0-2',
      '1.2:0-2',
    ]);
    expect(written(spansOf([whole(at('1'))]))).toEqual(['1:0-2']);
  });

  it('leaves the places it was given as they were', () => {
    const places = [part(one, 2, 4), part(one, 3, 6)];
    const before = structuredClone(places);
    spansOf(places);
    expect(places).toEqual(before);
  });
});

describe('wholeText', () => {
  it('sets aside five kinds of section, and nothing else', () => {
    const kept: SectionRole[] = ['front', 'body', 'changes'];
    const skipped: SectionRole[] = [
      'toc',
      'boilerplate',
      'references',
      'acknowledgements',
      'back-index',
    ];
    const roles = [...skipped, ...kept].toSorted();
    const sections = roles.map((role, i) => section(String(i), 1, { role }));
    const { leftOut, spans } = wholeText(sections);
    expect(leftOut.map(({ role }) => role)).toEqual(skipped.toSorted());
    expect(spans.map((span) => span.section.role)).toEqual(kept.toSorted());
    expect(spans.every(({ end, first }) => first === 0 && end === 1)).toBe(true);
  });
});

describe('pageOf', () => {
  /** Sizes 3, 0, 0, 2, 1, 0: headings in the middle and at the end. */
  const spans: Span[] = [3, 0, 0, 2, 1, 0].map((size, i) => ({
    section: section(String(i + 1), size),
    first: 0,
    end: size,
  }));
  const page = (offset: number, limit: number, of: readonly Span[] = spans) => {
    const { next, rows, total } = pageOf(of, offset, limit);
    return {
      next,
      total,
      rows: rows.map((row) => `${written([row])[0]}${row.isStart ? '' : ' goes on'}`),
    };
  };

  it('cuts sections, and says which ones go on from the page before', () => {
    expect(page(0, 2)).toEqual({ total: 6, next: 2, rows: ['1:0-2'] });
    expect(page(2, 2)).toEqual({
      total: 6,
      next: 4,
      rows: ['1:2-3 goes on', '2:0-0', '3:0-0', '4:0-1'],
    });
    expect(page(4, 2)).toEqual({
      total: 6,
      next: undefined,
      rows: ['4:1-2 goes on', '5:0-1', '6:0-0'],
    });
  });

  it('puts a heading on the page of what follows it, and the last one on the last page', () => {
    // The first page ends exactly where the headings stand.
    expect(page(0, 3)).toEqual({ total: 6, next: 3, rows: ['1:0-3'] });
    expect(page(3, 3).rows).toEqual(['2:0-0', '3:0-0', '4:0-2', '5:0-1', '6:0-0']);
  });

  it('has no next page once the last block is on it', () => {
    expect(page(0, 5).next).toBe(5);
    expect(page(0, 6).next).toBeUndefined();
    expect(page(0, 7)).toEqual(page(0, 6));
    expect(page(0, 6).rows).toEqual(['1:0-3', '2:0-0', '3:0-0', '4:0-2', '5:0-1', '6:0-0']);
  });

  it('counts from the first block of a span, and not of its section', () => {
    const inner: Span[] = [
      { section: section('7', 20), first: 5, end: 9 },
      { section: section('8', 20), first: 12, end: 14 },
    ];
    expect(page(0, 3, inner)).toEqual({ total: 6, next: 3, rows: ['7:5-8'] });
    expect(page(3, 3, inner)).toEqual({
      total: 6,
      next: undefined,
      rows: ['7:8-9 goes on', '8:12-14'],
    });
  });

  it('of headings alone is one page, and of nothing an empty one', () => {
    const headings = spans.filter(({ end }) => end === 0);
    expect(page(0, 1, headings)).toEqual({
      total: 0,
      next: undefined,
      rows: ['2:0-0', '3:0-0', '6:0-0'],
    });
    expect(page(0, 1, [])).toEqual({ total: 0, next: undefined, rows: [] });
  });

  it.each([1, 2, 3, 4, 5, 6])(
    'holds every block and every heading once in a walk of %d',
    (limit) => {
      const seen: string[] = [];
      const starts: string[] = [];
      let at: number | undefined = 0;
      let pages = 0;
      while (at !== undefined) {
        const { next, rows } = pageOf(spans, at, limit);
        for (const { end, first, isStart, section: of } of rows) {
          seen.push(
            ...(first === end ? [of.id] : of.blocks.slice(first, end).map(({ text }) => text)),
          );
          if (isStart) starts.push(of.id);
        }
        at = next;
        pages++;
      }
      expect(seen).toEqual(['1/0', '1/1', '1/2', '2', '3', '4/0', '4/1', '5/0', '6']);
      expect(starts).toEqual(['1', '2', '3', '4', '5', '6']);
      expect(pages).toBe(Math.ceil(6 / limit));
    },
  );
});

describe('the headings around a section', () => {
  const { number: _, ...unnumbered } = section('1.2.1', 1, { heading: 'Notes', level: 3 });
  const sections = [
    section('front', 1, { heading: '', level: 1 }),
    section('1', 1),
    section('1.1', 1),
    section('1.2', 0),
    unnumbered,
    section('1.2.1.1', 1),
    section('2', 1),
  ];
  const byId = new Map(sections.map((each) => [each.id, each]));

  it('are those directly under it', () => {
    const children = [...childrenOf(sections)].map(([id, below]) => [id, below.map((it) => it.id)]);
    expect(children).toEqual([
      ['1', ['1.1', '1.2']],
      ['1.2', ['1.2.1']],
      ['1.2.1', ['1.2.1.1']],
    ]);
  });

  it('are those above it, outermost first, with the numbers they have', () => {
    expect(pathOf({ parent: '1.2.1' }, byId)).toEqual(['1 Heading 1', '1.2 Heading 1.2', 'Notes']);
    expect(pathOf({ parent: '1' }, byId)).toEqual(['1 Heading 1']);
    expect(pathOf({}, byId)).toEqual([]);
  });

  it('make an outline down to a depth, with how many are under each at any depth', () => {
    const outline = (depth: number) =>
      outlineOf(sections, depth).map(({ nested, section: { id } }) => [id, nested]);
    expect(outline(1)).toEqual([
      ['front', 0],
      ['1', 4],
      ['2', 0],
    ]);
    expect(outline(2)).toEqual([
      ['front', 0],
      ['1', 4],
      ['1.1', 0],
      ['1.2', 2],
      ['2', 0],
    ]);
    expect(outline(9)).toHaveLength(7);
    expect(outline(0)).toEqual([]);
  });
});
