/**
 * @fileoverview The text of a document as the tools get it: from the store or from the publisher, for callers who arrive together, leave, or run out of time, and what is said when it can't be read or checked.
 * @module tests/services/library/library-service.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import type { CatalogEntry, DocumentVersion, ParsedDocument } from '../../../src/domain/model.js';
import type { OpenRequest } from '../../../src/services/library/library-service.js';
import type { ListedEntry, ReadResult } from '../../../src/services/sources/source-adapter.js';
import {
  at,
  type Caller,
  caller,
  DAY,
  HOUR,
  isSettled,
  listed,
  MINUTE,
  numbered,
  Owed,
  openWorld,
  type Publisher,
  publisher,
  SECOND,
  START,
  section,
  silence,
  textOf,
  until,
  type World,
  watchLog,
} from '../catalog/catalog-world.js';

const REFUSED = {
  code: JsonRpcErrorCode.ServiceUnavailable,
  data: { reason: 'source_unavailable' },
};

/** RFCs, whose texts never change. Each is one section unless `read` gives another. */
const rfc = (read: Publisher['read'], more: Partial<Publisher> = {}) =>
  publisher('ietf-rfc', 'ietf', numbered('ietf', 'RFC', 12), { ...(read && { read }), ...more });

/** A standard whose text changes in place. Its version is a commit, which its list doesn't have. */
const LIVING = listed('whatwg', 'whatwg-url', { published: '2026-12-01', title: 'URL' });
const living = (read: NonNullable<Publisher['read']>, more: Partial<Publisher> = {}) =>
  publisher('whatwg', 'whatwg', [LIVING], { read, ...more });

/** The living standard at a commit, read now. */
const atCommit = (world: World, commit: string, more: Partial<ParsedDocument> = {}) =>
  textOf(
    { id: 'whatwg-url', version: commit.padEnd(40, '0') },
    new Date(world.clock.now()).toISOString(),
    {
      sections: [section('1', `The words at ${commit}.`)],
      ...more,
    },
  );

const words = ({ sections }: ParsedDocument) =>
  sections.flatMap(({ blocks }) => blocks.map(({ text }) => text));

/** A world whose lists are stored, and nothing else. */
async function openLists(...publishers: Publisher[]): Promise<World> {
  const world = await openWorld(publishers);
  await world.catalog.load({ gives: 'entries' }, caller(world.clock).scope);
  world.requests.length = 0;
  return world;
}

const open = (
  world: World,
  id: string,
  { who = caller(world.clock), ...request }: Partial<OpenRequest> & { who?: Caller } = {},
) => world.library.open({ entry: world.entry(id), ...request }, who.scope);

/** One document's outcome as `openMany()` gives it, with a failure in it and not thrown. */
async function outcome(
  world: World,
  id: string,
  { who = caller(world.clock), ...request }: Partial<OpenRequest> & { who?: Caller } = {},
) {
  const [one, ...others] = await world.library.openMany(
    [{ entry: world.entry(id), ...request }],
    who.scope,
  );
  if (!one || others.length > 0) throw new Error('Not one outcome.');
  return one;
}

/** The text of an outcome that must have one. */
const textIn = (one: Awaited<ReturnType<typeof open>>) => {
  if (one.state !== 'open') throw new Error(`It is ${one.state}.`);
  return one;
};

const storedOf = (world: World, id: string, version?: string) =>
  world.documents.find(world.entries.byId(id)?.rowid ?? 0, version);

const fill = (world: World, ms?: number) =>
  caller(world.clock, { priority: 'fill', ...(ms !== undefined && { ms }) });

