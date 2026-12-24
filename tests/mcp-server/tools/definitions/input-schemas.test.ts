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
  it('has the default number of rows, the cap, and no more than the cap', async () => {
    await startTools(plenty());
    await stock('DOC-1');
    const sections = { query: 'teapot', bodies: ['oasis' as const] };
    const documents = { query: 'teapot' };
    const definitions = { term: 'teapot' };
    const sizes = async (limit?: number) => {
      const size = limit === undefined ? {} : { limit };
      const some = await call(standardsSearchSections, { ...sections, ...size });
      const others = await call(standardsSearchDocuments, { ...documents, ...size });
      const terms = await call(standardsFindDefinitions, { ...definitions, ...size });
      const lowered = [some, others, terms].map(({ notice }) =>
        notice.filter((line) => line.startsWith('limit ')),
      );
      return [some.s.results.length, others.s.results.length, terms.s.definitions.length, lowered];
    };

    expect(await sizes()).toEqual([10, 20, 10, [[], [], []]]);
    expect(await sizes(500)).toEqual([500, 500, 500, [[], [], []]]);
    expect(await sizes(1000)).toEqual([
      500,
      1000,
      501,
      [['limit 1000 was lowered to 500, the most one call returns.'], [], []],
    ]);
    expect(await sizes(1001)).toEqual([
      500,
      1000,
      501,
      [
        ['limit 1001 was lowered to 500, the most one call returns.'],
        ['limit 1001 was lowered to 1000, the most one call returns.'],
        ['limit 1001 was lowered to 1000, the most one call returns.'],
      ],
    ]);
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
});
