/**
 * @fileoverview Which documents a citation finds, from the text a person writes to the catalog's entries, over a small catalog of real documents.
 * @module tests/domain/reference/resolve
 */

import { describe, expect, it } from 'vitest';
import { parseReference } from '../../../src/domain/reference/parse.js';
import {
  type CatalogLookup,
  resolveReference,
  targetBody,
} from '../../../src/domain/reference/resolve.js';
import { catalog, GROUPS, LISTINGS, smallCatalog } from '../../helpers/small-catalog.js';

const everyList = catalog();

/** A resolution with ids for entries, and without the lists that are empty. */
function resolve(text: string, lookup: CatalogLookup = everyList) {
  const citation = parseReference(text);
  if (!citation) return;
  const result = resolveReference(citation, lookup);
  const ids = (entries: readonly { id: string }[]) => entries.map(({ id }) => id);
  if (result.outcome === 'ambiguous') {
    const { outcome: _, candidates, ...notes } = result;
    return { ambiguous: ids(candidates), ...notes };
  }
  if (result.outcome === 'found') {
    const { outcome: _, entries, alsoNamed, ...notes } = result;
    return { found: ids(entries), ...(alsoNamed.length > 0 && { alsoNamed }), ...notes };
  }
  const { near, ...rest } = result;
  return { ...rest, ...(near.length > 0 && { near: ids(near) }) };
}

const found = (...ids: string[]) => ({ found: ids });

describe('the table of results in the design', () => {
  it.each<[string, ReturnType<typeof resolve>]>([
    ['Encoding', { found: ['whatwg-encoding'], alsoNamed: ['w3c-encoding'] }],
    ['URL', { found: ['whatwg-url'], alsoNamed: ['RFC1738', 'url-1'] }],
    ['Fullscreen', { found: ['whatwg-fullscreen'], alsoNamed: ['w3c-fullscreen'] }],
    ['WebSockets', { found: ['whatwg-websockets'], alsoNamed: ['w3c-websockets'] }],
    ['HTML', { found: ['whatwg-html'], alsoNamed: ['html52', 'w3c-html'] }],
    ['DOM', { found: ['whatwg-dom'], alsoNamed: ['w3c-dom'] }],
    ['ActivityPub', found('activitypub10')],
    ['CSS Grid', found('css-grid-2')],
    ['Linked Data Platform', found('w3c-ldp')],
    ['LDP', { ambiguous: ['RFC5036', 'w3c-ldp'] }],
    ['XML Signature Requirements', { found: ['RFC2807'], alsoNamed: ['xmldsig-requirements'] }],
    ['HTTP', { ambiguous: ['RFC9110', 'RFC9111', 'RFC9112', 'RFC9113', 'RFC9114'] }],
    ['OAuth', { ambiguous: ['RFC6749', 'RFC6750', 'RFC9700', 'draft-ietf-oauth-v2-1'] }],
    ['BCP 14', found('RFC2119', 'RFC8174')],
    ['SAML 2.0', found('SAML-CORE-2.0', 'SAML-BINDINGS-2.0', 'SAML-CONFORMANCE-2.0')],
    ['JSON Schema 2020-12', found('JSONSCHEMA-CORE-2020-12', 'JSONSCHEMA-VALIDATION-2020-12')],
    ['SP 800-53 AC-2', { found: ['SP800-53r5'], locator: { kind: 'control', value: 'ac-2' } }],
    [
      'FIPS 186-4',
      {
        outcome: 'not_found',
        near: ['FIPS186-5'],
        missingVersion: '4',
        needs: { kind: 'entry', body: 'nist', ids: ['FIPS186-4'] },
      },
    ],
    ['MQTT 3.1', { outcome: 'not_found', near: ['MQTT-3.1.1', 'MQTT-5.0'], missingVersion: '3.1' }],
    [
      'draft-ietf-httpapi-idempotency-key-header-07',
      {
        found: ['draft-ietf-httpapi-idempotency-key-header'],
        version: '07',
        needs: { kind: 'version', version: '07' },
      },
    ],
    ['RFC 26', { outcome: 'never_issued' }],
    ['RFC 99999', { outcome: 'not_found', highestRfc: 10107 }],
    ['RFC 2119 and RFC 8174', { ambiguous: ['RFC2119', 'RFC8174'] }],
    // No section has this heading, so that neither place is quietly left out.
    [
      'RFC 9110 §15.6.4 and §9.2',
      { found: ['RFC9110'], locator: { kind: 'text', value: '15.6.4 and §9.2' } },
    ],
  ])('%s', (reference, result) => {
    expect(resolve(reference)).toEqual(result);
  });

  it('does not depend on the order in which the lists were read', () => {
    const backwards = catalog({ reversed: true });
    const names = [
      'Encoding',
      'URL',
      'HTML',
      'ActivityPub',
      'CSS Grid',
      'CSS Snapshot',
      'LDP',
      'XML Signature Requirements',
      'TLS 1.3',
      'OpenAPI 3.1',
      'MQTT 3.1',
      'ES2031',
    ];
    const sorted = (reference: string, lookup: CatalogLookup) => {
      const result = resolve(reference, lookup);
      return result && 'ambiguous' in result
        ? { ...result, ambiguous: result.ambiguous.toSorted() }
        : result && 'alsoNamed' in result
          ? { ...result, alsoNamed: result.alsoNamed.toSorted() }
          : result;
    };
    expect(names.map((name) => sorted(name, backwards))).toEqual(
      names.map((name) => sorted(name, everyList)),
    );
  });
});