describe('a text that isn’t stored', () => {
  it('is read once, stored with its definitions, and answered from the store after that', async () => {
    const text = textOf({ id: 'RFC1', published: '2020-01-01' }, at(0), {
      copyright: 'Copyright 2020',
      sections: [
        section('1', 'Words.'),
        section('1.1', '', {
          heading: 'Terminology',
          parent: '1',
          blocks: [{ kind: 'definition', terms: ['widget'], text: 'widget\nA thing.' }],
        }),
      ],
    });
    const world = await openLists(rfc(() => text));
    const request = { entry: world.entry('RFC1') };
    expect(world.library.stored(request)).toBeUndefined();
    const first = textIn(await open(world, 'RFC1'));
    expect(first).toMatchObject({ document: text, unread: [], entry: { id: 'RFC1' } });
    expect(first).not.toHaveProperty('miss');
    expect(first.stored).toMatchObject({ scope: 'index', state: 'stored', version: '2020-01-01' });
    const second = textIn(await open(world, 'RFC1'));
    expect(second.document).toEqual(text);
    expect(world.library.stored(request)?.rowid).toBe(first.stored?.rowid);
    expect(world.asked()).toEqual(['read RFC1']);
    expect(world.lanes('read RFC1')).toEqual(['call']);
    const everywhere = { includeSuperseded: true, includeUncatalogued: true };
    expect(world.definitions.find('widget', everywhere, { limit: 5 }).total).toBe(1);
    // An RFC never has to be read again.
    world.clock.pass(400 * DAY);
    expect(textIn(await open(world, 'RFC1')).document).toEqual(text);
    expect(world.times('read RFC1')).toBe(1);
  });

  it('is one read for two callers, one of whom may leave', async () => {
    const slow = new Owed<ParsedDocument>();
    const world = await openLists(rfc((_, io) => slow.for(io)));
    const one = caller(world.clock);
    const [left, stays] = [open(world, 'RFC1', { who: one }), open(world, 'RFC1')];
    await slow.asked;
    const reason = one.cancel();
    await expect(left).rejects.toBe(reason);
    expect(slow.signal?.aborted).toBe(false);
    slow.give(textOf(world.entry('RFC1'), at(0)));
    expect(words(textIn(await stays).document)).toEqual(['The words of RFC1.']);
    expect(world.asked()).toEqual(['read RFC1']);
    expect(world.clock.timers).toBe(0);
  });

  it('is no longer read once everyone has left, and is read anew for the next', async () => {
    const [slow, next] = [new Owed<ParsedDocument>(), new Owed<ParsedDocument>()];
    const world = await openLists(
      rfc((_, io) => (world.times('read RFC1') === 1 ? slow : next).for(io)),
    );
    const [one, two] = [caller(world.clock), caller(world.clock)];
    const calls = [open(world, 'RFC1', { who: one }), open(world, 'RFC1', { who: two })];
    await slow.asked;
    const first = one.cancel();
    await expect(calls[0]).rejects.toBe(first);
    const second = two.cancel();
    await expect(calls[1]).rejects.toBe(second);
    expect(slow.signal?.reason).toBe(second);
    await until(() => world.clock.timers === 0);
    expect(storedOf(world, 'RFC1')).toBeUndefined();

    const call = open(world, 'RFC1');
    await next.asked;
    next.give(textOf(world.entry('RFC1'), at(0)));
    expect((await call).state).toBe('open');
    expect(world.times('read RFC1')).toBe(2);
  });

  it('goes on being read when a caller runs out of time, for five minutes in all', async () => {
    const slow = new Owed<ParsedDocument>();
    const world = await openLists(rfc((_, io) => slow.for(io)));
    const call = outcome(world, 'RFC1');
    const single = open(world, 'RFC1');
    await slow.asked;
    world.clock.pass(45 * SECOND - 1);
    expect(await isSettled(Promise.race([call, single.catch(() => {})]))).toBe(false);
    world.clock.pass(1);
    expect(await call).toEqual({ state: 'late', isReading: true, entry: world.entry('RFC1') });
    await expect(single).rejects.toMatchObject({
      ...REFUSED,
      message: 'RFC1 is still being read from IETF.',
      data: { reason: 'source_unavailable', body: 'ietf', document: 'RFC1', isReading: true },
    });
    world.clock.pass(5 * MINUTE - 45 * SECOND - 1);
    expect(slow.signal?.aborted).toBe(false);
    slow.give(textOf(world.entry('RFC1'), at(0)));
    await world.clock.idle();
    expect((await open(world, 'RFC1')).state).toBe('open');
    expect(world.asked()).toEqual(['read RFC1']);
  });

  it('is given up after five minutes', async () => {
    const slow = new Owed<ParsedDocument>();
    const world = await openLists(rfc((_, io) => slow.for(io)));
    const call = open(world, 'RFC1', { who: caller(world.clock, { ms: HOUR }) });
    await slow.asked;
    world.clock.pass(5 * MINUTE - 1);
    expect(slow.signal?.aborted).toBe(false);
    world.clock.pass(1);
    expect(slow.signal?.reason).toMatchObject({ name: 'TimeoutError' });
    await expect(call).rejects.toMatchObject({
      ...REFUSED,
      message: 'The text of RFC1 could not be read within 5 minutes.',
    });
  });

  it('may take the background fill fifteen minutes, also once a call has joined it', async () => {
    const slow = new Owed<ParsedDocument>();
    const world = await openLists(rfc((_, io) => slow.for(io)));
    await world.database.lease.take();
    const background = open(world, 'RFC1', { who: fill(world, HOUR) });
    await slow.asked;
    expect(world.lanes('read RFC1')).toEqual(['fill']);
    const call = outcome(world, 'RFC1');
    expect(world.lanes('read RFC1')).toEqual(['call']);
    world.clock.pass(45 * SECOND);
    expect(await call).toMatchObject({ state: 'late', isReading: true });
    world.clock.pass(15 * MINUTE - 45 * SECOND - 1);
    expect(slow.signal?.aborted).toBe(false);
    world.clock.pass(1);
    expect(slow.signal?.aborted).toBe(true);
    await expect(background).rejects.toMatchObject({
      message: 'The text of RFC1 could not be read within 15 minutes.',
    });
  });

  it('is not asked for by a caller without time, or one that has left', async () => {
    const world = await openLists(rfc((_, io) => new Owed<ParsedDocument>().for(io)));
    const spent = caller(world.clock);
    spent.runOut();
    await expect(open(world, 'RFC1', { who: spent })).rejects.toMatchObject({
      ...REFUSED,
      message: 'No time was left to read RFC1 from IETF.',
      data: { isReading: false },
    });
    const gone = caller(world.clock);
    const reason = gone.cancel();
    await expect(open(world, 'RFC1', { who: gone })).rejects.toBe(reason);
    expect(world.asked()).toEqual([]);
  });

  it('is asked for again after a failure, which both callers hear of', async () => {
    const slow = new Owed<ParsedDocument>();
    const world = await openLists(
      rfc((_, io) =>
        world.times('read RFC1') === 1 ? slow.for(io) : textOf(world.entry('RFC1'), at(0)),
      ),
    );
    const calls = [open(world, 'RFC1'), outcome(world, 'RFC1')];
    await slow.asked;
    slow.fail(silence('www.rfc-editor.org'));
    const error = {
      message: 'www.rfc-editor.org did not answer.',
      data: { reason: 'source_unavailable', body: 'ietf' },
    };
    await expect(calls[0]).rejects.toMatchObject(error);
    expect(await calls[1]).toMatchObject({ state: 'failed', error });
    expect(world.asked()).toEqual(['read RFC1']);
    expect((await open(world, 'RFC1')).state).toBe('open');
    expect(world.times('read RFC1')).toBe(2);
  });

  it('gives a caller the server’s own mistake as it is, and has it in the log once', async () => {
    const log = watchLog();
    const mistake = new TypeError('x is not a function');
    const inText = await openLists(rfc(() => Promise.reject(mistake)));
    await expect(open(inText, 'RFC1')).rejects.toBe(mistake);
    expect(log.splice(0)).toEqual([
      'error: The text of RFC1 could not be read: x is not a function',
    ]);

    // Only its own page says where the text of this one is.
    const { textUrl: _, ...unplaced } = listed('nist', 'SP800-1');
    const onPage = await openLists(
      publisher('nist', 'nist', [unplaced], {
        detail: () => Promise.reject(new TypeError('y is not a function')),
        read: ({ entry }) => textOf(entry, at(0)),
      }),
    );
    await expect(open(onPage, 'SP800-1')).rejects.toThrow('y is not a function');
    expect(onPage.asked()).toEqual(['page SP800-1']);
    expect(log).toEqual(['error: The page of SP800-1 could not be read: y is not a function']);
  });

  it('can’t be had of an entry that has left the catalog', async () => {
    const world = await openLists(rfc(() => textOf({ id: 'RFC1' }, at(0))));
    const entry = { ...world.entry('RFC1'), id: 'RFC99' };
    await expect(world.library.open({ entry }, caller(world.clock).scope)).rejects.toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      data: { reason: 'document_not_found', body: 'ietf', document: 'RFC99' },
    });
    expect(world.library.stored({ entry })).toBeUndefined();
    expect(world.library.latest(entry)).toBeUndefined();
  });
});

