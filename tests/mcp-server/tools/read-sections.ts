/**
 * @fileoverview Reads sections through the tool and finds in `content[]` exactly what `structuredContent` has, for the tests of `standards_get_sections`.
 * @module tests/mcp-server/tools/read-sections
 */

import { expect } from 'vitest';
import type { ParsedDocument } from '../../../src/domain/model.js';
import { standardsGetSections } from '../../../src/mcp-server/tools/definitions/standards-get-sections.tool.js';
import { type Answer, call, href, type Part } from './read-back.js';
import { type FakeList, type FakeLists, listed, section, textOf } from './tool-world.js';

export type Input = Parameters<typeof call<typeof standardsGetSections>>[1];
type Options = Parameters<typeof call<typeof standardsGetSections>>[2];
export type Got = Answer<Awaited<ReturnType<typeof call<typeof standardsGetSections>>>['s']>;
export type Row = Got['s']['sections'][number];

export const line = (...pieces: (string | false | undefined)[]) =>
  pieces.filter(Boolean).join(' · ');
export const codes = (values: readonly string[]) => values.map((value) => `‹${value}›`).join(', ');
/** The address of a section, with its number where that is another one. */
const addressed = (row: { number?: string | undefined; section: string }) =>
  `§ ‹${row.section}›${row.number === undefined ? '' : ` (number ‹${row.number}›)`}`;
export const placed = (row: {
  heading: string;
  number?: string | undefined;
  section: string;
  url: string;
}) => `${addressed(row)}: [${row.heading || href(row.url)}](${href(row.url)})`;
export const named = (row: { heading: string; number?: string | undefined; section: string }) =>
  row.heading === '' ? addressed(row) : `${addressed(row)}: ${row.heading}`;

/** The lines that say where a text is now. */
export const placesNow = (current: Row['current_sections']) =>
  current?.length === 0
    ? ['current_sections: none. No section of the later document pairs with this one.']
    : (current ?? []).map(
        (to) => `current_sections: ‹${to.document}› ${placed(to)} · matched_by: ${to.matched_by}`,
      );

export const erratumPart = (erratum: NonNullable<Row['errata']>[number]): Part => ({
  head: line(
    `[erratum ${erratum.id}](${href(erratum.url)})`,
    `status: ${erratum.status}`,
    erratum.type && `type: ${erratum.type}`,
    erratum.section_text && `section_text: ${erratum.section_text}`,
  ),
  items: [],
  fences: (['original', 'corrected', 'notes'] as const).flatMap((name) => {
    const text = erratum[name];
    const label = `${name} · erratum status: ${erratum.status}`;
    return text === undefined ? [] : [{ label, text }];
  }),
});

export const counted = (counts: NonNullable<Row['errata_not_shown']>) =>
  Object.entries(counts)
    .map(([status, count]) => `${count} ${status}`)
    .join(', ');

const LABELS = {
  example: 'example',
  'counter-example': 'counter-example: this is invalid',
  issue: 'issue: an open question of the authors',
  warning: 'warning',
};

const quotedFence = (block: Row['blocks'][number]) => ({
  text: block.text,
  label: line(
    block.kind,
    block.label && LABELS[block.label],
    block.informative && 'informative: not normative',
    block.marker !== undefined && `marker: ‹${block.marker}›`,
    block.anchor !== undefined && `anchor: ‹${block.anchor}›`,
    block.page !== undefined && `page: ${block.page}`,
    block.depth !== undefined && `depth: ${block.depth}`,
    block.algorithm && 'algorithm step',
    block.header_rows !== undefined && `header_rows: ${block.header_rows}`,
    block.language !== undefined && `language: ${block.language}`,
    block.terms && `terms: ${codes(block.terms)}`,
    block.defines &&
      `defines: ${block.defines
        .map(({ id, term }) => (id === undefined ? `‹${term}›` : `‹${term}› at ‹${id}›`))
        .join(', ')}`,
  ),
});

/** What a row has to look like in `content[]`: the section, any whole-block requirements that break its fences, and each erratum and the counts after it. */
function partsOf(row: Row): Part[] {
  const { current_sections: current, errata = [], errata_not_shown: hidden } = row;
  const first: Part = {
    head: placed(row),
    items: [
      ...(row.path.length > 0 ? [`path: ${row.path.join(' › ')}`] : []),
      line(
        `role: ${row.role}`,
        `informative: ${row.informative}`,
        `withdrawn: ${row.withdrawn}`,
        row.level && `level: ${row.level}`,
        row.profiles && `profiles: ${codes(row.profiles)}`,
      ),
      `first_block: ${row.first_block} · block_count: ${row.block_count}`,
      ...(row.block_count > 0
        ? []
        : [
            row.subsections.length > 0
              ? 'This is a heading. Its text is in the subsections named below.'
              : 'The document has no text here.',
          ]),
      ...placesNow(current),
      ...row.subsections.map((below) => `subsection: ${named(below)}`),
    ],
    fences: [],
  };
  const sectionParts: Part[] = [first];
  for (const block of row.blocks) {
    sectionParts.at(-1)?.fences.push(quotedFence(block));
    for (const { id, text } of block.requirements ?? []) {
      if (text === undefined) {
        sectionParts.push({
          head: `requirement ‹${id}› · the whole text above`,
          items: [],
          fences: [],
        });
      } else {
        sectionParts.at(-1)?.fences.push({
          text,
          label: `requirement ‹${id}› · part of the text above`,
        });
      }
    }
  }
  return [
    ...sectionParts,
    ...errata.map(erratumPart),
    ...(hidden ? [{ head: `errata_not_shown: ${counted(hidden)}`, items: [], fences: [] }] : []),
  ];
}

