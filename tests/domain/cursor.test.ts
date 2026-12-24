/**
 * @fileoverview Cursors: what comes back out of one, and every way in which one that was changed, or was made for another call, is refused.
 * @module tests/domain/cursor.test
 */

import { createHash } from 'node:crypto';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import {
  type CursorProblem,
  confirmText,
  decodeSearchCursor,
  decodeTextCursor,
  encodeSearchCursor,
  encodeTextCursor,
  MAX_WALK_ROWS,
  type TextWalk,
  type Walk,
} from '../../src/domain/cursor.js';

const TOOL = 'standards_search_sections';
const ARGS = {
  query: 'retry “after”',
  documents: ['RFC9110', 'RFC6585'],
  include_superseded: false,
};
const INDEX = 'index-a';
const WALK: Walk = { returned: [3, 4, 131, 260_000], watermark: 260_019 };

function searchCursor(walk = WALK): string {
  const cursor = encodeSearchCursor(TOOL, ARGS, INDEX, walk);
  if (cursor === undefined) throw new Error('The walk has no cursor.');
  return cursor;
}
const read = (cursor: string) => decodeSearchCursor(TOOL, ARGS, INDEX, cursor);

const TEXT_TOOL = 'standards_get_sections';
const TEXTS: TextWalk = {
  offset: 40,
  texts: [{ id: 'RFC9110', version: '2022-06', hash: 'Zm9v-_' }],
};
const readText = (cursor: string) => decodeTextCursor(TEXT_TOOL, ARGS, cursor);

/** What a refusal looks like to a caller. */
const refusal = (problem: CursorProblem) =>
  expect.objectContaining({
    code: JsonRpcErrorCode.InvalidParams,
    data: { reason: 'invalid_cursor', problem },
  });

/** Takes a cursor apart, changes it, and puts it together as the design says: a JSON array, a line feed, the rows, and the first 8 bytes of the SHA-256 of all that. */
function forge(
  cursor: string,
  { header = (parts) => parts, rows }: { header?: (parts: unknown[]) => unknown; rows?: number[] },
): string {
  const bytes = Buffer.from(cursor, 'base64url').subarray(0, -8);
  const end = bytes.indexOf('\n');
  const changed = header(JSON.parse(bytes.toString('utf8', 0, end)));
  return sealed(
    Buffer.concat([
      Buffer.from(typeof changed === 'string' ? changed : JSON.stringify(changed)),
      Buffer.from('\n'),
      rows === undefined ? bytes.subarray(end + 1) : Buffer.from(rows),
    ]),
  );
}
function sealed(content: Buffer): string {
  const digest = createHash('sha256').update(content).digest().subarray(0, 8);
  return Buffer.concat([content, digest]).toString('base64url');
}

