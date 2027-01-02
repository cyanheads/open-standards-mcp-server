/**
 * @fileoverview One read of a text, from the document's own page to the store: what the source is told, what happens when the store can't take the text, and which text stays when another process has stored one meanwhile.
 * @module tests/services/library/document-reader.test
 */

import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, onTestFinished } from 'vitest';
import type { DocumentVersion, ParsedDocument } from '../../../src/domain/model.js';
import type { OpenRequest } from '../../../src/services/library/library-service.js';
import type { ListedEntry, ReadResult } from '../../../src/services/sources/source-adapter.js';
import { DATABASE_FILE_NAME } from '../../../src/services/store/schema.js';
import {
  at,
  type Caller,
  caller,
  DAY,
  FakeClock,
  HOUR,
  isSettled,
  listed,
  MINUTE,
  newFolder,
  numbered,
  Owed,
  openWorld,
  type Publisher,
  publisher,
  SECOND,
  section,
  silence,
  textOf,
  until,
  type World,
  type WorldOptions,
  watchLog,
} from '../catalog/catalog-world.js';

type Read = NonNullable<Publisher['read']>;

async function openLists(publishers: Publisher[], options?: WorldOptions): Promise<World> {
  const world = await openWorld(publishers, options);
  await world.catalog.load({ gives: 'entries' }, caller(world.clock).scope);
  world.requests.length = 0;
  return world;
}

const open = (
  world: World,
  id: string,
  { who = caller(world.clock), ...request }: Partial<OpenRequest> & { who?: Caller } = {},
) => world.library.open({ entry: world.entry(id), ...request }, who.scope);

const textIn = (one: Awaited<ReturnType<typeof open>>) => {
  if (one.state !== 'open') throw new Error(`It is ${one.state}.`);
  return one;
};

const storedOf = (world: World, id: string) =>
  world.documents.find(world.entries.byId(id)?.rowid ?? 0);

const now = ({ clock }: World) => new Date(clock.now()).toISOString();
const words = ({ sections }: ParsedDocument) =>
  sections.flatMap(({ blocks }) => blocks.map(({ text }) => text));

const rfc = (read: Read) => publisher('ietf-rfc', 'ietf', numbered('ietf', 'RFC', 2), { read });
const living = (read: Read) =>
  publisher('whatwg', 'whatwg', [listed('whatwg', 'whatwg-url', { published: '2026-12-01' })], {
    read,
  });
describe('a section headed as references', () => {
  it('is stored as text when it states a rule', async () => {
    const asListed = { heading: 'References', role: 'references' as const };
    const world = await openLists([
      rfc(({ entry }) => ({
        state: 'read',
        document: textOf(entry, now(world), {
          sections: [
            { ...section('1', 'Signatures MUST contain a reference.'), ...asListed },
            { ...section('2', '[1] A title.'), ...asListed },
          ],
        }),
      })),
    ]);
    const roles = ({ sections }: ParsedDocument) => sections.map(({ role }) => role);
    expect(roles(textIn(await open(world, 'RFC1')).document)).toEqual(['body', 'references']);
    const stored = storedOf(world, 'RFC1');
    expect(roles(world.documents.load(stored?.rowid ?? 0) as ParsedDocument)).toEqual([
      'body',
      'references',
    ]);
  });
});

/** The living standard at a commit, read now. */
const atCommit = (world: World, commit: string, more: Partial<ParsedDocument> = {}) =>
  textOf({ id: 'whatwg-url', version: commit }, now(world), {
    sections: [section('1', `The words at ${commit}.`)],
    ...more,
  });

/** Another process in the middle of a write. */
function lock({ folder }: World) {
  const other = new DatabaseSync(join(folder, DATABASE_FILE_NAME));
  onTestFinished(() => other.close());
  other.exec('BEGIN IMMEDIATE');
  return { release: () => other.exec('COMMIT') };
}

