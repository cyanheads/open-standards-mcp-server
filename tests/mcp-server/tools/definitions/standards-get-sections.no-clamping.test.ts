/**
 * @fileoverview standards_get_sections where the operator has a limit over the cap refused. The configuration is read once per process, so this is a file of its own.
 * @module tests/mcp-server/tools/definitions/standards-get-sections.no-clamping
 */

import '../no-clamping.js';

import { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { expect, it } from 'vitest';
import { standardsGetSections } from '../../../../src/mcp-server/tools/definitions/standards-get-sections.tool.js';
import { refusal } from '../read-back.js';
import { GENERAL_HINTS, read } from '../read-sections.js';
import { shelf } from '../shelf.js';
import { startTools } from '../tool-world.js';

it('takes 2000 blocks, says so in its schema, and refuses one more before it asks anybody', async () => {
  const world = await startTools(shelf());
  const document = 'RFC 9110 §15.6.4';
  for (const [limit, shown] of [
    [2001, '2001'],
    [1e20, '100000000000000000000'],
  ] as const) {
    expect(await refusal(standardsGetSections, { document, limit })).toEqual({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'invalid_input',
      message: `limit ${shown} is over 2000, the most one call returns.`,
      hint: GENERAL_HINTS.invalid_input,
    });
  }
  expect(world.asked).toEqual([]);
  expect((await read({ document, limit: 2000 })).s.total_blocks).toBe(2);
  expect(
    z.toJSONSchema(standardsGetSections.input, { io: 'input' }).properties?.limit,
  ).toMatchObject({
    default: 40,
    maximum: 2000,
    description: 'The most blocks to return. 40 unless given, and 2000 at most.',
  });
});
