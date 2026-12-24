/**
 * @fileoverview A small shelf of standards for tests that call tools: a few entries of five publishers with short passages. Those of RFC 9110, RFC 2616, and WCAG 2.2 are from the publishers' pages. The rest is simplified: RFC 2616 has one of its six successors, the draft about a teapot is made up, and the passage and page of SP 800-207 were not checked against the PDF.
 * @module tests/mcp-server/tools/shelf
 */

import type { ListedEntry } from '../../../src/services/sources/source-adapter.js';
import { type FakeLists, listed, section, textOf } from './tool-world.js';

const rfc = (number: number, title: string, more: Partial<ListedEntry> = {}) =>
  listed('ietf', `RFC${number}`, title, {
    aliases: [`RFC ${number}`, `rfc${number}`],
    url: `https://www.rfc-editor.org/info/rfc${number}`,
    ...more,
  });

/** RFC 9110 § 15.6.4, first paragraph. */
export const SERVICE_UNAVAILABLE =
  'The 503 (Service Unavailable) status code indicates that the server is currently unable to handle the request due to a temporary overload or scheduled maintenance, which will likely be alleviated after some delay. The server MAY send a Retry-After header field (Section 10.2.3) to suggest an appropriate amount of time for the client to wait before retrying the request.';

export const RFC9110 = () =>
  textOf('RFC9110', [
    section('10', 'Message Context', []),
    section('10.2', 'Response Context Fields', []),
    section('10.2.3', 'Retry-After', [
      'Servers send the "Retry-After" header field to indicate how long the user agent ought to wait before making a follow-up request. When sent with a 503 (Service Unavailable) response, Retry-After indicates how long the service is expected to be unavailable to the client. When sent with any 3xx (Redirection) response, Retry-After indicates the minimum time that the user agent is asked to wait before issuing the redirected request.',
      { kind: 'code', text: 'Retry-After = HTTP-date / delay-seconds', language: 'abnf' },
    ]),
    section('15', 'Status Codes', []),
    section('15.6', 'Server Error 5xx', []),
    section('15.6.4', '503 Service Unavailable', [
      { text: SERVICE_UNAVAILABLE, anchor: 'section-15.6.4-1' },
      {
        kind: 'note',
        informative: true,
        text: 'Note: The existence of the 503 status code does not imply that a server has to use it when becoming overloaded. Some servers might simply refuse the connection.',
      },
    ]),
  ]);

const RFC2616 = () =>
  textOf('RFC2616', [
    section('10', 'Status Code Definitions', []),
    section('10.5', 'Server Error 5xx', []),
    section('10.5.4', '503 Service Unavailable', [
      'If known, the length of the delay MAY be indicated in a Retry-After header. If no Retry-After is given, the client SHOULD handle the response as it would for a 500 response.',
    ]),
  ]);

const ZERO_TRUST = listed('nist', 'SP800-207', 'Zero Trust Architecture', {
  series: 'SP800-207',
  seriesDefault: true,
  published: '2020-08',
  url: 'https://csrc.nist.gov/pubs/sp/800/207/final',
});

/** Ids of the RFCs. With all of them stored, nothing of the IETF is left out of a search. */
export const RFCS = ['RFC9110', 'RFC7231', 'RFC2616', 'RFC2119', 'RFC8174'];

