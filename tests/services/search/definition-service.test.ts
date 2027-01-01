/**
 * @fileoverview The search for definitions: whose they are, where a document has their words, which documents are read for these, and what is said when some can't be.
 * @module tests/services/search/definition-service
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import type { Definition, ParsedSection } from '../../../src/domain/model.js';
import type {
  DefinitionResult,
  DefinitionResults,
} from '../../../src/services/search/definition-service.js';
import { HOUR, listed, numbered, silence } from '../index/fill-world.js';
import {
  type BlockLike,
  type FakeList,
  isWaiting,
  lockStore,
  type SearchWorld,
  type Served,
  searchWorld,
  section,
  until,
} from './search-world.js';

/** What webref keeps of a term: its place, without its words. */
const marked = (entryId: string, anchor: string, more: Partial<Definition> = {}): Definition => ({
  term: 'zebra',
  basis: 'marked',
  entryId,
  anchor,
  url: `https://w3c.test/${entryId}#${anchor}`,
  ...more,
});
const glossary = (text: string, more: Partial<Definition>): Definition => ({
  term: 'zebra',
  basis: 'glossary',
  text,
  url: 'https://nist.test/glossary/zebra',
  ...more,
});

const w3c = (ids: readonly string[]): FakeList => ({
  bodies: ['w3c'],
  // The later in the list, the newer.
  entries: ids.map((id, i) => listed('w3c', id, { published: `${2001 + i}-01-01` })),
});
const webref = (definitions: Definition[], more: Partial<FakeList> = {}): FakeList => ({
  bodies: ['w3c'],
  gives: ['definitions'],
  needs: ['w3c'],
  definitions,
  ...more,
});
const terminology = (words: string, more: Partial<ParsedSection> = {}) =>
  section(
    '1',
    'Terminology',
    [{ kind: 'definition', terms: ['zebra'], text: `zebra\n${words}` }],
    more,
  );

const reads = ({ asked }: SearchWorld) => asked.filter((each) => each.startsWith('read '));
/** Each row as `css: its words`. */
const rowsOf = ({ definitions }: DefinitionResults) =>
  definitions.map(
    ({ definition: { source, text }, document }) => `${document?.entry.id ?? source}: ${text}`,
  );

