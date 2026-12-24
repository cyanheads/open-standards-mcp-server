/**
 * @fileoverview What standards_get_documents says when something beside the citations is late, partial, or elsewhere: versions, abstracts, errata, a publisher's own pages, and a text that went to another document.
 * @module tests/mcp-server/tools/definitions/standards-get-documents.rest.test
 */

import '../tool-env.js';
import { describe, expect, it, vi } from 'vitest';
import type { DocumentVersion } from '../../../../src/domain/model.js';
import { lookUp } from '../look-up.js';
import { shelf } from '../shelf.js';
import {
  type FakeList,
  type FakeLists,
  forever,
  listed,
  section,
  silence,
  startTools,
  stock,
  textOf,
} from '../tool-world.js';

const count = (length: number, from = 1) => Array.from({ length }, (_, i) => from + i);

/** One document whose publisher has a page for it, a list of its versions, and a list of errata. */
const kit = (more: Partial<FakeList> = {}): FakeLists => ({
  oasis: {
    bodies: ['oasis'],
    entries: [listed('oasis', 'KIT-1.0', 'The Kit')],
    errata: { list: [] },
    detail: async (target) =>
      'entry' in target
        ? listed('oasis', 'KIT-1.0', 'The Kit', { abstract: 'How to *build* a kit.' })
        : undefined,
    versions: {},
    ...more,
  },
});

