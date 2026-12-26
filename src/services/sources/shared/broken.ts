/**
 * @fileoverview The error for a page, a file, or a list that can't be used as it came: it was cut off, has another form, or is something else than what was asked for.
 * @module src/services/sources/shared/broken
 */

import { type McpError, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';

/** `url` is where it came from, and `message` says what is wrong with it. */
export const broken = (url: string, message: string, cause?: unknown): McpError =>
  serviceUnavailable(message, { reason: 'source_unavailable', url }, { cause });