describe('a document without a text that can be read', () => {
  it('is remembered for its list’s interval, and then asked for again', async () => {
    const world = await openLists(rfc(() => ({ state: 'unreadable', why: 'too_large' })));
    const answer = { state: 'unreadable', why: 'too_large', entry: { id: 'RFC1' } };
    expect(await open(world, 'RFC1')).toMatchObject(answer);
    expect(world.library.latest(world.entry('RFC1'))).toMatchObject({
      state: 'unreadable',
      error: 'too_large',
    });
    world.clock.pass(DAY - 1);
    expect(await open(world, 'RFC1')).toMatchObject(answer);
    expect(world.asked()).toEqual(['read RFC1']);
    world.clock.pass(1);
    expect(await open(world, 'RFC1')).toMatchObject(answer);
    expect(world.asked()).toEqual(['read RFC1', 'read RFC1']);
    // It is remembered from the second time on.
    world.clock.pass(DAY - 1);
    await open(world, 'RFC1');
    expect(world.asked()).toHaveLength(2);
  });

  it('is remembered by calls while the fill waits for its next try', async () => {
    const world = await openLists(rfc(() => ({ state: 'unreadable', why: 'too_large' })));
    await world.database.lease.take();
    await open(world, 'RFC1', { who: fill(world) });
    const { rowid = 0 } = storedOf(world, 'RFC1') ?? {};
    await world.database.write(() =>
      world.documents.fail(rowid, 'too_large', world.clock.now(), 1),
    );
    expect(storedOf(world, 'RFC1')?.state).toBe('pending');
    expect(await open(world, 'RFC1')).toMatchObject({ state: 'unreadable', why: 'too_large' });
    expect(world.library.latest(world.entry('RFC1'))).toMatchObject({ error: 'too_large' });
    expect(world.asked()).toEqual(['read RFC1']);
    // The fill's own next try does ask.
    await open(world, 'RFC1', { who: fill(world) });
    expect(world.asked()).toEqual(['read RFC1', 'read RFC1']);
  });

  it('is asked for each time when only its link is broken', async () => {
    let isBroken = true;
    const world = await openLists(
      rfc(({ entry }) =>
        isBroken ? { state: 'unreadable', why: 'broken_link' } : textOf(entry, at(0)),
      ),
    );
    expect(await open(world, 'RFC1')).toMatchObject({ state: 'unreadable', why: 'broken_link' });
    isBroken = false;
    expect((await open(world, 'RFC1')).state).toBe('open');
  });

  it('isn’t asked for when its publisher gives no texts at all', async () => {
    const world = await openLists(rfc(undefined));
    expect(await open(world, 'RFC1')).toMatchObject({ state: 'unreadable', why: 'no_text' });
  });
});

