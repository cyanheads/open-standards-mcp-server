/**
 * @fileoverview A catalog of about a hundred documents, written by hand from the publishers' lists as they were in December 2026, for tests of the resolver. It answers in memory what the store answers from its indexes.
 *
 * Two things are made up: OpenAPI 3.1.10, whose number sorts before 3.1.2 as text, and most commits of the WHATWG standards.
 *
 * @module tests/helpers/small-catalog
 */

import { currencyOf, type Standing } from '../../src/domain/currency.js';
import type { BodyId, CatalogEntry, ReferenceTarget } from '../../src/domain/model.js';
import { aliasKeys } from '../../src/domain/reference/names.js';
import type { CatalogLookup } from '../../src/domain/reference/resolve.js';
import { canonicalUrl } from '../../src/domain/reference/urls.js';

/** One row of a publisher's list. */
export interface Listing extends Standing {
  aliases?: string[];
  seriesDefault?: boolean;
  textUrl?: string;
}

export interface SmallCatalogOptions {
  groups?: Readonly<Record<string, readonly string[]>>;
  highestRfc?: number;
  neverIssued?: readonly string[];
  /** Publishers whose lists were never read. */
  unread?: readonly BodyId[];
}

const CHECKED_AT = '2026-12-23T06:00:00Z';

/** @throws Error for a group with a member that isn't listed, and for an id listed twice. */
export function smallCatalog(
  listings: readonly Listing[],
  { groups = {}, highestRfc, neverIssued = [], unread = [] }: SmallCatalogOptions = {},
): CatalogLookup {
  const byId = new Map(listings.map((listing) => [listing.id.toLowerCase(), listing]));
  if (byId.size !== listings.length) throw new Error('An id is listed twice');
  const toEntry = (listing: Listing): CatalogEntry => {
    const {
      aliases = [],
      editionInForce: _,
      expiresOn: __,
      newerInSeries: ___,
      status: ____,
      supersededBy: _____,
      updatedBy: ______,
      withdrawnOn: _______,
      ...rest
    } = listing;
    return {
      ...rest,
      aliases,
      indexable: true,
      currency: currencyOf(listing, (id) => byId.get(id.toLowerCase()), CHECKED_AT),
    };
  };
  const entry = (id: string) => {
    const listing = byId.get(id.toLowerCase());
    return listing && toEntry(listing);
  };
  const members = new Map(
    Object.entries(groups).map(([group, ids]) => [
      group,
      ids.map((id) => {
        const member = entry(id);
        if (!member) throw new Error(`${group} has ${id}, which isn't listed`);
        return member;
      }),
    ]),
  );
  const where = (keep: (listing: Listing) => boolean) => listings.filter(keep).map(toEntry);
  const keysOf = new Map(
    listings.map((l) => [l, new Set(aliasKeys({ ...l, aliases: l.aliases ?? [] }))]),
  );
  return {
    entry,
    address: (url) => {
      const [held] = where((listing) =>
        [listing.url, listing.textUrl ?? listing.url].map(canonicalUrl).includes(url),
      );
      return held && { entry: held };
    },
    group: (id) => members.get(id) ?? [],
    highestRfc: () => highestRfc,
    isNeverIssued: (id) => neverIssued.includes(id),
    named: (key) => where((l) => keysOf.get(l)?.has(key) === true),
    series: (series) => where((l) => l.series?.toLowerCase() === series.toLowerCase()),
    erratum: () => undefined,
    unread: (target: ReferenceTarget) =>
      'body' in target && target.kind !== 'uncovered'
        ? unread.filter((body) => body === target.body)
        : unread,
  };
}

const rfc = (
  number: number,
  title: string,
  status: string,
  published: string,
  supersededBy: number[] = [],
): Listing => ({
  id: `RFC${number}`,
  body: 'ietf',
  aliases: [`RFC ${number}`],
  title,
  status,
  published,
  url: `https://www.rfc-editor.org/rfc/rfc${number}.html`,
  supersededBy: supersededBy.map((next) => `RFC${next}`),
});