describe('the document’s own page', () => {
  const { textUrl: _, ...BARE } = listed('nist', 'SP800-1');
  const PLACED: ListedEntry = { ...BARE, textUrl: 'https://nist.test/SP800-1.pdf' };
  const nist = (entry: ListedEntry, detail: NonNullable<Publisher['detail']>, read?: Read) =>
    publisher('nist', 'nist', [entry], {
      detail,
      read:
        read ??
        (({ entry: { textUrl }, entry: own }) =>
          textUrl === undefined ? { state: 'unreadable', why: 'no_text' } : textOf(own, at(0))),
    });

  it('is waited for when nothing else says where the text is', async () => {
    const slow = new Owed<ListedEntry>();
    const world = await openLists([nist(BARE, (_, io) => slow.for(io))]);
    const call = open(world, 'SP800-1');
    await slow.asked;
    world.clock.pass(44 * SECOND);
    expect(await isSettled(call)).toBe(false);
    slow.give(PLACED);
    const { document, entry } = textIn(await call);
    expect(words(document)).toEqual(['The words of SP800-1.']);
    expect(entry.textUrl).toBe(PLACED.textUrl);
    expect(world.asked()).toEqual(['page SP800-1', 'read SP800-1']);
  });

  it('that fails or doesn’t come is no sign that there is no text', async () => {
    const slow = new Owed<ListedEntry>();
    const world: World = await openLists([
      nist(BARE, (_, io) =>
        world.times('page SP800-1') === 1 ? Promise.reject(silence()) : slow.for(io),
      ),
    ]);
    await expect(open(world, 'SP800-1')).rejects.toMatchObject({
      message: 'The host did not answer.',
      data: { reason: 'source_unavailable', body: 'nist' },
    });
    const call = open(world, 'SP800-1', { who: caller(world.clock, { ms: HOUR }) });
    await slow.asked;
    // A page may take two minutes.
    world.clock.pass(2 * MINUTE);
    await expect(call).rejects.toMatchObject({ data: { reason: 'source_unavailable' } });
    expect(world.times('read SP800-1')).toBe(0);
    expect(storedOf(world, 'SP800-1')).toBeUndefined();
  });

  it('that isn’t there leaves the source to say so', async () => {
    const world = await openLists([nist(BARE, async () => undefined)]);
    expect(await open(world, 'SP800-1')).toMatchObject({ state: 'unreadable', why: 'no_text' });
  });

  it('is waited for only five seconds when the list has the address, except by the fill', async () => {
    const slow = new Owed<ListedEntry>();
    const world = await openLists([nist(PLACED, (_, io) => slow.for(io))]);
    const call = open(world, 'SP800-1');
    await slow.asked;
    world.clock.pass(5 * SECOND - 1);
    expect(await isSettled(call)).toBe(false);
    expect(world.times('read SP800-1')).toBe(0);
    world.clock.pass(1);
    expect((await call).state).toBe('open');

    await world.database.lease.take();
    // As if it had to be read again.
    const entry = world.entries.byId('SP800-1')?.rowid ?? 0;
    await world.database.write(() => world.documents.enqueue([{ entry, priority: 1 }]));
    const background = open(world, 'SP800-1', {
      who: caller(world.clock, { ms: HOUR, priority: 'fill' }),
    });
    expect(await isSettled(background)).toBe(false);
    world.clock.pass(MINUTE);
    expect(await isSettled(background)).toBe(false);
    slow.give(PLACED);
    await background;
    expect(world.asked()).toEqual(['page SP800-1', 'read SP800-1', 'read SP800-1']);
  });
});

describe('a source that finds nothing changed', () => {
  it('has made a mistake when it was sent nothing to compare', async () => {
    const world = await openLists([rfc(() => ({ state: 'unchanged' }))]);
    await expect(open(world, 'RFC1')).rejects.toThrow(
      'The source of RFC1 compared it with nothing.',
    );
    expect(world.times('read RFC1')).toBe(1);
  });

  it('is asked for the whole when the stored text has gone meanwhile', async () => {
    const slow = new Owed<ReadResult>();
    const world: World = await openLists([
      living((_, io) =>
        world.times('read whatwg-url') === 2 ? slow.for(io) : atCommit(world, 'aaa'),
      ),
    ]);
    const { stored } = textIn(await open(world, 'whatwg-url'));
    world.clock.pass(DAY);
    const call = open(world, 'whatwg-url');
    await slow.asked;
    await world.database.write(() => world.documents.remove(stored?.rowid ?? 0));
    slow.give({ state: 'unchanged' });
    expect(words(textIn(await call).document)).toEqual(['The words at aaa.']);
    expect(world.requests.map(({ request }) => request?.have !== undefined)).toEqual([
      false,
      true,
      false,
    ]);
  });
});

