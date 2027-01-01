/**
 * @fileoverview standards_compare_versions where the operator has a limit over the cap refused. The configuration is read once per process, so this is a file of its own.
 * @module tests/mcp-server/tools/definitions/standards-compare-versions.no-clamping
 */

import '../no-clamping.js';

import { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { expect, it } from 'vitest';
import { standardsCompareVersions } from '../../../../src/mcp-server/tools/definitions/standards-compare-versions.tool.js';
import { compare } from '../compare-versions.js';
import { refusal } from '../read-back.js';
import { GENERAL_HINTS } from '../read-sections.js';
import { shelf } from '../shelf.js';
import { startTools } from '../tool-world.js';

it('takes 300 rows, says so in its schema, and refuses one more before it asks anybody', async () => {
  const world = await startTools(shelf());
  const old = 'RFC 2616';
  expect(
    z.toJSONSchema(standardsCompareVersions.input, { io: 'input' }).properties
      ?.stated_changes_limit,
  ).toMatchObject({
    minimum: 0,
    maximum: 200,
    default: 10,
  });
  expect(await refusal(standardsCompareVersions, { old, stated_changes_limit: 201 })).toEqual({
    code: JsonRpcErrorCode.ValidationError,
    reason: 'invalid_input',
    message: 'stated_changes_limit 201 is over 200, the most one call returns.',
    hint: GENERAL_HINTS.invalid_input,
  });
  for (const [limit, shown] of [
    [301, '301'],
    [1e20, '100000000000000000000'],
  ] as const) {
    expect(await refusal(standardsCompareVersions, { old, limit })).toEqual({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'invalid_input',
      message: `limit ${shown} is over 300, the most one call returns.`,
      hint: GENERAL_HINTS.invalid_input,
    });
  }
  expect(world.asked).toEqual([]);
  // Three headings of RFC 2616 and six of RFC 9110, two of which both have.
  expect((await compare({ old, limit: 300 })).s.counts).toEqual({
    added: 4,
    removed: 1,
    changed: 1,
    unpaired: 0,
    unchanged: 1,
  });
  expect(
    z.toJSONSchema(standardsCompareVersions.input, { io: 'input' }).properties?.limit,
  ).toMatchObject({
    default: 25,
    minimum: 1,
    maximum: 300,
    description: 'The most rows to return. 25 unless given, and 300 at most.',
  });
});