describe('a text that can change in place', () => {
  /** The standard with its text at `aaa` stored, and `reads` for what comes after that. */
  async function withFirst(
    ...reads: ((io: {
      signal: AbortSignal;
    }) => ParsedDocument | ReadResult | Promise<ParsedDocument | ReadResult>)[]
  ) {
    const world: World = await openLists(
      living((_, io) => {
        const next = reads[world.times('read whatwg-url') - 2];
        if (next) return next(io);
        const first = atCommit(world, 'aaa');
        return { ...first, stamp: { ...first.stamp, etag: '"aaa"' } };
      }),
    );
    await open(world, 'whatwg-url');
    return world;
  }

  it('answers for a day, and is then checked with the stamp it came with', async () => {
    const world = await withFirst(() => ({ state: 'unchanged' }));
    world.clock.pass(DAY - 1);
    await open(world, 'whatwg-url');
    expect(world.times('read whatwg-url')).toBe(1);
    world.clock.pass(1);
    const entry = world.entry('whatwg-url');
    expect(world.library.stored({ entry })).toBeUndefined();
    // What is stored of it is still its latest text, for the cards of a search.
    expect(world.library.latest(entry)).toMatchObject({
      state: 'stored',
      scope: 'index',
      stamp: { readAt: at(0) },
    });

    const checked = textIn(await open(world, 'whatwg-url'));
    expect(world.requests[1]?.request?.have).toEqual({ readAt: at(0), etag: '"aaa"' });
    expect(world.requests[0]?.request).not.toHaveProperty('have');
    expect(checked).not.toHaveProperty('miss');
    expect(words(checked.document)).toEqual(['The words at aaa.']);
    expect(checked.document.stamp).toEqual({ readAt: at(DAY), etag: '"aaa"' });
    world.clock.pass(DAY - 1);
    await open(world, 'whatwg-url');
    expect(world.times('read whatwg-url')).toBe(2);
  });

  it('is replaced by the text as it is now', async () => {
    const world = await withFirst(() => atCommit(world, 'bbb'));
    const row = storedOf(world, 'whatwg-url')?.rowid;
    world.clock.pass(DAY);
    const { document, stored } = textIn(await open(world, 'whatwg-url'));
    expect(words(document)).toEqual(['The words at bbb.']);
    expect(stored).toMatchObject({ rowid: row, version: 'bbb'.padEnd(40, '0') });
    // The older one is no longer there.
    expect(storedOf(world, 'whatwg-url', 'aaa'.padEnd(40, '0'))).toBeUndefined();
  });

  it('is served with its date when the check fails, which is tried again on the next call', async () => {
    const world = await withFirst(
      () => Promise.reject(silence()),
      () => ({ state: 'unreadable', why: 'broken_link' }),
      () => atCommit(world, 'bbb'),
    );
    world.clock.pass(DAY);
    const failed = textIn(await open(world, 'whatwg-url'));
    expect(failed.miss).toMatchObject({
      state: 'failed',
      error: { data: { reason: 'source_unavailable', body: 'whatwg' } },
    });
    expect(failed.document.stamp.readAt).toBe(at(0));
    expect(words(failed.document)).toEqual(['The words at aaa.']);
    const broken = textIn(await open(world, 'whatwg-url'));
    expect(broken.miss).toEqual({ state: 'unreadable', why: 'broken_link' });
    expect(broken.document.stamp.readAt).toBe(at(0));
    const now = textIn(await open(world, 'whatwg-url'));
    expect(now).not.toHaveProperty('miss');
    expect(words(now.document)).toEqual(['The words at bbb.']);
    expect(world.times('read whatwg-url')).toBe(4);
  });

  it('is served although the check ran into a mistake of the server, which goes to the log', async () => {
    const log = watchLog();
    const world = await withFirst(() => Promise.reject(new TypeError('x is not a function')));
    world.clock.pass(DAY);
    expect(textIn(await open(world, 'whatwg-url')).miss).toMatchObject({ state: 'failed' });
    expect(log).toEqual(['error: The text of whatwg-url could not be read: x is not a function']);
  });

  it('is served after five seconds while the check goes on, and is new the next time', async () => {
    const slow = new Owed<ParsedDocument>();
    const world = await withFirst((io) => slow.for(io));
    world.clock.pass(DAY);
    const call = open(world, 'whatwg-url');
    await slow.asked;
    world.clock.pass(5 * SECOND - 1);
    expect(await isSettled(call)).toBe(false);
    world.clock.pass(1);
    const late = textIn(await call);
    expect(late.miss).toEqual({ state: 'late', isReading: true });
    expect(words(late.document)).toEqual(['The words at aaa.']);
    expect(slow.signal?.aborted).toBe(false);
    slow.give(atCommit(world, 'bbb'));
    await world.clock.idle();
    expect(words(textIn(await open(world, 'whatwg-url')).document)).toEqual(['The words at bbb.']);
    expect(world.times('read whatwg-url')).toBe(2);
  });

  it('is served at once, without a check, to a caller without time', async () => {
    const world = await withFirst();
    world.clock.pass(DAY);
    const spent = caller(world.clock);
    spent.runOut();
    const { document, miss } = textIn(await open(world, 'whatwg-url', { who: spent }));
    expect(words(document)).toEqual(['The words at aaa.']);
    expect(miss).toEqual({ state: 'late', isReading: false });
    expect(world.times('read whatwg-url')).toBe(1);
  });

  it('is never served to the fill in place of a check that failed', async () => {
    const slow = new Owed<ParsedDocument>();
    const world = await withFirst(
      () => Promise.reject(silence()),
      (io) => slow.for(io),
    );
    await world.database.lease.take();
    world.clock.pass(DAY);
    await expect(open(world, 'whatwg-url', { who: fill(world) })).rejects.toMatchObject(REFUSED);
    // Nor does it stop after a call's five seconds.
    const patient = open(world, 'whatwg-url', { who: fill(world, HOUR) });
    await slow.asked;
    world.clock.pass(MINUTE);
    expect(await isSettled(patient)).toBe(false);
    slow.give(atCommit(world, 'bbb'));
    expect(words(textIn(await patient).document)).toEqual(['The words at bbb.']);
  });

  it('is checked as well when the clock was set back by more than a day', async () => {
    const world = await withFirst(() => ({ state: 'unchanged' }));
    world.clock.set(START - DAY + 1);
    await open(world, 'whatwg-url');
    expect(world.times('read whatwg-url')).toBe(1);
    world.clock.set(START - DAY);
    await open(world, 'whatwg-url');
    expect(world.times('read whatwg-url')).toBe(2);
  });

  it('is read again by the fill that was told to, and by no call', async () => {
    const world = await withFirst(() => atCommit(world, 'bbb'));
    await world.database.lease.take();
    const entry = world.entries.byId('whatwg-url')?.rowid ?? 0;
    await world.database.write(() => world.documents.enqueue([{ entry, priority: 1 }]));
    expect(words(textIn(await open(world, 'whatwg-url')).document)).toEqual(['The words at aaa.']);
    expect(world.times('read whatwg-url')).toBe(1);
    await open(world, 'whatwg-url', { who: fill(world) });
    expect(world.times('read whatwg-url')).toBe(2);
    expect(storedOf(world, 'whatwg-url')).toMatchObject({
      state: 'stored',
      version: 'bbb'.padEnd(40, '0'),
    });
  });
});