describe('an id from an earlier answer', () => {
  it('leads back to its own entry, each one of them', () => {
    const ids = LISTINGS.map(({ id }) => id);
    expect(ids).toEqual(
      expect.arrayContaining([
        ...['RFC9110', 'draft-ietf-oauth-v2-1', 'WCAG22', 'w3c-encoding', 'w3c-ldp', 'w3c-html'],
        ...['whatwg-fetch', 'ECMA262-2026', 'ECMA262-draft', 'openid-connect-core-1_0'],
        ...['OPENAPI-3.1.2', 'JSONSCHEMA-CORE-2020-12', 'GRAPHQL-2026-09', 'SP800-53r5'],
        ...['FIPS186-5', 'MQTT-5.0', 'CSAF-2.0-ERRATA01', 'MCP-2025-11-25', 'SEP-2663'],
        ...['CLOUDEVENTS-1.0.2', 'OCI-IMAGE-1.1.1', 'COMMONMARK-0.30'],
      ]),
    );
    expect(ids.map((id) => resolve(id))).toEqual(ids.map((id) => found(id)));
  });

  it('is read in any case', () => {
    const ids = LISTINGS.map(({ id }) => id);
    const astray = ids.flatMap((id) =>
      [id.toLowerCase(), id.toUpperCase()].filter((written) => {
        const result = resolve(written);
        return !(result && 'found' in result && result.found.join() === id);
      }),
    );
    expect(astray).toEqual([]);
  });

  it('leads to its entry where it is also the name of its whole series', () => {
    const level = (id: string, more: object) => ({
      id,
      body: 'w3c' as const,
      series: 'page-visibility',
      title: 'Page Visibility',
      status: 'Recommendation',
      url: `https://www.w3.org/TR/${id}/`,
      ...more,
    });
    const lookup = smallCatalog([
      level('page-visibility', { version: '1' }),
      level('page-visibility-2', { version: '2', seriesDefault: true }),
    ]);
    expect(resolve('Page Visibility', lookup)).toMatchObject(found('page-visibility-2'));
    expect(resolve('page-visibility', lookup)).toEqual(found('page-visibility'));
  });

  it('leads to the replaced document itself, and its address does too', () => {
    // The names of these belong to the documents that replaced them.
    expect(resolve('RFC8446')).toEqual(found('RFC8446'));
    expect(resolve('https://www.w3.org/TR/encoding/')).toEqual(found('w3c-encoding'));
    const strays = LISTINGS.filter(({ url, id }) => {
      const result = resolve(url);
      return !(result && 'found' in result && result.found.join() === id);
    });
    expect(strays.map(({ id }) => id)).toEqual([]);
  });
});

