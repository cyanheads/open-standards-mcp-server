/**
 * @fileoverview Whether a document still stands: the ends of a chain of replacements, what a publisher does not say, and an older version of an entry.
 * @module tests/domain/currency
 */

import { describe, expect, it } from 'vitest';
import { currencyFor, currencyOf, type Standing } from '../../src/domain/currency.js';
import type { CatalogEntry, DocumentVersion } from '../../src/domain/model.js';
import { catalog, LISTINGS } from '../helpers/small-catalog.js';

const CHECKED_AT = '2026-12-23T06:00:00Z';

/** A made-up RFC. */
const doc = (id: string, supersededBy: string[] = [], rest: Partial<Standing> = {}): Standing => ({
  id,
  body: 'ietf',
  title: `Title of ${id}`,
  url: `https://www.rfc-editor.org/rfc/${id.toLowerCase()}.html`,
  status: 'Proposed Standard',
  supersededBy,
  ...rest,
});

const lookUpIn = (documents: readonly Standing[]) => (id: string) =>
  documents.find((document) => document.id.toLowerCase() === id.toLowerCase());

/** The ends of the chain from the first document, each with what lies between. */
function endsOf(documents: readonly Standing[]) {
  const [first] = documents;
  if (!first) throw new Error('No document');
  const { supersededBy } = currencyOf(first, lookUpIn(documents), CHECKED_AT);
  return supersededBy.map(({ document, via }) => (via ? [document, ...via] : [document]));
}

describe('the chain of replacements', () => {
  it('goes from RFC 2616 to its three ends, with what lies between', () => {
    expect(catalog().entry('RFC2616')?.currency).toEqual({
      isCurrent: false,
      isDraft: false,
      status: 'Draft Standard',
      supersededBy: [
        {
          document: 'RFC9110',
          title: 'HTTP Semantics',
          url: 'https://www.rfc-editor.org/rfc/rfc9110.html',
          via: ['RFC7230', 'RFC7231', 'RFC7232', 'RFC7233', 'RFC7235'],
        },
        {
          document: 'RFC9112',
          title: 'HTTP/1.1',
          url: 'https://www.rfc-editor.org/rfc/rfc9112.html',
          via: ['RFC7230'],
        },
        {
          document: 'RFC9111',
          title: 'HTTP Caching',
          url: 'https://www.rfc-editor.org/rfc/rfc9111.html',
          via: ['RFC7234'],
        },
      ],
      updatedBy: [],
      newerInSeries: [],
      checkedAt: CHECKED_AT,
    });
  });

  it('has nothing between for one step, and one id between for two', () => {
    expect(endsOf([doc('RFC1', ['RFC2']), doc('RFC2')])).toEqual([['RFC2']]);
    expect(endsOf([doc('RFC1', ['RFC2']), doc('RFC2', ['RFC3']), doc('RFC3')])).toEqual([
      ['RFC3', 'RFC2'],
    ]);
  });

  it('puts what lies between nearest first, by the shortest way', () => {
    const documents = [
      doc('RFC1', ['RFC4', 'RFC2']),
      doc('RFC2', ['RFC3']),
      doc('RFC3', ['RFC5']),
      doc('RFC4', ['RFC5']),
      doc('RFC5'),
    ];
    expect(endsOf(documents)).toEqual([['RFC5', 'RFC4', 'RFC2', 'RFC3']]);
  });

  it('is the end that is named directly and through another one', () => {
    // RFC 8446 and RFC 9846 both obsolete RFC 5246, and the second obsoletes the first.
    expect(endsOf([doc('RFC1', ['RFC2', 'RFC3']), doc('RFC2', ['RFC3']), doc('RFC3')])).toEqual([
      ['RFC3', 'RFC2'],
    ]);
  });

  it('ends at the last document before a circle closes', () => {
    expect(endsOf([doc('RFC1', ['RFC2']), doc('RFC2', ['RFC1'])])).toEqual([['RFC2']]);
    expect(endsOf([doc('RFC1', ['RFC2']), doc('RFC2', ['RFC3']), doc('RFC3', ['RFC2'])])).toEqual([
      ['RFC3', 'RFC2'],
    ]);
    // The way out of the circle is still followed.
    expect(endsOf([doc('RFC1', ['RFC2']), doc('RFC2', ['RFC1', 'RFC3']), doc('RFC3')])).toEqual([
      ['RFC3', 'RFC2'],
    ]);
  });

  it('is empty for a document that is said to replace itself, which stays current', () => {
    const itself = doc('RFC1', ['rfc1']);
    expect(currencyOf(itself, lookUpIn([itself]), CHECKED_AT)).toMatchObject({
      isCurrent: true,
      supersededBy: [],
    });
  });

  it('names a replacement that no list has by its id, and links the page that names it', () => {
    const first = doc('RFC1', ['RFC99999']);
    const { supersededBy, isCurrent } = currencyOf(first, lookUpIn([first]), CHECKED_AT);
    expect(isCurrent).toBe(false);
    expect(supersededBy).toEqual([{ document: 'RFC99999', title: 'RFC99999', url: first.url }]);
  });

  it('gives a replacement outside the catalog its title and address, and no id', () => {
    const outside = { title: 'NIST IR 8547', url: 'https://csrc.nist.gov/pubs/ir/8547/final' };
    const first = doc('SP800-1', [], {
      body: 'nist',
      status: 'Withdrawn',
      supersededBy: [outside],
    });
    expect(currencyOf(first, () => undefined, CHECKED_AT).supersededBy).toEqual([outside]);
    const before = doc('SP800-0', ['SP800-1'], { body: 'nist' });
    expect(currencyOf(before, lookUpIn([before, first]), CHECKED_AT).supersededBy).toEqual([
      { ...outside, via: ['SP800-1'] },
    ]);
  });

  it('says so when it ends at a document that is itself not in force, or is a draft', () => {
    const historic = doc('RFC2', [], { status: 'Historic' });
    const draft = doc('draft-a', [], { status: 'Active', version: '03' });
    const first = doc('RFC1', ['RFC2', 'draft-a']);
    expect(currencyOf(first, lookUpIn([first, historic, draft]), CHECKED_AT).supersededBy).toEqual([
      {
        document: 'RFC2',
        title: historic.title,
        url: historic.url,
        status: 'Historic',
        isCurrent: false,
      },
      { document: 'draft-a', title: draft.title, url: draft.url, status: 'Active', isDraft: true },
    ]);
  });
});

