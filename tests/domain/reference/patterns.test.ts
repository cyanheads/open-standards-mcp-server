/**
 * @fileoverview Every printed identifier the server says it accepts, with the document it names, and look-alikes that name none.
 * @module tests/domain/reference/patterns
 */

import { describe, expect, it } from 'vitest';
import type { BodyId, ReferenceTarget } from '../../../src/domain/model.js';
import { matchIdentifier, REFERENCE_PATTERNS } from '../../../src/domain/reference/patterns.js';

const id = (body: BodyId, name: string, version?: string): ReferenceTarget => ({
  kind: 'id',
  body,
  id: name,
  ...(version !== undefined && { version }),
});
const series = (body: BodyId, name: string, version?: string): ReferenceTarget => ({
  kind: 'series',
  body,
  series: name,
  ...(version !== undefined && { version }),
});
const group = (name: string): ReferenceTarget => ({ kind: 'group', id: name });
const uncovered = (body: string): ReferenceTarget => ({ kind: 'uncovered', body });

/** What each form that callers are shown must name. */
const SHOWN: [string, ReferenceTarget][] = [
  ['Errata ID 7138', { kind: 'erratum', id: '7138' }],
  ['RFC Erratum 7138', { kind: 'erratum', id: '7138' }],
  ['EID 7138', { kind: 'erratum', id: '7138' }],
  ['[Err7138]', { kind: 'erratum', id: '7138' }],
  ['RFC 9110', id('ietf', 'RFC9110')],
  ['rfc9110', id('ietf', 'RFC9110')],
  ['RFC-9110', id('ietf', 'RFC9110')],
  ['IETF RFC 9110', id('ietf', 'RFC9110')],
  ['RFC 0768', id('ietf', 'RFC768')],
  ['BCP 14', group('BCP14')],
  ['STD 97', group('STD97')],
  ['FYI 36', group('FYI36')],
  [
    'draft-ietf-httpapi-idempotency-key-header',
    id('ietf', 'draft-ietf-httpapi-idempotency-key-header'),
  ],
  [
    'draft-ietf-httpapi-idempotency-key-header-07',
    id('ietf', 'draft-ietf-httpapi-idempotency-key-header', '07'),
  ],
  ['I-D.ietf-oauth-v2-1', id('ietf', 'draft-ietf-oauth-v2-1')],
  ['urn:ietf:rfc:9110', id('ietf', 'RFC9110')],
  ['urn:ietf:bcp:14', group('BCP14')],
  ['urn:ietf:std:97', group('STD97')],
  ['urn:ietf:fyi:36', group('FYI36')],
  [
    'urn:ietf:id:ietf-httpapi-idempotency-key-header-07',
    id('ietf', 'draft-ietf-httpapi-idempotency-key-header', '07'),
  ],
  ['WCAG 2.2', series('w3c', 'wcag', '2.2')],
  ['WCAG22', series('w3c', 'wcag', '2.2')],
  ['WCAG 2.1 AA', series('w3c', 'wcag', '2.1')],
  ['W3C WCAG 2.1', series('w3c', 'wcag', '2.1')],
  [
    'W3C.REC-xml-20081126',
    { kind: 'url', url: 'w3.org/tr/2008/rec-xml-20081126', version: '2008-11-26' },
  ],
  ['SP 800-53', series('nist', 'SP800-53')],
  ['NIST SP 800-53 Rev. 5', series('nist', 'SP800-53', '5')],
  ['800-53r5', series('nist', 'SP800-53', '5')],
  ['SP 800-63B-4', series('nist', 'SP800-63B', '4')],
  ['SP 800-57 Part 1 Rev. 5', series('nist', 'SP800-57pt1', '5')],
  ['SP 800-160 Vol. 2', series('nist', 'SP800-160v2')],
  ['SP 800-45 Version 2', series('nist', 'SP800-45', '2')],
  // NIST's page for "Rev. 1a" is an update of Rev. 1, at `/pubs/sp/800/22/r1/upd1/final`.
  ['SP 800-22 Rev. 1a', series('nist', 'SP800-22', '1')],
  ['SP 800-27 Rev A', id('nist', 'SP800-27R')],
  ['NIST.SP.800-207', series('nist', 'SP800-207')],
  ['SP 800-57', series('nist', 'SP800-57')],
  ['FIPS 186-5', series('nist', 'FIPS186', '5')],
  ['FIPS PUB 186-5', series('nist', 'FIPS186', '5')],
  ['FIPS 197', series('nist', 'FIPS197')],
  ['NIST CSF 2.0', id('nist', 'CSF2.0')],
  ['NIST AI RMF 1.0', id('nist', 'AIRMF1.0')],
  ['ECMA-262', series('ecma', 'ECMA262')],
  ['ECMA-262 17th edition', series('ecma', 'ECMA262', '2026')],
  ['ECMA-402', series('ecma', 'ECMA402')],
  ['ECMA-426', series('ecma', 'ECMA426')],
  ['ECMAScript 2026', series('ecma', 'ECMA262', '2026')],
  ['ES2026', series('ecma', 'ECMA262', '2026')],
  ['ES6', series('ecma', 'ECMA262', '2015')],
  ['ECMAScript', series('ecma', 'ECMA262')],
  ['ECMAScript Internationalization API', series('ecma', 'ECMA402')],
  ['OpenAPI 3.1', series('openapi', 'OPENAPI', '3.1')],
  ['OAS 3.1.1', series('openapi', 'OPENAPI', '3.1.1')],
  ['OpenAPI', series('openapi', 'OPENAPI')],
  ['Swagger 2.0', series('openapi', 'OPENAPI', '2.0')],
  ['Arazzo 1.0.1', series('openapi', 'ARAZZO', '1.0.1')],
  ['OpenAPI Overlay 1.0.0', series('openapi', 'OVERLAY', '1.0.0')],
  ['JSON Schema 2020-12', group('JSONSCHEMA-2020-12')],
  ['JSON Schema Core 2020-12', series('json-schema', 'JSONSCHEMA-CORE', '2020-12')],
  ['JSON Schema Validation 2020-12', series('json-schema', 'JSONSCHEMA-VALIDATION', '2020-12')],
  ['JSON Schema draft-07', group('JSONSCHEMA-draft-07')],
  ['GraphQL', series('graphql', 'GRAPHQL')],
  ['GraphQL September 2026', series('graphql', 'GRAPHQL', '2026-09')],
  ['GraphQL 2026-09', series('graphql', 'GRAPHQL', '2026-09')],
  ['MQTT 5.0', series('oasis', 'MQTT', '5.0')],
  ['MQTT v5', series('oasis', 'MQTT', '5.0')],
  ['MQTT 3.1.1', series('oasis', 'MQTT', '3.1.1')],
  ['SAML 2.0', group('SAML-2.0')],
  ['SAML Core 2.0', series('oasis', 'SAML-CORE', '2.0')],
  ['SAMLCore', series('oasis', 'SAML-CORE', '2.0')],
  ['saml-core-2.0-os', series('oasis', 'SAML-CORE', '2.0')],
  ['MCP', series('mcp', 'MCP')],
  ['MCP 2025-11-25', series('mcp', 'MCP', '2025-11-25')],
  ['MCP draft', series('mcp', 'MCP', 'draft')],
  ['SEP-2663', id('mcp', 'SEP-2663')],
  ['CloudEvents 1.0.2', series('cloudevents', 'CLOUDEVENTS', '1.0.2')],
  ['CloudEvents', series('cloudevents', 'CLOUDEVENTS')],
  ['OCI image spec', series('oci', 'OCI-IMAGE')],
  ['OCI Distribution Spec v1.1', series('oci', 'OCI-DISTRIBUTION', '1.1')],
  ['runtime-spec 1.3.0', series('oci', 'OCI-RUNTIME', '1.3.0')],
  ['OCI', group('OCI')],
  ['CommonMark 0.31.2', series('commonmark', 'COMMONMARK', '0.31.2')],
  ['CommonMark', series('commonmark', 'COMMONMARK')],
  ['OTLP', id('opentelemetry', 'OTLP')],
  ['OpenTelemetry Semantic Conventions', id('opentelemetry', 'SEMCONV')],
  ['HTTP semantic conventions', id('opentelemetry', 'SEMCONV-HTTP')],
  ['SEMCONV-HTTP-HTTP-SPANS', id('opentelemetry', 'SEMCONV-HTTP-HTTP-SPANS')],
  ['OTLP 1.11.1', id('opentelemetry', 'OTLP', '1.11.1')],
  ['OTEL', id('opentelemetry', 'OTEL')],
  ['OTEL-TRACE-SDK', id('opentelemetry', 'OTEL-TRACE-SDK')],
  ['OTEL-TRACE-SDK 1.63.0', id('opentelemetry', 'OTEL-TRACE-SDK', '1.63.0')],
  ['NIST IR 8259', uncovered('NIST IR')],
  ['ISO/IEC 27001:2022', uncovered('ISO/IEC')],
  ['IEEE 802.11', uncovered('IEEE')],
  ['ETSI EN 301 549', uncovered('ETSI')],
  ['ITU-T X.680', uncovered('ITU-T')],
  ['PCI DSS', uncovered('PCI DSS')],
  ['FIDO2', uncovered('FIDO')],
];