describe('a list that has moved on', () => {
  /** A dated specification: the list gives its first text, and a later one from the second day on. */
  const dated = (read: NonNullable<Publisher['read']>) =>
    publisher('w3c', 'w3c', [], {
      read,
      load: (_, { times }): ListedEntry[] => [
        listed('w3c', 'w3c-xml', { published: times === 1 ? '2020-01-01' : '2026-12-24' }),
      ],
    });
  /** Reads the first text, and lets the list move on. */
  async function movedOn(
    read: (entry: CatalogEntry, world: World) => ParsedDocument | Promise<ParsedDocument>,
  ) {
    const world: World = await openLists(dated(({ entry }) => read(entry, world)));
    await open(world, 'w3c-xml');
    world.clock.pass(DAY);
    const stored = world.stored('w3c');
    await world.catalog.load({ gives: 'entries' }, caller(world.clock).scope);
    await stored;
    return world;
  }
  const FIRST: DocumentVersion = {
    version: '2020-01-01',
    published: '2020-01-01',
    isLatest: false,
    url: 'https://w3c.test/2020',
  };

  it('has its new text read, which replaces the old one', async () => {
    const world = await movedOn((entry, { clock }) =>
      textOf(entry, new Date(clock.now()).toISOString()),
    );
    expect(world.library.latest(world.entry('w3c-xml'))).toBeUndefined();
    const { document, stored } = textIn(await open(world, 'w3c-xml'));
    expect(document.version).toBe('2026-12-24');
    expect(stored).toMatchObject({ latest: true, version: '2026-12-24' });
    expect(world.library.latest(world.entry('w3c-xml'))?.version).toBe('2026-12-24');
    // Nothing to compare the new one with was sent.
    expect(world.requests.at(-1)?.request).not.toHaveProperty('have');
  });

  it('gives no older text for the latest when the new one can’t be read, but still by its name', async () => {
    const world = await movedOn((entry, { times }) =>
      times('read w3c-xml') === 1 ? textOf(entry, at(0)) : Promise.reject(silence()),
    );
    await expect(open(world, 'w3c-xml')).rejects.toMatchObject(REFUSED);
    const older = textIn(await open(world, 'w3c-xml', { version: FIRST }));
    expect(older.document).toMatchObject({ version: '2020-01-01', isLatest: false });
    expect(older).not.toHaveProperty('miss');
    expect(world.asked().filter((what) => what.startsWith('read'))).toEqual([
      'read w3c-xml',
      'read w3c-xml',
    ]);
  });
});

