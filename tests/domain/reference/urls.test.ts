/**
 * @fileoverview Which document, version, and place an address names, and that only a publisher's own host names any.
 * @module tests/domain/reference/urls
 */

import { describe, expect, it } from 'vitest';
import type { BodyId, ReferenceTarget } from '../../../src/domain/model.js';
import {
  canonicalUrl,
  decodeEscapes,
  fragmentLocator,
  nistPublication,
  readUrl,
  urlBody,
  urlGuesses,
  w3cId,
} from '../../../src/domain/reference/urls.js';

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

describe('canonicalUrl', () => {
  it('is one form for the spellings of an address', () => {
    const ways = [
      'https://www.w3.org/TR/WCAG22/',
      'http://w3.org/TR/WCAG22',
      'https://www.w3.org/TR/wcag22/Overview.html',
      'https://www.w3.org/TR/wcag22/overview',
      'https://www.w3.org//TR/WCAG22/index.htm?view=full#non-text-contrast',
      'HTTPS://WWW.W3.ORG:443/TR/WCAG22.html',
      'https://www.w3.org/TR/%57CAG22/',
    ];
    expect(ways.map(canonicalUrl)).toEqual(ways.map(() => 'w3.org/tr/wcag22'));
  });

  it('keeps what makes another address', () => {
    expect(canonicalUrl('https://w3.org:8443/TR/WCAG22/')).toBe('w3.org:8443/tr/wcag22');
    expect(canonicalUrl('https://example.com/a.html/b.pdf')).toBe('example.com/a.html/b.pdf');
    expect(canonicalUrl('https://example.com/%E0%A4%A')).toBe('example.com/%e0%a4%a');
    expect(canonicalUrl('https://spec.graphql.org/')).toBe('spec.graphql.org');
    expect(canonicalUrl('https://opentelemetry.io/docs/specs/otel/overview/')).toBe(
      'opentelemetry.io/docs/specs/otel/overview',
    );
    expect(canonicalUrl('https://opentelemetry.io/docs/specs/otel/index.html')).toBe(
      'opentelemetry.io/docs/specs/otel',
    );
  });

  it('reads the tag and the link of a CloudEvents release as one', () => {
    const [tag, link] = ['ce@v1.0.2', 'v1.0.2'].map((ref) =>
      canonicalUrl(`https://github.com/cloudevents/spec/blob/${ref}/cloudevents/spec.md`),
    );
    expect(tag).toBe('github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md');
    expect(link).toBe(tag);
  });

  it.each([
    'w3.org/TR/',
    'ftp://ftp.rfc-editor.org/rfc9110',
    'javascript:alert(1)',
    'https://',
    '',
  ])('is nothing for %j', (text) => {
    expect(canonicalUrl(text)).toBeUndefined();
  });
});

