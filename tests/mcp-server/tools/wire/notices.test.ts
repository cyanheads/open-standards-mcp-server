/**
 * @fileoverview The sentences about a document, each with its exact words: for one document and for several, and for results that show its standing and those that don't.
 * @module tests/mcp-server/tools/wire/notices
 */

import { describe, expect, it } from 'vitest';
import type {
  BodyId,
  Currency,
  DocumentRef,
  ParsedDocument,
} from '../../../../src/domain/model.js';
import type { ShownDocument } from '../../../../src/mcp-server/tools/wire/document-card.js';
import {
  deferredListNotice,
  documentNotices,
  lateListNotices,
  Notices,
  noticeTrailer,
  unreadListNotices,
} from '../../../../src/mcp-server/tools/wire/notices.js';
import type { ListStatus } from '../../../../src/services/catalog/catalog-service.js';
import { readBack } from '../read-back.js';

const CHECKED_AT = '2026-12-24T06:00:00.000Z';

const ref = (document: string, more: Partial<DocumentRef> = {}): DocumentRef => ({
  document,
  title: `Title of ${document}`,
  url: `https://x.test/${document}`,
  ...more,
});

interface Case extends Partial<Omit<ShownDocument, 'currency' | 'entry'>> {
  body?: BodyId;
  currency?: Partial<Currency>;
  entry?: Partial<ShownDocument['entry']>;
}

/** A current document whose text is stored. */
function shown(id: string, { body = 'ietf', currency, entry, ...more }: Case = {}): ShownDocument {
  const standing: Currency = {
    isCurrent: true,
    isDraft: false,
    status: 'Proposed Standard',
    supersededBy: [],
    updatedBy: [],
    newerInSeries: [],
    checkedAt: CHECKED_AT,
    ...currency,
  };
  return {
    attribution: { credit: '', licence: '', licenceUrl: '' },
    currency: standing,
    entry: {
      id,
      aliases: [],
      body,
      currency: standing,
      indexable: true,
      textUrl: `https://x.test/${id}.txt`,
      title: `Title of ${id}`,
      url: `https://x.test/${id}`,
      ...entry,
    },
    hasPage: false,
    ...more,
  };
}

const said = (documents: ShownDocument[], showsStanding = false, lists: ListStatus[] = []) =>
  documentNotices(documents, { lists, showsStanding });

const draft = (id: string) => ref(id, { isDraft: true, status: 'Working Draft' });