describe('a text parsed by an earlier release', () => {
  it('is read again whole, without its stamp, and is served when that fails', async () => {
    const first = await openLists(rfc(({ entry }) => textOf(entry, at(0))));
    await open(first, 'RFC1');
    await first.close();

    const world = await openLater(first, () => Promise.reject(silence()));
    expect(world.library.stored({ entry: world.entry('RFC1') })).toBeUndefined();
    const { document, miss } = textIn(await open(world, 'RFC1'));
    expect(words(document)).toEqual(['The words of RFC1.']);
    expect(miss).toMatchObject({ state: 'failed' });
    expect(world.requests[0]?.request).not.toHaveProperty('have');
    await world.close();

    const later = await openLater(first, ({ entry }) => textOf(entry, at(0)));
    expect(textIn(await open(later, 'RFC1'))).not.toHaveProperty('miss');
    expect(storedOf(later, 'RFC1')?.parser).toBe(2);
    await open(later, 'RFC1');
    expect(later.asked()).toEqual(['read RFC1']);
  });

  it('is read again as well when its version is named', async () => {
    const read: NonNullable<Publisher['read']> = ({ entry, version }) =>
      textOf({ ...entry, version: version?.version ?? '2' }, at(0), { isLatest: !version });
    const version: DocumentVersion = { version: '1', isLatest: false, url: 'https://ietf.test/1' };
    const first = await openLists(rfc(read));
    await open(first, 'RFC1', { version });
    await first.close();
    const later = await openLater(first, read);
    await open(later, 'RFC1', { version });
    await open(later, 'RFC1', { version });
    expect(later.asked()).toEqual(['read RFC1@1']);
  });

  it('is read again whole after the later parser has failed on it as well', async () => {
    const first = await openLists(rfc(({ entry }) => textOf(entry, at(0))));
    await open(first, 'RFC1');
    await first.close();
    const later = await openLater(first, ({ entry }) => textOf(entry, at(0)));
    const { rowid = 0 } = storedOf(later, 'RFC1') ?? {};
    await later.database.write(() => {
      later.documents.enqueue([{ entry: later.entries.byId('RFC1')?.rowid ?? 0, priority: 1 }]);
      later.documents.fail(rowid, 'The page is another one.', START, 2);
    });
    // Asked with the stamp, the publisher would say that nothing has changed.
    await open(later, 'RFC1');
    expect(later.requests[0]?.request).not.toHaveProperty('have');
    expect(storedOf(later, 'RFC1')?.parser).toBe(2);
  });

  it('has none that can be read only until a later parser has tried', async () => {
    const none = { state: 'unreadable', why: 'no_text' } as const;
    const first = await openLists(rfc(() => none));
    expect(await open(first, 'RFC1')).toMatchObject(none);
    expect(await open(first, 'RFC1')).toMatchObject(none);
    expect(first.asked()).toEqual(['read RFC1']);
    await first.close();
    const later = await openLater(first, ({ entry }) => textOf(entry, at(0)));
    expect((await open(later, 'RFC1')).state).toBe('open');
  });

  /** The same file, opened by a release with a later parser. */
  async function openLater({ clock, folder }: World, read: NonNullable<Publisher['read']>) {
    return await openWorld([rfc(read, { parserVersion: 2 })], { clock, folder });
  }
});

describe('a version by its name', () => {
  const draft = (version: string, more: Partial<DocumentVersion> = {}): DocumentVersion => ({
    version,
    isLatest: false,
    url: `https://drafts.test/${version}`,
    ...more,
  });
  const drafts = (read: NonNullable<Publisher['read']>) =>
    publisher(
      'ietf-draft',
      'ietf',
      [
        listed('ietf', 'draft-ietf-foo', {
          published: '2026-05-01',
          status: 'Active',
          version: '05',
        }),
      ],
      { read },
    );

  it('is read once, and stored beside the latest', async () => {
    const world = await openLists(
      drafts(({ entry, version }) =>
        textOf({ ...entry, ...(version && { version: version.version }) }, at(0), {
          isLatest: !version,
        }),
      ),
    );
    await open(world, 'draft-ietf-foo');
    const version = draft('03');
    const older = textIn(await open(world, 'draft-ietf-foo', { version }));
    expect(older.document).toMatchObject({ version: '03', isLatest: false });
    expect(older.stored).toMatchObject({ latest: false, scope: 'named' });
    await open(world, 'draft-ietf-foo', { version });
    expect(world.library.stored({ entry: world.entry('draft-ietf-foo'), version })?.version).toBe(
      '03',
    );
    expect(world.library.latest(world.entry('draft-ietf-foo'))?.version).toBe('05');
    expect(world.asked()).toEqual(['read draft-ietf-foo', 'read draft-ietf-foo@03']);
  });

  it('is read as the latest when it is that', async () => {
    const world = await openLists(drafts(({ entry }) => textOf(entry, at(0))));
    await open(world, 'draft-ietf-foo', { version: draft('05', { isLatest: true }) });
    await open(world, 'draft-ietf-foo');
    expect(world.asked()).toEqual(['read draft-ietf-foo']);
    // The publisher's record is ahead of the list.
    await open(world, 'draft-ietf-foo', { version: draft('06', { isLatest: true }) });
    // What the list has for the latest is then an older one, and the latest text would be another.
    await open(world, 'draft-ietf-foo', { version: draft('05') });
    expect(world.asked().slice(1)).toEqual(['read draft-ietf-foo@06']);
    const ahead = await openLists(
      drafts(({ entry, version }) =>
        textOf({ ...entry, version: version?.version ?? '06' }, at(0), { isLatest: !version }),
      ),
    );
    const { document } = textIn(await open(ahead, 'draft-ietf-foo', { version: draft('05') }));
    expect(document).toMatchObject({ version: '05', isLatest: false });
    expect(ahead.asked()).toEqual(['read draft-ietf-foo@05']);
  });

  it('says so when the publisher has no such version, and remembers nothing', async () => {
    const world = await openLists(drafts(() => ({ state: 'no_such_version' })));
    const ask = () => open(world, 'draft-ietf-foo', { version: draft('03') });
    expect(await ask()).toEqual({ state: 'no_such_version', entry: world.entry('draft-ietf-foo') });
    await ask();
    expect(world.times('read draft-ietf-foo@03')).toBe(2);
    expect(storedOf(world, 'draft-ietf-foo', '03')).toBeUndefined();
  });

  it('can’t be read without that being noted against the latest', async () => {
    const world = await openLists(
      drafts(({ entry, version }) =>
        version ? { state: 'unreadable', why: 'no_text' } : textOf(entry, at(0)),
      ),
    );
    expect(await open(world, 'draft-ietf-foo', { version: draft('03') })).toMatchObject({
      state: 'unreadable',
      why: 'no_text',
    });
    expect(world.library.latest(world.entry('draft-ietf-foo'))).toBeUndefined();
    expect((await open(world, 'draft-ietf-foo')).state).toBe('open');
  });

  it('finds a stored commit by its beginning', async () => {
    const world = await openLists(living(() => atCommit(world, 'abcdef01', { isLatest: false })));
    const version = draft('abcdef0');
    await open(world, 'whatwg-url', { version });
    expect(textIn(await open(world, 'whatwg-url', { version })).document.version).toBe(
      'abcdef01'.padEnd(40, '0'),
    );
    expect(world.asked()).toEqual(['read whatwg-url@abcdef0']);
  });

  it('compares the version that only the text has', async () => {
    const world = await openLists(
      rfc(({ entry }) => textOf({ ...entry, version: '5.2.0' }, at(0))),
    );
    expect(textIn(await open(world, 'RFC1', { textVersion: '5.2.0' })).document.version).toBe(
      '5.2.0',
    );
    expect(await open(world, 'RFC1', { textVersion: '5.1.1' })).toEqual({
      state: 'no_such_version',
      entry: world.entry('RFC1'),
      found: '5.2.0',
    });
  });
});

