/**
 * @fileoverview Pages made by xml2rfc before 2.35: the two markups of version 1 and the one of version 2, in excerpts of three OpenID specifications, against values written by hand from the pages.
 * @module tests/services/sources/shared/profiles/xml2rfc-legacy
 */

import { describe, expect, it } from 'vitest';
import type { Block, ParsedSection } from '../../../../../src/domain/model.js';
import { readHtml } from '../../../../../src/services/sources/shared/html-reader.js';
import { xml2rfc } from '../../../../../src/services/sources/shared/profiles/xml2rfc.js';
import { xml2rfcProfile } from '../../../../../src/services/sources/shared/profiles/xml2rfc-legacy.js';
import { fixtureText } from '../../../../helpers/fixtures.js';
import { documentIds, documentWords, pageIds, pageWords } from '../../../../helpers/page-words.js';

const PAGE_URL = 'https://openid.net/specs/page.html';
/** Core is version 1 as most pages have it, Authentication 1.1 an early form of it, and CAEP version 2. */
const PAGES = {
  core: fixtureText('openid/core.html'),
  auth: fixtureText('openid/openid-authentication-1_1.html'),
  caep: fixtureText('openid/openid-caep-specification-1_0.html'),
} as const;
type Page = keyof typeof PAGES;

function read(html: string) {
  const profile = xml2rfcProfile(html);
  if (profile === undefined) throw new Error('The page names no version of xml2rfc.');
  return readHtml([{ html, url: PAGE_URL }], profile);
}
const sectionsOf = (page: Page) => read(PAGES[page]).sections;
function section(page: Page, id: string): ParsedSection {
  const found = sectionsOf(page).find((each) => each.id === id);
  if (found === undefined) throw new Error(`${page} has no section ${id}.`);
  return found;
}
const paragraph = (text: string): Block => ({ kind: 'paragraph', text });
const item = (text: string, more: Partial<Block> = {}): Block => ({
  kind: 'list_item',
  text,
  depth: 1,
  ...more,
});
const pair = (term: string, text: string, more: Partial<Block> = {}): Block => ({
  kind: 'definition',
  text: `${term}\n${text}`,
  terms: [term],
  ...more,
});
const cited = (label: string, text: string): Block =>
  pair(`[${label}]`, text, { anchor: label, ids: [label] });

const none = undefined;
const rowsOf = (page: Page) =>
  sectionsOf(page).map(({ anchor, heading, id, level, number, parent, role }) => [
    id,
    number,
    heading,
    level,
    parent,
    role,
    anchor,
  ]);

describe('the version of a page', () => {
  const made = (generator: string) =>
    `<html><head><meta name="generator" content="${generator}"></head><body>`;

  it('is in the name that the tool gives itself', () => {
    const first = xml2rfcProfile(PAGES.core);
    const second = xml2rfcProfile(PAGES.caep);
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(second).not.toBe(first);
    expect(xml2rfcProfile(PAGES.auth)).toBe(first);
    expect(
      xml2rfcProfile(made('xml2rfc version 2.5.1 - http://tools.ietf.org/tools/xml2rfc')),
    ).toBe(second);
    // The same tool, told to write its new markup.
    expect(xml2rfcProfile(made('xml2rfc 3.9.0'))).toBe(xml2rfc);
  });

  it('is unknown for a page that names another tool, or none', () => {
    expect(xml2rfcProfile(fixtureText('openid/error-404.html'))).toBeUndefined();
    expect(xml2rfcProfile(made('ReSpec 35.1.0'))).toBeUndefined();
    expect(
      xml2rfcProfile('<html><head></head><body><h1>1. Scope</h1></body></html>'),
    ).toBeUndefined();
  });
});

