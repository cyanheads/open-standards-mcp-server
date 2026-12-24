/**
 * @fileoverview The one text a call reads: how its reference, its version, and its addresses are put together, and what comes back when there is no such document, version, or text.
 * @module tests/services/library/one-document.test
 */

import '../../mcp-server/tools/tool-env.js';
import { describe, expect, it } from 'vitest';
import type { CatalogEntry, DocumentVersion } from '../../../src/domain/model.js';
import {
  currencyOfOpened,
  type DocumentRequest,
  isUnlisted,
  olderVersion,
  openOneDocument,
  withoutVersion,
} from '../../../src/services/library/one-document.js';
import { getServices } from '../../../src/services/services.js';
import { shelf } from '../../mcp-server/tools/shelf.js';
import {
  type FakeLists,
  listed,
  section,
  startTools,
  textOf,
} from '../../mcp-server/tools/tool-world.js';

const open = (request: DocumentRequest, ms = 60_000) =>
  openOneDocument(request, getServices(), {
    signal: new AbortController().signal,
    deadlineAt: Date.now() + ms,
    priority: 'call',
  });

/** What a call asked for and where it is: `15.6.4` in section 15.6.4 of the text. */
async function placesOf(request: DocumentRequest) {
  const outcome = await open(request);
  if (outcome.state !== 'open') throw new Error(`${request.reference} is ${outcome.state}.`);
  return outcome.lookups.map(({ given, places }) => [given, ...places.map((it) => it.section.id)]);
}

describe('the addresses of a call', () => {
  it('are the one in the reference and then the others, each as it was given', async () => {
    await startTools(shelf());
    expect(
      await placesOf({
        reference: 'RFC 9110 §15.6.4',
        sections: ['Retry-After', '“”', 'Section 15.6.', '15.6.4', '99'],
      }),
    ).toEqual([
      ['15.6.4', '15.6.4'],
      ['Retry-After', '10.2.3'],
      ['“”'],
      ['Section 15.6.', '15.6'],
      ['15.6.4', '15.6.4'],
      ['99'],
    ]);
    expect(await placesOf({ reference: 'RFC 9110' })).toEqual([]);
  });

  it('can be the citation of the document again, and not that of another', async () => {
    const lists = shelf();
    // Another RFC whose section would be found here if only its number were read.
    lists['ietf-rfc']?.entries?.push(
      listed('ietf', 'RFC9111', 'HTTP Caching', { aliases: ['RFC 9111'] }),
    );
    await startTools(lists);
    expect(
      await placesOf({
        reference: 'RFC 9110',
        sections: [
          'RFC 9110 §10.2.3',
          'https://www.rfc-editor.org/rfc/rfc9110.html#section-15.6.4',
          'RFC 9111 §15.6.4',
          'RFC 9110',
        ],
      }),
    ).toEqual([
      ['RFC 9110 §10.2.3', '10.2.3'],
      ['https://www.rfc-editor.org/rfc/rfc9110.html#section-15.6.4', '15.6.4'],
      ['RFC 9111 §15.6.4'],
      ['RFC 9110'],
    ]);
  });

  // A citation of the same document is one however it names it: a link that a result printed is copied into sections as it is.
  it.each([
    ['its link beside its id', 'WCAG22', 'https://www.w3.org/TR/WCAG22/#section-1.4.11'],
    ['its link beside its name', 'WCAG 2.2', 'https://www.w3.org/TR/WCAG22/#section-1.4.11'],
    ['its number beside its title', 'HTTP Semantics', 'RFC 9110 §15.6.4'],
    ['its title beside its number', 'RFC 9110', 'HTTP Semantics, Section 15.6.4'],
  ])('can be a citation in another form: %s', async (_, reference, again) => {
    await startTools(shelf());
    const [found] = await placesOf({ reference, sections: [again] });
    expect(found).toEqual([again, again.includes('WCAG') ? '1.4.11' : '15.6.4']);
  });
});