describe('a text that lacks its chapters', () => {
  it('is stored as whole, and is no copy to compare with when it is checked', async () => {
    const answers: Partial<ParsedDocument>[] = [{ lacksChapters: 'broken_link' }, {}, {}];
    const world: World = await openLists([
      living(() => atCommit(world, 'aaa', answers[world.times('read whatwg-url') - 1])),
    ]);
    const { document, stored } = textIn(await open(world, 'whatwg-url'));
    expect(document).toMatchObject({ lacksChapters: 'broken_link', partial: false });
    expect(stored).toMatchObject({ lacksChapters: 'broken_link', partial: false, state: 'stored' });
    expect(world.documents.load(stored?.rowid ?? 0)).toEqual(document);
    // Until then it answers as it is.
    await open(world, 'whatwg-url');
    expect(world.asked()).toEqual(['read whatwg-url']);

    world.clock.pass(DAY);
    expect(textIn(await open(world, 'whatwg-url')).document).not.toHaveProperty('lacksChapters');
    expect(storedOf(world, 'whatwg-url')).not.toHaveProperty('lacksChapters');
    world.clock.pass(DAY);
    await open(world, 'whatwg-url');
    // Only the last read had a whole text to compare with.
    expect(world.requests.map(({ request }) => request?.have !== undefined)).toEqual([
      false,
      false,
      true,
    ]);
  });
});

describe('the definitions of a text', () => {
  const EVERYWHERE = { includeSuperseded: true, includeUncatalogued: true };
  const defining = (term: string) =>
    section('1', '', {
      heading: 'Terminology',
      blocks: [{ kind: 'definition', terms: [term], text: `${term}\nA thing.` }],
    });
  const terms = (world: World) =>
    ['old', 'new', 'named'].filter(
      (term) => world.definitions.find(term, EVERYWHERE, { limit: 1 }).total > 0,
    );

  it('go with the text they came from, and an older version has none', async () => {
    const world: World = await openLists([
      living(({ version }) => {
        const term = version ? 'named' : world.clock.now() === Date.parse(at(0)) ? 'old' : 'new';
        return atCommit(world, version?.version ?? term, {
          isLatest: !version,
          sections: [defining(term)],
        });
      }),
    ]);
    await open(world, 'whatwg-url');
    expect(terms(world)).toEqual(['old']);
    world.clock.pass(DAY);
    await open(world, 'whatwg-url');
    expect(terms(world)).toEqual(['new']);
    const version: DocumentVersion = {
      version: '2020',
      isLatest: false,
      url: 'https://x.test/2020',
    };
    await open(world, 'whatwg-url', { version });
    expect(terms(world)).toEqual(['new']);
  });
});

describe('the definitions of a document read page by page', () => {
  it('are those of every page that is stored', async () => {
    const page = (n: string) =>
      section(n, '', {
        blocks: [{ kind: 'paragraph', text: `Term ${n}.`, defines: [{ term: `term${n}` }] }],
        url: `https://ietf.test/${n}.html`,
      });
    const world = await openLists([
      rfc(({ addresses, entry }) =>
        textOf(entry, at(0), { partial: true, sections: [page(addresses?.[0]?.value ?? '')] }),
      ),
    ]);
    for (const value of ['1', '2']) {
      await open(world, 'RFC1', { addresses: [{ kind: 'number', value }] });
    }
    const scope = { includeSuperseded: true, includeUncatalogued: true };
    expect(
      ['term1', 'term2'].map((term) => world.definitions.find(term, scope, { limit: 5 }).total),
    ).toEqual([1, 1]);
  });
});

