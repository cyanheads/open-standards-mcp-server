/**
 * @fileoverview Calls a tool the way a client does, reads `content[]` with a Markdown parser, and finds in it every value of `structuredContent`.
 * @module tests/mcp-server/tools/read-back
 */

import type { AnyToolDefinition, z } from '@cyanheads/mcp-ts-core';
import { type RunToolContractOptions, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import markdownIt, { type MarkdownIt, type Token } from 'markdown-it';
import { expect } from 'vitest';

/** With raw HTML on, so that a publisher's words can't become a tag unnoticed. The second also reads tables and strikethrough, as most clients do. */
const PARSERS = [markdownIt('commonmark', { html: true }), markdownIt({ html: true })];

// An address is compared as it was written, and not as the parser would encode it.
for (const parser of PARSERS) parser.normalizeLink = (url) => url;

/** All that a result may be made of. */
const ALLOWED = new Set(
  'paragraph_open paragraph_close inline bullet_list_open bullet_list_close list_item_open list_item_close fence blockquote_open blockquote_close text code_inline link_open link_close strong_open strong_close softbreak hardbreak'.split(
    ' ',
  ),
);

/** A text in a fence, with the line above it. */
export interface Quoted {
  label: string;
  text: string;
}

/** What is under one line that heads a list: a row, a card, or the totals. */
export interface Part {
  fences: Quoted[];
  head: string;
  /** The items of its lists. */
  items: string[];
}

/** One line of text, unescaped. A code span is `‹so›` and a link `[label](address)`. */
export function plainLine(tokens: readonly Token[]): string {
  let address = '';
  return tokens
    .map((token) => {
      if (token.type === 'code_inline') return `‹${token.content}›`;
      if (token.type === 'link_open') {
        address = String(token.attrGet('href'));
        return '[';
      }
      if (token.type === 'link_close') return `](${address})`;
      return token.type.endsWith('break') ? '\n' : token.content;
    })
    .join('');
}

function parse(parser: MarkdownIt, markdown: string): { notice: string[]; parts: Part[] } {
  const env: Record<string, object> = {};
  const tokens = parser.parse(markdown, env);
  const types = new Set(
    tokens.flatMap(({ children, type }) => [type, ...(children ?? []).map((child) => child.type)]),
  );
  expect([...types].filter((type) => !ALLOWED.has(type))).toEqual([]);
  expect(Object.keys(env.references ?? {})).toEqual([]);

  const notice: string[] = [];
  const parts: Part[] = [];
  const last = (): Part => {
    if (parts.length === 0) parts.push({ head: '', items: [], fences: [] });
    return parts.at(-1) as Part;
  };
  let isQuoted = false;
  let isItem = false;
  let label = '';
  for (const [i, token] of tokens.entries()) {
    if (token.type === 'blockquote_open') isQuoted = true;
    if (token.type === 'blockquote_close') isQuoted = false;
    if (token.type === 'list_item_open') isItem = true;
    if (token.type === 'list_item_close') isItem = false;
    if (token.type === 'fence') last().fences.push({ label, text: token.content.slice(0, -1) });
    if (token.type !== 'inline') continue;
    const line = plainLine(token.children ?? []);
    if (isQuoted) notice.push(...line.split('\n'));
    else if (isItem) last().items.push(line);
    else if (tokens[i + 2]?.type === 'fence') label = line;
    else parts.push({ head: line, items: [], fences: [] });
  }
  return { notice, parts };
}

/** `content[]` as a reader has it. Both flavours of Markdown have to agree on it. */
export function readBack(markdown: string): { notice: string[]; parts: Part[] } {
  const [first, second] = PARSERS.map((parser) => parse(parser, markdown));
  expect(second).toEqual(first);
  return first as { notice: string[]; parts: Part[] };
}

/** The address as a link has it: a parser of URLs leaves no space or bracket in it. */
export const href = (url: string): string => URL.parse(url)?.href ?? url;

type Fields = Readonly<Record<string, unknown>>;

/** `name: value`, for a value that the text has as it is. */
const fact = (name: string, value: unknown) => `${name}: ${String(value)}`;

/** Whether a line has a piece whole, and not as part of another. */
const hasPiece = (line: string, piece: string) => ` · ${line} · `.includes(` · ${piece} · `);

/** The pieces a card or a row owes its reader, each `name: value` of its fields. `codes` are the names whose values are to be copied. */
function owed(fields: Fields, codes: readonly string[]): string[] {
  return Object.entries(fields).flatMap(([name, value]) => {
    if (Array.isArray(value)) {
      return value.length === 0 ? [] : `${name}: ${value.map((each) => `‹${each}›`).join(', ')}`;
    }
    return codes.includes(name) ? `${name}: ‹${String(value)}›` : fact(name, value);
  });
}

/** Asserts that a part has each piece whole, on some line of its own. */
export function expectPieces({ fences, head, items }: Part, pieces: readonly string[]): void {
  const lines = [head, ...items, ...fences.map(({ label }) => label)];
  expect(pieces.filter((piece) => !lines.some((line) => hasPiece(line, piece)))).toEqual([]);
}

type Card = Fields & {
  currency: Fields & Record<'newer_in_series' | 'superseded_by' | 'updated_by', Fields[]>;
};

function expectRef(part: Part, name: string, ref: Fields): void {
  const { document, title, url, ...rest } = ref;
  const id = document === undefined ? '' : `‹${String(document)}› `;
  const start = `${name}: ${id}[${String(title)}](${href(String(url))})`;
  const line = part.items.find((item) => item === start || item.startsWith(`${start} · `));
  expect(line, start).toBeDefined();
  for (const piece of owed(rest, [])) expect(line).toSatisfy((it: string) => hasPiece(it, piece));
}

/** What `standards_get_documents` adds to a card. How it is shown is for the tests of that tool. */
const ADDED = [
  'authors',
  'citation',
  'errata',
  'errata_counts',
  'errata_next_offset',
  'outline',
  'versions',
];

/** A card of `documents`. `quoted` is what stands in a fence after it and is no part of it. */
function expectCard(part: Part, card: Card, quoted: readonly unknown[]): void {
  const { abstract, attribution, currency, id, licence, licence_url, publisher_note, ...others } =
    card;
  const { title, url, ...given } = others;
  const rest = Object.fromEntries(Object.entries(given).filter(([name]) => !ADDED.includes(name)));
  const { is_current, is_draft, newer_in_series, superseded_by, updated_by, ...standing } =
    currency;
  expect(part.head).toBe(`document ‹${id}›: [${title}](${href(String(url))})`);
  expectPieces(part, [
    ...owed(rest, []),
    ...owed(
      { ...standing, is_current: is_current ?? 'unknown', is_draft: is_draft ?? 'unknown' },
      [],
    ),
    `licence: [${licence}](${href(String(licence_url))})`,
  ]);
  // A credit is free to have a middle dot in it.
  expect(part.items).toContain(`attribution: ${attribution}`);
  for (const [name, refs] of Object.entries({ newer_in_series, superseded_by, updated_by })) {
    for (const ref of refs) expectRef(part, name, ref);
  }
  expect(part.fences.map(({ text }) => text)).toEqual(
    [publisher_note, abstract, ...quoted].filter((text) => text !== undefined),
  );
}

/** `coverage` and `not_searched`, which stand in one list wherever the text has them. */
function expectGaps(
  items: readonly string[],
  coverage: readonly Fields[],
  gaps: readonly Fields[],
): void {
  for (const { body, documents, ...rest } of coverage) {
    const line = items.find((item) => item.startsWith(`coverage: ${body} · `)) ?? '';
    for (const piece of owed({ documents: documents ?? 'unknown', ...rest }, [])) {
      expect(line).toSatisfy((it: string) => hasPiece(it, piece));
    }
  }
  for (const { candidates = [], guidance, reason, reference, url } of gaps) {
    const link = url === undefined ? '' : ` · [${href(String(url))}](${href(String(url))})`;
    const line = `not_searched: ‹${reference}› · reason: ${reason} · ${guidance}${link}`;
    const at = items.indexOf(line);
    expect(at, line).not.toBe(-1);
    const own = (candidates as Fields[]).map(
      (each) =>
        `candidate: ‹${each.id}› [${each.title}](${href(String(each.url))}) · status: ${each.status}`,
    );
    expect(items.slice(at + 1, at + 1 + own.length)).toEqual(own);
  }
}

/** A result, read on both surfaces. */
export interface Answer<T> {
  /** The sentences of the notice. */
  notice: string[];
  parts: Part[];
  /** `structuredContent`. */
  s: T;
  /** `content[]`. */
  text: string;
}

type OutputOf<T extends AnyToolDefinition> = z.infer<T['output']>;

const textOfContent = (content: readonly { type: string }[]) =>
  content.map((block) => ('text' in block ? String(block.text) : `[${block.type}]`)).join('\n\n');

/**
 * Calls a tool that has to succeed. The text of the result must read back without syntax of the publisher's, and must have the notice, the cards, the coverage, and the cursor as `structuredContent` has them. What a tool's own rows show is for its tests.
 */
export async function call<T extends AnyToolDefinition>(
  tool: T,
  input: z.input<T['input']>,
  options?: RunToolContractOptions,
): Promise<Answer<OutputOf<T>>> {
  const { content, isError, structuredContent } = await runToolContract(tool, input, options);
  const text = textOfContent(content);
  if (isError) throw new Error(`The call failed: ${text}`);
  const s = structuredContent as Fields;
  const { notice, parts } = readBack(text);
  expect(notice).toEqual(s.notice === undefined ? [] : String(s.notice).split('\n'));

  const cards = (s.documents ?? []) as Card[];
  const shown = parts.filter(({ head }) => head.startsWith('document ‹'));
  expect(shown).toHaveLength(cards.length);
  for (const [i, card] of cards.entries()) {
    expectCard(shown[i] as Part, card, i === cards.length - 1 ? [s.legal_notice] : []);
  }
  const items = parts.flatMap((part) => part.items);
  expectGaps(items, (s.coverage ?? []) as Fields[], (s.not_searched ?? []) as Fields[]);
  const cursors = parts.filter(({ head }) => head.startsWith('next_cursor: '));
  expect(cursors.map(({ head }) => head.split(' · ')[0])).toEqual(
    s.next_cursor === undefined ? [] : [`next_cursor: ‹${s.next_cursor}›`],
  );
  return { notice, parts, s: s as OutputOf<T>, text };
}

/** An error, read on both surfaces. */
export interface Refusal {
  code: number;
  hint?: string;
  message: string;
  reason?: string;
  retryable?: boolean;
}

/** Calls a tool that has to fail. The message and the hint must be in `content[]` too, for a reader who sees nothing else. */
export async function refusal<T extends AnyToolDefinition>(
  tool: T,
  input: z.input<T['input']>,
  options?: RunToolContractOptions,
): Promise<Refusal> {
  const { content, isError, structuredContent } = await runToolContract(tool, input, options);
  const text = textOfContent(content);
  if (!isError) throw new Error(`The call succeeded: ${text.slice(0, 300)}`);
  const { error } = structuredContent as {
    error: {
      code: number;
      data?: { reason?: string; recovery?: { hint?: string }; retryable?: boolean };
      message: string;
    };
  };
  const { code, data = {}, message } = error;
  const { reason, recovery, retryable } = data;
  const read = readBack(text)
    .parts.flatMap(({ fences, head, items }) => [head, ...items, ...fences.map((it) => it.text)])
    .join('\n')
    // Ids and versions to be copied are code spans in the text.
    .replace(/[‹›]/g, '');
  expect(read).toContain(message);
  if (recovery?.hint !== undefined) expect(read).toContain(recovery.hint);
  return {
    code,
    message,
    ...(reason !== undefined && { reason }),
    ...(recovery?.hint !== undefined && { hint: recovery.hint }),
    ...(retryable !== undefined && { retryable }),
  };
}
