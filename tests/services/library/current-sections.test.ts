/**
 * @fileoverview Where the text of a section is now: which later documents are read for that, what the publisher's own pointers lead to, and when nothing is said because something could not be read.
 * @module tests/services/library/current-sections.test
 */

import '../../mcp-server/tools/tool-env.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Currency, DocumentRef, ParsedSection } from '../../../src/domain/model.js';
import {
  type CurrentSections,
  findCurrentSections,
  laterDocuments,
  uncheckedNote,
} from '../../../src/services/library/current-sections.js';
import { getServices } from '../../../src/services/services.js';
import type { ListedEntry } from '../../../src/services/sources/source-adapter.js';
import {
  type FakeLists,
  listed,
  type Served,
  section,
  startTools,
  textOf,
} from '../../mcp-server/tools/tool-world.js';

const scope = (ms = 60_000) => ({
  signal: new AbortController().signal,
  deadlineAt: Date.now() + ms,
  priority: 'call' as const,
});

/** Documents of one publisher. `OLD` is what the calls start from. */
const lists = (
  entries: Record<string, Partial<ListedEntry>>,
  texts: Record<string, Served>,
): FakeLists => ({
  oasis: {
    bodies: ['oasis'],
    entries: Object.entries(entries).map(([id, more]) =>
      listed('oasis', id, `The ${id} text`, more),
    ),
    texts,
  },
});

const moved = (...to: [document: string, section: string][]): Partial<ParsedSection> => ({
  replacedBy: to.map(([document, at]) => ({ document, section: at })),
});

/** Stores the texts named, opens `OLD`, and looks for its sections. `asked` is what the publisher was asked for meanwhile. */
async function find(world: Awaited<ReturnType<typeof startTools>>, wanted?: string[], ms?: number) {
  const services = getServices();
  await services.catalog.load({ gives: 'entries' }, scope());
  const entry = services.catalog.entry('OLD');
  if (!entry) throw new Error('No list has OLD.');
  const { currency } = entry;
  const opened = await services.library.open({ entry }, scope());
  if (opened.state !== 'open') throw new Error(`OLD is ${opened.state}.`);
  world.asked.length = 0;
  const { document } = opened;
  const sections = document.sections.filter(({ id }) => wanted?.includes(id) !== false);
  const old = { currency, document, entry };
  const later = laterDocuments(old, sections, services.catalog).map((each) => each.entry.id);
  const got = await findCurrentSections(old, sections, services, scope(ms));
  return { asked: [...world.asked], got, later, places: placesOf(got) };
}

/** `{ '1': ['heading NEW 4'] }`. */
const placesOf = ({ found }: CurrentSections) =>
  Object.fromEntries(
    [...found].map(([id, rows]) => [
      id,
      rows.map(({ matchedBy, new: to }) => `${matchedBy} ${to.document.entryId} ${to.section.id}`),
    ]),
  );

describe('a document that was replaced', () => {
  const OLD = () =>
    textOf('OLD', [
      section('1', 'Scope', ['a']),
      section('2', 'Rules', ['b']),
      section('3', 'Gone', ['c']),
    ]);

  it('has its sections in all that replaced it, and an empty list for one in none', async () => {
    const world = await startTools(
      lists(
        { OLD: { supersededBy: ['NEWB', 'NEWA'] }, NEWA: {}, NEWB: {} },
        {
          OLD: OLD(),
          NEWA: textOf('NEWA', [section('7', 'Scope', ['a'])]),
          NEWB: textOf('NEWB', [section('8', 'Rules', ['b'])]),
        },
      ),
    );
    const { asked, got, later, places } = await find(world);
    expect(places).toEqual({ 1: ['heading NEWA 7'], 2: ['heading NEWB 8'], 3: [] });
    expect(got).toMatchObject({ later: ['NEWB', 'NEWA'], missed: [] });
    expect(later).toEqual(['NEWB', 'NEWA']);
    expect(asked).toEqual(['read NEWB', 'read NEWA']);
  });

  it('is answered for the sections that were asked for, and no others', async () => {
    const world = await startTools(
      lists({ OLD: { supersededBy: ['NEWA'] }, NEWA: {} }, { OLD: OLD(), NEWA: OLD() }),
    );
    expect((await find(world, ['2'])).places).toEqual({ 2: ['heading NEWA 2'] });
  });

  it('is not said to be anywhere while one of the later documents is missing', async () => {
    const world = await startTools(
      lists(
        { OLD: { supersededBy: ['NEWA', 'NEWB'] }, NEWA: {}, NEWB: {} },
        {
          OLD: OLD(),
          NEWA: textOf('NEWA', [section('7', 'Scope', ['a'])]),
          NEWB: () => {
            throw new Error('Down.');
          },
        },
      ),
    );
    const { got, places } = await find(world);
    expect(places).toEqual({});
    expect(got.missed).toEqual([{ name: 'NEWB', why: 'late' }]);
  });

  it.each<[string, Served, string]>([
    ['has no text', { state: 'unreadable', why: 'no_text' }, 'no_text'],
    [
      'has only some of its pages',
      textOf('NEWA', [section('1', 'Scope', ['a'])], { partial: true }),
      'late',
    ],
  ])('is not said to be anywhere when a later document %s', async (_, served, why) => {
    const world = await startTools(
      lists({ OLD: { supersededBy: ['NEWA'] }, NEWA: {} }, { OLD: OLD(), NEWA: served }),
    );
    const { got, places } = await find(world);
    expect(places).toEqual({});
    expect(got.missed).toEqual([{ name: 'NEWA', why }]);
  });

  it('is not looked for, and nobody is asked, when what replaced it is outside the catalog', async () => {
    const world = await startTools(
      lists({ OLD: { supersededBy: ['ISO-1', 'NEWA'] }, NEWA: {} }, { OLD: OLD(), NEWA: OLD() }),
    );
    const { asked, got, places } = await find(world);
    expect(places).toEqual({});
    expect(got.missed).toEqual([{ name: 'ISO-1', why: 'no_text' }]);
    expect(asked).toEqual([]);
  });

  it('goes by the edition in force only when the publisher names no replacement', async () => {
    const entries = { OLD: {}, NEWA: {}, NEWB: {} };
    const texts = {
      OLD: OLD(),
      NEWA: textOf('NEWA', [section('7', 'Scope', ['a'])]),
      NEWB: textOf('NEWB', [section('8', 'Scope', ['b'])]),
    };
    const replaced = { ...entries, OLD: { supersededBy: ['NEWA'], newerInSeries: ['NEWB'] } };
    const world = await startTools(lists(replaced, texts));
    const { later, places } = await find(world, ['1']);
    expect(later).toEqual(['NEWA']);
    expect(places).toEqual({ 1: ['heading NEWA 7'] });
  });
});

