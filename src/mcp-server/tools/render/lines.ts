/**
 * @fileoverview The Markdown that every `format()` is made of. A value from outside goes through `code()`, `plain()`, `link()`, or `quote()`, and a parser reads each back as it was. Two values never stand edge to edge, since together they can be syntax that neither is.
 * @module src/mcp-server/tools/render/lines
 */

import type { z } from '@cyanheads/mcp-ts-core';
import { escapeMarkdownInline, markdown, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import type { currentSectionSchema, sectionMissSchema } from '../wire/section-ref.js';

/** A piece of a line or of a result, or one that isn't there. */
export type Part = string | false | undefined;

/** A title, a heading, a name, or a date, as running text. */
export const plain = escapeMarkdownInline;

/** An id, an address, a term, or a cursor, to be copied from the text as it is. A code span can't hold a line break, so a value with one is running text. */
export const code = (value: string): string =>
  /[\r\n]/.test(value) ? plain(value) : markdown().inlineCode(value).build();

/** A link on a title or a heading. Its address is the parsed one, which has no space or bracket. Without a label it shows the address. */
export function link(label: string, url: string): string {
  const address = URL.parse(url)?.href ?? url;
  return markdownLink(label === '' ? address : label, address);
}

/** The parts that are there, on one line. */
export const line = (...parts: readonly Part[]): string => parts.filter(Boolean).join(' · ');

/** `name: value`, with a value that is Markdown already. */
export const field = (name: string, value: Part): Part => value && `${name}: ${value}`;

/** `name: value`, with the value as it is in the result. Nothing for one that isn't known. */
export const fact = (name: string, value: string | number | boolean | undefined): Part =>
  value !== undefined && `${name}: ${plain(String(value))}`;

/** `name: a, b`, with each value to be copied. Nothing for an empty list. */
export const codes = (name: string, values: readonly string[] = []): Part =>
  field(name, values.map(code).join(', '));

/** The parts that are there, as a list. Empty when there are none. */
export const list = (items: readonly Part[]): string =>
  items
    .filter(Boolean)
    .map((item) => `- ${item}`)
    .join('\n');

/** The blocks that are there and not empty, with a blank line between, so that none runs on into the next. */
export const blocks = (...parts: readonly Part[]): string => parts.filter(Boolean).join('\n\n');

/** The standing that a row repeats. What isn't known is said to be unknown. */
export const standingParts = (row: {
  is_current?: boolean | undefined;
  is_draft?: boolean | undefined;
  status?: string | undefined;
}): Part[] => [
  fact('status', row.status),
  fact('is_current', row.is_current ?? 'unknown'),
  fact('is_draft', row.is_draft ?? 'unknown'),
];

/** A section: its document, its address, its number where that is another one, and its heading, as a link when the row has one. */
export function sectionLine(row: {
  document?: string | undefined;
  heading: string;
  number?: string | undefined;
  section: string;
  url?: string | undefined;
}): string {
  const { document, heading, number, section, url } = row;
  const cited = number === undefined ? '' : ` (number ${code(number)})`;
  const place = `${document === undefined ? '' : `${code(document)} `}§ ${code(section)}${cited}`;
  const name = url === undefined ? plain(heading) : link(heading, url);
  return name === '' ? place : `${place}: ${name}`;
}

/** The headings above a section, outermost first. */
export const pathPart = (path: readonly string[]): Part =>
  field('path', path.map(plain).join(' › '));

/** Where the text of a section is now, one item for each place. A list that is empty says that nothing pairs, and one that is absent says nothing. */
export const currentSections = (
  found: readonly z.infer<typeof currentSectionSchema>[] | undefined,
): Part[] =>
  found?.length === 0
    ? ['current_sections: none. No section of the later document pairs with this one.']
    : (found ?? []).map((row) =>
        line(`current_sections: ${sectionLine(row)}`, fact('matched_by', row.matched_by)),
      );

/** The addresses that weren't found, each followed by the sections close to it. */
export const sectionMisses = (misses: readonly z.infer<typeof sectionMissSchema>[]): Part[] =>
  misses.flatMap(({ nearest, reason, section }) => [
    line(`not_found: ${code(section)}`, fact('reason', reason)),
    ...nearest.map((near) => `nearest to ${code(section)}: ${sectionLine(near)}`),
  ]);

/** The continuation line of a list, when there is more of it. */
export const more = (cursor: string | undefined): Part =>
  cursor !== undefined &&
  line(
    `next_cursor: ${code(cursor)}`,
    'There is more: pass this as cursor, with the same other arguments.',
  );
