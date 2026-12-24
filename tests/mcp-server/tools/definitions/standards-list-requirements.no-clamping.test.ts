/**
 * @fileoverview standards_list_requirements where the operator has a limit over the cap refused. The configuration is read once per process, so this is a file of its own.
 * @module tests/mcp-server/tools/definitions/standards-list-requirements.no-clamping
 */

import '../no-clamping.js';

import { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { expect, it } from 'vitest';
import { standardsListRequirements } from '../../../../src/mcp-server/tools/definitions/standards-list-requirements.tool.js';
import { list } from '../list-requirements.js';
import { refusal } from '../read-back.js';
import { GENERAL_HINTS } from '../read-sections.js';
import { shelf } from '../shelf.js';
import { startTools } from '../tool-world.js';

it('takes 2000 statements, says so in its schema, and refuses one more before it asks anybody', async () => {
  const world = await startTools(shelf());
  const document = 'RFC 9110';
  for (const [limit, shown] of [
    [2001, '2001'],
    [1e20, '100000000000000000000'],
  ] as const) {
    expect(await refusal(standardsListRequirements, { document, limit })).toEqual({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'invalid_input',
      message: `limit ${shown} is over 2000, the most one call returns.`,
      hint: GENERAL_HINTS.invalid_input,
    });
  }
  expect(world.asked).toEqual([]);
  expect((await list({ document, limit: 2000 })).s.total).toBe(1);
  expect(
    z.toJSONSchema(standardsListRequirements.input, { io: 'input' }).properties?.limit,
  ).toMatchObject({
    default: 50,
    minimum: 1,
    maximum: 2000,
    description: 'The most statements to return. 50 unless given, and 2000 at most.',
  });
});
