/**
 * @fileoverview The source for OpenTelemetry: list loading within the GitHub API budget, dynamic filtering of redirect stubs and empty README shells, front-section status parsing, uppercase BCP 14 convention propagation, versioned reads, and release notes.
 * @module tests/services/sources/opentelemetry
 */

import { describe, expect, it } from 'vitest';
import { currencyFor } from '../../../src/domain/currency.js';
import type { DocumentVersion, ParsedDocument, ParsedSection } from '../../../src/domain/model.js';
import { parseReference } from '../../../src/domain/reference/parse.js';
import { resolveReference } from '../../../src/domain/reference/resolve.js';
import { extractStatements } from '../../../src/domain/statements.js';
import {
  isRedirectStub,
  opentelemetryAdapter,
  specEntryId,
  statusIn,
} from '../../../src/services/sources/opentelemetry.js';
import { expectCostRatio } from '../../helpers/cpu-cost.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../helpers/fake-hosts.js';
import { fixtureText } from '../../helpers/fixtures.js';
import { catalogEntries, entryIn, listedIn } from '../../helpers/listed-entries.js';
import { json, markdown } from '../../helpers/mcp-repository.js';
import { smallCatalog } from '../../helpers/small-catalog.js';

const SPEC_REPO = 'open-telemetry/opentelemetry-specification';
const PROTO_REPO = 'open-telemetry/opentelemetry-proto';
const SPEC_TAG = 'v1.64.0';
const PROTO_TAG = 'v1.12.0';
const TREE_SHA = '1111111111111111111111111111111111111111';

const releasesUrl = (repo: string, page = 1) =>
  `https://api.github.com/repos/${repo}/releases?per_page=100${page > 1 ? `&page=${page}` : ''}`;
const treeUrl = (tag: string) =>
  `https://api.github.com/repos/${SPEC_REPO}/git/trees/${tag}?recursive=1`;
const raw = (repo: string, ref: string, path: string) =>
  `https://raw.githubusercontent.com/${repo}/${ref}/${path}`;
const blob = (repo: string, ref: string, path: string) =>
  `https://github.com/${repo}/blob/${ref}/${path}`;
const unavailable = (url: string) => ({
  code: -32000,
  data: { reason: 'source_unavailable', url },
});
const NOT_FOUND: FakePage = { ...markdown('404: Not Found'), status: 404 };
const TOO_LARGE = markdown('a'.repeat(2 * 1024 * 1024 + 1));

const specReadme = fixtureText('opentelemetry/specification-readme.md');
const docStatus = fixtureText('opentelemetry/document-status.md');
const traceSdk = fixtureText('opentelemetry/trace-sdk.md');
const traceDataModel = fixtureText('opentelemetry/trace-data-model.md');
const otlpSpec = fixtureText('opentelemetry/otlp-specification.md');

interface ReleaseRecord {
  body: string | null;
  prerelease: boolean;
  published_at: string | null;
  tag_name: string;
}

const makeRelease = (
  tag: string,
  published: string,
  body = `Release notes for ${tag}.`,
  prerelease = false,
): ReleaseRecord => ({
  tag_name: tag,
  published_at: `${published}T12:00:00Z`,
  body,
  prerelease,
});

const SPEC_RELEASES: ReleaseRecord[] = [
  makeRelease('v1.65.0-rc1', '2026-12-20', 'Unmarked RC candidate.'),
  makeRelease('v1.65.0-alpha', '2026-12-19', 'Marked prerelease.', true),
  makeRelease(
    SPEC_TAG,
    '2026-12-18',
    '### Tracing\n\n- Update TracerProvider config. <alice@example.org>\n',
  ),
  makeRelease('v1.63.0', '2026-11-23', '- Clarify sampling rules.\n'),
  makeRelease('v1.0.0', '2021-02-09', '- Initial 1.0 release.\n'),
  makeRelease('0.3', '2020-02-07', '- Early pre-1.0 tag without v prefix.\n'),
];

const PROTO_RELEASES: ReleaseRecord[] = [
  makeRelease(PROTO_TAG, '2026-12-04', '- Add profiles development status.\n'),
  makeRelease('v1.11.1', '2026-09-29', '- Clarify OTLP/HTTP retries.\n'),
  makeRelease('v1.0.0', '2023-07-12', '- OTLP 1.0 stable.\n'),
];

