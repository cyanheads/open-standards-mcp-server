/**
 * @fileoverview Which two texts standards_compare_versions compares: what new means when it is left out, what makes two documents comparable, versions of one document, what the publisher says changed, texts that are missing in part or whole, and every error.
 * @module tests/mcp-server/tools/definitions/standards-compare-versions.texts
 */

import '../tool-env.js';

import { JsonRpcErrorCode, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, vi } from 'vitest';
import type { DocumentVersion } from '../../../../src/domain/model.js';
import { standardsCompareVersions } from '../../../../src/mcp-server/tools/definitions/standards-compare-versions.tool.js';
import { standardsGetDocuments } from '../../../../src/mcp-server/tools/definitions/standards-get-documents.tool.js';
import { standardsSearchDocuments } from '../../../../src/mcp-server/tools/definitions/standards-search-documents.tool.js';
import { changes, compare, type Got, type Input } from '../compare-versions.js';
import { edition, onPage } from '../paged.js';
import { call, refusal } from '../read-back.js';
import { GENERAL_HINTS } from '../read-sections.js';
import { shelf } from '../shelf.js';
import {
  DAY_MS,
  type FakeList,
  type FakeLists,
  forever,
  listed,
  NOW,
  section,
  silence,
  startTools,
  textOf,
  usedUp,
} from '../tool-world.js';

const REFUSED = {
  invalid_input: JsonRpcErrorCode.ValidationError,
  not_comparable: JsonRpcErrorCode.InvalidRequest,
  document_not_found: JsonRpcErrorCode.NotFound,
  ambiguous_document: JsonRpcErrorCode.Conflict,
} as const;
const HINTS = {
  ...GENERAL_HINTS,
  not_comparable:
    'Read each with standards_get_sections, or compare a document with one listed in its superseded_by or newer_in_series.',
};
/** What a refused call gives back. */
const refused = (reason: keyof typeof REFUSED, message: string, hint: string = HINTS[reason]) => ({
  code: REFUSED[reason],
  reason,
  message,
  hint,
});
const refuse = (input: Input) => refusal(standardsCompareVersions, input);
/** What it gives back when the page of a document was not read. */
const unread = (reference: string, hint: string = HINTS.source_unavailable) => ({
  code: JsonRpcErrorCode.ServiceUnavailable,
  reason: 'source_unavailable',
  message: `The page NIST has for it could not be read, so "${reference}" could not be looked up.`,
  hint,
  retryable: true,
});

/** What was compared: each text by its id and version, and why. */
const texts = ({ s }: Got) => [
  s.relation,
  ...[s.old, ...s.new].map(({ document, version }) => `${document} ${version}`),
];

const words = (text: string, version = '') =>
  textOf('', [section('1', 'Scope', [text])], { version });

/** One publisher with these documents, each of them a line of text. */
const only = (
  body: FakeList['bodies'][number],
  entries: FakeList['entries'] = [],
  more: Partial<FakeList> = {},
): FakeLists => ({ [body]: { bodies: [body], entries, ...more } });

/** Two revisions of a draft that expired. */
const TEAPOT = 'draft-smith-quantum-teapot';
const drafts = () => {
  const lists = shelf();
  const revision = (version: string, published: string): DocumentVersion => ({
    version,
    published,
    url: `https://ietf.test/teapot-${version}`,
    isLatest: version === '01',
  });
  Object.assign(lists['ietf-draft'] ?? {}, {
    versions: { [TEAPOT]: [revision('01', '2019-03-01'), revision('00', '2018-10-01')] },
    texts: { [`${TEAPOT}@00`]: words('Cold.'), [TEAPOT]: words('Hot.') },
  });
  return lists;
};

/** Two publications of NIST. Only the page of the older one names the newer one, and no list does. `onPage` runs before a page is given. */
const advice = (onPage: () => Promise<void> | void = () => {}): FakeLists => {
  const advised = (n: number, title: string) =>
    listed('nist', `SP800-${n}`, title, { series: `SP800-${n}`, seriesDefault: true });
  const [old, newer] = [advised(1, 'Old Advice'), advised(2, 'New Advice')];
  return only('nist', [newer, old], {
    detail: async (target) => {
      await onPage();
      return 'entry' in target && target.entry.id === old.id
        ? { ...old, supersededBy: [newer.id] }
        : newer;
    },
  });
};

