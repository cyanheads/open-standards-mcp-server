/**
 * @fileoverview Compares two texts through the tool and finds in `content[]` exactly what `structuredContent` has, for the tests of `standards_compare_versions`.
 * @module tests/mcp-server/tools/compare-versions
 */

import markdownIt from 'markdown-it';
import { expect } from 'vitest';
import { standardsCompareVersions } from '../../../src/mcp-server/tools/definitions/standards-compare-versions.tool.js';
import { type Answer, call, href, plainLine } from './read-back.js';
import { codes, line, named, placed } from './read-sections.js';

export type Input = Parameters<typeof call<typeof standardsCompareVersions>>[1];
type Options = Parameters<typeof call<typeof standardsCompareVersions>>[2];
export type Got = Answer<Awaited<ReturnType<typeof call<typeof standardsCompareVersions>>>['s']>;
export type Row = Got['s']['rows'][number];

const parser = markdownIt('commonmark', { html: true });
parser.normalizeLink = (url) => url;

/** Every line and every fence of a result in their order, a fence with the line above it. Rows have no heading, so only their order says what belongs together. `call()` has checked by now that nothing in the text became syntax. */
function flowOf(markdown: string): string[] {
  const flow: string[] = [];
  const tokens = parser.parse(markdown, {});
  let isItem = false;
  let label = '';
  for (const [i, token] of tokens.entries()) {
    if (token.type.startsWith('list_item_')) isItem = token.type === 'list_item_open';
    if (token.type === 'fence') flow.push(`${label}\n${token.content.slice(0, -1)}`);
    if (token.type !== 'inline') continue;
    const words = plainLine(token.children ?? []);
    if (tokens[i + 2]?.type === 'fence') label = words;
    else flow.push(isItem ? `- ${words}` : words);
  }
  return flow;
}

const sideLine = (name: 'old' | 'new', side: Row['old']) =>
  side === undefined
    ? []
    : [
        `- ${line(
          `${name}: ‹${side.document}› ${placed(side)}`,
          side.level && `level: ${side.level}`,
          `withdrawn: ${side.withdrawn}`,
        )}`,
      ];

const sideText = (name: 'old' | 'new', side: Row['old']) =>
  side?.text === undefined
    ? []
    : [
        side.text === ''
          ? `${name} text: none, this is only a heading.`
          : `${name} text\n${side.text}`,
      ];

const sentences = (
  name: 'statements_added' | 'statements_removed',
  statements: Row['statements_added'],
) =>
  statements === undefined
    ? []
    : [
        `${name}: ${statements.length}`,
        ...statements.flatMap((each) => [
          ...each.context.map((text) => `${name} · context\n${text}`),
          `${line(
            name,
            `strength: ${each.strength}`,
            each.keywords.length > 0 && `keywords: ${codes(each.keywords)}`,
            each.requirement_id !== undefined && `requirement_id: ‹${each.requirement_id}›`,
            each.page !== undefined && `page: ${each.page}`,
          )}\n${each.text}`,
        ]),
      ];

const rowLines = (row: Row) => [
  `- ${line(row.change, row.matched_by && `matched_by: ${row.matched_by}`)}`,
  ...sideLine('old', row.old),
  ...sideLine('new', row.new),
  ...sideText('old', row.old),
  ...sideText('new', row.new),
  ...sentences('statements_removed', row.statements_removed),
  ...sentences('statements_added', row.statements_added),
];

const textLine = (name: 'old' | 'new', text: Got['s']['old']) =>
  `- ${line(
    `${name}: ‹${text.document}›`,
    `version: ${text.version}`,
    text.published && `published: ${text.published}`,
  )}`;

/** Calls the tool, and finds in `content[]` exactly what `structuredContent` has, in its order. */
export async function compare(input: Input, options?: Options): Promise<Got> {
  const got = await call(standardsCompareVersions, input, options);
  const { s, text } = got;
  const { added, changed, removed, unchanged, unpaired } = s.counts;
  const expected = [
    textLine('old', s.old),
    ...s.new.map((each) => textLine('new', each)),
    `- relation: ${s.relation} · total: ${s.total}`,
    `- counts: ${added} added, ${removed} removed, ${changed} changed, ${unpaired} unpaired, ${unchanged} unchanged`,
    ...[
      line(
        s.stated_changes_total !== undefined && `stated_changes_total: ${s.stated_changes_total}`,
        s.stated_changes_next_offset !== undefined &&
          `stated_changes_next_offset: ${s.stated_changes_next_offset}`,
      ),
    ].filter(Boolean),
    ...s.stated_changes.map(
      (each) =>
        `stated_changes, in the publisher's words: [${each.title || href(each.url)}](${href(each.url)})\n${each.text}`,
    ),
    ...(s.stated_changes_url === undefined
      ? []
      : [`stated_changes_url: [${href(s.stated_changes_url)}](${href(s.stated_changes_url)})`]),
    ...s.rows.flatMap(rowLines),
    ...s.not_found.flatMap(({ nearest, reason, section }) => [
      `- not_found: ‹${section}› · reason: ${reason}`,
      ...nearest.map((near) => `- nearest to ‹${section}›: ${named(near)}`),
    ]),
  ];
  const flow = flowOf(text);
  expect(flow.slice(0, expected.length)).toEqual(expected);
  // The cards and the cursor, which `call()` compares.
  expect(flow[expected.length]).toMatch(/^document ‹/);

  // A row names a section on each side that has one, and says what pairs two.
  for (const { change, matched_by, new: to, old } of s.rows) {
    expect([old !== undefined, to !== undefined], change).toEqual(
      change === 'unpaired'
        ? [to === undefined, old === undefined]
        : [change !== 'added', change !== 'removed'],
    );
    expect(matched_by !== undefined).toBe(change === 'changed');
  }
  expect(s.documents.map(({ id }) => id)).toEqual(
    [s.old, ...s.new].map(({ document }) => document),
  );
  return got;
}

/** Each row in short: what happened, and the address on each side. */
export const changes = ({ s }: Got) =>
  s.rows.map(
    ({ change, matched_by, new: to, old }) =>
      `${change} ${old?.section ?? '-'} ${to?.section ?? '-'}${matched_by ? ` ${matched_by}` : ''}`,
  );