describe('a name', () => {
  it('goes on to the replacement that kept the title, and only to that one', () => {
    expect(resolve('TLS 1.3')).toEqual({ found: ['RFC9846'], alsoNamed: ['RFC8446'] });
    expect(resolve('Per Hop Behavior Identification Codes')).toEqual({
      found: ['RFC3140'],
      alsoNamed: ['RFC2836'],
    });
    // Its successor is titled Version 1.3.
    expect(resolve('TLS 1.2')).toEqual(found('RFC5246'));
  });

  it('collapses a series to its default only when the default has the name', () => {
    expect(resolve('CSS Snapshot')).toEqual(found('css-2026'));
    expect(resolve('CSS 2.1')).toEqual(found('CSS2'));
  });

  it('means a standard before the list of its corrections', () => {
    expect(resolve('Common Security Advisory Framework Version 2.0')).toEqual({
      found: ['CSAF-2.0'],
      alsoNamed: ['CSAF-2.0-ERRATA01'],
    });
    const url = 'https://a.example/';
    const title = 'WS-Reliability v1.1';
    const lookup = smallCatalog([
      {
        id: 'WSRM-WS_RELIABILITY-1.1-ERRATA-CD1.0',
        body: 'oasis',
        title,
        status: 'Committee Draft 1.0',
        url,
      },
      { id: 'WSRM-WS_RELIABILITY-1.1-SPEC', body: 'oasis', title, status: 'OASIS Standard', url },
    ]);
    expect(resolve('WS-Reliability 1.1', lookup)).toEqual({
      found: ['WSRM-WS_RELIABILITY-1.1-SPEC'],
      alsoNamed: ['WSRM-WS_RELIABILITY-1.1-ERRATA-CD1.0'],
    });
    expect(resolve('WSRM-WS_RELIABILITY-1.1-ERRATA-CD1.0', lookup)).toEqual(
      found('WSRM-WS_RELIABILITY-1.1-ERRATA-CD1.0'),
    );
  });

  it('means a series before an approval whose text can’t be read', () => {
    const docBook = (id: string, more: object) => ({
      id,
      body: 'oasis' as const,
      title: `DocBook v${id.slice(-3)}`,
      status: 'OASIS Standard',
      url: `https://a.example/${id}`,
      version: id.slice(-3),
      ...more,
    });
    const textUrl = 'https://a.example/text';
    const series = { series: 'DOCBOOK', seriesDefault: true, textUrl };
    const linkOnly = docBook('DOCBOOK-4.1', {});
    const lookup = smallCatalog([linkOnly, docBook('DOCBOOK-5.2', series)]);
    expect(resolve('DocBook', lookup)).toEqual({
      found: ['DOCBOOK-5.2'],
      alsoNamed: ['DOCBOOK-4.1'],
    });
    expect(resolve('DocBook 4.1', lookup)).toEqual(found('DOCBOOK-4.1'));
    expect(resolve('DocBook', smallCatalog([linkOnly]))).toEqual(found('DOCBOOK-4.1'));
    // One with a text is as good as the series.
    const other = smallCatalog([
      docBook('DOCBOOK-4.1', { textUrl }),
      docBook('DOCBOOK-5.2', series),
    ]);
    expect(resolve('DocBook', other)).toEqual({ ambiguous: ['DOCBOOK-4.1', 'DOCBOOK-5.2'] });
  });

  const oasis = (id: string, title: string, version: string, more: object = {}) => ({
    id,
    body: 'oasis' as const,
    title,
    version,
    status: 'OASIS Standard',
    url: `https://a.example/${id}`,
    ...more,
  });

  it('means the later one of two that OASIS keeps in different series', () => {
    const cmis = (id: string, version: string, more: object = {}) =>
      oasis(id, `Content Management Interoperability Services (CMIS) v${version}`, version, {
        series: id.slice(0, -version.length - 1),
        seriesDefault: true,
        ...more,
      });
    const older = cmis('CMIS-SPEC-1.0', '1.0', { newerInSeries: ['CMIS-1.1'] });
    const lookup = smallCatalog([older, cmis('CMIS-1.1', '1.1')]);
    expect(resolve('CMIS', lookup)).toEqual({ found: ['CMIS-1.1'], alsoNamed: ['CMIS-SPEC-1.0'] });
    expect(resolve('CMIS 1.0', lookup)).toEqual(found('CMIS-SPEC-1.0'));
    expect(resolve('CMIS 1.1', lookup)).toEqual(found('CMIS-1.1'));
    // A standard doesn't give way to a later text that is none.
    const status = 'Committee Specification 01';
    const unapproved = smallCatalog([older, cmis('CMIS-1.1', '1.1', { status })]);
    expect(resolve('CMIS', unapproved)).toEqual({ ambiguous: ['CMIS-SPEC-1.0', 'CMIS-1.1'] });
  });

  it('with a version means the one whose number is as high, however many places it has', () => {
    const lookup = smallCatalog([
      oasis('UDDI-2', 'UDDI v2', '2', { newerInSeries: ['UDDI-3.0.2'] }),
      oasis('UDDI-3.0.2', 'UDDI v3.0.2', '3.0.2'),
    ]);
    expect(resolve('UDDI', lookup)).toEqual({ found: ['UDDI-3.0.2'], alsoNamed: ['UDDI-2'] });
    expect(resolve('UDDI 2.0', lookup)).toEqual(found('UDDI-2'));
    expect(resolve('UDDI 3.0.2', lookup)).toEqual(found('UDDI-3.0.2'));
  });

  it('with a version is looked for in the series that went into the one it means', () => {
    const pkcs = (part: string, version: string, newerInSeries: string[] = []) =>
      oasis(`PKCS11-${part}-${version}`, `PKCS #11 ${part} Version ${version}`, version, {
        series: `PKCS11-${part}`,
        newerInSeries,
      });
    const lookup = smallCatalog([
      { ...pkcs('SPEC', '3.2'), seriesDefault: true },
      pkcs('SPEC', '3.1', ['PKCS11-SPEC-3.2']),
      ...['BASE', 'CURR'].flatMap((part) => [
        { ...pkcs(part, '3.0', ['PKCS11-SPEC-3.1', 'PKCS11-SPEC-3.2']), seriesDefault: true },
        pkcs(part, '2.40', [`PKCS11-${part}-3.0`, 'PKCS11-SPEC-3.1', 'PKCS11-SPEC-3.2']),
      ]),
    ]);
    expect(resolve('PKCS #11', lookup)).toEqual({
      found: ['PKCS11-SPEC-3.2'],
      alsoNamed: ['PKCS11-BASE-3.0', 'PKCS11-CURR-3.0'],
    });
    expect(resolve('PKCS #11 3.1', lookup)).toEqual(found('PKCS11-SPEC-3.1'));
    expect(resolve('PKCS #11 2.40', lookup)).toEqual({
      ambiguous: ['PKCS11-BASE-2.40', 'PKCS11-CURR-2.40'],
    });
    expect(resolve('PKCS #11 9.9', lookup)).toMatchObject({ outcome: 'not_found' });
  });

  it('can have the form of an identifier that no list has', () => {
    const title = 'Security Assertion Markup Language (SAML) v1.1';
    const lookup = smallCatalog([
      oasis('SECURITY-ASSERTION-MARKUP-LANGUAGE-SAML-1.1', title, '1.1'),
    ]);
    const card = found('SECURITY-ASSERTION-MARKUP-LANGUAGE-SAML-1.1');
    expect(resolve('SAML 1.1', lookup)).toEqual(card);
    expect(resolve('OASIS SAML v1.1', lookup)).toEqual(card);
    expect(resolve('SAML 1.0', lookup)).toEqual({ outcome: 'not_found' });
  });

  it('with a version means the parts that have it, each in a series of its own', () => {
    const part = (version: string, name: string, isUsual: boolean) =>
      oasis(
        `OPENDOCUMENT-${version}-${name}`,
        `Open Document Format (OpenDocument) Version ${version}. ${name}`,
        version,
        { series: `OPENDOCUMENT-${name}`, ...(isUsual && { seriesDefault: true }) },
      );
    const whole = oasis('OPENDOCUMENT-1.2', 'Open Document Format (OpenDocument) 1.2', '1.2');
    const lookup = smallCatalog([
      ...['1.3', '1.4'].flatMap((version) => [
        part(version, 'PART1-INTRODUCTION', version === '1.4'),
        part(version, 'PART2-PACKAGES', version === '1.4'),
      ]),
      whole,
      // A part with the title of the whole.
      { ...whole, id: 'OPENDOCUMENT-1.2-PART1', url: 'https://b.example/' },
    ]);
    expect(resolve('ODF', lookup)).toEqual({
      ambiguous: ['OPENDOCUMENT-1.4-PART1-INTRODUCTION', 'OPENDOCUMENT-1.4-PART2-PACKAGES'],
    });
    expect(resolve('ODF 1.3', lookup)).toEqual({
      ambiguous: ['OPENDOCUMENT-1.3-PART1-INTRODUCTION', 'OPENDOCUMENT-1.3-PART2-PACKAGES'],
    });
    expect(resolve('OpenDocument 1.2', lookup)).toEqual(found('OPENDOCUMENT-1.2'));
  });

  it('with a version that only one of its parts has means that part', () => {
    const part = (version: string, name: string, more: object = {}) =>
      oasis(`AKN-CORE-${version}-${name}`, 'Akoma Ntoso', version, {
        series: `AKN-CORE-${name}`,
        ...more,
      });
    const lookup = smallCatalog([
      part('1.0', 'PART1-VOCABULARY'),
      part('1.0', 'PART2-SPECS', { seriesDefault: true }),
      part('2.0', 'PART2-SPECS', { title: 'Akoma Ntoso Version 2.0. Part 2: Specifications' }),
    ]);
    expect(resolve('Akoma Ntoso 2.0', lookup)).toEqual(found('AKN-CORE-2.0-PART2-SPECS'));
  });

  it('with a version that none of its parts has says that there is no such version', () => {
    const part = (name: string) =>
      oasis(`ODATA-4.01-${name}`, `OData Version 4.01. ${name}`, '4.01', {
        aliases: ['OData 4.01'],
        series: `ODATA-${name}`,
      });
    const lookup = smallCatalog([part('PART1-PROTOCOL'), part('PART2-URL-CONVENTIONS')]);
    expect(resolve('OData 9.0', lookup)).toEqual({
      outcome: 'not_found',
      missingVersion: '9.0',
      near: ['ODATA-4.01-PART1-PROTOCOL', 'ODATA-4.01-PART2-URL-CONVENTIONS'],
    });
  });

  it('with a version stays ambiguous between documents that state none', () => {
    expect(resolve('OAuth 3.0')).toEqual(resolve('OAuth'));
  });

  it('with a version that several parts of a series have means the usual one', () => {
    const soap = (id: string, version: string, more: object = {}) => ({
      id,
      body: 'w3c' as const,
      series: 'SOAP',
      title: `SOAP ${id}`,
      version,
      status: 'Recommendation',
      url: `https://a.example/${id}`,
      ...more,
    });
    const lookup = smallCatalog([
      soap('w3c-SOAP', '1.1'),
      soap('soap12-part3', '1.2'),
      soap('soap12-part1', '1.2', { seriesDefault: true }),
    ]);
    expect(resolve('SOAP 1.2', lookup)).toEqual(found('soap12-part1'));
    expect(resolve('SOAP 1.1', lookup)).toEqual(found('w3c-SOAP'));
  });

  it('written by hand says which retired document of that name it leaves aside', () => {
    const fetch = {
      id: 'whatwg-fetch',
      body: 'whatwg' as const,
      title: 'Fetch Standard',
      status: 'Living Standard',
      url: 'https://fetch.example/',
    };
    const cors = {
      id: 'w3c-cors',
      body: 'w3c' as const,
      title: 'Cross-Origin Resource Sharing',
      status: 'Retired',
      supersededBy: ['whatwg-fetch'],
      url: 'https://cors.example/',
    };
    const lookup = smallCatalog([fetch, cors]);
    expect(resolve('CORS', lookup)).toEqual({ found: ['whatwg-fetch'], alsoNamed: ['w3c-cors'] });
    expect(resolve('w3c-cors', lookup)).toEqual(found('w3c-cors'));
    expect(resolve('Cross-Origin Resource Sharing', lookup)).toEqual(found('w3c-cors'));
  });

  it('with its publisher means that publisher’s, though another has replaced it under the same title', () => {
    const twin = (body: 'w3c' | 'whatwg', more: object) => ({
      id: `${body}-encoding`,
      body,
      title: 'Encoding',
      url: `https://${body}.example/`,
      status: 'Living Standard',
      ...more,
    });
    const lookup = smallCatalog([
      twin('whatwg', {}),
      twin('w3c', { status: 'Retired', supersededBy: ['whatwg-encoding'] }),
    ]);
    expect(resolve('W3C Encoding', lookup)).toEqual(found('w3c-encoding'));
    expect(resolve('Encoding', lookup)).toEqual({
      found: ['whatwg-encoding'],
      alsoNamed: ['w3c-encoding'],
    });
  });

  it('stays ambiguous between a current document and one whose standing is unknown', () => {
    const pair = (status: string) =>
      smallCatalog([
        {
          id: 'A-1',
          body: 'oasis',
          title: 'Twins',
          status: 'OASIS Standard',
          url: 'https://a.example/',
        },
        { id: 'B-1', body: 'nist', title: 'Twins', status, url: 'https://b.example/' },
      ]);
    expect(resolve('Twins', pair('Withdrawn'))).toEqual({ found: ['A-1'], alsoNamed: ['B-1'] });
    expect(resolve('Twins', pair('Under a cloud'))).toEqual({ ambiguous: ['A-1', 'B-1'] });
  });

  it('with a version means the one document that has it', () => {
    const twin = (id: string, version: string) => ({
      id,
      body: 'oasis' as const,
      series: id,
      version,
      title: 'Twins',
      status: 'OASIS Standard',
      url: `https://${version}.example/`,
    });
    const lookup = smallCatalog([twin('A', '1.0'), twin('B', '2.0')]);
    expect(resolve('Twins', lookup)).toEqual({ ambiguous: ['A', 'B'] });
    expect(resolve('Twins @2.0', lookup)).toEqual(found('B'));
  });

  it('can have its publisher beside it', () => {
    expect(resolve('W3C Encoding')).toEqual(found('w3c-encoding'));
    expect(resolve('Encoding (W3C)')).toEqual(found('w3c-encoding'));
    expect(resolve('WHATWG URL')).toEqual(found('whatwg-url'));
  });

  it('can have a version after it that no title has', () => {
    expect(resolve('ARIA 1.2')).toEqual(found('wai-aria-1.2'));
    expect(resolve('ARIA 1.1')).toEqual(found('wai-aria-1.1'));
    expect(resolve('OIDC Core 1.0')).toEqual(found('openid-connect-core-1_0'));
    expect(resolve('SSDF 1.1')).toEqual(found('SP800-218'));
    expect(resolve('ARIA 1.9')).toEqual({
      outcome: 'not_found',
      near: ['wai-aria-1.2', 'wai-aria-1.1'],
      missingVersion: '1.9',
    });
  });

  it('is not found by its first word, which is only a candidate', () => {
    expect(resolve('GraphQL foo bar')).toEqual({ outcome: 'not_found', near: ['GRAPHQL-2026-09'] });
    // Its whole title is "CloudEvents", which says nothing of the other words.
    expect(resolve('CloudEvents foo bar')).toEqual({
      outcome: 'not_found',
      near: ['CLOUDEVENTS-1.0.2'],
    });
    expect(resolve('GraphQL specification')).toEqual(found('GRAPHQL-2026-09'));
    expect(resolve('Linked Data Platform Primer')).toEqual({
      outcome: 'not_found',
      near: ['w3c-ldp'],
    });
  });

  it.each(['image', 'runtime', 'distribution', 'C', '???'])('finds nothing for "%s"', (word) => {
    expect(resolve(word)).toEqual({ outcome: 'not_found' });
  });

  it('beats an identifier or an address inside it', () => {
    expect(resolve('SAML Conformance Clause for AS4/ebMS')).toEqual(
      found('EBMS-3.0-SAML-CONFORMANCE-1.0'),
    );
    expect(resolve('SAML Conformance')).toEqual(found('SAML-CONFORMANCE-2.0'));
    expect(resolve('Offer/Answer Considerations for G723 Annex A and G729 Annex B')).toEqual(
      found('RFC7261'),
    );
    expect(resolve('RFC 7261 Annex A')).toEqual({
      ...found('RFC7261'),
      locator: { kind: 'number', value: 'A' },
    });
    expect(resolve('Ambiguity of Uppercase vs Lowercase in RFC 2119 Key Words')).toEqual(
      found('RFC8174'),
    );
    expect(resolve('PKCS #1')).toEqual(found('RFC8017'));
  });

  it('is found with its number written apart', () => {
    expect(['OAuth 2', 'TLS 1.3', 'HTTP/2'].map((name) => resolve(name))).toEqual([
      found('RFC6749'),
      { found: ['RFC9846'], alsoNamed: ['RFC8446'] },
      found('RFC9113'),
    ]);
  });

  // People write the number against the name as often as apart from it.
  it.each([
    ['OAuth2', 'RFC6749'],
    ['TLS1.3', 'RFC9846'],
    ['HTTP2', 'RFC9113'],
    ['ARIA1.2', 'wai-aria-1.2'],
  ])('is found with its number joined to it: "%s"', (name, id) => {
    expect(resolve(name)).toMatchObject(found(id));
  });

  it('can be in the other number, unless it is an acronym', () => {
    expect(resolve('JSON Web Tokens')).toEqual(found('RFC7519'));
    expect(resolve('Linked Data Platforms')).toEqual(found('w3c-ldp'));
    // Not the documents of HTTP.
    expect(resolve('HTTPS')).toEqual({ outcome: 'not_found' });
  });

  it('written by hand can have its publisher beside it too', () => {
    expect(resolve('IETF OAuth 2.0')).toEqual(found('RFC6749'));
    expect(resolve('OAuth 2.0 (IETF)')).toEqual(found('RFC6749'));
    expect(resolve('W3C OAuth 2.0')).toMatchObject({ outcome: 'not_found' });
  });
});