describe('version 1', () => {
  it('has its title in the only h1, or before that in a span', () => {
    const { complete, pageTitle, title } = read(PAGES.core);
    expect({ complete, pageTitle, title }).toEqual({
      complete: true,
      pageTitle: 'Final: OpenID Connect Core 1.0 incorporating errata set 2',
      title: 'OpenID Connect Core 1.0 incorporating errata set 2',
    });
    expect(read(PAGES.auth).title).toBe('OpenID Authentication 1.1');
  });

  it('takes the level of a section from its number and its anchor from the last name before it', () => {
    expect(rowsOf('core')).toEqual([
      [
        ...['front', none, 'OpenID Connect Core 1.0 incorporating errata set 2', 1],
        ...[none, 'front', none],
      ],
      ['abstract', none, 'Abstract', 1, none, 'body', none],
      ['table-of-contents', none, 'Table of Contents', 1, none, 'toc', 'toc'],
      ['1', '1', 'Introduction', 1, none, 'body', 'Introduction'],
      ['1.1', '1.1', 'Requirements Notation and Conventions', 2, '1', 'body', 'rnc'],
      ['1.2', '1.2', 'Terminology', 2, '1', 'body', 'Terminology'],
      ['3', '3', 'Authentication', 1, none, 'body', 'Authentication'],
      [
        ...['3.1', '3.1', 'Authentication using the Authorization Code Flow', 2],
        ...['3', 'body', 'CodeFlowAuth'],
      ],
      ['3.1.2', '3.1.2', 'Authorization Endpoint', 3, '3.1', 'body', 'AuthorizationEndpoint'],
      ['3.1.2.1', '3.1.2.1', 'Authentication Request', 4, '3.1.2', 'body', 'AuthRequest'],
      ['3.1.3', '3.1.3', 'Token Endpoint', 3, '3.1', 'body', 'TokenEndpoint'],
      ['3.1.3.7', '3.1.3.7', 'ID Token Validation', 4, '3.1.3', 'body', 'IDTokenValidation'],
      // These have only names that the tool made.
      ['19', '19', 'References', 1, none, 'references', 'rfc.references'],
      ['19.1', '19.1', 'Normative References', 2, '19', 'references', 'rfc.references1'],
      ['19.2', '19.2', 'Informative References', 2, '19', 'references', 'rfc.references2'],
      ['B', 'B', 'Acknowledgements', 1, none, 'acknowledgements', 'Acknowledgements'],
      ['C', 'C', 'Notices', 1, none, 'boilerplate', 'Notices'],
      ['authors-addresses', none, "Authors' Addresses", 1, none, 'boilerplate', 'rfc.authors'],
    ]);
    expect(section('core', '3.1.2.1')).toMatchObject({
      url: `${PAGE_URL}#AuthRequest`,
      ids: ['AuthRequest', 'rfc.section.3.1.2.1'],
      informative: false,
    });
  });

  it('takes the nearest of two names that an author gave, and finds the section by both', () => {
    const name = '<a name="CodeFlowAuth"></a>';
    expect(PAGES.core).toContain(name);
    const { sections } = read(PAGES.core.replace(name, `<a name="Older"></a>${name}`));
    expect(sections.find(({ id }) => id === '3.1')).toMatchObject({
      anchor: 'CodeFlowAuth',
      ids: ['Older', 'CodeFlowAuth', 'rfc.section.3.1'],
    });
  });

  it('leaves out a made-up name for one with the number, and keeps it as an address', () => {
    expect(rowsOf('auth')).toEqual([
      ['front', none, 'OpenID Authentication 1.1', 1, none, 'front', none],
      ['abstract', none, 'Abstract', 1, none, 'body', none],
      ['table-of-contents', none, 'Table of Contents', 1, none, 'toc', 'toc'],
      ['1', '1', 'Requirements Notation', 1, none, 'body', 'rfc.section.1'],
      ['2', '2', 'Terminology', 1, none, 'body', 'rfc.section.2'],
      ['3', '3', 'Overview', 1, none, 'body', 'rfc.section.3'],
      [
        ...['3.1', '3.1', 'Transforming a HTML Document Into an Identifier', 2],
        ...['3', 'body', 'rfc.section.3.1'],
      ],
      ['4', '4', 'Modes', 1, none, 'body', 'rfc.section.4'],
      ['4.1', '4.1', 'associate', 2, '4', 'body', 'mode_associate'],
      ['4.1.1', '4.1.1', 'Request Parameters', 3, '4.1', 'body', 'rfc.section.4.1.1'],
      ['A', 'A', 'Default Values', 1, none, 'body', 'defaults'],
      ['A.1', 'A.1', 'Diffie-Hellman P Value', 2, 'A', 'body', 'pvalue'],
      ['6', '6', 'Normative References', 1, none, 'references', 'rfc.references1'],
      ['authors-addresses', none, "Authors' Addresses", 1, none, 'boilerplate', 'rfc.authors'],
    ]);
    expect(section('auth', '4.1.1').ids).toEqual(['anchor13', 'rfc.section.4.1.1']);
  });

  it('has a line for each cell of the title page, which is no table', () => {
    expect(section('core', 'front').blocks).toEqual(
      [
        ...['Final', 'N. Sakimura', 'NAT.Consulting (was at NRI)', 'J. Bradley'],
        ...['Yubico (was at Ping Identity)', 'M. Jones', 'Self-Issued Consulting (was at'],
        ...['Microsoft)', 'B. de Medeiros', 'Google', 'C. Mortimore', 'Disney (was at Salesforce)'],
        'December 15, 2023',
      ].map(paragraph),
    );
  });

  it('leaves out what a link says of its target, which the page hides', () => {
    expect(PAGES.core).toContain("Section&nbsp;16.17<span> (</span><span class='info'>TLS Req");
    expect(section('core', '3.1.2').blocks[1]).toEqual(
      paragraph(
        'Communication with the Authorization Endpoint MUST utilize TLS. See Section 16.17 for more information on using TLS.',
      ),
    );
    expect(section('auth', '1').blocks).toEqual([
      paragraph(
        'The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in [RFC2119].',
      ),
    ]);
  });

  it('has a term with its description, and code with its lines', () => {
    const [first, second, scope, client, state, ...rest] = section('core', '3.1.2.1').blocks;
    expect([first, second].map((block) => block?.kind)).toEqual(['paragraph', 'paragraph']);
    expect(scope).toEqual(
      pair(
        'scope',
        'REQUIRED. OpenID Connect requests MUST contain the openid scope value. If the openid scope value is not present, the behavior is entirely unspecified. Other scope values MAY be present. Scope values used that are not understood by an implementation SHOULD be ignored. See Sections 5.4 and 11 for additional scope values defined by this specification.',
      ),
    );
    expect(client).toEqual(
      pair('client_id', 'REQUIRED. OAuth 2.0 Client Identifier valid at the Authorization Server.'),
    );
    expect(state?.terms).toEqual(['state']);
    expect(rest).toEqual([
      paragraph(
        'The following is the non-normative example request that would be sent by the User Agent to the Authorization Server in response to the HTTP 302 redirect response by the Client above (with line wraps within values for display purposes only):',
      ),
      {
        kind: 'code',
        text: [
          '  GET /authorize?',
          '    response_type=code',
          '    &scope=openid%20profile%20email',
          '    &client_id=s6BhdRkqt3',
          '    &state=af0ifjsldkj',
          '    &redirect_uri=https%3A%2F%2Fclient.example.org%2Fcb HTTP/1.1',
          '  Host: server.example.com',
        ].join('\n'),
      },
    ]);
  });

  it('has a table of data, and its caption, which stands in a table of its own, as a paragraph', () => {
    const [, , table, caption, ...rest] = section('core', '3').blocks;
    expect(table).toEqual({
      kind: 'table',
      headerRows: 1,
      text: [
        'Property\tAuthorization Code Flow\tImplicit Flow\tHybrid Flow',
        'All tokens returned from Authorization Endpoint\tno\tyes\tno',
        'All tokens returned from Token Endpoint\tyes\tno\tno',
        'Tokens not revealed to User Agent\tyes\tno\tno',
        'Client can be authenticated\tyes\tno\tyes',
        'Refresh Token possible\tyes\tno\tyes',
        'Communication in one round trip\tno\tyes\tno',
        'Most communication server-to-server\tyes\tno\tvaries',
      ].join('\n'),
    });
    expect(caption).toEqual(paragraph('OpenID Connect Authentication Flows'));
    expect(rest).toEqual([]);
  });

  it('has a definition for each reference, and a table of the authors', () => {
    expect(section('core', '19.1').blocks).toEqual([
      cited('CORS', 'Opera Software ASA, “Cross-Origin Resource Sharing,” July 2010.'),
      cited(
        'E.164',
        'International Telecommunication Union, “E.164: The international public telecommunication numbering plan,” 2010.',
      ),
    ]);
    expect(section('core', 'authors-addresses').blocks).toEqual([
      {
        kind: 'table',
        headerRows: 0,
        text: '\tNat Sakimura\n\tNAT.Consulting\nURI:\thttps://nat.sakimura.org/',
      },
    ]);
  });

  it('has numbers on the items of an ordered list only', () => {
    const [, first, second] = section('core', '3.1.3.7').blocks;
    expect([first, second]).toEqual([
      item(
        'If the ID Token is encrypted, decrypt it using the keys and algorithms that the Client specified during Registration that the OP was to use to encrypt the ID Token. If encryption was negotiated with the OP at Registration time and the ID Token is not encrypted, the RP SHOULD reject it.',
        { marker: '1.' },
      ),
      item(
        'The Issuer Identifier for the OpenID Provider (which is typically obtained during Discovery) MUST exactly match the value of the iss (issuer) Claim.',
        { marker: '2.' },
      ),
    ]);
    expect(section('auth', '4.1.1').blocks).toEqual([
      item('openid.mode'),
      { ...paragraph('Value: "associate"'), depth: 1 },
      item('openid.assoc_type'),
      { ...paragraph('Value: Preferred association type'), depth: 1 },
      { ...paragraph('Default: "HMAC-SHA1"'), depth: 1 },
      { ...paragraph('Note: Optional; Currently only one value.'), depth: 1 },
    ]);
  });
});