describe('a store that can’t take the text', () => {
  it('is no reason to withhold it from a caller whose time runs out', async () => {
    const world = await openLists([rfc(({ entry }) => textOf(entry, at(0)))]);
    const { release } = lock(world);
    const call = open(world, 'RFC1');
    await until(() => world.asked().length === 1);
    expect(await isSettled(call)).toBe(false);
    world.clock.pass(45 * SECOND);
    const early = textIn(await call);
    expect(words(early.document)).toEqual(['The words of RFC1.']);
    expect(early).not.toHaveProperty('stored');
    expect(early).not.toHaveProperty('miss');
    // It is stored as soon as the other process is done.
    release();
    await world.clock.idle();
    expect(storedOf(world, 'RFC1')?.state).toBe('stored');
    await open(world, 'RFC1');
    expect(world.asked()).toEqual(['read RFC1']);
  });

  it('keeps the fill from writing without the lease, and no call', async () => {
    const slow = new Owed<void>();
    const world: World = await openLists([
      rfc(async ({ entry }, io) => {
        if (world.asked().length === 2) await slow.for(io);
        return textOf(entry, at(0));
      }),
    ]);
    const fill = () => caller(world.clock, { priority: 'fill' });
    await expect(open(world, 'RFC1', { who: fill() })).rejects.toMatchObject({
      code: JsonRpcErrorCode.DatabaseError,
      data: { reason: 'lease_lost' },
    });
    expect(storedOf(world, 'RFC1')).toBeUndefined();
    // A call that joins the fill's read needs no lease.
    const both = [open(world, 'RFC2', { who: fill() }), open(world, 'RFC2')];
    await slow.asked;
    slow.give();
    expect((await Promise.all(both)).map(({ state }) => state)).toEqual(['open', 'open']);
    expect(storedOf(world, 'RFC2')?.state).toBe('stored');
  });
});

describe('a call that joins the fill while its text waits to be stored', () => {
  it('has it stored although the fill has lost the lease', async () => {
    const world = await openLists([rfc(({ entry }) => textOf(entry, at(0)))]);
    const { release } = lock(world);
    const background = open(world, 'RFC1', { who: caller(world.clock, { priority: 'fill' }) });
    await until(() => world.asked().length === 1);
    expect(await isSettled(background)).toBe(false);
    const call = open(world, 'RFC1');
    release();
    expect(textIn(await call).stored?.state).toBe('stored');
    await background;
    expect(world.asked()).toEqual(['read RFC1']);
  });
});