describe('REFERENCE_PATTERNS', () => {
  it.each(SHOWN)('reads its example "%s"', (example, target) => {
    expect(matchIdentifier(example)).toEqual(target);
  });

  it('shows callers no example that is not among those above', () => {
    const examples = REFERENCE_PATTERNS.flatMap((row) => row.examples);
    expect(examples.toSorted()).toEqual(SHOWN.map(([example]) => example).toSorted());
  });

  it('reads each example by the form it is shown under', () => {
    const misplaced = REFERENCE_PATTERNS.flatMap(({ build, examples, pattern }) =>
      examples.filter((example) => {
        const match = pattern.exec(example);
        const target = SHOWN.find(([shown]) => shown === example)?.[1];
        return !match || JSON.stringify(build(match)) !== JSON.stringify(target);
      }),
    );
    expect(misplaced).toEqual([]);
  });

  it('asks for a version of a NIST framework that is not the one listed, and reads it as no section', () => {
    expect(matchIdentifier('CSF 1.1')).toEqual(id('nist', 'CSF2.0', '1.1'));
    expect(matchIdentifier('CSF 2')).toEqual(id('nist', 'CSF2.0'));
    expect(matchIdentifier('AI RMF 2.0')).toEqual(id('nist', 'AIRMF1.0', '2.0'));
  });

  it('is anchored at both ends and ignores case, so that no identifier is found inside another text', () => {
    const loose = REFERENCE_PATTERNS.filter(
      ({ pattern }) => !/^\^.*\$$/s.test(pattern.source) || pattern.flags !== 'i',
    );
    expect(loose.map(({ form }) => form)).toEqual([]);
  });
});