describe('new, when it is left out,', () => {
  it('is what replaced the older document, at the end of the chain', async () => {
    await startTools(shelf());
    const got = await compare({ old: 'RFC 2616' });
    expect(texts(got)).toEqual(['replaced_by', 'RFC2616 1999-06', 'RFC9110 2022-06']);
    expect(got.s.documents[0]?.currency.superseded_by).toMatchObject([
      { document: 'RFC9110', via: ['RFC7231'] },
    ]);
  });

  it('is the edition in force, and no draft of a later one', async () => {
    const ecma = (version: string, more: object = {}) =>
      listed('ecma', `ECMA262-${version}`, `ECMAScript ${version}`, {
        series: 'ECMA262',
        version,
        published: `${version}-06`,
        ...more,
      });
    const later = {
      newerInSeries: ['ECMA262-draft', 'ECMA262-2026'],
      editionInForce: 'ECMA262-2026',
    };
    await startTools(
      only('ecma', [
        ecma('draft', { status: 'Draft', published: '2026-12' }),
        ecma('2024', later),
        ecma('2026', { seriesDefault: true, newerInSeries: ['ECMA262-draft'] }),
        ecma('2025', later),
      ]),
    );
    const got = await compare({ old: 'ECMA262-2024' });
    expect(texts(got)).toEqual(['same_series', 'ECMA262-2024 2024', 'ECMA262-2026 2026']);
    expect(got.notice).toContain('ECMA262-2024 is not the edition in force. ECMA262-2026 is.');
  });

  it('is the patch in force, and not the later version that a mention of the specification means', async () => {
    const openapi = (version: string, more: object = {}) =>
      listed('openapi', `OPENAPI-${version}`, 'OpenAPI', { series: 'OPENAPI', version, ...more });
    const newerInSeries = ['OPENAPI-3.2.0', 'OPENAPI-3.0.4'];
    await startTools(
      only('openapi', [
        openapi('3.2.0', { seriesDefault: true }),
        openapi('3.0.4', { newerInSeries: ['OPENAPI-3.2.0'] }),
        openapi('3.0.3', { newerInSeries, editionInForce: 'OPENAPI-3.0.4' }),
      ]),
    );
    expect(texts(await compare({ old: 'OPENAPI-3.0.3' }))[2]).toBe('OPENAPI-3.0.4 3.0.4');
    expect(texts(await compare({ old: 'OPENAPI-3.0.4' }))[2]).toBe('OPENAPI-3.2.0 3.2.0');
  });

  it('is what a mention of the specification means, where the publisher keeps both', async () => {
    const lists = shelf();
    Object.assign(lists.w3c?.entries?.[0] ?? {}, { newerInSeries: ['wcag-3.0'] });
    lists.w3c?.entries?.push(
      listed('w3c', 'wcag-3.0', 'W3C Accessibility Guidelines 3.0', {
        series: 'WCAG',
        version: '3.0',
        status: 'Working Draft',
      }),
    );
    await startTools(lists);
    const got = await compare({ old: 'WCAG 2.1' });
    expect(texts(got)).toEqual(['same_series', 'WCAG21 2.1', 'WCAG22 2024-12-12']);
    expect(got.s.old.published).toBe('2025-05-06');
    // A draft that is under way is not what came after the latest one.
    expect((await refuse({ old: 'WCAG 2.2' })).message).toContain('is already the current text');
  });

  it('is the latest version of the document itself, in force or not', async () => {
    await startTools(drafts());
    const got = await compare({ old: `${TEAPOT}-00` });
    expect(texts(got)).toEqual(['same_document', `${TEAPOT} 00`, `${TEAPOT} 01`]);
    expect(changes(got)).toEqual(['changed 1 1 heading']);
    expect(got.s.new[0]?.published).toBe('2019-03-01');

    const wcag = await compare({ old: 'WCAG 2.2 @2023-10-05' });
    expect(texts(wcag)).toEqual(['same_document', 'WCAG22 2023-10-05', 'WCAG22 2024-12-12']);
    // One id and two texts, each with its own standing.
    expect(
      wcag.s.documents.map(({ currency, id, version }) => [id, version, currency.is_current]),
    ).toEqual([
      ['WCAG22', '2023-10-05', false],
      ['WCAG22', '2024-12-12', true],
    ]);
  });

  it("can be a replacement that only the publisher's own page names", async () => {
    const world = await startTools(advice());
    expect(texts(await compare({ old: 'SP 800-1' }))[0]).toBe('replaced_by');
    expect(world.asked).toContain('page SP800-1');
  });

  it('is not said to be nothing while the page that could name it cannot be read', async () => {
    let isDown = true;
    await startTools(
      advice(() => {
        if (isDown) throw silence('csrc.nist.gov');
      }),
    );
    expect(await refuse({ old: 'SP 800-1' })).toEqual(unread('SP 800-1'));
    // Nor that two of its documents have nothing to do with each other.
    expect(await refuse({ old: 'SP 800-1', new: 'SP 800-2' })).toEqual(unread('SP800-1'));

    isDown = false;
    expect(texts(await compare({ old: 'SP 800-1' }))[0]).toBe('replaced_by');
    expect((await refuse({ old: 'SP 800-2' })).message).toContain('is already the current text');
  });

  it('is not said to be nothing when that page is late or gone', async () => {
    const page = Promise.withResolvers<void>();
    const world = await startTools(
      advice(() => page.promise),
      { isTimeHeld: true },
    );
    const isAsked = world.until('page SP800-1');
    const pending = refuse({ old: 'SP 800-1' });
    await isAsked;
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pending).toEqual(
      unread('SP 800-1', 'It is still being read. Call again in a minute.'),
    );
    page.resolve();
    expect(texts(await compare({ old: 'SP 800-1' }))[0]).toBe('replaced_by');
  });

  it('is not said to be nothing when its publisher has no such page', async () => {
    const lists = advice();
    Object.assign(lists.nist ?? {}, { detail: async () => undefined });
    await startTools(lists);
    expect(await refuse({ old: 'SP 800-1' })).toEqual(unread('SP 800-1'));
  });

  it('is nothing where the list of a publisher names every replacement, whatever its pages do', async () => {
    await startTools(
      only('oasis', [listed('oasis', 'KIT-1.0', 'The Kit')], {
        detail: () => {
          throw silence('docs.oasis-open.org');
        },
      }),
    );
    expect((await refuse({ old: 'KIT-1.0' })).message).toBe(
      'KIT-1.0 is already the current text, so nothing came after it.',
    );
  });

  it('is nothing when nothing came after the document', async () => {
    await startTools(shelf());
    expect(await refuse({ old: 'WCAG 2.2' })).toEqual(
      refused(
        'invalid_input',
        'WCAG22 is already the current text, so nothing came after it. Its versions are 2024-12-12, 2023-10-05.',
        'Pass an older version as old, such as WCAG22@2023-10-05.',
      ),
    );
    expect(texts(await compare({ old: 'WCAG22@2023-10-05' }))[0]).toBe('same_document');

    expect(await refuse({ old: 'RFC 9110' })).toEqual(
      refused(
        'invalid_input',
        'RFC9110 is already the current text, so nothing came after it.',
        'Pass an older document as old, such as the one RFC9110 replaced, and RFC9110 as new. standards_search_documents finds it by title.',
      ),
    );
    const found = await call(standardsSearchDocuments, { query: 'semantics and content' });
    const [older] = found.s.results;
    expect(texts(await compare({ old: older?.id ?? '', new: 'RFC9110' }))[0]).toBe('replaced_by');
  });

  it('is refused when one of those that replaced it is not here', async () => {
    const elsewhere = { title: 'ISO 9999', url: 'https://iso.test/9999' };
    const lists = shelf();
    const [, , rfc2616] = lists['ietf-rfc']?.entries ?? [];
    Object.assign(rfc2616 ?? {}, { supersededBy: ['RFC9110', elsewhere] });
    await startTools(lists);
    expect(await refuse({ old: 'RFC 2616' })).toEqual(
      refused(
        'not_comparable',
        'RFC2616 was replaced by RFC9110 and ISO 9999, and this server does not carry ISO 9999.',
        'Open https://iso.test/9999, or pass another document as new.',
      ),
    );
    // As it says.
    expect(texts(await compare({ old: 'RFC 2616', new: 'RFC 9110' }))[0]).toBe('replaced_by');
  });

  it('names the one that is not here when its id is all that is known of it', async () => {
    const lists = shelf();
    const [, , rfc2616] = lists['ietf-rfc']?.entries ?? [];
    Object.assign(rfc2616 ?? {}, { supersededBy: ['RFC9110', 'RFC9999'] });
    await startTools(lists);
    const { message } = await refuse({ old: 'RFC 2616' });
    expect(message).toBe(
      'RFC2616 was replaced by RFC9110 and RFC9999, and this server does not carry RFC9999.',
    );
  });
});

