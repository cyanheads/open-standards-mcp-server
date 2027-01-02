/**
 * @fileoverview The list of what is covered, called as a client calls it: each topic on both surfaces, the counts before and after the publishers' lists were read, and whether its rows are true of the other tools.
 * @module tests/mcp-server/tools/definitions/standards-list-reference.tool
 */

import '../tool-env.js';

import { mkdirSync } from 'node:fs';
import type { CoreServices } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, onTestFinished } from 'vitest';
import { BODIES, BODY_IDS } from '../../../../src/domain/bodies.js';
import type { BodyId } from '../../../../src/domain/model.js';
import { standardsListReference } from '../../../../src/mcp-server/tools/definitions/standards-list-reference.tool.js';
import { createServices, getServices } from '../../../../src/services/services.js';
import type { ListedEntry } from '../../../../src/services/sources/source-adapter.js';
import { GROUPS, LISTINGS } from '../../../helpers/small-catalog.js';
import { type Answer, call, expectPieces, href, refusal } from '../read-back.js';
import { shelf } from '../shelf.js';
import { FOLDER } from '../tool-env.js';
import { type FakeLists, listed, startTools, stock, stopTools } from '../tool-world.js';

type Input = Parameters<typeof call<typeof standardsListReference>>[1];
type Found = Answer<Awaited<ReturnType<typeof call<typeof standardsListReference>>>['s']>;

/** Calls the tool, and finds each row in `content[]` with nothing left out. */
async function look(input: Input): Promise<Found> {
  const answer = await call(standardsListReference, input);
  const { parts, s } = answer;
  const { topic, ...lists } = s;
  // One array, named for the topic.
  expect(Object.keys(lists)).toEqual([topic]);
  expect(parts[0]?.head).toBe(`topic: ${topic}`);
  const items = parts[0]?.items ?? [];

  const rows = (s.bodies ?? s.references ?? s.statuses ?? s.keywords ?? []) as Record<
    string,
    unknown
  >[];
  expect(items).toHaveLength(rows.length);
  for (const [i, { body, name, url, ...fields }] of rows.entries()) {
    const item = items[i] ?? '';
    const start = name === undefined ? `‹${body}›` : `‹${body}› [${name}](${href(String(url))})`;
    expect(item.startsWith(`${start} · `), item).toBe(true);
    const codes = topic === 'references' ? ['example'] : ['status'];
    const pieces = Object.entries(fields).map(([key, value]) =>
      codes.includes(key) ? `${key}: ‹${value}›` : `${key}: ${value}`,
    );
    expectPieces({ head: '', items: [item], fences: [] }, pieces);
  }
  const fences = parts.flatMap((part) => part.fences);
  expect(fences).toEqual(
    (s.licences ?? []).map(({ body, licence, notice, notice_url, url }) => ({
      label: `‹${body}› · licence: [${licence}](${href(url)}) · notice_url: [${href(notice_url)}](${href(notice_url)})`,
      text: notice,
    })),
  );
  return answer;
}

const TOPICS = ['bodies', 'references', 'statuses', 'keywords', 'licences'] as const;

describe('topics', () => {
  it.each(TOPICS)('%s answers before any list was read, and asks nobody', async (topic) => {
    const world = await startTools(shelf());

    const { notice, s } = await look({ topic });

    expect(notice).toEqual([]);
    expect(new Set(s[topic]?.map(({ body }) => body))).toEqual(new Set(BODY_IDS));
    expect(world.asked).toEqual([]);
  });

  it.each(TOPICS)('%s keeps to the publishers that are asked for', async (topic) => {
    await startTools(shelf());
    const { s } = await look({ topic, bodies: 'rfc, MCP' as never });
    expect(new Set(s[topic]?.map(({ body }) => body))).toEqual(new Set(['ietf', 'mcp']));
  });

  it.each<[string, (typeof TOPICS)[number]]>([
    [' Licenses ', 'licences'],
    ['STATUSES', 'statuses'],
  ])('takes %j for %s', async (sent, topic) => {
    await startTools(shelf());
    expect((await look({ topic: sent as never, bodies: '' as never })).s.topic).toBe(topic);
  });

  it('names the topics to a caller who asks for another', async () => {
    await startTools(shelf());
    const { code, message } = await refusal(standardsListReference, { topic: 'errata' as never });
    expect(code).toBe(JsonRpcErrorCode.InvalidParams);
    for (const topic of TOPICS) expect(message).toContain(topic);
  });
});