describe('a text with an identifier in it', () => {
  it('is a citation when the rest is the document’s title, numbers, and date', () => {
    const ways = [
      'RFC 9110 (HTTP Semantics)',
      'HTTP Semantics, RFC 9110, June 2022',
      '[RFC9110] Fielding, R., Ed., Nottingham, M., Ed., and J. Reschke, Ed., "HTTP Semantics", STD 97, RFC 9110, DOI 10.17487/RFC9110, June 2022, <https://www.rfc-editor.org/info/rfc9110>.',
      'RFC 9110 — Section 15.6.4',
      'RFC 9110 (June 2022)',
      'RFC 9110, 2022',
    ];
    expect(ways.map((way) => resolve(way))).toEqual([
      found('RFC9110'),
      found('RFC9110'),
      found('RFC9110'),
      { ...found('RFC9110'), locator: { kind: 'number', value: '15.6.4' } },
      found('RFC9110'),
      found('RFC9110'),
    ]);
  });

  it('is none when the rest is another title, another date, or has a number of its own', () => {
    expect(resolve('RFC 9110 (June 2021)')).toEqual({ outcome: 'not_found', near: ['RFC9110'] });
    expect(resolve('RFC 9110 (HTTP Caching)')).toEqual({ outcome: 'not_found', near: ['RFC9110'] });
    expect(resolve('HTTP Semantics, RFC 9110, June 2019')).toEqual({
      outcome: 'not_found',
      near: ['RFC9110'],
    });
  });

  it('keeps the place that an address in it names', () => {
    expect(
      resolve('HTTP Semantics, https://www.rfc-editor.org/rfc/rfc9110#section-15.6.4'),
    ).toEqual({ ...found('RFC9110'), locator: { kind: 'anchor', value: 'section-15.6.4' } });
  });
});