describe('two documents', () => {
  it('can be compared when one came after the other in steps', async () => {
    await startTools(shelf());
    const got = await compare({ old: 'RFC 2616', new: 'RFC 7231' });
    expect(texts(got)).toEqual(['replaced_by', 'RFC2616 1999-06', 'RFC7231 2014-06']);
    // Only that one: its own replacement is no part of the newer text.
    expect(got.notice).toEqual([
      'An added or removed section may have been renamed, split, or merged.',
      'RFC2616 was replaced by RFC9110.',
      'RFC7231 was replaced by RFC9110.',
    ]);
  });

  it('are taken in the order in which they came, whatever their dates say', async () => {
    await startTools(shelf());
    const reversed = (later: string, earlier: string) =>
      refused(
        'invalid_input',
        `${later} is later than ${earlier}, so it can't be old here.`,
        `Pass ${earlier} as old and ${later} as new.`,
      );
    expect(await refuse({ old: 'RFC 9110', new: 'RFC 7231' })).toEqual(
      reversed('RFC9110', 'RFC7231'),
    );
    expect(await refuse({ old: 'RFC 9110', new: 'RFC 2616' })).toEqual(
      reversed('RFC9110', 'RFC2616'),
    );
    // WCAG 2.1 was published again after 2.2.
    expect(await refuse({ old: 'WCAG 2.2', new: 'WCAG 2.1' })).toEqual(
      reversed('WCAG22', 'WCAG21'),
    );
    expect(await refuse({ old: 'WCAG 2.2', new: 'WCAG 2.2 @2023-10-05' })).toEqual(
      reversed('WCAG22', 'WCAG22@2023-10-05'),
    );
    const pair = { old: 'WCAG22@2023-10-05', new: 'WCAG22' };
    expect(texts(await compare(pair))).toEqual([
      'same_document',
      'WCAG22 2023-10-05',
      'WCAG22 2024-12-12',
    ]);
    expect(texts(await compare({ old: 'RFC7231', new: 'RFC9110' }))[0]).toBe('replaced_by');
  });

  it('are refused when they are one text', async () => {
    const world = await startTools(shelf());
    const same = refused(
      'invalid_input',
      'old and new are the same text of WCAG22. Its versions are 2024-12-12, 2023-10-05.',
      'Pass an older version as old, such as WCAG22@2023-10-05.',
    );
    expect(await refuse({ old: 'WCAG 2.2', new: 'WCAG22' })).toEqual(same);
    expect(await refuse({ old: 'WCAG 2.2 @2024-12-12', new: 'WCAG22' })).toEqual(same);
    expect(await refuse({ old: 'WCAG 2.2 @2023-10-05', new: 'WCAG 2.2 as of 2024-01-01' })).toEqual(
      same,
    );
    expect((await refuse({ old: 'RFC 7231', new: 'RFC7231' })).message).toBe(
      'old and new are the same text of RFC7231.',
    );
    // Their references show it, so nothing was read.
    expect(world.asked.filter((what) => what.startsWith('read '))).toEqual([]);
  });

  it('are refused when neither has to do with the other', async () => {
    const lists = shelf();
    Object.assign(lists.nist ?? {}, {
      detail: () => {
        throw silence('csrc.nist.gov');
      },
    });
    await startTools(lists);
    expect(await refuse({ old: 'RFC 9110', new: 'WCAG 2.2' })).toEqual(
      refused(
        'not_comparable',
        'RFC9110 and WCAG22 are not versions of one another, and neither replaced the other. RFC9110 is "HTTP Semantics" (Internet Standard). WCAG22 is "Web Content Accessibility Guidelines (WCAG) 2.2" (Recommendation).',
      ),
    );
    // Both are of the IETF, and neither is in a series.
    expect((await refuse({ old: 'RFC 2119', new: 'RFC 9110' })).reason).toBe('not_comparable');
    // A page of NIST names what replaced it only when that is another of its own.
    expect((await refuse({ old: 'RFC 2119', new: 'SP 800-207' })).reason).toBe('not_comparable');
    // What the hint sends to: a document with what came after it.
    const { s } = await call(standardsGetDocuments, { references: ['WCAG 2.1'] });
    const later = s.documents[0]?.currency.newer_in_series[0]?.document ?? '';
    expect(texts(await compare({ old: 'WCAG 2.1', new: later }))[0]).toBe('same_series');
  });

  it('are not said to have nothing to do with each other while the page of either is unread', async () => {
    const lists = advice();
    const [newer, old] = lists.nist?.entries ?? [];
    Object.assign(lists.nist ?? {}, {
      detail: async (target: { entry?: { id: string } }) => {
        if (target.entry?.id === 'SP800-2') throw silence('csrc.nist.gov');
        return old;
      },
    });
    await startTools(lists);
    expect(newer?.id).toBe('SP800-2');
    expect(await refuse({ old: 'SP 800-1', new: 'SP 800-2' })).toEqual(unread('SP800-2'));
  });

  it("belong together when only the publisher's page of one of them says so", async () => {
    await startTools(advice());
    expect((await refuse({ old: 'SP 800-2', new: 'SP 800-1' })).hint).toBe(
      'Pass SP800-1 as old and SP800-2 as new.',
    );
    expect(texts(await compare({ old: 'SP 800-1', new: 'SP 800-2' }))[0]).toBe('replaced_by');
  });

  it.each([
    ['old', { old: 'SAML-CORE-2.0', new: 'SAML-CORE-2.1' }],
    ['new', { old: 'SAML-CORE-2.1', new: 'SAML-CORE-2.2' }],
  ])('are refused when %s has no text, with a link to it', async (_side, input) => {
    const saml = (version: string) =>
      listed('oasis', `SAML-CORE-${version}`, 'SAML', { series: 'SAML-CORE', version });
    const unreadable = { state: 'unreadable' as const, why: 'no_text' as const };
    await startTools(
      only('oasis', [saml('2.0'), saml('2.1'), saml('2.2')], {
        texts: { 'SAML-CORE-2.0': unreadable, 'SAML-CORE-2.2': unreadable },
      }),
    );
    const id = input.old === 'SAML-CORE-2.0' ? 'SAML-CORE-2.0' : 'SAML-CORE-2.2';
    expect(await refuse(input)).toEqual(
      refused(
        'not_comparable',
        `${id} has no text to compare.`,
        `${id} has no text this server can read. Open https://oasis.test/${id}.`,
      ),
    );
  });

  it('are refused when one of several successors has no text', async () => {
    const lists = shelf();
    Object.assign(lists['ietf-rfc']?.entries?.[2] ?? {}, { supersededBy: ['RFC9110', 'RFC8174'] });
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC8174: { state: 'unreadable', why: 'no_text' },
    });
    await startTools(lists);
    expect((await refuse({ old: 'RFC 2616' })).message).toBe('RFC8174 has no text to compare.');
  });
});

