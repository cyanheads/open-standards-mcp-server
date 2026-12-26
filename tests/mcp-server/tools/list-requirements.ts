/**
 * @fileoverview Lists requirements through the tool and finds in `content[]` exactly what `structuredContent` has, for the tests of `standards_list_requirements`.
 * @module tests/mcp-server/tools/list-requirements
 */

import { expect } from 'vitest';
import { standardsListRequirements } from '../../../src/mcp-server/tools/definitions/standards-list-requirements.tool.js';
import { type Answer, call, href, type Part } from './read-back.js';
import { codes, line, named, placed } from './read-sections.js';

export type Input = Parameters<typeof call<typeof standardsListRequirements>>[1];
type Options = Parameters<typeof call<typeof standardsListRequirements>>[2];
export type Got = Answer<Awaited<ReturnType<typeof call<typeof standardsListRequirements>>>['s']>;
type Row = Got['s']['statements'][number];

const STRENGTHS = ['must', 'must_not', 'should', 'should_not', 'may'] as const;

const statementPart = (row: Row): Part => ({
  head: line(
    placed(row),
    `strength: ${row.strength}`,
    row.keywords.length > 0 && `keywords: ${codes(row.keywords)}`,
    `basis: ${row.basis}`,
    row.requirement_id !== undefined && `requirement_id: ‹${row.requirement_id}›`,
    row.level !== undefined && `level: ${row.level}`,
    row.anchor !== undefined && `anchor: ‹${row.anchor}›`,
    row.page !== undefined && `page: ${row.page}`,
  ),
  items: [],
  fences: [
    ...row.context.map((text) => ({ label: 'context', text })),
    { label: 'statement', text: row.text },
  ],
});

const plainPart = (head: string): Part => ({ head, items: [], fences: [] });

/** Calls the tool, and finds in `content[]` exactly what `structuredContent` has, in its order. */
export async function list(input: Input, options?: Options): Promise<Got> {
  const got = await call(standardsListRequirements, input, options);
  const { parts, s } = got;
  const { convention, counts, total, total_unfiltered: all } = s;
  const expected: Part[] = [
    plainPart(
      line(
        `document: ‹${s.document}›`,
        s.version !== undefined && `version: ${s.version}`,
        `total: ${total ?? 'unknown'}`,
        `total_unfiltered: ${all ?? 'unknown'}`,
      ),
    ),
    ...(counts
      ? [plainPart(`counts: ${STRENGTHS.map((each) => `${counts[each]} ${each}`).join(', ')}`)]
      : []),
    ...(convention
      ? [
          {
            head: line(
              `convention declared: ${convention.declared}`,
              `lowercase_counts: ${convention.lowercase_counts}`,
              convention.url !== undefined && `[where it says so](${href(convention.url)})`,
            ),
            items: [],
            fences:
              convention.quote === undefined
                ? []
                : [{ label: "convention quote: the document's own words", text: convention.quote }],
          },
        ]
      : []),
    ...s.statements.map(statementPart),
  ];
  // A list has no line above it, so these stand under whatever came last.
  expected
    .at(-1)
    ?.items.push(
      ...s.not_listed.map((row) =>
        line(
          `not_listed: ${row.reason}`,
          `count: ${row.count ?? 'unknown'}`,
          row.count_with_words !== undefined && `count_with_words: ${row.count_with_words}`,
          row.note,
          row.sections !== undefined && `sections: ${codes(row.sections)}`,
        ),
      ),
      ...s.not_found.flatMap(({ nearest, reason, section }) => [
        `not_found: ‹${section}› · reason: ${reason}`,
        ...nearest.map((near) => `nearest to ‹${section}›: ${named(near)}`),
      ]),
    );
  expect(parts.slice(0, expected.length)).toEqual(expected);
  // The card and the cursor, which `call()` compares.
  expect(parts).toHaveLength(expected.length + 1 + (s.next_cursor === undefined ? 0 : 1));

  // What nobody knows is absent everywhere, and what is known adds up.
  const known = [counts, convention, total, all, s.version].filter((each) => each !== undefined);
  expect([0, 5]).toContain(known.length);
  if (counts) expect(STRENGTHS.reduce((sum, each) => sum + counts[each], 0)).toBe(total);
  return got;
}

export const texts = ({ s }: Got) => s.statements.map(({ text }) => text);