describe('whose definitions there are', () => {
  it('compares the complete wording across pages and preserves the opening page and PDF address', async () => {
    const entryId = 'SP800-66r2';
    const world = await searchWorld({
      nist: { bodies: ['nist'], entries: [listed('nist', entryId)] },
      'nist-glossary': {
        bodies: ['nist'],
        gives: ['definitions'],
        needs: ['nist'],
        definitions: [
          glossary('A plan: First. Second. Note: Full wording.', { term: 'Health plan', entryId }),
          glossary('A plan: First. Second.', { term: 'health plan', entryId }),
        ],
      },
    });
    await world.list();
    const url = 'https://nist.test/a.pdf#page=6';
    await world.store(entryId, [
      section(
        'B',
        'Glossary',
        [
          { kind: 'definition', terms: ['health plan'], text: 'health plan\nA plan:', page: 7 },
          { kind: 'list_item', text: 'First.', page: 7 },
          { kind: 'list_item', text: 'Second.', page: 8 },
          { kind: 'paragraph', text: 'Note: Full wording.', page: 8 },
          { kind: 'definition', terms: ['user'], text: 'user\nA person.', page: 8 },
        ],
        { url },
      ),
    ]);
    const result = await world.define({ term: 'health plan' });
    expect(result.total).toBe(2);
    expect(result.definitions).toContainEqual(
      expect.objectContaining({
        page: 7,
        definition: expect.objectContaining({
          url: 'https://nist.test/a.pdf#page=7',
          sectionId: 'B',
          basis: 'terminology_section',
          text: 'health plan\nA plan:\nFirst.\nSecond.\nNote: Full wording.',
        }),
      }),
    );
  });

  const start = async () => {
    const world = await searchWorld({
      ietf: {
        bodies: ['ietf'],
        entries: [
          listed('ietf', 'RFC1', { published: '1981-01-01' }),
          listed('ietf', 'draft-x', { indexable: false }),
        ],
      },
      w3c: w3c(['dom', 'css']),
      webref: webref([marked('css', 'z', { definedFor: 'animal' })]),
      nist: { bodies: ['nist'], entries: [listed('nist', 'SP1', { published: '2011-01-01' })] },
      glossary: {
        bodies: ['nist'],
        gives: ['definitions'],
        needs: ['nist'],
        definitions: [
          glossary('From a note.', { entryId: 'SP1' }),
          glossary('From a book.', { source: 'Book of Animals' }),
          glossary('From an old book.', { source: 'Old Book', sourceStatus: 'Withdrawn' }),
        ],
      },
    });
    await world.list();
    await world.store('RFC1', [terminology('From an RFC.')]);
    await world.store('css', [
      section('2', 'Animals', [
        { ids: ['z'], defines: [{ term: 'zebra', id: 'z' }], text: 'A zebra is a box.' },
      ]),
    ]);
    await world.store('dom', [
      section('3', 'Trees', [
        { defines: [{ term: 'Zebras', id: 'zz' }], anchor: 'zz', text: 'Zebras are nodes.' },
      ]),
    ]);
    await world.store('draft-x', [terminology('From a draft.')], { scope: 'named' });
    return world;
  };

  it('are marked ones, those of a glossary, and those of terminology sections, each place once', async () => {
    const world = await start();
    const page = await world.define({ term: 'zebra' });

    const brief = ({ definition, document, ...rest }: DefinitionResult) => {
      const { basis, definedFor, source, term, text } = definition;
      const shown = { basis, definedFor, source, term, text, of: document?.entry.id, ...rest };
      return Object.fromEntries(Object.entries(shown).filter(([, value]) => value !== undefined));
    };
    const standing = { isCurrent: true, isDraft: false, stepsFollow: false };
    expect(page.definitions.map(brief)).toEqual([
      // SP1 is of 2011 and RFC1 of 1981. What has no date comes after them, and then the one that belongs to something.
      {
        ...standing,
        of: 'SP1',
        basis: 'glossary',
        status: 'Final',
        term: 'zebra',
        text: 'From a note.',
      },
      {
        ...standing,
        of: 'RFC1',
        basis: 'terminology_section',
        status: 'Proposed Standard',
        term: 'zebra',
        text: 'zebra\nFrom an RFC.',
      },
      {
        basis: 'glossary',
        source: 'Book of Animals',
        stepsFollow: false,
        term: 'zebra',
        text: 'From a book.',
      },
      {
        ...standing,
        of: 'css',
        basis: 'marked',
        // The list says what it belongs to, and the document has the words.
        definedFor: 'animal',
        status: 'Recommendation',
        term: 'zebra',
        text: 'A zebra is a box.',
      },
      // The same word in another form comes after every one that is as it was asked for.
      {
        ...standing,
        of: 'dom',
        basis: 'marked',
        status: 'Recommendation',
        term: 'Zebras',
        text: 'Zebras are nodes.',
      },
    ]);
    // The withdrawn book. The draft is nobody's but its own caller's.
    expect(page).toMatchObject({ total: 5, supersededMatches: 1, similarTerms: [] });
    expect(page.documents.map(({ entry }) => entry.id)).toEqual(['SP1', 'RFC1', 'css', 'dom']);
    expect(world.asked).toEqual([]);
  });

  it('come first when the term is spelled as the caller spells it', async () => {
    const world = await start();
    const { definitions } = await world.define({ term: 'Zebras' });
    expect(definitions.map(({ document }) => document?.entry.id)).toEqual([
      'dom',
      'SP1',
      'RFC1',
      undefined,
      'css',
    ]);
  });

  it('are those of a source outside the catalog too, with the publisher of the glossary alone', async () => {
    const world = await start();
    const old = { includeSuperseded: true };
    expect(rowsOf(await world.define({ term: 'zebra', bodies: ['nist'], ...old }))).toEqual([
      'SP1: From a note.',
      'Book of Animals: From a book.',
      'Old Book: From an old book.',
    ]);
    const others = await world.define({ term: 'zebra', bodies: ['w3c', 'ietf'], ...old });
    expect(rowsOf(others)).toEqual([
      'RFC1: zebra\nFrom an RFC.',
      'css: A zebra is a box.',
      'dom: Zebras are nodes.',
    ]);
  });

  it('are of a document outside the index only for a call that names it', async () => {
    const world = await start();
    const named = await world.define({ term: 'zebra', documents: ['draft-x', 'RFC 1'] });
    expect(rowsOf(named).sort()).toEqual([
      'RFC1: zebra\nFrom an RFC.',
      'draft-x: zebra\nFrom a draft.',
    ]);
    expect(named).toMatchObject({ total: 2, supersededMatches: 0 });
  });

  it("has a glossary's word on its source before what the publisher's list says of it", async () => {
    const world = await searchWorld({
      nist: { bodies: ['nist'], entries: [listed('nist', 'SP1')] },
      glossary: {
        bodies: ['nist'],
        gives: ['definitions'],
        needs: ['nist'],
        definitions: [glossary('Old.', { entryId: 'SP1', sourceStatus: 'Superseded' })],
      },
    });
    const none = await world.define({ term: 'zebra' });
    expect(none).toMatchObject({ total: 0, supersededMatches: 1 });
    const { definitions } = await world.define({ term: 'zebra', includeSuperseded: true });
    expect(world.entry('SP1').currency.isCurrent).toBe(true);
    expect(definitions).toMatchObject([
      { isCurrent: false, status: 'Superseded', document: { currency: { isCurrent: true } } },
    ]);
  });
});

