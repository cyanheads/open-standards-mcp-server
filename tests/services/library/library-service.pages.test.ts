/**
 * @fileoverview Documents that their publishers keep as several pages: which pages are read for an address, how they are put together, and what is known of a place on a page that wasn't read.
 * @module tests/services/library/library-service.pages.test
 */

import { describe, expect, it } from 'vitest';
import type { Locator, ParsedDocument, ParsedSection } from '../../../src/domain/model.js';
import type { Opened } from '../../../src/services/library/library-service.js';
import type { ReadRequest, ReadResult } from '../../../src/services/sources/source-adapter.js';
import {
  at,
  type Caller,
  caller,
  DAY,
  HOUR,
  isSettled,
  listed,
  Owed,
  openWorld,
  publisher,
  SECOND,
  section,
  silence,
  textOf,
  until,
  type World,
} from '../catalog/catalog-world.js';

const number = (value: string): Locator => ({ kind: 'number', value });
const heading = (value: string): Locator => ({ kind: 'text', value });

/** Four pages. The third has a heading that the first has as well. */
const page = (n: number, words = `Page ${n}.`): ParsedSection[] => {
  const url = `https://pages.test/${n}.html`;
  const title = n === 1 || n === 3 ? 'Scope' : `Chapter ${n}`;
  return [
    section(`${n}`, words, { heading: title, url: `${url}#s${n}` }),
    section(`${n}.1`, `Under ${n}.`, { parent: `${n}`, url: `${url}#s${n}.1` }),
  ];
};
const ALL = [1, 2, 3, 4];

type Answer = (
  request: ReadRequest,
  io: { signal: AbortSignal },
) => ParsedDocument | ReadResult | Promise<ParsedDocument | ReadResult>;

/** One paged specification of a publisher. Its text never changes when `body` is `w3c`, and changes in place when it is `mcp`. */
async function pagedWorld(answer: (world: World) => Answer, body: 'w3c' | 'mcp' = 'w3c') {
  const world: World = await openWorld([
    publisher(body, body, [listed(body, 'SPEC')], {
      read: (request, io) => answer(world)(request, io),
    }),
  ]);
  await world.catalog.load({ gives: 'entries' }, caller(world.clock).scope);
  world.requests.length = 0;
  return world;
}

/** The pages `ns` as they were just read, or the whole. */
const read = (world: World, ns?: readonly number[], more: Partial<ParsedDocument> = {}) =>
  textOf(world.entry('SPEC'), new Date(world.clock.now()).toISOString(), {
    partial: ns !== undefined,
    sections: (ns ?? ALL).flatMap((n) => page(n)),
    ...more,
  });

/** A source that knows on which page a number is, and reads everything when it isn't told what for. */
const knowing =
  (world: World): Answer =>
  ({ addresses }) =>
    read(
      world,
      addresses?.map(({ value }) => Number(value.split('.')[0])).filter((n) => ALL.includes(n)),
    );

const open = async (
  world: World,
  addresses?: Locator[],
  who: Caller = caller(world.clock),
): Promise<Opened> => {
  const outcome = await world.library.open({ entry: world.entry('SPEC'), addresses }, who.scope);
  if (outcome.state !== 'open') throw new Error(`It is ${outcome.state}.`);
  return outcome;
};

const chapters = ({ document }: Opened) =>
  document.sections.filter(({ level }) => level === 1).map(({ id }) => id);

/** The addresses of each read that was asked for. `whole` where there were none. */
const asked = ({ requests }: World) =>
  requests.map(({ request }) => request?.addresses?.map(({ value }) => value).join() ?? 'whole');

const storedOf = (world: World) => world.documents.find(world.entries.byId('SPEC')?.rowid ?? 0);