describe('include', () => {
  it.each<[string, string, (hang: Promise<never>) => Partial<FakeList>, string[]]>([
    [
      'errata',
      'list oasis-errata',
      () => ({ errata: { list: [], fails: 'hang' } }),
      [
        'The errata of OASIS documents could not be read, so none are counted. Call again in a minute.',
      ],
    ],
    [
      'versions',
      'versions KIT-1.0',
      (hang) => ({ versions: { 'KIT-1.0': hang as unknown as DocumentVersion[] } }),
      ['The versions of KIT-1.0 could not be read. Call again in a minute.'],
    ],
  ])('waits 12 seconds for the %s and no longer', async (what, asks, lists, notice) => {
    const { promise, reject } = Promise.withResolvers<never>();
    promise.catch(() => {});
    const world = await startTools(kit(lists(promise)), { isTimeHeld: true });
    const isAsked = world.until(asks);
    let isDone = false;
    const calling = lookUp({ references: ['KIT-1.0'], include: [what as 'errata'] }).finally(() => {
      isDone = true;
    });
    await isAsked;
    await vi.advanceTimersByTimeAsync(11_999);
    expect(isDone).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const { notice: got, s } = await calling;
    reject(new Error('The test is over.'));

    expect(s.references[0]?.outcome).toBe('found');
    expect(s.documents[0]).not.toHaveProperty(what);
    expect(got).toEqual(notice);
  });

  it('has the abstract of the publisher’s own page when its list has none', async () => {
    const world = await startTools(kit());
    const { s } = await lookUp({ references: ['KIT-1.0'], include: ['abstract'] });
    expect(s.documents[0]?.abstract).toBe('How to *build* a kit.');
    expect(world.asked).toContain('page KIT-1.0');

    // It is stored with the entry, and nobody asks for the page unless the abstract is wanted.
    world.asked.length = 0;
    expect((await lookUp({ references: ['KIT-1.0'] })).s.documents[0]).not.toHaveProperty(
      'abstract',
    );
    const again = await lookUp({ references: ['KIT-1.0'], include: ['abstract'] });
    expect(again.s.documents[0]?.abstract).toBe('How to *build* a kit.');
    expect(world.asked).toEqual([]);
  });

  it('asks no page for an abstract that the list has', async () => {
    const world = await startTools(
      kit({ entries: [listed('oasis', 'KIT-1.0', 'The Kit', { abstract: 'From the list.' })] }),
    );
    const { s } = await lookUp({ references: ['KIT-1.0'], include: ['abstract'] });
    expect(s.documents[0]?.abstract).toBe('From the list.');
    expect(world.asked.filter((each) => each.startsWith('page'))).toEqual([]);
  });

  /** A publisher whose page never comes. */
  const silent = () =>
    kit({
      detail: (_, io) => {
        io.signal.throwIfAborted();
        return forever(io);
      },
    });

  it('waits 12 seconds for the page of an abstract and no longer', async () => {
    const world = await startTools(silent(), { isTimeHeld: true });
    const isAsked = world.until('page KIT-1.0');
    let isDone = false;
    const calling = lookUp({ references: ['KIT-1.0'], include: ['abstract'] }).finally(() => {
      isDone = true;
    });
    await isAsked;
    await vi.advanceTimersByTimeAsync(11_999);
    expect(isDone).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const { s } = await calling;
    expect(s.references[0]?.outcome).toBe('found');
    expect(s.documents[0]).not.toHaveProperty('abstract');
  });

  // An absent abstract means that the publisher gives none, so one that could not be read has to be said, as the versions, the errata, and the outline are.
  it('says that an abstract could not be read', async () => {
    const lists = kit({
      detail: async () => {
        throw silence('docs.oasis-open.org');
      },
    });
    const world = await startTools(lists);
    const { notice, s } = await lookUp({ references: ['KIT-1.0'], include: ['abstract'] });
    expect(world.asked).toContain('page KIT-1.0');
    expect(s.documents[0]).not.toHaveProperty('abstract');
    expect(notice.filter((each) => each.includes('KIT-1.0'))).toHaveLength(1);
  });

  it('says nothing of an abstract that the publisher’s page doesn’t have', async () => {
    const world = await startTools(
      kit({ detail: async () => listed('oasis', 'KIT-1.0', 'The Kit') }),
    );
    const { notice, s } = await lookUp({ references: ['KIT-1.0'], include: ['abstract'] });
    expect(world.asked).toContain('page KIT-1.0');
    expect(s.documents[0]).not.toHaveProperty('abstract');
    expect(notice).toEqual([]);
  });

  it('lists the versions that a publisher names of a text that always changes, and says how to get another', async () => {
    const versions = ['2026-12-01', '2026-07-01'].map((day, i) => ({
      version: `a${i}a${i}a${i}a`,
      published: day,
      url: `https://url.test/${day}`,
      isLatest: i === 0,
    }));
    await startTools({
      whatwg: {
        bodies: ['whatwg'],
        entries: [listed('whatwg', 'whatwg-url', 'URL Standard')],
        versions: { 'whatwg-url': versions },
        versionAt: async () => undefined,
      },
    });
    const { notice, s } = await lookUp({ references: ['whatwg-url'], include: ['versions'] });
    expect(s.documents[0]?.versions?.map(({ published }) => published)).toEqual([
      '2026-12-01',
      '2026-07-01',
    ]);
    expect(notice).toEqual([
      'whatwg-url has a version for every change, and only the latest are listed. Give a date for another, as in whatwg-url as of 2026-06-01.',
    ]);
  });
});