describe('the words at a place', () => {
  /** The words that a document has where a list says the term is defined. */
  const wordsAt = async (anchor: string, sections: ParsedSection[]) => {
    const world = await searchWorld({ w3c: w3c(['css']), webref: webref([marked('css', anchor)]) });
    await world.list();
    await world.store('css', sections);
    const { definitions } = await world.define({ term: 'zebra' });
    expect(definitions).toHaveLength(1);
    const [found] = definitions;
    return {
      page: found?.page,
      stepsFollow: found?.stepsFollow,
      text: found?.definition.text,
    };
  };

  it.each([
    ['the anchor of a block', 'b1', 'By its anchor.'],
    ['another id of a block', 'b2', 'By an id.'],
    ['the id of a term it defines', 'b3', 'By a term.'],
    ['the anchor of a heading', 's2', 'First under a heading.'],
    ['another id of a heading', 'h2', 'First under a heading.'],
    ['a heading with nothing under it', 's3', undefined],
    ['a place the document lacks', 'b9', undefined],
  ])('are found by %s', async (_, anchor, text) => {
    const found = await wordsAt(anchor, [
      section('1', 'Animals', [
        'Nothing.',
        { anchor: 'b1', text: 'By its anchor.' },
        { ids: ['b2'], text: 'By an id.' },
        { defines: [{ term: 'okapi', id: 'b3' }], text: 'By a term.' },
      ]),
      section('2', 'Zebras', ['First under a heading.', 'Second.'], { ids: ['h2'] }),
      section('3', 'Nothing', []),
    ]);
    expect(found).toEqual({ page: undefined, stepsFollow: false, text });
  });

  const opening = { anchor: 'z', text: 'A zebra has these parts:' };
  const item = (text: string, more = {}): BlockLike => ({
    kind: 'list_item',
    depth: 1,
    text,
    ...more,
  });
  const step = (text: string) => item(text, { algorithm: true });
  it.each<[string, BlockLike[], { stepsFollow: boolean; text: string }]>([
    [
      'go on with the list they introduce',
      [opening, item('Stripes'), item('Hooves'), 'Something else.'],
      { stepsFollow: false, text: 'A zebra has these parts:\nStripes\nHooves' },
    ],
    [
      'do so from the block that defines the term by its id',
      [{ defines: [{ term: 'okapi', id: 'z' }], text: 'An okapi has:' }, item('Stripes')],
      { stepsFollow: false, text: 'An okapi has:\nStripes' },
    ],
    [
      'stop where the steps of an algorithm begin',
      [opening, step('Let zebra be null.'), step('Return zebra.')],
      { stepsFollow: true, text: 'A zebra has these parts:' },
    ],
    [
      'announce steps that come after more paragraphs',
      [
        { anchor: 'z', text: 'To zebra, given a box, run the steps below.' },
        'The box can be null.',
        'It is one.',
        step('Return.'),
      ],
      { stepsFollow: true, text: 'To zebra, given a box, run the steps below.' },
    ],
    [
      'do not announce the steps of something else',
      [
        { anchor: 'z', text: 'To zebra, run the steps of another specification.' },
        'To okapi, run these steps.',
        step('Return.'),
      ],
      { stepsFollow: false, text: 'To zebra, run the steps of another specification.' },
    ],
    [
      'announce none when there are none after them',
      [step('Before it.'), { anchor: 'z', text: 'To zebra, run the steps elsewhere.' }, 'More.'],
      { stepsFollow: false, text: 'To zebra, run the steps elsewhere.' },
    ],
    [
      'announce none when they do not say so',
      [{ anchor: 'z', text: 'A zebra is what the steps give.' }, 'More.', step('Return.')],
      { stepsFollow: false, text: 'A zebra is what the steps give.' },
    ],
  ])('%s', async (_, blocks, expected) => {
    const found = await wordsAt('z', [section('1', 'Animals', blocks)]);
    expect(found).toEqual({ page: undefined, ...expected });
  });

  it('are on the page of a PDF that their beginning is on', async () => {
    const found = await wordsAt('z', [
      section('1', 'Animals', [
        { page: 6, text: 'Before.' },
        { ...opening, page: 7 },
        item('Stripes', { page: 8 }),
      ]),
    ]);
    expect(found).toEqual({
      page: 7,
      stepsFollow: false,
      text: 'A zebra has these parts:\nStripes',
    });
  });

  it('are given to each term that is defined there', async () => {
    const world = await searchWorld({
      w3c: w3c(['css']),
      webref: webref([marked('css', 'z'), marked('css', 'y', { term: 'Zebra' })]),
    });
    await world.list();
    await world.store('css', [section('1', 'Animals', [{ ids: ['y', 'z'], text: 'Either.' }])]);
    expect(rowsOf(await world.define({ term: 'zebra' }))).toEqual(['css: Either.', 'css: Either.']);
  });

  it('are found by the section and the text when the document gives the place no name', async () => {
    const world = await searchWorld({
      ietf: { bodies: ['ietf'], entries: [listed('ietf', 'RFC1')] },
    });
    await world.list();
    const text = 'zebra\nHas steps.';
    const place = { kind: 'definition' as const, terms: ['zebra'], text };
    await world.store('RFC1', [
      // The same words where no term is defined, on another page.
      section('1', 'Scope', [{ page: 1, text }]),
      section('2', 'Terminology', [
        { kind: 'definition', terms: ['okapi'], page: 2, text: 'okapi\nNone.' },
        { ...place, page: 3 },
        step('Return.'),
      ]),
    ]);
    const { definitions } = await world.define({ term: 'zebra' });
    expect(definitions).toMatchObject([{ page: 3, stepsFollow: true, definition: { text } }]);
  });
});

