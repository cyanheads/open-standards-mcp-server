/**
 * @fileoverview Parsed documents as rows and back, the full-text index beneath them, their versions, the queue of the fill, and what is deleted.
 * @module tests/services/store/document-store.test
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Block, ParsedDocument, ParsedSection } from '../../../src/domain/model.js';
import type { ListedEntry } from '../../../src/services/sources/source-adapter.js';
import { CatalogStore } from '../../../src/services/store/catalog-store.js';
import type { Database } from '../../../src/services/store/database.js';
import {
  type DocumentScope,
  DocumentStore,
  documentHash,
  type StoredDocument,
} from '../../../src/services/store/document-store.js';
import { listed, watchLog } from '../index/fill-world.js';
import { checkIndexes, everything, openFile, rowsWith, rowsWritten } from './store-file.js';

const READ_AT = '2026-12-24T12:00:00.000Z';
const HOUR = 3_600_000;
const NOW = Date.parse(READ_AT);

let database: Database;
let store: DocumentStore;
beforeEach(async () => {
  database = await openFile();
  store = new DocumentStore(database);
});

/** Makes these the entries of the catalog, numbered from 1 in this order when they are new. */
async function list(...entries: ListedEntry[]): Promise<void> {
  const catalog = new CatalogStore(database, () => ({ keys: [], tier: 1, urls: [] }));
  const prepared = await catalog.prepareList({
    state: 'loaded',
    stamp: { readAt: READ_AT },
    entries,
  });
  await database.write(() => catalog.replaceList({ id: 'all', bodies: [] }, prepared));
}

const paragraph = (text: string): Block => ({ kind: 'paragraph', text });
const section = (id: string, text: string, more: Partial<ParsedSection> = {}): ParsedSection => ({
  id,
  number: id,
  heading: `Part ${id}`,
  informative: false,
  level: 1,
  role: 'body',
  url: `https://example.org/doc#${id}`,
  blocks: text.split('|').map(paragraph),
  ...more,
});
const textOf = (sections: ParsedSection[], more: Partial<ParsedDocument> = {}): ParsedDocument => ({
  entryId: 'RFC1',
  isLatest: true,
  partial: false,
  sections,
  stamp: { readAt: READ_AT },
  version: '2026-01',
  ...more,
});

/** Stores a text, and checks that the index still holds what the table does. */
async function put(
  document: ParsedDocument,
  scope: DocumentScope = 'index',
  parser = 1,
): Promise<StoredDocument> {
  const stored = await database.write(() => store.put(document, { scope, parser }));
  checkIndexes(database);
  if (!stored) throw new Error(`${document.entryId} is not in the catalog.`);
  return stored;
}

/** Row numbers of a document's sections, by id, in the document's order. */
const rowsOf = (document: number) =>
  database.read(() =>
    database
      .prepare('SELECT id, rowid FROM sections WHERE document = ? ORDER BY position')
      .all(document)
      .map((row) => [row.id, row.rowid]),
  );
const found = (word: string) => rowsWith(database, 'sections_fts', word);
const count = (table: 'documents' | 'sections' | 'section_document') =>
  everything(database)[table]?.length;

/** Every field a block can have. */
const fullBlock: Required<Block> = {
  algorithm: true,
  anchor: 'step-1',
  defines: [{ term: 'nonce', id: 'dfn-nonce' }, { term: 'n-once' }],
  depth: 2,
  headerRows: 0,
  ids: ['p-1', 'p-2'],
  informative: false,
  keywords: ['MUST NOT', 'may'],
  kind: 'list_item',
  label: 'counter-example',
  language: 'abnf',
  marker: '(iii)',
  mergedCells: [{ row: 1, column: 1, rows: 2, columns: 1 }],
  page: 12,
  requirements: [{ id: 'MQTT-3.1.0-2', text: 'It MUST be 1.' }],
  terms: ['a', ''],
  text: 'A client \u{1F600} MUST NOT\u00a0send “it” twice.',
};
/** Every field a section can have. */
const fullSection: Required<ParsedSection> = {
  anchor: 'section-3.1',
  blocks: [
    paragraph(''),
    fullBlock,
    { kind: 'code', text: '\n\nA line,\r\n\r\n  and another\n\n' },
    { kind: 'table', text: 'a\tb\n\tc', headerRows: 1 },
    paragraph(''),
    { kind: 'definition', text: 'nonce\nA number used once.', terms: ['nonce'] },
    { kind: 'note', text: '\u{1F468}\u200d\u{1F469}' },
    paragraph(''),
  ],
  conformanceLevel: 'AA',
  heading: '3.1 is its number, and  “this” its heading \u{1F600}',
  id: '3.1',
  ids: ['s31', 'old-anchor'],
  informative: true,
  level: 2,
  number: '3.1',
  parent: '3',
  profiles: ['A', 'AA'],
  replacedBy: [{ document: 'RFC2', section: '4' }],
  role: 'body',
  terminology: true,
  url: 'https://example.org/doc#section-3.1',
  withdrawn: true,
};
const { number: _number, ...unnumbered } = fullSection;
/** Every field a document can have, over sections that are searched and sections that aren't. */
const full: Required<ParsedDocument> = {
  convention: {
    caseRule: 'upper',
    quote: 'The key words “MUST” …',
    words: ['MUST'],
    url: 'https://example.org/#kw',
  },
  copyright: '© 2026 Example',
  entryId: 'RFC1',
  isLatest: true,
  lacksChapters: 'too_large',
  legal: 'All rights\nreserved.',
  licence: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
  partial: true,
  sections: [
    { ...unnumbered, id: 'front', role: 'front', heading: '' },
    section('3', '', { blocks: [] }),
    fullSection,
    { ...unnumbered, id: 'bare', role: 'changes' },
    { ...fullSection, id: 'refs', role: 'references' },
    section('4', 'The end.', { heading: '' }),
  ],
  stamp: { readAt: READ_AT, etag: '"1"', lastModified: 'Thu, 24 Dec 2026 11:00:00 GMT' },
  statusText: 'W3C Recommendation 24 December 2026',
  status: 'Recommendation',
  version: '2026-12-24',
};