describe('a version', () => {
  it('names an ECMA-262 edition by its year or number, and the year after the last one the draft', () => {
    const editions = {
      ES2026: 'ECMA262-2026',
      ES17: 'ECMA262-2026',
      ES2025: 'ECMA262-2025',
      ES6: 'ECMA262-2015',
      ES5: 'ECMA262-5.1',
      ECMAScript: 'ECMA262-2026',
      ES2027: 'ECMA262-draft',
      'ECMAScript 2027 Language Specification': 'ECMA262-draft',
    };
    expect(Object.keys(editions).map((name) => resolve(name))).toEqual(
      Object.values(editions).map((id) => found(id)),
    );
    expect(resolve('ES2031')).toEqual({
      outcome: 'not_found',
      near: ['ECMA262-2026', 'ECMA262-2025', 'ECMA262-2015', 'ECMA262-5.1', 'ECMA262-draft'],
      missingVersion: '2031',
    });
  });

  it('reads two numbers as the newest patch for OpenAPI and OCI, by number and not as text', () => {
    expect(resolve('OpenAPI 3.1')).toEqual(found('OPENAPI-3.1.10'));
    expect(resolve('OpenAPI 3.1.2')).toEqual(found('OPENAPI-3.1.2'));
    expect(resolve('OCI Image Spec 1.1')).toEqual(found('OCI-IMAGE-1.1.1'));
    expect(resolve('OCI Image')).toEqual(found('OCI-IMAGE-1.1.1'));
    expect(resolve('CommonMark 0.31')).toEqual({
      outcome: 'not_found',
      near: ['COMMONMARK-0.31.2', 'COMMONMARK-0.30'],
      missingVersion: '0.31',
    });
  });

  it('can be a date, and means what was in force at its end', () => {
    // The 2026 edition came out in June 2026, and there is none yet for 2027.
    expect(resolve('ECMAScript as of 2027')).toEqual(found('ECMA262-2026'));
    expect(resolve('ECMAScript as of June 2026')).toEqual(found('ECMA262-2026'));
    expect(resolve('ECMAScript as of May 2026')).toEqual(found('ECMA262-2025'));
    expect(resolve('GraphQL as of 2025')).toEqual(found('GRAPHQL-2025-09'));
    expect(resolve('RFC 9110 as of 2022')).toEqual(found('RFC9110'));
    expect(resolve('RFC 9110 as of 2021')).toEqual({
      outcome: 'not_found',
      near: ['RFC9110'],
      missingVersion: '2021-12-31',
    });
  });

  it('of a draft is a revision, unless the digits belong to its name', () => {
    expect(resolve('draft-ietf-oauth-v2-1-18')).toEqual(found('draft-ietf-oauth-v2-1'));
    expect(resolve('draft-ietf-oauth-v2-1-19')).toEqual({
      outcome: 'not_found',
      near: ['draft-ietf-oauth-v2-1'],
      missingVersion: '19',
    });
    expect(resolve('draft-ietf-ipsec-ah-hmac-md5-96')).toEqual(
      found('draft-ietf-ipsec-ah-hmac-md5-96'),
    );
    expect(resolve('draft-ietf-ipsec-ah-hmac-md5-03')).toEqual(
      found('draft-ietf-ipsec-ah-hmac-md5'),
    );
  });

  it('of a NIST number published in parts is of each part that has it', () => {
    expect(resolve('SP 800-57')).toEqual(found('SP800-57pt1r5', 'SP800-57pt2r1'));
    expect(resolve('SP 800-57 Rev. 1')).toEqual(found('SP800-57pt2r1'));
    expect(resolve('SP 800-57 Part 1')).toEqual(found('SP800-57pt1r5'));
  });

  it('left out means the usual member of a series, and only a NIST number has one without a mark', () => {
    // A draft that is made up, newer than the revision in force and first in the list.
    const draft = {
      id: 'SP800-53r6-ipd',
      body: 'nist' as const,
      series: 'SP800-53',
      version: '6',
      title: 'Security and Privacy Controls for Information Systems and Organizations',
      status: 'Initial Public Draft',
      published: '2026-11',
      url: 'https://csrc.nist.gov/pubs/sp/800/53/r6/ipd',
    };
    const drafted = smallCatalog([draft, ...LISTINGS]);
    expect(resolve('SP 800-53', drafted)).toEqual(found('SP800-53r5'));
    expect(resolve('SP 800-53 Rev. 6', drafted)).toEqual(found('SP800-53r6-ipd'));

    // W3C marks the usual member itself, so one that isn't marked is a guess.
    const guidelines = (version: string, published: string) => ({
      id: `WCAG${version.replace('.', '')}`,
      body: 'w3c' as const,
      series: 'WCAG',
      version,
      title: `Web Content Accessibility Guidelines (WCAG) ${version}`,
      status: 'Recommendation',
      published,
      url: `https://www.w3.org/TR/WCAG${version.replace('.', '')}/`,
    });
    const unmarked = [guidelines('2.1', '2025-05-06'), guidelines('2.2', '2024-12-12')];
    const [first, ...rest] = unmarked;
    expect(resolve('WCAG', smallCatalog(unmarked))).toEqual({ outcome: 'not_found' });
    const marked = smallCatalog([{ ...first, seriesDefault: true }, ...rest] as typeof unmarked);
    expect(resolve('WCAG', marked)).toEqual(found('WCAG21'));
  });

  it('resolves /TR/WCAG2/ to the newest WCAG 2 Recommendation and never to WCAG 3.0', () => {
    const withWcag3Rec = smallCatalog([
      ...LISTINGS.filter(({ id }) => id !== 'wcag-3.0').map((row) => {
        if (row.id !== 'WCAG22') return row;
        const { seriesDefault: _, ...rest } = row;
        return rest;
      }),
      {
        id: 'wcag-3.0',
        body: 'w3c',
        series: 'wcag',
        seriesDefault: true,
        version: '3.0',
        title: 'W3C Accessibility Guidelines (WCAG) 3.0',
        status: 'Recommendation',
        published: '2028-01-01',
        url: 'https://www.w3.org/TR/wcag-3.0/',
      },
    ]);
    expect(resolve('https://www.w3.org/TR/WCAG2/', withWcag3Rec)).toEqual(found('WCAG22'));
    expect(resolve('https://www.w3.org/TR/WCAG2/#non-text-contrast', withWcag3Rec)).toEqual({
      ...found('WCAG22'),
      locator: { kind: 'anchor', value: 'non-text-contrast' },
    });
    expect(resolve('https://www.w3.org/TR/WCAG/', withWcag3Rec)).toEqual(found('wcag-3.0'));
    expect(resolve('https://www.w3.org/TR/WCAG21/', withWcag3Rec)).toEqual(found('WCAG21'));
    expect(resolve('https://www.w3.org/TR/WCAG20/', withWcag3Rec)).toEqual(found('WCAG20'));
  });

  it('resolves IETF URNs (RFC 2648) and leaves parameter and meeting URNs not_found', () => {
    expect(resolve('urn:ietf:rfc:9110')).toEqual(found('RFC9110'));
    expect(resolve('URN:IETF:RFC:9110 §15.6.4')).toEqual({
      ...found('RFC9110'),
      locator: { kind: 'number', value: '15.6.4' },
    });
    expect(resolve('urn:ietf:bcp:14')).toEqual(found('RFC2119', 'RFC8174'));
    expect(resolve('urn:ietf:std:97')).toEqual(found('RFC9110'));
    expect(resolve('urn:ietf:id:ietf-httpapi-idempotency-key-header-07')).toEqual({
      ...found('draft-ietf-httpapi-idempotency-key-header'),
      version: '07',
      needs: { kind: 'version', version: '07' },
    });
    expect(resolve('urn:ietf:params:xml:ns:yang:1')).toMatchObject({ outcome: 'not_found' });
    expect(resolve('urn:ietf:mtg:118')).toMatchObject({ outcome: 'not_found' });
  });
});