describe('the documents that are read for their words', () => {
  const ids = numbered('spec-', 7);
  const text = [section('1', 'Animals', [{ ids: ['z'], text: 'A zebra.' }])];
  const seven = async (served: Record<string, Served> = {}, rest: Definition[] = []) => {
    const world = await searchWorld(
      {
        w3c: w3c([...ids, 'none']),
        webref: webref([...ids.map((id) => marked(id, 'z')), ...rest]),
      },
      { ...Object.fromEntries(ids.map((id) => [id, text])), ...served },
    );
    await world.list();
    return world;
  };

  it.each([
    [500, 5],
    [3, 3],
    [1, 1],
  ])('are the first five that a page of %i shows without them', async (limit, count) => {
    const world = await seven();
    const page = await world.define({ term: 'zebra', limit });
    const newest = [...ids].reverse();
    expect(reads(world)).toEqual(newest.slice(0, count).map((id) => `read ${id}`));
    expect(rowsOf(page)).toEqual(
      newest.slice(0, limit).map((id, i) => `${id}: ${i < count ? 'A zebra.' : undefined}`),
    );
    expect(page.coverage).toMatchObject([{ body: 'w3c', documents: 8, readNow: count }]);
    expect(page.total).toBe(7);

    // A later page asks nobody.
    if (page.nextCursor === undefined) return;
    const next = await world.define({ term: 'zebra', cursor: page.nextCursor });
    expect(reads(world)).toHaveLength(count);
    expect(rowsOf(next)).toEqual(newest.slice(limit).map((id) => `${id}: undefined`));
  });

  it('are none that are stored, given up on, or to be left alone for a while', async () => {
    const world = await seven();
    await world.store('spec-7', text);
    await world.database.write(() => {
      const { documents } = world;
      documents.enqueue([{ entry: world.rowOf('spec-6'), priority: 1 }]);
      documents.fail(world.stored('spec-6')?.rowid ?? 0, 'gone', world.clock.now());
      documents.markUnreadable(world.rowOf('spec-5'), {
        why: 'no_text',
        scope: 'index',
        parser: 1,
        at: '2026-12-24T12:00:00Z',
      });
    });
    // Of this one only some pages are stored, and not the one with the term.
    await world.store('spec-4', [section('9', 'Other', ['Nothing.'])], { partial: true });

    const page = await world.define({ term: 'zebra', limit: 5 });

    expect(reads(world)).toEqual(['read spec-4', 'read spec-3']);
    expect(rowsOf(page)).toEqual([
      'spec-7: A zebra.',
      'spec-6: undefined',
      'spec-5: undefined',
      'spec-4: A zebra.',
      'spec-3: A zebra.',
    ]);
    // After an hour it can be tried again.
    world.clock.jump(HOUR);
    const later = await world.define({ term: 'zebra', limit: 2 });
    expect(rowsOf(later)).toEqual(['spec-7: A zebra.', 'spec-6: A zebra.']);
  });

  it('are waited for 10 seconds, and then the place is given without its words', async () => {
    const world: SearchWorld = await seven({
      'spec-7': async ({ signal }) => {
        signal.throwIfAborted();
        await world.gate.wait('spec-7', signal);
        return text;
      },
      'spec-6': () => Promise.reject(silence('w3c.test')),
    });
    const call = world.define({ term: 'zebra', limit: 3 });
    await until(() => world.gate.held.length === 1 && world.stored('spec-5') !== undefined);
    world.clock.jump(9_999);
    expect(await isWaiting(call)).toBe(true);
    world.clock.jump(1);
    const page = await call;
    expect(rowsOf(page)).toEqual(['spec-7: undefined', 'spec-6: undefined', 'spec-5: A zebra.']);
    expect(page.definitions[0]?.definition).not.toHaveProperty('text');
    expect(page).toMatchObject({ notSearched: [], coverage: [{ readNow: 1 }] });
    // The fill gets the one that is late. The other has its own time for another try.
    expect(world.wanted).toEqual([['spec-7']]);

    world.gate.open('spec-7');
    await until(() => world.stored('spec-7')?.hash !== undefined);
    expect(rowsOf(await world.define({ term: 'zebra', limit: 1 }))).toEqual(['spec-7: A zebra.']);
  });

  it('go to the fill when another process holds the index', async () => {
    const world = await seven();
    lockStore(world);
    const page = await world.define({ term: 'zebra', limit: 1 });
    expect(rowsOf(page)).toEqual(['spec-7: undefined']);
    expect(page.coverage).toMatchObject([{ indexed: 0, readNow: 0 }]);
    expect(world.wanted).toEqual([['spec-7']]);
  });
});