describe('readUrl', () => {
  it.each<[string, ReferenceTarget]>([
    ['https://www.rfc-editor.org/rfc/rfc9110.html', id('ietf', 'RFC9110')],
    ['https://www.rfc-editor.org/info/rfc9110', id('ietf', 'RFC9110')],
    ['https://datatracker.ietf.org/doc/html/rfc9110', id('ietf', 'RFC9110')],
    ['http://tools.ietf.org/rfc/rfc2616.txt', id('ietf', 'RFC2616')],
    ['https://httpwg.org/specs/rfc9110.html', id('ietf', 'RFC9110')],
    ['https://doi.org/10.17487/RFC9110', id('ietf', 'RFC9110')],
    ['https://www.rfc-editor.org/info/bcp14', { kind: 'group', id: 'BCP14' }],
    [
      'https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/07/',
      id('ietf', 'draft-ietf-oauth-v2-1', '07'),
    ],
    [
      'https://www.ietf.org/archive/id/draft-ietf-oauth-v2-1-07.txt',
      id('ietf', 'draft-ietf-oauth-v2-1', '07'),
    ],
    ['https://www.w3.org/TR/css-grid-2/', { kind: 'url', url: 'w3.org/tr/css-grid-2' }],
    ['https://www.w3.org/TR/WCAG2/', series('w3c', 'wcag', '2')],
    ['https://w3.org/tr/wcag2', series('w3c', 'wcag', '2')],
    ['https://www.w3.org/TR/WCAG20/', { kind: 'url', url: 'w3.org/tr/wcag20' }],
    ['https://www.w3.org/TR/WCAG21/', { kind: 'url', url: 'w3.org/tr/wcag21' }],
    ['https://www.w3.org/TR/WCAG22/', { kind: 'url', url: 'w3.org/tr/wcag22' }],
    [
      'https://www.w3.org/TR/2018/REC-WCAG21-20180605/',
      { kind: 'url', url: 'w3.org/tr/2018/rec-wcag21-20180605', version: '2018-06-05' },
    ],
    ['https://fetch.spec.whatwg.org/', id('whatwg', 'whatwg-fetch')],
    ['https://html.spec.whatwg.org/multipage/forms.html', id('whatwg', 'whatwg-html')],
    ['https://whatwg.org/html', id('whatwg', 'whatwg-html')],
    [
      'https://fetch.spec.whatwg.org/commit-snapshots/a6bf6049c21a475a4eb11e747021201174f1d683/',
      id('whatwg', 'whatwg-fetch', 'a6bf6049c21a475a4eb11e747021201174f1d683'),
    ],
    [
      'https://fetch.spec.whatwg.org/review-drafts/2026-06/',
      id('whatwg', 'whatwg-fetch', '2026-06'),
    ],
    ['https://262.ecma-international.org/17.0/', series('ecma', 'ECMA262', '2026')],
    ['https://262.ecma-international.org/5.1/', series('ecma', 'ECMA262', '5.1')],
    ['https://262.ecma-international.org/', series('ecma', 'ECMA262')],
    ['https://402.ecma-international.org/13.0/', series('ecma', 'ECMA402', '2026')],
    ['https://402.ecma-international.org/', series('ecma', 'ECMA402')],
    ['https://426.ecma-international.org/', series('ecma', 'ECMA426')],
    ['https://426.ecma-international.org/1.0/', series('ecma', 'ECMA426', '1')],
    ['https://426.ecma-international.org/1.0/index.html', series('ecma', 'ECMA426', '1')],
    [
      'https://tc39.es/ecma262/multipage/abstract-operations.html',
      series('ecma', 'ECMA262', 'draft'),
    ],
    ['https://tc39.es/ecma262/2025/', series('ecma', 'ECMA262', '2025')],
    ['https://tc39.es/ecma402/', series('ecma', 'ECMA402', 'draft')],
    ['https://tc39.es/ecma402/2025/', series('ecma', 'ECMA402', '2025')],
    ['https://tc39.es/ecma426/', series('ecma', 'ECMA426', 'draft')],
    ['https://tc39.es/ecma426/2024/', series('ecma', 'ECMA426', '2024')],
    ['https://tc39.es/ecma426/2025/', series('ecma', 'ECMA426', '2025')],
    ['https://tc39.es/source-map/', series('ecma', 'ECMA426', 'draft')],
    [
      'https://ecma-international.org/publications-and-standards/standards/ecma-262/',
      series('ecma', 'ECMA262'),
    ],
    [
      'https://ecma-international.org/publications-and-standards/standards/ecma-402/',
      series('ecma', 'ECMA402'),
    ],
    [
      'https://ecma-international.org/publications-and-standards/standards/ecma-426/',
      series('ecma', 'ECMA426'),
    ],
    [
      'https://openid.net/specs/openid-connect-core-1_0.html',
      id('openid', 'openid-connect-core-1_0'),
    ],
    [
      'https://openid.net/specs/openid-connect-core-1_0-errata2.html',
      id('openid', 'openid-connect-core-1_0', 'errata2'),
    ],
    [
      'https://openid.net/specs/fapi-security-profile-2_0-final.html',
      id('openid', 'fapi-security-profile-2_0', 'final'),
    ],
    ['https://spec.openapis.org/oas/v3.1.1.html', series('openapi', 'OPENAPI', '3.1.1')],
    ['https://spec.openapis.org/oas/latest.html', series('openapi', 'OPENAPI')],
    ['https://spec.openapis.org/arazzo/v1.0.1.html', series('openapi', 'ARAZZO', '1.0.1')],
    [
      'https://github.com/OAI/OpenAPI-Specification/blob/main/versions/3.0.3.md',
      series('openapi', 'OPENAPI', '3.0.3'),
    ],
    ['https://json-schema.org/draft/2020-12/schema', { kind: 'group', id: 'JSONSCHEMA-2020-12' }],
    ['http://json-schema.org/draft-07/schema#', { kind: 'group', id: 'JSONSCHEMA-draft-07' }],
    ['https://spec.graphql.org/September2026/', series('graphql', 'GRAPHQL', '2026-09')],
    ['http://facebook.github.io/graphql/June2018/', series('graphql', 'GRAPHQL', '2018-06')],
    ['https://csrc.nist.gov/pubs/sp/800/53/r5/upd1/final', id('nist', 'SP800-53r5')],
    ['https://csrc.nist.gov/pubs/sp/800/53/r5/ipd', id('nist', 'SP800-53r5-ipd')],
    ['https://csrc.nist.gov/pubs/sp/800/207/ipd', id('nist', 'SP800-207-ipd')],
    ['https://csrc.nist.gov/pubs/fips/186-5/ipd', id('nist', 'FIPS186-5-ipd')],
    ['https://csrc.nist.gov/pubs/sp/800/38/a/sup/final', id('nist', 'SP800-38A-sup')],
    ['https://csrc.nist.gov/pubs/sp/800/63/b/sup/final', id('nist', 'SP800-63B-sup')],
    ['https://csrc.nist.gov/pubs/sp/800/21/e2/final', id('nist', 'SP800-21-e2')],
    [
      'https://csrc.nist.gov/publications/detail/sp/800-57-part-1/rev-5/final',
      series('nist', 'SP800-57pt1', '5'),
    ],
    [
      'https://csrc.nist.gov/publications/detail/sp/800-22/rev-1a/final',
      series('nist', 'SP800-22', '1'),
    ],
    [
      'https://csrc.nist.gov/publications/detail/sp/800-60/vol-1-rev-1/final',
      series('nist', 'SP800-60v1', '1'),
    ],
    [
      'https://csrc.nist.gov/publications/detail/sp/800-60/vol-2-rev-1/final',
      series('nist', 'SP800-60v2', '1'),
    ],
    ['https://csrc.nist.gov/publications/detail/sp/800-27/rev-a/final', id('nist', 'SP800-27R')],
    [
      'https://csrc.nist.gov/publications/detail/sp/800-27/archive/2001-01-01',
      id('nist', 'SP800-27'),
    ],
    [
      'https://csrc.nist.gov/publications/detail/sp/800-45/version-2/final',
      series('nist', 'SP800-45', '2'),
    ],
    [
      'https://csrc.nist.gov/publications/detail/sp/800-53/rev-5/draft',
      id('nist', 'SP800-53r5-ipd'),
    ],
    ['https://csrc.nist.gov/publications/detail/sp/800-207/draft', id('nist', 'SP800-207-ipd')],
    ['https://csrc.nist.gov/publications/detail/fips/186/5/draft', id('nist', 'FIPS186-5-ipd')],
    ['https://csrc.nist.gov/publications/detail/fips/206/draft', id('nist', 'FIPS206-ipd')],
    [
      'https://csrc.nist.gov/publications/detail/sp/800-38a/addendum/final',
      id('nist', 'SP800-38A-sup'),
    ],
    [
      'https://csrc.nist.gov/publications/detail/sp/800-21/second-edition/archive/2005-12-01',
      id('nist', 'SP800-21-e2'),
    ],
    [
      'https://csrc.nist.gov/publications/detail/sp/800-21/second-edition/final',
      id('nist', 'SP800-21-e2'),
    ],
    [
      'https://csrc.nist.gov/publications/detail/sp/800-57-part-1/rev-5/draft',
      id('nist', 'SP800-57pt1r5-ipd'),
    ],
    [
      'https://csrc.nist.gov/publications/detail/sp/800-38g/rev-1/draft',
      id('nist', 'SP800-38Gr1-ipd'),
    ],
    ['https://csrc.nist.gov/publications/detail/sp/800-217/draft', id('nist', 'SP800-217-ipd')],
    [
      'https://csrc.nist.gov/publications/detail/sp/800-60/vol-1-rev-1/draft',
      id('nist', 'SP800-60v1r1-ipd'),
    ],
    [
      'https://csrc.nist.gov/publications/detail/sp/800-53/rev-5/draft/extra',
      { kind: 'url', url: 'csrc.nist.gov/publications/detail/sp/800-53/rev-5/draft/extra' },
    ],
    [
      'https://csrc.nist.gov/publications/detail/sp/800-53/rev-5/draft/archive/2017-08-15',
      {
        kind: 'url',
        url: 'csrc.nist.gov/publications/detail/sp/800-53/rev-5/draft/archive/2017-08-15',
      },
    ],
    [
      'https://csrc.nist.gov/publications/detail/sp/800-207/draft/final',
      { kind: 'url', url: 'csrc.nist.gov/publications/detail/sp/800-207/draft/final' },
    ],
    [
      'https://csrc.nist.gov/publications/detail/sp/800-22/rev-999q/draft',
      { kind: 'url', url: 'csrc.nist.gov/publications/detail/sp/800-22/rev-999q/draft' },
    ],
    [
      'https://csrc.nist.gov/publications/detail/fips/186/5/unknown/final',
      { kind: 'url', url: 'csrc.nist.gov/publications/detail/fips/186/5/unknown/final' },
    ],
    ['https://csrc.nist.gov/publications/detail/fips/140/3/final', series('nist', 'FIPS140', '3')],
    ['https://csrc.nist.gov/publications/detail/sp/800-171/final', id('nist', 'SP800-171')],
    [
      'https://csrc.nist.gov/publications/detail/sp/800-171/archive/2016-01-21',
      id('nist', 'SP800-171'),
    ],
    ['https://csrc.nist.gov/publications/detail/fips/186/final', id('nist', 'FIPS186')],
    [
      'https://csrc.nist.gov/publications/detail/sp/800-63/3/final',
      series('nist', 'SP800-63', '3'),
    ],
    ['https://csrc.nist.gov/publications/detail/sp/800-63b/3/final', id('nist', 'SP800-63B')],
    [
      'https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-53r5.pdf',
      series('nist', 'SP800-53', '5'),
    ],
    [
      'https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-161.pdf',
      id('nist', 'SP800-161'),
    ],
    [
      'https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-63b.pdf',
      id('nist', 'SP800-63B'),
    ],
    [
      'https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-53.pdf',
      id('nist', 'SP800-53'),
    ],
    [
      'https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38d.pdf',
      id('nist', 'SP800-38D'),
    ],
    [
      'https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38a-add.pdf',
      id('nist', 'SP800-38A-sup'),
    ],
    [
      'https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-21e2.pdf',
      id('nist', 'SP800-21-e2'),
    ],
    ['https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.197-upd1.pdf', id('nist', 'FIPS197')],
    ['https://nvlpubs.nist.gov/nistpubs/Legacy/FIPS/fipspub186.pdf', id('nist', 'FIPS186')],
    [
      'https://nvlpubs.nist.gov/nistpubs/Legacy/FIPS/fipspub186-2.pdf',
      series('nist', 'FIPS186', '2'),
    ],
    ['https://pages.nist.gov/800-63-4/sp800-63b.html', series('nist', 'SP800-63B', '4')],
    ['https://pages.nist.gov/800-63-4/', series('nist', 'SP800-63', '4')],
    ['https://pages.nist.gov/800-63-3/', series('nist', 'SP800-63', '3')],
    ['https://pages.nist.gov/800-63-3/sp800-63a.html', id('nist', 'SP800-63A')],
    ['https://pages.nist.gov/800-63-3/sp800-63b.html', id('nist', 'SP800-63B')],
    ['https://pages.nist.gov/800-63-3/sp800-63c.html', id('nist', 'SP800-63C')],
    ['https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.180-4.pdf', series('nist', 'FIPS180', '4')],
    [
      'https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-126Ar4.pdf',
      series('nist', 'SP800-126A', '4'),
    ],
    [
      'https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-126A.pdf',
      id('nist', 'SP800-126A'),
    ],
    ['https://doi.org/10.6028/NIST.SP.800-53r5', series('nist', 'SP800-53', '5')],
    ['https://dx.doi.org/10.6028/NIST.SP.800-53r5', series('nist', 'SP800-53', '5')],
    ['https://doi.org/10.6028/NIST.SP.800-63-3', series('nist', 'SP800-63', '3')],
    ['https://doi.org/10.6028/NIST.SP.800-171', id('nist', 'SP800-171')],
    ['https://dx.doi.org/10.6028/NIST.SP.800-171', id('nist', 'SP800-171')],
    ['https://doi.org/10.6028/NIST.SP.800-63b', id('nist', 'SP800-63B')],
    ['https://doi.org/10.6028/NIST.FIPS.186', id('nist', 'FIPS186')],
    ['https://doi.org/10.6028/NIST.SP.800-126A', id('nist', 'SP800-126A')],
    ['https://doi.org/10.6028/NIST.SP.800-207', id('nist', 'SP800-207')],
    ['https://doi.org/10.6028/NIST.SP.800-21e2', id('nist', 'SP800-21-e2')],
    ['https://doi.org/10.6028/NIST.SP.800-38A-Add', id('nist', 'SP800-38A-sup')],
    ['https://doi.org/10.6028/NIST.SP.800-63Bsup1', id('nist', 'SP800-63B-sup')],
    ['https://doi.org/10.6028/NIST.SP.800-67ver1', series('nist', 'SP800-67', '1')],
    [
      'https://doi.org/10.6028/NIST.FIPS.186-5-draft',
      { kind: 'url', url: 'doi.org/10.6028/nist.fips.186-5-draft' },
    ],
    [
      'https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-207-draft.pdf',
      {
        kind: 'url',
        url: 'nvlpubs.nist.gov/nistpubs/specialpublications/nist.sp.800-207-draft.pdf',
      },
    ],
    [
      'https://doi.org/10.6028/NIST.SP.800-161r1-draft2',
      { kind: 'url', url: 'doi.org/10.6028/nist.sp.800-161r1-draft2' },
    ],
    [
      'https://modelcontextprotocol.io/specification/2025-11-25',
      series('mcp', 'MCP', '2025-11-25'),
    ],
    ['https://modelcontextprotocol.io/seps/2663-tasks-extension', id('mcp', 'SEP-2663')],
    [
      'https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md',
      series('cloudevents', 'CLOUDEVENTS', '1.0.2'),
    ],
    [
      'https://github.com/opencontainers/image-spec/releases/tag/v1.0.2',
      series('oci', 'OCI-IMAGE', '1.0.2'),
    ],
    ['https://github.com/opencontainers/runtime-spec', series('oci', 'OCI-RUNTIME')],
    ['https://spec.commonmark.org/0.31.2/', series('commonmark', 'COMMONMARK', '0.31.2')],
    ['https://spec.commonmark.org/current/', series('commonmark', 'COMMONMARK')],
    ['https://opentelemetry.io/docs/specs/otel/', id('opentelemetry', 'OTEL')],
    [
      'https://opentelemetry.io/docs/specs/semconv/general/naming/',
      id('opentelemetry', 'SEMCONV-GENERAL-NAMING'),
    ],
    ['https://opentelemetry.io/docs/specs/semconv/', id('opentelemetry', 'SEMCONV')],
    ['https://github.com/open-telemetry/semantic-conventions', id('opentelemetry', 'SEMCONV')],
    [
      'https://github.com/open-telemetry/semantic-conventions/tree/v1.30.0/docs/http',
      id('opentelemetry', 'SEMCONV-HTTP', '1.30.0'),
    ],
    [
      'https://raw.githubusercontent.com/open-telemetry/semantic-conventions/v1.30.0/docs/README.md',
      id('opentelemetry', 'SEMCONV', '1.30.0'),
    ],
    ['https://opentelemetry.io/docs/specs/otel/overview/', id('opentelemetry', 'OTEL-OVERVIEW')],
    ['https://opentelemetry.io/docs/specs/otel/common/', id('opentelemetry', 'OTEL-COMMON')],
    ['https://opentelemetry.io/docs/specs/otel/trace/sdk/', id('opentelemetry', 'OTEL-TRACE-SDK')],
    [
      'https://opentelemetry.io/docs/specs/otel/trace/sdk_exporters/stdout/',
      id('opentelemetry', 'OTEL-TRACE-SDK-EXPORTERS-STDOUT'),
    ],
    ['https://opentelemetry.io/docs/specs/otel/protocol/otlp/', id('opentelemetry', 'OTLP')],
    ['https://opentelemetry.io/docs/specs/otlp/', id('opentelemetry', 'OTLP')],
    ['https://github.com/open-telemetry/opentelemetry-specification', id('opentelemetry', 'OTEL')],
    [
      'https://github.com/open-telemetry/opentelemetry-specification/releases/tag/v1.63.0',
      id('opentelemetry', 'OTEL', '1.63.0'),
    ],
    [
      'https://github.com/open-telemetry/opentelemetry-specification/blob/v1.64.0/specification/trace/sdk.md',
      id('opentelemetry', 'OTEL-TRACE-SDK', '1.64.0'),
    ],
    [
      'https://github.com/open-telemetry/opentelemetry-specification/blob/main/specification/README.md',
      id('opentelemetry', 'OTEL'),
    ],
    [
      'https://github.com/open-telemetry/opentelemetry-specification/tree/v1.64.0/specification/common',
      id('opentelemetry', 'OTEL-COMMON', '1.64.0'),
    ],
    [
      'https://github.com/open-telemetry/opentelemetry-specification/blob/v1.64.0/specification/schemas/file_format_v1.0.0.md',
      id('opentelemetry', 'OTEL-SCHEMAS-FILE-FORMAT-V1.0.0', '1.64.0'),
    ],
    [
      'https://github.com/open-telemetry/opentelemetry-specification/blob/v1.64.0/specification/protocol/otlp.md',
      id('opentelemetry', 'OTLP'),
    ],
    [
      'https://raw.githubusercontent.com/open-telemetry/opentelemetry-specification/v1.63.0/specification/common/README.md',
      id('opentelemetry', 'OTEL-COMMON', '1.63.0'),
    ],
    ['https://github.com/open-telemetry/opentelemetry-proto', id('opentelemetry', 'OTLP')],
    [
      'https://github.com/open-telemetry/opentelemetry-proto/releases/tag/v1.11.1',
      id('opentelemetry', 'OTLP', '1.11.1'),
    ],
    [
      'https://github.com/open-telemetry/opentelemetry-proto/blob/v1.11.1/docs/specification.md',
      id('opentelemetry', 'OTLP', '1.11.1'),
    ],
    [
      'https://github.com/open-telemetry/opentelemetry-proto/blob/main/docs/specification.md',
      id('opentelemetry', 'OTLP'),
    ],
    [
      'https://raw.githubusercontent.com/open-telemetry/opentelemetry-proto/v1.12.0/docs/specification.md',
      id('opentelemetry', 'OTLP', '1.12.0'),
    ],
  ])('%s', (address, target) => {
    expect(readUrl(address)).toEqual({ target });
  });

  it('gives the place a fragment names, with its page in a document of several files', () => {
    const locators = {
      'https://www.rfc-editor.org/rfc/rfc9110#section-15.6.4': ['anchor', 'section-15.6.4'],
      'https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.186-5.pdf#page=12': ['page', '12'],
      'https://datatracker.ietf.org/doc/html/rfc791#page-13': ['page', '13'],
      'https://modelcontextprotocol.io/specification/2025-11-25/server/tools#tool-names': [
        'anchor',
        'server/tools#tool-names',
      ],
      'https://modelcontextprotocol.io/specification/draft/server/tools': ['text', 'server/tools'],
      'https://modelcontextprotocol.io/specification/2025-11-25/basic/index': ['text', 'basic'],
      'https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/docs/specification/2025-11-25/server/tools.mdx':
        ['text', 'server/tools'],
      'https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/schema/2025-11-25/schema.ts':
        ['text', 'schema'],
      'https://github.com/opencontainers/image-spec/blob/v1.1.1/manifest.md#image-manifest': [
        'anchor',
        'manifest#image-manifest',
      ],
      'https://github.com/opencontainers/image-spec/blob/v1.1.1/spec.md#overview': [
        'anchor',
        'overview',
      ],
      'https://github.com/cloudevents/spec/blob/main/cloudevents/extensions/distributed-tracing.md':
        ['text', 'distributed-tracing'],
      'https://tc39.es/ecma426/2024/#mappings-structure': ['anchor', 'mappings-structure'],
      'https://opentelemetry.io/docs/specs/otel/trace/sdk/#sampling': ['anchor', 'sampling'],
      'https://opentelemetry.io/docs/specs/otlp/#otlpgrpc': ['anchor', 'otlpgrpc'],
      'https://github.com/open-telemetry/opentelemetry-specification/blob/v1.64.0/specification/trace/sdk.md#tracer-provider':
        ['anchor', 'tracer-provider'],
      'https://github.com/open-telemetry/opentelemetry-proto/blob/v1.12.0/docs/specification.md#otlphttp':
        ['anchor', 'otlphttp'],
    };
    expect(
      Object.keys(locators).map((address) => {
        const { kind, value } = readUrl(address)?.locator ?? {};
        return [kind, value];
      }),
    ).toEqual(Object.values(locators));
  });

  it('takes an address without its scheme on a publisher’s host only', () => {
    const target = id('ietf', 'RFC9110');
    expect(readUrl('www.rfc-editor.org/rfc/rfc9110')).toEqual({ target });
    expect(readUrl('//rfc-editor.org/rfc/rfc9110')).toEqual({ target });
    expect(readUrl('RFC-Editor.org/rfc/rfc9110')).toEqual({ target });
    expect(readUrl('example.com/rfc/rfc9110')).toBeUndefined();
    expect(readUrl('rfc-editor.organic/rfc9110')).toBeUndefined();
    expect(readUrl('rfc-editor.org@example.com/rfc9110')).toBeUndefined();
  });

  it.each([
    ['a host that ends another way', 'https://www.rfc-editor.org.example.com/rfc/rfc9110'],
    ['a host that begins another way', 'https://xrfc-editor.org/rfc/rfc9110'],
    ['a user name', 'https://www.rfc-editor.org@example.com/rfc/rfc9110'],
    ['a path', 'https://example.com/www.rfc-editor.org/rfc/rfc9110'],
    ['another port', 'https://www.rfc-editor.org:8443/rfc/rfc9110'],
    ['a subdomain', 'https://evil.www.rfc-editor.org/rfc/rfc9110'],
    ['a letter of another alphabet', 'https://www.rfc-edit\u043Er.org/rfc/rfc9110'],
    ['the WHATWG’s name before another', 'https://fetch.spec.whatwg.org.example.com/'],
    ['a level more than the WHATWG has', 'https://a.fetch.spec.whatwg.org/'],
    ['another owner', 'https://github.com/evil/image-spec'],
    ['another repository', 'https://github.com/opencontainers/image-spec-fork'],
    ['an OpenTelemetry lookalike host', 'https://opentelemetry.io.example.com/docs/specs/otel/'],
    [
      'another owner for OpenTelemetry',
      'https://github.com/evil/opentelemetry-specification/blob/main/specification/trace/sdk.md',
    ],
    [
      'a Semantic Conventions file outside docs/',
      'https://github.com/open-telemetry/semantic-conventions/blob/main/CONTRIBUTING.md',
    ],
    [
      'a non-specification file in opentelemetry-specification',
      'https://github.com/open-telemetry/opentelemetry-specification/blob/main/CONTRIBUTING.md',
    ],
    [
      'an image asset under specification/',
      'https://github.com/open-telemetry/opentelemetry-specification/blob/v1.64.0/specification/trace/img/foo.png',
    ],
    [
      'a non-specification file in opentelemetry-proto',
      'https://github.com/open-telemetry/opentelemetry-proto/blob/v1.12.0/docs/design-goals.md',
    ],
  ])('names no document where a publisher’s name is only %s', (_, address) => {
    expect(readUrl(address)?.target.kind).toBe('url');
  });

  it('is nothing for text that is no address', () => {
    expect(
      ['RFC 9110', 'https://', 'http:// rfc-editor.org/rfc/rfc9110', 'mailto:a@b.example', ''].map(
        readUrl,
      ),
    ).toEqual(Array.from({ length: 5 }));
  });
});