describe('openMany()', () => {
  it('gives each its own outcome, in the order asked', async () => {
    const world = await openLists(
      rfc(({ entry }) => {
        if (entry.id === 'RFC2') return Promise.reject(silence());
        if (entry.id === 'RFC3') return { state: 'unreadable', why: 'too_long' };
        return textOf(entry, at(0));
      }),
    );
    const ids = ['RFC4', 'RFC2', 'RFC1', 'RFC3', 'RFC4'];
    const requests = ids.map((id) => ({ entry: world.entry(id) }));
    const gone = { entry: { ...world.entry('RFC1'), id: 'RFC99' } };
    const outcomes = await world.library.openMany([...requests, gone], caller(world.clock).scope);
    expect(outcomes.map(({ entry, state }) => `${entry.id} ${state}`)).toEqual([
      'RFC4 open',
      'RFC2 failed',
      'RFC1 open',
      'RFC3 unreadable',
      'RFC4 open',
      'RFC99 failed',
    ]);
    expect(world.times('read RFC4')).toBe(1);
    expect(await world.library.openMany([], caller(world.clock).scope)).toEqual([]);
  });

  it('reads eight at a time, and still gives what is stored once the time is up', async () => {
    const owed = new Map<string, Owed<ParsedDocument>>();
    const world = await openLists(
      rfc(({ entry }, io) => {
        if (entry.id === 'RFC12') return textOf(entry, at(0));
        const slow = new Owed<ParsedDocument>();
        owed.set(entry.id, slow);
        return slow.for(io);
      }),
    );
    await open(world, 'RFC12');
    const requests = Array.from({ length: 12 }, (_, i) => ({ entry: world.entry(`RFC${i + 1}`) }));
    const call = world.library.openMany(requests, caller(world.clock).scope);
    await until(() => owed.size === 8);
    expect(await isSettled(call)).toBe(false);
    expect(owed.size).toBe(8);
    owed.get('RFC5')?.give(textOf(world.entry('RFC5'), at(0)));
    await until(() => owed.size === 9);
    world.clock.pass(45 * SECOND);
    const outcomes = await call;
    expect(
      outcomes.map((one) => (one.state === 'late' ? `late ${one.isReading}` : one.state)),
    ).toEqual([
      ...Array(4).fill('late true'),
      'open',
      ...Array(4).fill('late true'),
      // These two were never asked for.
      'late false',
      'late false',
      'open',
    ]);
    for (const [id, slow] of owed) slow.give(textOf(world.entry(id), at(0)));
    await world.clock.idle();
  });

  it('ends for all when its caller leaves', async () => {
    const slow = new Owed<ParsedDocument>();
    const world = await openLists(
      rfc(({ entry }, io) => (entry.id === 'RFC1' ? textOf(entry, at(0)) : slow.for(io))),
    );
    const one = caller(world.clock);
    const requests = [1, 2, 3].map((i) => ({ entry: world.entry(`RFC${i}`) }));
    const call = world.library.openMany(requests, one.scope);
    await until(() => world.asked().length === 3);
    const reason = one.cancel();
    await expect(call).rejects.toBe(reason);
    expect(slow.signal?.reason).toBe(reason);
  });

  it('logs a mistake of its own, which nobody would hear of', async () => {
    const log = watchLog();
    const world = await openLists(
      rfc(({ entry }) =>
        Promise.reject(entry.id === 'RFC1' ? new TypeError('x is not a function') : silence()),
      ),
    );
    const requests = ['RFC1', 'RFC2'].map((id) => ({ entry: world.entry(id) }));
    const outcomes = await world.library.openMany(requests, caller(world.clock).scope);
    expect(outcomes.map(({ state }) => state)).toEqual(['failed', 'failed']);
    expect(log).toEqual(['error: The text of RFC1 could not be read: x is not a function']);
  });
});