describe('matchIdentifier', () => {
  it.each<[ReferenceTarget, string[]]>([
    [
      id('ietf', 'RFC9110'),
      [
        'rfc 09110',
        'RFC no. 9110',
        'RFC #9110',
        'rfc9110.txt',
        'Request for Comments 9110',
        'URN:IETF:RFC:9110',
        'urn:ietf:rfc:09110',
      ],
    ],
    [id('ietf', 'RFC9110'), ['doi:10.17487/RFC9110', '10.17487/RFC9110']],
    [id('ietf', 'RFC10107'), ['RFC 10107', 'RFC10107']],
    [group('BCP14'), ['bcp14', 'BCP-14', 'IETF BCP 014']],
    [
      id('ietf', 'draft-ietf-oauth-v2-1', '18'),
      [
        'draft-ietf-oauth-v2-1-18',
        'draft-ietf-oauth-v2-1-18.txt',
        'draft-ietf-oauth-v2-1-18.html',
        'DRAFT-IETF-OAUTH-V2-1-18.xml',
        'I-D.ietf-oauth-v2-1-18',
        'I-D.draft-ietf-oauth-v2-1-18',
        'urn:ietf:id:ietf-oauth-v2-1-18',
        'URN:IETF:ID:IETF-OAUTH-V2-1-18',
      ],
    ],
    [series('w3c', 'wcag', '2.2'), ['WCAG 2.2', 'wcag22', 'WCAG v2.2', 'WCAG version 2.2']],
    [
      series('nist', 'SP800-53', '5'),
      [
        'NIST Special Publication 800-53 Revision 5',
        'NIST Special Publication (SP) 800-53 Rev. 5',
        'NIST SP 800-53r5',
        'NIST.SP.800-53r5',
        'sp800-53 rev5',
        '800-53 Rev 5',
        'SP 800-53 (Rev. 5)',
        '10.6028/NIST.SP.800-53r5',
        'NIST.SP.800-53r5 upd1',
      ],
    ],
    [series('nist', 'SP800-53', '5.2.0'), ['SP 800-53 Rev. 5.2.0', 'NIST SP 800-53r5.2.0']],
    [series('nist', 'SP800-57pt1', '5'), ['SP 800-57pt1r5', 'NIST SP 800-57, Part 1, Rev. 5']],
    [series('nist', 'SP800-160v1', '1'), ['SP 800-160v1r1', 'SP 800-160 Volume 1 Revision 1']],
    [id('nist', 'SP800-53r6-ipd'), ['SP 800-53r6 ipd', 'NIST SP 800-53 Rev. 6 (IPD)']],
    [id('nist', 'SP800-63B-3-ipd'), ['SP 800-63B-3 ipd', 'NIST SP 800-63B-3 (IPD)']],
    [series('nist', 'SP800-38E'), ['SP 800-38E', 'NIST SP 800-38E']],
    [series('nist', 'SP800-38E', '1'), ['SP 800-38Er1', 'SP 800-38E Rev. 1']],
    [series('nist', 'SP800-38E', '2'), ['SP 800-38E-2', 'SP 800-38Er2']],
    [id('nist', 'SP800-38Er1-ipd'), ['SP 800-38Er1-ipd', 'SP 800-38E Rev. 1 (IPD)']],
    [series('nist', 'SP800-53A'), ['SP 800-53A', '800-53A']],
    [series('nist', 'SP800-53B'), ['SP 800-53B', '800-53B']],
    [
      id('nist', 'SP800-38A-sup'),
      [
        'SP 800-38A Addendum',
        'SP 800-38A, Addendum',
        'SP 800-38A-sup',
        'SP800-38A-sup',
        'SP 800-38A Supplement',
        'SP 800-38A-add',
        '10.6028/NIST.SP.800-38A-Add',
      ],
    ],
    [
      id('nist', 'SP800-63B-sup'),
      [
        'SP 800-63B-sup',
        'SP800-63B-sup',
        'SP 800-63Bsup1',
        'SP 800-63B Supplement',
        '10.6028/NIST.SP.800-63Bsup1',
      ],
    ],
    [
      id('nist', 'SP800-21-e2'),
      [
        'SP 800-21 E2',
        'SP 800-21-e2',
        'SP 800-21e2',
        'SP800-21-e2',
        'SP 800-21 (E2)',
        'SP 800-21 Second Edition',
        'SP 800-21 2nd Edition',
        'SP 800-21, Second Edition',
        'SP 800-21 (Second Edition)',
        '10.6028/NIST.SP.800-21e2',
      ],
    ],
    [
      id('nist', 'FIPS186-5-ipd'),
      ['FIPS 186-5 IPD', 'FIPS 186-5 (IPD)', 'FIPS 186-5-ipd', 'FIPS186-5-ipd'],
    ],
    [id('nist', 'FIPS140-3-2pd'), ['FIPS 140-3 2PD', 'FIPS 140-3 (2PD)', 'FIPS140-3-2pd']],
    [id('nist', 'FIPS206-ipd'), ['FIPS 206 IPD', 'FIPS 206 (IPD)', 'FIPS206-ipd']],
    [id('nist', 'SP800-63A'), ['SP 800-63A-3', 'SP 800-63A Rev. 3', '800-63Ar3']],
    [
      id('nist', 'SP800-63B'),
      ['SP 800-63B-3', 'SP 800-63B Rev. 3', 'NIST SP 800-63B r3', '10.6028/NIST.SP.800-63b'],
    ],
    [id('nist', 'SP800-63C'), ['SP 800-63C-3', 'SP 800-63C Rev. 3', '800-63Cr3']],
    [series('nist', 'SP800-63', '3'), ['SP 800-63-3', '10.6028/NIST.SP.800-63-3']],
    [series('nist', 'SP800-63B'), ['SP 800-63B', 'NIST.SP.800-63B']],
    [series('nist', 'SP800-171'), ['SP 800-171', 'NIST.SP.800-171']],
    [
      id('nist', 'SP800-171'),
      ['10.6028/NIST.SP.800-171', 'doi:10.6028/NIST.SP.800-171', 'DOI 10.6028/NIST.SP.800-171'],
    ],
    [id('nist', 'SP800-207'), ['10.6028/NIST.SP.800-207', 'doi:10.6028/NIST.SP.800-207']],
    [series('nist', 'SP800-126A'), ['SP 800-126A', 'NIST.SP.800-126A']],
    [id('nist', 'SP800-126A'), ['10.6028/NIST.SP.800-126A', 'doi:10.6028/NIST.SP.800-126A']],
    [series('nist', 'SP800-126A', '4'), ['SP 800-126Ar4', 'doi:10.6028/NIST.SP.800-126Ar4']],
    [series('nist', 'FIPS186'), ['FIPS 186', 'NIST.FIPS.186']],
    [id('nist', 'FIPS186'), ['10.6028/NIST.FIPS.186', 'doi:10.6028/NIST.FIPS.186']],
    [id('nist', 'FIPS197'), ['10.6028/NIST.FIPS.197', '10.6028/NIST.FIPS.197-upd1']],
    [series('nist', 'FIPS180', '4'), ['FIPS 180-4', '10.6028/NIST.FIPS.180-4']],
    [series('nist', 'FIPS140', '3'), ['FIPS 140-3', 'FIPS140-3', 'NIST FIPS Publication 140-3']],
    [
      series('ecma', 'ECMA262', '2026'),
      ['ECMA-262, 17th edition', 'ECMA 262 (2026)', 'ES17', 'ECMAScript 2026 Language'],
    ],
    [
      series('ecma', 'ECMA262', '2026'),
      ['ECMAScript 2026 Language Specification', 'the ECMAScript 2026 specification'],
    ],
    [series('ecma', 'ECMA262'), ['ECMA262', 'ECMA 262']],
    [series('ecma', 'ECMA262', 'draft'), ['ECMA-262 draft', 'ECMA262 draft']],
    [series('ecma', 'ECMA402'), ['ECMA402', 'ECMA 402']],
    [series('ecma', 'ECMA402', '1'), ['ECMA-402 1st edition', 'ECMA-402 1']],
    [series('ecma', 'ECMA402', '2026'), ['ECMA-402 13th edition', 'ECMA-402 2026']],
    [series('ecma', 'ECMA402', 'draft'), ['ECMA-402 draft', 'ECMA402 draft']],
    [series('ecma', 'ECMA426'), ['ECMA-426', 'ECMA426', 'ECMA 426']],
    [series('ecma', 'ECMA426', '1'), ['ECMA-426 1st edition', 'ECMA-426 1']],
    [series('ecma', 'ECMA426', '6'), ['ECMA-426 6th edition', 'ECMA-426 6']],
    [series('ecma', 'ECMA426', '2024'), ['ECMA-426 2024', 'ECMA 426 (2024)']],
    [series('ecma', 'ECMA426', '2025'), ['ECMA-426 2025']],
    [series('ecma', 'ECMA426', 'draft'), ['ECMA-426 draft', 'ECMA426 draft']],
    [series('ecma', 'ECMA262', '5.1'), ['ES5', 'ES5.1', 'ECMAScript 5', 'ECMA-262 5th edition']],
    [series('openapi', 'OPENAPI', '3.1'), ['OpenAPI Specification 3.1', 'OpenAPI v3.1', 'OAS3.1']],
    [group('JSONSCHEMA-draft-07'), ['JSON Schema Draft 7', 'json-schema draft 07']],
    [group('JSONSCHEMA'), ['JSON Schema', 'the JSON Schema specification']],
    [series('graphql', 'GRAPHQL'), ['GraphQL specification', 'the GraphQL spec']],
    [series('graphql', 'GRAPHQL', 'draft'), ['GraphQL draft']],
    [series('oasis', 'MQTT', '5.0'), ['MQTT version 5.0', 'mqtt-v5.0', 'OASIS MQTT 5']],
    [series('oasis', 'MQTT', '3.1'), ['MQTT 3.1']],
    [group('SAML-2.0'), ['SAML', 'SAML v2.0', 'SAML 2', 'OASIS SAML 2.0']],
    [series('oasis', 'SAML-BINDINGS', '2.0'), ['SAML Bindings', 'SAML 2.0 Bindings', 'SAMLBind']],
    [
      series('mcp', 'MCP', '2025-11-25'),
      ['Model Context Protocol 2025-11-25', 'MCP specification 2025-11-25'],
    ],
    [
      series('oci', 'OCI-IMAGE'),
      ['image-spec', 'OCI Image', 'OCI image format specification', 'opencontainers/image-spec'],
    ],
    [series('oci', 'OCI-IMAGE', '1.1'), ['OCI Image Spec 1.1', 'image-spec v1.1']],
    [
      series('commonmark', 'COMMONMARK', '0.31.2'),
      ['CommonMark Spec 0.31.2', 'Common Mark 0.31.2'],
    ],
    [
      id('opentelemetry', 'OTLP'),
      [
        'otlp',
        'OTLP Specification',
        'OpenTelemetry Protocol',
        'OpenTelemetry Protocol Specification',
        'OpenTelemetry Protocol (OTLP)',
      ],
    ],
    [
      id('opentelemetry', 'OTLP', '1.11.1'),
      ['OTLP v1.11.1', 'otlp 1.11.1', 'OpenTelemetry Protocol 1.11.1', 'OTLP Specification 1.11.1'],
    ],
    [id('opentelemetry', 'OTEL'), ['otel', 'OTel Specification']],
    [id('opentelemetry', 'OTEL-COMMON'), ['otel-common']],
    [
      id('opentelemetry', 'OTEL-TRACE-SDK', '1.63.0'),
      ['otel-trace-sdk 1.63.0', 'OTEL-TRACE-SDK v1.63.0', 'OTEL-TRACE-SDK version 1.63.0'],
    ],
    [
      id('opentelemetry', 'OTEL-TRACE-SDK-EXPORTERS-STDOUT'),
      ['OTEL-TRACE-SDK_EXPORTERS-STDOUT', 'otel-trace-sdk-exporters-stdout'],
    ],
    [id('opentelemetry', 'OTEL-SCHEMAS-FILE-FORMAT-V1.0.0'), ['otel-schemas-file-format-v1.0.0']],
    [
      id('opentelemetry', 'OTEL-SCHEMAS-FILE-FORMAT-V1.0.0', '1.63.0'),
      ['OTEL-SCHEMAS-FILE-FORMAT-V1.0.0 1.63.0', 'OTEL-SCHEMAS-FILE-FORMAT-V1.0.0 v1.63.0'],
    ],
    [uncovered('ISO'), ['ISO 27001', 'ISO 8601', 'iso 9001:2015', 'ISO 8601-1:2019']],
    [uncovered('IEC'), ['IEC 62443']],
    [uncovered('ANSI'), ['ANSI X9.62']],
    [uncovered('3GPP'), ['3GPP TS 33.501']],
    [uncovered('PCI DSS'), ['PCI DSS 4.0', 'PCI DSS v4.0.1']],
    [uncovered('FIDO'), ['CTAP', 'CTAP 2.1', 'FIDO']],
  ])('gives %j for the ways it is written', (target, spellings) => {
    expect(spellings.map(matchIdentifier)).toEqual(spellings.map(() => target));
  });

  it.each([
    ['an algorithm and no edition', 'ES256'],
    ['OCI’s words alone', 'image'],
    ['OCI’s words alone', 'runtime'],
    ['OCI’s words alone', 'distribution'],
    ['a version and no name', '2.2'],
    ['a number of six digits', 'RFC 123456'],
    ['an IETF parameter URN', 'urn:ietf:params:xml:ns:yang:1'],
    ['an IETF meeting URN', 'urn:ietf:mtg:118'],
    ['an IETF URN with draft- repeated', 'urn:ietf:id:draft-ietf-httpbis-semantics-19'],
    ['trailing text after an IETF URN', 'urn:ietf:rfc:9110 extra'],
    ['no number', 'RFC'],
    ['a month that does not exist', 'GraphQL Smarch 2026'],
    ['text after an identifier', 'RFC 9110 and more'],
    ['text before an identifier', 'my RFC 9110'],
    ['a NIST number of no series', '1800-53'],
    ['a letter that begins a word', 'SP 800-53abc'],
    ['a bare NIST draft DOI suffix', 'NIST.FIPS.186-5-draft'],
    ['a bare NIST SP draft suffix', 'NIST.SP.800-207-draft'],
    ['a numbered NIST draft suffix', 'NIST.SP.800-161r1-draft2'],
    ['an unknown SP edition number', 'SP 800-21 e3'],
    ['an unknown SP edition phrase', 'SP 800-21 Third Edition'],
    ['an unknown SP supplement number', 'SP 800-63B sup2'],
    ['a year that is no edition', 'ES1999'],
    ['an ECMA-426 number past the edition range', 'ECMA-426 256'],
    ['an ECMA-426 year before the valid range', 'ECMA-426 1999'],
    ['an OpenTelemetry name with words after OTel', 'OTel Metrics API'],
    ['an OpenTelemetry name with words after OTel', 'OTel Trace SDK'],
    ['extra text after OTLP', 'OTLP exporter'],
  ])('reads nothing in %s: "%s"', (_, text) => {
    expect(matchIdentifier(text)).toBeUndefined();
  });

  it('reads an identifier of 120 characters and none longer', () => {
    const draft = (length: number) => `draft-${'a'.repeat(length - 6)}`;
    expect(matchIdentifier(draft(120))).toEqual(id('ietf', draft(120)));
    expect(matchIdentifier(draft(121))).toBeUndefined();
  });
});