describe('fragmentLocator', () => {
  it('decodes a fragment once, and leaves a malformed one as it is', () => {
    expect(fragmentLocator('caf%C3%A9')).toEqual({ kind: 'anchor', value: 'café' });
    expect(fragmentLocator('a%2520b')).toEqual({ kind: 'anchor', value: 'a%20b' });
    expect(fragmentLocator('%E0%A4%A')).toEqual({ kind: 'anchor', value: '%E0%A4%A' });
    expect(fragmentLocator('')).toBeUndefined();
    expect(decodeEscapes('100%')).toBe('100%');
  });

  it('reads a page number, and no other word that starts like one', () => {
    expect(fragmentLocator('page-12')).toEqual({ kind: 'page', value: '12' });
    expect(fragmentLocator('page=12')).toEqual({ kind: 'page', value: '12' });
    expect(fragmentLocator('page-layout')).toEqual({ kind: 'anchor', value: 'page-layout' });
  });
});

describe('nistPublication', () => {
  it.each([
    ['/pubs/sp/800/53/r5/upd1/final', 'SP800-53r5', 'SP800-53', '5'],
    ['/pubs/sp/800/63/b/4/final', 'SP800-63B-4', 'SP800-63B', '4'],
    ['/pubs/sp/800/57/pt1/r6/ipd', 'SP800-57pt1r6-ipd', 'SP800-57pt1', '6'],
    ['/pubs/sp/800/160/v2/r1/final', 'SP800-160v2r1', 'SP800-160v2', '1'],
    ['/pubs/sp/800/45/ver2/final', 'SP800-45ver2', 'SP800-45', '2'],
    ['/pubs/sp/800/38/a/sup/final', 'SP800-38A-sup', 'SP800-38A-sup', undefined],
    ['/pubs/sp/800/207/final', 'SP800-207', 'SP800-207', undefined],
    ['/pubs/sp/800/73/pt1/6/iwd', 'SP800-73pt1-6-iwd', 'SP800-73pt1', '6'],
    ['/pubs/fips/186-5/final', 'FIPS186-5', 'FIPS186', '5'],
    ['/pubs/fips/140-2/upd2/final', 'FIPS140-2', 'FIPS140', '2'],
    ['/pubs/fips/206/ipd', 'FIPS206-ipd', 'FIPS206', undefined],
  ])('reads %s as %s', (path, name, inSeries, version) => {
    expect(nistPublication(path.split('/').filter(Boolean))).toEqual({
      id: name,
      series: inSeries,
      ...(version !== undefined && { version }),
    });
  });

  it.each(['/pubs/ir/8259/final', '/projects/risk-management', '/pubs/sp/1800/five/final'])(
    'reads no publication in %s',
    (path) => {
      expect(nistPublication(path.split('/').filter(Boolean))).toBeUndefined();
    },
  );
});

