/**
 * @fileoverview standards_get_documents where the operator has a limit over the cap refused. The configuration is read once per process, so this is a file of its own.
 * @module tests/mcp-server/tools/definitions/standards-get-documents.no-clamping
 */

import '../no-clamping.js';

import { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { expect, it } from 'vitest';
import { standardsGetDocuments } from '../../../../src/mcp-server/tools/definitions/standards-get-documents.tool.js';
import { lookUp } from '../look-up.js';
import { refusal } from '../read-back.js';
import { GENERAL_HINTS } from '../read-sections.js';
import { shelf } from '../shelf.js';
import { startTools } from '../tool-world.js';

it('takes 500 errata per document, says so in its schema, and refuses one more before it asks anybody', async () => {
  const world = await startTools(shelf());
  for (const [errata_limit, shown] of [
    [501, '501'],
    [1e20, '100000000000000000000'],
  ] as const) {
    expect(
      await refusal(standardsGetDocuments, {
        references: ['RFC 9110'],
        include: ['errata'],
        errata_limit,
      }),
    ).toEqual({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'invalid_input',
      message: `errata_limit ${shown} is over 500, the most one call returns.`,
      hint: GENERAL_HINTS.invalid_input,
    });
  }
  expect(world.asked).toEqual([]);

  // Without errata in include, errata_limit and errata_offset are ignored even over the cap.
  const withoutErrata = await lookUp({
    references: ['RFC 9110'],
    errata_limit: 501,
    errata_offset: 10,
  });
  expect(withoutErrata.notice).toEqual([]);
  expect(withoutErrata.s.documents[0]).not.toHaveProperty('errata');

  const withOutlineOnly = await lookUp({
    references: ['RFC 9110'],
    include: ['outline'],
    errata_limit: 999,
    errata_offset: 50,
  });
  expect(withOutlineOnly.notice).toEqual([]);
  expect(withOutlineOnly.s.documents[0]).not.toHaveProperty('errata');

  const atCap = await lookUp({
    references: ['RFC 9110'],
    include: ['errata'],
    errata_limit: 500,
  });
  expect(atCap.notice).toEqual([]);

  const { properties } = z.toJSONSchema(standardsGetDocuments.input, { io: 'input' });
  expect(properties?.errata_limit).toMatchObject({
    default: 25,
    minimum: 1,
    maximum: 500,
    type: 'integer',
    description:
      'The most errata per document to return. 25 unless given, and 500 at most. Ignored unless include has errata.',
  });
  expect(properties?.errata_offset).toMatchObject({
    default: 0,
    minimum: 0,
    type: 'integer',
  });
  expect(properties?.errata_offset).not.toHaveProperty('maximum');
});
