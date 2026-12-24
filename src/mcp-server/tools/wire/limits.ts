/**
 * @fileoverview The `limit` of the tools that page, and what happens to one that is over the cap.
 * @module src/mcp-server/tools/wire/limits
 */

import { type Context, z } from '@cyanheads/mcp-ts-core';
import { validationError } from '@cyanheads/mcp-ts-core/errors';
import { createCounter } from '@cyanheads/mcp-ts-core/utils';
import { getServerConfig } from '../../../config/server-config.js';

/** How much a page of one tool holds. */
export interface PageSize {
  /** The most one call returns. */
  cap: number;
  /** When the call gives none. */
  standard: number;
}

/** A blank is a limit that wasn't given. Digits sent as text are the number they spell, as they would be if the framework read the field. */
function read(value: unknown, standard: number): unknown {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (text === '') return standard;
  return String(Number(text)) === text ? Number(text) : value;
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
 * The `limit` field. It takes any whole number from 1 up, however large: `clampLimit()` deals with the cap. `rows` names what a page is counted in.
 *
 * The cap is advertised as a maximum only where the operator has a larger value refused.
 */
export const limitInput = ({ cap, standard }: PageSize, rows: string) =>
  z
    .preprocess(
      (value) => read(value, standard),
      z
        .number()
        .min(1)
        .check(({ issues, value }) => {
          if (Number.isInteger(value)) return;
          issues.push({ code: 'custom', input: value, message: 'Send a whole number.' });
        }),
    )
    .prefault(standard)
    .meta({
      description: `The most ${rows} to return. ${standard} unless given, and ${cap} at most.`,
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
): { limit: number; notice?: string } {
  if (asked <= cap) return { limit: asked };
  if (!getServerConfig().clampLimits) {
    throw validationError(`limit ${asked} is over ${cap}, the most one call returns.`, {
      reason: 'invalid_input',
    });
  }
  ctx.log.info('Lowered a limit to the cap', { asked, cap });
  clamped.add(1);
  return {
    limit: cap,
    notice: `limit ${asked} was lowered to ${cap}, the most one call returns.`,
  };
}