describe('isCurrent and isDraft', () => {
  const standing = (rest: Partial<Standing>) => {
    const { isCurrent, isDraft, status } = currencyOf(doc('X-1', [], rest), () => undefined, '');
    return { isCurrent, isDraft, status };
  };

  it('are absent, and not false, for a status this server does not know', () => {
    const currency = currencyOf(doc('X-1', [], { status: 'Sunset' }), () => undefined, CHECKED_AT);
    expect(currency.status).toBe('Sunset');
    expect(currency).not.toHaveProperty('isCurrent');
    expect(currency).not.toHaveProperty('isDraft');
  });

  it('are settled by a named replacement, or a later edition in force, whatever the status', () => {
    // FIPS 140-2 is listed as Final, and only its page names FIPS 140-3.
    expect(catalog().entry('FIPS140-2')?.currency).toMatchObject({
      isCurrent: false,
      status: 'Final',
      supersededBy: [{ document: 'FIPS140-3' }],
    });
    expect(standing({ status: 'Sunset', supersededBy: ['X-2'] })).toEqual({
      isCurrent: false,
      isDraft: undefined,
      status: 'Sunset',
    });
    expect(standing({ body: 'graphql', status: 'Release', editionInForce: 'X-2' })).toEqual({
      isCurrent: false,
      isDraft: false,
      status: 'Release',
    });
  });

  it('leave a version current that its publisher keeps beside a newer one', () => {
    const { currency } = catalog().entry('WCAG21') ?? {};
    expect(currency?.isCurrent).toBe(true);
    expect(currency?.supersededBy).toEqual([]);
    expect(currency?.newerInSeries.map(({ document }) => document)).toEqual(['WCAG22', 'wcag-3.0']);
  });

  it('keep the dates the list gives', () => {
    const { withdrawnOn, expiresOn } = currencyOf(
      doc('X-1', [], { withdrawnOn: '2024-02-03', expiresOn: '2027-01-01' }),
      () => undefined,
      CHECKED_AT,
    );
    expect([withdrawnOn, expiresOn]).toEqual(['2024-02-03', '2027-01-01']);
  });
});

describe('newerInSeries', () => {
  const member = (version: string, status: string, rest: Partial<Standing> = {}): Standing => ({
    ...doc(`X-${version}`),
    body: 'w3c',
    series: 'x',
    version,
    status,
    ...rest,
  });

  it('has published versions first and drafts after them, each newest first, by number', () => {
    const newer = [
      member('9', 'Recommendation'),
      member('12', 'Working Draft'),
      member('10', 'Recommendation'),
      member('11', 'Working Draft'),
    ];
    const order = (ids: string[]) => {
      const first = member('1', 'Recommendation', { newerInSeries: ids });
      return currencyOf(first, lookUpIn(newer), CHECKED_AT).newerInSeries.map((ref) => ref.version);
    };
    const ids = newer.map(({ id }) => id);
    expect(order(ids)).toEqual(['10', '9', '12', '11']);
    expect(order(ids.toReversed())).toEqual(['10', '9', '12', '11']);
  });

  it('gives a draft its status, and marks the one in force', () => {
    const draft = member('3', 'Working Draft');
    const final = member('2', 'Recommendation');
    const first = member('1', 'Recommendation', {
      newerInSeries: ['X-3'],
      // Named in another case, and not repeated among the newer ones.
      editionInForce: 'x-2',
    });
    expect(currencyOf(first, lookUpIn([draft, final]), CHECKED_AT).newerInSeries).toEqual([
      { document: 'X-2', title: final.title, url: final.url, version: '2', inForce: true },
      {
        document: 'X-3',
        title: draft.title,
        url: draft.url,
        version: '3',
        status: 'Working Draft',
        isDraft: true,
      },
    ]);
  });

  it('links each update of the text, with the status of one that is itself replaced', () => {
    const update = doc('RFC2', ['RFC3']);
    const first = doc('RFC1', [], { updatedBy: ['RFC2'] });
    const currency = currencyOf(first, lookUpIn([first, update]), CHECKED_AT);
    expect(currency).toMatchObject({ isCurrent: true, supersededBy: [] });
    expect(currency.updatedBy).toEqual([
      {
        document: 'RFC2',
        title: update.title,
        url: update.url,
        status: 'Proposed Standard',
        isCurrent: false,
      },
    ]);
  });
});