describe('version 2', () => {
  it('has all its sections at h1 and its title as a paragraph', () => {
    const { title } = read(PAGES.caep);
    expect(title).toBeUndefined();
    const name = 'OpenID Continuous Access Evaluation Profile 1.0 - draft 02';
    expect(rowsOf('caep')).toEqual([
      ['front', none, name, 1, none, 'front', none],
      ['abstract', none, 'Abstract', 1, none, 'body', 'rfc.abstract'],
      ['table-of-contents', none, 'Table of Contents', 1, none, 'toc', 'rfc.toc'],
      ['1', '1', 'Introduction', 1, none, 'body', 'introduction'],
      ['1.1', '1.1', 'Notational Considerations', 2, '1', 'body', 'notational-considerations'],
      ['2', '2', 'Optional Event Claims', 1, none, 'body', 'optional-event-claims'],
      ['3', '3', 'Event Types', 1, none, 'body', 'event-types'],
      ['3.1', '3.1', 'Session Revoked', 2, '3', 'body', 'session-revoked'],
      ['4', '4', 'Normative References', 1, none, 'references', 'rfc.references'],
      ['A', 'A', 'Acknowledgements', 1, none, 'acknowledgements', 'acknowledgements'],
      ['B', 'B', 'Notices', 1, none, 'boilerplate', 'notices'],
      ['authors-addresses', none, "Authors' Addresses", 1, none, 'boilerplate', 'rfc.authors'],
    ]);
    expect(section('caep', 'front').blocks).toEqual([
      ...['T. Cappalli', 'Microsoft', 'A. Tulshibagwale', 'Google', 'August 09, 2021'].map(
        paragraph,
      ),
      paragraph(`${name}\nopenid-caep-specification-1_0`),
    ]);
  });

  it('has a list inside a description, and an example under the name of its figure', () => {
    const blocks = section('caep', '2').blocks.slice(2);
    expect(blocks.slice(0, 6)).toEqual([
      pair(
        'initiating_entity',
        'OPTIONAL, JSON string: describes the entity that invoked the event.',
      ),
      // Its term is empty on the page.
      { kind: 'definition', text: 'This MUST be one of the following strings:' },
      item('admin: an administrative action triggered the event'),
      item('user: an end-user action triggered the event'),
      item('policy: a policy evaluation triggered the event'),
      item('system: a system or platform assertion triggered the event'),
    ]);
    expect(blocks.slice(7, 9)).toEqual([
      {
        kind: 'code',
        text: [
          '{',
          '    "reason_admin": {',
          '        "en": "Landspeed Policy Violation: C076E82F",',
          '        "de": "Landspeed-Richtlinienverstoss: C076E82F",',
          '        "es-410": "Violacion de la politica de landspeed: C076E82F"',
          '    }',
          '}',
        ].join('\n'),
        anchor: 'rfc.figure.1',
        ids: ['rfc.figure.1', 'optional-claims-reason-admin-example'],
      },
      paragraph('Figure 1: Example: Administrative reason information with multiple languages'),
    ]);
  });

  it('has its contents two deep, its references as pairs, and an author without the hidden name', () => {
    expect(section('caep', 'table-of-contents').blocks).toEqual([
      item('1. Introduction'),
      item('1.1. Notational Considerations', { depth: 2 }),
      item('2. Optional Event Claims'),
      item('3. Event Types'),
    ]);
    expect(section('caep', '4').blocks).toEqual([
      cited(
        'RFC2119',
        'Bradner, S., "Key words for use in RFCs to Indicate Requirement Levels", BCP 14, RFC 2119, DOI 10.17487/RFC2119, March 1997.',
      ),
      cited(
        'WebAuthn',
        'Balfanz, D., "Web Authentication: An API for accessing Public Key Credentials Level 2", April 2021.',
      ),
    ]);
    expect(PAGES.caep).toContain('<span class="family-name">Cappalli</span>');
    expect(section('caep', 'authors-addresses').blocks).toEqual(
      ['Tim Cappalli', 'Microsoft'].map(paragraph),
    );
  });
});

