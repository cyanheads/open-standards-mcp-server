/**
 * @fileoverview What the tools tell a client of their arguments, and the page sizes behind that.
 * @module tests/mcp-server/tools/definitions/input-schemas
 */

import '../tool-env.js';

import { type AnyToolDefinition, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import { standardsCompareVersions } from '../../../../src/mcp-server/tools/definitions/standards-compare-versions.tool.js';
import { standardsFindDefinitions } from '../../../../src/mcp-server/tools/definitions/standards-find-definitions.tool.js';
import { standardsGetDocuments } from '../../../../src/mcp-server/tools/definitions/standards-get-documents.tool.js';
import { standardsGetSections } from '../../../../src/mcp-server/tools/definitions/standards-get-sections.tool.js';
import { standardsListReference } from '../../../../src/mcp-server/tools/definitions/standards-list-reference.tool.js';
import { standardsListRequirements } from '../../../../src/mcp-server/tools/definitions/standards-list-requirements.tool.js';
import { standardsSearchDocuments } from '../../../../src/mcp-server/tools/definitions/standards-search-documents.tool.js';
import { standardsSearchSections } from '../../../../src/mcp-server/tools/definitions/standards-search-sections.tool.js';
import { call, refusal } from '../read-back.js';
import { type FakeLists, listed, section, startTools, stock, textOf } from '../tool-world.js';

const ALL: readonly AnyToolDefinition[] = [
  standardsSearchSections,
  standardsSearchDocuments,
  standardsGetDocuments,
  standardsGetSections,
  standardsListRequirements,
  standardsFindDefinitions,
  standardsCompareVersions,
  standardsListReference,
];

type Property = Record<string, unknown>;

const emitted = (tool: AnyToolDefinition) =>
  z.toJSONSchema(tool.input, { io: 'input' }) as Property & {
    properties: Record<string, Property>;
    required?: string[];
  };

describe.each(ALL.map((tool) => [tool.name, tool] as const))('%s', (_name, tool) => {
  it('has a flat list of arguments, each with a type and a description', () => {
    const schema = emitted(tool);
    expect(schema.type).toBe('object');
    for (const key of ['anyOf', 'oneOf', 'allOf', '$defs', 'if'])
      expect(schema).not.toHaveProperty(key);
    const fields = Object.entries(schema.properties);
    expect(fields.length).toBeGreaterThan(1);
    for (const [name, field] of fields) {
      expect(field.type, name).toEqual(expect.any(String));
      expect(String(field.description ?? '').length, name).toBeGreaterThan(10);
      expect(field, name).not.toHaveProperty('maximum');
      if (field.type === 'array') expect(field.items, name).toMatchObject({ type: 'string' });
    }
  });

  it('describes every field of its result', () => {
    const undescribed: string[] = [];
    const walk = (schema: Property, path: string) => {
      const { description, items, properties } = schema;
      if (path !== '' && description === undefined) undescribed.push(path);
      for (const [name, field] of Object.entries((properties ?? {}) as Record<string, Property>)) {
        walk(field, `${path}.${name}`);
      }
      const item = items as Property | undefined;
      if (item?.properties) walk(item, `${path}[]`);
    };
    walk(z.toJSONSchema(tool.output) as Property, '');
    expect(undescribed).toEqual([]);
  });
});

describe('limit', () => {
  it.each([
    [standardsSearchSections, 10, 500],
    [standardsSearchDocuments, 20, 1000],
    [standardsFindDefinitions, 10, 1000],
  ])('of $name says its default and its cap', (tool, standard, cap) => {
    const { properties, required = [] } = emitted(tool);
    expect(properties.limit).toMatchObject({ type: 'integer', minimum: 1, default: standard });
    expect(properties.limit?.description).toContain(
      `${standard} unless given, and ${cap} at most.`,
    );
    expect(required).not.toContain('limit');
  });

  it('of standards_get_documents errata paging says its defaults and cap', () => {
    const { properties, required = [] } = emitted(standardsGetDocuments);
    expect(properties.errata_limit).toMatchObject({ type: 'integer', minimum: 1, default: 25 });
    expect(properties.errata_limit?.description).toContain('25 unless given, and 500 at most.');
    expect(properties.errata_limit).not.toHaveProperty('maximum');
    expect(properties.errata_offset).toEqual({
      type: 'integer',
      minimum: 0,
      default: 0,
      description:
        'How many errata to skip for each document when include has errata. 0 unless given. Pass errata_next_offset from the page before to continue. Ignored unless include has errata.',
    });
    expect(required).not.toContain('errata_limit');
    expect(required).not.toContain('errata_offset');
  });
});

/** More documents than any page holds by default, and one with more sections than any page may hold. */
const plenty = (): FakeLists => ({
  oasis: {
    bodies: ['oasis'],
    entries: Array.from({ length: 1001 }, (_, i) =>
      listed('oasis', `DOC-${i + 1}`, `Teapot ${i + 1}`),
    ),
    texts: {
      'DOC-1': textOf(
        'DOC-1',
        Array.from({ length: 501 }, (_, i) =>
          section(`${i + 1}`, 'Terminology', [
            { kind: 'definition', terms: ['teapot'], text: `teapot\nNumber ${i + 1}.` },
          ]),
        ),
      ),
    },
  },
});

describe('a page', () => {
  const lowered = (asked: number, cap: number) => [
    `limit ${asked} was lowered to ${cap}, the most one call returns.`,
  ];
  it.each<[number | undefined, number[], string[][]]>([
    [undefined, [10, 20, 10], [[], [], []]],
    [500, [500, 500, 500], [[], [], []]],
    [1000, [500, 1000, 501], [lowered(1000, 500), [], []]],
    [1001, [500, 1000, 501], [lowered(1001, 500), lowered(1001, 1000), lowered(1001, 1000)]],
  ])('with limit %s has as many rows as the tool allows', async (limit, rows, said) => {
    await startTools(plenty());
    await stock('DOC-1');
    const size = limit === undefined ? {} : { limit };
    const bodies = ['oasis' as const];
    const some = await call(standardsSearchSections, { query: 'teapot', bodies, ...size });
    const others = await call(standardsSearchDocuments, { query: 'teapot', ...size });
    const terms = await call(standardsFindDefinitions, { term: 'teapot', ...size });
    expect([some.s.results, others.s.results, terms.s.definitions].map((it) => it.length)).toEqual(
      rows,
    );
    expect(
      [some, others, terms].map(({ notice }) => notice.filter((line) => line.startsWith('limit '))),
    ).toEqual(said);
  });

  it.each([0, -3, 1.5, Number.NaN])('cannot have %d rows', async (limit) => {
    const world = await startTools({});
    for (const [tool, input] of [
      [standardsSearchSections, { query: 'x', limit }],
      [standardsSearchDocuments, { query: 'x', limit }],
      [standardsFindDefinitions, { term: 'x', limit }],
    ] as const) {
      const { code, message } = await refusal(tool as AnyToolDefinition, input);
      expect(code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(message).toContain('limit');
    }
    expect(world.asked).toEqual([]);
  });

  it.each([0, -3, 1.5, Number.NaN])('cannot have %d errata per document', async (errata_limit) => {
    const world = await startTools({});
    const { code, message } = await refusal(standardsGetDocuments, {
      references: ['RFC 1'],
      errata_limit,
    });
    expect(code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(message).toContain('errata_limit');
    expect(world.asked).toEqual([]);
  });

  it.each([-1, 1.5, Number.NaN])('cannot skip %d errata', async (errata_offset) => {
    const world = await startTools({});
    const { code, message } = await refusal(standardsGetDocuments, {
      references: ['RFC 1'],
      errata_offset,
    });
    expect(code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(message).toContain('errata_offset');
    expect(world.asked).toEqual([]);
  });
});
