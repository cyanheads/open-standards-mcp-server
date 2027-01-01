/**
 * @fileoverview End-to-end tool coverage for OpenTelemetry on both structuredContent and content[] surfaces: listing requirements under uppercase BCP 14, comparing versions, and returning document_not_found on missing older versions.
 * @module tests/mcp-server/tools/definitions/opentelemetry.tool
 */

import '../tool-env.js';

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, vi } from 'vitest';
import type { KeywordConvention } from '../../../../src/domain/model.js';
import { standardsCompareVersions } from '../../../../src/mcp-server/tools/definitions/standards-compare-versions.tool.js';
import { standardsGetDocuments } from '../../../../src/mcp-server/tools/definitions/standards-get-documents.tool.js';
import { standardsGetSections } from '../../../../src/mcp-server/tools/definitions/standards-get-sections.tool.js';
import { standardsListRequirements } from '../../../../src/mcp-server/tools/definitions/standards-list-requirements.tool.js';
import { opentelemetryAdapter } from '../../../../src/services/sources/opentelemetry.js';
import { fakeHosts } from '../../../helpers/fake-hosts.js';
import { fixtureText } from '../../../helpers/fixtures.js';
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
        { version: '1.63.0', isLatest: false, convention: OTEL_CONVENTION, status: 'Development' },
      ),
      'OTEL-TRACE-SDK@1.0.0': { state: 'no_such_version' },
    },
  },
});

describe('OpenTelemetry tools (structuredContent and content[])', () => {
  it('returns the attribute table and credits the core keyword rule on both surfaces', async () => {
    const id = 'SEMCONV-HTTP-HTTP-SPANS';
    const textUrl =
      'https://raw.githubusercontent.com/open-telemetry/semantic-conventions/v1.46.0/docs/http/http-spans.md';
    const root =
      'https://raw.githubusercontent.com/open-telemetry/opentelemetry-specification/main/specification/README.md';
    const { http } = fakeHosts({
      [textUrl]: { body: fixtureText('opentelemetry/http-spans.md') },
      [root]: { body: fixtureText('opentelemetry/specification-readme.md') },
    }).io;
    await startTools({
      'opentelemetry-semconv': {
        bodies: ['opentelemetry'],
        entries: [
          listed('opentelemetry', id, 'Semantic conventions for HTTP spans', {
            version: '1.46.0',
            status: 'Stable',
            textUrl,
          }),
        ],
        texts: {
          [id]: (request, io) => {
            if (!opentelemetryAdapter.read) throw new Error('No reader.');
            return opentelemetryAdapter.read(request, { ...io, http });
          },
        },
      },
    });
    const row = 'http.request.method\tStable\tRequired';
    const got = await call(standardsGetSections, {
      document: 'https://opentelemetry.io/docs/specs/semconv/http/http-spans/#http-server-span',
    });
    expect(got.s.sections[0]?.blocks.some((block) => block.text.includes(row))).toBe(true);
    expect(got.text).toContain(row);
    const reqs = await call(standardsListRequirements, { document: id });
    expect(reqs.s.statements.map((s) => s.keywords)).toEqual([['MUST']]);
    expect(reqs.s.convention?.url).toContain('/opentelemetry-specification/blob/main/');
    expect(reqs.text).toContain('/opentelemetry-specification/blob/main/');
  });

  it('keeps the conventions separate from core on failure and during a cold wait', async () => {
    const world = await startTools(
      {
        opentelemetry: {
          bodies: ['opentelemetry'],
          ids: /^OTEL/,
          entries: [
            listed(
              'opentelemetry',
              'OTEL-SEMANTIC-CONVENTIONS',
              'OpenTelemetry Semantic Conventions',
              { status: 'Mixed' },
            ),
          ],
        },
        'opentelemetry-semconv': { bodies: ['opentelemetry'], ids: /^SEMCONV/, fails: 'hang' },
      },
      { isTimeHeld: true },
    );
    const pending = world.until('list opentelemetry-semconv');
    const get = call(standardsGetDocuments, {
      references: ['OTEL-SEMANTIC-CONVENTIONS', 'OpenTelemetry Semantic Conventions 1.30.0'],
    });
    await pending;
    await vi.advanceTimersByTimeAsync(16_000);
    const got = await get;
    expect(got.s.references.map((r) => r.outcome)).toEqual(['found', 'unavailable']);
    expect(got.s.references[1]?.guidance).toContain(
      'Semantic Conventions list is still being read',
    );
    expect(got.text).toContain('Semantic Conventions list is still being read');
  });
  it('reports only the status of the version actually read and retains it for metadata lookups', async () => {
    const world = await startTools(lists());
    const document = 'OTEL-TRACE-SDK@1.63.0';
    const metadata = () => call(standardsGetDocuments, { references: [document] });
    const before = await metadata();
    expect(before.s.documents[0]?.currency).toMatchObject({ status: 'Unknown', is_current: false });
    expect(before.s.documents[0]?.currency).not.toHaveProperty('is_draft');
    expect(before.text).toContain('status: Unknown');
    expect(before.text).toContain(
      'Use standards_get_sections to check whether this release has the file.',
    );
    expect(world.asked.filter((x) => x.startsWith('read '))).toEqual([]);
    const opened = await call(standardsGetSections, { document });
    const stored = await metadata();
    const reqs = await call(standardsListRequirements, { document });
    for (const result of [opened, stored, reqs]) {
      expect(result.s.documents[0]?.currency).toMatchObject({
        is_current: false,
        status: 'Development',
        is_draft: true,
        newer_in_series: [{ version: '1.64.0', in_force: true }],
      });
      expect(result.text).toContain('status: Development');
      expect(result.text).toContain('is_draft: true');
    }
    expect(world.asked.filter((x) => x === `read ${document}`)).toHaveLength(1);
  });

  it('distinguishes a missing release file from an older file awaiting its first read', async () => {
    await startTools(lists());
    const document = 'OTEL-TRACE-SDK@1.0.0';
    const sections = await call(standardsGetSections, { document });
    const requirements = await call(standardsListRequirements, { document });
    const citation = await call(standardsGetDocuments, {
      references: [document],
      include: ['outline'],
    });
    for (const got of [sections, requirements, citation]) {
      expect(got.s.documents[0]).toMatchObject({
        text: 'link_only',
        currency: { status: 'Unknown' },
      });
      for (const body of [got.notice.join('\n'), got.text]) {
        expect(body).toContain('The file for OTEL-TRACE-SDK@1.0.0 was not found at this path.');
        expect(body).not.toContain('standards_get_sections');
      }
    }
    const metadata = await call(standardsGetDocuments, { references: [document] });
    expect(metadata.s.documents[0]?.currency.status).toBe('Unknown');
    expect(metadata.text).toContain(
      'Use standards_get_sections to check whether this release has the file.',
    );
  });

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
    expect(diff.s.documents.find(({ version }) => version === '1.63.0')?.currency).toMatchObject({
      is_draft: true,
      status: 'Development',
    });
    expect(diff.text).toContain('status: Development');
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