const w3c = (
  shortName: string,
  series: string,
  title: string,
  status: string,
  published: string,
  rest: Partial<Listing> = {},
): Listing => ({
  id: shortName,
  body: 'w3c',
  series,
  title,
  status,
  published,
  url: `https://www.w3.org/TR/${shortName.replace(/^w3c-/, '')}/`,
  ...rest,
});

const whatwg = (name: string, title: string, version: string): Listing => ({
  id: `whatwg-${name}`,
  body: 'whatwg',
  aliases: [title.replace(/ Standard$/, '')],
  series: `whatwg-${name}`,
  seriesDefault: true,
  title,
  version,
  status: 'Living Standard',
  published: '2026-12-21',
  url: `https://${name}.spec.whatwg.org/`,
});

/** An edition, a release, or a version of a series. One that isn't the default says which is in force. */
const release = (
  body: BodyId,
  series: string,
  version: string,
  title: string,
  status: string,
  url: string,
  rest: Partial<Listing> = {},
): Listing => ({ id: `${series}-${version}`, body, series, version, title, status, url, ...rest });

const replacedByEdition = (id: string): Partial<Listing> => ({
  editionInForce: id,
  newerInSeries: [id],
});

const HTTP1 = 'Hypertext Transfer Protocol (HTTP/1.1)';
const PROPOSED = 'Proposed Standard';
const INTERNET = 'Internet Standard';
const BCP = 'Best Current Practice';
const REC = 'Recommendation';
const TLS = 'The Transport Layer Security (TLS) Protocol Version';