describe('what is stored of an entry', () => {
  it('is nothing while it only waits to be read', async () => {
    const world = await openLists(rfc(({ entry }) => textOf(entry, at(0))));
    const entry = world.entries.byId('RFC1')?.rowid ?? 0;
    await world.database.write(() => world.documents.enqueue([{ entry, priority: 1 }]));
    expect(world.library.latest(world.entry('RFC1'))).toBeUndefined();
    expect(world.library.stored({ entry: world.entry('RFC1') })).toBeUndefined();
    expect(world.asked()).toEqual([]);
  });

  it('re-fetches unconditionally in open() when stored sections are unreadable without double-loading in stored()', async () => {
    const world = await openLists(rfc(({ entry }) => textOf(entry, at(0))));
    const entry = world.entry('RFC1');
    const first = textIn(await open(world, 'RFC1'));
    expect(world.library.stored({ entry })?.rowid).toBe(first.stored?.rowid);

    await world.database.write(() =>
      world.database
        .prepare("UPDATE sections SET json = '{bad' WHERE document = ?")
        .run(first.stored?.rowid ?? 0),
    );
    const log = watchLog();
    // Whole-document metadata stays lightweight; open() detects unreadable sections on load and refetches.
    expect(world.library.stored({ entry })?.rowid).toBe(first.stored?.rowid);
    const reopened = textIn(await open(world, 'RFC1'));
    expect(words(reopened.document)).toEqual(['The words of RFC1.']);
    expect(world.times('read RFC1')).toBe(2);
    expect(log.some((line) => line.startsWith('warning: '))).toBe(true);
  });

  it('has the day of its last use when it isn’t part of the index', async () => {
    const world = await openLists(
      publisher(
        'ietf-rfc',
        'ietf',
        [listed('ietf', 'RFC1'), listed('ietf', 'RFC2', { indexable: false })],
        { read: ({ entry }) => textOf(entry, at(0)) },
      ),
    );
    const usedAt = (id: string) => storedOf(world, id)?.usedAt;
    const use = async () => {
      await open(world, 'RFC1');
      await open(world, 'RFC2');
      await world.clock.idle();
    };
    await use();
    expect([usedAt('RFC1'), usedAt('RFC2')]).toEqual([at(0), at(0)]);
    world.clock.pass(DAY - 1);
    await use();
    expect(usedAt('RFC2')).toBe(at(0));
    world.clock.pass(1);
    await use();
    expect([usedAt('RFC1'), usedAt('RFC2')]).toEqual([at(0), at(DAY)]);
  });
});

describe('a text that its publisher no longer serves', () => {
  it('is served with the reason, and is asked for again after the list’s interval, however often it is used', async () => {
    const WEEK = 7 * DAY;
    const world: World = await openLists(
      publisher('nist', 'nist', [listed('nist', 'SP800-1', { indexable: false })], {
        read: ({ entry }) =>
          world.times('read SP800-1') === 1
            ? textOf(entry, at(0))
            : { state: 'unreadable', why: 'too_large' },
        refreshHours: 168,
      }),
    );
    await open(world, 'SP800-1');
    const use = async (ms: number) => {
      world.clock.set(START + ms);
      const { document, miss } = textIn(await open(world, 'SP800-1'));
      await world.clock.idle();
      expect(words(document)).toEqual(['The words of SP800-1.']);
      expect(miss).toEqual({ state: 'unreadable', why: 'too_large' });
      return world.times('read SP800-1');
    };
    expect(await use(WEEK)).toBe(2);
    expect(await use(WEEK + 2 * DAY)).toBe(2);
    expect(await use(2 * WEEK - 1)).toBe(2);
    expect(await use(2 * WEEK)).toBe(3);
  });
});

describe('close()', () => {
  it('ends the reads and their callers, and notes nothing against the document', async () => {
    const slow = new Owed<ParsedDocument>();
    const world = await openLists(rfc((_, io) => slow.for(io)));
    const calls = [open(world, 'RFC1'), outcome(world, 'RFC1')];
    const ends = Promise.allSettled(calls);
    await slow.asked;
    await world.library.close();
    expect((await ends).map((end) => end.status === 'rejected' && end.reason)).toMatchObject(
      Array(2).fill({
        code: JsonRpcErrorCode.RequestCancelled,
        message: 'The server is stopping.',
      }),
    );
    expect(slow.signal?.reason).toMatchObject({ code: JsonRpcErrorCode.RequestCancelled });
    expect(storedOf(world, 'RFC1')).toBeUndefined();
    await expect(open(world, 'RFC1')).rejects.toMatchObject({
      code: JsonRpcErrorCode.RequestCancelled,
    });
    expect(world.asked()).toEqual(['read RFC1']);
  });
});