describe('bodies', () => {
  it('has no count that only a list can give before that was read', async () => {
    await startTools(shelf());
    const { s } = await look({ topic: 'bodies', bodies: ['ietf'] });
    expect(s.bodies).toEqual([
      {
        body: 'ietf',
        name: 'Internet Engineering Task Force',
        indexed: 0,
        unreadable: 0,
        index_state: 'off',
        url: 'https://www.ietf.org/',
      },
    ]);
  });

  it('counts what is listed, indexed, and unreadable, from the oldest list of each', async () => {
    const lists = shelf();
    Object.assign(lists['ietf-draft'] ?? {}, { readAt: '2026-12-24T01:00:00.000Z' });
    Object.assign(lists.w3c ?? {}, { fails: 'error' });
    await startTools(lists);
    await stock('RFC9110', 'RFC2616', 'SAML-CORE-2.0', 'SAML-BINDINGS-2.0');

    const { s } = await look({ topic: 'bodies', bodies: ['oasis', 'w3c', 'ietf'] });

    const rows = s.bodies?.map(({ index_state: _, name: __, url: ___, ...row }) => row);
    expect(rows).toHaveLength(3);
    expect(rows).toEqual(
      expect.arrayContaining([
        {
          body: 'ietf',
          documents: 7,
          indexable: 5,
          indexed: 2,
          unreadable: 0,
          list_read_at: '2026-12-24T01:00:00.000Z',
        },
        {
          body: 'oasis',
          documents: 2,
          indexable: 2,
          indexed: 1,
          unreadable: 1,
          list_read_at: '2026-12-24T12:00:00.000Z',
        },
        { body: 'w3c', indexed: 0, unreadable: 0 },
      ]),
    );
  });

  it('leaves the counts out while one of several lists is missing', async () => {
    const lists = shelf();
    Object.assign(lists['ietf-draft'] ?? {}, { fails: 'error' });
    await startTools(lists);
    await stock('RFC9110');
    const { s } = await look({ topic: 'bodies', bodies: ['ietf'] });
    expect(s.bodies?.[0]).toMatchObject({ indexed: 1 });
    for (const name of ['documents', 'indexable', 'list_read_at']) {
      expect(s.bodies?.[0]).not.toHaveProperty(name);
    }
  });

  it('reports OASIS counts and list_read_at when approvals are read and only deferred oasis-committee is unread', async () => {
    mkdirSync(FOLDER, { recursive: true });
    const READ_AT = '2026-12-24T12:00:00.000Z';
    let failApprovals = false;
    await createServices(
      { config: { mcpServerVersion: '0.2.2', mcpTransportType: 'stdio' } } as Pick<
        CoreServices,
        'config'
      >,
      {
        adapters: [
          {
            parserVersion: 2,
            lists: [
              { id: 'oasis', bodies: ['oasis'], refreshHours: 168 },
              {
                id: 'oasis-committee',
                bodies: ['oasis'],
                needs: ['oasis'],
                refreshHours: 168,
                deferred: true,
              },
            ],
            async loadList(id, _have, io) {
              if (id === 'oasis') {
                if (failApprovals) throw new Error('oasis down');
                return {
                  state: 'loaded',
                  stamp: { readAt: READ_AT },
                  entries: [
                    listed('oasis', 'MQTT-5.0', 'MQTT Version 5.0', { indexable: true }),
                    listed('oasis', 'VIRTIO-1.2', 'VIRTIO 1.2', { indexable: false }),
                  ],
                };
              }
              return await new Promise((_, reject) => {
                io.signal.addEventListener('abort', () => reject(io.signal.reason), { once: true });
              });
            },
          },
        ],
      },
    );
    onTestFinished(stopTools);

    // Before oasis approvals are loaded, OASIS omits documents/indexable/list_read_at.
    failApprovals = true;
    const before = await look({ topic: 'bodies', bodies: ['oasis'] });
    expect(before.s.bodies?.[0]).not.toHaveProperty('documents');
    expect(before.s.bodies?.[0]).not.toHaveProperty('list_read_at');

    // Once oasis approvals are loaded (with oasis-committee still unread/loading), OASIS reports counts and list_read_at.
    failApprovals = false;
    await getServices().catalog.load(
      { gives: 'entries', bodies: ['oasis'] },
      { deadlineAt: Date.now() + 10_000, priority: 'call', signal: new AbortController().signal },
    );
    const after = await look({ topic: 'bodies', bodies: ['oasis'] });
    expect(after.s.bodies?.[0]).toMatchObject({
      body: 'oasis',
      documents: 2,
      indexable: 1,
      indexed: 0,
      unreadable: 0,
      list_read_at: READ_AT,
    });
  });
});