describe('urlGuesses', () => {
  const guesses = (address: string) =>
    urlGuesses({ kind: 'url', url: canonicalUrl(address) ?? '' });

  it('takes a short or a dated W3C address for the document or its series', () => {
    const named = (name: string, isSame: boolean) => [
      { isSame, target: { kind: 'id', body: 'w3c', id: w3cId(name) } },
      { isSame, target: { kind: 'series', body: 'w3c', series: name } },
    ];
    const undated = (name: string, isSame: boolean) => named(name, isSame).reverse();
    expect(guesses('https://www.w3.org/TR/css-grid/')).toEqual(undated('css-grid', true));
    // An id isn't always the short name of the address, as in `did-1.0`.
    const short = (name: string) => ({
      isSame: true,
      target: { kind: 'url', url: `w3.org/tr/${name}` },
    });
    expect(guesses('https://www.w3.org/TR/2020/REC-xml-20081126/')).toEqual([
      ...named('xml', true),
      short('xml'),
    ]);
    expect(guesses('https://www.w3.org/TR/REC-xml')).toEqual([
      ...undated('rec-xml', true),
      short('xml'),
      ...undated('xml', true),
    ]);
    expect(guesses('https://w3c.github.io/webauthn/')).toEqual(named('webauthn', false));
    expect(guesses('https://drafts.csswg.org/css-grid-2/')).toEqual(named('css-grid-2', false));
  });

  it('reads the stage of an OASIS file, whose list has only the latest', () => {
    expect(guesses('https://docs.oasis-open.org/mqtt/mqtt/v5.0/cs02/mqtt-v5.0-cs02.html')).toEqual([
      { isSame: true, target: id('oasis', 'MQTT-5.0', 'cs02') },
    ]);
    expect(guesses('https://docs.oasis-open.org/')).toEqual([]);
  });

  it('offers candidate-only base series guesses for unrecognized legacy CSRC detail URLs', () => {
    expect(guesses('https://csrc.nist.gov/publications/detail/sp/800-22/rev-999q/final')).toEqual([
      { isSame: false, target: series('nist', 'SP800-22') },
    ]);
    expect(guesses('https://csrc.nist.gov/publications/detail/sp/800-22/rev-999q/draft')).toEqual([
      { isSame: false, target: series('nist', 'SP800-22') },
    ]);
    expect(
      guesses('https://csrc.nist.gov/publications/detail/sp/800-60/vol-2-rev-xyz/final'),
    ).toEqual([{ isSame: false, target: series('nist', 'SP800-60') }]);
    expect(
      guesses('https://csrc.nist.gov/publications/detail/sp/800-53/rev-5/draft/extra'),
    ).toEqual([{ isSame: false, target: series('nist', 'SP800-53') }]);
    expect(
      guesses('https://csrc.nist.gov/publications/detail/sp/800-57-part-1/rev-999q/final'),
    ).toEqual([{ isSame: false, target: series('nist', 'SP800-57pt1') }]);
    expect(guesses('https://csrc.nist.gov/publications/detail/fips/186/5/unknown/final')).toEqual([
      { isSame: false, target: series('nist', 'FIPS186') },
    ]);
    expect(guesses('https://csrc.nist.gov/publications/detail/nistir/8259/final')).toEqual([]);
    expect(guesses('https://csrc.nist.gov/publications/detail/sp/not-a-number/final')).toEqual([]);
  });

  it('knows nothing of an address on no publisher’s host', () => {
    expect(guesses('https://example.com/TR/css-grid/')).toEqual([]);
  });
});

describe('urlBody', () => {
  it.each([
    ['w3.org/tr/nothing', 'w3c'],
    ['426.ecma-international.org/1.0', 'ecma'],
    ['fetch.spec.whatwg.org/nothing', 'whatwg'],
    ['github.com/opencontainers/runc', 'oci'],
    ['github.com/cloudevents/sdk-go', 'cloudevents'],
    ['github.com/modelcontextprotocol/ext-apps', 'mcp'],
    ['github.com/open-telemetry/opentelemetry-specification', 'opentelemetry'],
    ['opentelemetry.io/docs/specs/semconv/general/naming', 'opentelemetry'],
    ['github.com/someone/else', undefined],
    ['example.com/rfc9110', undefined],
  ])('says whose list can hold %s', (canonical, body) => {
    expect(urlBody(canonical)).toBe(body);
  });
});

describe('w3cId', () => {
  it('puts the publisher before a short name that is a plain word', () => {
    expect(['encoding', 'IndexedDB', 'css-grid-2', 'WCAG22', 'did-1.0'].map(w3cId)).toEqual([
      'w3c-encoding',
      'w3c-IndexedDB',
      'css-grid-2',
      'WCAG22',
      'did-1.0',
    ]);
  });
});