describe('versions of one document', () => {
  const dated = (version: string, isLatest = false): DocumentVersion => ({
    version,
    published: version,
    url: `https://w3c.test/${version}`,
    isLatest,
  });
  const wcag = () => {
    const lists = shelf();
    Object.assign(lists.w3c ?? {}, {
      versions: { WCAG22: [dated('2024-12-12', true), dated('2023-10-05'), dated('2023-07-20')] },
      texts: {
        WCAG22: words('Third.', '2024-12-12'),
        'WCAG22@2023-10-05': words('Second.'),
        'WCAG22@2023-07-20': words('First.'),
      },
    });
    return lists;
  };

  it('can both be older ones', async () => {
    await startTools(wcag());
    const got = await compare({
      old: 'WCAG 2.2 @2023-07-20',
      new: 'WCAG 2.2 as of 2024-01',
      sections: ['1'],
    });
    expect(texts(got)).toEqual(['same_document', 'WCAG22 2023-07-20', 'WCAG22 2023-10-05']);
    expect([got.s.rows[0]?.old?.text, got.s.rows[0]?.new?.text]).toEqual(['First.', 'Second.']);
    expect(got.s.new).toEqual([
      { document: 'WCAG22', version: '2023-10-05', published: '2023-10-05' },
    ]);
    expect(got.notice).toEqual([
      'WCAG22@2023-07-20 is not the edition in force. WCAG22 (version 2024-12-12) is.',
      'WCAG22@2023-10-05 is not the edition in force. WCAG22 (version 2024-12-12) is.',
    ]);
    expect(await refuse({ old: 'WCAG22@2023-10-05', new: 'WCAG22@2023-07-20' })).toEqual(
      refused(
        'invalid_input',
        "WCAG22@2023-10-05 is later than WCAG22@2023-07-20, so it can't be old here.",
        'Pass WCAG22@2023-07-20 as old and WCAG22@2023-10-05 as new.',
      ),
    );
  });

  it('that cannot be listed are not said to be none', async () => {
    const lists = wcag();
    const { WCAG22: known } = lists.w3c?.versions ?? {};
    let error: Error | undefined = silence('api.w3.org');
    Object.assign(lists.w3c?.versions ?? {}, {
      WCAG22: () => {
        if (error) throw error;
        return known;
      },
    });
    await startTools(lists);
    const OPEN = 'The list of its versions could not be read.';
    const LATEST = 'WCAG22 is already the current text, so nothing came after it.';
    const older = (when: string) => `Pass an older version as old. To see which there are: ${when}`;
    expect(await refuse({ old: 'WCAG 2.2' })).toEqual(
      refused('invalid_input', `${LATEST} ${OPEN}`, older('Call again in a minute.')),
    );
    expect(await refuse({ old: 'WCAG 2.2', new: 'WCAG22' })).toEqual(
      refused(
        'invalid_input',
        `old and new are the same text of WCAG22. ${OPEN}`,
        older('Call again in a minute.'),
      ),
    );
    error = usedUp('api.w3.org');
    expect((await refuse({ old: 'WCAG 2.2' })).hint).toBe(
      older('The site takes no more requests until 2026-12-24 12:31 UTC. Call again then.'),
    );
    error = undefined;
    expect(await refuse({ old: 'WCAG 2.2' })).toMatchObject({
      message: `${LATEST} Its versions are 2024-12-12, 2023-10-05, 2023-07-20.`,
      hint: 'Pass an older version as old, such as WCAG22@2023-10-05.',
    });
  });

  it('start with the first one for a day before it, and the notice says so', async () => {
    await startTools(wcag());
    const got = await compare({ old: 'WCAG 2.2 @2001-01-01 §1' });
    expect(texts(got)).toEqual(['same_document', 'WCAG22 2023-07-20', 'WCAG22 2024-12-12']);
    expect(got.notice[0]).toMatch(
      /^The earliest version available is 2023-07-20\. That one was compared/,
    );
    // The place in the reference is kept.
    expect(got.s.rows.map((row) => row.old?.text)).toEqual(['First.']);
    // On that very day there is one, and nothing to say.
    expect((await compare({ old: 'WCAG 2.2 @2023-07-20' })).notice.join()).not.toContain(
      'earliest',
    );
  });

  /** A standard with the stages it went through. */
  const stages = () => {
    const stage = (version: string, published: string): DocumentVersion => ({
      version,
      published,
      url: `https://oasis.test/${version}`,
      isLatest: version === 'os',
    });
    return only(
      'oasis',
      [listed('oasis', 'MQTT-5.0', 'MQTT Version 5.0', { series: 'MQTT', version: '5.0' })],
      {
        versions: { 'MQTT-5.0': [stage('os', '2019-03-07'), stage('cs02', '2018-05-15')] },
        texts: { 'MQTT-5.0': words('Third.'), 'MQTT-5.0@cs02': words('Second.') },
      },
    );
  };

  it('that do not exist are refused, with the reference that names one and those that do', async () => {
    await startTools(stages());
    const none = 'MQTT-5.0@cs09';
    for (const input of [{ old: none }, { old: 'MQTT-5.0@cs02', new: none }]) {
      expect(await refuse(input)).toMatchObject({
        code: JsonRpcErrorCode.NotFound,
        reason: 'document_not_found',
        message: `Nothing matches "${none}". This server lists no version cs09.`,
        hint: 'Pass one of these: MQTT-5.0@os, MQTT-5.0@cs02.',
      });
    }
  });

  it('that name the latest one are the document itself', async () => {
    const world = await startTools(stages());
    expect(await refuse({ old: 'MQTT-5.0@os', new: 'MQTT-5.0' })).toEqual(
      refused(
        'invalid_input',
        'old and new are the same text of MQTT-5.0. Its versions are os, cs02.',
        'Pass an older version as old, such as MQTT-5.0@cs02.',
      ),
    );
    expect(world.asked.filter((what) => what.startsWith('read '))).toEqual([]);
  });

  it('that do exist are offered in a form that this tool takes', async () => {
    await startTools(stages());
    const { hint = '' } = await refuse({ old: 'MQTT-5.0@cs09' });
    const [offered = 'nothing'] = /MQTT\S*cs02/.exec(hint) ?? [];
    expect(texts(await compare({ old: offered }))).toEqual([
      'same_document',
      'MQTT-5.0 cs02',
      'MQTT-5.0 5.0',
    ]);
  });

  it('that only the text can show are read to see', async () => {
    const entry = listed('nist', 'SP800-53r5', 'Security and Privacy Controls', {
      series: 'SP800-53',
      seriesDefault: true,
      version: '5',
    });
    await startTools(
      only('nist', [entry], {
        texts: {
          'SP800-53r5': textOf('', [section('ac-1', 'Policy', ['x'])], { version: '5.2.0' }),
        },
      }),
    );
    // The latest text is of that version, so both sides are one text.
    expect((await refuse({ old: 'SP 800-53 Rev. 5.2.0', new: 'SP 800-53' })).message).toBe(
      'old and new are the same text of SP800-53r5.',
    );
    expect(await refuse({ old: 'SP 800-53 Rev. 5.1.1', new: 'SP 800-53' })).toEqual(
      refused(
        'document_not_found',
        'Nothing matches "SP 800-53 Rev. 5.1.1". This server lists no version 5.1.1.',
        'Pass one of these: SP800-53r5@5.2.0.',
      ),
    );
  });
});

