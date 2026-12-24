/**
 * @fileoverview The cursor of a search, with what only its first page knew: how many results there were, and which texts the caller's citations meant. Later pages ask no publisher, so nothing else could tell them.
 * @module src/services/search/walk-cursor
 */

import { invalidParams } from '@cyanheads/mcp-ts-core/errors';
import { z } from 'zod';
import {
  type CursorProblem,
  decodeSearchCursor,
  encodeSearchCursor,
  type SearchTool,
  type Walk,
} from '../../domain/cursor.js';
import type { DocumentVersion } from '../../domain/model.js';

/** A text that a call names. */
export interface NamedText {
  /** Row number of its document, or of its entry where a search goes by entries. */
  rowid: number;
  /** Absent: the latest. */
  version?: DocumentVersion;
}

/** What the first page of a walk found. */
export interface WalkStart {
  /** How many results there were, of each kind the search counts, and the sum of their row numbers. */
  counts: readonly number[];
  /** Absent when the call names no documents. */
  texts?: readonly NamedText[];
}

const text = z.string().exactOptional();
const count = z.number().int().nonnegative();
const Start = z.strictObject({
  counts: z.array(count),
  texts: z
    .array(
      z.strictObject({
        rowid: count,
        version: z
          .strictObject({
            isLatest: z.boolean(),
            published: text,
            status: text,
            textUrl: text,
            url: z.string(),
            version: z.string(),
          })
          .exactOptional(),
      }),
    )
    .exactOptional(),
}) satisfies z.ZodType<WalkStart>;

/** Between the start and the rest, which are both base64url. */
const SEPARATOR = '.';

function parseStart(head: string): WalkStart | undefined {
  try {
    return Start.safeParse(JSON.parse(Buffer.from(head, 'base64url').toString())).data;
  } catch {
    return;
  }
}

/**
 * The cursor for the next page. `args` are as for `encodeSearchCursor()`.
 *
 * @returns Undefined when the walk has returned as many rows as a cursor can name.
 */
export function encodeWalk(
  tool: SearchTool,
  args: Readonly<Record<string, unknown>>,
  indexId: string,
  start: WalkStart,
  walk: Walk,
): string | undefined {
  const head = Buffer.from(JSON.stringify(start)).toString('base64url');
  // As one of the arguments, it is covered by their digest.
  const rest = encodeSearchCursor(tool, { ...args, start: head }, indexId, walk);
  return rest && `${head}${SEPARATOR}${rest}`;
}

/** @throws McpError `invalid_cursor` when the cursor is damaged, or belongs to another tool, other arguments, or another index. */
export function decodeWalk(
  tool: SearchTool,
  args: Readonly<Record<string, unknown>>,
  indexId: string,
  cursor: string,
): { start: WalkStart; walk: Walk } {
  const end = cursor.indexOf(SEPARATOR);
  const head = cursor.slice(0, Math.max(0, end));
  const start = parseStart(head);
  // Without a start it is another tool's cursor or a broken one, and reading it whole says which.
  const rest = start ? cursor.slice(end + 1) : cursor;
  const walk = decodeSearchCursor(tool, { ...args, start: head }, indexId, rest);
  return { start: start ?? { counts: [] }, walk };
}

/**
 * Makes sure that a walk still has the results it began with. A document that is stored again between two pages keeps the row numbers of its sections and definitions, so the walk goes on over the new text. When a result has gone, or an earlier row has become one, the pages from here on would no longer add up to the total.
 *
 * @throws McpError `invalid_cursor`.
 */
export function confirmCounts({ counts }: WalkStart, now: readonly number[]): void {
  if (counts.length === now.length && counts.every((before, i) => before === now[i])) return;
  throw invalidParams(
    'Documents that this search goes through have changed since the first page, and the rest of the list would leave results out.',
    { reason: 'invalid_cursor', problem: 'changed_document' satisfies CursorProblem },
  );
}