describe('a name for several documents', () => {
  /** Three parts of one standard. `B` has no text that anybody can read. */
  const parts = (more: FakeLists[string]['texts'] = {}): FakeLists => ({
    oasis: {
      bodies: ['oasis'],
      entries: ['A', 'B', 'C'].map((id) => listed('oasis', `SAML-${id}-2.0`, `SAML Part ${id}`)),
      groups: [{ id: 'SAML-2.0', members: ['SAML-A-2.0', 'SAML-B-2.0', 'SAML-C-2.0'] }],
      texts: {
        'SAML-A-2.0': textOf('SAML-A-2.0', [
          section('1', 'Scope', ['a']),
          section('2', 'Rules', ['a']),
        ]),
        'SAML-B-2.0': { state: 'unreadable', why: 'no_text' },
        'SAML-C-2.0': textOf('SAML-C-2.0', [
          section('1', 'Scope', ['c']),
          section('3', 'Boxes', ['c']),
        ]),
        ...more,
      },
    },
  });

  it('is the only one that has any of the addresses', async () => {
    await startTools(parts());
    // The second address is in neither, which takes nothing from the first.
    const got = await open({ reference: 'SAML 2.0', sections: ['Boxes', '9'] });
    expect(got).toMatchObject({ state: 'open', entry: { id: 'SAML-C-2.0' } });
    expect(await placesOf({ reference: 'SAML 2.0', sections: ['Boxes', '9'] })).toEqual([
      ['Boxes', '3'],
      ['9'],
    ]);
  });

  it.each<[string, DocumentRequest]>([
    ['no address', { reference: 'SAML 2.0' }],
    ['an address that two have', { reference: 'SAML 2.0 §1' }],
    ['two addresses that one each has', { reference: 'SAML 2.0', sections: ['2', '3'] }],
    ['an address that none has', { reference: 'SAML 2.0 §7' }],
  ])('stays open with %s', async (_, request) => {
    await startTools(parts());
    const got = await open(request);
    expect(got).toMatchObject({ state: 'unresolved', answer: { outcome: 'ambiguous' } });
    const { answer } = got as Extract<typeof got, { state: 'unresolved' }>;
    expect(answer.outcome === 'ambiguous' && answer.candidates.map(({ id }) => id)).toEqual([
      'SAML-A-2.0',
      'SAML-B-2.0',
      'SAML-C-2.0',
    ]);
  });
});

describe('a name of which one part could not be read', () => {
  it('stays open, since that part can have the section as well', async () => {
    await startTools({
      oasis: {
        bodies: ['oasis'],
        entries: ['A', 'B'].map((id) => listed('oasis', `SAML-${id}-2.0`, `SAML Part ${id}`)),
        groups: [{ id: 'SAML-2.0', members: ['SAML-A-2.0', 'SAML-B-2.0'] }],
        texts: {
          'SAML-A-2.0': textOf('SAML-A-2.0', [section('3', 'Boxes', ['a'])]),
          'SAML-B-2.0': () => {
            throw new Error('Down.');
          },
        },
      },
    });
    expect(await open({ reference: 'SAML 2.0 §3' })).toMatchObject({
      state: 'unresolved',
      answer: { outcome: 'ambiguous' },
    });
    expect(await open({ reference: 'SAML-A-2.0 §3' })).toMatchObject({ state: 'open' });
  });
});

