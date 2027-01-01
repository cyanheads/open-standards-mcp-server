/**
 * @fileoverview The `limit` of the tools that page, and what happens to one that is over the cap.
 * @module src/mcp-server/tools/wire/limits
 */

import { type Context, z } from '@cyanheads/mcp-ts-core';
import { validationError } from '@cyanheads/mcp-ts-core/errors';
import { createCounter } from '@cyanheads/mcp-ts-core/utils';
import { getServerConfig } from '../../../config/server-config.js';
import { readWholeNumber, wholeNumber } from './inputs.js';

/** How much a page of one tool holds. */
export interface PageSize {
  /** The most one call returns. */
  cap: number;
  /** Zero lets a caller omit a secondary list. */
  minimum?: 0;
  /** When the call gives none. */
  standard: number;
}

/**
 * Whether the operator has a limit over the cap refused. The fields are made while the tools are imported, when a variable that can't be read would end the process with a bare stack. It counts as the default here, and `setup()` stops the server over it with the framework's own message.
 */
function isCapEnforced(): boolean {
  try {
    return !getServerConfig().clampLimits;
  } catch {
    return false;
  }
}

/**
 * The `limit` field accepts whole numbers from the minimum (normally 1) up. `clampLimit()` deals with the cap.
 *
 * The cap is advertised as a maximum only where the operator has a larger value refused.
 */
export const limitInput = ({ cap, standard, minimum }: PageSize, rows: string, note?: string) =>
  z
    .preprocess((value) => readWholeNumber(value, standard), wholeNumber(minimum))
    .prefault(standard)
    .meta({
      description: [
        `The most ${rows} to return. ${standard} unless given, and ${cap} at most.`,
        note,
      ]
        .filter(Boolean)
        .join(' '),
      type: 'integer',
      ...(isCapEnforced() && { maximum: cap }),
    });

const clamped = createCounter(
  'standards.limit.clamped',
  'Calls whose limit was over the cap and was lowered to it',
  '{call}',
);

/**
 * The limit to use, and a sentence for the notice when that isn't the one asked for. A lowered one is logged and counted.
 *
 * @throws McpError `invalid_input` for a limit over the cap where the operator has `STANDARDS_CLAMP_LIMITS` off.
 */
export function clampLimit(
  asked: number,
  { cap }: Pick<PageSize, 'cap'>,
  ctx: Pick<Context, 'log'>,
  name = 'limit',
): { limit: number; notice?: string } {
  if (asked <= cap) return { limit: asked };
  if (!getServerConfig().clampLimits) {
    throw validationError(`${name} ${asked} is over ${cap}, the most one call returns.`, {
      reason: 'invalid_input',
    });
  }
  ctx.log.info('Lowered a limit to the cap', { asked, cap, name });
  clamped.add(1);
  return {
    limit: cap,
    notice: `${name} ${asked} was lowered to ${cap}, the most one call returns.`,
  };
}