/** Representative specification tree exercising every status variant, redirect stubs, empty READMEs, and duplicate titles. */
const SPEC_FILES: Record<string, string> = {
  'specification/README.md': specReadme,
  'specification/document-status.md': docStatus,
  'specification/trace/sdk.md': traceSdk,
  'specification/trace/data-model.md': traceDataModel,
  'specification/common/README.md': [
    '# Common specification concepts',
    '',
    '**Status**: [Stable](../document-status.md)',
    '',
    '## Attribute',
    '',
    'SDKs MUST truncate string attributes exceeding the configured limit.',
    '',
  ].join('\n'),
  'specification/context/README.md': [
    '# Context',
    '',
    '**Status**: [Stable](../document-status.md).',
    '',
    'Context propagation carries execution-scoped values.',
    '',
  ].join('\n'),
  'specification/context/api-propagators.md': [
    '# Propagators API',
    '',
    '**Status**: [Stable](../document-status.md) except where otherwise specified',
    '',
    'Propagators MUST extract and inject context.',
    '',
  ].join('\n'),
  'specification/trace/exceptions.md': [
    '# Exceptions',
    '',
    '**Status**: [Stable](../document-status.md), Unless otherwise specified.',
    '',
    'Exceptions MAY be recorded as span events.',
    '',
  ].join('\n'),
  'specification/maturity-levels.md': [
    '# Maturity levels',
    '',
    '**Status**: [Stable][]',
    '',
    'Documents move from Development to Stable.',
    '',
  ].join('\n'),
  'specification/metrics/api.md': [
    '# Metrics API',
    '',
    '**Status**: [Mixed](../document-status.md)',
    '',
    'Meters MUST be obtained from a MeterProvider.',
    '',
  ].join('\n'),
  'specification/entities/data-model.md': [
    '# Entity Data Model',
    '',
    '**Status**: [Development](../document-status.md)',
    '',
    'Entities describe subjects of telemetry.',
    '',
  ].join('\n'),
  'specification/profiles/data-format.md': [
    '# Profiles Data Format',
    '',
    '**Status**: [Alpha](../document-status.md)',
    '',
    'Profiles represent sampled execution stacks.',
    '',
  ].join('\n'),
  'specification/compatibility/opencensus.md': [
    '# OpenCensus Compatibility',
    '',
    '**Status**: [Deprecated](../document-status.md)',
    '',
    'Bridge requirements for OpenCensus.',
    '',
  ].join('\n'),
  'specification/configuration/README.md': [
    '# Configuration',
    '',
    'Overview of SDK configuration.',
    '',
    '## Declarative Configuration',
    '',
    '**Status**: [Development](../document-status.md)',
    '',
    'Subsection-level status must stay in its section and not set the document status.',
    '',
  ].join('\n'),
  'specification/configuration/supplementary-guidelines.md': [
    '# Supplementary Guidelines',
    '',
    'Declarative configuration guidance.',
    '',
  ].join('\n'),
  'specification/logs/supplementary-guidelines.md': [
    '# Supplementary Guidelines',
    '',
    'Logging implementation guidance.',
    '',
  ].join('\n'),
  'specification/trace/sdk_exporters/stdout.md': [
    '# Span Exporter - Standard output',
    '',
    '**Status**: [Stable](../../document-status.md)',
    '',
    'Exports spans to stdout.',
    '',
  ].join('\n'),
  'specification/schemas/file_format_v1.0.0.md': [
    '# Schema File Format 1.0.0',
    '',
    '**Status**: [Development](../document-status.md)',
    '',
    'Schema file format version 1.0.0.',
    '',
  ].join('\n'),
  // Hugo redirect stub whose title collides with OTLP — must be skipped dynamically.
  'specification/protocol/otlp.md': [
    '<!--- Hugo front matter used to generate the website version of this page:',
    'linkTitle: Specification',
    'redirect: /docs/specs/otlp/ 301!',
    '--->',
    '',
    '# OpenTelemetry Protocol Specification',
    '',
    'This page has moved to OTLP.',
    '',
  ].join('\n'),
  // Second redirect stub with leading markdownlint comment.
  'specification/common/attribute-naming.md': [
    '<!-- markdownlint-disable-next-line first-line-heading -->',
    '<!--- Hugo front matter:',
    'redirect: /docs/specs/semconv/general/naming/ 301!',
    '--->',
    '',
    '# Attribute Naming',
    '',
    'This page has moved.',
    '',
  ].join('\n'),
  // Zero-block directory-index README shells — must be skipped dynamically.
  'specification/baggage/README.md': [
    '<!--- Hugo front matter:',
    'path_base_for_github_subdir:',
    '  from: tmp/otel/specification/baggage/_index.md',
    '  to: baggage/README.md',
    '--->',
    '',
    '# Baggage',
    '',
  ].join('\n'),
  'specification/trace/sdk_exporters/README.md': [
    '<!--- Hugo front matter:',
    'linkTitle: Exporters',
    '--->',
    '',
    '# Trace Exporters',
    '',
  ].join('\n'),
};

function makeTree(paths: readonly string[]) {
  return json(
    JSON.stringify({
      sha: TREE_SHA,
      truncated: false,
      tree: [
        { path: 'README.md', type: 'blob' },
        { path: 'specification', type: 'tree' },
        { path: 'specification/trace/img/diagram.png', type: 'blob' },
        ...paths.map((path) => ({ path, type: 'blob' })),
      ],
    }),
  );
}

function repositories(
  specFiles: Record<string, string> = SPEC_FILES,
  specTag = SPEC_TAG,
  protoTag = PROTO_TAG,
): Record<string, FakePage> {
  return {
    [releasesUrl(SPEC_REPO)]: json(JSON.stringify(SPEC_RELEASES)),
    [releasesUrl(PROTO_REPO)]: json(JSON.stringify(PROTO_RELEASES)),
    [treeUrl(specTag)]: makeTree(Object.keys(specFiles)),
    ...Object.fromEntries(
      Object.entries(specFiles).map(([path, text]) => [
        raw(SPEC_REPO, specTag, path),
        markdown(text),
      ]),
    ),
    [raw(PROTO_REPO, protoTag, 'docs/specification.md')]: markdown(otlpSpec),
  };
}