describe('a version beside the reference', () => {
  /** Two editions of one standard. The newer one has a version of an earlier day. */
  const editions = (): FakeLists => {
    const edition = (version: string, published: string, more: object = {}) =>
      listed('w3c', `WCAG${version.replace('.', '')}`, `Accessible Boxes ${version}`, {
        aliases: [`WCAG ${version}`],
        series: 'WCAG',
        published,
        version,
        ...more,
      });
    const at = (day: string, isLatest: boolean): DocumentVersion => ({
      version: day,
      published: day,
      url: `https://w3c.test/${day}`,
      isLatest,
    });
    return {
      w3c: {
        bodies: ['w3c'],
        entries: [
          edition('2.0', '2024-05-01', { seriesDefault: true }),
          edition('1.0', '2010-01-01'),
        ],
        versions: {
          WCAG20: [at('2024-05-01', true), at('2022-03-01', false)],
          WCAG10: [at('2010-01-01', true)],
        },
        texts: {
          WCAG20: textOf('WCAG20', [section('1', 'Boxes', ['Two.'])], { version: '2024-05-01' }),
          'WCAG20@2022-03-01': textOf('WCAG20', [section('1', 'Boxes', ['Two, before.'])]),
          WCAG10: textOf('WCAG10', [section('1', 'Boxes', ['One.'])], { version: '2010-01-01' }),
        },
      },
    };
  };
  const readAs = async (reference: string, version?: string) => {
    const got = await open({ reference, version });
    if (got.state !== 'open') {
      return got.state === 'unresolved' ? got.answer : got.state;
    }
    const { document, entry, otherVersion } = got;
    return [entry.id, document.version, ...(otherVersion ? [otherVersion] : [])];
  };

  it.each<[string, string, string, unknown[]]>([
    ['an edition of the series', 'WCAG', '1.0', ['WCAG10', '2010-01-01']],
    ['a day of the only edition then', 'WCAG10', '2011-01-01', ['WCAG10', '2010-01-01']],
    ['a day of the edition named', 'WCAG 2.0', '2022-03-01', ['WCAG20', '2022-03-01']],
    ['the edition named', 'WCAG 1.0', '1.0', ['WCAG10', '2010-01-01']],
    ['another edition', 'WCAG 1.0', '2.0', ['WCAG20', '2024-05-01', { read: '2.0', said: '1.0' }]],
    [
      'the latest, where the reference names a day before it',
      'WCAG 2.0 as of 2023-01-01',
      '2024-05-01',
      ['WCAG20', '2024-05-01', { read: '2024-05-01', said: '2022-03-01' }],
    ],
    [
      'the version in force on the day named',
      'WCAG 2.0 as of 2023-01-01',
      '2022-03-01',
      ['WCAG20', '2022-03-01'],
    ],
    [
      'another day than the one named',
      'WCAG 2.0 as of 2024-05-01',
      '2022-03-01',
      ['WCAG20', '2022-03-01', { read: '2022-03-01', said: '2024-05-01' }],
    ],
  ])('is %s', async (_, reference, version, expected) => {
    await startTools(editions());
    expect(await readAs(reference, version)).toEqual(expected);
  });

  // A day in the reference stands for the version in force on it, so both name the same text here.
  it('agrees with a day on which it was the latest', async () => {
    await startTools(editions());
    expect(await readAs('WCAG 2.0 as of 2024-06-01', '2024-05-01')).toEqual([
      'WCAG20',
      '2024-05-01',
    ]);
  });

  it('that is written as the edition named is another edition, and no day of that one', async () => {
    const edition = (day: string) =>
      listed('mcp', `MCP-${day}`, 'Model Context Protocol', {
        published: day,
        series: 'MCP',
        version: day,
        seriesDefault: day === '2025-11-25',
      });
    await startTools({
      mcp: { bodies: ['mcp'], entries: ['2025-06-18', '2025-11-25'].map(edition) },
    });
    // On that day, the edition of June was still the latest text of June's entry.
    expect(await readAs('MCP 2025-06-18', '2025-11-25')).toEqual([
      'MCP-2025-11-25',
      '2025-11-25',
      { read: '2025-11-25', said: '2025-06-18' },
    ]);
  });

  it('that nobody has comes back with those that the document has', async () => {
    await startTools(editions());
    expect(await readAs('WCAG 2.0', '2001-01-01')).toMatchObject({
      outcome: 'not_found',
      missingVersion: '2001-01-01',
      versions: [{ version: '2024-05-01' }, { version: '2022-03-01' }],
    });
  });

  it('is of a text with the standing of that version', async () => {
    await startTools(editions());
    const got = await open({ reference: 'WCAG 2.0', version: '2022-03-01' });
    expect(got).toMatchObject({
      version: { version: '2022-03-01', isLatest: false },
      currency: { isCurrent: false, newerInSeries: [{ document: 'WCAG20', inForce: true }] },
    });
    const latest = await open({ reference: 'WCAG 2.0' });
    expect(latest).toMatchObject({ currency: { isCurrent: true } });
    expect(latest).not.toHaveProperty('version');
  });
});

