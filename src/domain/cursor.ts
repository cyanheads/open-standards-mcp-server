/**
 * @fileoverview Cursors: what a list gives a caller to ask for its next page. A cursor holds the whole state of the walk, so the server keeps none, and one that no longer fits is refused with the reason.
 * @module src/domain/cursor
 */

import { createHash } from 'node:crypto';
import { invalidParams, type McpError } from '@cyanheads/mcp-ts-core/errors';
import { z } from 'zod';

/** Tools that page through rows of the index. */
export type SearchTool =
  'standards_search_sections' | 'standards_search_documents' | 'standards_find_definitions';
/** Tools that page through the text of documents they have read. */
export type TextTool =
  'standards_get_sections' | 'standards_list_requirements' | 'standards_compare_versions';

/** How far a walk through search results has come. */
export interface Walk {
  /** Row numbers of what earlier pages held, in any order. */
  returned: readonly number[];
  /** The highest row number when the walk began. A row that was added since is above it and stays out. */
  watermark: number;
}

/** One text a walk goes through, as it was on the first page. */
export interface TextMark {
  /** `StoredDocument.hash`, or `documentHash()` of a text that isn't stored. */
  hash: string;
  /** `CatalogEntry.id`. */
  id: string;
  version: string;
}

/** How far a walk through documents' own text has come. */
export interface TextWalk {
  /** How many items earlier pages held. */
  offset: number;
  /** The document that is read. For a comparison, the older one and then each newer one. */
  texts: readonly TextMark[];
}

/** Why a cursor was refused, as `data.problem`. */
export type CursorProblem =
  | 'damaged'
  | 'other_server_version'
  | 'other_tool'
  | 'other_arguments'
  | 'other_index'
  | 'changed_document';

/** The most rows a walk through search results can return. The cursor names each, and at this many it is about 13,000 characters long. */
export const MAX_WALK_ROWS = 10_000;

/** Longer than any cursor made here: 10,000 row numbers below two thousand million take at most 42,000 characters. */
const MAX_CURSOR_LENGTH = 48_000;
/** Those of a comparison: the older text, and one or several that replaced it. No document has been replaced by more than a few. */
const MAX_TEXTS = 50;
/** Raise a tool's number when its cursor's layout changes, or what an offset counts: other rows, or another order. A cursor from before would go on at the wrong row. */
const VERSIONS: Readonly<Record<SearchTool | TextTool, number>> = {
  standards_search_sections: 1,
  standards_search_documents: 1,
  standards_find_definitions: 1,
  standards_get_sections: 1,
  standards_list_requirements: 2,
  standards_compare_versions: 2,
};
const DIGEST_BYTES = 8;
/** Ends the header. JSON writes a line feed inside a string as an escape, so the first such byte is this one. */
const HEADER_END = 0x0a;

const count = z.number().int().nonnegative();
/** `args` is a digest of the arguments. */
const Header = z
  .tuple([z.number(), z.string(), z.string()])
  .rest(z.unknown())
  .transform(([version, tool, args, ...state]) => ({ version, tool, args, state }));
const SearchState = z.tuple([z.string(), count]);
const TextState = z.tuple([
  count,
  z
    .array(z.tuple([z.string(), z.string(), z.string()]))
    .min(1)
    .max(MAX_TEXTS),
]);

function refused(problem: CursorProblem, message: string): McpError {
  return invalidParams(message, { reason: 'invalid_cursor', problem });
}

const damaged = () =>
  refused('damaged', 'The cursor is damaged: it is not as an earlier result gave it.');

const digest = (data: string | Uint8Array) =>
  createHash('sha256').update(data).digest().subarray(0, DIGEST_BYTES);

