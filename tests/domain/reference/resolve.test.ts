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
    const rfcOnly = smallCatalog([
      ...LISTINGS.filter(({ id }) => id !== 'draft-ietf-oauth-v2-1'),
      {
        id: 'RFC5849',
        body: 'ietf',
        aliases: ['RFC 5849'],
        title: 'The OAuth 1.0 Protocol',
        status: 'Informational',
        published: '2010-04-20',
        supersededBy: ['RFC6749'],
        url: 'https://www.rfc-editor.org/rfc/rfc5849.html',
      },
    ]);
    const withDraft = smallCatalog([
      ...LISTINGS,
      {
        id: 'RFC5849',
        body: 'ietf',
        aliases: ['RFC 5849'],
        title: 'The OAuth 1.0 Protocol',
        status: 'Informational',
        published: '2010-04-20',
        supersededBy: ['RFC6749'],
        url: 'https://www.rfc-editor.org/rfc/rfc5849.html',
      },
    ]);
    expect(resolve('OAuth 1.0', withDraft)).toEqual(found('RFC5849'));
    expect(resolve('OAuth 1', withDraft)).toEqual(found('RFC5849'));
    expect(resolve('OAuth v1', withDraft)).toEqual(found('RFC5849'));
    expect(resolve('IETF OAuth 1', withDraft)).toEqual(found('RFC5849'));
    expect(resolve('OAuth 1.0', rfcOnly)).toEqual(found('RFC5849'));
    expect(resolve('OAuth 1', rfcOnly)).toEqual(found('RFC5849'));
    expect(resolve('OAuth 3.0', withDraft)).toEqual(resolve('OAuth', withDraft));
    expect(resolve('OAuth 3.0', rfcOnly)).toEqual({
      outcome: 'not_found',
      missingVersion: '3.0',
      near: ['RFC6749', 'RFC6750', 'RFC9700'],
    });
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

  it('still finds active drafts by title, dead drafts by draft identifier, and standalone retired RFCs', () => {
    expect(resolve('The Idempotency-Key HTTP Header Field')).toEqual(
      found('draft-ietf-httpapi-idempotency-key-header'),
    );
    expect(resolve('OAuth 2.1')).toEqual(found('draft-ietf-oauth-v2-1'));
    expect(resolve('draft-ietf-ipsec-ah-hmac-md5')).toEqual(found('draft-ietf-ipsec-ah-hmac-md5'));
    expect(resolve('I-D.ietf-ipsec-ah-hmac-md5')).toEqual(found('draft-ietf-ipsec-ah-hmac-md5'));
    expect(resolve('urn:ietf:id:ietf-ipsec-ah-hmac-md5-03')).toEqual(
      found('draft-ietf-ipsec-ah-hmac-md5'),
    );
    const retiredOnly = smallCatalog([
      {
        id: 'RFC1098',
        body: 'ietf',
        title: 'Simple Historic Protocol (SHP)',
        status: 'Historic',
        published: '1989-04',
        url: 'https://www.rfc-editor.org/rfc/rfc1098.html',
      },
    ]);
    expect(resolve('SHP', retiredOnly)).toEqual(found('RFC1098'));
  });

  it('never answers a name with out-of-force Internet-Drafts, offering superseded_by ends first', () => {
    const draftRow = (
      id: string,
      title: string,
      status: string,
      published: string,
      more: object = {},
    ) => ({
      id,
      body: 'ietf' as const,
      title,
      status,
      version: '00',
      published,
      url: `https://datatracker.ietf.org/doc/${id}/`,
      ...more,
    });
    const rfcRow = (number: number, title: string, status = 'Proposed Standard') => ({
      id: `RFC${number}`,
      body: 'ietf' as const,
      aliases: [`RFC ${number}`],
      title,
      status,
      published: '2024-06-01',
      url: `https://www.rfc-editor.org/rfc/rfc${number}.html`,
    });

    const listings = [
      // Status "RFC" (isDraft: false, isCurrent: false) + Replaced draft both ending at RFC9990.
      rfcRow(9990, 'Secure Payload: Short Authenticated Cipher'),
      draftRow('draft-omara-spay', 'Secure Payload (SPay)', 'Replaced', '2020-01-01', {
        supersededBy: ['draft-ietf-spay-core'],
      }),
      draftRow('draft-ietf-spay-core', 'Secure Payload (SPay)', 'RFC', '2024-04-04', {
        supersededBy: ['RFC9990'],
      }),
      // Expired draft without superseded_by.
      draftRow('draft-acme-zorb', 'Zero-Overhead Relay Binding (ZORB)', 'Expired', '1995-01-18'),
      // Withdrawn drafts (Submitter and IETF), one with external non-catalog URL supersededBy.
      draftRow(
        'draft-acme-wsb',
        'Widget Submitter Binding (WSB)',
        'Withdrawn by Submitter',
        '2018-02-01',
        { supersededBy: [{ title: 'External replacement', url: 'https://external.example/spec' }] },
      ),
      draftRow('draft-acme-wib', 'Widget IETF Binding (WIB)', 'Withdrawn by IETF', '2019-03-01'),
      // Retired RFC tying with an expired draft resolves alone.
      rfcRow(2409, 'Key Exchange Legacy (KXL)', 'Historic'),
      draftRow('draft-ietf-kxl', 'Key Exchange Legacy (KXL)', 'Expired', '1998-05-01'),
      // Current RFC + dead draft sharing a key: dead draft must stay out of alsoNamed.
      rfcRow(9991, 'Quantum Transport Protocol (QTP)'),
      draftRow('draft-old-qtp', 'Quantum Transport Protocol (QTP)', 'Expired', '1999-01-01'),
      // HAND_NAMES entry (ARP) + dead draft sharing key: dead draft must stay out of alsoNamed.
      rfcRow(826, 'An Ethernet Address Resolution Protocol', 'Internet Standard'),
      draftRow(
        'draft-deforth-arp-reasoning-protocol',
        'Agent Reasoning Protocol (ARP)',
        'Expired',
        '2024-01-01',
      ),
      // Exact title of a dead draft whose published RFC has a distinct title.
      rfcRow(2085, 'HMAC-MD5 IP Authentication: Final Edition'),
      draftRow(
        'draft-ietf-ipsec-ah-hmac-md5',
        'HMAC-MD5 IP Authentication with Replay Prevention',
        'RFC',
        '1996-10-31',
        { supersededBy: ['RFC2085'] },
      ),
    ];

    const forward = smallCatalog(listings);
    const backward = smallCatalog(listings.toReversed());
    for (const lookup of [forward, backward]) {
      // status: "RFC" + Replaced both ending at RFC9990 → RFC9990 first, then RFC-status draft, then Replaced draft.
      expect(resolve('SPay', lookup)).toEqual({
        outcome: 'not_found',
        near: ['RFC9990', 'draft-ietf-spay-core', 'draft-omara-spay'],
      });
      // Exact dead-draft title also returns not_found with superseded_by first.
      expect(resolve('HMAC-MD5 IP Authentication with Replay Prevention', lookup)).toEqual({
        outcome: 'not_found',
        near: ['RFC2085', 'draft-ietf-ipsec-ah-hmac-md5'],
      });
      // Expired, Withdrawn by Submitter (external URL supersededBy skipped), Withdrawn by IETF.
      expect(resolve('ZORB', lookup)).toEqual({
        outcome: 'not_found',
        near: ['draft-acme-zorb'],
      });
      expect(resolve('WSB', lookup)).toEqual({
        outcome: 'not_found',
        near: ['draft-acme-wsb'],
      });
      expect(resolve('WIB', lookup)).toEqual({
        outcome: 'not_found',
        near: ['draft-acme-wib'],
      });
      // Retired RFC tying with dead draft resolves alone, with no alsoNamed.
      expect(resolve('KXL', lookup)).toEqual(found('RFC2409'));
      // Current RFC + dead draft: dead draft excluded from alsoNamed.
      expect(resolve('QTP', lookup)).toEqual(found('RFC9991'));
      expect(resolve('ARP', lookup)).toEqual(found('RFC826'));
      // Dead-draft-only base name never triggers missingVersion or prefix nearNames.
      expect(resolve('ZORBv4.1', lookup)).toEqual({ outcome: 'not_found' });
      expect(resolve('ZORB Extended', lookup)).toEqual({ outcome: 'not_found' });
      // Direct draft identifiers remain unchanged.
      expect(resolve('draft-ietf-spay-core', lookup)).toEqual(found('draft-ietf-spay-core'));
      expect(resolve('I-D.acme-zorb', lookup)).toEqual(found('draft-acme-zorb'));
      expect(resolve('urn:ietf:id:acme-zorb-00', lookup)).toEqual(found('draft-acme-zorb'));
    }
  });

  it('does not let dead drafts block otherNumber, SHORT_FOR, PUBLISHER_WORDS, titled, numbered, page, mentions, or isExact fallbacks', () => {
    const dead = (id: string, title: string, aliases: string[] = []) => ({
      id,
      body: 'ietf' as const,
      aliases,
      title,
      status: 'Expired',
      version: '00',
      published: '2001-01-01',
      url: `https://datatracker.ietf.org/doc/${id}/`,
    });
    const lookup = smallCatalog([
      ...LISTINGS,
      // Singular dead draft must not hide plural current RFC via otherNumber().
      dead('draft-priv-protocol', 'Privacy Pass Issuance Protocol'),
      {
        id: 'RFC9578',
        body: 'ietf',
        title: 'Privacy Pass Issuance Protocols',
        status: 'Proposed Standard',
        published: '2024-06-01',
        url: 'https://www.rfc-editor.org/rfc/rfc9578.html',
      },
      // Dead draft on `oidc ...` must not block SHORT_FOR → `openid connect ...`.
      dead('draft-oidc-logout', 'OIDC Back-Channel Logout'),
      {
        id: 'openid-connect-backchannel-1_0',
        body: 'openid',
        series: 'openid-connect-backchannel',
        seriesDefault: true,
        version: '1.0',
        title: 'OpenID Connect Back-Channel Logout',
        status: 'Final',
        published: '2022-05-01',
        url: 'https://openid.net/specs/openid-connect-backchannel-1_0.html',
      },
      // Dead draft on `w3c ...` must not block PUBLISHER_WORDS stripping.
      dead('draft-w3c-aria-note', 'W3C Linked Data Platform'),
      // Dead draft matching whole title + locator must not discard RFC 9110 §1.
      dead('draft-rfc9110-sec1', 'RFC 9110 Section 1'),
      // Dead draft matching numbered name `aria 1.2` must not block resolveNumberedName().
      dead('draft-aria-1-2', 'ARIA 1.2'),
      // Dead draft matching `mcp tools` must not block citation.page fallback.
      dead('draft-mcp-tools', 'MCP tools'),
      // Dead draft matching a bibliography text with an RFC mention must not block resolveMentions().
      dead('draft-bib-9110', 'HTTP Semantics, RFC 9110, June 2022'),
      // Dead draft matching an unmatched series+version must not overwrite isExact not_found.
      dead('draft-mqtt-31', 'MQTT 3.1'),
    ]);

    expect(resolve('Privacy Pass Issuance Protocol', lookup)).toEqual(found('RFC9578'));
    expect(resolve('OIDC Back-Channel Logout', lookup)).toEqual(
      found('openid-connect-backchannel-1_0'),
    );
    expect(resolve('W3C Linked Data Platform', lookup)).toEqual(found('w3c-ldp'));
    expect(resolve('RFC 9110 Section 1', lookup)).toEqual({
      ...found('RFC9110'),
      locator: { kind: 'number', value: '1' },
    });
    expect(resolve('ARIA 1.2', lookup)).toEqual(found('wai-aria-1.2'));
    expect(resolve('MCP tools', lookup)).toEqual({
      ...found('MCP-2026-07-28'),
      locator: { kind: 'text', value: 'tools' },
    });
    expect(resolve('HTTP Semantics, RFC 9110, June 2022', lookup)).toEqual(found('RFC9110'));
    expect(resolve('MQTT 3.1', lookup)).toEqual({
      outcome: 'not_found',
      near: ['MQTT-3.1.1', 'MQTT-5.0'],
      missingVersion: '3.1',
    });
  });

  it('resolves publisher-prefixed group hand names to found with all members', () => {
    const std62 = [3411, 3412, 3413, 3414, 3415, 3416, 3417, 3418].map((n) => ({
      id: `RFC${n}`,
      body: 'ietf' as const,
      aliases: [`RFC ${n}`],
      title: `SNMP Part ${n}`,
      status: 'Internet Standard',
      published: '2002-12',
      url: `https://www.rfc-editor.org/rfc/rfc${n}.html`,
    }));
    const lookup = smallCatalog(std62, { groups: { STD62: std62.map(({ id }) => id) } });
    const all = std62.map(({ id }) => id);
    expect(resolve('SNMP', lookup)).toEqual(found(...all));
    expect(resolve('SNMPv3', lookup)).toEqual(found(...all));
    expect(resolve('IETF SNMP', lookup)).toEqual(found(...all));
    expect(resolve('SNMP (IETF)', lookup)).toEqual(found(...all));
    expect(resolve('IETF SNMPv3', lookup)).toEqual(found(...all));
    expect(resolve('W3C SNMP', lookup)).toEqual({ outcome: 'not_found' });
  });

  it('resolves combined citations with everyday protocol names and NIST revisions', () => {
    const lookup = smallCatalog([
      ...LISTINGS,
      {
        id: 'RFC2131',
        body: 'ietf',
        title: 'Dynamic Host Configuration Protocol',
        status: 'Draft Standard',
        published: '1997-03',
        url: 'https://www.rfc-editor.org/rfc/rfc2131.html',
      },
      {
        id: 'RFC8705',
        body: 'ietf',
        title: 'OAuth 2.0 Mutual-TLS Client Authentication and Certificate-Bound Access Tokens',
        status: 'Proposed Standard',
        published: '2020-02',
        url: 'https://www.rfc-editor.org/rfc/rfc8705.html',
      },
      {
        id: 'webauthn-3',
        body: 'w3c',
        series: 'webauthn',
        seriesDefault: true,
        version: '3',
        title: 'Web Authentication: An API for accessing Public Key Credentials - Level 3',
        status: 'Recommendation',
        published: '2026-01-13',
        url: 'https://www.w3.org/TR/webauthn-3/',
      },
      {
        id: 'SP800-63B',
        body: 'nist',
        series: 'SP800-63B',
        title: 'Digital Identity Guidelines: Authentication and Authenticator Management',
        status: 'Withdrawn',
        published: '2017-06',
        supersededBy: ['SP800-63B-4'],
        url: 'https://csrc.nist.gov/pubs/sp/800/63/b/final',
      },
      {
        id: 'SP800-171',
        body: 'nist',
        series: 'SP800-171',
        title: 'Protecting Controlled Unclassified Information',
        status: 'Withdrawn',
        published: '2015-06',
        supersededBy: ['SP800-171r3'],
        url: 'https://csrc.nist.gov/pubs/sp/800/171/final',
      },
      {
        id: 'SP800-171r3',
        body: 'nist',
        series: 'SP800-171',
        seriesDefault: true,
        version: '3',
        title: 'Protecting Controlled Unclassified Information',
        status: 'Final',
        published: '2024-05-14',
        url: 'https://csrc.nist.gov/pubs/sp/800/171/r3/final',
      },
    ]);
    expect(resolve('DHCP §3.1', lookup)).toEqual({
      ...found('RFC2131'),
      locator: { kind: 'number', value: '3.1' },
    });
    expect(resolve('mTLS', lookup)).toEqual({ ambiguous: ['RFC9846', 'RFC8705'] });
    expect(resolve('WebAuthn L3 §5', lookup)).toEqual({
      ...found('webauthn-3'),
      locator: { kind: 'number', value: '5' },
    });
    expect(resolve('SP 800-63B-3 §5.1.1', lookup)).toEqual({
      ...found('SP800-63B'),
      locator: { kind: 'number', value: '5.1.1' },
    });
    expect(resolve('https://doi.org/10.6028/NIST.SP.800-171', lookup)).toEqual(found('SP800-171'));
    expect(resolve('SP 800-171', lookup)).toEqual(found('SP800-171r3'));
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
    expect(resolve('RFC 9110 https://www.rfc-editor.org/rfc/rfc9110#section-15.6.4')).toEqual({
      ...found('RFC9110'),
      locator: { kind: 'anchor', value: 'section-15.6.4' },
    });
  });

  it('keeps non-erratum multi-mentions, date lookups, and IMAP4 missing-version candidates intact', () => {
    const std62 = [3411, 3412, 3413, 3414, 3415, 3416, 3417, 3418].map((n) => ({
      id: `RFC${n}`,
      body: 'ietf' as const,
      aliases: [`RFC ${n}`],
      title: `SNMP Part ${n}`,
      status: 'Internet Standard',
      published: '2002-12',
      url: `https://www.rfc-editor.org/rfc/rfc${n}.html`,
    }));
    const lookup = smallCatalog(
      [
        ...LISTINGS,
        ...std62,
        {
          id: 'RFC9051',
          body: 'ietf',
          aliases: ['RFC 9051'],
          title: 'Internet Message Access Protocol (IMAP) - Version 4rev2',
          status: 'Proposed Standard',
          published: '2021-08',
          url: 'https://www.rfc-editor.org/rfc/rfc9051.html',
        },
      ],
      { groups: { ...GROUPS, STD62: std62.map(({ id }) => id) } },
    );
    expect(resolve('IMAP4', lookup)).toEqual({
      outcome: 'not_found',
      missingVersion: '4',
      near: ['RFC9051'],
    });
    expect(resolve('SNMP as of 2005', lookup)).toEqual({
      ambiguous: std62.map(({ id }) => id),
    });
    expect(resolve('HTTP as of 2023', lookup)).toEqual({
      ambiguous: ['RFC9110', 'RFC9111', 'RFC9112', 'RFC9113', 'RFC9114'],
    });
    expect(resolve('BCP 14, RFC 2119', lookup)).toEqual(found('RFC2119'));
    expect(resolve('RFC 9110 (RFC Errata)', lookup)).toEqual({
      outcome: 'not_found',
      near: ['RFC9110'],
    });
    expect(resolve('RFC 9110 (RFC Erratum)', lookup)).toEqual({
      outcome: 'not_found',
      near: ['RFC9110'],
    });
    expect(resolve('RFC 9110 of', lookup)).toEqual({
      outcome: 'not_found',
      near: ['RFC9110'],
    });
    expect(resolve('RFC 9110 for', lookup)).toEqual({
      outcome: 'not_found',
      near: ['RFC9110'],
    });
    expect(resolve('BCP 14 of RFC 2119', lookup)).toEqual({
      ambiguous: ['RFC2119', 'RFC8174'],
    });
  });

  it('resolves RFC-first errata, RFC 7322 §4.8.6.5 citations, and of/for prepositions while rejecting mismatches and conflicts', () => {
    const errata = new Map([
      [
        '7138',
        {
          id: '7138',
          entryId: 'RFC9110',
          status: 'verified' as const,
          sections: ['12.5.1'],
          sectionText: '12.5.1',
          url: 'https://www.rfc-editor.org/errata/eid7138',
        },
      ],
      [
        '1912',
        {
          id: '1912',
          entryId: 'RFC2978',
          status: 'verified' as const,
          sections: ['2.3'],
          sectionText: '2.3',
          url: 'https://www.rfc-editor.org/errata/eid1912',
        },
      ],
      [
        '7107',
        {
          id: '7107',
          entryId: 'RFC9110',
          status: 'rejected' as const,
          sections: ['6.5.1'],
          sectionText: '6.5.1',
          url: 'https://www.rfc-editor.org/errata/eid7107',
        },
      ],
      [
        '5794',
        {
          id: '5794',
          entryId: 'RFC5545',
          status: 'verified' as const,
          sections: [],
          sectionText: 'ToC',
          url: 'https://www.rfc-editor.org/errata/eid5794',
        },
      ],
    ]);
    const base = smallCatalog(
      [
        ...LISTINGS,
        {
          id: 'RFC2978',
          body: 'ietf',
          aliases: ['RFC 2978'],
          title: 'IANA Charset Registration Procedures',
          status: 'Best Current Practice',
          published: '2000-10',
          url: 'https://www.rfc-editor.org/rfc/rfc2978.html',
        },
        {
          id: 'RFC5545',
          body: 'ietf',
          aliases: ['RFC 5545'],
          title: 'Internet Calendaring and Scheduling Core Object Specification (iCalendar)',
          status: 'Proposed Standard',
          published: '2009-09',
          url: 'https://www.rfc-editor.org/rfc/rfc5545.html',
        },
      ],
      {
        groups: {
          ...GROUPS,
          STD97: ['RFC9110'],
          BCP19: ['RFC2978'],
        },
      },
    );
    const lookup: CatalogLookup = { ...base, erratum: (id) => errata.get(id) };
    const eid7138 = {
      found: ['RFC9110'],
      erratum: errata.get('7138'),
      locator: { kind: 'number', value: '12.5.1' },
    };
    const eid1912 = {
      found: ['RFC2978'],
      erratum: errata.get('1912'),
      locator: { kind: 'number', value: '2.3' },
    };
    for (const input of [
      'EID 7138, RFC 9110',
      'RFC 9110 EID 7138',
      'RFC 9110 (EID 7138)',
      'RFC 9110, Errata ID 7138',
      'RFC 9110, Erratum ID 7138',
      'RFC 9110 [Err7138]',
      'RFC 9110 https://www.rfc-editor.org/errata/eid7138',
      'STD 97, EID 7138',
      'RFC 9110 (HTTP Semantics), EID 7138',
      'RFC 9110 EID 7138 (June 2022)',
      'Section 12.5.1 of RFC 9110, EID 7138',
      'EID 7138 of RFC 9110',
      'Erratum ID 7138 for RFC 9110',
      'EID 7138 of STD 97',
    ]) {
      expect(resolve(input, lookup), input).toEqual(eid7138);
    }
    for (const input of [
      'BCP 19, Erratum ID 1912',
      'RFC Errata, Erratum ID 1912, RFC 2978',
      '[Err1912]  RFC Errata, Erratum ID 1912, RFC 2978.',
      '[Err1912] RFC Errata, Erratum ID 1912, RFC 2978, <https://www.rfc-editor.org/errata/eid1912>.',
      'RFC 2978, RFC Errata, Erratum ID 1912',
      'RFC Erratum, Erratum ID 1912, RFC 2978',
    ]) {
      expect(resolve(input, lookup), input).toEqual(eid1912);
    }
    // Rejected and unplaced errata cited after their RFC stay intact.
    expect(resolve('RFC 9110 EID 7107', lookup)).toEqual({
      found: ['RFC9110'],
      erratum: errata.get('7107'),
      locator: { kind: 'number', value: '6.5.1' },
    });
    expect(resolve('RFC 5545 EID 5794', lookup)).toEqual({
      found: ['RFC5545'],
      erratum: errata.get('5794'),
    });
    // Explicit URL fragment overrides default erratum section while keeping the erratum.
    expect(
      resolve('https://www.rfc-editor.org/rfc/rfc9110#section-15.6.4 EID 7138', lookup),
    ).toEqual({
      found: ['RFC9110'],
      erratum: errata.get('7138'),
      locator: { kind: 'anchor', value: 'section-15.6.4' },
    });
    expect(
      resolve('RFC 9110, EID 7138, https://www.rfc-editor.org/rfc/rfc9110#section-15.6.4', lookup),
    ).toEqual({
      found: ['RFC9110'],
      erratum: errata.get('7138'),
      locator: { kind: 'anchor', value: 'section-15.6.4' },
    });
    // Mismatched RFC + erratum never return found.
    expect(resolve('RFC 9112 EID 7138', lookup)).toEqual({ ambiguous: ['RFC9112', 'RFC9110'] });
    expect(resolve('EID 7138, RFC 9112', lookup)).toEqual({ ambiguous: ['RFC9110', 'RFC9112'] });
    expect(resolve('RFC Errata, Erratum ID 1912, RFC 9110', lookup)).toEqual({
      ambiguous: ['RFC2978', 'RFC9110'],
    });
    expect(resolve('EID 7138 of RFC 9112', lookup)).toEqual({ ambiguous: ['RFC9110', 'RFC9112'] });
    expect(resolve('BCP 14, EID 7138', lookup)).toEqual({
      ambiguous: ['RFC2119', 'RFC8174', 'RFC9110'],
    });
    // Conflicting errata, missing errata, wrong title/date, and bare RFC Errata stay non-found.
    expect(resolve('EID 7138, EID 1912', lookup)).toEqual({ outcome: 'not_found' });
    expect(resolve('EID 7138, EID 7107', lookup)).toEqual({ outcome: 'not_found' });
    expect(resolve('[Err7138] RFC Errata, Erratum ID 1912, RFC 2978.', lookup)).toEqual({
      outcome: 'not_found',
    });
    expect(resolve('RFC 9110 EID 999999', lookup)).toEqual({
      outcome: 'not_found',
      near: ['RFC9110'],
    });
    expect(resolve('RFC 9110 EID 7138 (June 2021)', lookup)).toEqual({
      outcome: 'not_found',
      near: ['RFC9110'],
    });
    expect(resolve('RFC 9110 EID 7138 (HTTP Caching)', lookup)).toEqual({
      outcome: 'not_found',
      near: ['RFC9110'],
    });
    expect(resolve('RFC 9110 (RFC Errata)', lookup)).toEqual({
      outcome: 'not_found',
      near: ['RFC9110'],
    });
    expect(resolve('Errata 7138', lookup)).toEqual({ outcome: 'not_found' });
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

  it('names an ECMA-402 edition by its year or number, and the year after the last one the draft', () => {
    const ecma402 = smallCatalog([
      {
        id: 'ECMA402-1',
        body: 'ecma',
        series: 'ECMA402',
        version: '1',
        published: '2012-12',
        title: 'ECMAScript Internationalization API Specification',
        status: 'Ecma Standard',
        url: 'https://402.ecma-international.org/1.0/',
        editionInForce: 'ECMA402-2026',
        newerInSeries: ['ECMA402-2026'],
      },
      {
        id: 'ECMA402-2026',
        body: 'ecma',
        series: 'ECMA402',
        seriesDefault: true,
        version: '13',
        published: '2026-06',
        title: 'ECMAScript® 2026 Internationalization API Specification',
        status: 'Ecma Standard',
        url: 'https://402.ecma-international.org/13.0/',
        newerInSeries: ['ECMA402-draft'],
      },
      {
        id: 'ECMA402-draft',
        body: 'ecma',
        series: 'ECMA402',
        title: 'ECMAScript® 2027 Internationalization API Specification',
        status: 'Draft',
        url: 'https://tc39.es/ecma402/',
      },
    ]);
    expect(resolve('ECMA-402', ecma402)).toEqual(found('ECMA402-2026'));
    expect(resolve('ECMA-402 1st edition', ecma402)).toEqual(found('ECMA402-1'));
    expect(resolve('ECMA-402 13th edition', ecma402)).toEqual(found('ECMA402-2026'));
    expect(resolve('ECMA-402 2026', ecma402)).toEqual(found('ECMA402-2026'));
    expect(resolve('ECMA-402 2027', ecma402)).toEqual(found('ECMA402-draft'));
    expect(resolve('ECMA-402 draft', ecma402)).toEqual(found('ECMA402-draft'));
    expect(resolve('ECMA-402 2031', ecma402)).toEqual({
      outcome: 'not_found',
      near: ['ECMA402-2026', 'ECMA402-1', 'ECMA402-draft'],
      missingVersion: '2031',
    });
  });

  it('resolves ECMA-426 citations, names, and addresses without applying yearly draft math', () => {
    const edition2024 = {
      id: 'ECMA426-2024',
      body: 'ecma' as const,
      aliases: ['ECMA-426 1st edition'],
      series: 'ECMA426',
      seriesDefault: true,
      version: '1',
      published: '2024-12',
      title: 'Source map format specification',
      status: 'Ecma Standard',
      url: 'https://tc39.es/ecma426/2024/',
      newerInSeries: ['ECMA426-draft'],
    };
    const draft426 = {
      id: 'ECMA426-draft',
      body: 'ecma' as const,
      aliases: ['ECMA-426 draft'],
      series: 'ECMA426',
      title: 'Source map format specification',
      status: 'Draft',
      url: 'https://tc39.es/ecma426/',
    };
    const ecma426 = smallCatalog([edition2024, draft426]);
    for (const ref of [
      'ECMA-426',
      'ECMA426',
      'ECMA-426 1st edition',
      'ECMA-426 2024',
      'Source Map',
      'Source Maps',
      'Source map format specification',
      'Ecma Source Map',
      'https://tc39.es/ecma426/2024/',
      'https://ecma-international.org/publications-and-standards/standards/ecma-426/',
      'https://426.ecma-international.org/',
      'https://426.ecma-international.org/1.0/',
      'https://426.ecma-international.org/1.0/index.html',
    ]) {
      expect(resolve(ref, ecma426), ref).toEqual(found('ECMA426-2024'));
    }
    for (const ref of [
      'ECMA-426 draft',
      'https://tc39.es/ecma426/',
      'https://tc39.es/source-map/',
    ]) {
      expect(resolve(ref, ecma426), ref).toEqual(found('ECMA426-draft'));
    }
    expect(resolve('Source Map §5.1', ecma426)).toEqual({
      ...found('ECMA426-2024'),
      locator: { kind: 'number', value: '5.1' },
    });
    expect(resolve('https://tc39.es/ecma426/2024/#mappings-structure', ecma426)).toEqual({
      ...found('ECMA426-2024'),
      locator: { kind: 'anchor', value: 'mappings-structure' },
    });
    // `as of` still finds what was in force on that date.
    expect(resolve('ECMA-426 as of 2025', ecma426)).toEqual(found('ECMA426-2024'));
    // Non-yearly: 2025 is neither the draft nor 2024, and edition 6 is not 2015.
    expect(resolve('ECMA-426 2025', ecma426)).toEqual({
      outcome: 'not_found',
      near: ['ECMA426-2024', 'ECMA426-draft'],
      missingVersion: '2025',
    });
    expect(resolve('https://tc39.es/ecma426/2025/', ecma426)).toEqual({
      outcome: 'not_found',
      near: ['ECMA426-2024', 'ECMA426-draft'],
      missingVersion: '2025',
    });
    expect(resolve('ECMA-426 6th edition', ecma426)).toEqual({
      outcome: 'not_found',
      near: ['ECMA426-2024', 'ECMA426-draft'],
      missingVersion: '6',
    });

    // Even after a later edition exists, a missing gap year stays `not_found` rather than falling back to 2024.
    const with2027 = smallCatalog([
      {
        ...edition2024,
        seriesDefault: false,
        editionInForce: 'ECMA426-2027',
        newerInSeries: ['ECMA426-2027'],
      },
      {
        id: 'ECMA426-2027',
        body: 'ecma',
        aliases: ['ECMA-426 2nd edition'],
        series: 'ECMA426',
        seriesDefault: true,
        version: '2',
        published: '2027-12',
        title: 'Source map format specification',
        status: 'Ecma Standard',
        url: 'https://tc39.es/ecma426/2027/',
        newerInSeries: ['ECMA426-draft'],
      },
      draft426,
    ]);
    expect(resolve('ECMA-426 2027', with2027)).toEqual(found('ECMA426-2027'));
    expect(resolve('ECMA-426 2nd edition', with2027)).toEqual(found('ECMA426-2027'));
    expect(resolve('ECMA-426 2025', with2027)).toEqual({
      outcome: 'not_found',
      near: ['ECMA426-2027', 'ECMA426-2024', 'ECMA426-draft'],
      missingVersion: '2025',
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
    // SP 800-63B Rev. 3 was published without a revision suffix.
    expect(resolve('SP 800-63B-3')).toEqual(missing([], ['SP800-63B']));
    // A series that writes its revisions with a hyphen tries the dashed id first.
    const dashedSeries = smallCatalog([
      {
        id: 'SP800-63-4',
        body: 'nist',
        series: 'SP800-63',
        version: '4',
        seriesDefault: true,
        title: 'Digital Identity Guidelines',
        status: 'Final',
        published: '2025-07-31',
        url: 'https://csrc.nist.gov/pubs/sp/800/63/4/final',
      },
    ]);
    expect(resolve('SP 800-63-3', dashedSeries)).toEqual(
      missing(['SP800-63-4'], ['SP800-63-3', 'SP800-63r3'], '3'),
    );
    expect(resolve('SP 800-999')).toEqual(missing([], ['SP800-999']));
    expect(resolve('https://csrc.nist.gov/pubs/sp/800/53/r4/upd3/final')).toEqual(
      missing([], ['SP800-53r4']),
    );
  });

  it('resolves revisionless NIST DOIs, file URLs, legacy detail URLs, and 800-63-3 volumes to the exact edition', () => {
    const lookup = smallCatalog([
      ...LISTINGS,
      {
        id: 'SP800-171',
        body: 'nist',
        series: 'SP800-171',
        title: 'Protecting Controlled Unclassified Information',
        status: 'Withdrawn',
        published: '2015-06',
        supersededBy: ['SP800-171r3'],
        url: 'https://csrc.nist.gov/pubs/sp/800/171/final',
      },
      {
        id: 'SP800-171r3',
        body: 'nist',
        series: 'SP800-171',
        version: '3',
        seriesDefault: true,
        title: 'Protecting Controlled Unclassified Information',
        status: 'Final',
        published: '2024-05-14',
        url: 'https://csrc.nist.gov/pubs/sp/800/171/r3/final',
      },
      {
        id: 'SP800-161',
        body: 'nist',
        series: 'SP800-161',
        title: 'Supply Chain Risk Management Practices',
        status: 'Withdrawn',
        published: '2015-04',
        supersededBy: ['SP800-161r1'],
        url: 'https://csrc.nist.gov/pubs/sp/800/161/final',
      },
      {
        id: 'SP800-161r1',
        body: 'nist',
        series: 'SP800-161',
        version: '1',
        seriesDefault: true,
        title: 'Cybersecurity Supply Chain Risk Management Practices',
        status: 'Final',
        published: '2022-05-05',
        url: 'https://csrc.nist.gov/pubs/sp/800/161/r1/final',
      },
      {
        id: 'SP800-63-3',
        body: 'nist',
        series: 'SP800-63',
        version: '3',
        title: 'Digital Identity Guidelines',
        status: 'Withdrawn',
        published: '2017-06',
        supersededBy: ['SP800-63-4'],
        url: 'https://csrc.nist.gov/pubs/sp/800/63/3/final',
      },
      {
        id: 'SP800-63-4',
        body: 'nist',
        series: 'SP800-63',
        version: '4',
        seriesDefault: true,
        title: 'Digital Identity Guidelines',
        status: 'Final',
        published: '2025-07-31',
        url: 'https://csrc.nist.gov/pubs/sp/800/63/4/final',
      },
      {
        id: 'SP800-63B',
        body: 'nist',
        series: 'SP800-63B',
        title: 'Digital Identity Guidelines: Authentication and Authenticator Management',
        status: 'Withdrawn',
        published: '2017-06',
        supersededBy: ['SP800-63B-4'],
        url: 'https://csrc.nist.gov/pubs/sp/800/63/b/final',
      },
      {
        id: 'FIPS186',
        body: 'nist',
        series: 'FIPS186',
        title: 'Digital Signature Standard (DSS)',
        status: 'Withdrawn',
        published: '1994-05-19',
        supersededBy: ['FIPS186-5'],
        url: 'https://csrc.nist.gov/pubs/fips/186/final',
      },
      {
        id: 'SP800-126A',
        body: 'nist',
        series: 'SP800-126A',
        title: 'SCAP 1.2 Schematron',
        status: 'Final',
        published: '2016-05',
        url: 'https://csrc.nist.gov/pubs/sp/800/126/a/final',
      },
      {
        id: 'SP800-126Ar4',
        body: 'nist',
        series: 'SP800-126A',
        version: '4',
        seriesDefault: true,
        title: 'SCAP 1.3 Schematron',
        status: 'Final',
        published: '2023-03',
        url: 'https://csrc.nist.gov/pubs/sp/800/126/a/r4/final',
      },
    ]);

    expect(resolve('https://doi.org/10.6028/NIST.SP.800-171', lookup)).toEqual(found('SP800-171'));
    expect(resolve('doi:10.6028/NIST.SP.800-171', lookup)).toEqual(found('SP800-171'));
    expect(resolve('10.6028/NIST.SP.800-171', lookup)).toEqual(found('SP800-171'));
    expect(resolve('https://csrc.nist.gov/publications/detail/sp/800-171/final', lookup)).toEqual(
      found('SP800-171'),
    );
    expect(
      resolve('https://csrc.nist.gov/publications/detail/sp/800-171/archive/2016-01-21', lookup),
    ).toEqual(found('SP800-171'));
    expect(resolve('SP 800-171', lookup)).toEqual(found('SP800-171r3'));
    expect(resolve('NIST.SP.800-171', lookup)).toEqual(found('SP800-171r3'));

    expect(
      resolve('https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-161.pdf', lookup),
    ).toEqual(found('SP800-161'));
    expect(resolve('SP 800-161', lookup)).toEqual(found('SP800-161r1'));

    expect(
      resolve('https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-63b.pdf', lookup),
    ).toEqual(found('SP800-63B'));
    expect(resolve('https://pages.nist.gov/800-63-3/sp800-63b.html', lookup)).toEqual(
      found('SP800-63B'),
    );
    expect(resolve('SP 800-63B-3', lookup)).toEqual(found('SP800-63B'));
    expect(resolve('SP 800-63B Rev. 3', lookup)).toEqual(found('SP800-63B'));
    expect(resolve('SP 800-63B', lookup)).toEqual(found('SP800-63B-4'));
    expect(resolve('SP 800-63B-4', lookup)).toEqual(found('SP800-63B-4'));
    expect(resolve('https://pages.nist.gov/800-63-4/sp800-63b.html', lookup)).toEqual(
      found('SP800-63B-4'),
    );

    expect(resolve('https://pages.nist.gov/800-63-3/', lookup)).toEqual(found('SP800-63-3'));
    expect(resolve('https://csrc.nist.gov/publications/detail/sp/800-63/3/final', lookup)).toEqual(
      found('SP800-63-3'),
    );
    expect(resolve('SP 800-63-3', lookup)).toEqual(found('SP800-63-3'));

    expect(resolve('https://nvlpubs.nist.gov/nistpubs/Legacy/FIPS/fipspub186.pdf', lookup)).toEqual(
      found('FIPS186'),
    );
    expect(resolve('https://doi.org/10.6028/NIST.FIPS.186', lookup)).toEqual(found('FIPS186'));
    expect(resolve('FIPS 186', lookup)).toEqual(found('FIPS186-5'));

    expect(resolve('https://doi.org/10.6028/NIST.SP.800-126A', lookup)).toEqual(
      found('SP800-126A'),
    );
    expect(resolve('https://doi.org/10.6028/NIST.SP.800-126Ar4', lookup)).toEqual(
      found('SP800-126Ar4'),
    );
    expect(resolve('SP 800-126A', lookup)).toEqual(found('SP800-126Ar4'));
  });

  it('resolves legacy CSRC drafts, addenda, second editions, and offers all series/group/sup candidates for unknown qualifiers', () => {
    const nistEntries = [
      ...LISTINGS,
      {
        id: 'SP800-22r1',
        body: 'nist' as const,
        series: 'SP800-22',
        version: '1',
        seriesDefault: true,
        title: 'A Statistical Test Suite for Random and Pseudorandom Number Generators',
        status: 'Final',
        published: '2010-04',
        url: 'https://csrc.nist.gov/pubs/sp/800/22/r1/upd1/final',
      },
      {
        id: 'SP800-38A',
        body: 'nist' as const,
        series: 'SP800-38A',
        seriesDefault: true,
        title: 'Recommendation for Block Cipher Modes of Operation: Methods and Techniques',
        status: 'Final',
        published: '2001-12',
        url: 'https://csrc.nist.gov/pubs/sp/800/38/a/final',
      },
      {
        id: 'SP800-38Ar1-ipd',
        body: 'nist' as const,
        series: 'SP800-38A',
        version: '1',
        title: 'Recommendation for Block Cipher Modes of Operation: Methods and Techniques',
        status: 'Initial Public Draft',
        published: '2026-01',
        url: 'https://csrc.nist.gov/pubs/sp/800/38/a/r1/ipd',
      },
      {
        id: 'SP800-38A-sup',
        body: 'nist' as const,
        series: 'SP800-38A-sup',
        seriesDefault: true,
        title:
          'Recommendation for Block Cipher Modes of Operation: Three Variants of Ciphertext Stealing',
        status: 'Final',
        published: '2010-10',
        url: 'https://csrc.nist.gov/pubs/sp/800/38/a/sup/final',
      },
      {
        id: 'SP800-60v1r1',
        body: 'nist' as const,
        series: 'SP800-60v1',
        version: '1',
        seriesDefault: true,
        title: 'Guide for Mapping Types of Information and Information Systems: Volume 1',
        status: 'Final',
        published: '2008-08',
        url: 'https://csrc.nist.gov/pubs/sp/800/60/v1/r1/final',
      },
      {
        id: 'SP800-60v2r1',
        body: 'nist' as const,
        series: 'SP800-60v2',
        version: '1',
        seriesDefault: true,
        title: 'Guide for Mapping Types of Information and Information Systems: Volume 2',
        status: 'Final',
        published: '2008-08',
        url: 'https://csrc.nist.gov/pubs/sp/800/60/v2/r1/final',
      },
      {
        id: 'SP800-60r2-iwd',
        body: 'nist' as const,
        series: 'SP800-60',
        version: '2',
        title: 'Guide for Mapping Types of Information and Information Systems',
        status: 'Initial Working Draft',
        published: '2026-06',
        url: 'https://csrc.nist.gov/pubs/sp/800/60/r2/iwd',
      },
      {
        id: 'SP800-57pt1r6-ipd',
        body: 'nist' as const,
        series: 'SP800-57pt1',
        version: '6',
        title: 'Recommendation for Key Management: Part 1 – General',
        status: 'Initial Public Draft',
        published: '2026-05',
        url: 'https://csrc.nist.gov/pubs/sp/800/57/pt1/r6/ipd',
      },
    ];
    const groups = {
      ...GROUPS,
      'SP800-60': ['SP800-60v1r1', 'SP800-60v2r1'],
    };
    const forward = smallCatalog(nistEntries, { groups });
    const backward = smallCatalog(nistEntries.toReversed(), { groups });
    for (const lookup of [forward, backward]) {
      // Listed addendum resolves directly without detail lookup.
      expect(
        resolve('https://csrc.nist.gov/publications/detail/sp/800-38a/addendum/final', lookup),
      ).toEqual(found('SP800-38A-sup'));
      expect(resolve('SP 800-38A Addendum', lookup)).toEqual(found('SP800-38A-sup'));
      expect(
        resolve(
          'https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38a-add.pdf',
          lookup,
        ),
      ).toEqual(found('SP800-38A-sup'));

      // Unlisted drafts and withdrawn second edition request exact ids via detail().
      expect(
        resolve('https://csrc.nist.gov/publications/detail/sp/800-53/rev-5/draft', lookup),
      ).toEqual({
        outcome: 'not_found',
        needs: { kind: 'entry', body: 'nist', ids: ['SP800-53r5-ipd'] },
      });
      expect(resolve('https://csrc.nist.gov/publications/detail/sp/800-207/draft', lookup)).toEqual(
        {
          outcome: 'not_found',
          needs: { kind: 'entry', body: 'nist', ids: ['SP800-207-ipd'] },
        },
      );
      expect(resolve('https://csrc.nist.gov/publications/detail/fips/186/5/draft', lookup)).toEqual(
        {
          outcome: 'not_found',
          needs: { kind: 'entry', body: 'nist', ids: ['FIPS186-5-ipd'] },
        },
      );
      expect(
        resolve(
          'https://csrc.nist.gov/publications/detail/sp/800-21/second-edition/archive/2005-12-01',
          lookup,
        ),
      ).toEqual({
        outcome: 'not_found',
        needs: { kind: 'entry', body: 'nist', ids: ['SP800-21-e2'] },
      });
      expect(
        resolve('https://csrc.nist.gov/publications/detail/sp/800-57-part-1/rev-5/draft', lookup),
      ).toEqual({
        outcome: 'not_found',
        needs: { kind: 'entry', body: 'nist', ids: ['SP800-57pt1r5-ipd'] },
      });
      expect(resolve('FIPS 186-5 IPD', lookup)).toEqual({
        outcome: 'not_found',
        needs: { kind: 'entry', body: 'nist', ids: ['FIPS186-5-ipd'] },
      });
      expect(resolve('https://doi.org/10.6028/NIST.SP.800-21e2', lookup)).toEqual({
        outcome: 'not_found',
        needs: { kind: 'entry', body: 'nist', ids: ['SP800-21-e2'] },
      });

      // Unrecognized legacy qualifiers NEVER select an edition and NEVER emit needs.
      expect(
        resolve('https://csrc.nist.gov/publications/detail/sp/800-22/rev-999q/final', lookup),
      ).toEqual({ outcome: 'not_found', near: ['SP800-22r1'] });
      expect(
        resolve('https://csrc.nist.gov/publications/detail/sp/800-22/rev-999q/draft', lookup),
      ).toEqual({ outcome: 'not_found', near: ['SP800-22r1'] });
      expect(
        resolve('https://csrc.nist.gov/publications/detail/sp/800-53/rev-5/draft/extra', lookup),
      ).toEqual({ outcome: 'not_found', near: ['SP800-53r5'] });
      expect(
        resolve('https://csrc.nist.gov/publications/detail/sp/800-38a/bogus/final', lookup),
      ).toEqual({
        outcome: 'not_found',
        near: ['SP800-38A', 'SP800-38A-sup', 'SP800-38Ar1-ipd'],
      });
      expect(
        resolve('https://csrc.nist.gov/publications/detail/sp/800-60/vol-2-rev-xyz/final', lookup),
      ).toEqual({
        outcome: 'not_found',
        near: ['SP800-60v1r1', 'SP800-60v2r1', 'SP800-60r2-iwd'],
      });
      expect(
        resolve('https://csrc.nist.gov/publications/detail/sp/800-57/bogus/final', lookup),
      ).toEqual({
        outcome: 'not_found',
        near: ['SP800-57pt1r5', 'SP800-57pt2r1', 'SP800-57pt1r6-ipd'],
      });
      expect(
        resolve('https://csrc.nist.gov/publications/detail/fips/140/3/unknown/final', lookup),
      ).toEqual({ outcome: 'not_found', near: ['FIPS140-3', 'FIPS140-2'] });
      expect(
        resolve('https://csrc.nist.gov/publications/detail/sp/800-999/bogus/final', lookup),
      ).toEqual({ outcome: 'not_found' });
    }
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
    expect(resolve('OTEL-TRACE-SDK@1.63.0')).toEqual(needsVersion('OTEL-TRACE-SDK', '1.63.0'));
    expect(resolve('OTEL-TRACE-SDK@v1.63.0')).toEqual(needsVersion('OTEL-TRACE-SDK', '1.63.0'));
    expect(resolve('OTEL-TRACE-SDK@1.64.0')).toEqual(found('OTEL-TRACE-SDK'));
    expect(resolve('OTLP 1.11.1')).toEqual(needsVersion('OTLP', '1.11.1'));
    expect(resolve('OTLP v1.11.1')).toEqual(needsVersion('OTLP', '1.11.1'));
    expect(resolve('OTLP@1.11.1')).toEqual(needsVersion('OTLP', '1.11.1'));
    expect(resolve('OTLP@1.12.0')).toEqual(found('OTLP'));
    expect(resolve('OTEL-TRACE-SDK@draft')).toEqual({
      outcome: 'not_found',
      near: ['OTEL-TRACE-SDK'],
      missingVersion: 'draft',
    });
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
    expect(resolve('OTEL-TRACE-SDK as of 2026-12-01')).toEqual(
      needsDate('OTEL-TRACE-SDK', '2026-12-01'),
    );
    expect(resolve('OTEL-TRACE-SDK as of 2026-12-20')).toEqual(found('OTEL-TRACE-SDK'));
  });

  it('resolves OpenTelemetry names, short names, ids, and URLs unambiguously', () => {
    expect(resolve('OpenTelemetry Specification')).toEqual(found('OTEL'));
    expect(resolve('OpenTelemetry')).toEqual(found('OTEL'));
    expect(resolve('OTEL')).toEqual(found('OTEL'));
    expect(resolve('OpenTelemetry Semantic Conventions 1.30.0')).toEqual(
      needsVersion('SEMCONV', '1.30.0'),
    );
    expect(resolve('OTel Semantic Conventions@1.30.0')).toEqual(needsVersion('SEMCONV', '1.30.0'));
    expect(resolve('Semantic Conventions for HTTP')).toEqual(found('SEMCONV-HTTP'));
    expect(resolve('OTel SemConv v1.30.0')).toEqual(needsVersion('SEMCONV', '1.30.0'));
    expect(resolve('OpenTelemetry HTTP semantic conventions@1.30.0')).toEqual(
      needsVersion('SEMCONV-HTTP', '1.30.0'),
    );
    expect(resolve('https://opentelemetry.io/docs/specs/semconv/http/#scope')).toEqual({
      ...found('SEMCONV-HTTP'),
      locator: { kind: 'anchor', value: 'scope' },
    });
    expect(
      resolve(
        'https://github.com/open-telemetry/semantic-conventions/blob/v1.30.0/docs/http/http-spans.md#server',
      ),
    ).toEqual({
      ...needsVersion('SEMCONV-HTTP-HTTP-SPANS', '1.30.0'),
      locator: { kind: 'anchor', value: 'server' },
    });
    for (const path of [
      'registry',
      'how-to-write-conventions',
      'non-normative',
      'attributes-registry',
    ]) {
      expect(resolve(`https://opentelemetry.io/docs/specs/semconv/${path}/x`)).toMatchObject({
        outcome: 'not_covered',
      });
    }
    expect(resolve('OpenTelemetry Trace SDK')).toEqual(found('OTEL-TRACE-SDK'));
    expect(resolve('OTel Trace SDK')).toEqual(found('OTEL-TRACE-SDK'));
    expect(resolve('OpenTelemetry Tracing SDK')).toEqual(found('OTEL-TRACE-SDK'));
    expect(resolve('OTel Tracing SDK')).toEqual(found('OTEL-TRACE-SDK'));
    expect(resolve('OTel Metrics API')).toEqual(found('OTEL-METRICS-API'));
    expect(resolve('OpenTelemetry Metrics API')).toEqual(found('OTEL-METRICS-API'));
    expect(resolve('OpenTelemetry Common')).toEqual(found('OTEL-COMMON'));
    expect(resolve('OTel Common')).toEqual(found('OTEL-COMMON'));
    expect(resolve('OTLP')).toEqual(found('OTLP'));
    expect(resolve('OpenTelemetry Protocol Specification')).toEqual(found('OTLP'));
    expect(resolve('https://opentelemetry.io/docs/specs/otel/trace/sdk/#sampling')).toEqual({
      ...found('OTEL-TRACE-SDK'),
      locator: { kind: 'anchor', value: 'sampling' },
    });
    expect(resolve('https://opentelemetry.io/docs/specs/otlp/#otlpgrpc')).toEqual({
      ...found('OTLP'),
      locator: { kind: 'anchor', value: 'otlpgrpc' },
    });
    expect(
      resolve(
        'https://github.com/open-telemetry/opentelemetry-specification/blob/v1.63.0/specification/trace/sdk.md',
      ),
    ).toEqual(needsVersion('OTEL-TRACE-SDK', '1.63.0'));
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
    ['https://opentelemetry.io/docs/specs/otel/trace/sdk/', 'opentelemetry'],
    ['OTLP', 'opentelemetry'],
    ['OTEL-TRACE-SDK', 'opentelemetry'],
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