describe('ten reads', () => {
  /** NIST's list doesn't say whether a document was replaced. Its page does. */
  const nist = (length: number): FakeLists => {
    const entries = count(length, 101).map((n) =>
      listed('nist', `SP800-${n}`, `Publication ${n}`, {
        series: `SP800-${n}`,
        seriesDefault: true,
      }),
    );
    return {
      nist: {
        bodies: ['nist'],
        entries,
        detail: async (target) =>
          'entry' in target ? entries.find(({ id }) => id === target.entry.id) : undefined,
      },
    };
  };

  it('count the pages that say whether a document stands, and the notice names those not read', async () => {
    const world = await startTools(nist(12));
    const references = count(12, 101).map((n) => `SP 800-${n}`);
    const { notice, s } = await lookUp({ references });
    expect(s.references.map(({ outcome }) => outcome)).toEqual(Array(12).fill('found'));
    expect(world.asked.filter((each) => each.startsWith('page'))).toHaveLength(10);
    const unread = (id: string) =>
      `The publisher's page for ${id} was not read, so a replacement named there would not show. standards_get_documents with this reference alone reads it.`;
    expect(notice).toEqual([unread('SP800-111'), unread('SP800-112')]);

    // As the notice says.
    world.asked.length = 0;
    expect((await lookUp({ references: ['SP800-112'] })).notice).toEqual([]);
    expect(world.asked).toEqual(['page SP800-112']);
  });

  it.each(['late', 'not reached'])(
    'leave open whether a version exists that only its text can show: %s',
    async (how) => {
      const lists: FakeLists = {
        ...nist(10),
        whatwg: {
          bodies: ['whatwg'],
          entries: [listed('whatwg', 'whatwg-fetch', 'Fetch Standard')],
          versions: {
            'whatwg-fetch': [{ version: 'aaaaaaa', url: 'https://f.test/', isLatest: true }],
          },
          versionAt: async () => undefined,
          texts: {
            'whatwg-fetch@c0c0c0c': (_, io) => {
              io.signal.throwIfAborted();
              return forever(io);
            },
          },
        },
      };
      const isLate = how === 'late';
      const world = await startTools(lists, { isTimeHeld: isLate });
      const before = isLate ? [] : count(10, 101).map((n) => `SP 800-${n}`);
      const asks = 'read whatwg-fetch@c0c0c0c';
      const isAsked = isLate ? world.until(asks) : undefined;
      const calling = lookUp({ references: [...before, 'Fetch Standard @c0c0c0c'] });
      if (isAsked) {
        await isAsked;
        await vi.advanceTimersByTimeAsync(20_000);
      }
      const { s } = await calling;
      expect(world.asked.includes(asks)).toBe(isLate);
      expect(s.references.at(-1)).toEqual({
        reference: 'Fetch Standard @c0c0c0c',
        outcome: 'unavailable',
        documents: [],
        guidance: `Only the text of whatwg-fetch shows whether it has version c0c0c0c. ${
          isLate
            ? 'It is still being read. Call again in a minute.'
            : 'Call again with this reference alone.'
        }`,
      });
      expect(s.documents).toHaveLength(before.length);
    },
  );
});

describe('where a cited text is now', () => {
  it('is not checked when the document was replaced by one outside the catalog, which is named', async () => {
    const lists = shelf();
    lists['ietf-rfc']?.entries?.push(
      listed('ietf', 'RFC1000', 'Old Marks', { aliases: ['RFC 1000'], supersededBy: ['ISO-1'] }),
    );
    const world = await startTools(lists);
    const { notice, s } = await lookUp({ references: ['RFC 1000 §1'] });
    expect(s.references[0]?.section).not.toHaveProperty('current_sections');
    expect(s.documents[0]?.currency).toMatchObject({
      is_current: false,
      superseded_by: [{ title: 'ISO-1' }],
    });
    expect(notice).toContain(
      'ISO-1 has no text this server can read, so where this text went was not checked.',
    );
    expect(world.asked).toEqual(['list ietf-rfc', 'read RFC1000']);
  });

  it('is where the publisher’s pointer leads, also in another document', async () => {
    const entries = ['A', 'B'].map((x, i) =>
      listed('nist', `SP800-${i + 1}`, `Controls ${x}`, {
        series: `SP800-${i + 1}`,
        seriesDefault: true,
      }),
    );
    const lists: FakeLists = {
      nist: {
        bodies: ['nist'],
        entries,
        detail: async (target) =>
          'entry' in target ? entries.find(({ id }) => id === target.entry.id) : undefined,
        texts: {
          'SP800-1': textOf('SP800-1', [
            section('7', 'Moved', [], {
              withdrawn: true,
              replacedBy: [{ document: 'SP800-2', section: '3' }],
            }),
          ]),
          'SP800-2': textOf('SP800-2', [
            section('1', 'Moved', ['Another of this name.']),
            section('3', 'Kept', ['Here.']),
          ]),
        },
      },
    };
    await startTools(lists);
    const { notice, s } = await lookUp({ references: ['SP 800-1 §7'] });
    expect(s.references[0]).toMatchObject({
      outcome: 'found',
      is_current: true,
      section: {
        withdrawn: true,
        current_sections: [
          { document: 'SP800-2', section: '3', heading: 'Kept', matched_by: 'publisher' },
        ],
      },
    });
    // The other document is where the text went, and no document of the answer.
    expect(s.documents.map(({ id }) => id)).toEqual(['SP800-1']);
    expect(notice).toEqual([]);
  });
});