describe('what a request must still settle', () => {
  const needsVersion = (id: string, version: string) => ({
    ...found(id),
    version,
    needs: { kind: 'version', version },
  });

  it('is a NIST publication that no list has, with each id it can have', () => {
    const missing = (near: string[], ids: string[], missingVersion?: string) => ({
      outcome: 'not_found',
      ...(near.length > 0 && { near }),
      ...(missingVersion !== undefined && { missingVersion }),
      needs: { kind: 'entry', body: 'nist', ids },
    });
    expect(resolve('SP 800-53 Rev. 4')).toEqual(
      missing(['SP800-53r5'], ['SP800-53r4', 'SP800-53-4'], '4'),
    );
    // The series writes its revisions with a hyphen.
    expect(resolve('SP 800-63B-3')).toEqual(
      missing(['SP800-63B-4'], ['SP800-63B-3', 'SP800-63Br3'], '3'),
    );
    expect(resolve('SP 800-999')).toEqual(missing([], ['SP800-999']));
    expect(resolve('https://csrc.nist.gov/pubs/sp/800/53/r4/upd3/final')).toEqual(
      missing([], ['SP800-53r4']),
    );
  });

  it('is nothing more once the publication has been read', () => {
    const lookup = smallCatalog([
      ...LISTINGS,
      {
        id: 'FIPS186-4',
        body: 'nist',
        series: 'FIPS186',
        version: '4',
        title: 'Digital Signature Standard (DSS)',
        status: 'Withdrawn',
        published: '2013-07-19',
        withdrawnOn: '2024-02-03',
        url: 'https://csrc.nist.gov/pubs/fips/186-4/final',
        supersededBy: ['FIPS186-5'],
      },
    ]);
    expect(resolve('FIPS 186-4', lookup)).toEqual(found('FIPS186-4'));
    expect(lookup.entry('FIPS186-4')?.currency).toMatchObject({
      isCurrent: false,
      status: 'Withdrawn',
      withdrawnOn: '2024-02-03',
      supersededBy: [{ document: 'FIPS186-5', title: 'Digital Signature Standard (DSS)' }],
    });
  });

  // NIST's lists leave out what is withdrawn, so no member of such a series is marked as the usual one.
  it('is nothing more once a number was read of which every revision is withdrawn', () => {
    const revision = (id: string, published: string) => ({
      id,
      body: 'nist' as const,
      series: 'SP800-16',
      title: 'Information Technology Security Training Requirements',
      status: 'Withdrawn',
      published,
      url: `https://csrc.nist.gov/pubs/${id}`,
    });
    const first = revision('SP800-16', '1998-04');
    const alone = smallCatalog([...LISTINGS, first]);
    expect(resolve('SP 800-16', alone)).toEqual(found('SP800-16'));
    expect(resolve('NIST Special Publication 800-16', alone)).toEqual(found('SP800-16'));
    const both = smallCatalog([
      ...LISTINGS,
      first,
      { ...revision('SP800-16r1', '2009-03'), version: '1' },
    ]);
    expect(resolve('SP 800-16', both)).toEqual(found('SP800-16r1'));
  });

  it('is the rest of a revision’s number, which only its text shows', () => {
    expect(resolve('SP 800-53 Rev. 5.2.0')).toEqual({
      ...found('SP800-53r5'),
      version: '5.2.0',
      needs: { kind: 'text', version: '5.2.0' },
    });
  });

  it('is a stage, a revision, or a commit by its name', () => {
    expect(resolve('MQTT 5.0 @cs01')).toEqual(needsVersion('MQTT-5.0', 'cs01'));
    expect(resolve('https://openid.net/specs/openid-connect-core-1_0-errata2.html')).toEqual(
      needsVersion('openid-connect-core-1_0', 'errata2'),
    );
    expect(resolve('MCP 2025-11-25 @fb2bcf7')).toEqual(needsVersion('MCP-2025-11-25', 'fb2bcf7'));
    expect(resolve('whatwg-fetch@0123abc')).toEqual(needsVersion('whatwg-fetch', '0123abc'));
    // The first seven characters of the commit that the list names, and six, which are too few.
    expect(resolve('whatwg-fetch@a6bf604')).toEqual(found('whatwg-fetch'));
    expect(resolve('whatwg-fetch@a6bf60')).toEqual({
      outcome: 'not_found',
      near: ['whatwg-fetch'],
      missingVersion: 'a6bf60',
    });
  });

  it('is a day for a document that changed, and never a month of the WHATWG', () => {
    const needsDate = (id: string, date: string) => ({
      ...found(id),
      version: date,
      needs: { kind: 'date', date },
    });
    expect(resolve('WCAG 2.2 @2023-10-05')).toEqual(needsDate('WCAG22', '2023-10-05'));
    expect(resolve('CSS Grid as of March 2020')).toEqual(needsDate('css-grid-2', '2020-03-31'));
    expect(resolve('https://www.w3.org/TR/2018/REC-WCAG21-20180605/')).toEqual(
      needsDate('WCAG21', '2018-06-05'),
    );
    expect(resolve('Fetch as of 2026-07')).toEqual({
      ...needsDate('whatwg-fetch', '2026-07-31'),
    });
    // The Review Draft of that month.
    expect(resolve('whatwg-fetch@2026-07')).toEqual(needsVersion('whatwg-fetch', '2026-07'));
    // An MCP version is dated by its first day, and its text changes after it.
    expect(resolve('MCP as of 2026-01')).toEqual(needsDate('MCP-2025-11-25', '2026-01-31'));
    expect(resolve('WCAG 2.2 as of 2025')).toEqual(found('WCAG22'));
  });

  it('is an earlier printing of a JSON Schema release, and the one in force is the entry', () => {
    const page = 'https://json-schema.org/draft/2020-12/draft-bhutton-json-schema';
    expect(resolve(`${page}-00`)).toEqual(
      needsVersion('JSONSCHEMA-CORE-2020-12', 'draft-bhutton-json-schema-00'),
    );
    expect(resolve(`${page}-validation-00`)).toEqual(
      needsVersion('JSONSCHEMA-VALIDATION-2020-12', 'draft-bhutton-json-schema-validation-00'),
    );
    expect(resolve(`${page}-01`)).toEqual(found('JSONSCHEMA-CORE-2020-12'));
    expect(resolve('https://json-schema.org/draft/2020-12/json-schema-core')).toEqual(
      found('JSONSCHEMA-CORE-2020-12'),
    );
  });
});