describe('the standing of a document', () => {
  it.each<[name: string, document: ShownDocument, notice: string]>([
    [
      'replaced by one',
      shown('RFC7231', { currency: { isCurrent: false, supersededBy: [ref('RFC9110')] } }),
      'RFC7231 was replaced by RFC9110.',
    ],
    [
      'replaced by three, one of them outside the catalog, with a later edition as well',
      shown('RFC2616', {
        currency: {
          isCurrent: false,
          supersededBy: [
            ref('RFC9110'),
            ref('RFC9111'),
            { title: 'A Book', url: 'https://b.test/' },
          ],
          newerInSeries: [ref('RFC9999', { inForce: true })],
        },
      }),
      'RFC2616 was replaced by RFC9110, RFC9111, and A Book.',
    ],
    [
      'not the edition in force',
      shown('ECMA262-2015', {
        body: 'ecma',
        currency: {
          isCurrent: false,
          newerInSeries: [ref('ECMA262-2026', { inForce: true }), ref('ECMA262-2025')],
        },
      }),
      'ECMA262-2015 is not the edition in force. ECMA262-2026 is.',
    ],
    [
      'an older version of the latest one',
      shown('WCAG22', {
        body: 'w3c',
        version: { version: '2023-10-05', url: 'https://w.test/', isLatest: false },
        currency: {
          isCurrent: false,
          newerInSeries: [ref('WCAG22', { version: '2024-12-12', inForce: true })],
        },
      }),
      'WCAG22@2023-10-05 is not the edition in force. WCAG22 (version 2024-12-12) is.',
    ],
    [
      'withdrawn, with nothing named after it',
      shown('SP800-1', { currency: { isCurrent: false, status: 'Withdrawn' } }),
      'SP800-1 is Withdrawn. The publisher names no replacement.',
    ],
    [
      'expired, with a newer draft',
      shown('draft-y-00', {
        currency: {
          isCurrent: false,
          isDraft: true,
          status: 'Expired',
          newerInSeries: [draft('draft-y-01')],
        },
      }),
      'draft-y-00 is Expired. A newer draft exists: draft-y-01.',
    ],
    [
      'updated by one',
      shown('RFC2119', { currency: { updatedBy: [ref('RFC8174')] } }),
      'RFC8174 changes RFC2119. Its changes are not in this text. Read it too before relying on RFC2119.',
    ],
    [
      'updated by three',
      shown('RFC5280', {
        currency: { updatedBy: [ref('RFC6818'), ref('RFC8398'), ref('RFC9549')] },
      }),
      'RFC6818, RFC8398, and RFC9549 change RFC5280. Their changes are not in this text. Read them too before relying on RFC5280.',
    ],
    [
      'updated by a replaced document beside a current one',
      shown('RFC3986', {
        currency: {
          updatedBy: [
            ref('RFC7320', { status: 'Best Current Practice', isCurrent: false }),
            ref('RFC8820'),
          ],
        },
      }),
      'RFC7320 (no longer current) and RFC8820 change RFC3986. Their changes are not in this text. Read them too before relying on RFC3986.',
    ],
    [
      'current beside a later one',
      shown('WCAG21', { currency: { newerInSeries: [ref('WCAG22'), draft('wcag-3.0')] } }),
      'The publisher has not replaced WCAG21. A later version exists: WCAG22.',
    ],
    [
      'current beside two later ones',
      shown('WCAG20', { currency: { newerInSeries: [ref('WCAG22'), ref('WCAG21')] } }),
      'The publisher has not replaced WCAG20. Later versions exist: WCAG22 and WCAG21.',
    ],
    [
      'the latest, with a draft after it',
      shown('WCAG22', { currency: { newerInSeries: [draft('wcag-3.0')] } }),
      'WCAG22 is the latest published version. A newer draft exists: wcag-3.0.',
    ],
    [
      'a draft with newer drafts',
      shown('css-grid-2', {
        currency: { isDraft: true, newerInSeries: [draft('css-grid-3'), draft('css-grid-4')] },
      }),
      'Newer drafts of css-grid-2 exist: css-grid-3 and css-grid-4.',
    ],
  ])('%s', (_name, document, notice) => {
    expect(said([document])).toEqual([notice]);
    // Where rows and cards show it, it is not said again.
    expect(said([document], true)).toEqual([]);
  });

  it.each<[currency: Partial<Currency>, end: string]>([
    [{ isCurrent: undefined, isDraft: undefined } as never, 'current or a draft'],
    [{ isCurrent: undefined } as never, 'current'],
    [{ isDraft: undefined } as never, 'a draft'],
  ])('is said to be unknown in every result: %j', (currency, end) => {
    const odd = shown('ODD-1', { currency: { status: 'Candidate', ...currency } });
    const notice = `"Candidate" is not a status this server knows, so it does not say whether ODD-1 is ${end}.`;
    expect(said([odd])).toEqual([notice]);
    expect(said([odd], true)).toEqual([notice]);
  });

  it('is not said of a plain document', () => {
    expect(said([shown('RFC9110')])).toEqual([]);
  });
});