function load(changed: Record<string, FakePage> = {}, etag?: string) {
  const { io, requests } = fakeHosts({ ...repositories(), ...changed });
  const have = etag === undefined ? undefined : { etag, readAt: '2026-12-23T00:00:00.000Z' };
  return { list: opentelemetryAdapter.loadList('opentelemetry', have, io), requests };
}

const entriesOf = async (changed?: Record<string, FakePage>) => listedIn(await load(changed).list);

describe('helpers: redirect detection, status parsing, and id normalization', () => {
  it('detects Hugo redirect stubs only in leading HTML comments', () => {
    expect(isRedirectStub(SPEC_FILES['specification/protocol/otlp.md'] ?? '')).toBe(true);
    expect(isRedirectStub(SPEC_FILES['specification/common/attribute-naming.md'] ?? '')).toBe(true);
    expect(isRedirectStub(specReadme)).toBe(false);
    expect(isRedirectStub(otlpSpec)).toBe(false);
    expect(isRedirectStub('# Spec\n\n<!--\nredirect: /elsewhere 301!\n-->\nBody.\n')).toBe(false);
    expect(isRedirectStub('<!-- unclosed comment\nredirect: /elsewhere')).toBe(false);
    expect(isRedirectStub('<!--\nredirect:\ntitle: Real Doc\n-->\n# Real Doc\nBody.\n')).toBe(
      false,
    );
  });

  it('normalizes OpenTelemetry specification paths to collision-free IDs', () => {
    expect(specEntryId('specification/README.md')).toBe('OTEL');
    expect(specEntryId('specification/common/README.md')).toBe('OTEL-COMMON');
    expect(specEntryId('specification/trace/sdk.md')).toBe('OTEL-TRACE-SDK');
    expect(specEntryId('specification/trace/sdk_exporters/stdout.md')).toBe(
      'OTEL-TRACE-SDK-EXPORTERS-STDOUT',
    );
    expect(specEntryId('specification/schemas/file_format_v1.0.0.md')).toBe(
      'OTEL-SCHEMAS-FILE-FORMAT-V1.0.0',
    );
  });

  it('preserves unknown explicit status terms instead of guessing currency', () => {
    const front: ParsedSection = {
      id: 'front',
      heading: 'Experimental Doc',
      level: 1,
      role: 'front',
      informative: false,
      url: 'https://github.com/open-telemetry/opentelemetry-specification/blob/v1.64.0/specification/x.md',
      blocks: [{ kind: 'paragraph', text: 'Status: Feature-freeze, except where noted' }],
    };
    expect(statusIn([front])).toBe('Feature-freeze');
    expect(statusIn([{ ...front, blocks: [{ kind: 'paragraph', text: 'Status:' }] }])).toBe(
      'Not stated',
    );
    expect(statusIn([{ ...front, role: 'body' }])).toBe('Not stated');
  });

  it('runs redirect and status scanning in linear time over large inputs', () => {
    const pad = (size: number) => `<!-- ${'a '.repeat(size / 2)}-->\n# Heading\nBody.`;
    const crlfPad = (size: number) => `<!--\r\n${'line\r\n'.repeat(size / 6)}-->\r\n# Heading\r\n`;
    const statusText = (size: number) => `Status: [${'Stable '.repeat(size / 7)}][ref]`;
    expectCostRatio(
      80,
      () => isRedirectStub(pad(5_000)),
      () => isRedirectStub(pad(320_000)),
    );
    expectCostRatio(
      80,
      () => isRedirectStub(crlfPad(5_000)),
      () => isRedirectStub(crlfPad(320_000)),
    );
    const makeFront = (text: string): ParsedSection[] => [
      {
        id: 'front',
        heading: 'H',
        level: 1,
        role: 'front',
        informative: false,
        url: 'https://example.test/',
        blocks: [{ kind: 'paragraph', text }],
      },
    ];
    expectCostRatio(
      80,
      () => statusIn(makeFront(statusText(5_000))),
      () => statusIn(makeFront(statusText(320_000))),
    );
  });
});