describe('an address', () => {
  it('that is another text of a specification only has it as a candidate', () => {
    const near = (id: string) => ({ outcome: 'not_found', near: [id] });
    expect(resolve('https://drafts.csswg.org/css-grid-2/')).toEqual(near('css-grid-2'));
    expect(resolve('https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast')).toEqual(
      near('WCAG22'),
    );
  });

  it('finds nothing on a host that only looks like a publisher’s', () => {
    const near = [
      'https://www.rfc-editor.org.example.com/rfc/rfc9110',
      'https://rfc-editor.org@example.com/rfc/rfc9110',
      'https://example.com/rfc-editor.org/rfc/rfc9110',
      'https://xrfc-editor.org/rfc/rfc9110',
      'https://www.rfc-editor.org:8443/rfc/rfc9110',
      'https://fetch.spec.whatwg.org.example.com/',
    ];
    expect(near.map((address) => resolve(address))).toEqual(
      near.map(() => ({ outcome: 'not_found' })),
    );
  });
});

describe('a page of the MCP specification', () => {
  const current = 'MCP-2026-07-28';

  it('is a place in the current version, unless a document has the name', () => {
    expect(resolve('MCP tools')).toEqual({
      ...found(current),
      locator: { kind: 'text', value: 'tools' },
    });
    expect(resolve('MCP server/tools')).toEqual({
      ...found(current),
      locator: { kind: 'text', value: 'server/tools' },
    });
    expect(resolve('MCP Tasks')).toEqual(found('MCP-TASKS-2026-07-28'));
    expect(resolve('MCP DPoP')).toEqual(found('MCP-DPOP'));
  });

  it('can have a place on it, in a version that is named', () => {
    expect(resolve('MCP 2025-11-25 server/tools#tool-names')).toEqual({
      ...found('MCP-2025-11-25'),
      locator: { kind: 'anchor', value: 'server/tools#tool-names' },
    });
  });

  // `server/tools#tool-names` is the id of a section, so `MCP` before it names the current version.
  it.each([
    ['MCP server/tools#tool-names', 'server/tools#tool-names'],
    ['MCP server/tools §tool-names', 'server/tools#tool-names'],
    ['Section 3.2 of MCP server/tools', 'server/tools#3.2'],
  ])('can have a place on it without a version: "%s"', (reference, value) => {
    expect(resolve(reference)).toEqual({ ...found(current), locator: { kind: 'anchor', value } });
  });

  it('that is a document by name keeps the place in the document', () => {
    expect(resolve('MCP DPoP §3')).toEqual({
      ...found('MCP-DPOP'),
      locator: { kind: 'number', value: '3' },
    });
  });
});

