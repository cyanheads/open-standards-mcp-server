/**
 * @fileoverview Sections and blocks as results show them.
 * @module src/mcp-server/tools/wire/section-ref
 */

import { z } from '@cyanheads/mcp-ts-core';
import type { PairingRule, SectionRow } from '../../../domain/compare.js';
import type { Block, ParsedSection } from '../../../domain/model.js';
import { known } from './known.js';

const sectionNameShape = {
  section: z.string().describe('Its address. standards_get_sections takes it in sections.'),
  heading: z
    .string()
    .describe('Its heading, without the number. Empty for text before the first heading.'),
  number: z
    .string()
    .optional()
    .describe(
      'The number people cite it by, such as 1.4.11 or AC-2(3). standards_get_sections takes it too. Absent when it has none, and when section is that number.',
    ),
};

/** A section by its address and heading, inside a document the result names. */
export const sectionNameSchema = z
  .object(sectionNameShape)
  .describe('A section, by its address and heading.');

export const sectionName = ({ heading, id, number }: ParsedSection) =>
  known({ section: id, heading, number: number === id ? undefined : number });

export const sectionRefShape = {
  document: z.string().describe('The id of its document.'),
  ...sectionNameShape,
  url: z.string().describe('A link to it.'),
};

/** A section with its document and a link. */
export const sectionRefSchema = z
  .object(sectionRefShape)
  .describe('A section, with its document and a link.');

export const sectionRef = (document: string, section: ParsedSection) => ({
  document,
  ...sectionName(section),
  url: section.url,
});

/** What a publisher says of a section as a whole. */
export const sectionStateShape = {
  level: z
    .enum(['A', 'AA', 'AAA'])
    .optional()
    .describe('The WCAG conformance level of a success criterion. Absent for any other section.'),
  withdrawn: z
    .boolean()
    .describe('True when the publisher removed the section and kept its number.'),
};

/** The fields of `sectionStateShape`. */
export const sectionState = ({ conformanceLevel, withdrawn }: ParsedSection) =>
  known({ level: conformanceLevel, withdrawn: withdrawn === true });

const PAIRING_RULES = [
  'publisher',
  'identifier',
  'anchor',
  'heading',
  'heading_path',
] as const satisfies readonly PairingRule[];

/** What two sections were paired by. */
export const matchedBySchema = z
  .enum(PAIRING_RULES)
  .describe(
    'What pairs the two sections: the publisher says so, or they share an identifier, an anchor, a heading, or a heading under paired headings.',
  );

/** Where the text of a section of a replaced document is now. */
export const currentSectionSchema = z
  .object({ ...sectionRefShape, matched_by: matchedBySchema })
  .describe('A section of a later document that pairs with this one.');

/** `row` pairs the section on its old side with one in a later document. */
export const currentSection = ({
  matchedBy,
  new: { document, section },
}: Extract<SectionRow, { change: 'paired' }>) => ({
  ...sectionRef(document.entryId, section),
  matched_by: matchedBy,
});

const sectionMissShape = {
  section: z.string().describe('The address as the call gave it.'),
  reason: z
    .enum(['not_in_document', 'not_read'])
    .describe(
      'not_in_document: the document has no such section. not_read: the pages that could hold it could not be read, so nobody knows. Call again.',
    ),
  nearest: z
    .array(sectionNameSchema)
    .describe('Sections with a close address or heading. Offered, not read.'),
};

/** An address that a call gave and that no section shown answers to. */
export const sectionMissSchema = z
  .object(sectionMissShape)
  .describe('An address in the call that led to no section.');

export const sectionMiss = (
  given: string,
  reason: z.infer<typeof sectionMissSchema>['reason'],
  near: readonly ParsedSection[],
) => ({ section: given, reason, nearest: near.map(sectionName) });

const definedTermSchema = z
  .object({
    term: z.string().describe('The term.'),
    id: z
      .string()
      .optional()
      .describe('Its address. standards_get_sections takes it in sections. Absent when none.'),
  })
  .describe('A term, and where it is defined.');

const requirementSchema = z
  .object({
    id: z.string().describe("The publisher's number for it, such as MQTT-3.1.0-2."),
    text: z
      .string()
      .optional()
      .describe(
        "Its words, where they are only a part of the block's text. Absent when it is the whole block.",
      ),
  })
  .describe('A numbered requirement.');

const mergedCellSchema = z
  .object({
    row: z.number().describe('First row covered, counted from 1 in the rows of text.'),
    column: z.number().describe('First column covered, counted from 1.'),
    rows: z.number().describe('How many rows of text the cell covers.'),
    columns: z.number().describe('How many columns the cell covers.'),
  })
  .describe('A table cell that spans more than one row or column.');

const blockShape = {
  kind: z
    .enum(['paragraph', 'list_item', 'note', 'code', 'table', 'definition'])
    .describe('What kind of text it is.'),
  text: z
    .string()
    .describe(
      "The publisher's words, exactly. A table has a tab between cells and a line for each row.",
    ),
  anchor: z
    .string()
    .optional()
    .describe(
      "The block's own address. standards_get_sections takes it in sections. Absent when it has none.",
    ),
  page: z
    .number()
    .optional()
    .describe('The page of the PDF file it was taken from, counted from 1. Absent for other text.'),
  marker: z
    .string()
    .optional()
    .describe('The number or letter of a list item, which is not in text. Absent for a bullet.'),
  label: z
    .enum(['example', 'counter-example', 'issue', 'warning'])
    .optional()
    .describe('counter-example: it shows what is invalid. Absent for ordinary text.'),
  depth: z
    .number()
    .optional()
    .describe('How many lists it is inside of, 1 for an item of a top-level list. Absent outside.'),
  terms: z
    .array(z.string())
    .optional()
    .describe('For a definition: the terms it describes. Absent for other kinds.'),
  defines: z
    .array(definedTermSchema)
    .optional()
    .describe('Terms the author marked as defined here. Absent when there are none.'),
  requirements: z
    .array(requirementSchema)
    .optional()
    .describe('Requirements the publisher numbered. Absent when there are none.'),
  informative: z
    .boolean()
    .describe('True when the document marks it, or its whole section, as not normative.'),
  algorithm: z.boolean().optional().describe('True for a step of an algorithm. Absent otherwise.'),
  header_rows: z
    .number()
    .optional()
    .describe('For a table: how many of its first rows are headers. Absent for other kinds.'),
  merged_cells: z
    .array(mergedCellSchema)
    .optional()
    .describe(
      'For a table: cells that span more than one row or column, counted from 1 in the rows of text. Absent when there are none.',
    ),
  language: z.string().optional().describe('For code: its language, when the source names one.'),
};

/** One block of a section. For a passage, pick what it needs of this. */
export const blockSchema = z
  .object(blockShape)
  .describe('One paragraph, list item, table, or other unit of text.');

export type WireBlock = z.infer<typeof blockSchema>;

/** `section` is the one it is in, whose text can be informative as a whole. */
export function wireBlock(block: Block, section: Pick<ParsedSection, 'informative'>): WireBlock {
  return known({
    kind: block.kind,
    text: block.text,
    anchor: block.anchor,
    page: block.page,
    marker: block.marker,
    label: block.label,
    depth: block.depth,
    terms: block.terms,
    defines: block.defines?.map(({ id, term }) => known({ term, id })),
    requirements: block.requirements?.map(({ id, text }) =>
      known({ id, text: text === block.text ? undefined : text }),
    ),
    informative: section.informative || block.informative === true,
    algorithm: block.algorithm,
    header_rows: block.headerRows,
    merged_cells: block.mergedCells,
    language: block.language,
  });
}