describe('a document', () => {
  beforeEach(() =>
    list(listed('ietf', 'RFC1', { title: 'On Nonces', aliases: ['The Nonce RFC'] })),
  );

  it('comes back as it was parsed, with every field that it, a section, and a block can have', async () => {
    const stored = await put(full, 'index', 7);
    expect(stored).toStrictEqual({
      rowid: 1,
      attempts: 0,
      entry: 1,
      hash: documentHash(full),
      lacksChapters: 'too_large',
      latest: true,
      parser: 7,
      partial: true,
      scope: 'index',
      stamp: full.stamp,
      state: 'stored',
      status: 'Recommendation',
      usedAt: READ_AT,
      version: '2026-12-24',
    });
    const loaded = store.load(1);
    expect(loaded).toStrictEqual(full);
    expect(loaded && documentHash(loaded)).toBe(stored.hash);

    const least = textOf([section('1', 'Text.')]);
    expect(store.load((await put(least)).rowid)).toStrictEqual(least);
    expect(store.load(2)).toBeUndefined();
  });

  // Cut from a pair, as the text of a PDF can be. UTF-8, which the file and every answer are in, has no form for it.
  describe('with half of a surrogate pair', () => {
    const half = 'half \ud83d a pair';
    const broken = textOf([
      section('1', '', { heading: half, blocks: [paragraph(half), paragraph('next')] }),
      section('2', '', {
        role: 'front',
        heading: half,
        blocks: [paragraph(half), paragraph('next')],
      }),
    ]);

    it('keeps the text around it', async () => {
      const { rowid } = await put(broken);
      const sections = store.load(rowid)?.sections ?? [];
      const read = sections.map(({ blocks, heading }) =>
        [heading, ...blocks.map(({ text }) => text)].map((text) => text.toWellFormed()),
      );
      const kept = ['half \ufffd a pair', 'half \ufffd a pair', 'next'];
      expect(read).toEqual([kept, kept]);
    });

    // One text has one hash, whether it was just parsed or comes out of the store: a cursor holds it.
    it('has the hash it had before it was stored', async () => {
      const { hash, rowid } = await put(broken);
      const loaded = store.load(rowid);
      expect(loaded && documentHash(loaded)).toBe(hash);
    });
  });

  it('has another hash when anything a reader sees differs, and the same one otherwise', () => {
    const base = textOf([section('1', 'One|Two'), section('2', 'Three')]);
    const [one, two] = [section('1', 'One|Two'), section('2', 'Three')];
    const others = [
      textOf([two, one]),
      textOf([one]),
      textOf([section('1', 'One\n\nTwo'), two]),
      textOf([{ ...one, heading: 'Other' }, two]),
      textOf([{ ...one, informative: true }, two]),
      textOf([one, two], { statusText: 'Draft' }),
      textOf([one, two], { partial: true }),
      textOf([{ ...one, role: 'front' }, two]),
    ].map(documentHash);
    expect(new Set([documentHash(base), ...others]).size).toBe(9);
    const { url, role, ...rest } = one;
    const same = textOf([{ url, role, ...rest }, two], {
      stamp: { readAt: '2027-01-01T00:00:00.000Z', etag: '"2"' },
      isLatest: false,
    });
    expect(documentHash(same)).toBe(documentHash(base));
  });

  it('gives sections in the order asked for, each with the headings above it', async () => {
    const { rowid } = await put(
      textOf([
        section('1', 'a', { heading: 'Over\n  two lines' }),
        section('1.1', 'b', { parent: '1' }),
        section('1.1.1', 'c', { parent: '1.1' }),
        section('1.2', 'd', { parent: '1', number: undefined as never }),
        section('5.1', 'e', { parent: '5' }),
      ]),
    );
    const all = store.sections([4, 99, 3, 1, 5]);
    expect(all.map((one) => [one.rowid, one.section.id, one.path])).toEqual([
      [4, '1.2', ['1 Over two lines']],
      [3, '1.1.1', ['1 Over two lines', '1.1 Part 1.1']],
      [1, '1', []],
      [5, '5.1', []],
    ]);
    expect(all.map(({ document }) => document)).toEqual([rowid, rowid, rowid, rowid]);
    expect(all[2]?.section).toEqual(section('1', 'a', { heading: 'Over\n  two lines' }));
  });

  it('gives its notices without the rest of the text', async () => {
    const notice = section('N', 'Copyright', { role: 'boilerplate' });
    const { rowid } = await put({ ...full, sections: [...full.sections, notice] });
    expect(store.notices(rowid)).toMatchObject({
      copyright: full.copyright,
      licence: full.licence,
      sections: [notice],
    });
  });

  it('is stored only for an entry of the catalog, by any case of its id', async () => {
    const before = everything(database);
    const write = (entryId: string) =>
      database.write(() =>
        store.put(textOf([section('1', 'a')], { entryId }), { scope: 'named', parser: 1 }),
      );
    expect(await write('RFC2')).toBeUndefined();
    expect(everything(database)).toEqual(before);
    const { rowid } = (await write('rfc1')) ?? {};
    expect(store.load(rowid ?? 0)?.entryId).toBe('RFC1');
  });

  it('that can’t be stored leaves the one before it as it was', async () => {
    await put(textOf([section('1', 'before'), section('2', 'gone')]));
    const before = everything(database);
    const twice = textOf([section('1', 'after'), section('3', 'one'), section('3', 'two')]);
    await expect(put(twice)).rejects.toThrow(/UNIQUE/);
    expect(everything(database)).toEqual(before);
    checkIndexes(database);
    expect([found('before'), found('after')]).toEqual([[1], []]);
  });
});

