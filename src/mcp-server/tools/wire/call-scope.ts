/**
 * @fileoverview How long a tool call may take, for everything it reads.
 * @module src/mcp-server/tools/wire/call-scope
 */

import type { Context } from '@cyanheads/mcp-ts-core';
import type { CallScope } from '../../../services/sources/source-adapter.js';

/** Clients give up on a call after a minute, and what has been read by then has to reach them first. */
const CALL_MS = 45_000;

/** The scope of one call. It ends with the caller's cancellation, or when the time is up. */
export const callScope = ({ signal }: Pick<Context, 'signal'>): CallScope => ({
  signal: AbortSignal.any([signal, AbortSignal.timeout(CALL_MS)]),
  deadlineAt: Date.now() + CALL_MS,
  priority: 'call',
});