describe('a list that was never read', () => {
  it('makes a document of that publisher unavailable and not missing', () => {
    const lookup = smallCatalog([], { unread: ['ietf', 'nist'] });
    expect(resolve('RFC 9110', lookup)).toEqual({
      outcome: 'unavailable',
      body: 'IETF',
      unread: ['ietf'],
    });
    expect(resolve('SP 800-53', lookup)).toEqual({
      outcome: 'unavailable',
      body: 'NIST',
      unread: ['nist'],
    });
    expect(resolve('MQTT 9.0', lookup)).toMatchObject({ outcome: 'not_found' });
    expect(resolve('ISO 27001', lookup)).toEqual({ outcome: 'not_covered', body: 'ISO' });
  });

  it('is named beside a name that was found in another, and leaves one that wasn’t unsettled', () => {
    const lookup = catalog({ unread: ['openid', 'mcp'] });
    expect(resolve('Encoding', lookup)).toEqual({
      found: ['whatwg-encoding'],
      alsoNamed: ['w3c-encoding'],
      unread: ['openid', 'mcp'],
    });
    expect(resolve('Nothing by this name', lookup)).toEqual({
      outcome: 'unavailable',
      body: 'OpenID',
      unread: ['openid', 'mcp'],
    });
    // An identifier can only be its own publisher's.
    expect(resolve('RFC 9110', lookup)).toEqual(found('RFC9110'));
  });
});

describe('targetBody', () => {
  it.each([
    ['BCP 14', 'ietf'],
    ['STD 97', 'ietf'],
    ['SAML 2.0', 'oasis'],
    ['JSON Schema', 'json-schema'],
    ['OCI', 'oci'],
    ['https://www.w3.org/TR/nothing/', 'w3c'],
    ['https://docs.oasis-open.org/nothing', 'oasis'],
    ['https://example.com/', undefined],
    ['Encoding', undefined],
    ['ISO 27001', undefined],
  ])('knows whose list can hold "%s"', (reference, body) => {
    const target = parseReference(reference)?.target;
    expect(target && targetBody(target)).toBe(body);
  });

  it('knows whose each group is', () => {
    const groups = Object.keys(GROUPS).filter((id) => !id.startsWith('SP'));
    expect(groups.map((id) => targetBody({ kind: 'group', id }))).toEqual([
      'ietf',
      'ietf',
      'json-schema',
      'oasis',
    ]);
  });
});