describe('what was searched', () => {
  const half = { term: 'okapi', documents: undefined };

  it('is whole only with every list and every part of one', async () => {
    const parts: Record<string, Definition[] | undefined> = {
      'webref/css': [marked('css', 'z')],
      'webref/dom': undefined,
    };
    const world = await searchWorld({
      w3c: w3c(['css', 'dom']),
      ietf: { bodies: ['ietf'], entries: [listed('ietf', 'RFC1')] },
      webref: webref([], { parts }),
    });
    await world.list();
    for (const id of ['css', 'dom', 'RFC1']) await world.store(id, [terminology(id)]);

    const first = await world.define(half);
    expect(first.marked).toEqual({ read: 1, total: 2 });
    expect(first.coverage).toMatchObject([
      { body: 'ietf', indexed: 1, isComplete: true },
      { body: 'w3c', indexed: 2, documents: 2, isComplete: false },
    ]);
    // For sections the same texts are all there is.
    expect((await world.sections({ query: 'okapi' })).coverage).toMatchObject([
      { isComplete: true },
      { isComplete: true },
    ]);
    // Where nobody marks terms, there are none left to read.
    expect(await world.define({ ...half, bodies: ['ietf'] })).not.toHaveProperty('marked');
    expect(await world.define({ ...half, documents: ['RFC 1'] })).not.toHaveProperty('marked');
    expect((await world.define({ ...half, documents: ['css'] })).marked).toEqual({
      read: 1,
      total: 2,
    });

    parts['webref/dom'] = [marked('dom', 'z')];
    world.clock.jump(HOUR);
    const second = await world.define(half);
    expect(second.marked).toEqual({ read: 2, total: 2 });
    expect(second.coverage).toMatchObject([{ isComplete: true }, { isComplete: true }]);
  });

  it('names the lists that failed, and is no failure while any list of terms was read', async () => {
    const world = await searchWorld({
      w3c: { bodies: ['w3c'], load: () => Promise.reject(silence('w3c.test')) },
      glossary: { bodies: ['nist'], gives: ['definitions'], definitions: [] },
    });
    const { total, unread } = await world.define({ term: 'zebra' });
    expect(total).toBe(0);
    expect(unread).toMatchObject([{ list: 'w3c', bodies: ['w3c'] }]);
    await expect(world.define({ term: 'zebra', bodies: ['w3c'] })).rejects.toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      message: 'Nothing could be searched: the list of W3C could not be read.',
      data: { reason: 'source_unavailable', isReading: false },
    });
  });

  it('is nothing when the documents it names failed, unless a list has terms of theirs', async () => {
    const fails = () => Promise.reject(silence('w3c.test'));
    const world = await searchWorld(
      {
        w3c: w3c(['css', 'dom']),
        webref: webref([marked('css', 'z')]),
        ietf: { bodies: ['ietf'], entries: [listed('ietf', 'RFC1')] },
      },
      { css: fails, RFC1: fails },
    );
    await expect(world.define({ term: 'zebra', documents: ['RFC 1'] })).rejects.toMatchObject({
      message: 'Nothing could be searched: RFC 1 could not be read.',
    });
    const page = await world.define({ term: 'zebra', documents: ['css'] });
    expect(page.notSearched).toMatchObject([{ reason: 'unavailable', reference: 'css' }]);
    expect(rowsOf(page)).toEqual(['css: undefined']);
    const none = await world.define({ term: 'okapi', documents: ['css'] });
    expect(none).toMatchObject({ total: 0, notSearched: [{ reason: 'unavailable' }] });
  });

  it('is nothing when no part of a list was read and the documents failed', async () => {
    const world = await searchWorld(
      { w3c: w3c(['css']), webref: webref([], { parts: { 'webref/css': undefined } }) },
      { css: () => Promise.reject(silence('w3c.test')) },
    );
    await expect(world.define({ term: 'zebra', documents: ['css'] })).rejects.toMatchObject({
      message: 'Nothing could be searched: css could not be read.',
    });
    // Without a document that failed, there is no failure to tell of.
    expect(await world.define({ term: 'zebra' })).toMatchObject({
      total: 0,
      marked: { read: 0, total: 1 },
    });
  });

  it('is what could be read of the documents it names', async () => {
    const world = await searchWorld(
      { ietf: { bodies: ['ietf'], entries: ['RFC1', 'RFC2'].map((id) => listed('ietf', id)) } },
      { RFC1: () => Promise.reject(silence('ietf.test')), RFC2: [terminology('Words.')] },
    );
    const page = await world.define({ term: 'zebra', documents: ['RFC 1', 'RFC 2'] });
    expect(rowsOf(page)).toEqual(['RFC2: zebra\nWords.']);
    expect(page.notSearched).toMatchObject([{ reason: 'unavailable', reference: 'RFC 1' }]);
    const none = await world.define({ term: 'okapi', documents: ['RFC 1', 'RFC 2'] });
    expect(none).toMatchObject({ total: 0, notSearched: [{ reference: 'RFC 1' }] });
  });

  it('gives other terms of the same documents alone, and on the first page', async () => {
    const terms = (...names: string[]) => [
      section(
        '1',
        'Terminology',
        names.map((name) => ({ kind: 'definition' as const, terms: [name], text: name })),
      ),
    ];
    const world = await searchWorld({
      ietf: { bodies: ['ietf'], entries: ['RFC1', 'RFC2'].map((id) => listed('ietf', id)) },
    });
    await world.list();
    await world.store('RFC1', terms('zebra', 'Zebra', 'plains zebra', 'zebra crossing sign'));
    await world.store('RFC2', terms('zebra', 'zebra x'));
    const all = await world.define({ term: 'zebra', limit: 1 });
    expect(all).toMatchObject({
      similarTerms: ['zebra x', 'plains zebra', 'zebra crossing sign'],
      similarTotal: 3,
      total: 3,
    });
    const next = await world.define({ term: 'zebra', cursor: all.nextCursor });
    expect(next).toMatchObject({ similarTerms: [], similarTotal: 0 });
    for (const field of ['coverage', 'marked']) expect(next).not.toHaveProperty(field);
    const one = await world.define({ term: 'zebra', documents: ['RFC 1'] });
    expect(one.similarTerms).toEqual(['plains zebra', 'zebra crossing sign']);
  });
});