describe('an address in a document of several pages', () => {
  it('has its own page read, which is kept beside those read before', async () => {
    const world = await pagedWorld(knowing);
    const entry = world.entry('SPEC');
    const first = await open(world, [number('3.1')]);
    expect(chapters(first)).toEqual(['3']);
    expect(first).toMatchObject({
      unread: [],
      document: { partial: true },
      stored: { partial: true },
    });
    expect(first).not.toHaveProperty('miss');

    const second = await open(world, [number('1'), number('3')]);
    expect(chapters(second)).toEqual(['1', '3']);
    // Only what is still wanted was asked for.
    expect(asked(world)).toEqual(['3.1', '1']);
    await open(world, [number('1.1'), number('3.1')]);
    expect(asked(world)).toHaveLength(2);
    expect(world.library.stored({ entry, addresses: [number('1.1')] })?.partial).toBe(true);
    expect(world.library.stored({ entry, addresses: [number('2')] })).toBeUndefined();
    expect(world.library.stored({ entry })).toBeUndefined();
  });

  it('has the whole read when the pages that were read lack it, and is then known not to exist', async () => {
    const world = await pagedWorld(knowing);
    const { document, unread } = await open(world, [number('1.9')]);
    expect(asked(world)).toEqual(['1.9', 'whole']);
    expect(document.partial).toBe(false);
    expect(document.sections.map(({ id }) => id)).not.toContain('1.9');
    expect(unread).toEqual([]);
    await open(world, [number('7')]);
    expect(asked(world)).toHaveLength(2);
  });

  it('is asked of the source again when an older page has such a heading', async () => {
    const world = await pagedWorld(
      (own) =>
        ({ addresses }) =>
          read(own, addresses && (addresses[0]?.kind === 'text' ? [3] : [1])),
    );
    expect(chapters(await open(world, [number('1')]))).toEqual(['1']);
    const both = await open(world, [heading('Scope')]);
    expect(asked(world)).toEqual(['1', 'Scope']);
    expect(chapters(both)).toEqual(['1', '3']);
  });

  it('is not taken from an older page when the page the source gave for it lacks it', async () => {
    const world = await pagedWorld(
      (own) =>
        ({ addresses }) =>
          read(own, addresses && (addresses[0]?.kind === 'text' ? [2] : [1])),
    );
    await open(world, [number('1')]);
    const { document } = await open(world, [heading('Scope')]);
    // The source couldn't tell where it is, so only the whole shows every place that has it.
    expect(asked(world)).toEqual(['1', 'Scope', 'whole']);
    expect(
      document.sections.filter((each) => each.heading === 'Scope').map(({ id }) => id),
    ).toEqual(['1', '3']);
  });
});

describe('the whole of such a document', () => {
  it('is read although some pages are stored, and answers for every address after that', async () => {
    const world = await pagedWorld(knowing);
    await open(world, [number('2')]);
    const whole = await open(world);
    expect(chapters(whole)).toEqual(['1', '2', '3', '4']);
    expect(storedOf(world)?.partial).toBe(false);
    await open(world, [number('4')]);
    await open(world, [heading('Scope')]);
    expect(asked(world)).toEqual(['2', 'whole']);
  });

  it('is never made of the pages that are there when it can’t be read', async () => {
    const world = await pagedWorld(
      (own) => (request) =>
        request.addresses
          ? knowing(own)(request, { signal: new AbortController().signal })
          : Promise.reject(silence()),
    );
    await open(world, [number('2')]);
    await expect(open(world)).rejects.toMatchObject({
      data: { reason: 'source_unavailable', body: 'w3c' },
    });
  });
});

describe('pages that can’t be read', () => {
  it('leave their addresses named as unread, beside those that are there', async () => {
    const world = await pagedWorld(
      (own) =>
        ({ addresses }) =>
          addresses?.[0]?.value === '1' ? read(own, [1]) : Promise.reject(silence()),
    );
    await open(world, [number('1')]);
    const some = await open(world, [number('1.1'), number('2'), number('3')]);
    expect(some.unread).toEqual([number('2'), number('3')]);
    expect(some.miss).toMatchObject({
      state: 'failed',
      error: { data: { reason: 'source_unavailable' } },
    });
    expect(chapters(some)).toEqual(['1']);
    // With nothing of what was wanted, there is no answer.
    await expect(open(world, [number('2')])).rejects.toMatchObject({
      data: { reason: 'source_unavailable' },
    });
  });

  it('leave them unread as well when the pages came and the whole then did not', async () => {
    const world = await pagedWorld(
      (own) =>
        ({ addresses }) =>
          addresses ? read(own, [1]) : Promise.reject(silence()),
    );
    const some = await open(world, [number('1'), number('2')]);
    expect(asked(world)).toEqual(['1,2', 'whole']);
    expect(some.unread).toEqual([number('2')]);
    expect(chapters(some)).toEqual(['1']);
  });
});