describe('a reference', () => {
  it.each(['', ' \n'])('that is blank is refused as old: %j', async (old) => {
    const world = await startTools(shelf());
    expect(await refuse({ old, new: 'RFC 9110' })).toEqual(
      refused('invalid_input', 'old is blank. It takes one citation.'),
    );
    expect(world.asked).toEqual([]);
  });

  it('that names nothing or several is named itself, on whichever side it stands', async () => {
    await startTools(shelf());
    const covers =
      'This server does not carry ISO documents. standards_list_reference with topic bodies lists what it covers.';
    const cases: [string, ReturnType<typeof refused>][] = [
      [
        'RFC 99999',
        refused(
          'document_not_found',
          'Nothing matches "RFC 99999". The RFC index has no RFC 99999. The highest it lists is 9110, and numbers are assigned before they are published.',
        ),
      ],
      [
        'ISO 27001',
        refused(
          'document_not_found',
          '"ISO 27001" is not in a collection this server carries.',
          covers,
        ),
      ],
      [
        'BCP 14',
        refused('ambiguous_document', '"BCP 14" names several documents: RFC2119, RFC8174.'),
      ],
    ];
    for (const [reference, expected] of cases) {
      expect(await refuse({ old: reference })).toEqual(expected);
      expect(await refuse({ old: 'RFC 2616', new: reference })).toEqual(expected);
    }
    // One of those that the message lists can be compared, though not with the other.
    expect((await refuse({ old: 'RFC2119', new: 'RFC8174' })).reason).toBe('not_comparable');
  });

  it.each([
    ['curly quotation marks and white space', ' \u201cRFC\u00a02616\u201d '],
    ['a full stop', 'RFC 2616.'],
    ['a link with a place in it', 'https://www.rfc-editor.org/rfc/rfc2616#section-10.5.4'],
    ['a sign before a place', 'RFC 2616 \u00a7 10.5.4'],
  ])('is read when it is pasted with %s', async (_what, old) => {
    await startTools(shelf());
    const got = await compare({
      old,
      new: old.replace('2616', '9110').replace('10.5.4', '15.6.4'),
    });
    expect(texts(got)).toEqual(['replaced_by', 'RFC2616 1999-06', 'RFC9110 2022-06']);
    const isPlace = old.includes('10.5.4');
    expect(got.s.total).toBe(isPlace ? 1 : got.s.rows.length);
    expect(got.s.rows[0]?.old?.text !== undefined).toBe(isPlace);
  });

  it('can be a name that another publisher has too, when its list could not be read', async () => {
    const lists = shelf();
    Object.assign(lists.w3c ?? {}, { fails: 'error' });
    await startTools(lists);
    const title = 'Hypertext Transfer Protocol -- HTTP/1.1';
    const { notice, s } = await compare({ old: title, new: 'HTTP Semantics', limit: 301 });
    expect([s.old.document, s.new[0]?.document]).toEqual(['RFC2616', 'RFC9110']);
    // Once, though both references are names. First what was compared, then the documents, then the limit.
    expect(notice).toEqual([
      'The W3C list could not be read. It may hold another document with this name.',
      'An added or removed section may have been renamed, split, or merged.',
      'RFC2616 was replaced by RFC9110.',
      'limit 301 was lowered to 300, the most one call returns.',
    ]);
    for (const input of [
      { old: title, new: 'RFC9110' },
      { old: 'RFC2616', new: 'HTTP Semantics' },
    ]) {
      expect((await compare(input)).notice[0]).toContain('The W3C list could not be read.');
    }
    expect((await compare({ old: 'RFC2616', new: 'RFC9110' })).notice.join()).not.toContain('W3C');
  });
});

describe('a WHATWG standard', () => {
  const [MAY, NOW_ON] = ['b1'.repeat(20), 'a2'.repeat(20)];
  const COMMITS = [
    {
      title: 'Reject "*" in hosts',
      text: 'Tests: https://github.com/x/1\n\n* `a` *',
      url: 'https://github.test/c/2',
    },
    { title: 'Editorial: fix a typo', text: '', url: 'https://github.test/c/1' },
  ];
  const url = (more: Partial<FakeList> = {}) =>
    only(
      'whatwg',
      [
        listed('whatwg', 'whatwg-url', 'URL Standard', {
          series: 'whatwg-url',
          seriesDefault: true,
          published: '2026-12-20',
        }),
      ],
      {
        versionAt: async (_, date) =>
          date < '2017-01-01'
            ? undefined
            : {
                version: date > '2026-12-10' ? NOW_ON : MAY,
                published: date > '2026-12-10' ? '2026-12-11' : '2026-05-30',
                url: 'https://url.test/commit',
                isLatest: false,
              },
        versions: { 'whatwg-url': [{ version: NOW_ON, url: 'https://url.test/', isLatest: true }] },
        statedChanges: async () => ({
          changes: COMMITS,
          more: 'https://github.test/compare?a=1&b=(2)',
        }),
        texts: {
          'whatwg-url': words('Of today.', NOW_ON),
          [`whatwg-url@${MAY}`]: words('Of May.', MAY),
          [`whatwg-url@${NOW_ON}`]: words('Of today.', NOW_ON),
        },
        ...more,
      },
    );

  it('is compared with its text on a day, and with what was committed since', async () => {
    const world = await startTools(url());
    const got = await compare({ old: 'URL Standard as of 2026-06-01', sections: ['1'] });
    expect(texts(got)).toEqual(['same_document', `whatwg-url ${MAY}`, `whatwg-url ${NOW_ON}`]);
    expect(got.s.old.published).toBe('2026-05-30');
    expect([got.s.rows[0]?.old?.text, got.s.rows[0]?.new?.text]).toEqual(['Of May.', 'Of today.']);
    expect(got.s.stated_changes).toEqual(COMMITS);
    expect(got.s.stated_changes_url).toBe('https://github.test/compare?a=1&b=(2)');
    expect(got.notice).toEqual([`whatwg-url@${MAY} is not the edition in force. whatwg-url is.`]);
    expect(world.asked).toEqual(
      expect.arrayContaining([`read whatwg-url@${MAY}`, `changes ${MAY} ${NOW_ON}`]),
    );
  });

  it('adds a notice when stated_changes was cut at a limit, and not otherwise', async () => {
    await startTools(
      url({
        statedChanges: async () => ({
          changes: COMMITS,
          limited: { count: 100, oldest: '2026-11-17' },
          more: 'https://github.test/compare/old...new',
        }),
      }),
    );
    const got = await compare({ old: 'URL Standard as of 2026-06-01', sections: ['1'] });
    expect(got.notice).toContain(
      "The publisher's list was read only for the newest 100 commits, back to 2026-11-17. The earlier ones are at stated_changes_url.",
    );
  });

  it('is one text when it has not changed since that day', async () => {
    const world = await startTools(url());
    expect((await refuse({ old: 'URL Standard as of 2026-12-22' })).message).toBe(
      'whatwg-url is already the current text, so nothing came after it.',
    );
    expect(world.asked.filter((what) => what.startsWith('read '))).toEqual([]);
    // The list has a later date than the text, so that only reading both shows it.
    expect(await refuse({ old: 'URL Standard as of 2026-12-15' })).toMatchObject({
      reason: 'invalid_input',
      message: 'old and new are the same text of whatwg-url.',
    });
    expect(world.asked).toContain(`read whatwg-url@${NOW_ON}`);
  });

  it('is compared as it was read when its publisher cannot be asked again', async () => {
    const lists = url();
    await startTools(lists);
    const input: Input = { old: 'URL Standard as of 2026-06-01' };
    const checked = await compare(input);
    Object.assign(lists.whatwg?.texts ?? {}, {
      'whatwg-url': () => {
        throw silence('url.spec.whatwg.org');
      },
    });
    vi.setSystemTime(NOW + 2 * DAY_MS);
    const got = await compare(input);
    expect(got.s.rows).toEqual(checked.s.rows);
    const UNCHECKED =
      'whatwg-url could not be checked with WHATWG just now. This is its text as read on 2026-12-24.';
    expect(checked.notice).not.toContain(UNCHECKED);
    // Said of that side alone: the older text can't change.
    expect(got.notice.filter((each) => each.includes('could not be checked'))).toEqual([UNCHECKED]);
  });

  it('cannot be had for a day while the site that knows its commits takes no more requests', async () => {
    const isClosed = () =>
      Promise.reject(
        serviceUnavailable('GitHub takes no more requests.', {
          reason: 'source_unavailable',
          retryAt: '2026-12-24T12:41:07.000Z',
        }),
      );
    await startTools(url({ versionAt: isClosed }));
    expect(await refuse({ old: 'URL Standard as of 2026-06-01' })).toEqual({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'source_unavailable',
      message:
        'The versions of whatwg-url could not be read, so "URL Standard as of 2026-06-01" could not be looked up.',
      hint: 'Name a commit or a Review Draft in place of the date, such as URL Standard @2026-07, or call again after 2026-12-24 12:42 UTC.',
      retryable: true,
    });
    // A commit needs no request there.
    // One that no record names has no date, and is older than the text of today all the same.
    expect((await refuse({ old: 'URL Standard', new: `URL Standard @${MAY}` })).message).toBe(
      `whatwg-url is later than whatwg-url@${MAY}, so it can't be old here.`,
    );
    const got = await compare({ old: `URL Standard @${MAY}` });
    expect(texts(got)[1]).toBe(`whatwg-url ${MAY}`);
  });
});