/** Calls the tool, and finds in `content[]` exactly what `structuredContent` has, in its order. */
export async function read(input: Input, options?: Options): Promise<Got> {
  const got = await call(standardsGetSections, input, options);
  const { parts, s } = got;
  const expected: Part[] = [
    {
      head: line(
        `document: ‹${s.document}›`,
        s.version && `version: ${s.version}`,
        `total_blocks: ${s.total_blocks}`,
      ),
      items: [],
      fences: [],
    },
    ...s.sections.flatMap(partsOf),
  ];
  // A list has no line above it, so these stand under whatever came last.
  expected
    .at(-1)
    ?.items.push(
      ...s.not_found.flatMap(({ nearest, reason, section: given }) => [
        `not_found: ‹${given}› · reason: ${reason}`,
        ...nearest.map((near) => `nearest to ‹${given}›: ${named(near)}`),
      ]),
      ...s.left_out.map((skipped) => `left_out: ${named(skipped)}`),
    );
  expect(parts.slice(0, expected.length)).toEqual(expected);
  // The card, with the legal notice under it, and the cursor. `call()` compares those.
  expect(parts).toHaveLength(expected.length + 1 + (s.next_cursor === undefined ? 0 : 1));
  return got;
}

export const ids = ({ s }: Got) => s.sections.map((row) => row.section);
export const texts = ({ s }: Got) =>
  s.sections.flatMap(({ blocks }) => blocks.map(({ text }) => text));

/** A publisher with one document, and nothing that takes its place. */
export const alone = (text: ParsedDocument, more: Partial<FakeList> = {}): FakeLists => ({
  'ietf-rfc': {
    bodies: ['ietf'],
    ids: /^RFC\d+$/i,
    entries: [
      listed('ietf', text.entryId, 'A Protocol', {
        aliases: [text.entryId.replace('RFC', 'RFC ')],
      }),
    ],
    texts: { [text.entryId]: text },
    ...more,
  },
});

export const GENERAL_HINTS = {
  invalid_input:
    'Correct the argument named in the message and call again. standards_list_reference with topic references shows how to write a citation.',
  invalid_cursor:
    'Repeat the call with the same arguments and no cursor to start again from the first page.',
  document_not_found:
    'Look the document up with standards_search_documents, then pass the id it returns.',
  ambiguous_document:
    'Pass one of the ids listed in the message. standards_get_documents describes each of them.',
  source_unavailable:
    'Wait a minute and call again. The message names the publisher that did not answer.',
};

/** Text before the first heading has neither a number nor an anchor. */
const { anchor: _, number: __, ...FRONT } = section('front', '', ['A title page.']);

/** A made-up document with a place of every kind. */
export const PLACES = () =>
  textOf('RFC1', [
    FRONT,
    section('1', 'Introduction', [
      { text: 'First.', anchor: 'section-1-1', ids: ['line-10'] },
      { text: 'Second.', anchor: 'section-1-2', ids: ['line-14'] },
      { text: 'Third.', anchor: 'section-1-3' },
    ]),
    section('2', 'Parsers', []),
    section('2.1', 'IPv4 number parser', [
      {
        text: 'The parser runs these steps:',
        defines: [{ term: 'ipv4 number parser', id: 'ipv4-number-parser' }],
      },
      { kind: 'list_item', text: 'If input is empty, fail.', marker: '1.', depth: 1 },
      { kind: 'note', text: 'It rarely is.', informative: true },
      { kind: 'list_item', text: 'Return input.', marker: '2.', depth: 1 },
      { text: 'After the list.' },
    ]),
    section('2.2', 'Overview', [
      {
        text: 'A Client MUST send CONNECT.',
        requirements: [{ id: 'MQTT-3.1.0-2', text: 'A Client MUST send CONNECT.' }],
      },
      { text: 'EXAMPLE 3: a packet', kind: 'note', label: 'example' },
      { text: '10 00', kind: 'code' },
    ]),
    section('3', 'Security', []),
    section('3.1', 'Overview', ['Be careful.'], { anchor: 'sec-overview' }),
    section('3.1.1', 'Privacy', ['Be discreet.']),
    section('A', 'Zürich Forms', ['An appendix.']),
    section('A.1', 'Clients’ Rights – Notes', ['More of it.']),
  ]);