describe('a page that takes long', () => {
  it('is waited for as long as the call has, since what is stored lacks it', async () => {
    const slow = new Owed<ParsedDocument>();
    const world = await pagedWorld(
      (own) =>
        ({ addresses }, io) =>
          addresses?.[0]?.value === '1' ? read(own, [1]) : slow.for(io),
    );
    await open(world, [number('1')]);
    const call = open(world, [number('1'), number('2')]);
    await slow.asked;
    world.clock.pass(45 * SECOND - 1);
    expect(await isSettled(call)).toBe(false);
    world.clock.pass(1);
    const some = await call;
    expect(some).toMatchObject({ miss: { state: 'late', isReading: true }, unread: [number('2')] });
    expect(chapters(some)).toEqual(['1']);
    slow.give(read(world, [2]));
    await world.clock.idle();
    expect(chapters(await open(world, [number('1'), number('2')]))).toEqual(['1', '2']);
    expect(asked(world)).toEqual(['1', '2']);
  });
});

describe('calls for different pages at once', () => {
  it('each get their own, one read after the other', async () => {
    const slow = new Owed<void>();
    const world = await pagedWorld((own) => async (request, io) => {
      if (asked(own).length === 1) await slow.for(io);
      return knowing(own)(request, io);
    });
    const calls = [
      open(world, [number('1')]),
      open(world, [number('2')]),
      open(world, [number('1.1')]),
    ];
    await slow.asked;
    expect(asked(world)).toEqual(['1']);
    slow.give();
    const [first, second, third] = await Promise.all(calls);
    expect(first && chapters(first)).toEqual(['1']);
    expect(second && chapters(second)).toEqual(['1', '2']);
    expect(third?.unread).toEqual([]);
    expect(asked(world)).toEqual(['1', '2']);
  });

  it('don’t take the failure of another’s pages for their own', async () => {
    const slow = new Owed<ParsedDocument>();
    const world = await pagedWorld(
      (own) => (request, io) =>
        asked(own).length === 1 ? slow.for(io) : knowing(own)(request, io),
    );
    const calls = [
      open(world, [number('1')]),
      open(world, [number('1')]),
      open(world, [number('2')]),
    ];
    await slow.asked;
    slow.fail(silence());
    const [first, alike, other] = await Promise.allSettled(calls);
    expect([first?.status, alike?.status, other?.status]).toEqual([
      'rejected',
      'rejected',
      'fulfilled',
    ]);
    expect(asked(world)).toEqual(['1', '2']);
  });
});