describe('stated_changes', () => {
  const UNREAD = "The publisher's list of changes could not be read, so stated_changes is empty.";
  const RELATION = 'Relationship to RFC 7231';

  it('are what the newer text says in its own sections of changes', async () => {
    const lists = shelf();
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC9110: textOf('', [
        section('1', RELATION, ['It obsoletes that.', '* One change *']),
        section('2', 'Relationship to RFC 2119', ['Its words are used.']),
        section('B', 'Changes from Previous RFCs', [], { role: 'changes' }),
        section('B.1', 'Changes from RFC 7231', ['Clarified.'], { role: 'changes' }),
      ]),
      RFC7231: textOf('', [
        section('B', 'Changes from RFC 2616', ['Old news.'], { role: 'changes' }),
      ]),
    });
    await startTools(lists);
    const got = await compare({ old: 'RFC 7231' });
    expect(got.s.stated_changes).toEqual([
      {
        title: `1 ${RELATION}`,
        url: 'https://text.test/#section-1',
        text: 'It obsoletes that.\n\n* One change *',
      },
      {
        title: 'B.1 Changes from RFC 7231',
        url: 'https://text.test/#section-B.1',
        text: 'Clarified.',
      },
    ]);
    expect(got.s).not.toHaveProperty('stated_changes_url');
    // To another document it is no list of changes.
    const other = await compare({ old: 'RFC 2616', new: 'RFC 9110' });
    expect(other.s.stated_changes.map(({ title }) => title)).toEqual(['B.1 Changes from RFC 7231']);
  });

  /** Two editions whose publisher keeps a list of changes, and three sections that differ. */
  const editions = (statedChanges: NonNullable<FakeList['statedChanges']>) => {
    const graphql = (version: string, more: object = {}) =>
      listed('graphql', `GRAPHQL-${version}`, 'GraphQL', { series: 'GRAPHQL', version, ...more });
    const text = (word: string) =>
      textOf(
        '',
        ['1', '2', '3'].map((id) => section(id, `Part ${id}`, [word])),
      );
    return only('graphql', [graphql('2026-09', { seriesDefault: true }), graphql('2021-10')], {
      statedChanges,
      texts: { 'GRAPHQL-2021-10': text('Old.'), 'GRAPHQL-2026-09': text('New.') },
    });
  };
  const LOG = { title: 'Changelog', url: 'https://graphql.test/log', text: 'All of it.' };

  const notes = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      title: `Change ${i}`,
      text: `Paragraph ${i}.\n\nStill in entry ${i}.`,
      url: `https://graphql.test/log#${i}`,
    }));

  it('keeps every publisher entry in order independently of the row limit', async () => {
    await startTools(editions(async () => ({ changes: notes(3) })));
    const got = await compare({ old: 'GRAPHQL-2021-10', limit: 1 });
    expect(got.s.rows).toHaveLength(1);
    expect(got.s.stated_changes.map(({ title }) => title)).toEqual([
      'Change 0',
      'Change 1',
      'Change 2',
    ]);
    expect(got.s.stated_changes[2]?.text).toBe('Paragraph 2.\n\nStill in entry 2.');
  });

  it('are asked for once, and come on the first page', async () => {
    const world = await startTools(editions(async () => ({ changes: [LOG] })));
    const input: Input = { old: 'GRAPHQL-2021-10', limit: 2 };
    const first = await compare(input);
    expect(first.s.stated_changes).toEqual([LOG]);
    const second = await compare({ ...input, cursor: first.s.next_cursor });
    expect(changes(second)).toEqual(['changed 3 3 anchor']);
    expect(second.s.stated_changes).toEqual([]);
    expect(world.asked.filter((what) => what.startsWith('changes'))).toHaveLength(1);
  });

  it('pages publisher entries independently and never re-reads them for a row cursor', async () => {
    const world = await startTools(editions(async () => ({ changes: notes(13) })));
    const input = { old: 'GRAPHQL-2021-10', limit: 1 };
    const first = await compare(input);
    expect(first.s.stated_changes).toHaveLength(10);
    expect(first.s).toMatchObject({
      stated_changes_total: 13,
      stated_changes_next_offset: 10,
      stated_changes_url: 'https://graphql.test/log#10',
    });
    expect(first.notice.join(' ')).toContain('stated_changes_offset 10');
    const last = await compare({
      ...input,
      stated_changes_offset: '10',
      stated_changes_limit: ' ',
    });
    expect(last.s.stated_changes.map(({ title }) => title)).toEqual([
      'Change 10',
      'Change 11',
      'Change 12',
    ]);
    expect(last.s.stated_changes_total).toBe(13);
    expect(last.s).not.toHaveProperty('stated_changes_next_offset');
    expect(last.s.stated_changes_url).toBe('https://graphql.test/log#0');
    expect(last.s.rows).toEqual(first.s.rows);
    const row = await compare({
      ...input,
      cursor: first.s.next_cursor,
      stated_changes_offset: 8,
      stated_changes_limit: 1,
    });
    expect(changes(row)).toEqual(['changed 2 2 anchor']);
    expect(row.s.stated_changes).toEqual([]);
    expect(row.s).not.toHaveProperty('stated_changes_total');
    expect(row.s).not.toHaveProperty('stated_changes_next_offset');
    expect(world.asked.filter((what) => what.startsWith('changes'))).toHaveLength(2);
  });

  it('omits a long account on request and distinguishes a past-end offset', async () => {
    await startTools(editions(async () => ({ changes: [LOG] })));
    const input = { old: 'GRAPHQL-2021-10' };
    const omitted = await compare({
      ...input,
      stated_changes_limit: '0',
      stated_changes_offset: '',
    });
    expect(omitted.s).toMatchObject({
      stated_changes: [],
      stated_changes_total: 1,
      stated_changes_url: 'https://graphql.test/log',
    });
    expect(omitted.s).not.toHaveProperty('stated_changes_next_offset');
    expect(omitted.notice.join(' ')).toContain('positive stated_changes_limit');
    for (const offset of [1, 2]) {
      const past = await compare({ ...input, stated_changes_offset: offset });
      expect(past.s).toMatchObject({
        stated_changes: [],
        stated_changes_total: 1,
        stated_changes_url: 'https://graphql.test/log',
      });
      expect(past.s).not.toHaveProperty('stated_changes_next_offset');
      expect(past.notice.join(' ')).toContain(`stated_changes_offset ${offset} is past the end`);
    }
  });

  it('clamps only the publisher window and retains the link to the complete list', async () => {
    await startTools(
      editions(async () => ({ changes: notes(202), more: 'https://graphql.test/all' })),
    );
    for (const size of [200, 201]) {
      const got = await compare({
        old: 'GRAPHQL-2021-10',
        stated_changes_limit: size,
        stated_changes_offset: 1,
      });
      expect(got.s.rows).toHaveLength(3);
      expect(got.s.stated_changes).toHaveLength(200);
      expect(got.s.stated_changes.at(-1)?.title).toBe('Change 200');
      expect(got.s).toMatchObject({
        stated_changes_next_offset: 201,
        stated_changes_total: 202,
        stated_changes_url: 'https://graphql.test/all',
      });
      expect(
        got.notice.some((n) => n.includes('stated_changes_limit 201 was lowered to 200')),
      ).toBe(size === 201);
    }
  });

  it.each(['stated_changes_limit', 'stated_changes_offset'])('rejects invalid %s', (field) => {
    for (const value of [-1, 0.5, 'many']) {
      expect(
        standardsCompareVersions.input.safeParse({ old: 'RFC 1', [field]: value }).success,
      ).toBe(false);
    }
  });

  it('are said to be missing when they could not be read, which is not that there are none', async () => {
    let isDown = true;
    await startTools(
      editions(async () => {
        if (isDown) throw silence('graphql.org');
        return { changes: [] };
      }),
    );
    const got = await compare({ old: 'GRAPHQL-2021-10' });
    expect(got.s).toMatchObject({ total: 3, stated_changes: [] });
    expect(got.s).not.toHaveProperty('stated_changes_total');
    expect(got.notice[0]).toBe(UNREAD);
    isDown = false;
    const again = await compare({ old: 'GRAPHQL-2021-10' });
    expect(again.s.stated_changes).toEqual([]);
    expect(again.s.stated_changes_total).toBe(0);
    expect(again.notice).not.toContain(UNREAD);
  });

  it('hold up the rows for 12 seconds at most', async () => {
    const isAsked = Promise.withResolvers<void>();
    await startTools(
      editions((_old, _new, io) => {
        isAsked.resolve();
        return forever(io);
      }),
      { isTimeHeld: true },
    );
    let isDone = false;
    const pending = compare({ old: 'GRAPHQL-2021-10' }).finally(() => {
      isDone = true;
    });
    await isAsked.promise;
    await vi.advanceTimersByTimeAsync(11_999);
    expect(isDone).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const got = await pending;
    expect(got.s.total).toBe(3);
    expect(got.notice[0]).toBe(UNREAD);
  });

  it('are those of all successors that could be read', async () => {
    const graphql = (id: string, supersededBy: string[] = []) =>
      listed('graphql', id, `Standard ${id}`, { supersededBy });
    await startTools(
      only(
        'graphql',
        [
          graphql('GQL-1', ['GQL-2', 'GQL-3', 'GQL-4']),
          ...['GQL-2', 'GQL-3', 'GQL-4'].map((id) => graphql(id)),
        ],
        {
          statedChanges: async (_, { entryId }) => {
            if (entryId === 'GQL-3') throw silence('graphql.org');
            return {
              changes: [{ ...LOG, title: entryId }],
              more: `https://graphql.test/${entryId}`,
            };
          },
        },
      ),
    );
    const got = await compare({ old: 'GQL-1' });
    expect(got.s.stated_changes.map(({ title }) => title)).toEqual(['GQL-2', 'GQL-4']);
    expect(got.s).not.toHaveProperty('stated_changes_total');
    expect(got.s.stated_changes_url).toBe('https://graphql.test/GQL-2');
    expect(got.notice).toContain(
      "One of the publisher's lists of changes could not be read, so stated_changes has only the others.",
    );
  });
});