/** Fresh each time, for tests that change it. */
export const shelf = (): FakeLists => ({
  'ietf-rfc': {
    bodies: ['ietf'],
    ids: /^(?:RFC|BCP|STD)\d+$/i,
    entries: [
      rfc(9110, 'HTTP Semantics', {
        status: 'Internet Standard',
        published: '2022-06',
        group: 'httpbis',
      }),
      rfc(7231, 'Hypertext Transfer Protocol (HTTP/1.1): Semantics and Content', {
        published: '2014-06',
        group: 'httpbis',
        supersededBy: ['RFC9110'],
      }),
      rfc(2616, 'Hypertext Transfer Protocol -- HTTP/1.1', {
        status: 'Draft Standard',
        published: '1999-06',
        supersededBy: ['RFC7231'],
      }),
      rfc(2119, 'Key words for use in RFCs to Indicate Requirement Levels', {
        status: 'Best Current Practice',
        published: '1997-03',
        updatedBy: ['RFC8174'],
      }),
      rfc(8174, 'Ambiguity of Uppercase vs Lowercase in RFC 2119 Key Words', {
        status: 'Best Current Practice',
        published: '2017-05',
      }),
    ],
    groups: [
      { id: 'BCP14', members: ['RFC2119', 'RFC8174'] },
      { id: 'STD97', members: ['RFC9110'] },
    ],
    neverIssued: ['RFC26'],
    texts: { RFC9110: RFC9110(), RFC2616: RFC2616() },
  },
  'ietf-draft': {
    bodies: ['ietf'],
    ids: /^draft-/i,
    isNamed: false,
    entries: [
      listed(
        'ietf',
        'draft-ietf-httpapi-idempotency-key-header',
        'The Idempotency-Key HTTP Header Field',
        {
          status: 'Active',
          version: '07',
          published: '2025-10-15',
          group: 'httpapi',
          adopted: true,
          indexable: false,
        },
      ),
      listed('ietf', 'draft-smith-quantum-teapot', 'Quantum Teapot Protocol', {
        status: 'Expired',
        version: '01',
        published: '2019-03-01',
        indexable: false,
      }),
    ],
  },
  w3c: {
    bodies: ['w3c'],
    entries: [
      listed('w3c', 'WCAG22', 'Web Content Accessibility Guidelines (WCAG) 2.2', {
        aliases: ['WCAG 2.2'],
        series: 'WCAG',
        seriesDefault: true,
        published: '2024-12-12',
        version: '2.2',
        url: 'https://www.w3.org/TR/WCAG22/',
      }),
      listed('w3c', 'WCAG21', 'Web Content Accessibility Guidelines (WCAG) 2.1', {
        aliases: ['WCAG 2.1'],
        series: 'WCAG',
        published: '2025-05-06',
        version: '2.1',
        url: 'https://www.w3.org/TR/WCAG21/',
        newerInSeries: ['WCAG22'],
      }),
    ],
    versions: {
      WCAG22: [
        {
          version: '2024-12-12',
          published: '2024-12-12',
          url: 'https://www.w3.org/TR/2024/REC-WCAG22-20241212/',
          isLatest: true,
        },
        {
          version: '2023-10-05',
          published: '2023-10-05',
          status: 'Recommendation',
          url: 'https://www.w3.org/TR/2023/REC-WCAG22-20231005/',
          isLatest: false,
        },
      ],
    },
    texts: {
      WCAG22: textOf(
        'WCAG22',
        [
          section('1.4', 'Distinguishable', []),
          section(
            '1.4.11',
            'Non-text Contrast',
            [
              'The visual presentation of the following have a contrast ratio of at least 3:1 against adjacent color(s):',
            ],
            { conformanceLevel: 'AA' },
          ),
        ],
        { version: '2024-12-12' },
      ),
    },
  },
  nist: {
    bodies: ['nist'],
    entries: [ZERO_TRUST],
    detail: async (target) => ('entry' in target ? ZERO_TRUST : undefined),
    texts: {
      'SP800-207': textOf('SP800-207', [
        section('2', 'Zero Trust Basics', [
          {
            page: 13,
            text: 'Zero trust (ZT) provides a collection of concepts and ideas designed to minimize uncertainty in enforcing accurate, least privilege per-request access decisions in information systems and services in the face of a network viewed as compromised.',
          },
        ]),
      ]),
    },
  },
  oasis: {
    bodies: ['oasis'],
    entries: [
      listed(
        'oasis',
        'SAML-CORE-2.0',
        'Assertions and Protocols for the OASIS Security Assertion Markup Language (SAML) V2.0',
        {
          published: '2005-03-15',
        },
      ),
      listed(
        'oasis',
        'SAML-BINDINGS-2.0',
        'Bindings for the OASIS Security Assertion Markup Language (SAML) V2.0',
        {
          published: '2005-03-15',
        },
      ),
    ],
    groups: [{ id: 'SAML-2.0', members: ['SAML-CORE-2.0', 'SAML-BINDINGS-2.0'] }],
    texts: { 'SAML-BINDINGS-2.0': { state: 'unreadable', why: 'no_text' } },
  },
});