describe('pages of a text that changes in place', () => {
  it('are put together while they are fresh, and are then as old as the oldest', async () => {
    const world = await pagedWorld(knowing, 'mcp');
    await open(world, [number('1')]);
    world.clock.pass(HOUR);
    const both = await open(world, [number('2')]);
    expect(chapters(both)).toEqual(['1', '2']);
    expect(both.document.stamp.readAt).toBe(at(0));
    // So the day of the first page is the one that counts.
    world.clock.pass(DAY - HOUR);
    const later = await open(world, [number('2')]);
    expect(asked(world)).toEqual(['1', '2', '2']);
    // The first page is a day old, so nobody knows whether it is still part of this text.
    expect(chapters(later)).toEqual(['2']);
    expect(later.document.stamp.readAt).toBe(at(DAY));
  });

  it('are not read by themselves when the whole is there to be checked', async () => {
    const world = await pagedWorld(knowing, 'mcp');
    await open(world);
    world.clock.pass(DAY);
    const { document } = await open(world, [number('2')]);
    expect(asked(world)).toEqual(['whole', 'whole']);
    expect(document.partial).toBe(false);
    expect(storedOf(world)?.partial).toBe(false);
  });

  it('are not given up for those of another call, which lack what is wanted', async () => {
    const slow = new Owed<void>();
    const world = await pagedWorld(
      (own) => async (request, io) => {
        if (own.clock.now() < Date.parse(at(DAY))) return knowing(own)(request, io);
        if (asked(own).at(-1) !== '3') throw silence();
        await slow.for(io);
        return read(own, [3]);
      },
      'mcp',
    );
    await open(world, [number('1'), number('2')]);
    world.clock.pass(DAY);
    const other = open(world, [number('3')]);
    await slow.asked;
    const call = open(world, [number('1'), number('2')]);
    slow.give();
    expect(chapters(await other)).toEqual(['3']);
    const old = await call;
    expect(asked(world)).toEqual(['1,2', '3', '1,2']);
    expect(chapters(old)).toEqual(['1', '2']);
    expect(old).toMatchObject({ miss: { state: 'failed' }, unread: [] });
  });

  it('are asked for without the stamp of the stored ones, which was that of other pages', async () => {
    const world = await pagedWorld(knowing, 'mcp');
    await open(world, [number('1')]);
    world.clock.pass(DAY);
    await open(world, [number('1')]);
    await open(world);
    expect(asked(world)).toEqual(['1', '1', 'whole']);
    expect(world.requests.map(({ request }) => request?.have)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('are served as they are, with what they lack, when a check fails', async () => {
    const world = await pagedWorld(
      (own) => (request, io) =>
        own.clock.now() > Date.parse(at(HOUR))
          ? Promise.reject(silence())
          : knowing(own)(request, io),
      'mcp',
    );
    await open(world, [number('1')]);
    world.clock.pass(DAY);
    const old = await open(world, [number('1'), number('2')]);
    expect(old).toMatchObject({ miss: { state: 'failed' }, unread: [number('2')] });
    expect(old.document.stamp.readAt).toBe(at(0));
  });
});

describe('pages that are not stored as they are', () => {
  it('leave the whole of an older version in its place', async () => {
    const world: World = await openWorld([
      publisher('w3c', 'w3c', [], {
        load: (_, { times }) => [
          listed('w3c', 'SPEC', { published: times === 1 ? '2020-01-01' : '2026-12-24' }),
        ],
        // It gives only some pages of the new one, although it was asked for all.
        read: () => read(world, world.entry('SPEC').published === '2020-01-01' ? undefined : [1]),
      }),
    ]);
    const load = () => world.catalog.load({ gives: 'entries' }, caller(world.clock).scope);
    await load();
    await open(world);
    world.clock.pass(DAY);
    const stored = world.stored('w3c');
    await load();
    await stored;
    const some = await open(world, [number('1')]);
    expect(some.document).toMatchObject({ partial: true, version: '2026-12-24' });
    expect(some).not.toHaveProperty('stored');
    expect(storedOf(world)).toMatchObject({ partial: false, version: '2020-01-01' });
  });

  it('are not put together with those that an earlier release parsed', async () => {
    const make = (parserVersion: number) =>
      publisher('w3c', 'w3c', [listed('w3c', 'SPEC')], {
        parserVersion,
        read: ({ addresses, entry }) =>
          textOf(entry, at(0), {
            partial: true,
            sections: page(Number(addresses?.[0]?.value), `Parsed by ${parserVersion}.`),
          }),
      });
    const first = await openWorld([make(1)]);
    await first.catalog.load({ gives: 'entries' }, caller(first.clock).scope);
    await open(first, [number('1')]);
    await first.close();
    const later = await openWorld([make(2)], { clock: first.clock, folder: first.folder });
    expect(chapters(await open(later, [number('2')]))).toEqual(['2']);
    expect(storedOf(later)?.parser).toBe(2);
  });
});

describe('pages in the publisher’s order', () => {
  it('stay in it however they were read', async () => {
    const files = ['basic', 'server', 'client'];
    const file = (id: string) =>
      section(id, `File ${id}.`, { heading: id, level: 1, url: `https://mcp.test/${id}` });
    const world: World = await openWorld([
      publisher(
        'mcp',
        'mcp',
        [listed('mcp', 'SPEC', { pages: files.map((id) => ({ id, path: `${id}.mdx` })) })],
        {
          read: ({ addresses, entry }) =>
            textOf(entry, at(0), {
              partial: true,
              sections: (addresses ?? []).map(({ value }) => file(value)),
            }),
        },
      ),
    ]);
    await world.catalog.load({ gives: 'entries' }, caller(world.clock).scope);
    for (const id of ['client', 'basic']) await open(world, [heading(id)]);
    const { document } = await open(world, [heading('server')]);
    expect(document.sections.map(({ id }) => id)).toEqual(files);
    await until(() => world.clock.timers === 0);
    expect(storedOf(world)?.partial).toBe(true);
  });
});