describe('loadList', () => {
  it('uses at most 3 GitHub API calls on cold load and at most 2 with 0 raw fetches when unchanged', async () => {
    const cold = load();
    const loaded = await cold.list;
    expect(loaded.state).toBe('loaded');
    const apiCold = cold.requests.filter(({ url }) => url.startsWith('https://api.github.com/'));
    const rawCold = cold.requests.filter(({ url }) =>
      url.startsWith('https://raw.githubusercontent.com/'),
    );
    expect(apiCold.map(({ url }) => url).sort()).toEqual(
      [releasesUrl(SPEC_REPO), releasesUrl(PROTO_REPO), treeUrl(SPEC_TAG)].sort(),
    );
    expect(rawCold.length).toBe(Object.keys(SPEC_FILES).length + 1);
    expect(cold.requests.some(({ url }) => new URL(url).hostname === 'opentelemetry.io')).toBe(
      false,
    );

    const refresh = load({}, loaded.stamp.etag);
    const unchanged = await refresh.list;
    expect(unchanged).toEqual({
      state: 'unchanged',
      stamp: { ...loaded.stamp, readAt: READ_AT },
    });
    const apiRefresh = refresh.requests.filter(({ url }) =>
      url.startsWith('https://api.github.com/'),
    );
    const rawRefresh = refresh.requests.filter(({ url }) =>
      url.startsWith('https://raw.githubusercontent.com/'),
    );
    expect(apiRefresh.map(({ url }) => url).sort()).toEqual(
      [releasesUrl(SPEC_REPO), releasesUrl(PROTO_REPO)].sort(),
    );
    expect(rawRefresh).toEqual([]);
  });

  it('skips redirect stubs and empty README shells, normalizes IDs and statuses, and leaves zero unknown currencies', async () => {
    const entries = await entriesOf();
    const byId = new Map(entries.map((entry) => [entry.id, entry]));

    // 18 substantive spec docs + OTLP = 19 entries (2 redirect stubs + 2 empty READMEs excluded).
    expect(entries).toHaveLength(19);
    expect(byId.has('OTEL-PROTOCOL-OTLP')).toBe(false);
    expect(byId.has('OTEL-COMMON-ATTRIBUTE-NAMING')).toBe(false);
    expect(byId.has('OTEL-BAGGAGE')).toBe(false);
    expect(byId.has('OTEL-TRACE-SDK-EXPORTERS')).toBe(false);

    // Every status variant normalizes to a known row in statuses.ts.
    expect(byId.get('OTEL')).toMatchObject({
      title: 'OpenTelemetry Specification',
      status: 'Not stated',
      version: '1.64.0',
      published: '2026-12-18',
    });
    expect(byId.get('OTEL-COMMON')).toMatchObject({
      title: 'OpenTelemetry Common specification concepts',
      aliases: ['OpenTelemetry common'],
      status: 'Stable',
      group: 'common',
    });
    expect(byId.get('OTEL-TRACE-SDK')).toMatchObject({
      title: 'OpenTelemetry Tracing SDK',
      aliases: ['OpenTelemetry trace sdk'],
      status: 'Stable',
      group: 'trace',
    });
    expect(byId.get('OTEL-CONTEXT')?.status).toBe('Stable');
    expect(byId.get('OTEL-CONTEXT-API-PROPAGATORS')?.status).toBe('Stable');
    expect(byId.get('OTEL-TRACE-EXCEPTIONS')?.status).toBe('Stable');
    expect(byId.get('OTEL-MATURITY-LEVELS')?.status).toBe('Stable');
    expect(byId.get('OTEL-TRACE-DATA-MODEL')?.status).toBe('Release Candidate');
    expect(byId.get('OTEL-METRICS-API')?.status).toBe('Mixed');
    expect(byId.get('OTEL-ENTITIES-DATA-MODEL')?.status).toBe('Development');
    expect(byId.get('OTEL-PROFILES-DATA-FORMAT')?.status).toBe('Alpha');
    expect(byId.get('OTEL-COMPATIBILITY-OPENCENSUS')?.status).toBe('Deprecated');
    // Subsection-only status in configuration/README.md must NOT leak to document status.
    expect(byId.get('OTEL-CONFIGURATION')?.status).toBe('Not stated');
    // Duplicate "Supplementary Guidelines" titles disambiguated by folder.
    expect(byId.get('OTEL-CONFIGURATION-SUPPLEMENTARY-GUIDELINES')?.title).toBe(
      'OpenTelemetry Configuration Supplementary Guidelines',
    );
    expect(byId.get('OTEL-LOGS-SUPPLEMENTARY-GUIDELINES')?.title).toBe(
      'OpenTelemetry Logs Supplementary Guidelines',
    );
    expect(byId.get('OTEL-TRACE-SDK-EXPORTERS-STDOUT')?.status).toBe('Stable');
    expect(byId.get('OTEL-SCHEMAS-FILE-FORMAT-V1.0.0')?.status).toBe('Development');
    expect(byId.get('OTLP')).toMatchObject({
      title: 'OpenTelemetry Protocol Specification',
      status: 'Not stated',
      version: '1.12.0',
      published: '2026-12-04',
      url: blob(PROTO_REPO, PROTO_TAG, 'docs/specification.md'),
      textUrl: raw(PROTO_REPO, PROTO_TAG, 'docs/specification.md'),
    });

    // Zero entries with unknown isCurrent across the whole catalog.
    const catalog = [...catalogEntries(entries).values()];
    expect(catalog.filter(({ currency }) => currency.isCurrent === undefined)).toEqual([]);
    expect(
      catalog.find(({ id }) => id === 'OTEL-COMPATIBILITY-OPENCENSUS')?.currency,
    ).toMatchObject({ isCurrent: false, isDraft: false });
    expect(catalog.find(({ id }) => id === 'OTEL-ENTITIES-DATA-MODEL')?.currency).toMatchObject({
      isCurrent: true,
      isDraft: true,
    });
    expect(catalog.find(({ id }) => id === 'OTEL-TRACE-DATA-MODEL')?.currency).toMatchObject({
      isCurrent: true,
      isDraft: false,
    });
    expect(catalog.find(({ id }) => id === 'OTLP')?.currency).toMatchObject({
      isCurrent: true,
      isDraft: false,
    });
  });

  it('preserves an unknown explicit front-section status as unknown currency', async () => {
    const entries = await entriesOf({
      [raw(SPEC_REPO, SPEC_TAG, 'specification/entities/data-model.md')]: markdown(
        '# Entity Data Model\n\n**Status**: [Feature-freeze](../document-status.md)\n\nBody.\n',
      ),
    });
    const entry = entryIn(catalogEntries(entries), 'OTEL-ENTITIES-DATA-MODEL');
    expect(entry.currency.status).toBe('Feature-freeze');
    expect(entry.currency.isCurrent).toBeUndefined();
    expect(entry.currency.isDraft).toBeUndefined();
  });

  it('resolves natural names, short names, IDs, and URLs against the loaded entries', async () => {
    const catalog = smallCatalog(await entriesOf());
    const ids = (ref: string) => {
      const citation = parseReference(ref);
      if (!citation) throw new Error(`Not a citation: ${ref}`);
      const resolved = resolveReference(citation, catalog);
      if (resolved.outcome !== 'found') throw new Error(`${ref} → ${resolved.outcome}`);
      return { ids: resolved.entries.map(({ id }) => id), locator: resolved.locator };
    };
    expect(ids('OpenTelemetry Specification')).toEqual({ ids: ['OTEL'], locator: undefined });
    expect(ids('OpenTelemetry Trace SDK')).toEqual({ ids: ['OTEL-TRACE-SDK'], locator: undefined });
    expect(ids('OTel Trace SDK')).toEqual({ ids: ['OTEL-TRACE-SDK'], locator: undefined });
    expect(ids('OTel Metrics API')).toEqual({ ids: ['OTEL-METRICS-API'], locator: undefined });
    expect(ids('OTLP')).toEqual({ ids: ['OTLP'], locator: undefined });
    expect(ids('OpenTelemetry Protocol Specification')).toEqual({
      ids: ['OTLP'],
      locator: undefined,
    });
    expect(ids('https://opentelemetry.io/docs/specs/otel/trace/sdk/#sampling')).toEqual({
      ids: ['OTEL-TRACE-SDK'],
      locator: { kind: 'anchor', value: 'sampling' },
    });
    expect(ids('https://opentelemetry.io/docs/specs/otlp/#otlpgrpc')).toEqual({
      ids: ['OTLP'],
      locator: { kind: 'anchor', value: 'otlpgrpc' },
    });
  });

  it('fails loudly on missing releases, missing specification/README.md, or too few documents', async () => {
    await expect(entriesOf({ [releasesUrl(SPEC_REPO)]: json('[]') })).rejects.toMatchObject(
      unavailable(`https://github.com/${SPEC_REPO}/releases`),
    );
    await expect(entriesOf({ [releasesUrl(PROTO_REPO)]: json('[]') })).rejects.toMatchObject(
      unavailable(`https://github.com/${PROTO_REPO}/releases`),
    );
    await expect(
      entriesOf({ [treeUrl(SPEC_TAG)]: makeTree(['specification/trace/sdk.md']) }),
    ).rejects.toMatchObject(
      unavailable(`https://github.com/${SPEC_REPO}/tree/${SPEC_TAG}/specification`),
    );

    // 9 substantive docs is below the floor of 10; 10 passes.
    const keepNine = Object.fromEntries(Object.entries(SPEC_FILES).slice(0, 9));
    const ninePages = repositories(keepNine);
    await expect(
      opentelemetryAdapter.loadList('opentelemetry', undefined, fakeHosts(ninePages).io),
    ).rejects.toMatchObject(
      unavailable(`https://github.com/${SPEC_REPO}/tree/${SPEC_TAG}/specification`),
    );
    const keepTen = Object.fromEntries(Object.entries(SPEC_FILES).slice(0, 10));
    const tenPages = repositories(keepTen);
    const loadedTen = await opentelemetryAdapter.loadList(
      'opentelemetry',
      undefined,
      fakeHosts(tenPages).io,
    );
    expect(loadedTen.state).toBe('loaded');
  });

  it('propagates caller cancellation and upstream failures', async () => {
    const gone = new Error('Caller left.');
    const { io } = fakeHosts(repositories(), AbortSignal.abort(gone));
    await expect(opentelemetryAdapter.loadList('opentelemetry', undefined, io)).rejects.toBe(gone);

    const url = raw(SPEC_REPO, SPEC_TAG, 'specification/trace/sdk.md');
    await expect(entriesOf({ [url]: { fails: unreachable(url) } })).rejects.toMatchObject(
      unavailable(url),
    );
  });

  it('aborts and settles sibling raw fetches before rejecting when a worker fails in loadList', async () => {
    const pages = repositories();
    const firstFour = Object.keys(SPEC_FILES).toSorted().slice(0, 4);
    const failPath = firstFour[1] ?? '';
    const siblingPaths = new Set(firstFour.filter((path) => path !== failPath));
    const failUrl = raw(SPEC_REPO, SPEC_TAG, failPath);
    let abortedSiblings = 0;
    let settledSiblings = 0;
    const base = fakeHosts(pages).io;
    const io: typeof base = {
      ...base,
      http: {
        ...base.http,
        text: async (request, scope) => {
          if (request.url === failUrl) throw unreachable(request.url);
          if ([...siblingPaths].some((path) => request.url === raw(SPEC_REPO, SPEC_TAG, path))) {
            return await new Promise((_, reject) => {
              const onAbort = () => {
                abortedSiblings += 1;
                settledSiblings += 1;
                reject(scope.signal.reason ?? new Error('aborted'));
              };
              if (scope.signal.aborted) onAbort();
              else scope.signal.addEventListener('abort', onAbort, { once: true });
            });
          }
          return await base.http.text(request, scope);
        },
      },
    };
    await expect(
      opentelemetryAdapter.loadList('opentelemetry', undefined, io),
    ).rejects.toMatchObject(unavailable(failUrl));
    expect(abortedSiblings).toBeGreaterThanOrEqual(1);
    expect(settledSiblings).toBe(abortedSiblings);
  });

  it('declares its list metadata', () => {
    expect(opentelemetryAdapter.lists).toEqual([
      { id: 'opentelemetry', bodies: ['opentelemetry'], refreshHours: 24 },
    ]);
  });
});