describe('a text that is kept as several pages', () => {
  const pages = (word: string) => [
    onPage('basic', 'Overview', [word]),
    onPage('server', 'Server', [word]),
    onPage('server#names', 'Names', ['Same.']),
    onPage('client', 'Client', ['Same.']),
  ];
  const [OLD, NEW] = ['2025-06-18', '2025-11-25'];
  /** Two editions of MCP, with what a read of each gives. */
  const mcp = (old: Parameters<typeof edition>[2], newer: Parameters<typeof edition>[2]) => {
    const [first, second] = [edition(OLD, pages('Old.'), old), edition(NEW, pages('New.'), newer)];
    const later = { newerInSeries: [second.entry.id], editionInForce: second.entry.id };
    return only(
      'mcp',
      [
        { ...first.entry, ...later },
        { ...second.entry, seriesDefault: true },
      ],
      {
        texts: { [first.entry.id]: first.text, [second.entry.id]: second.text },
      },
    );
  };
  const some =
    (word: string, ...wanted: number[]) =>
    () =>
      textOf(
        '',
        pages(word).filter((_, i) => wanted.includes(i)),
        { partial: true },
      );
  const NOT_WHOLE = (names: string) =>
    `Not every page of ${names} could be read, so a section on one of those pages can look added or removed.`;

  it('is read whole on both sides', async () => {
    await startTools(mcp(undefined, undefined));
    const got = await compare({ old: `MCP ${OLD}` });
    expect(changes(got)).toEqual(['changed basic basic anchor', 'changed server server anchor']);
    expect(got.s.counts.unchanged).toBe(2);
    expect(got.notice.join()).not.toContain('page');
  });

  it('can lack some, and the notice says of which side', async () => {
    await startTools(mcp(undefined, some('New.', 0, 1, 2)));
    const got = await compare({ old: `MCP ${OLD}` });
    // It is on the page that did not come.
    expect(changes(got)).toContain('removed client -');
    expect(got.notice).toContain(NOT_WHOLE(`MCP-${NEW}`));
    // A page that is there says what it says.
    const gone = await compare({ old: `MCP ${OLD}`, sections: ['client', 'Teapots', 'Kettles'] });
    expect(gone.s.not_found).toEqual([
      { section: 'Teapots', reason: 'not_read', nearest: [] },
      { section: 'Kettles', reason: 'not_read', nearest: [] },
    ]);
    expect(gone.notice).toContain(
      'Not every page could be read, so 2 of the sections were not checked. Call again in a minute.',
    );
    expect(gone.notice.join()).not.toContain('not found');
  });

  it('is asked for a section on the side that the address names', async () => {
    await startTools(mcp(some('Old.', 0, 1), some('New.', 0, 1, 2, 3)));
    const { notice, s } = await compare({ old: `MCP ${OLD}`, sections: ['Teapots'] });
    expect(s.not_found).toMatchObject([{ section: 'Teapots', reason: 'not_read' }]);
    expect(notice).toContain(
      'Not every page could be read, so 1 of the sections was not checked. Call again in a minute.',
    );
    expect(notice).toContain(NOT_WHOLE(`MCP-${OLD} and MCP-${NEW}`));
  });

  it('whose other side is whole has a section that is not in that one', async () => {
    await startTools(mcp(undefined, some('New.', 0)));
    const { s } = await compare({ old: `MCP ${OLD}`, sections: [`MCP ${OLD} Teapots`] });
    expect(s.not_found.map(({ reason }) => reason)).toEqual(['not_in_document']);
  });
});