describe('a text that another process stores during the read', () => {
  /** Two processes over one file. The first one's read is held up. */
  async function twoProcesses(first: Read, second: Read, make: (read: Read) => Publisher = living) {
    const options = { clock: new FakeClock(), folder: newFolder() };
    const slow = await openLists([make(first)], options);
    return { slow, quick: await openWorld([make(second)], options) };
  }

  it('stays when it was read later, and is the answer to both', async () => {
    const owed = new Owed<ParsedDocument>();
    const { quick, slow } = await twoProcesses(
      (_, io) => owed.for(io),
      () => atCommit(quick, 'bbb'),
    );
    const call = open(slow, 'whatwg-url');
    await owed.asked;
    const old = atCommit(slow, 'aaa');
    slow.clock.pass(SECOND);
    await open(quick, 'whatwg-url');
    owed.give(old);
    const { document, stored } = textIn(await call);
    expect(words(document)).toEqual(['The words at bbb.']);
    expect(stored?.version).toBe('bbb');
    expect(storedOf(slow, 'whatwg-url')?.stamp?.readAt).toBe(at(SECOND));
  });

  it('gives way when it was read earlier', async () => {
    const owed = new Owed<ParsedDocument>();
    const { quick, slow } = await twoProcesses(
      (_, io) => owed.for(io),
      () => atCommit(quick, 'aaa'),
    );
    const call = open(slow, 'whatwg-url');
    await owed.asked;
    await open(quick, 'whatwg-url');
    slow.clock.pass(SECOND);
    owed.give(atCommit(slow, 'bbb'));
    expect(words(textIn(await call).document)).toEqual(['The words at bbb.']);
    expect(storedOf(quick, 'whatwg-url')?.version).toBe('bbb');
  });

  it('gives way to a text that was read to replace the one it saw, whatever the clock says', async () => {
    const owed = new Owed<ParsedDocument>();
    const world: World = await openLists([
      living((_, io) =>
        world.times('read whatwg-url') === 1 ? atCommit(world, 'aaa') : owed.for(io),
      ),
    ]);
    await open(world, 'whatwg-url');
    // The clock was wrong then, and has been set right.
    world.clock.set(world.clock.now() - 2 * DAY);
    const call = open(world, 'whatwg-url');
    await owed.asked;
    owed.give(atCommit(world, 'bbb'));
    expect(words(textIn(await call).document)).toEqual(['The words at bbb.']);
    expect(storedOf(world, 'whatwg-url')?.version).toBe('bbb');
  });

  it('keeps its own stamp when the older one is found to stand', async () => {
    const owed = new Owed<ReadResult>();
    const stamped = (world: World, commit: string) => {
      const text = atCommit(world, commit);
      return { ...text, stamp: { ...text.stamp, etag: `"${commit}"` } };
    };
    const { quick, slow } = await twoProcesses(
      (_, io) => (slow.times('read whatwg-url') === 1 ? stamped(slow, 'aaa') : owed.for(io)),
      () => stamped(quick, 'bbb'),
    );
    await open(slow, 'whatwg-url');
    slow.clock.pass(DAY);
    const call = open(slow, 'whatwg-url');
    await owed.asked;
    await open(quick, 'whatwg-url');
    slow.clock.pass(SECOND);
    owed.give({ state: 'unchanged' });
    expect(words(textIn(await call).document)).toEqual(['The words at bbb.']);
    expect(storedOf(quick, 'whatwg-url')?.stamp).toEqual({ readAt: at(DAY), etag: '"bbb"' });
  });

  it('stays when it is the version the list has by now, and the read brings the one before it', async () => {
    const owed = new Owed<ParsedDocument>();
    const make = (read: Read) =>
      publisher('w3c', 'w3c', [], {
        read,
        load: (_, { have }) => [
          listed('w3c', 'w3c-xml', { published: have ? '2026-12-20' : '2020-01-01' }),
        ],
      });
    const { quick, slow } = await twoProcesses(
      (_, io) => owed.for(io),
      ({ entry }) => textOf(entry, now(quick)),
      make,
    );
    const before = slow.entry('w3c-xml');
    slow.clock.pass(DAY);
    const call = open(slow, 'w3c-xml');
    await owed.asked;
    const stored = quick.stored('w3c');
    await quick.catalog.load({ gives: 'entries' }, caller(quick.clock).scope);
    await stored;
    await open(quick, 'w3c-xml');
    slow.clock.pass(SECOND);
    owed.give(textOf(before, now(slow)));
    expect(textIn(await call).document.version).toBe('2026-12-20');
    expect(storedOf(slow, 'w3c-xml')?.version).toBe('2026-12-20');
  });

  it('is the answer when it is whole and the read gave some pages', async () => {
    const owed = new Owed<ParsedDocument>();
    const pages = [section('1', 'One.'), section('2', 'Two.', { url: 'https://ietf.test/two#2' })];
    const { slow, quick } = await twoProcesses(
      (_, io) => owed.for(io),
      ({ entry }) => textOf(entry, at(0), { sections: pages }),
      rfc,
    );
    const call = open(slow, 'RFC1', { addresses: [{ kind: 'number', value: '1' }] });
    await owed.asked;
    await open(quick, 'RFC1');
    slow.clock.pass(SECOND);
    owed.give(
      textOf(slow.entry('RFC1'), at(SECOND), { partial: true, sections: pages.slice(0, 1) }),
    );
    const { document, stored } = textIn(await call);
    expect(document).toMatchObject({ partial: false, stamp: { readAt: at(0) } });
    expect(words(document)).toEqual(['One.', 'Two.']);
    expect(stored?.partial).toBe(false);
  });

  it('is not marked as unreadable', async () => {
    const owed = new Owed<ReadResult>();
    const { slow, quick } = await twoProcesses(
      (_, io) => owed.for(io),
      ({ entry }) => textOf(entry, at(0)),
      rfc,
    );
    const call = open(slow, 'RFC1');
    await owed.asked;
    await open(quick, 'RFC1');
    owed.give({ state: 'unreadable', why: 'too_large' });
    expect(await call).toMatchObject({ state: 'unreadable', why: 'too_large' });
    expect(storedOf(slow, 'RFC1')?.state).toBe('stored');
  });
});