describe('read', () => {
  const entryMap = async () => catalogEntries(await entriesOf());

  it('applies specification/README.md BCP 14 uppercase convention to spec docs and preserves section-level status lines', async () => {
    const entry = entryIn(await entryMap(), 'OTEL-TRACE-SDK');
    const { io, requests } = fakeHosts(repositories());
    const result = await opentelemetryAdapter.read?.({ entry }, io);
    if (result?.state !== 'read') throw new Error(`Expected read, got ${result?.state}`);
    const { document } = result;
    expect(document.entryId).toBe('OTEL-TRACE-SDK');
    expect(document.version).toBe('1.64.0');
    expect(document.isLatest).toBe(true);
    expect(document.convention).toEqual({
      caseRule: 'upper',
      quote:
        'The keywords "MUST", "MUST NOT", "REQUIRED", "SHOULD", "SHOULD NOT", "RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in the specification are to be interpreted as described in BCP 14 [RFC2119] [RFC8174] when, and only when, they appear in all capitals, as shown here.',
      url: `${blob(SPEC_REPO, SPEC_TAG, 'specification/README.md')}#notation-conventions-and-compliance`,
    });
    // Section-level status lines remain intact in their section text.
    const creation = document.sections.find(({ id }) => id === 'tracer-creation');
    expect(creation?.blocks.some(({ text }) => text.startsWith('Status: Development'))).toBe(true);
    // Uppercase-only convention means basis: 'keyword' and only uppercase keywords match (lowercase "should be used" in the MUST sentence is ignored).
    const extracted = extractStatements(document);
    expect(extracted.statements.length).toBeGreaterThan(5);
    expect(extracted.statements.every(({ basis }) => basis === 'keyword')).toBe(true);
    expect(
      extracted.statements.every(({ keywords }) => keywords.every((k) => k === k.toUpperCase())),
    ).toBe(true);
    const shouldBeUsed = extracted.statements.find(({ text }) => text.includes('should be used'));
    expect(shouldBeUsed?.keywords).toEqual(['MUST']);
    expect(requests.map(({ url }) => url)).toEqual([
      raw(SPEC_REPO, SPEC_TAG, 'specification/trace/sdk.md'),
      raw(SPEC_REPO, SPEC_TAG, 'specification/README.md'),
    ]);
  });

  it('reads OTEL root in a single raw fetch without re-fetching README for convention, even when convention is absent', async () => {
    const entry = entryIn(await entryMap(), 'OTEL');
    const { io, requests } = fakeHosts(repositories());
    const result = await opentelemetryAdapter.read?.({ entry }, io);
    if (result?.state !== 'read') throw new Error(`Expected read, got ${result?.state}`);
    expect(result.document.convention?.caseRule).toBe('upper');
    expect(requests).toEqual([{ url: raw(SPEC_REPO, SPEC_TAG, 'specification/README.md') }]);

    const noConvention = fakeHosts({
      [raw(SPEC_REPO, '0.3', 'specification/README.md')]: markdown(
        '# OpenTelemetry Specification\n\nEarly draft without a convention section.\n',
      ),
    });
    const early = await opentelemetryAdapter.read?.(
      {
        entry,
        version: {
          version: '0.3',
          isLatest: false,
          url: blob(SPEC_REPO, '0.3', 'specification/README.md'),
          textUrl: raw(SPEC_REPO, '0.3', 'specification/README.md'),
        },
      },
      noConvention.io,
    );
    expect(early).toMatchObject({ state: 'read', document: { version: '0.3' } });
    expect(noConvention.requests).toEqual([
      { url: raw(SPEC_REPO, '0.3', 'specification/README.md') },
    ]);
  });

  it('propagates non-404 secondary README errors rather than silently caching without BCP 14 convention', async () => {
    const entry = entryIn(await entryMap(), 'OTEL-TRACE-SDK');
    const readmeUrl = raw(SPEC_REPO, SPEC_TAG, 'specification/README.md');
    const { io } = fakeHosts({
      ...repositories(),
      [readmeUrl]: { fails: unreachable(readmeUrl) },
    });
    await expect(opentelemetryAdapter.read?.({ entry }, io)).rejects.toMatchObject(
      unavailable(readmeUrl),
    );
  });

  it('applies specification/README.md uppercase BCP 14 convention to OTLP so lowercase prose is skipped', async () => {
    const entry = entryIn(await entryMap(), 'OTLP');
    const { io } = fakeHosts({
      ...repositories(),
      [raw(SPEC_REPO, 'main', 'specification/README.md')]: markdown(specReadme),
    });
    const result = await opentelemetryAdapter.read?.({ entry }, io);
    if (result?.state !== 'read') throw new Error(`Expected read, got ${result?.state}`);
    expect(result.document.convention?.caseRule).toBe('upper');
    expect(result.document.convention?.url).toBe(
      `${blob(SPEC_REPO, 'main', 'specification/README.md')}#notation-conventions-and-compliance`,
    );
    const extracted = extractStatements(result.document);
    expect(extracted.statements.length).toBeGreaterThan(5);
    expect(extracted.statements.every(({ basis }) => basis === 'keyword')).toBe(true);
    // Lowercase "must be done" and "is recommended" in OTLP/gRPC Concurrent Requests are excluded.
    expect(extracted.statements.some(({ text }) => text.includes('must be done'))).toBe(false);
    expect(extracted.statements.some(({ text }) => text.includes('is recommended when'))).toBe(
      false,
    );
  });

  it('returns unchanged without network requests when have is given for the listed release tag', async () => {
    const entry = entryIn(await entryMap(), 'OTEL-TRACE-SDK');
    const { io, requests } = fakeHosts({});
    const result = await opentelemetryAdapter.read?.(
      { entry, have: { etag: '"abc"', readAt: READ_AT } },
      io,
    );
    expect(result).toEqual({ state: 'unchanged' });
    expect(requests).toEqual([]);
  });

  it('reads older release tags (including tags without leading v) and marks older currency non-current', async () => {
    const entry = entryIn(await entryMap(), 'OTEL-TRACE-SDK');
    const older: DocumentVersion = {
      version: '1.63.0',
      published: '2026-11-23',
      isLatest: false,
      url: blob(SPEC_REPO, 'v1.63.0', 'specification/trace/sdk.md'),
      textUrl: raw(SPEC_REPO, 'v1.63.0', 'specification/trace/sdk.md'),
    };
    const pages: Record<string, FakePage> = {
      [raw(SPEC_REPO, 'v1.63.0', 'specification/trace/sdk.md')]: markdown(traceSdk),
      [raw(SPEC_REPO, 'v1.63.0', 'specification/README.md')]: markdown(specReadme),
      [raw(SPEC_REPO, 'v0.3', 'specification/trace/sdk.md')]: NOT_FOUND,
      [raw(SPEC_REPO, '0.3', 'specification/trace/sdk.md')]: markdown(traceSdk),
      [raw(SPEC_REPO, '0.3', 'specification/README.md')]: NOT_FOUND,
    };
    const { io } = fakeHosts(pages);
    const result = await opentelemetryAdapter.read?.({ entry, version: older }, io);
    if (result?.state !== 'read') throw new Error(`Expected read, got ${result?.state}`);
    expect(result.document.version).toBe('1.63.0');
    expect(result.document.isLatest).toBe(false);
    expect(result.document.convention?.url).toBe(
      `${blob(SPEC_REPO, 'v1.63.0', 'specification/README.md')}#notation-conventions-and-compliance`,
    );
    expect(currencyFor(entry, older)).toMatchObject({
      isCurrent: false,
      status: 'Stable',
      newerInSeries: [expect.objectContaining({ document: 'OTEL-TRACE-SDK', inForce: true })],
    });

    // Unlisted early tag `0.3` without `v` prefix falls back from `v0.3` to `0.3`.
    const early = await opentelemetryAdapter.read?.(
      { entry, version: { version: '0.3', isLatest: false, url: entry.url } },
      io,
    );
    expect(early).toMatchObject({
      state: 'read',
      document: { version: '0.3', isLatest: false },
    });
  });

  it('returns no_such_version when a file is absent at an older tag, and handles unreadable boundaries', async () => {
    const entry = entryIn(await entryMap(), 'OTEL-PROFILES-DATA-FORMAT');
    const missingAtOld: DocumentVersion = {
      version: '1.0.0',
      published: '2021-02-09',
      isLatest: false,
      url: blob(SPEC_REPO, 'v1.0.0', 'specification/profiles/data-format.md'),
      textUrl: raw(SPEC_REPO, 'v1.0.0', 'specification/profiles/data-format.md'),
    };
    const { io, requests } = fakeHosts({
      [raw(SPEC_REPO, 'v1.0.0', 'specification/profiles/data-format.md')]: NOT_FOUND,
    });
    expect(await opentelemetryAdapter.read?.({ entry, version: missingAtOld }, io)).toEqual({
      state: 'no_such_version',
    });
    // Does not fetch README when target file 404s.
    expect(requests).toEqual([
      { url: raw(SPEC_REPO, 'v1.0.0', 'specification/profiles/data-format.md') },
    ]);

    // Invalid version format rejected with 0 requests.
    const empty = fakeHosts({});
    expect(
      await opentelemetryAdapter.read?.(
        { entry, version: { version: 'not-a-version', isLatest: false, url: entry.url } },
        empty.io,
      ),
    ).toEqual({ state: 'no_such_version' });
    expect(empty.requests).toEqual([]);

    // Listed 404 -> broken_link; oversized -> too_large; missing textUrl -> no_text.
    expect(
      await opentelemetryAdapter.read?.(
        { entry },
        fakeHosts({
          [raw(SPEC_REPO, SPEC_TAG, 'specification/profiles/data-format.md')]: NOT_FOUND,
        }).io,
      ),
    ).toEqual({ state: 'unreadable', why: 'broken_link' });
    expect(
      await opentelemetryAdapter.read?.(
        { entry },
        fakeHosts({
          [raw(SPEC_REPO, SPEC_TAG, 'specification/profiles/data-format.md')]: TOO_LARGE,
        }).io,
      ),
    ).toEqual({ state: 'unreadable', why: 'too_large' });
    const { textUrl: _, ...noText } = entry;
    expect(await opentelemetryAdapter.read?.({ entry: noText }, empty.io)).toEqual({
      state: 'unreadable',
      why: 'no_text',
    });
  });
});