const more = (
  body: BodyId,
  id: string,
  title: string,
  series?: string,
  version?: string,
  isDefault = true,
) =>
  listed(body, id, title, {
    ...(series !== undefined && { series, seriesDefault: isDefault }),
    ...(version !== undefined && { version }),
  });

/** What the examples name and the small catalog of the resolver's tests lacks. */
const MORE: readonly ListedEntry[] = [
  more('ietf', 'RFC768', 'User Datagram Protocol'),
  more('ietf', 'RFC7636', 'Proof Key for Code Exchange by OAuth Public Clients'),
  more('ietf', 'RFC4949', 'Internet Security Glossary, Version 2'),
  more(
    'nist',
    'SP800-22r1',
    'A Statistical Test Suite for Random Number Generators',
    'SP800-22',
    '1',
  ),
  more('nist', 'SP800-45v2', 'Guidelines on Electronic Mail Security', 'SP800-45', '2'),
  more(
    'nist',
    'SP800-27R',
    'Engineering Principles for Information Technology Security (A Baseline for Achieving Security), Revision A',
  ),
  more('nist', 'SP800-160v2r1', 'Developing Cyber-Resilient Systems', 'SP800-160v2', '1'),
  more(
    'ecma',
    'ECMA402-2026',
    'ECMAScript 2026 Internationalization API Specification',
    'ECMA402',
    '13',
  ),
  more('ecma', 'ECMA426-2025', 'Source Map Format Specification', 'ECMA426', '2025'),
  more('openapi', 'OPENAPI-3.1.1', 'OpenAPI Specification v3.1.1', 'OPENAPI', '3.1.1', false),
  more('nist', 'SP800-207', 'Zero Trust Architecture', 'SP800-207'),
  more('nist', 'FIPS197', 'Advanced Encryption Standard (AES)', 'FIPS197'),
  more('nist', 'CSF2.0', 'The NIST Cybersecurity Framework (CSF) 2.0'),
  more('nist', 'AIRMF1.0', 'Artificial Intelligence Risk Management Framework (AI RMF 1.0)'),
  more('openapi', 'ARAZZO-1.0.1', 'Arazzo Specification v1.0.1', 'ARAZZO', '1.0.1'),
  more('openapi', 'OVERLAY-1.0.0', 'Overlay Specification v1.0.0', 'OVERLAY', '1.0.0'),
  more('openapi', 'OPENAPI-2.0', 'OpenAPI Specification v2.0', 'OPENAPI', '2.0', false),
  more('oci', 'OCI-IMAGE-1.1.1', 'OCI Image Format Specification', 'OCI-IMAGE', '1.1.1'),
  more(
    'oci',
    'OCI-DISTRIBUTION-1.1.1',
    'OCI Distribution Specification',
    'OCI-DISTRIBUTION',
    '1.1.1',
  ),
  more('oci', 'OCI-RUNTIME-1.3.0', 'OCI Runtime Specification', 'OCI-RUNTIME', '1.3.0'),
];
const MORE_GROUPS = {
  FYI36: ['RFC4949'],
  OCI: ['OCI-IMAGE-1.1.1', 'OCI-RUNTIME-1.3.0', 'OCI-DISTRIBUTION-1.1.1'],
  'JSONSCHEMA-draft-07': ['JSONSCHEMA-CORE-draft-07'],
};