describe('a search cursor', () => {
  it.each<[string, Walk]>([
    ['the walk of a first page', WALK],
    ['no rows', { returned: [], watermark: 0 }],
    ['the watermark itself', { returned: [1, 7], watermark: 7 }],
    ['the longest distance that fits one byte', { returned: [127], watermark: 127 }],
    // Either side of where a distance takes one byte more.
    [
      'every width of a distance',
      { returned: [127, 255, 16_638, 33_022, 2 ** 40], watermark: 2 ** 41 },
    ],
  ])('gives back %s', (_, walk) => {
    expect(read(searchCursor(walk))).toEqual(walk);
  });

  it('has the rows in ascending order, whatever order they were found in', () => {
    const cursor = searchCursor({ returned: [260_000, 3, 131, 4], watermark: 260_019 });
    expect(read(cursor)).toEqual(WALK);
    expect(cursor).toBe(searchCursor());
  });

  it('fits another limit, another order of the names, and an argument that is undefined', () => {
    const cursor = encodeSearchCursor(TOOL, { ...ARGS, limit: 10 }, INDEX, WALK) ?? '';
    const turned = Object.fromEntries(Object.entries(ARGS).toReversed());
    for (const args of [
      ARGS,
      { ...ARGS, limit: 500 },
      { ...turned, limit: undefined, cursor, bodies: undefined },
    ]) {
      expect(decodeSearchCursor(TOOL, args, INDEX, cursor)).toEqual(WALK);
    }
  });

  it.each<[string, Record<string, unknown>]>([
    ['another word', { ...ARGS, query: 'retry after' }],
    ['one argument more', { ...ARGS, bodies: ['ietf'] }],
    ['one argument less', { query: ARGS.query, documents: ARGS.documents }],
    ['a null for one that was not given', { ...ARGS, bodies: null }],
    ['a list in another order', { ...ARGS, documents: ['RFC6585', 'RFC9110'] }],
    [
      'the values under each other’s names',
      { ...ARGS, query: false, include_superseded: ARGS.query },
    ],
  ])('is refused with %s', (_, args) => {
    const cursor = searchCursor();
    expect(() => decodeSearchCursor(TOOL, args, INDEX, cursor)).toThrow(refusal('other_arguments'));
  });

  it('is refused by another tool, over another index, and by another version of the server', () => {
    const cursor = searchCursor();
    expect(() => decodeSearchCursor('standards_find_definitions', ARGS, INDEX, cursor)).toThrow(
      refusal('other_tool'),
    );
    expect(() => decodeTextCursor(TEXT_TOOL, ARGS, cursor)).toThrow(refusal('other_tool'));
    expect(() => decodeSearchCursor(TOOL, ARGS, 'index-b', cursor)).toThrow(refusal('other_index'));
    const next = forge(cursor, { header: ([, ...rest]) => [2, ...rest] });
    expect(() => read(next)).toThrow(refusal('other_server_version'));
  });

  it('is refused with any one character changed, left out, or put in', () => {
    const cursor = searchCursor();
    const bytes = Buffer.from(cursor, 'base64url');
    let harmless = 0;
    for (let at = 0; at <= cursor.length; at += 1) {
      const before = cursor.slice(0, at);
      for (const edited of [
        `${before}${cursor[at] === 'A' ? 'B' : 'A'}${cursor.slice(at + 1)}`,
        `${before}${cursor.slice(at + 1)}`,
        `${before}A${cursor.slice(at)}`,
      ]) {
        // Some characters at the end carry no bits of their own.
        if (edited === cursor || Buffer.from(edited, 'base64url').equals(bytes)) {
          harmless += 1;
          expect(read(edited)).toEqual(WALK);
        } else {
          expect(() => read(edited), edited).toThrow(refusal('damaged'));
        }
      }
    }
    expect(harmless).toBeLessThan(5);
  });

  it.each<[string, (cursor: string) => string]>([
    ['nothing', () => ''],
    ['its first half', (cursor) => cursor.slice(0, cursor.length / 2)],
    ['a digest and nothing else', () => sealed(Buffer.from(''))],
    ['white space around it', (cursor) => ` ${cursor}`],
    ['a line feed after it', (cursor) => `${cursor}\n`],
    ['padding after it', (cursor) => `${cursor}=`],
    ['a cursor twice', (cursor) => cursor + cursor],
    ['something else', () => 'page-2'],
  ])('is refused when it is %s', (_, change) => {
    const changed = change(searchCursor());
    expect(changed).not.toBe(searchCursor());
    expect(() => read(changed)).toThrow(refusal('damaged'));
  });
});

/** The digest shows an accident and no more: anyone can make one that fits. */
describe('a cursor with a digest that fits', () => {
  const whole = Array.from({ length: MAX_WALK_ROWS }, () => 1);
  /** The watermark is 260,019. */
  it.each<[string, number[], readonly number[]]>([
    ['the one row at the watermark', [0xb3, 0xef, 0x0f], [260_019]],
    ['as many rows as a walk can have', whole, whole.map((_, i) => i + 1)],
  ])('is read with %s', (_, rows, returned) => {
    expect(read(forge(searchCursor(), { rows }))).toEqual({ watermark: 260_019, returned });
  });

  it.each<[string, number[]]>([
    ['a row above the watermark', [0xb4, 0xef, 0x0f]],
    ['two rows that add up to one above it', [0xb3, 0xef, 0x0f, 1]],
    ['the same row twice', [5, 0]],
    ['a row of zero', [0]],
    ['a number without its end', [5, 0x85]],
    ['a number that never ends', Array.from({ length: 5000 }, () => 0x80)],
    ['a number far too long', [0x81, 0x80, 0x80, 0x80, 0x80, 0x00]],
    ['one row more than a walk can have', [...whole, 1]],
  ])('is refused with %s', (_, rows) => {
    expect(() => read(forge(searchCursor(), { rows }))).toThrow(refusal('damaged'));
  });

  it.each<[string, (parts: unknown[]) => unknown]>([
    ['no watermark', (parts) => parts.slice(0, -1)],
    ['a watermark below zero', (parts) => [...parts.slice(0, -1), -1]],
    ['half a watermark', (parts) => [...parts.slice(0, -1), 1.5]],
    ['a watermark in words', (parts) => [...parts.slice(0, -1), '260019']],
    ['something after the watermark', (parts) => [...parts, 1]],
    ['a header that is no list', () => ({ version: 1 })],
    ['a header that is short', () => [1]],
    ['a header that isn’t JSON', () => '[1,'],
    ['no header', () => ''],
  ])('is refused with %s', (_, header) => {
    expect(() => read(forge(searchCursor(), { header, rows: [] }))).toThrow(refusal('damaged'));
  });

  it('is refused when it is longer than any that is made here', () => {
    const far = 2 ** 28;
    const cursorOf = (count: number) =>
      forge(searchCursor(), {
        header: (parts) => [...parts.slice(0, -1), count * far],
        rows: Array.from({ length: count }, () => [0x80, 0x80, 0x80, 0x80, 0x01]).flat(),
      });
    expect(cursorOf(7000).length).toBeLessThan(48_000);
    expect(read(cursorOf(7000)).returned).toHaveLength(7000);
    expect(cursorOf(7500).length).toBeGreaterThan(48_000);
    expect(() => read(cursorOf(7500))).toThrow(refusal('damaged'));
  });

  it('is refused when there is no line feed in it', () => {
    expect(() => read(sealed(Buffer.from('[1]')))).toThrow(refusal('damaged'));
  });
});