describe('the text of a document', () => {
  it.each<[name: string, document: ShownDocument, notice: string]>([
    [
      'from pages of a PDF, in any order',
      shown('FIPS186-5', {
        body: 'oasis',
        blocks: [9, 5, 3, 6, 7, 5, 12].map((page) => ({ page, text: 'x' })),
      }),
      'The text of FIPS186-5 was extracted from a PDF. Check pages 3, 5 to 7, 9, and 12 of the file before quoting a table, a formula, or a line break.',
    ],
    [
      'with characters that were lost',
      shown('X-1', { blocks: [{ text: 'fine' }, { text: 'lost \uFFFD' }] }),
      'Some characters in the text of X-1 could not be read. Open the link to see them.',
    ],
    [
      "with the publisher's own note",
      shown('X-1', { entry: { publisherNote: 'Beware.' } }),
      'The publisher prints a note about X-1. Read publisher_note before relying on it.',
    ],
    [
      'whose page was not read',
      shown('SP800-207', { body: 'nist' }),
      "The publisher's page for SP800-207 was not read, so a replacement named there would not show. standards_get_documents with this reference alone reads it.",
    ],
    [
      'whose page could not be read',
      shown('SP800-207', { body: 'nist', isChecked: false }),
      "The publisher's page for SP800-207 could not be read, so a replacement named there would not show. Call again in a minute.",
    ],
    [
      'that has none',
      shown('X-1', { why: 'no_text' }),
      'X-1 has no text this server can read: the publisher offers none in a form it reads. Open the link.',
    ],
    [
      'that is too large',
      shown('X-1', { why: 'too_large' }),
      'X-1 has no text this server can read: the file is larger than this server takes. Open the link.',
    ],
    [
      'that is too long',
      shown('X-1', { why: 'too_long' }),
      'X-1 has no text this server can read: it has more pages than this server takes. Open the link.',
    ],
    [
      'whose link is broken',
      shown('X-1', { why: 'broken_link' }),
      "X-1 has no text this server can read: the publisher's link is broken. Its url may still lead to it.",
    ],
    [
      'whose link was found broken by an earlier call',
      shown('X-1', { stored: { state: 'unreadable', error: 'broken_link' } as never }),
      "X-1 has no text this server can read: the publisher's link is broken. Its url may still lead to it.",
    ],
  ])('%s', (_name, document, notice) => {
    expect(said([document])).toEqual([notice]);
    expect(said([document], true)).toEqual([notice]);
  });

  it.each<[why: ParsedDocument['lacksChapters'], end: string]>([
    ['no_text', 'the publisher offers none in a form it reads. Open the link for them.'],
    ['too_large', 'the file is larger than this server takes. Open the link for them.'],
    ['too_long', 'it has more pages than this server takes. Open the link for them.'],
    ['broken_link', "the publisher's link is broken. Its url may still lead to them."],
  ])('without the chapters around its controls says so, and why: %s', (lacksChapters, end) => {
    const text = { lacksChapters, stamp: { readAt: CHECKED_AT }, version: '5.2.0' };
    const notice = `This server has only the controls of SP800-53r5, not its chapters and appendices: ${end}`;
    // Of a text that was opened, and of one that a search found.
    for (const known of [{ document: text }, { stored: text }]) {
      const controls = shown('SP800-53r5', known as Case);
      expect(said([controls])).toEqual([notice]);
      expect(said([controls], true)).toEqual([notice]);
    }
  });

  // The URL Standard prints the character to say what a parser does with it.
  it('says nothing of a U+FFFD that a block names', () => {
    const blocks = [{ text: 'If domain has a U+FFFD (\uFFFD), then return failure.' }];
    expect(said([shown('X-1', { blocks })])).toEqual([]);
    expect(said([shown('X-1', { blocks: [...blocks, { text: 'lost \uFFFD' }] })])).toEqual([
      'Some characters in the text of X-1 could not be read. Open the link to see them.',
    ]);
  });

  it('has both warnings about a page whose characters were lost', () => {
    const blocks = [
      { page: 2, text: 'fine' },
      { page: 4, text: 'lost \uE000' },
    ];
    expect(said([shown('X-1', { blocks })])).toEqual([
      'The text of X-1 was extracted from a PDF. Check pages 2 and 4 of the file before quoting a table, a formula, or a line break.',
      'Some characters on page 4 of X-1 could not be read. Open the link to see them.',
    ]);
  });

  it('needs no page of the publisher once a replacement is known or the page was read', () => {
    const replaced = shown('SP800-1', {
      body: 'nist',
      currency: { isCurrent: false, supersededBy: [ref('SP800-2')] },
    });
    const read = shown('SP800-2', { body: 'nist', entry: { detailReadAt: CHECKED_AT } });
    expect(said([replaced, read], true)).toEqual([]);
  });
});