describe('a call that cannot be finished', () => {
  const lists = (rfc9110: NonNullable<FakeList['texts']>[string]) => {
    const all = shelf();
    Object.assign(all['ietf-rfc']?.texts ?? {}, { RFC9110: rfc9110 });
    return all;
  };

  it('names the publisher that failed, and works once that is back', async () => {
    let isDown = true;
    await startTools(
      lists(() => {
        if (isDown) throw silence('www.rfc-editor.org');
        return words('New.');
      }),
    );
    expect(await refuse({ old: 'RFC 2616' })).toEqual({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'source_unavailable',
      message: 'www.rfc-editor.org did not answer.',
      hint: GENERAL_HINTS.source_unavailable,
      retryable: true,
    });
    isDown = false;
    expect(texts(await compare({ old: 'RFC 2616' }))[0]).toBe('replaced_by');
  });

  it('says when a site takes requests again, where a used-up limit stopped it', async () => {
    await startTools(
      lists(() => {
        throw usedUp('www.rfc-editor.org');
      }),
    );
    expect(await refuse({ old: 'RFC 2616' })).toMatchObject({
      reason: 'source_unavailable',
      hint: 'The site takes no more requests until 2026-12-24 12:31 UTC. Call again then.',
      retryable: true,
    });
  });

  it('ends after 40 seconds of reading, which goes on for the next call', async () => {
    const { promise, resolve } = Promise.withResolvers<ReturnType<typeof words>>();
    const world = await startTools(
      lists(() => promise),
      { isTimeHeld: true },
    );
    const isAsked = world.until('read RFC9110');
    let isDone = false;
    const pending = refuse({ old: 'RFC 2616' }).finally(() => {
      isDone = true;
    });
    await isAsked;
    await vi.advanceTimersByTimeAsync(39_999);
    expect(isDone).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'source_unavailable',
      message: 'RFC9110 could not be read from IETF in time.',
      hint: 'It is still being read. Call again in a minute.',
      retryable: true,
    });
    resolve(words('New.'));
    expect(texts(await compare({ old: 'RFC 2616' }))[0]).toBe('replaced_by');
    expect(world.asked.filter((what) => what === 'read RFC9110')).toHaveLength(1);
  });

  it('does not say that a read is under way when no time was left to begin one', async () => {
    const all = shelf();
    const versions = all.w3c?.versions ?? {};
    Object.assign(all.w3c ?? {}, {
      versions: {
        get WCAG22() {
          vi.setSystemTime(NOW + 41_000);
          return versions.WCAG22;
        },
      },
    });
    const world = await startTools(all);
    expect(await refuse({ old: 'WCAG 2.2 @2023-10-05' })).toMatchObject({
      message: 'WCAG22 could not be read from W3C in time.',
      hint: GENERAL_HINTS.source_unavailable,
    });
    expect(world.asked.filter((what) => what.startsWith('read '))).toEqual([]);
  });

  it.each(['a text', 'the list of changes'])(
    "ends with the caller's own reason while %s is read",
    async (what) => {
      const stopped: unknown[] = [];
      const isAsked = Promise.withResolvers<void>();
      const hang = (io: Parameters<typeof forever>[0]) => {
        io.signal.addEventListener('abort', () => stopped.push(io.signal.reason));
        isAsked.resolve();
        return forever(io);
      };
      const all = what === 'a text' ? lists((_, io) => hang(io)) : lists(words('New.'));
      if (what !== 'a text') {
        Object.assign(all['ietf-rfc'] ?? {}, {
          statedChanges: (_: unknown, __: unknown, io: Parameters<typeof forever>[0]) => hang(io),
        });
      }
      await startTools(all);
      const caller = new AbortController();
      const pending = refusal(
        standardsCompareVersions,
        { old: 'RFC 2616' },
        {
          context: { signal: caller.signal },
        },
      );
      await isAsked.promise;
      const reason = new Error('The user pressed stop.');
      caller.abort(reason);
      expect(await pending).toEqual({
        code: JsonRpcErrorCode.RequestCancelled,
        message: 'The user pressed stop.',
      });
      expect(stopped).toEqual([reason]);
    },
  );
});