describe('the end of a walk', () => {
  const spread = (count: number, distance: number): Walk => {
    const returned = Array.from({ length: count }, (_, i) => (i + 1) * distance);
    return { returned, watermark: count * distance };
  };

  it('comes after 10,000 rows, however far apart they are', () => {
    // Up to 2,000,000,000, which is more rows than there will be.
    const last = spread(10_000, 200_000);
    expect(read(searchCursor(last))).toEqual(last);
    expect(encodeSearchCursor(TOOL, ARGS, INDEX, spread(10_001, 1))).toBeUndefined();
  });

  it('comes earlier when the cursor would be longer than one that is read', () => {
    // Five bytes each.
    expect(encodeSearchCursor(TOOL, ARGS, INDEX, spread(10_000, 2 ** 28))).toBeUndefined();
    const walk = spread(7000, 2 ** 28);
    expect(read(searchCursor(walk))).toEqual(walk);
  });
});

describe('a text cursor', () => {
  const texts = (count: number): TextWalk => ({
    offset: 0,
    texts: Array.from({ length: count }, (_, i) => ({
      id: `RFC${i}`,
      version: '1',
      hash: `h${i}`,
    })),
  });

  it.each([
    ['one text', TEXTS],
    ['a comparison with twelve', texts(13)],
  ] as const)('gives back %s', (_, walk) => {
    expect(readText(encodeTextCursor(TEXT_TOOL, ARGS, walk))).toEqual(walk);
  });

  it('fits another limit and nothing else', () => {
    const cursor = encodeTextCursor(TEXT_TOOL, { ...ARGS, limit: 5 }, TEXTS);
    expect(decodeTextCursor(TEXT_TOOL, { ...ARGS, limit: 50 }, cursor)).toEqual(TEXTS);
    expect(() => decodeTextCursor(TEXT_TOOL, { ...ARGS, query: 'x' }, cursor)).toThrow(
      refusal('other_arguments'),
    );
    expect(() => decodeTextCursor('standards_list_requirements', ARGS, cursor)).toThrow(
      refusal('other_tool'),
    );
    expect(() => read(cursor)).toThrow(refusal('other_tool'));
  });

  it.each<[string, Parameters<typeof forge>[1]]>([
    ['no text', { header: (parts) => [...parts.slice(0, -1), []] }],
    [
      'more texts than a comparison has',
      { header: (parts) => [...parts.slice(0, -1), texts(51).texts.map(Object.values)] },
    ],
    ['a text without its hash', { header: (parts) => [...parts.slice(0, -1), [['RFC1', '1']]] }],
    ['an offset below zero', { header: (parts) => parts.with(3, -1) }],
    ['the rows of a search', { rows: [1] }],
  ])('is refused with %s, though its digest fits', (_, change) => {
    const cursor = encodeTextCursor(TEXT_TOOL, ARGS, TEXTS);
    expect(readText(forge(cursor, {}))).toEqual(TEXTS);
    expect(() => readText(forge(cursor, change))).toThrow(refusal('damaged'));
  });

  it('goes on only over the text it began with', () => {
    const [mark] = TEXTS.texts;
    if (!mark) throw new Error('There is no text.');
    expect(() => confirmText(mark, { hash: mark.hash, version: mark.version })).not.toThrow();
    for (const now of [
      { hash: 'other', version: mark.version },
      { hash: mark.hash, version: '2023-01' },
    ]) {
      expect(() => confirmText(mark, now)).toThrow(refusal('changed_document'));
      expect(() => confirmText(mark, now)).toThrow('RFC9110 has changed since the first page.');
    }
  });
});