describe('the index', () => {
  beforeEach(() =>
    list(listed('ietf', 'RFC1', { title: 'On Nonces', aliases: ['The Nonce RFC'] })),
  );

  it('follows a text that changes, shrinks, grows, and goes', async () => {
    const { rowid } = await put(
      textOf([section('1', 'alpha|beta'), section('2', 'gamma'), section('3', 'delta')]),
    );
    expect(rowsOf(rowid)).toEqual([
      ['1', 1],
      ['2', 2],
      ['3', 3],
    ]);
    expect([found('beta'), found('gamma'), found('2')]).toEqual([[1], [2], [2]]);

    // A word goes, one comes, and the order turns.
    await put(
      textOf([section('3', 'delta'), section('1', 'alpha|epsilon'), section('2', 'gamma')]),
    );
    expect(rowsOf(rowid)).toEqual([
      ['3', 3],
      ['1', 1],
      ['2', 2],
    ]);
    expect([found('beta'), found('epsilon'), found('alpha')]).toEqual([[], [1], [1]]);
    expect(store.load(rowid)?.sections.map(({ id }) => id)).toEqual(['3', '1', '2']);

    // The last row number is free again, and must not be given to another section.
    await put(textOf([section('1', 'alpha')]));
    expect(rowsOf(rowid)).toEqual([['1', 1]]);
    expect([found('delta'), found('gamma'), found('epsilon')]).toEqual([[], [], []]);
    expect(count('section_document')).toBe(1);

    await put(textOf([section('0', 'zeta'), section('1', 'alpha'), section('3', 'delta')]));
    expect(rowsOf(rowid)).toEqual([
      ['0', 4],
      ['1', 1],
      ['3', 5],
    ]);
    expect(store.sections([2, 3])).toEqual([]);
    expect(everything(database).section_document).toEqual([
      { section: 1, document: rowid },
      { section: 4, document: rowid },
      { section: 5, document: rowid },
    ]);

    await database.write(() => store.remove(rowid));
    checkIndexes(database);
    expect(found('alpha')).toEqual([]);
    expect([count('documents'), count('sections'), count('section_document')]).toEqual([0, 0, 0]);
    // Neither the document's number nor a section's comes back.
    const again = await put(textOf([section('1', 'alpha')]));
    expect(again.rowid).toBe(rowid + 1);
    expect(rowsOf(again.rowid)).toEqual([['1', 6]]);
  });

  it('writes one section when one of many has changed', async () => {
    const sections = Array.from({ length: 200 }, (_, i) => section(`${i + 1}`, `Text ${i + 1}.`));
    await put(textOf(sections));
    const again = (next: ParsedSection[]) =>
      rowsWritten(database, () =>
        database.write(() => store.put(textOf(next), { scope: 'index', parser: 1 })),
      );
    const written = await again(sections);
    // Its own row, and the counts of row numbers given out.
    expect(written).toBeLessThanOrEqual(3);
    expect(await again(sections.with(90, section('91', 'New.')))).toBeLessThan(written + 20);
    expect(found('New')).toEqual([91]);
  });

  it('holds the words of the text and its changes alone, and lets go of a section that is no longer either', async () => {
    const roles = ['body', 'changes', 'front', 'toc', 'references', 'boilerplate'] as const;
    const ofRole = (role: ParsedSection['role']) => section(role, `word ${role}`, { role });
    await put(textOf(roles.map(ofRole)));
    expect(found('word')).toEqual([1, 2]);
    expect(count('sections')).toBe(6);
    await put(textOf(roles.map((role) => ({ ...ofRole(role), role: 'toc' }))));
    expect(found('word')).toEqual([]);
    await put(textOf(roles.map((role) => ({ ...ofRole(role), role: 'body' }))));
    expect(found('word')).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('finds a section by the names and title of its document and the headings above it', async () => {
    const text = textOf([
      section('1', 'a', { heading: 'Validation', role: 'front' }),
      section('1.1', 'b', { parent: '1' }),
    ]);
    await put(text);
    const words = ['The Nonce RFC', 'On Nonces', 'RFC1', 'Validation'];
    expect(words.map(found)).toEqual([[2], [2], [2], [2]]);
    await list(listed('ietf', 'RFC1', { title: 'On Tokens' }));
    await put(text);
    expect(words.map(found)).toEqual([[], [], [2], [2]]);
    expect(found('tokens')).toEqual([2]);
  });
});

describe('versions', () => {
  beforeEach(() => list(listed('w3c', 'RFC1'), listed('w3c', 'RFC2')));
  const old = textOf([section('1', 'old')], { version: '2025-01' });
  const next = textOf([section('1', 'new'), section('2', 'more')], { version: '2026-01' });
  const versionsOf = () =>
    everything(database).documents?.map((row) => {
      const { rowid, version, latest, scope } = row as Record<string, unknown>;
      return { rowid, version, latest, scope };
    });

  it('of the latest text take the place of one another', async () => {
    const first = await put(old);
    const second = await put(next);
    expect(second).toMatchObject({ rowid: first.rowid, version: '2026-01', latest: true });
    expect(store.find(1)).toEqual(second);
    expect(store.find(1, '2025-01')).toBeUndefined();
    expect(store.find(2)).toBeUndefined();
    expect(rowsOf(first.rowid)).toEqual([
      ['1', 1],
      ['2', 2],
    ]);
  });

  it('that a call named stand beside the latest', async () => {
    const latest = await put(next);
    const named = await put({ ...old, isLatest: false }, 'named');
    expect(named).toMatchObject({ rowid: 2, latest: false, scope: 'named' });
    expect(store.find(1)).toEqual(latest);
    expect(store.find(1, '2025-01')).toEqual(named);
    expect([...store.byRowids([2, 1, 9]).values()]).toEqual([named, latest]);
    expect(store.load(2)).toStrictEqual({ ...old, isLatest: false });
    // One that turns out to be the latest stays that, and stays in the index.
    expect(await put({ ...next, isLatest: false }, 'named')).toEqual(latest);
    expect(versionsOf()).toEqual([
      { rowid: 1, version: '2026-01', latest: 1, scope: 'index' },
      { rowid: 2, version: '2025-01', latest: 0, scope: 'named' },
    ]);
  });

  it('that were named and become the latest leave one text', async () => {
    const latest = await put(old);
    await put({ ...next, isLatest: false }, 'named');
    expect(found('new')).toEqual([2]);
    const moved = await put(next);
    expect(moved).toMatchObject({ rowid: latest.rowid, latest: true, scope: 'index' });
    expect(versionsOf()).toEqual([{ rowid: 1, version: '2026-01', latest: 1, scope: 'index' }]);
    expect(found('new')).toEqual([1]);
    expect(found('old')).toEqual([]);
    expect(store.load(1)).toStrictEqual(next);
  });

  it('that were named become the latest where nothing else was stored', async () => {
    const named = await put({ ...next, isLatest: false }, 'named');
    expect(await put(next)).toMatchObject({ rowid: named.rowid, latest: true, scope: 'index' });
    expect(count('documents')).toBe(1);
  });

  it('are found by the start of a commit, when it can mean one alone', async () => {
    const commit = (id: string) => put({ ...old, isLatest: false, version: id }, 'named');
    const [a, b] = ['0123456789abcdef0123456789abcdef01234567', `0123456${'f'.repeat(33)}`];
    await commit(a);
    await commit(b);
    const versionBy = (version: string) => store.find(1, version)?.version;
    expect([a, a.slice(0, 39), '01234567', '0123456F'].map(versionBy)).toEqual([a, a, a, b]);
    // One start fits two, and one is too short to be a commit.
    await commit(`9${'0'.repeat(39)}`);
    expect(['0123456', '900000'].map(versionBy)).toEqual([undefined, undefined]);
    expect(store.find(2, '01234567')).toBeUndefined();
  });

  describe('of which some pages were read', () => {
    const pages = { ...next, partial: true, sections: [section('2', 'page')] };

    it('are not stored over the whole text of the same version', async () => {
      const whole = await put(next);
      const before = everything(database);
      expect(await put(pages)).toEqual(whole);
      expect(everything(database)).toEqual(before);
      const named = await put({ ...old, isLatest: false }, 'named');
      expect(await put({ ...pages, version: '2025-01', isLatest: false }, 'named')).toEqual(named);
    });

    // The version whose whole text a call once named is the latest now, and that text is not to be lost for the pages.
    it('are not stored over the whole text of the same version that a call named', async () => {
      await put(old);
      await put({ ...next, isLatest: false }, 'named');
      await put(pages);
      expect(store.find(1, '2026-01')).toMatchObject({ partial: false });
    });

    it('are stored over another version, over other pages, and give way to the whole', async () => {
      await put(old);
      expect(await put(pages)).toMatchObject({ rowid: 1, partial: true, version: '2026-01' });
      expect([found('old'), found('page')]).toEqual([[], [2]]);
      await put({ ...pages, sections: [section('1', 'new')] });
      expect([found('page'), found('new')]).toEqual([[], [3]]);
      expect(await put(next)).toMatchObject({ partial: false });
    });

    it('leave a document in the queue that was there, with its failures', async () => {
      await database.write(() => store.enqueue([{ entry: 1, priority: 2 }]));
      await database.write(() => store.fail(1, 'No answer.', NOW));
      expect(await put(pages)).toMatchObject({
        state: 'pending',
        priority: 2,
        attempts: 1,
        nextTryAt: NOW + HOUR,
      });
      const whole = await put(next);
      expect(whole).toMatchObject({ state: 'stored', attempts: 0 });
      expect(Object.keys(whole)).not.toContain('priority');
      expect(Object.keys(whole)).not.toContain('nextTryAt');
      expect(await put(pages)).toEqual(whole);
    });
  });
});

describe('the queue', () => {
  const entries = [
    listed('w3c', 'w3c-old', { published: '2020-01-01' }),
    listed('ietf', 'RFC1', { published: '1999-06' }),
    listed('ietf', 'RFC2', { published: '2022-06' }),
    listed('ietf', 'RFC3', { published: '2022-06' }),
    listed('w3c', 'w3c-new', { published: '2026-01-01' }),
    listed('ecma', 'ECMA-262'),
  ];
  beforeEach(() => list(...entries));
  const enqueue = (...items: [entry: number, priority: number][]) =>
    database.write(() => store.enqueue(items.map(([entry, priority]) => ({ entry, priority }))));
  /** A failure of the source's second parser. What `put()` stores is of the first. */
  const fail = (rowid: number, now = NOW, why = 'No text.') =>
    database.write(() => store.fail(rowid, why, now, 2));
  const next = (limit = 10, now = NOW) => store.wanted(now, limit).map(({ entry }) => entry);

  it('gives those that a search wanted', async () => {
    await enqueue([1, 2], [2, 2], [3, 0], [6, 0], [4, 0], [5, 2]);
    expect(next()).toEqual([3, 6, 4]);
    expect(next(2)).toEqual([3, 6]);
    expect(store.wanted(NOW, 1)).toStrictEqual([
      {
        rowid: 3,
        attempts: 0,
        entry: 3,
        latest: true,
        partial: false,
        priority: 0,
        scope: 'index',
        state: 'pending',
        version: '',
      },
    ]);
    // Asked for again, a document has the new place and no second row.
    await enqueue([1, 0]);
    expect(next()).toEqual([1, 3, 6, 4]);
    expect(count('documents')).toBe(6);
    expect(store.waiting()).toEqual(
      new Map([
        ['w3c', 2],
        ['ietf', 3],
        ['ecma', 1],
      ]),
    );
  });

  it('holds a text that is to be read again, which stays in use', async () => {
    const text = textOf([section('1', 'alpha')]);
    const { rowid, hash } = await put(text);
    await enqueue([2, 0]);
    expect(store.find(2)).toMatchObject({ rowid, hash, state: 'pending', priority: 0 });
    expect(store.load(rowid)).toStrictEqual(text);
    expect(next()).toEqual([2]);
    const stamp = { readAt: '2026-12-25T00:00:00.000Z', etag: '"2"' };
    await fail(rowid);
    // The text is still the first parser's.
    expect(store.find(2)).toMatchObject({ failedParser: 2, parser: 1 });
    await database.write(() => store.confirm(rowid, stamp));
    expect(store.find(2)).toStrictEqual({
      rowid,
      attempts: 0,
      entry: 2,
      hash,
      latest: true,
      parser: 1,
      partial: false,
      scope: 'index',
      stamp,
      state: 'stored',
      usedAt: READ_AT,
      version: '2026-01',
    });
    expect(next()).toEqual([]);
    expect(store.load(rowid)).toStrictEqual({ ...text, stamp });
  });

  it('tries a document again after an hour, a day, and a week, and then no more', async () => {
    await enqueue([2, 0]);
    const DAY = 24 * HOUR;
    let now = NOW;
    for (const [i, wait] of [HOUR, DAY, 7 * DAY].entries()) {
      await fail(1, now, `Try ${i + 1}`);
      expect(store.find(2)).toMatchObject({
        attempts: i + 1,
        error: `Try ${i + 1}`,
        nextTryAt: now + wait,
        priority: 0,
        state: 'pending',
      });
      expect([next(10, now + wait - 1), next(10, now + wait)]).toEqual([[], [2]]);
      now += wait;
    }
    await fail(1, now, 'Try 4');
    const givenUp = store.find(2);
    expect(givenUp).toMatchObject({
      attempts: 4,
      error: 'Try 4',
      failedParser: 2,
      state: 'unreadable',
    });
    expect(givenUp?.nextTryAt).toBeUndefined();
    expect(next(10, now + 365 * DAY)).toEqual([]);

    // Its list entry has changed: it starts anew.
    await enqueue([2, 3]);
    expect(store.find(2)).toStrictEqual({
      rowid: 1,
      attempts: 0,
      entry: 2,
      latest: true,
      partial: false,
      priority: 3,
      scope: 'index',
      state: 'pending',
      version: '',
    });
    // A row that has gone meanwhile is no failure of the fill's.
    await fail(99);
    expect(count('documents')).toBe(1);
  });

  it('leaves a document out that has no text to read, and says why', async () => {
    const at = '2026-12-24T13:00:00.000Z';
    const mark = (entry: number, scope: DocumentScope) =>
      database.write(() => store.markUnreadable(entry, { why: 'too_large', scope, at, parser: 3 }));
    await mark(1, 'named');
    expect(store.find(1)).toStrictEqual({
      rowid: 1,
      attempts: 0,
      entry: 1,
      error: 'too_large',
      failedParser: 3,
      latest: true,
      partial: false,
      scope: 'named',
      state: 'unreadable',
      usedAt: at,
      version: '',
    });
    await enqueue([2, 0]);
    await fail(2);
    await mark(2, 'index');
    expect(store.find(2)).toMatchObject({
      rowid: 2,
      state: 'unreadable',
      error: 'too_large',
      failedParser: 3,
    });
    expect(store.find(2)).not.toHaveProperty('nextTryAt');
    expect(store.find(2)).not.toHaveProperty('priority');
    expect(next(10, NOW + 30 * 24 * HOUR)).toEqual([]);
    // The text that was there before can still be read, and the next one takes the mark away.
    await put(textOf([section('1', 'alpha')]));
    await mark(2, 'index');
    expect(store.load(2)?.sections).toHaveLength(1);
    const stored = await put(textOf([section('1', 'beta')]));
    expect(stored).toMatchObject({ rowid: 2, state: 'stored', parser: 1 });
    expect([stored.error, stored.failedParser]).toEqual([undefined, undefined]);
  });

  it('is counted for each publisher, with what is stored and what is given up on', async () => {
    await list(...entries, listed('ietf', 'draft-a', { indexable: false }), listed('nist', 'SP1'));
    const text = (entryId: string, more: Partial<ParsedDocument> = {}) =>
      textOf([section('1', 'alpha')], { entryId, ...more });
    await put(text('RFC1'));
    await put(text('RFC2', { partial: true }));
    await put(text('draft-a'), 'named');
    await put(text('w3c-old', { isLatest: false }), 'named');
    await enqueue([2, 1], [6, 1]);
    const unreadable = { why: 'no_text', scope: 'index', at: READ_AT, parser: 1 } as const;
    await database.write(() => {
      // One has a text from before, and still counts as indexed.
      for (const entry of [2, 4, 6]) store.markUnreadable(entry, unreadable);
    });
    const byBody = (rows: readonly { body: string }[]) =>
      [...rows].sort((a, b) => (a.body < b.body ? -1 : 1));
    expect(byBody(store.coverage())).toEqual([
      { body: 'ecma', documents: 1, indexed: 0, unreadable: 1 },
      { body: 'ietf', documents: 3, indexed: 1, unreadable: 1 },
      { body: 'nist', documents: 1, indexed: 0, unreadable: 0 },
      { body: 'w3c', documents: 2, indexed: 0, unreadable: 0 },
    ]);
    const plan = store.indexed();
    expect(plan.map(({ id }) => id).sort()).toEqual(
      ['ECMA-262', 'RFC1', 'RFC2', 'RFC3', 'SP1', 'w3c-new', 'w3c-old'].sort(),
    );
    expect(plan.find(({ id }) => id === 'RFC2')).toStrictEqual({
      body: 'ietf',
      document: store.find(3),
      entry: 3,
      id: 'RFC2',
      list: 'all',
      published: '2022-06',
      status: entries[2]?.status,
    });
    // A version that a call named isn't the text that the index should have.
    expect(plan.find(({ id }) => id === 'w3c-old')).not.toHaveProperty('document');
  });
});

describe('what is deleted', () => {
  const at = (day: string) => `2026-${day}T12:00:00.000Z`;
  /** 30 days before the first of December. */
  const SINCE = at('11-01');
  const text = (entryId: string, readAt: string, more: Partial<ParsedDocument> = {}) =>
    textOf([section('1', 'alpha')], { entryId, stamp: { readAt }, ...more });

  it('is a text that a call named and none has used for 30 days', async () => {
    await list(listed('ietf', 'RFC1'), listed('ietf', 'draft-a', { indexable: false }));
    const unused = await put(text('RFC1', at('10-31'), { version: '1', isLatest: false }), 'named');
    const onTheDay = await put(text('RFC1', SINCE, { version: '2', isLatest: false }), 'named');
    const used = await put(text('RFC1', at('01-01'), { version: '3', isLatest: false }), 'named');
    const indexed = await put(text('RFC1', at('01-01'), { version: '4' }));
    await database.write(() => store.markUsed([used.rowid, 99], at('11-20')));
    expect(store.find(1, '3')?.usedAt).toBe(at('11-20'));
    expect(store.expired(SINCE)).toEqual([unused.rowid]);
    expect(store.expired(at('11-02'))).toEqual([unused.rowid, onTheDay.rowid]);

    // Reading it again is no use of it: the call that wanted it notes that itself.
    await put(text('RFC1', at('11-30'), { version: '1', isLatest: false }), 'named');
    expect(store.find(1, '1')?.usedAt).toBe(at('10-31'));
    expect(indexed.rowid).toBe(4);
  });

  it('is a text of the index once its entry has left the catalog or the index', async () => {
    const [stays, leaves, goes] = ['RFC1', 'RFC2', 'RFC3'].map((id) => listed('ietf', id));
    if (!stays || !leaves || !goes) throw new Error('Three entries are needed.');
    await list(stays, leaves, goes);
    for (const id of ['RFC1', 'RFC2', 'RFC3']) await put(text(id, at('01-01')));
    await database.write(() => store.enqueue([{ entry: 1, priority: 1 }]));
    expect(store.expired(SINCE)).toEqual([]);
    await list(stays, { ...leaves, indexable: false });
    expect(store.expired(SINCE)).toEqual([2, 3]);
    await database.write(() => store.markUsed([2], at('12-01')));
    expect(store.expired(SINCE)).toEqual([3]);
    expect(store.load(3)).toBeUndefined();
  });

  describe('once the database has reached its size', () => {
    /** Four texts that calls named and one of the index, the second of them used last. */
    async function fourNamed() {
      await list(listed('ietf', 'RFC1'));
      const rowids: number[] = [];
      for (const version of ['1', '2', '3', '4']) {
        const named = text('RFC1', at(`11-0${version}`), { version, isLatest: false });
        rowids.push((await put(named, 'named')).rowid);
      }
      await put(text('RFC1', at('01-01'), { version: '9' }));
      await database.write(() => store.markUsed([rowids[1] ?? 0], at('11-20')));
    }
    /** The size as if each stored text took this much. */
    const eachTakes = (bytes: number) =>
      vi.spyOn(database, 'usedBytes').mockImplementation(() => {
        const row = database.prepare('SELECT count(hash) AS n FROM documents').get();
        return Number(row?.n) * bytes;
      });
    const versions = () =>
      ['1', '2', '3', '4', '5', '9'].filter((version) => store.find(1, version) !== undefined);
    const fifth = text('RFC1', at('01-02'), { version: '5', isLatest: false });

    it('is what calls named, the longest unused first, and neither the index nor the new text', async () => {
      await fourNamed();
      eachTakes(1_000_000_000);
      await put(fifth, 'named');
      expect(versions()).toEqual(['2', '4', '5', '9']);
      eachTakes(5_000_000_000);
      await put(fifth, 'named');
      expect(versions()).toEqual(['5', '9']);
      checkIndexes(database);
    });

    it('is nothing before that', async () => {
      await fourNamed();
      eachTakes(600_000_000);
      await put(fifth, 'named');
      expect(versions()).toEqual(['1', '2', '3', '4', '5', '9']);
    });

    it('is any text of a database in memory, and much sooner', async () => {
      await fourNamed();
      Object.defineProperty(database, 'problem', { value: 'store_failed' });
      eachTakes(200_000_000);
      await put(fifth, 'named');
      expect(versions()).toEqual(['2', '5']);
    });
  });

  it('goes with the definitions that were taken from it, and leaves those of a list', async () => {
    await list(listed('ietf', 'RFC1'), listed('ietf', 'RFC2'));
    const latest = await put(text('RFC1', at('01-01'), { version: '2' }));
    const named = await put(text('RFC1', at('01-01'), { version: '1', isLatest: false }), 'named');
    const define = database.prepare(
      "INSERT INTO definitions (key, term, entry, basis, url, origin) VALUES ('nonce', 'nonce', ?, 'marked', 'https://example.org/', ?)",
    );
    await database.write(() => {
      define.run(1, 'document');
      define.run(1, 'webref/ed/fetch');
      define.run(2, 'document');
    });
    const left = () =>
      everything(database).definitions?.map((row) => {
        const { entry, origin } = row as Record<string, unknown>;
        return [entry, origin];
      });
    // They come from the latest text, not from this one.
    await database.write(() => store.remove(named.rowid));
    expect(left()).toHaveLength(3);
    await database.write(() => store.remove(latest.rowid));
    expect(left()).toEqual([
      [1, 'webref/ed/fetch'],
      [2, 'document'],
    ]);
  });
});

describe('forward compatibility and unreadable rows', () => {
  beforeEach(() => list(listed('ietf', 'RFC1', { title: 'On Nonces' })));

  it('ignores and strips unknown future JSON keys in every DocumentStore schema', async () => {
    const notice = section('N', 'Notice text.', { role: 'boilerplate' });
    const withNotice: Required<ParsedDocument> = {
      ...full,
      partial: false,
      sections: [...full.sections, notice],
    };
    const stored = await put(withNotice, 'index', 7);
    await database.write(() => {
      const docRow = database
        .prepare('SELECT json FROM documents WHERE rowid = ?')
        .get(stored.rowid);
      const docObj = JSON.parse(String(docRow?.json)) as Record<string, unknown>;
      docObj.futureDocumentField = 123;
      (docObj.convention as Record<string, unknown>).futureConventionField = true;
      (docObj.licence as Record<string, unknown>).futureLicenceField = 'extra';
      database
        .prepare('UPDATE documents SET json = ? WHERE rowid = ?')
        .run(JSON.stringify(docObj), stored.rowid);

      const secRow = database
        .prepare("SELECT rowid, json FROM sections WHERE document = ? AND id = '3.1'")
        .get(stored.rowid);
      const secObj = JSON.parse(String(secRow?.json)) as {
        blocks: [string, number, Record<string, unknown>?][];
        replacedBy: Record<string, unknown>[];
        [k: string]: unknown;
      };
      secObj.futureSectionField = 'x';
      secObj.replacedBy[0] = { ...secObj.replacedBy[0], futureReplacedByField: 1 };
      const blk = secObj.blocks[1]?.[2] as {
        defines: Record<string, unknown>[];
        mergedCells: Record<string, unknown>[];
        requirements: Record<string, unknown>[];
        [k: string]: unknown;
      };
      blk.futureBlockField = 1;
      blk.defines[0] = { ...blk.defines[0], futureDefineField: 'y' };
      blk.mergedCells[0] = { ...blk.mergedCells[0], futureCellField: 'z' };
      blk.requirements[0] = { ...blk.requirements[0], futureRequirementField: true };
      database
        .prepare('UPDATE sections SET json = ? WHERE rowid = ?')
        .run(JSON.stringify(secObj), Number(secRow?.rowid));
    });

    const log = watchLog();
    expect(store.find(1)).toStrictEqual(stored);
    expect(store.byRowids([stored.rowid]).get(stored.rowid)).toStrictEqual(stored);
    expect(store.load(stored.rowid)).toStrictEqual(withNotice);
    expect(store.notices(stored.rowid)).toMatchObject({
      convention: withNotice.convention,
      licence: withNotice.licence,
      sections: [notice],
    });
    const secRowid = Number(
      database.read(
        () =>
          database
            .prepare("SELECT rowid FROM sections WHERE document = ? AND id = '3.1'")
            .get(stored.rowid)?.rowid,
      ),
    );
    expect(store.sections([secRowid])[0]?.section).toStrictEqual(fullSection);
    expect(store.coverage()).toEqual([{ body: 'ietf', documents: 1, indexed: 1, unreadable: 0 }]);
    expect(store.indexed()[0]?.document).toStrictEqual(stored);
    expect(log).toEqual([]);
  });

  it.each<[string, string]>([
    ['incompatible partial type', '{"partial":"yes"}'],
    ['unknown lacksChapters enum', '{"partial":false,"lacksChapters":"future_why"}'],
    ['malformed JSON', '{bad'],
    ['non-object JSON', '[]'],
  ])('degrades cleanly and repairs in place when documents.json has %s', async (_, badJson) => {
    const original = textOf([section('1', 'Alpha.'), section('2', 'Beta.')]);
    const stored = await put(original);
    await database.write(() =>
      database.prepare('UPDATE documents SET json = ? WHERE rowid = ?').run(badJson, stored.rowid),
    );

    const log = watchLog();
    expect(store.find(1)).toBeUndefined();
    expect(store.byRowids([stored.rowid]).size).toBe(0);
    expect(store.load(stored.rowid)).toBeUndefined();
    expect(store.notices(stored.rowid)).toBeUndefined();
    expect(store.coverage()).toEqual([{ body: 'ietf', documents: 1, indexed: 0, unreadable: 0 }]);
    expect(store.indexed()).toEqual([expect.objectContaining({ entry: 1, id: 'RFC1' })]);
    expect(store.indexed()[0]).not.toHaveProperty('document');
    expect(log.some((line) => line.startsWith('warning: '))).toBe(true);

    // Enqueueing clears the unreadable payload so fill can pick it up.
    await database.write(() => store.enqueue([{ entry: 1, priority: 0 }]));
    expect(store.find(1)).toMatchObject({ rowid: stored.rowid, state: 'pending', priority: 0 });
    expect(store.wanted(NOW, 10).map(({ rowid }) => rowid)).toEqual([stored.rowid]);

    // Putting fresh text overwrites the unreadable row in place without UNIQUE errors.
    await database.write(() =>
      database.prepare('UPDATE documents SET json = ? WHERE rowid = ?').run(badJson, stored.rowid),
    );
    const repaired = await put(original);
    expect(repaired.rowid).toBe(stored.rowid);
    expect(store.load(repaired.rowid)).toStrictEqual(original);
  });

  it('returns undefined from load() and skips unreadable sections without crashing notices()', async () => {
    const notice = section('N', 'Notice.', { role: 'boilerplate' });
    const doc = textOf([section('1', 'First.'), section('2', 'Second.'), notice]);
    const stored = await put(doc);

    for (const [label, mutate] of [
      [
        'unknown role enum',
        () => {
          const row = database
            .prepare("SELECT rowid, json FROM sections WHERE document = ? AND id = '1'")
            .get(stored.rowid);
          const obj = JSON.parse(String(row?.json)) as Record<string, unknown>;
          obj.role = 'future_role';
          database
            .prepare('UPDATE sections SET json = ? WHERE rowid = ?')
            .run(JSON.stringify(obj), Number(row?.rowid));
        },
      ],
      [
        'malformed JSON',
        () => {
          database
            .prepare("UPDATE sections SET json = '{bad' WHERE document = ? AND id = '1'")
            .run(stored.rowid);
        },
      ],
    ] as const) {
      await put(doc);
      await database.write(mutate);
      const log = watchLog();
      expect(store.find(1), label).toBeDefined();
      expect(store.load(stored.rowid), label).toBeUndefined();
      expect(
        store.sections([1, 2]).map(({ section: s }) => s.id),
        label,
      ).toEqual(['2']);
      expect(store.notices(stored.rowid)?.sections, label).toEqual([notice]);
      expect(
        log.some((line) => line.startsWith('warning: ')),
        label,
      ).toBe(true);
    }
  });

  it('returns undefined from load() and notices() when DocumentJson has an incompatible nested type', async () => {
    const stored = await put(textOf([section('1', 'Alpha.')]));
    await database.write(() =>
      database
        .prepare('UPDATE documents SET json = ? WHERE rowid = ?')
        .run('{"partial":false,"convention":"not-an-object"}', stored.rowid),
    );
    const log = watchLog();
    expect(store.find(1)).toBeDefined();
    expect(store.load(stored.rowid)).toBeUndefined();
    expect(store.notices(stored.rowid)).toBeUndefined();
    expect(log.some((line) => line.startsWith('warning: '))).toBe(true);
  });

  it('skips entries with an unknown future body id in coverage, waiting, and indexed', async () => {
    await database.write(() => {
      database
        .prepare(
          "INSERT INTO entries (rowid, list, listed, id, body, title, names, status, tier, indexable, json) VALUES (99, 'future', 1, 'FUT1', 'future_body', 'Future', '[\"FUT1\"]', 'Final', 1, 1, '{\"url\":\"https://example.org/fut1\"}')",
        )
        .run();
      store.enqueue([{ entry: 99, priority: 1 }]);
    });
    const log = watchLog();
    expect(store.coverage()).toEqual([{ body: 'ietf', documents: 1, indexed: 0, unreadable: 0 }]);
    expect(store.waiting()).toEqual(new Map());
    expect(store.indexed().map(({ id }) => id)).toEqual(['RFC1']);
    expect(log.some((line) => line.startsWith('warning: '))).toBe(true);
  });

  it('replaces an unreadable latest row without leaving duplicate latest=1 rows when the same version is also stored', async () => {
    const older = { ...textOf([section('1', 'Old latest.')]), version: '1.0', isLatest: true };
    const pinned = { ...textOf([section('1', 'Named 2.0.')]), version: '2.0', isLatest: false };
    const latestStored = await put(older);
    await put(pinned);
    await database.write(() =>
      database
        .prepare("UPDATE documents SET json = '{bad' WHERE rowid = ?")
        .run(latestStored.rowid),
    );

    const log = watchLog();
    const promoted = await put({
      ...textOf([section('1', 'Promoted 2.0.')]),
      version: '2.0',
      isLatest: true,
    });
    const latestCount = Number(
      database.read(
        () =>
          database
            .prepare('SELECT count(*) AS n FROM documents WHERE entry = 1 AND latest = 1')
            .get()?.n,
      ),
    );
    expect(latestCount).toBe(1);
    expect(promoted.rowid).toBe(latestStored.rowid);
    expect(store.find(1)?.version).toBe('2.0');
    expect(store.load(promoted.rowid)?.sections[0]?.blocks[0]?.text).toBe('Promoted 2.0.');
    expect(log.some((line) => line.startsWith('warning: '))).toBe(true);
  });

  it('clears orphaned sections, FTS rows, and document definitions when enqueue or markUnreadable wipes an unreadable row', async () => {
    const seedAndBreak = async (
      token: string,
      breakRow: (rowid: number) => void = (rowid) => {
        database.prepare("UPDATE documents SET json = '{bad' WHERE rowid = ?").run(rowid);
      },
    ) => {
      const stored = await put(textOf([section('1', `${token}.`)]));
      await database.write(() => {
        database
          .prepare(
            "INSERT INTO definitions (rowid, key, term, entry, section, basis, text, url, origin) VALUES (?, 'cleanupterm', 'CleanupTerm', 1, '1', 'marked', 'Def text', 'https://example.org', 'document')",
          )
          .run(database.takeRowids('definitions', 1));
        breakRow(stored.rowid);
      });
      return stored;
    };
    const countOrphans = (rowid: number, token: string) =>
      database.read(() => ({
        sections: Number(
          database.prepare('SELECT count(*) AS n FROM sections WHERE document = ?').get(rowid)?.n,
        ),
        links: Number(
          database
            .prepare('SELECT count(*) AS n FROM section_document WHERE document = ?')
            .get(rowid)?.n,
        ),
        fts: Number(
          database
            .prepare('SELECT count(*) AS n FROM sections_fts WHERE sections_fts MATCH ?')
            .get(token)?.n,
        ),
        defs: Number(
          database
            .prepare(
              "SELECT count(*) AS n FROM definitions WHERE origin = 'document' AND entry = 1",
            )
            .get()?.n,
        ),
      }));

    watchLog();
    const marked = await seedAndBreak('UniqueTokenForMark');
    await database.write(() =>
      store.markUnreadable(1, {
        why: 'no_text',
        scope: 'index',
        at: '2026-06-01T00:00:00.000Z',
        parser: 1,
      }),
    );
    expect(countOrphans(marked.rowid, 'UniqueTokenForMark')).toEqual({
      sections: 0,
      links: 0,
      fts: 0,
      defs: 0,
    });

    const queued = await seedAndBreak('UniqueTokenForQueue');
    await database.write(() => store.enqueue([{ entry: 1, priority: 0 }]));
    expect(countOrphans(queued.rowid, 'UniqueTokenForQueue')).toEqual({
      sections: 0,
      links: 0,
      fts: 0,
      defs: 0,
    });

    // Also clear valid-JSON rows with an incompatible nested DocumentJson field or corrupt section JSON.
    for (const [label, breakRow] of [
      [
        'NestedCompat',
        (rowid: number) =>
          database
            .prepare(
              'UPDATE documents SET json = \'{"partial":false,"convention":{"caseRule":"future_v99","quote":"x","url":"https://a.example"}}\' WHERE rowid = ?',
            )
            .run(rowid),
      ],
      [
        'CorruptSection',
        (rowid: number) =>
          database.prepare("UPDATE sections SET json = '{bad' WHERE document = ?").run(rowid),
      ],
    ] as const) {
      const markedCompat = await seedAndBreak(`Mark${label}`, breakRow);
      await database.write(() =>
        store.markUnreadable(1, {
          why: 'no_text',
          scope: 'index',
          at: '2026-06-01T00:00:00.000Z',
          parser: 1,
        }),
      );
      expect(countOrphans(markedCompat.rowid, `Mark${label}`), `mark ${label}`).toEqual({
        sections: 0,
        links: 0,
        fts: 0,
        defs: 0,
      });
      expect(store.find(1)?.hash, `mark hash ${label}`).toBeUndefined();
      expect(
        store.coverage().find(({ body }) => body === 'ietf'),
        `coverage ${label}`,
      ).toEqual({
        body: 'ietf',
        documents: 1,
        indexed: 0,
        unreadable: 1,
      });

      const queuedCompat = await seedAndBreak(`Queue${label}`, breakRow);
      await database.write(() => store.enqueue([{ entry: 1, priority: 0 }]));
      expect(countOrphans(queuedCompat.rowid, `Queue${label}`), `queue ${label}`).toEqual({
        sections: 0,
        links: 0,
        fts: 0,
        defs: 0,
      });
      expect(store.find(1)?.hash, `queue hash ${label}`).toBeUndefined();
    }
  });
});
