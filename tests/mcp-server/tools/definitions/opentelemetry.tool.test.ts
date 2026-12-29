/**
 * @fileoverview End-to-end tool coverage for OpenTelemetry on both structuredContent and content[] surfaces: listing requirements under uppercase BCP 14, comparing versions, and returning document_not_found on missing older versions.
 * @module tests/mcp-server/tools/definitions/opentelemetry.tool
 */

import '../tool-env.js';

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import type { KeywordConvention } from '../../../../src/domain/model.js';
import { standardsCompareVersions } from '../../../../src/mcp-server/tools/definitions/standards-compare-versions.tool.js';
import { standardsGetDocuments } from '../../../../src/mcp-server/tools/definitions/standards-get-documents.tool.js';
import { standardsGetSections } from '../../../../src/mcp-server/tools/definitions/standards-get-sections.tool.js';
import { standardsListRequirements } from '../../../../src/mcp-server/tools/definitions/standards-list-requirements.tool.js';
import { call, refusal } from '../read-back.js';
import { type FakeLists, listed, section, startTools, textOf } from '../tool-world.js';

const OTEL_CONVENTION: KeywordConvention = {
  caseRule: 'upper',
  quote:
    'The keywords "MUST", "MUST NOT", "REQUIRED", "SHOULD", "SHOULD NOT", "RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in the specification are to be interpreted as described in BCP 14 [RFC2119] [RFC8174] when, and only when, they appear in all capitals, as shown here.',
  url: 'https://github.com/open-telemetry/opentelemetry-specification/blob/v1.64.0/specification/README.md#notation-conventions-and-compliance',
};

const lists = (): FakeLists => ({
  opentelemetry: {
    bodies: ['opentelemetry'],
    entries: [
      listed('opentelemetry', 'OTEL-COMMON', 'OpenTelemetry Common specification concepts', {
        aliases: ['OpenTelemetry common'],
        status: 'Stable',
        version: '1.64.0',
        published: '2026-12-18',
        url: 'https://github.com/open-telemetry/opentelemetry-specification/blob/v1.64.0/specification/common/README.md',
      }),
      listed('opentelemetry', 'OTEL-TRACE-SDK', 'OpenTelemetry Tracing SDK', {
        aliases: ['OpenTelemetry trace sdk'],
        status: 'Stable',
        version: '1.64.0',
        published: '2026-12-18',
        url: 'https://github.com/open-telemetry/opentelemetry-specification/blob/v1.64.0/specification/trace/sdk.md',
      }),
    ],
    versions: {
      'OTEL-TRACE-SDK': [
        {
          version: '1.64.0',
          published: '2026-12-18',
          url: 'https://github.com/open-telemetry/opentelemetry-specification/blob/v1.64.0/specification/trace/sdk.md',
          isLatest: true,
        },
        {
          version: '1.63.0',
          published: '2026-11-23',
          url: 'https://github.com/open-telemetry/opentelemetry-specification/blob/v1.63.0/specification/trace/sdk.md',
          isLatest: false,
        },
        {
          version: '1.0.0',
          published: '2021-02-09',
          url: 'https://github.com/open-telemetry/opentelemetry-specification/blob/v1.0.0/specification/trace/sdk.md',
          isLatest: false,
        },
      ],
    },
    texts: {
      'OTEL-COMMON': textOf(
        'OTEL-COMMON',
        [
          section('attribute', 'Attribute', [
            'SDKs MUST truncate string attributes exceeding the configured limit.',
            'Lowercase must prose is ignored under uppercase-only BCP 14.',
          ]),
        ],
        { version: '1.64.0', convention: OTEL_CONVENTION },
      ),
      'OTEL-TRACE-SDK': textOf(
        'OTEL-TRACE-SDK',
        [
          section('sampling', 'Sampling', [
            'The SDK MUST invoke ShouldSample before recording a span.',
          ]),
        ],
        { version: '1.64.0', convention: OTEL_CONVENTION },
      ),
      'OTEL-TRACE-SDK@1.63.0': textOf(
        'OTEL-TRACE-SDK',
        [section('sampling', 'Sampling', ['The SDK SHOULD invoke ShouldSample.'])],
        { version: '1.63.0', isLatest: false, convention: OTEL_CONVENTION },
      ),
      'OTEL-TRACE-SDK@1.0.0': { state: 'no_such_version' },
    },
  },
});