/** The same for any order of the names. `limit` is left out so that a caller can change the size of a page, and an argument that is undefined counts as not given. */
function digestOfArguments(args: Readonly<Record<string, unknown>>): string {
  const given = Object.entries(args)
    .filter(([name, value]) => name !== 'limit' && name !== 'cursor' && value !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return digest(JSON.stringify(given)).toString('base64url');
}

/** Sorted, and each as its distance from the one before, seven bits to a byte with the lowest first. */
function packRows(rows: readonly number[]): Uint8Array {
  const bytes: number[] = [];
  let last = 0;
  for (const row of [...new Set(rows)].sort((a, b) => a - b)) {
    let rest = row - last;
    for (; rest > 127; rest = Math.floor(rest / 128)) bytes.push((rest % 128) + 128);
    bytes.push(rest);
    last = row;
  }
  return Uint8Array.from(bytes);
}

/** @throws McpError when the bytes aren't at most `MAX_WALK_ROWS` numbers, each above the one before and none above `highest`. */
function unpackRows(bytes: Uint8Array, highest: number): number[] {
  const rows: number[] = [];
  let last = 0;
  let distance = 0;
  let scale = 1;
  for (const byte of bytes) {
    if (scale > highest) throw damaged();
    distance += (byte % 128) * scale;
    if (byte > 127) {
      scale *= 128;
      continue;
    }
    last += distance;
    if (distance === 0 || last > highest || rows.length === MAX_WALK_ROWS) throw damaged();
    rows.push(last);
    distance = 0;
    scale = 1;
  }
  if (scale !== 1) throw damaged();
  return rows;
}

function encode(
  tool: SearchTool | TextTool,
  args: Readonly<Record<string, unknown>>,
  state: readonly unknown[],
  rows: Uint8Array = new Uint8Array(),
): string {
  const header = JSON.stringify([VERSIONS[tool], tool, digestOfArguments(args), ...state]);
  const content = Buffer.concat([Buffer.from(header), Buffer.from([HEADER_END]), rows]);
  return Buffer.concat([content, digest(content)]).toString('base64url');
}

/** @throws McpError `invalid_cursor` when the cursor was changed, or was made for another call. */
function decode(
  tool: SearchTool | TextTool,
  args: Readonly<Record<string, unknown>>,
  cursor: string,
): { state: unknown[]; rows: Uint8Array } {
  if (cursor.length > MAX_CURSOR_LENGTH || !/^[\w-]+$/.test(cursor)) throw damaged();
  const bytes = Buffer.from(cursor, 'base64url');
  const content = bytes.subarray(0, -DIGEST_BYTES);
  const headerEnd = content.indexOf(HEADER_END);
  // The digest shows an accident and not a forgery, so what follows trusts nothing it reads.
  if (headerEnd === -1 || !digest(content).equals(bytes.subarray(-DIGEST_BYTES))) throw damaged();
  const header = Header.safeParse(parseJson(content.toString('utf8', 0, headerEnd)));
  if (!header.success) throw damaged();
  const { version, state } = header.data;
  if (header.data.tool !== tool) {
    throw refused('other_tool', `The cursor was made by another tool, not by ${tool}.`);
  }
  if (version !== VERSIONS[tool]) {
    throw refused('other_server_version', 'The cursor was made by another version of this server.');
  }
  if (header.data.args !== digestOfArguments(args)) {
    throw refused(
      'other_arguments',
      'The cursor was made with other arguments. Only limit can change between pages.',
    );
  }
  return { state, rows: content.subarray(headerEnd + 1) };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw damaged();
  }
}

/**
 * The cursor for the next page of a search.
 *
 * `args` are the call's arguments after they were normalised, under the names the caller knows. `indexId` is `Database.indexId`.
 *
 * @returns Undefined once the walk has returned more than `MAX_WALK_ROWS` rows. It ends there with results left, so tell the caller that, and that a narrower search reaches the rest.
 */
export function encodeSearchCursor(
  tool: SearchTool,
  args: Readonly<Record<string, unknown>>,
  indexId: string,
  { returned, watermark }: Walk,
): string | undefined {
  if (returned.length > MAX_WALK_ROWS) return;
  const cursor = encode(tool, args, [indexId, watermark], packRows(returned));
  return cursor.length > MAX_CURSOR_LENGTH ? undefined : cursor;
}

/**
 * Where the walk of a search cursor stands. `returned` is in ascending order.
 *
 * @throws McpError `invalid_cursor` when the cursor is damaged, or belongs to another tool, other arguments, or another index.
 */
export function decodeSearchCursor(
  tool: SearchTool,
  args: Readonly<Record<string, unknown>>,
  indexId: string,
  cursor: string,
): Walk {
  const { state, rows } = decode(tool, args, cursor);
  const parsed = SearchState.safeParse(state);
  if (!parsed.success) throw damaged();
  const [madeOver, watermark] = parsed.data;
  if (madeOver !== indexId) {
    throw refused(
      'other_index',
      'The cursor was made over another copy of the index, whose rows are numbered differently.',
    );
  }
  return { watermark, returned: unpackRows(rows, watermark) };
}

/** The cursor for the next page of a document's own text. `args` are as for `encodeSearchCursor()`. */
export function encodeTextCursor(
  tool: TextTool,
  args: Readonly<Record<string, unknown>>,
  { offset, texts }: TextWalk,
): string {
  const marks = texts.map(({ id, version, hash }) => [id, version, hash]);
  return encode(tool, args, [offset, marks]);
}

/**
 * Where the walk of a text cursor stands. Open the versions it names and pass each to `confirmText()` before going on from `offset`.
 *
 * @throws McpError `invalid_cursor` when the cursor is damaged, or belongs to another tool or other arguments.
 */
export function decodeTextCursor(
  tool: TextTool,
  args: Readonly<Record<string, unknown>>,
  cursor: string,
): TextWalk {
  const { state, rows } = decode(tool, args, cursor);
  const parsed = TextState.safeParse(state);
  if (!parsed.success || rows.length > 0) throw damaged();
  const [offset, texts] = parsed.data;
  return { offset, texts: texts.map(([id, version, hash]) => ({ id, version, hash })) };
}

/** @throws McpError `invalid_cursor` when the text a walk began with is no longer the one that is read now. */
export function confirmText(before: TextMark, now: Pick<TextMark, 'hash' | 'version'>): void {
  if (before.hash === now.hash && before.version === now.version) return;
  throw refused('changed_document', `${before.id} has changed since the first page.`);
}