describe('an answer', () => {
  it('is the caller’s own: what one does to it shows in no other', async () => {
    await startTools(shelf());
    await stock('RFC2616', 'RFC9110');
    const input = {
      references: ['RFC 2616 §10.5.4', 'BCP 14'],
      include: ['outline' as const, 'versions' as const],
    };
    const first = await lookUp(input);
    const before = structuredClone(first.s);
    for (const card of first.s.documents) {
      card.currency.superseded_by.length = 0;
      card.currency.updated_by.length = 0;
      card.outline?.pop();
    }
    first.s.references[0]?.section?.current_sections?.pop();
    first.s.references[1]?.documents.pop();
    expect(before.documents[0]?.currency.superseded_by).toHaveLength(1);
    expect((await lookUp(input)).s).toEqual(before);
  });
});

describe('a citation as it is printed', () => {
  /** Reads one reference beside a list that has only what it needs. */
  const found = async (lists: FakeLists, reference: string) => {
    await startTools(lists);
    const [row] = (await lookUp({ references: [reference] })).s.references;
    return [row?.outcome, ...(row?.documents ?? []), row?.section?.section];
  };

  it('is a whole entry of a bibliography', async () => {
    const entry =
      'Bradner, S., "Key words for use in RFCs to Indicate Requirement Levels", BCP 14, RFC 2119, DOI 10.17487/RFC2119, March 1997, <https://www.rfc-editor.org/info/rfc2119>.';
    expect(await found(shelf(), entry)).toEqual(['found', 'RFC2119', undefined]);
  });

  // The number in it is of its own title. This entry stands in most RFCs since 2017.
  it('is one whose own title names another document', async () => {
    const entry =
      'Leiba, B., "Ambiguity of Uppercase vs Lowercase in RFC 2119 Key Words", BCP 14, RFC 8174, DOI 10.17487/RFC8174, May 2017, <https://www.rfc-editor.org/info/rfc8174>.';
    expect(await found(shelf(), entry)).toEqual(['found', 'RFC8174', undefined]);
  });

  // W3C’s dated address has the short name of the undated one, which the list has as the document’s address.
  it('is a dated address of W3C whose short name is not the id', async () => {
    const lists: FakeLists = {
      w3c: {
        bodies: ['w3c'],
        entries: [
          listed('w3c', 'did-1.0', 'Decentralized Identifiers (DIDs) v1.0', {
            series: 'did',
            seriesDefault: true,
            published: '2022-07-19',
            version: '1.0',
            url: 'https://www.w3.org/TR/did-core/',
          }),
        ],
        versions: {
          'did-1.0': [
            {
              version: '2022-07-19',
              published: '2022-07-19',
              url: 'https://www.w3.org/TR/2022/REC-did-core-20220719/',
              isLatest: true,
            },
            {
              version: '2021-08-03',
              published: '2021-08-03',
              url: 'https://www.w3.org/TR/2021/PR-did-core-20210803/',
              isLatest: false,
            },
          ],
        },
      },
    };
    const url = 'https://www.w3.org/TR/2022/REC-did-core-20220719/#section-1';
    expect(await found(lists, url)).toEqual(['found', 'did-1.0', '1']);
    const older = 'https://www.w3.org/TR/2021/PR-did-core-20210803/';
    const { s } = await lookUp({ references: [older] });
    expect(s.references[0]).toMatchObject({ documents: ['did-1.0'], version: '2021-08-03' });
  });

  // An appendix with a Roman number is one address however it is written: `§II` finds it.
  it('is an appendix with a Roman number', async () => {
    const lists = shelf();
    lists['ietf-rfc']?.entries?.push(
      listed('ietf', 'RFC959', 'File Transfer Protocol', { aliases: ['RFC 959'] }),
    );
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC959: textOf('RFC959', [section('II', 'Directory Commands', ['MKD.'])]),
    });
    expect(await found(lists, 'RFC 959, Appendix II')).toEqual(['found', 'RFC959', 'II']);
  });
});