/** A version as a row can write it: whole, or the first part of one, as `3.1` is of `3.1.10`. */
const hasVersion = (
  { id, published, version = '' }: Pick<ListedEntry, 'id' | 'published' | 'version'>,
  asked: string,
) =>
  [version, published].includes(asked) ||
  version.startsWith(`${asked}.`) ||
  id.endsWith(`-${asked}`);

/** What a row says that its example names, looked up without the server's own reader of citations. */
function meant(resolvesTo: string, entries: readonly ListedEntry[]): string[] {
  const [name = '', ...rest] = resolvesTo.split(', ');
  const version = rest.find((part) => part.startsWith('version '))?.slice('version '.length);
  const members = Object.entries({ ...GROUPS, ...MORE_GROUPS }).find(([id]) => id === name)?.[1];
  if (members) return [...members];
  const is = (value: string | undefined) => value?.toLowerCase() === name.toLowerCase();
  if (entries.some(({ id }) => is(id))) return [name];
  const series = entries.filter((entry) => is(entry.series));
  const [latest] = series
    .filter((entry) => (version === undefined ? entry.seriesDefault : hasVersion(entry, version)))
    .sort((a, b) => (b.version ?? '').localeCompare(a.version ?? '', 'en', { numeric: true }));
  return latest ? [latest.id] : [];
}

describe('references', () => {
  const entries = [
    ...LISTINGS,
    ...MORE.filter(({ id }) => LISTINGS.every((row) => row.id !== id)),
  ].map(
    (row): ListedEntry => ({
      ...(row as ListedEntry),
      aliases: row.aliases ?? [],
      indexable: true,
    }),
  );
  /** One list for each publisher. The groups are the IETF's to give, whoever their members are from. */
  const everything = (): FakeLists =>
    Object.fromEntries(
      BODY_IDS.map((body) => {
        const own = entries.filter((entry) => entry.body === body);
        const ids = new Set(own.map(({ id }) => id));
        const groups = Object.entries({ ...GROUPS, ...MORE_GROUPS })
          .filter(([, members]) => members.every((id) => ids.has(id)))
          .map(([id, members]) => ({ id, members: [...members] }));
        return [body, { bodies: [body], entries: own, groups }];
      }),
    );

  it('have an example each that resolves to what its row says', async () => {
    const lists = everything();
    const older = 'https://www.w3.org/TR/2023/REC-WCAG22-20231005/';
    Object.assign(lists.w3c ?? {}, {
      versions: {
        WCAG22: [
          { version: '2024-12-12', url: 'https://www.w3.org/TR/WCAG22/', isLatest: true },
          { version: '2023-10-05', published: '2023-10-05', url: older, isLatest: false },
        ],
      },
    });
    const draft = 'draft-ietf-httpapi-idempotency-key-header';
    Object.assign(lists.ietf ?? {}, {
      errata: {
        list: [
          {
            id: '7138',
            entryId: 'RFC9110',
            sections: ['12.5.1'],
            status: 'verified',
            url: 'https://www.rfc-editor.org/errata/eid7138',
          },
        ],
      },
      versions: {
        [draft]: [
          {
            version: '07',
            url: `https://www.ietf.org/archive/id/${draft}-07.html`,
            isLatest: true,
          },
        ],
      },
    });
    Object.assign(lists.whatwg ?? {}, {
      versionAt: async (_: unknown, date: string) => ({
        version: 'abc1234',
        published: date,
        url: 'https://url.spec.whatwg.org/commit-snapshots/abc1234/',
        isLatest: false,
      }),
    });
    Object.assign(lists.opentelemetry ?? {}, {
      versions: {
        OTLP: [
          {
            version: '1.12.0',
            published: '2026-12-04',
            url: 'https://github.com/open-telemetry/opentelemetry-proto/blob/v1.12.0/docs/specification.md',
            isLatest: true,
          },
          {
            version: '1.11.1',
            published: '2026-09-29',
            url: 'https://github.com/open-telemetry/opentelemetry-proto/blob/v1.11.1/docs/specification.md',
            isLatest: false,
          },
        ],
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
        ],
      },
    });
    await startTools(lists);
    const { s } = await look({ topic: 'references' });
    const { catalog } = getServices();
    const scope = {
      signal: new AbortController().signal,
      deadlineAt: Date.now() + 60_000,
      priority: 'call' as const,
    };

    const got: Record<string, string[]> = {};
    const said: Record<string, string[]> = {};
    for (const { example, resolves_to } of s.references ?? []) {
      const answer = await catalog.resolve(example, scope);
      got[example] =
        answer.outcome === 'found' ? answer.entries.map(({ id }) => id).sort() : [answer.outcome];
      said[example] = meant(resolves_to, entries).sort();
      const place = answer.outcome === 'found' ? answer.locator?.value : undefined;
      const [, given] =
        /, (?:section|anchor|control|page|success criterion|requirement) (\S+)$/.exec(
          resolves_to,
        ) ?? [];
      expect(place, example).toBe(given);
    }

    expect(Object.keys(got).length).toBeGreaterThan(80);
    // An address and not an id: the first edition of a Recommendation that has had four.
    said['W3C.REC-xml-20081126'] = ['w3c-xml'];
    expect(Object.keys(said).filter((example) => said[example]?.length === 0)).toEqual([]);
    expect(got).toEqual(said);
  });

  it('keep to one publisher, with a date as a version', async () => {
    await startTools({});
    const { s } = await look({ topic: 'references', bodies: ['whatwg'] });
    expect(s.references).toContainEqual({
      body: 'whatwg',
      form: 'Text in force on a day',
      example: 'URL Standard as of 2026-06-01',
      resolves_to: 'whatwg-url, version 2026-06-01',
    });
  });
});