describe('currencyFor', () => {
  const entry = (id: string): CatalogEntry => {
    const found = catalog().entry(id);
    if (!found) throw new Error(`${id} is not in the small catalog`);
    return found;
  };
  const older = (version: string, rest: Partial<DocumentVersion> = {}): DocumentVersion => ({
    version,
    url: `https://example.com/${version}`,
    isLatest: false,
    ...rest,
  });

  it('is the entry’s own without a version, and at the latest', () => {
    const fetch = entry('whatwg-fetch');
    expect(currencyFor(fetch)).toBe(fetch.currency);
    expect(currencyFor(fetch, older('a6bf604', { isLatest: true }))).toBe(fetch.currency);
  });

  it('puts the latest version, in force, before what else is newer', () => {
    // The first draft of WCAG 2.1 that W3C dated, with the status it had.
    const version = older('2017-02-28', { status: 'First Public Working Draft' });
    const wcag = currencyFor(entry('WCAG21'), version);
    expect(wcag).toMatchObject({
      isCurrent: false,
      isDraft: true,
      status: 'First Public Working Draft',
      supersededBy: [],
      checkedAt: CHECKED_AT,
    });
    expect(
      wcag.newerInSeries.map(({ document, inForce, version }) => [document, inForce, version]),
    ).toEqual([
      // W3C prints "2.1" on all of them, so the date tells them apart.
      ['WCAG21', true, '2025-05-06'],
      ['WCAG22', undefined, '2.2'],
      ['wcag-3.0', undefined, '3.0'],
    ]);
  });

  it('takes the version and the address of the latest one when it is given', () => {
    const latest = older('09', { url: 'https://example.com/latest', isLatest: true });
    const draft = entry('draft-ietf-httpapi-idempotency-key-header');
    expect(currencyFor(draft, older('07'), latest).newerInSeries).toEqual([
      {
        document: draft.id,
        title: draft.title,
        url: 'https://example.com/latest',
        version: '09',
        status: 'Active',
        isDraft: true,
        inForce: true,
      },
    ]);
  });

  it('does not call the last revision of an expired draft in force', () => {
    const expired = { ...entry('draft-ietf-ipsec-ah-hmac-md5-96'), version: '01' };
    const { isCurrent, newerInSeries } = currencyFor(expired, older('00'));
    expect(isCurrent).toBe(false);
    expect(newerInSeries).toEqual([
      {
        document: expired.id,
        title: expired.title,
        url: expired.url,
        version: '01',
        status: 'Expired',
        isCurrent: false,
        isDraft: true,
      },
    ]);
  });

  it('drops the day the draft expires, and keeps what replaced the entry', () => {
    const draft = entry('draft-ietf-ipsec-ah-hmac-md5');
    const withExpiry = { ...draft, currency: { ...draft.currency, expiresOn: '2027-05-25' } };
    const currency = currencyFor(withExpiry, older('02'));
    expect(currency).not.toHaveProperty('expiresOn');
    expect(currency.supersededBy).toEqual(draft.currency.supersededBy);
    expect(currency.supersededBy).toHaveLength(1);
  });

  it('gives no isDraft for a version whose status is unknown', () => {
    const currency = currencyFor(entry('WCAG21'), older('2001-01-01', { status: 'Sunset' }));
    expect(currency).toMatchObject({ isCurrent: false, status: 'Sunset' });
    expect(currency).not.toHaveProperty('isDraft');
  });
});

describe('the small catalog', () => {
  it('has a status that the server knows on every document, so that no test rests on an unknown one', () => {
    const lookUp = lookUpIn(LISTINGS);
    const unknown = LISTINGS.filter(
      (listing) => currencyOf(listing, lookUp, CHECKED_AT).isDraft === undefined,
    );
    expect(unknown.map(({ id }) => id)).toEqual([]);
  });
});