describe('an entry that leaves the catalog during the read', () => {
  it('has its text given and not stored', async () => {
    const owed = new Owed<ParsedDocument>();
    const world: World = await openLists([
      publisher('ietf-rfc', 'ietf', [], {
        load: (_, { times }) => numbered('ietf', 'RFC', times === 1 ? 20 : 19),
        read: (_, io) => owed.for(io),
      }),
    ]);
    const entry = world.entry('RFC20');
    world.clock.pass(DAY);
    const call = world.library.open({ entry }, caller(world.clock).scope);
    await owed.asked;
    const stored = world.stored('ietf-rfc');
    await world.catalog.load({ gives: 'entries' }, caller(world.clock).scope);
    await stored;
    expect(world.catalog.entry('RFC20')).toBeUndefined();
    owed.give(textOf(entry, at(DAY)));
    const text = textIn(await call);
    expect(text).toMatchObject({ entry: { id: 'RFC20' }, document: { entryId: 'RFC20' } });
    expect(text).not.toHaveProperty('stored');
  });
});

describe('an unreadable stored row', () => {
  type Mutation = (db: DatabaseSync, docRowid: number) => void;

  const mutations: [string, Mutation][] = [
    [
      'documents.json with incompatible partial type',
      (db, rowid) => {
        const json = JSON.parse(
          String(db.prepare('SELECT json FROM documents WHERE rowid = ?').get(rowid)?.json),
        ) as Record<string, unknown>;
        json.partial = 'yes';
        db.prepare('UPDATE documents SET json = ? WHERE rowid = ?').run(
          JSON.stringify(json),
          rowid,
        );
      },
    ],
    [
      'documents.json with unknown lacksChapters enum',
      (db, rowid) => {
        const json = JSON.parse(
          String(db.prepare('SELECT json FROM documents WHERE rowid = ?').get(rowid)?.json),
        ) as Record<string, unknown>;
        json.lacksChapters = 'future_why';
        db.prepare('UPDATE documents SET json = ? WHERE rowid = ?').run(
          JSON.stringify(json),
          rowid,
        );
      },
    ],
    [
      'documents.json with malformed JSON',
      (db, rowid) => {
        db.prepare("UPDATE documents SET json = '{bad' WHERE rowid = ?").run(rowid);
      },
    ],
    [
      'documents.json with incompatible nested convention type',
      (db, rowid) => {
        const json = JSON.parse(
          String(db.prepare('SELECT json FROM documents WHERE rowid = ?').get(rowid)?.json),
        ) as Record<string, unknown>;
        json.convention = 'bad';
        db.prepare('UPDATE documents SET json = ? WHERE rowid = ?').run(
          JSON.stringify(json),
          rowid,
        );
      },
    ],
    [
      'sections.json with unknown role enum',
      (db, rowid) => {
        const sec = db.prepare('SELECT rowid, json FROM sections WHERE document = ?').get(rowid);
        const json = JSON.parse(String(sec?.json)) as Record<string, unknown>;
        json.role = 'future_role';
        db.prepare('UPDATE sections SET json = ? WHERE rowid = ?').run(
          JSON.stringify(json),
          Number(sec?.rowid),
        );
      },
    ],
    [
      'sections.json with malformed JSON',
      (db, rowid) => {
        db.prepare("UPDATE sections SET json = '{bad' WHERE document = ?").run(rowid);
      },
    ],
  ];

  it.each(mutations)(
    'forces an unconditional refetch without have (no 304/unchanged recursion) and replaces %s',
    async (_, mutate) => {
      // Mirrors OpenTelemetry's adapter: returns { state: 'unchanged' } whenever have is passed.
      const world: World = await openLists([
        living(({ have }) => (have ? { state: 'unchanged' } : atCommit(world, 'fresh'))),
      ]);
      const first = textIn(await open(world, 'whatwg-url'));
      const rowid = first.stored?.rowid ?? 0;
      world.requests.length = 0;

      const raw = new DatabaseSync(join(world.folder, DATABASE_FILE_NAME));
      onTestFinished(() => raw.close());
      mutate(raw, rowid);

      const log = watchLog();
      const recovered = textIn(await open(world, 'whatwg-url'));
      expect(words(recovered.document)).toEqual(['The words at fresh.']);
      expect(recovered.stored?.rowid).toBe(rowid);
      // Exactly one read, with have omitted (never looping on unchanged).
      expect(world.requests).toHaveLength(1);
      expect(world.requests[0]?.request).not.toHaveProperty('have');
      expect(log.some((line) => line.startsWith('warning: '))).toBe(true);

      // Subsequent open reads the repaired row straight from SQLite.
      expect(words(textIn(await open(world, 'whatwg-url')).document)).toEqual([
        'The words at fresh.',
      ]);
      expect(world.requests).toHaveLength(1);
    },
  );

  it('retries once without have (no recursion) if a row turns unreadable during a 304 check', async () => {
    const slow = new Owed<ReadResult>();
    const world: World = await openLists([
      living(({ have }, io) => {
        if (world.times('read whatwg-url') === 2) return slow.for(io);
        if (have) return { state: 'unchanged' };
        return atCommit(world, 'repaired');
      }),
    ]);
    const { stored } = textIn(await open(world, 'whatwg-url'));
    world.clock.pass(DAY);
    const call = open(world, 'whatwg-url');
    await slow.asked;
    // Corrupt sections.json mid-flight while the conditional check is waiting.
    const raw = new DatabaseSync(join(world.folder, DATABASE_FILE_NAME));
    onTestFinished(() => raw.close());
    raw.prepare("UPDATE sections SET json = '{bad' WHERE document = ?").run(stored?.rowid ?? 0);
    const log = watchLog();
    slow.give({ state: 'unchanged' });

    const recovered = textIn(await call);
    expect(words(recovered.document)).toEqual(['The words at repaired.']);
    expect(world.requests.map(({ request }) => request?.have !== undefined)).toEqual([
      false,
      true,
      false,
    ]);
    expect(log.some((line) => line.startsWith('warning: '))).toBe(true);
  });

  it('does not treat a newer unreadable row as ahead during reconcile', async () => {
    const owed = new Owed<ParsedDocument>();
    const options = { clock: new FakeClock(), folder: newFolder() };
    const slow = await openLists([living((_, io) => owed.for(io))], options);
    const quick = await openWorld([living(() => atCommit(quick, 'bbb'))], options);

    const call = open(slow, 'whatwg-url');
    await owed.asked;
    const old = atCommit(slow, 'aaa');
    slow.clock.pass(SECOND);
    const { stored } = textIn(await open(quick, 'whatwg-url'));
    // Corrupt the newer row written by the other process.
    const raw = new DatabaseSync(join(options.folder, DATABASE_FILE_NAME));
    onTestFinished(() => raw.close());
    raw.prepare("UPDATE sections SET json = '{bad' WHERE document = ?").run(stored?.rowid ?? 0);
    const log = watchLog();

    owed.give(old);
    const result = textIn(await call);
    expect(words(result.document)).toEqual(['The words at aaa.']);
    expect(result.stored?.version).toBe('aaa');
    expect(words(slow.documents.load(result.stored?.rowid ?? 0) as ParsedDocument)).toEqual([
      'The words at aaa.',
    ]);
    expect(log.some((line) => line.startsWith('warning: '))).toBe(true);
  });

  it.each(mutations.slice(0, 4))(
    'surfaces source_unavailable (not store_damaged) when publisher is down over %s',
    async (_, mutate) => {
      let offline = false;
      const world: World = await openLists([
        living(({ have }) => {
          if (offline) return Promise.reject(silence('whatwg.test'));
          if (have) return { state: 'unchanged' };
          return atCommit(world, 'aaa');
        }),
      ]);
      const { stored } = textIn(await open(world, 'whatwg-url'));
      const raw = new DatabaseSync(join(world.folder, DATABASE_FILE_NAME));
      onTestFinished(() => raw.close());
      mutate(raw, stored?.rowid ?? 0);
      offline = true;
      watchLog();
      await expect(open(world, 'whatwg-url')).rejects.toMatchObject({
        code: JsonRpcErrorCode.ServiceUnavailable,
        data: { reason: 'source_unavailable', body: 'whatwg' },
      });
    },
  );
});