describe('a term that nothing defines', () => {
  const words = [{ text: 'Credentials to reach a resource.' }];
  const headed = ({ headed: found }: DefinitionResults) =>
    found.map(({ document, section: { id } }) => `${document.entry.id} ${id}`);
  const start = async () => {
    const world = await searchWorld({
      ietf: {
        bodies: ['ietf'],
        entries: [
          listed('ietf', 'RFC1', { published: '2012-10-01' }),
          listed('ietf', 'RFC2', { published: '2015-05-01' }),
          listed('ietf', 'RFC3', { published: '2020-01-01', supersededBy: ['RFC2'] }),
          listed('ietf', 'RFC4', { published: '2021-01-01' }),
          listed('ietf', 'draft-x', { indexable: false, published: '2026-01-01' }),
        ],
      },
    });
    await world.list();
    await world.store('RFC1', [
      section('1.4', 'Access Token', words),
      section('5', 'Access Token Response', words),
    ]);
    await world.store('RFC2', [section('2', 'The access tokens', words)]);
    await world.store('RFC3', [section('7', 'Access Token', words)]);
    const { number: _, ...unnumbered } = section('a', 'OAuth Access Token', words);
    await world.store('RFC4', [
      unnumbered,
      section('9', 'Refresh Token', [
        { kind: 'definition', terms: ['refresh token'], text: 'refresh token\nThe other one.' },
      ]),
    ]);
    await world.store('draft-x', [section('3', 'Access Token', words)], { scope: 'named' });
    return world;
  };

  it('comes with the sections it is the heading of, the newest of the current documents first', async () => {
    const world = await start();
    const found = await world.define({ term: 'access token' });
    expect(found.total).toBe(0);
    expect(headed(found)).toEqual(['RFC2 2', 'RFC1 1.4']);
    expect(headed(await world.define({ term: 'Access  "Token"' }))).toEqual(headed(found));
    const all = await world.define({ term: 'access token', includeSuperseded: true });
    expect(headed(all)).toEqual(['RFC2 2', 'RFC1 1.4', 'RFC3 7']);
    expect(headed(await world.define({ term: 'access token', bodies: ['w3c'] }))).toEqual([]);
    expect(headed(await world.define({ term: 'token' }))).toEqual([]);
    expect(headed(await world.define({ term: '→' }))).toEqual([]);
  });

  it('comes with those of the documents that the call names alone', async () => {
    const world = await start();
    const documents = ['draft-x', 'RFC 3'];
    const found = await world.define({ term: 'access token', documents });
    expect(headed(found)).toEqual(['draft-x 3', 'RFC3 7']);
  });

  it('has no such list when something defines it', async () => {
    const world = await start();
    const found = await world.define({ term: 'refresh token' });
    expect([found.total, headed(found)]).toEqual([0, ['RFC4 9']]);
    await world.store('RFC2', [terminology('A horse.')]);
    expect(await world.define({ term: 'zebra' })).toMatchObject({ total: 1, headed: [] });
  });
});