describe('versions and statedChanges', () => {
  const entryOf = async (id: string) => entryIn(catalogEntries(await entriesOf()), id);

  it('lists all release tags highest version first and omits versionAt so CatalogService treats the list as complete', async () => {
    const entry = await entryOf('OTEL-TRACE-SDK');
    const { io, requests } = fakeHosts(repositories());
    expect(opentelemetryAdapter.versionAt).toBeUndefined();
    const listed = await opentelemetryAdapter.versions?.(entry, io);
    expect(
      listed?.map(({ isLatest, published, version }) => [version, published, isLatest]),
    ).toEqual([
      ['1.64.0', '2026-12-18', true],
      ['1.63.0', '2026-11-23', false],
      ['1.0.0', '2021-02-09', false],
      ['0.3', '2020-02-07', false],
    ]);
    expect(requests).toEqual([{ url: releasesUrl(SPEC_REPO) }]);
  });

  it('paginates releases on demand up to the cap when page 1 has 100 items, and never in loadList', async () => {
    const entry = await entryOf('OTEL-TRACE-SDK');
    const page1 = Array.from({ length: 100 }, (_, i) =>
      makeRelease(`v1.${200 - i}.0`, `2026-01-${String((i % 28) + 1).padStart(2, '0')}`),
    );
    const page2 = [makeRelease('v1.0.0', '2021-02-09')];
    const pages = {
      [releasesUrl(SPEC_REPO, 1)]: json(JSON.stringify(page1)),
      [releasesUrl(SPEC_REPO, 2)]: json(JSON.stringify(page2)),
    };
    const { io, requests } = fakeHosts(pages);
    const all = await opentelemetryAdapter.versions?.(entry, io);
    expect(all).toHaveLength(101);
    expect(all?.at(-1)?.version).toBe('1.0.0');
    expect(requests.map(({ url }) => url)).toEqual([
      releasesUrl(SPEC_REPO, 1),
      releasesUrl(SPEC_REPO, 2),
    ]);

    // Early stop in statedChanges avoids page 2 when page 1 already contains older.version.
    const early = fakeHosts(pages);
    const changes = await opentelemetryAdapter.statedChanges?.(
      { entryId: 'OTEL-TRACE-SDK', version: '1.199.0' } as ParsedDocument,
      { entryId: 'OTEL-TRACE-SDK', version: '1.200.0' } as ParsedDocument,
      early.io,
    );
    expect(changes?.changes.map(({ title }) => title)).toEqual(['v1.200.0']);
    expect(early.requests).toEqual([{ url: releasesUrl(SPEC_REPO, 1) }]);
  });

  it('returns GitHub release notes oldest first in statedChanges and skips non-increasing pairs', async () => {
    const doc = (entryId: string, version: string) => ({ entryId, version }) as ParsedDocument;
    const { io, requests } = fakeHosts(repositories());

    const specChanges = await opentelemetryAdapter.statedChanges?.(
      doc('OTEL-TRACE-SDK', '1.0.0'),
      doc('OTEL-TRACE-SDK', '1.64.0'),
      io,
    );
    expect(specChanges).toEqual({
      more: `https://github.com/${SPEC_REPO}/releases`,
      changes: [
        {
          title: 'v1.63.0',
          url: `https://github.com/${SPEC_REPO}/releases/tag/v1.63.0`,
          text: '- Clarify sampling rules.',
        },
        {
          title: 'v1.64.0',
          url: `https://github.com/${SPEC_REPO}/releases/tag/v1.64.0`,
          text: 'Tracing\n\n- Update TracerProvider config.',
        },
      ],
    });

    const protoChanges = await opentelemetryAdapter.statedChanges?.(
      doc('OTLP', '1.11.1'),
      doc('OTLP', '1.12.0'),
      io,
    );
    expect(protoChanges?.changes.map(({ title }) => title)).toEqual(['v1.12.0']);
    expect(protoChanges?.more).toBe(`https://github.com/${PROTO_REPO}/releases`);
    expect(requests.map(({ url }) => url)).toEqual([
      releasesUrl(SPEC_REPO),
      releasesUrl(PROTO_REPO),
    ]);

    const none = fakeHosts({});
    expect(
      await opentelemetryAdapter.statedChanges?.(
        doc('OTEL-TRACE-SDK', '1.64.0'),
        doc('OTEL-TRACE-SDK', '1.63.0'),
        none.io,
      ),
    ).toEqual({ changes: [] });
    expect(
      await opentelemetryAdapter.statedChanges?.(
        doc('OTEL-TRACE-SDK', '1.63.0'),
        doc('OTLP', '1.12.0'),
        none.io,
      ),
    ).toEqual({ changes: [] });
    expect(none.requests).toEqual([]);
  });
});