describe('OpenTelemetry tools (structuredContent and content[])', () => {
  it('reads sections and lists uppercase-only BCP 14 requirements on both surfaces', async () => {
    await startTools(lists());

    const got = await call(standardsGetSections, {
      document: 'https://opentelemetry.io/docs/specs/otel/common/#attribute',
    });
    expect(got.s.document).toBe('OTEL-COMMON');
    expect(got.s.sections[0]?.heading).toBe('Attribute');
    expect(got.text).toContain('OTEL-COMMON');
    expect(got.text).toContain('SDKs MUST truncate string attributes');

    const reqs = await call(standardsListRequirements, {
      document: 'OTEL-COMMON',
      contains: 'truncate',
    });
    expect(reqs.s.total).toBe(1);
    expect(reqs.s.statements[0]).toMatchObject({
      basis: 'keyword',
      strength: 'must',
      keywords: ['MUST'],
    });
    expect(reqs.text).toContain('basis: keyword');
    expect(reqs.text).toContain('SDKs MUST truncate string attributes');
    expect(reqs.text).not.toContain('Lowercase must prose');
  });

  it('compares OpenTelemetry versions on both surfaces and rejects missing older files as document_not_found', async () => {
    await startTools(lists());

    const diff = await call(standardsCompareVersions, {
      old: 'OTEL-TRACE-SDK@1.63.0',
      new: 'OpenTelemetry Trace SDK',
    });
    expect(diff.s.relation).toBe('same_document');
    expect(diff.s.old.version).toBe('1.63.0');
    expect(diff.s.new[0]?.version).toBe('1.64.0');
    expect(diff.s.counts.changed).toBe(1);
    expect(diff.s.documents.find(({ version }) => version === '1.63.0')?.currency.is_current).toBe(
      false,
    );
    expect(diff.text).toContain('same_document');
    expect(diff.text).toContain('1.63.0');
    expect(diff.text).toContain('1.64.0');

    const missing = await refusal(standardsCompareVersions, {
      old: 'OTEL-TRACE-SDK@1.0.0',
      new: 'OTEL-TRACE-SDK',
    });
    expect(missing.code).toBe(JsonRpcErrorCode.NotFound);
    expect(missing.reason).toBe('document_not_found');
    expect(missing.message).toContain('1.0.0');
  });

  it('treats the release list as complete in standards_get_documents: no partial-list notice, date lookup via versions, and unknown semver rejected with real versions', async () => {
    await startTools(lists());

    const listedVersions = await call(standardsGetDocuments, {
      references: ['OTEL-TRACE-SDK'],
      include: ['versions'],
    });
    expect(listedVersions.s.references[0]?.outcome).toBe('found');
    expect(listedVersions.s.documents[0]?.versions?.map(({ version }) => version)).toEqual([
      '1.64.0',
      '1.63.0',
      '1.0.0',
    ]);
    expect(listedVersions.notice.some((line) => line.includes('version for every change'))).toBe(
      false,
    );
    expect(listedVersions.text).not.toContain('version for every change');

    const byDate = await call(standardsGetDocuments, {
      references: ['OTEL-TRACE-SDK as of 2026-12-01'],
    });
    expect(byDate.s.references[0]?.outcome).toBe('found');
    expect(byDate.s.documents[0]?.version).toBe('1.63.0');
    expect(byDate.s.documents[0]?.currency.is_current).toBe(false);
    expect(byDate.text).toContain('1.63.0');

    const unknown = await call(standardsGetDocuments, {
      references: ['OTEL-TRACE-SDK@99.99.99'],
    });
    expect(unknown.s.references[0]?.outcome).toBe('not_found');
    expect(unknown.s.references[0]?.candidates?.map(({ id }) => id)).toEqual(['OTEL-TRACE-SDK']);
    expect(unknown.s.references[0]?.guidance).toContain('99.99.99');
    expect(unknown.s.references[0]?.guidance).toContain('1.64.0');
    expect(unknown.s.references[0]?.guidance).toContain('1.63.0');
    expect(unknown.s.references[0]?.guidance).toContain('1.0.0');
    expect(unknown.text).toContain('99.99.99');
    expect(unknown.text).toContain('1.64.0');
  });
});