describe('laterDocuments', () => {
  const ref = (document: string, more: Partial<DocumentRef> = {}): DocumentRef => ({
    document,
    title: document,
    url: `https://later.test/${document}`,
    ...more,
  });
  beforeEach(async () => {
    await startTools(lists({ OLD: {}, NEWA: {}, NEWB: {}, NEWC: {} }, {}));
    await getServices().catalog.load({ gives: 'entries' }, scope());
  });
  const at = (currency: Partial<Currency>, sections: ParsedSection[] = []) => {
    const { catalog } = getServices();
    const entry = catalog.entry('OLD');
    if (!entry) throw new Error('No list has OLD.');
    const old = { entry, currency: { ...entry.currency, ...currency } };
    return laterDocuments(old, sections, catalog).map((each) => each.entry.id);
  };

  it('are those that replaced it, and without any the edition in force', () => {
    const newerInSeries = [ref('NEWC', { isDraft: true }), ref('NEWB', { inForce: true })];
    expect(at({ isCurrent: false, newerInSeries })).toEqual(['NEWB']);
    expect(at({ isCurrent: false, newerInSeries, supersededBy: [ref('NEWA')] })).toEqual(['NEWA']);
  });

  it('are none by way of a standing that is good, or that nobody knows', () => {
    const newerInSeries = [ref('NEWB', { inForce: true })];
    expect(at({ isCurrent: true, newerInSeries })).toEqual([]);
    expect(at({ isCurrent: undefined, newerInSeries } as unknown as Currency)).toEqual([]);
  });

  it('come once each, with those that a section points to after the others', () => {
    const sections = [
      section('1', 'One', [], moved(['NEWA', '1'], ['newb', '2'])),
      section('2', 'Two', [], moved(['old', '1'], ['ISO-1', '1'], ['NEWA', '3'])),
    ];
    const supersededBy = [ref('NEWB')];
    expect(at({ isCurrent: false, supersededBy }, sections)).toEqual(['NEWB', 'NEWA']);
    expect(at({ isCurrent: true, supersededBy }, sections)).toEqual(['NEWA', 'NEWB']);
  });
});