/** Every document the tests ask for. */
export const LISTINGS: readonly Listing[] = [
  rfc(1738, 'Uniform Resource Locators (URL)', PROPOSED, '1994-12', [4248, 4266]),
  rfc(2119, 'Key words for use in RFCs to Indicate Requirement Levels', BCP, '1997-03'),
  rfc(
    2616,
    'Hypertext Transfer Protocol -- HTTP/1.1',
    'Draft Standard',
    '1999-06',
    [7230, 7231, 7232, 7233, 7234, 7235],
  ),
  rfc(2807, 'XML Signature Requirements', 'Informational', '2000-07'),
  rfc(2836, 'Per Hop Behavior Identification Codes', PROPOSED, '2000-05', [3140]),
  rfc(3140, 'Per Hop Behavior Identification Codes', PROPOSED, '2001-06'),
  rfc(4248, 'The telnet URI Scheme', PROPOSED, '2005-10-01'),
  rfc(4266, 'The gopher URI Scheme', PROPOSED, '2005-11-01'),
  rfc(5036, 'LDP Specification', 'Draft Standard', '2007-10-12'),
  rfc(5246, `${TLS} 1.2`, PROPOSED, '2008-08-15', [8446, 9846]),
  rfc(6749, 'The OAuth 2.0 Authorization Framework', PROPOSED, '2012-10-13'),
  rfc(6750, 'The OAuth 2.0 Authorization Framework: Bearer Token Usage', PROPOSED, '2012-10-13'),
  rfc(7230, `${HTTP1}: Message Syntax and Routing`, PROPOSED, '2014-06-06', [9110, 9112]),
  rfc(7231, `${HTTP1}: Semantics and Content`, PROPOSED, '2014-06-06', [9110]),
  rfc(7232, `${HTTP1}: Conditional Requests`, PROPOSED, '2014-06-06', [9110]),
  rfc(7233, `${HTTP1}: Range Requests`, PROPOSED, '2014-06-06', [9110]),
  rfc(7234, `${HTTP1}: Caching`, PROPOSED, '2014-06-06', [9111]),
  rfc(7235, `${HTTP1}: Authentication`, PROPOSED, '2014-06-06', [9110]),
  rfc(
    7261,
    'Offer/Answer Considerations for G723 Annex A and G729 Annex B',
    PROPOSED,
    '2014-05-30',
  ),
  rfc(7519, 'JSON Web Token (JWT)', PROPOSED, '2015-05-19'),
  rfc(8017, 'PKCS #1: RSA Cryptography Specifications Version 2.2', 'Informational', '2016-11-15'),
  rfc(8174, 'Ambiguity of Uppercase vs Lowercase in RFC 2119 Key Words', BCP, '2017-05-18'),
  rfc(
    8259,
    'The JavaScript Object Notation (JSON) Data Interchange Format',
    INTERNET,
    '2017-12-13',
  ),
  rfc(8446, `${TLS} 1.3`, PROPOSED, '2018-08-10', [9846]),
  rfc(9110, 'HTTP Semantics', INTERNET, '2022-06-06'),
  rfc(9111, 'HTTP Caching', INTERNET, '2022-06-06'),
  rfc(9112, 'HTTP/1.1', INTERNET, '2022-06-06'),
  rfc(9113, 'HTTP/2', PROPOSED, '2022-06-06'),
  rfc(9114, 'HTTP/3', PROPOSED, '2022-06-06'),
  rfc(9700, 'Best Current Practice for OAuth 2.0 Security', BCP, '2025-01-30'),
  rfc(9846, `${TLS} 1.3`, PROPOSED, '2026-07-11'),
  {
    id: 'draft-ietf-httpapi-idempotency-key-header',
    body: 'ietf',
    title: 'The Idempotency-Key HTTP Header Field',
    status: 'Active',
    version: '09',
    published: '2026-11-21',
    url: 'https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/',
  },
  {
    id: 'draft-ietf-ipsec-ah-hmac-md5',
    body: 'ietf',
    title: 'HMAC-MD5 IP Authentication with Replay Prevention',
    status: 'RFC',
    version: '03',
    published: '1996-10-31',
    url: 'https://datatracker.ietf.org/doc/draft-ietf-ipsec-ah-hmac-md5/',
    supersededBy: ['RFC2085'],
  },
  {
    id: 'draft-ietf-ipsec-ah-hmac-md5-96',
    body: 'ietf',
    title: 'HMAC-MD5-96 IP Authentication with Replay Prevention',
    status: 'Expired',
    version: '00',
    published: '1997-03-21',
    url: 'https://datatracker.ietf.org/doc/draft-ietf-ipsec-ah-hmac-md5-96/',
  },
  {
    id: 'draft-ietf-oauth-v2-1',
    body: 'ietf',
    title: 'The OAuth 2.1 Authorization Framework',
    status: 'Active',
    version: '18',
    published: '2026-12-11',
    url: 'https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/',
  },

  w3c(
    'CSS2',
    'css',
    'Cascading Style Sheets Level 2 Revision 1 (CSS 2.1) Specification',
    REC,
    '2011-06-07',
    { version: '2.1', seriesDefault: true },
  ),
  w3c('css-2025', 'css', 'CSS Snapshot 2025', 'Note', '2025-09-18', {
    version: '2025',
    newerInSeries: ['css-2026'],
  }),
  w3c('css-2026', 'css', 'CSS Snapshot 2026', 'Note', '2026-06-22', { version: '2026' }),
  w3c(
    'WAI-WEBCONTENT',
    'wcag',
    'Web Content Accessibility Guidelines 1.0',
    'Retired',
    '1999-05-05',
    { version: '1.0' },
  ),
  w3c('WCAG20', 'wcag', 'Web Content Accessibility Guidelines (WCAG) 2.0', REC, '2008-12-11', {
    version: '2.0',
    newerInSeries: ['WCAG21', 'WCAG22', 'wcag-3.0'],
  }),
  w3c('WCAG21', 'wcag', 'Web Content Accessibility Guidelines (WCAG) 2.1', REC, '2025-05-06', {
    version: '2.1',
    newerInSeries: ['WCAG22', 'wcag-3.0'],
  }),
  w3c('WCAG22', 'wcag', 'Web Content Accessibility Guidelines (WCAG) 2.2', REC, '2024-12-12', {
    version: '2.2',
    newerInSeries: ['wcag-3.0'],
    seriesDefault: true,
  }),
  w3c('activitypub10', 'activitypub', 'ActivityPub', REC, '2018-01-23', {
    newerInSeries: ['activitypub11'],
    seriesDefault: true,
  }),
  w3c('activitypub11', 'activitypub', 'ActivityPub', 'Working Draft', '2026-12-18', {
    version: '1.1',
  }),
  w3c(
    'css-grid-1',
    'css-grid',
    'CSS Grid Layout Module Level 1',
    'Candidate Recommendation Draft',
    '2025-03-26',
    { version: '1', newerInSeries: ['css-grid-2', 'css-grid-3'] },
  ),
  w3c(
    'css-grid-2',
    'css-grid',
    'CSS Grid Layout Module Level 2',
    'Candidate Recommendation Draft',
    '2025-03-26',
    { version: '2', newerInSeries: ['css-grid-3'], seriesDefault: true },
  ),
  w3c('css-grid-3', 'css-grid', 'CSS Grid Layout Module Level 3', 'Working Draft', '2026-01-21', {
    version: '3',
  }),
  w3c('html52', 'whatwg-html', 'HTML 5.2', 'Retired', '2021-01-28', {
    version: '5.2',
    ...replacedByEdition('whatwg-html'),
  }),
  w3c('url-1', 'url', 'URL', 'Retired', '2016-12-06', { seriesDefault: true }),
  w3c('w3c-dom', 'whatwg-dom', 'DOM', REC, '2021-09-28', replacedByEdition('whatwg-dom')),
  w3c('w3c-encoding', 'encoding', 'Encoding', 'Retired', '2020-06-02', { seriesDefault: true }),
  w3c('w3c-fullscreen', 'fullscreen', 'Fullscreen', 'Retired', '2014-11-18', {
    seriesDefault: true,
  }),
  w3c('w3c-html', 'whatwg-html', 'HTML', REC, '2021-01-28', replacedByEdition('whatwg-html')),
  w3c('w3c-ldp', 'ldp', 'Linked Data Platform 1.0', REC, '2015-02-26', {
    version: '1.0',
    seriesDefault: true,
  }),
  w3c('w3c-websockets', 'websockets', 'The WebSocket API', 'Retired', '2021-01-28', {
    seriesDefault: true,
  }),
  w3c('w3c-xml', 'xml', 'Extensible Markup Language (XML) 1.0 (Fifth Edition)', REC, '2008-11-26', {
    version: '1.0',
    seriesDefault: true,
  }),
  w3c(
    'wai-aria-1.1',
    'wai-aria',
    'Accessible Rich Internet Applications (WAI-ARIA) 1.1',
    REC,
    '2017-12-14',
    { version: '1.1', newerInSeries: ['wai-aria-1.2'] },
  ),
  w3c(
    'wai-aria-1.2',
    'wai-aria',
    'Accessible Rich Internet Applications (WAI-ARIA) 1.2',
    REC,
    '2023-06-06',
    { version: '1.2', seriesDefault: true },
  ),
  w3c(
    'wcag-3.0',
    'wcag',
    'W3C Accessibility Guidelines (WCAG) 3.0',
    'Working Draft',
    '2026-09-10',
    { version: '3.0' },
  ),
  w3c(
    'xmldsig-requirements',
    'xmldsig-requirements',
    'XML-Signature Requirements',
    'Retired',
    '1999-10-14',
    { seriesDefault: true },
  ),

  whatwg('dom', 'DOM Standard', '0f2e7b5c0d1a4b6f8e9d7c5b3a1f0e2d4c6b8a90'),
  whatwg('encoding', 'Encoding Standard', '12e5ae955f719d0cbb597547af9e1c68b28db923'),
  whatwg('fetch', 'Fetch Standard', 'a6bf6049c21a475a4eb11e747021201174f1d683'),
  whatwg('fullscreen', 'Fullscreen API Standard', '4b7c1d9e8f2a3b5c6d7e8f9a0b1c2d3e4f5a6b7c'),
  whatwg('html', 'HTML Standard', '9c8b7a6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b'),
  whatwg('url', 'URL Standard', '5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e'),
  whatwg('websockets', 'WebSockets Standard', '330adbd18366872b86c0c3850967c24a1643f3ca'),

  ...[
    ['5.1', '5.1', '2011-06', 'ECMAScript® Language Specification'],
    ['2015', '6', '2015-06', 'ECMAScript® 2015 Language Specification'],
    ['2025', '16', '2025-06', 'ECMAScript® 2025 Language Specification'],
  ].map(
    ([year = '', version = '', published = '', title = '']): Listing => ({
      id: `ECMA262-${year}`,
      body: 'ecma',
      series: 'ECMA262',
      version,
      published,
      title,
      status: 'Ecma Standard',
      url: `https://262.ecma-international.org/${version === '5.1' ? '5.1' : `${version}.0`}/`,
      ...replacedByEdition('ECMA262-2026'),
    }),
  ),
  {
    id: 'ECMA262-2026',
    body: 'ecma',
    series: 'ECMA262',
    seriesDefault: true,
    version: '17',
    published: '2026-06',
    title: 'ECMAScript® 2026 Language Specification',
    status: 'Ecma Standard',
    url: 'https://262.ecma-international.org/17.0/',
    newerInSeries: ['ECMA262-draft'],
  },
  {
    id: 'ECMA262-draft',
    body: 'ecma',
    series: 'ECMA262',
    title: 'ECMAScript® 2027 Language Specification',
    status: 'Draft',
    url: 'https://tc39.es/ecma262/',
  },

  release(
    'openid',
    'openid-connect-core',
    '1_0',
    'OpenID Connect Core',
    'Final, incorporating errata',
    'https://openid.net/specs/openid-connect-core-1_0.html',
    { version: '1.0', seriesDefault: true },
  ),

  release(
    'openapi',
    'OPENAPI',
    '3.0.4',
    'OpenAPI Specification v3.0.4',
    'Published',
    'https://spec.openapis.org/oas/v3.0.4.html',
    { newerInSeries: ['OPENAPI-3.1.10'] },
  ),
  release(
    'openapi',
    'OPENAPI',
    '3.1.2',
    'OpenAPI Specification v3.1.2',
    'Published',
    'https://spec.openapis.org/oas/v3.1.2.html',
    replacedByEdition('OPENAPI-3.1.10'),
  ),
  release(
    'openapi',
    'OPENAPI',
    '3.1.10',
    'OpenAPI Specification v3.1.10',
    'Published',
    'https://spec.openapis.org/oas/v3.1.10.html',
  ),
  release(
    'openapi',
    'OPENAPI',
    '3.2.0',
    'OpenAPI Specification v3.2.0',
    'Published',
    'https://spec.openapis.org/oas/v3.2.0.html',
    { seriesDefault: true },
  ),

  release(
    'json-schema',
    'JSONSCHEMA-CORE',
    '2020-12',
    'JSON Schema Core Draft 2020-12',
    'Draft 2020-12',
    'https://json-schema.org/draft/2020-12/draft-bhutton-json-schema-01',
    { aliases: ['draft-bhutton-json-schema-01'], seriesDefault: true },
  ),
  release(
    'json-schema',
    'JSONSCHEMA-VALIDATION',
    '2020-12',
    'JSON Schema Validation Draft 2020-12',
    'Draft 2020-12',
    'https://json-schema.org/draft/2020-12/draft-bhutton-json-schema-validation-01',
    { aliases: ['draft-bhutton-json-schema-validation-01'], seriesDefault: true },
  ),
  release(
    'json-schema',
    'JSONSCHEMA-CORE',
    'draft-07',
    'JSON Schema Core Draft 7',
    'Draft 7',
    'https://json-schema.org/draft-07/draft-handrews-json-schema-01',
    { aliases: ['draft-handrews-json-schema-01'], ...replacedByEdition('JSONSCHEMA-CORE-2020-12') },
  ),
  release(
    'json-schema',
    'JSONSCHEMA-VALIDATION',
    'draft-07',
    'JSON Schema Validation Draft 7',
    'Draft 7',
    'https://json-schema.org/draft-07/draft-handrews-json-schema-validation-01',
    {
      aliases: ['draft-handrews-json-schema-validation-01'],
      ...replacedByEdition('JSONSCHEMA-VALIDATION-2020-12'),
    },
  ),

  release(
    'graphql',
    'GRAPHQL',
    '2025-09',
    'GraphQL September 2025',
    'Release',
    'https://spec.graphql.org/September2025/',
    { aliases: ['GraphQL'], published: '2025-09-03', ...replacedByEdition('GRAPHQL-2026-09') },
  ),
  release(
    'graphql',
    'GRAPHQL',
    '2026-09',
    'GraphQL September 2026',
    'Release',
    'https://spec.graphql.org/September2026/',
    {
      aliases: ['GraphQL'],
      published: '2026-11-12',
      seriesDefault: true,
      newerInSeries: ['GRAPHQL-draft'],
    },
  ),

  ...(
    [
      [
        'SP800-53r5',
        'SP800-53',
        '5',
        'Security and Privacy Controls for Information Systems and Organizations',
        '2020-12-10',
        'sp/800/53/r5/upd1/final',
      ],
      [
        'SP800-57pt1r5',
        'SP800-57pt1',
        '5',
        'Recommendation for Key Management: Part 1 – General',
        '2020-05-04',
        'sp/800/57/pt1/r5/final',
      ],
      [
        'SP800-57pt2r1',
        'SP800-57pt2',
        '1',
        'Recommendation for Key Management: Part 2 – Best Practices for Key Management Organizations',
        '2019-05-23',
        'sp/800/57/pt2/r1/final',
      ],
      [
        'SP800-63B-4',
        'SP800-63B',
        '4',
        'Digital Identity Guidelines: Authentication and Authenticator Management',
        '2025-07-31',
        'sp/800/63/b/4/final',
      ],
      [
        'SP800-218',
        'SP800-218',
        undefined,
        'Secure Software Development Framework (SSDF) Version 1.1: Recommendations for Mitigating the Risk of Software Vulnerabilities',
        '2022-02-03',
        'sp/800/218/final',
      ],
      [
        'FIPS140-3',
        'FIPS140',
        '3',
        'Security Requirements for Cryptographic Modules',
        '2019-03-22',
        'fips/140-3/final',
      ],
      [
        'FIPS186-5',
        'FIPS186',
        '5',
        'Digital Signature Standard (DSS)',
        '2023-02-03',
        'fips/186-5/final',
      ],
    ] as const
  ).map(
    ([id, series, version, title, published, path]): Listing => ({
      id,
      body: 'nist',
      series,
      ...(version !== undefined && { version }),
      seriesDefault: true,
      title,
      published,
      status: 'Final',
      url: `https://csrc.nist.gov/pubs/${path}`,
    }),
  ),
  {
    id: 'FIPS140-2',
    body: 'nist',
    series: 'FIPS140',
    version: '2',
    title: 'Security Requirements for Cryptographic Modules',
    published: '2002-12-03',
    // Never withdrawn: its page only names what replaced it.
    status: 'Final',
    url: 'https://csrc.nist.gov/pubs/fips/140-2/upd2/final',
    supersededBy: ['FIPS140-3'],
  },

  release(
    'oasis',
    'MQTT',
    '3.1.1',
    'MQTT Version 3.1.1 Plus Errata 01',
    'OASIS Standard incorporating Approved Errata 01',
    'https://docs.oasis-open.org/mqtt/mqtt/v3.1.1/errata01/os/mqtt-v3.1.1-errata01-os-complete.html',
    { aliases: ['MQTT v3.1.1'], newerInSeries: ['MQTT-5.0'] },
  ),
  release(
    'oasis',
    'MQTT',
    '5.0',
    'MQTT Version 5.0',
    'OASIS Standard',
    'https://docs.oasis-open.org/mqtt/mqtt/v5.0/os/mqtt-v5.0-os.html',
    { seriesDefault: true },
  ),
  release(
    'oasis',
    'SAML-BINDINGS',
    '2.0',
    'Bindings for the OASIS Security Assertion Markup Language (SAML) V2.0',
    'OASIS Standard',
    'https://docs.oasis-open.org/security/saml/v2.0/saml-bindings-2.0-os.pdf',
    { seriesDefault: true },
  ),
  release(
    'oasis',
    'SAML-CONFORMANCE',
    '2.0',
    'Conformance Requirements for the OASIS Security Assertion Markup Language (SAML) V2.0',
    'OASIS Standard',
    'https://docs.oasis-open.org/security/saml/v2.0/saml-conformance-2.0-os.pdf',
    { seriesDefault: true },
  ),
  release(
    'oasis',
    'SAML-CORE',
    '2.0',
    'Assertions and Protocols for the OASIS Security Assertion Markup Language (SAML) V2.0',
    'OASIS Standard',
    'https://docs.oasis-open.org/security/saml/v2.0/saml-core-2.0-os.pdf',
    { seriesDefault: true },
  ),
  release(
    'oasis',
    'EBMS-3.0-SAML-CONFORMANCE',
    '1.0',
    'SAML Conformance Clause for AS4/ebMS Version 1.0',
    'Committee Specification 01',
    'https://docs.oasis-open.org/ebxml-msg/ebms-v3.0-saml-conformance/v1.0/cs01/ebms-v3.0-saml-conformance-v1.0-cs01.html',
    { seriesDefault: true },
  ),
  release(
    'oasis',
    'CSAF',
    '2.0',
    'Common Security Advisory Framework Version 2.0',
    'OASIS Standard',
    'https://docs.oasis-open.org/csaf/csaf/v2.0/os/csaf-v2.0-os.html',
    { seriesDefault: true, updatedBy: ['CSAF-2.0-ERRATA01'] },
  ),
  {
    id: 'CSAF-2.0-ERRATA01',
    body: 'oasis',
    title: 'Common Security Advisory Framework Version 2.0 Errata 01',
    aliases: ['Common Security Advisory Framework Version 2.0'],
    version: '2.0',
    status: 'Approved Errata 01',
    url: 'https://docs.oasis-open.org/csaf/csaf/v2.0/errata01/os/csaf-v2.0-errata01-os.html',
  },

  ...[
    ['2025-11-25', 'Final'],
    ['2026-07-28', 'Current'],
    ['draft', 'Draft'],
  ].map(
    ([version = '', status = '']): Listing => ({
      id: `MCP-${version}`,
      body: 'mcp',
      series: 'MCP',
      seriesDefault: status === 'Current',
      title: `Model Context Protocol ${version}`,
      status,
      ...(version !== 'draft' && { published: version }),
      url: `https://modelcontextprotocol.io/specification/${version}`,
      ...(status === 'Final' && replacedByEdition('MCP-2026-07-28')),
    }),
  ),
  release(
    'mcp',
    'MCP-TASKS',
    '2026-07-28',
    'MCP Tasks',
    'Beta, to Core',
    'https://github.com/modelcontextprotocol/ext-tasks/blob/main/specification/2026-07-28/tasks.md',
    { published: '2026-07-28', seriesDefault: true },
  ),
  release(
    'mcp',
    'MCP-DPOP',
    '',
    'DPoP Profile for MCP',
    'Experimental',
    'https://github.com/modelcontextprotocol/ext-auth/blob/main/specification/experimental/dpop.mdx',
    { id: 'MCP-DPOP', aliases: ['MCP DPoP'], seriesDefault: true },
  ),
  {
    id: 'SEP-2663',
    body: 'mcp',
    title: 'SEP-2663: Tasks Extension',
    status: 'Final',
    published: '2026-04-27',
    url: 'https://modelcontextprotocol.io/seps/2663-tasks-extension',
  },

  release(
    'cloudevents',
    'CLOUDEVENTS',
    '1.0.2',
    'CloudEvents',
    'Latest Release',
    'https://github.com/cloudevents/spec/blob/ce@v1.0.2/cloudevents/spec.md',
    { published: '2022-02-06', seriesDefault: true },
  ),

  release(
    'oci',
    'OCI-IMAGE',
    '1.0.2',
    'OCI Image Format Specification 1.0.2',
    'Release',
    'https://github.com/opencontainers/image-spec/blob/v1.0.2/spec.md',
    { published: '2021-11-17', ...replacedByEdition('OCI-IMAGE-1.1.1') },
  ),
  release(
    'oci',
    'OCI-IMAGE',
    '1.1.0',
    'OCI Image Format Specification 1.1.0',
    'Release',
    'https://github.com/opencontainers/image-spec/blob/v1.1.0/spec.md',
    { published: '2024-02-15', ...replacedByEdition('OCI-IMAGE-1.1.1') },
  ),
  release(
    'oci',
    'OCI-IMAGE',
    '1.1.1',
    'OCI Image Format Specification 1.1.1',
    'Release',
    'https://github.com/opencontainers/image-spec/blob/v1.1.1/spec.md',
    { published: '2025-03-03', seriesDefault: true },
  ),

  release(
    'commonmark',
    'COMMONMARK',
    '0.30',
    'CommonMark Spec 0.30',
    'Version',
    'https://spec.commonmark.org/0.30/',
    { published: '2021-06-19', ...replacedByEdition('COMMONMARK-0.31.2') },
  ),
  release(
    'commonmark',
    'COMMONMARK',
    '0.31.2',
    'CommonMark Spec 0.31.2',
    'Latest version',
    'https://spec.commonmark.org/0.31.2/',
    { published: '2024-01-28', seriesDefault: true },
  ),

  ...(
    [
      ['SEMCONV', 'OpenTelemetry semantic conventions', 'README.md', 'Not stated'],
      ['SEMCONV-HTTP', 'OpenTelemetry Semantic conventions for HTTP', 'http/README.md', 'Mixed'],
      [
        'SEMCONV-HTTP-HTTP-SPANS',
        'OpenTelemetry Semantic conventions for HTTP spans',
        'http/http-spans.md',
        'Stable',
      ],
    ] as const
  ).map(([id, title, file, status]) => ({
    id,
    body: 'opentelemetry' as const,
    title,
    version: '1.46.0',
    status,
    published: '2026-12-14',
    url: `https://github.com/open-telemetry/semantic-conventions/blob/v1.46.0/docs/${file}`,
  })),
  {
    id: 'OTEL',
    body: 'opentelemetry',
    title: 'OpenTelemetry Specification',
    version: '1.64.0',
    published: '2026-12-18',
    status: 'Not stated',
    url: 'https://github.com/open-telemetry/opentelemetry-specification/blob/v1.64.0/specification/README.md',
  },
  {
    id: 'OTEL-COMMON',
    body: 'opentelemetry',
    title: 'OpenTelemetry Common specification concepts',
    aliases: ['OpenTelemetry common'],
    version: '1.64.0',
    published: '2026-12-18',
    status: 'Stable',
    url: 'https://github.com/open-telemetry/opentelemetry-specification/blob/v1.64.0/specification/common/README.md',
  },
  {
    id: 'OTEL-TRACE-SDK',
    body: 'opentelemetry',
    title: 'OpenTelemetry Tracing SDK',
    aliases: ['OpenTelemetry trace sdk'],
    version: '1.64.0',
    published: '2026-12-18',
    status: 'Stable',
    url: 'https://github.com/open-telemetry/opentelemetry-specification/blob/v1.64.0/specification/trace/sdk.md',
  },
  {
    id: 'OTEL-METRICS-API',
    body: 'opentelemetry',
    title: 'OpenTelemetry Metrics API',
    version: '1.64.0',
    published: '2026-12-18',
    status: 'Stable',
    url: 'https://github.com/open-telemetry/opentelemetry-specification/blob/v1.64.0/specification/metrics/api.md',
  },
  {
    id: 'OTLP',
    body: 'opentelemetry',
    title: 'OpenTelemetry Protocol Specification',
    aliases: ['OTLP Specification'],
    version: '1.12.0',
    published: '2026-12-04',
    status: 'Not stated',
    url: 'https://github.com/open-telemetry/opentelemetry-proto/blob/v1.12.0/docs/specification.md',
  },
];

export const GROUPS = {
  BCP14: ['RFC2119', 'RFC8174'],
  STD97: ['RFC9110'],
  'JSONSCHEMA-2020-12': ['JSONSCHEMA-CORE-2020-12', 'JSONSCHEMA-VALIDATION-2020-12'],
  'SAML-2.0': ['SAML-CORE-2.0', 'SAML-BINDINGS-2.0', 'SAML-CONFORMANCE-2.0'],
  'SP800-57': ['SP800-57pt1r5', 'SP800-57pt2r1'],
} as const;

/** The catalog of `LISTINGS`, with every list read. `reversed` gives each lookup's rows in the opposite order. */
export const catalog = (options: SmallCatalogOptions & { reversed?: boolean } = {}) =>
  smallCatalog(options.reversed ? LISTINGS.toReversed() : LISTINGS, {
    groups: GROUPS,
    highestRfc: 10107,
    neverIssued: ['RFC26'],
    ...options,
  });
