/**
 * @fileoverview A requirement statement as the tools return it.
 * @module src/mcp-server/tools/wire/statement
 */

import { z } from '@cyanheads/mcp-ts-core';
import type { RequirementStrength, Statement } from '../../../domain/model.js';
import { known } from './known.js';

/** What a sentence can ask for, in the order counts are printed. */
export const STRENGTHS = [
  'must',
  'must_not',
  'should',
  'should_not',
  'may',
] as const satisfies readonly RequirementStrength[];

/** What every tool says of a statement. */
export const statementShape = {
  text: z
    .string()
    .describe(
      "The publisher's words, exactly: a sentence, a list item, a cell of a table, or a whole success criterion.",
    ),
  context: z
    .array(z.string())
    .describe(
      'The sentences that introduce the list it is in, or the cells of its row and column, outermost first. Read them with text: a list item often gets its keyword or its condition from them. Empty when it stands alone.',
    ),
  strength: z
    .enum(STRENGTHS)
    .describe(
      'What it asks for. With several keywords, the strictest of them. A control or a success criterion is must.',
    ),
  keywords: z
    .array(z.string())
    .describe(
      'Its keywords as written. Those of a list item can be in context. Empty for a control or a success criterion.',
    ),
  requirement_id: z
    .string()
    .optional()
    .describe("The publisher's own number for it. Absent when it has none."),
  page: z
    .number()
    .optional()
    .describe('The page of the PDF file, counted from 1. Absent for text from another format.'),
};

/** A statement in the fields of `statementShape`. */
export const wireStatement = ({
  context,
  keywords,
  page,
  requirementId,
  strength,
  text,
}: Statement) => known({ text, context, strength, keywords, requirement_id: requirementId, page });