describe('a document that stands', () => {
  it('needs nothing when no section of it moved', async () => {
    const world = await startTools(
      lists(
        { OLD: { newerInSeries: ['NEWA'] }, NEWA: {} },
        { OLD: textOf('OLD', [section('1', 'Scope', ['a'])]) },
      ),
    );
    const { asked, got } = await find(world);
    expect(got).toEqual({ found: new Map(), later: [], missed: [] });
    expect(asked).toEqual([]);
  });

  it('has the places its publisher names, in its own text and in others', async () => {
    const world = await startTools(
      lists(
        { OLD: {}, OTHER: {} },
        {
          OLD: textOf('OLD', [
            section('1', 'Scope', ['a']),
            section('2', 'Rules', [], moved(['OTHER', '5'], ['old', '1'])),
            section('3', 'Boxes', [], moved(['OTHER', '6'])),
          ]),
          // The same heading under another number: only the pointer can lead to 6.
          OTHER: textOf('OTHER', [
            section('3', 'Boxes', ['x']),
            section('5', 'More rules', ['y']),
            section('6', 'Crates', ['z']),
          ]),
        },
      ),
    );
    const { asked, got, later, places } = await find(world);
    expect(places).toEqual({
      2: ['publisher OTHER 5', 'publisher OLD 1'],
      3: ['publisher OTHER 6'],
    });
    // Its own id is no other document, however it is written.
    expect(later).toEqual(['OTHER']);
    expect(got.later).toEqual([]);
    expect(asked).toEqual(['read OTHER']);
  });

  it('follows a pointer to where it ends, and leaves a circle', async () => {
    const world = await startTools(
      lists(
        { OLD: {} },
        {
          OLD: textOf('OLD', [
            section('1', 'One', [], moved(['OLD', '2'])),
            section('2', 'Two', [], moved(['OLD', '3'], ['OLD', '4'])),
            section('3', 'Three', ['c']),
            section('4', 'Four', ['d']),
            section('5', 'Five', [], moved(['OLD', '6'])),
            section('6', 'Six', [], moved(['OLD', '5'])),
            // Both ways lead to 9.
            section('7', 'Seven', [], moved(['OLD', '7.1'], ['OLD', '7.2'])),
            section('7.1', 'Left', [], moved(['OLD', '9'])),
            section('7.2', 'Right', [], moved(['OLD', '9'])),
            section('9', 'Nine', ['e']),
          ]),
        },
      ),
    );
    const { asked, places } = await find(world);
    expect(places).toEqual({
      1: ['publisher OLD 3', 'publisher OLD 4'],
      2: ['publisher OLD 3', 'publisher OLD 4'],
      7: ['publisher OLD 9'],
      '7.1': ['publisher OLD 9'],
      '7.2': ['publisher OLD 9'],
    });
    expect(asked).toEqual([]);
  });

  it('says nothing of a pointer that leads nowhere', async () => {
    const world = await startTools(
      lists(
        { OLD: {}, OTHER: {} },
        {
          OLD: textOf('OLD', [section('1', 'One', [], moved(['OTHER', '99'], ['ISO-1', '2']))]),
          OTHER: textOf('OTHER', [section('1', 'One', ['a'])]),
        },
      ),
    );
    const { got, places } = await find(world);
    expect(places).toEqual({});
    expect(got.missed).toEqual([]);
  });
});

describe('both a replacement and a pointer', () => {
  it('end where the later document says its section went', async () => {
    const world = await startTools(
      lists(
        { OLD: { supersededBy: ['NEWA'] }, NEWA: {} },
        {
          OLD: textOf('OLD', [section('1', 'Scope', ['a']), section('2', 'Rules', ['b'])]),
          NEWA: textOf('NEWA', [
            section('1', 'Scope', [], moved(['NEWA', '9'])),
            section('2', 'Rules', ['b']),
            section('9', 'Purpose', ['a']),
          ]),
        },
      ),
    );
    expect((await find(world)).places).toEqual({
      1: ['publisher NEWA 9'],
      2: ['heading NEWA 2'],
    });
  });
});

describe('a text with some of its pages', () => {
  it('is read whole first, since a heading counts only when it occurs once', async () => {
    const whole = [
      section('1', 'Overview', ['a']),
      section('2', 'Rules', ['b']),
      section('3', 'Overview', ['c']),
    ];
    let reads = 0;
    const world = await startTools(
      lists(
        { OLD: { supersededBy: ['NEWA'] }, NEWA: {} },
        {
          OLD: () =>
            textOf('OLD', reads++ === 0 ? whole.slice(0, 2) : whole, { partial: reads === 1 }),
          NEWA: textOf('NEWA', [section('1', 'Overview', ['a']), section('2', 'Rules', ['b'])]),
        },
      ),
    );
    const { asked, places } = await find(world, ['1', '2']);
    // In the pages that were there, Overview occurs once.
    expect(places).toEqual({ 1: [], 2: ['heading NEWA 2'] });
    expect(asked.toSorted()).toEqual(['read NEWA', 'read OLD']);
  });
});

describe('the notice', () => {
  const note = (...missed: CurrentSections['missed']) => uncheckedNote({ missed });

  it('names what can be read later, and leaves out what never can be beside it', () => {
    expect(note()).toBeUndefined();
    expect(
      note({ name: 'A', why: 'late' }, { name: 'B', why: 'no_text' }, { name: 'C', why: 'late' }),
    ).toBe(
      'A and C could not be read in time, so where this text went was not checked. Call again in a minute.',
    );
    expect(note({ name: 'B', why: 'no_text' })).toBe(
      'B has no text this server can read, so where this text went was not checked.',
    );
    expect(note({ name: 'B', why: 'no_text' }, { name: 'D', why: 'no_text' })).toBe(
      'B and D have no text this server can read, so where this text went was not checked.',
    );
  });
});