describe('nothing is lost', () => {
  const APPENDIX = /(?<=<h[13][^>]*>\s*(?:<a [^>]*>)?)Appendix/g;
  it.each([
    [
      'core',
      [
        /<table[^>]*class="TOCbug"[\s\S]*?<\/table>/g,
        /<span> \(<\/span><span class='info'>[\s\S]*?<\/span><span>\)<\/span>/g,
        /<h1>[\s\S]*?<\/h1>/g,
        APPENDIX,
      ],
      1100,
    ],
    [
      'auth',
      [
        /<table[^>]*class="bug"[\s\S]*?<\/table>/g,
        /<span> \(<\/span><span class="info">[\s\S]*?<\/span><span>\)<\/span>/g,
        /<span class="title">[\s\S]*?<\/span>/g,
        APPENDIX,
      ],
      500,
    ],
    ['caep', [/<span class="n hidden">[\s\S]*?<\/span>\s*<\/span>/g, APPENDIX], 800],
  ] as const)(
    'but buttons, hidden words, the title, and the word "Appendix": %s',
    (page, leftOut, least) => {
      const words = documentWords(sectionsOf(page));
      expect(words).toEqual(pageWords(PAGES[page], leftOut));
      expect(words.length).toBeGreaterThan(least);
    },
  );

  it('of the addresses on a page', () => {
    const ids = documentIds(sectionsOf('caep'));
    expect(ids).toEqual(pageIds(PAGES.caep));
    expect(ids).toHaveLength(36);
  });
});