const list = (more: Partial<ListStatus> = {}): ListStatus => ({
  bodies: ['ietf'],
  gives: ['entries'],
  isLate: true,
  list: 'ietf-rfc',
  readAt: CHECKED_AT,
  ...more,
});
const LATE =
  'The IETF list was last read on 2026-12-24. What it says of whether a document is current may be out of date.';

describe('a late list', () => {
  it('is named once for all of its documents, and only for its own', () => {
    const elsewhere = shown('draft-x', { currency: { checkedAt: '2026-12-24T07:00:00.000Z' } });
    const two = [shown('RFC1'), shown('RFC2')];
    expect(said([...two, elsewhere], true, [list()])).toEqual([LATE]);
    expect(said([elsewhere], true, [list()])).toEqual([]);
    expect(said(two, true, [list({ isLate: false })])).toEqual([]);
    expect(said(two, true, [list({ bodies: ['w3c'] })])).toEqual([]);
    expect(
      lateListNotices(
        two.map(({ entry }) => entry),
        [list()],
      ),
    ).toEqual([LATE]);
  });
});

describe('several documents', () => {
  it('are told of condition by condition, each in the order given', () => {
    const replaced = (id: string) =>
      shown(id, { currency: { isCurrent: false, supersededBy: [ref('Z')] } });
    const noted = (document: ShownDocument): ShownDocument => ({
      ...document,
      entry: { ...document.entry, publisherNote: 'x' },
    });
    expect(said([noted(replaced('B')), noted(replaced('A'))])).toEqual([
      'B was replaced by Z.',
      'A was replaced by Z.',
      'The publisher prints a note about B. Read publisher_note before relying on it.',
      'The publisher prints a note about A. Read publisher_note before relying on it.',
    ]);
  });
});

describe('Notices', () => {
  it('sends each sentence once, in order, and nothing when there is none', () => {
    const sent: string[] = [];
    const ctx = { enrich: { notice: (text: string) => void sent.push(text) } };
    new Notices().send(ctx as never);
    expect(sent).toEqual([]);
    const notices = new Notices();
    notices.add('One.', undefined, 'Two.');
    notices.add('One.');
    notices.add();
    notices.send(ctx as never);
    expect(sent).toEqual(['One.\nTwo.']);
  });

  it('shows words of a caller as they are, one line for each sentence', () => {
    const notice = 'No "*x*" [a](b) <i>.\n# Two `b` &amp; > \\';
    expect(readBack(noticeTrailer.notice.render(notice)).notice).toEqual(notice.split('\n'));
  });
});

describe('unreadListNotices and deferredListNotice', () => {
  it('uses deferred committee wording instead of the namesake notice for deferred lists', () => {
    expect(deferredListNotice({ body: 'oasis', list: 'oasis-committee', deferred: true })).toBe(
      'The OASIS committee publications list is still being read, so newer OASIS committee editions are not covered yet.',
    );
    expect(
      deferredListNotice({
        body: 'oasis',
        list: 'oasis-committee',
        deferred: true,
        error: new Error('down'),
      }),
    ).toBe(
      'The OASIS committee publications list could not be read, so newer OASIS committee editions are not covered yet.',
    );
    expect(deferredListNotice({ body: 'w3c', list: 'w3c-extra', deferred: true })).toBe(
      'The W3C list is still being read, so its supplemental entries are not covered yet.',
    );
    expect(
      unreadListNotices([
        { body: 'w3c', error: new Error('down') },
        { body: 'oasis', list: 'oasis-committee', deferred: true },
      ]),
    ).toEqual([
      'The W3C list could not be read. It may hold another document with this name.',
      'The OASIS committee publications list is still being read, so newer OASIS committee editions are not covered yet.',
    ]);
  });
});