describe('tables', () => {
  it('say of a status whether it counts as current', async () => {
    await startTools({});
    const { s } = await look({ topic: 'statuses' });
    const standing = (body: BodyId, status: string) => {
      const row = s.statuses?.find((each) => each.body === body && each.status === status);
      return row && [row.is_current, row.is_draft];
    };
    expect(standing('ietf', 'Historic')).toEqual([false, false]);
    expect(standing('ietf', 'Proposed Standard')).toEqual([true, false]);
    expect(standing('ietf', 'Active')).toEqual([true, true]);
    expect(standing('ietf', 'Expired')).toEqual([false, true]);
    expect(standing('w3c', 'Working Draft')).toEqual([true, true]);
    expect(standing('nist', 'Withdrawn')).toEqual([false, false]);
    expect(standing('opentelemetry', 'Stable')).toEqual([true, false]);
    expect(standing('opentelemetry', 'Development')).toEqual([true, true]);
    expect(standing('opentelemetry', 'Deprecated')).toEqual([false, false]);
    expect(standing('opentelemetry', 'Not stated')).toEqual([true, false]);
  });

  it('say how each publisher writes its requirements', async () => {
    await startTools({});
    const { s } = await look({ topic: 'keywords' });
    expect(s.keywords?.map(({ body }) => body)).toEqual([...BODY_IDS]);
    const counts = new Map(s.keywords?.map((row) => [row.body, row.lowercase_counts]));
    expect([
      counts.get('ietf'),
      counts.get('oci'),
      counts.get('graphql'),
      counts.get('opentelemetry'),
    ]).toEqual(['varies', 'no', 'yes', 'no']);
  });

  it('give the whole notice of each licence, and the page it is from', async () => {
    await startTools({});
    const { s } = await look({ topic: 'licences' });
    expect(s.licences?.map(({ body }) => body)).toEqual([...BODY_IDS]);
    const w3c = s.licences?.find(({ body }) => body === 'w3c');
    expect(w3c).toMatchObject({
      licence: 'W3C Document License',
      url: 'https://www.w3.org/copyright/document-license/',
      notice_url: 'https://www.w3.org/copyright/document-license-2023/',
    });
    expect(w3c?.notice.startsWith('By using and/or copying this document')).toBe(true);
    expect(w3c?.notice.endsWith('will at all times remain with copyright holders.')).toBe(true);
    expect(w3c?.notice).toHaveLength(BODIES.w3c.notice.length);
  });
});