describe('no text', () => {
  it('is the reference’s own fault when it is blank or names nothing', async () => {
    const world = await startTools(shelf());
    expect(await open({ reference: ' ' })).toEqual({
      state: 'unresolved',
      answer: { outcome: 'not_found', near: [], unread: [] },
    });
    expect(world.asked).toEqual([]);
    expect(await open({ reference: 'RFC 26' })).toMatchObject({
      state: 'unresolved',
      answer: { outcome: 'never_issued' },
    });
  });

  it.each<[string, FakeLists[string]['texts'], object]>([
    [
      'the publisher has none',
      { WCAG22: { state: 'unreadable', why: 'too_large' } },
      { state: 'unreadable', why: 'too_large', entry: { id: 'WCAG22' }, unreadLists: [] },
    ],
    [
      'nothing is at the address of a version that is on record',
      { 'WCAG22@2023-10-05': { state: 'no_such_version' } },
      { state: 'unreadable', why: 'broken_link', version: { version: '2023-10-05' } },
    ],
    [
      'the publisher fails',
      {
        WCAG22: () => {
          throw new Error('Down.');
        },
      },
      { state: 'failed', entry: { id: 'WCAG22' }, unreadLists: [] },
    ],
  ])('comes with its document when %s', async (_, texts, expected) => {
    const lists = shelf();
    Object.assign(lists.w3c?.texts ?? {}, texts);
    await startTools(lists);
    const version = 'version' in expected ? '2023-10-05' : undefined;
    expect(await open({ reference: 'WCAG 2.2 §1.4.11', version })).toMatchObject(expected);
  });

  it('is late when the time was up before it was asked for', async () => {
    const world = await startTools(shelf());
    await getServices().catalog.load(
      { gives: 'entries' },
      { signal: new AbortController().signal, deadlineAt: Date.now() + 1000, priority: 'call' },
    );
    world.asked.length = 0;
    expect(await open({ reference: 'RFC 9110' }, 0)).toMatchObject({
      state: 'late',
      isReading: false,
      entry: { id: 'RFC9110' },
    });
    expect(world.asked).toEqual([]);
  });

  it('makes a commit that only the text could show one that does not exist', async () => {
    await startTools({
      whatwg: {
        bodies: ['whatwg'],
        entries: [listed('whatwg', 'whatwg-box', 'Box Standard', { aliases: ['box'] })],
        versions: {
          'whatwg-box': [{ version: 'aaaaaaa', url: 'https://box.test/', isLatest: true }],
        },
        versionAt: async () => undefined,
        texts: { 'whatwg-box@d0d0d0d': { state: 'no_such_version' } },
      },
    });
    expect(await open({ reference: 'whatwg-box', version: 'd0d0d0d' })).toEqual({
      state: 'unresolved',
      answer: {
        outcome: 'not_found',
        missingVersion: 'd0d0d0d',
        near: [expect.objectContaining({ id: 'whatwg-box' })],
        unread: [],
      },
    });
  });
});

describe('the version of a text', () => {
  const entry = {
    ...listed('w3c', 'BOX20', 'Boxes 2.0', { published: '2024-05-01' }),
    currency: {
      checkedAt: '2026-12-24T00:00:00.000Z',
      newerInSeries: [],
      status: 'Recommendation',
    },
  } as unknown as CatalogEntry;
  const document = textOf('BOX20', [], { version: '2024-05-01', stamp: { readAt: '2026-12-24' } });
  const version = (more: Partial<DocumentVersion> = {}): DocumentVersion => ({
    version: 'c0c0c0c',
    url: 'https://box.test/',
    isLatest: false,
    ...more,
  });

  it('is an older one when the call says so, or the text', () => {
    expect(olderVersion({ document, entry }, version())).toEqual(version());
    expect(olderVersion({ document, entry }, version({ isLatest: true }))).toBeUndefined();
    expect(olderVersion({ document, entry })).toBeUndefined();
    // The list has moved on since the text was stored as the latest.
    expect(olderVersion({ document: { ...document, isLatest: false }, entry })).toEqual({
      version: '2024-05-01',
      isLatest: false,
      url: entry.url,
    });
  });

  it('decides the standing', () => {
    const older = currencyOfOpened({ document, entry }, version());
    expect(older).toMatchObject({ isCurrent: false });
    expect(older.newerInSeries).toMatchObject([{ document: 'BOX20' }]);
  });

  it('is unlisted when nothing but its name is known', () => {
    expect(isUnlisted(version())).toBe(true);
    const known: Partial<DocumentVersion>[] = [
      { isLatest: true },
      { published: '2024-05-01' },
      { status: 'Recommendation' },
      { textUrl: 'https://box.test/text' },
    ];
    expect(known.map((more) => isUnlisted(version(more)))).toEqual([false, false, false, false]);
    expect(isUnlisted(undefined)).toBe(false);
  });

  it('that is missing is told with the one that the text has', () => {
    expect(withoutVersion(entry, '5.1', '5.2.0')).toEqual({
      outcome: 'not_found',
      missingVersion: '5.1',
      near: [entry],
      unread: [],
      versions: [{ version: '5.2.0', isLatest: true, url: entry.url }],
    });
    expect(withoutVersion(entry, '5.1')).not.toHaveProperty('versions');
  });
});
