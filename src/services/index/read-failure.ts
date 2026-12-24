/**
 * @fileoverview Whose failure it is when the fill can't read something: the document's own, its host's, or this machine's.
 * @module src/services/index/read-failure
 */

import { McpError } from '@cyanheads/mcp-ts-core/errors';
import { isMistake, isStopping } from '../catalog/shared-loads.js';
import { type StoreFailure, storeFailure } from '../store/database.js';

/** A failure that says nothing certain about the document. */
export type HostBlame =
  /** Nobody answered, which is also how it looks when the machine is offline. */
  | { on: 'host'; how: 'silent'; host?: string }
  /** It wants fewer requests, and none for `waitMs`. */
  | { on: 'host'; how: 'busy'; waitMs: number }
  /** HTTP 403, for this address or for all of them. */
  | { on: 'host'; how: 'refusing' }
  /** An error of the host's own, or an answer that took too long. */
  | { on: 'host'; how: 'failing' };

export type Blame =
  /** It counts: the page is gone, or isn't what it should be. */
  | { on: 'document' }
  | HostBlame
  /** A mistake in this server. It counts against the document as well, and says nothing about the host. */
  | { on: 'server' }
  /** No memory was left, which the document can have caused. */
  | { on: 'memory' }
  | { on: 'store'; why: StoreFailure }
  /** Its entry has left the catalog. */
  | { on: 'catalog' }
  /** The server is stopping. */
  | { on: 'stop' };

const isTimeout = (error: unknown): boolean =>
  error instanceof Error && error.name === 'TimeoutError';

const numberIn = (value: unknown): number | undefined =>
  typeof value === 'number' ? value : undefined;

/** Whether the runtime could not get memory. Node and Bun word it differently, and a page nested too deep is another `RangeError`. */
function isOutOfMemory(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = 'code' in error ? error.code : undefined;
  return (
    code === 'ERR_MEMORY_ALLOCATION_FAILED' ||
    /out of memory|allocation failed/i.test(error.message)
  );
}

/** `now` is in epoch milliseconds. */
export function blameFor(error: unknown, now: number): Blame {
  const why = storeFailure(error);
  if (why === 'store_closed' || isStopping(error)) return { on: 'stop' };
  if (why !== undefined) return { on: 'store', why };
  if (isOutOfMemory(error)) return { on: 'memory' };
  if (isMistake(error)) return { on: 'server' };
  // What is left beside an `McpError` is a time limit.
  if (!(error instanceof McpError)) return { on: 'host', how: 'failing' };

  const { data = {} } = error;
  const { host, isReading, reason, retryAfter, retryable, retryAt } = data;
  if (reason === 'document_not_found') return { on: 'catalog' };
  if (typeof host !== 'string') {
    // An adapter's own complaint about a page names no host, and neither does a read that ran out of time.
    const isLate = isReading !== undefined || isTimeout(error.cause);
    return isLate ? { on: 'host', how: 'failing' } : { on: 'document' };
  }

  const status = numberIn(data.status);
  const until = typeof retryAt === 'string' ? Date.parse(retryAt) - now : undefined;
  const waitMs = Math.max(0, until ?? (numberIn(retryAfter) ?? 0) * 1000);
  if (retryAt !== undefined || retryAfter !== undefined || status === 429) {
    return { on: 'host', how: 'busy', waitMs };
  }
  if (status === undefined) {
    return retryable === false ? { on: 'document' } : { on: 'host', how: 'silent', host };
  }
  if (status === 403) return { on: 'host', how: 'refusing' };
  return status >= 500 || status === 401 || status === 407 || status === 408
    ? { on: 'host', how: 'failing' }
    : { on: 'document' };
}
