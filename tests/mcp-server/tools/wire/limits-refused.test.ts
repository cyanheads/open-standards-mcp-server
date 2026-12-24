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

describe.each<[string, AnyToolDefinition, Record<string, string>, number, string]>([
  [
    'sections',
    standardsSearchSections,
    { query: 'retry' },
    500,
    'query needs a word with a letter or a digit in it.',
  ],
  [
    'documents',
    standardsSearchDocuments,
    { query: 'retry' },
    1000,
    'Give query or at least one of bodies, statuses, group, published_after, and published_before, and write a date as YYYY, YYYY-MM, or YYYY-MM-DD.',
  ],
  [
    'definitions',
    standardsFindDefinitions,
    { term: 'retry' },
    1000,
    'term takes the word or phrase to look up.',
  ],
])('with clamping off, %s', (_name, tool, input, cap, need) => {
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
      hint: `Correct the argument named in the message and call again. ${need}`,
    });
    expect(world.asked).toEqual([]);
  });
});
