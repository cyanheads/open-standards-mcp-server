/**
 * @fileoverview The page sizes of a server that refuses a limit over the cap in place of lowering it.
 * @module tests/mcp-server/tools/wire/limits-refused
 */

import '../no-clamping.js';

import { type AnyToolDefinition, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import { standardsFindDefinitions } from '../../../../src/mcp-server/tools/definitions/standards-find-definitions.tool.js';
import { standardsSearchDocuments } from '../../../../src/mcp-server/tools/definitions/standards-search-documents.tool.js';
import { standardsSearchSections } from '../../../../src/mcp-server/tools/definitions/standards-search-sections.tool.js';
import { call, refusal } from '../read-back.js';
import { shelf } from '../shelf.js';
import { startTools } from '../tool-world.js';

describe.each<[string, AnyToolDefinition, Record<string, string>, number]>([
  ['sections', standardsSearchSections, { query: 'retry' }, 500],
  ['documents', standardsSearchDocuments, { query: 'retry' }, 1000],
  ['definitions', standardsFindDefinitions, { term: 'retry' }, 1000],
])('with clamping off, %s', (_name, tool, input, cap) => {
  it('advertises the cap and takes it', async () => {
    const { properties } = z.toJSONSchema(tool.input, { io: 'input' });
    expect(properties?.limit).toMatchObject({ type: 'integer', maximum: cap });
    await startTools(shelf());
    const { notice } = await call(tool, { ...input, limit: cap });
    expect(notice.filter((line) => line.startsWith('limit'))).toEqual([]);
  });

  it.each([1, 1e20])('refuses one that is over by %d', async (over) => {
    const world = await startTools(shelf());
    const limit = cap + over;
    expect(await refusal(tool, { ...input, limit })).toEqual({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'invalid_input',
      message: `limit ${limit} is over ${cap}, the most one call returns.`,
      hint: 'Correct the argument named in the message and call again. standards_list_reference with topic references shows how to write a citation.',
    });
    expect(world.asked).toEqual([]);
  });
});
