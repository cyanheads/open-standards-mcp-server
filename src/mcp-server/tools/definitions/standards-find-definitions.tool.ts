/**
 * @fileoverview Finds how standards define a term, in the words of each.
 * @module src/mcp-server/tools/definitions/standards-find-definitions.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { BODIES } from '../../../domain/bodies.js';
import type {
  DefinitionResult,
  DefinitionResults,
  HeadedSection,
} from '../../../services/search/definition-service.js';
import { getServices } from '../../../services/services.js';
import { card } from '../render/card.js';
import { coverageLines, notSearchedLines } from '../render/coverage.js';
import {
  blocks,
  code,
  codes,
  fact,
  field,
  line,
  link,
  list,
  more,
  sectionLine,
  standingParts,
} from '../render/lines.js';
import { quoteIfAny } from '../render/quote.js';
import { callScope } from '../wire/call-scope.js';
import {
  coverageRow,
  coverageSchema,
  notSearchedRow,
  notSearchedSchema,
} from '../wire/coverage.js';
import {
  documentCard,
  documentCardSchema,
  standing,
  standingShape,
} from '../wire/document-card.js';
import { bodiesInput, cursorInput, flag, optionalReferences } from '../wire/inputs.js';
import { known } from '../wire/known.js';
import { clampLimit, limitInput } from '../wire/limits.js';
import {
  documentNotices,
  Notices,
  noticeEnrichment,
  noticeTrailer,
  whenToCallAgain,
} from '../wire/notices.js';
import { sectionRef, sectionRefShape } from '../wire/section-ref.js';

const PAGE = { standard: 10, cap: 1000 };

const listed = new Intl.ListFormat('en');

const definitionSchema = z
  .object({
    term: z.string().describe('The term, as printed, without a colon after it.'),
    defined_for: z
      .string()
      .optional()
      .describe(
        'The interface, property, or other thing the term belongs to. In a glossary: the term its source prints, where the glossary has it under another one. Absent when there is neither.',
      ),
    document: z
      .string()
      .optional()
      .describe('The id of the document that defines it. Absent when source names one instead.'),
    source: z
      .string()
      .optional()
      .describe(
        'The printed name of a document this server does not carry, from which a glossary took the definition.',
      ),
    section: z
      .string()
      .optional()
      .describe(
        'The address of the section it is in. standards_get_sections takes it in sections. Absent when not known.',
      ),
    heading: z
      .string()
      .optional()
      .describe('The heading of that section, without its number. Absent when not known.'),
    anchor: z
      .string()
      .optional()
      .describe(
        'The address of the definition itself. standards_get_sections takes it in sections. Absent when it has none.',
      ),
    page: z
      .number()
      .optional()
      .describe(
        'The page of the PDF file it was taken from, counted from 1. Absent for other text.',
      ),
    ...standingShape,
    status: standingShape.status
      .optional()
      .describe(
        "The document's status in its publisher's own words, or what the glossary says of its source. Absent when neither says anything.",
      ),
    basis: z
      .enum(['marked', 'glossary', 'terminology_section', 'in_text'])
      .describe(
        'marked: the author marked it as the definition. glossary: from the NIST glossary. terminology_section: from a section of terms. in_text: defined in a sentence of an RFC.',
      ),
    text: z
      .string()
      .optional()
      .describe(
        "The definition in the publisher's words, exactly. Absent when text_missing is true.",
      ),
    text_missing: z
      .boolean()
      .describe(
        'True when the place of the definition is known and its words could not be read. standards_get_sections with document, and anchor or else section in sections, tries again, and url shows them.',
      ),
    steps_follow: z
      .boolean()
      .describe(
        'True when the term names an algorithm: text is only what stands before its steps. standards_get_sections with document, and anchor or else section in sections, returns the steps.',
      ),
    url: z.string().describe('A link to it.'),
  })
  .describe('One place where the term is defined.');

const headedSchema = z
  .object({ ...sectionRefShape, ...standingShape })
  .describe('A section whose heading is the term, and the standing of its document.');

const outputSchema = z.object({
  total: z.number().describe('How many definitions were found, on all pages.'),
  superseded_matches: z
    .number()
    .describe('More definitions, left out because their documents are no longer current.'),
  definitions: z
    .array(definitionSchema)
    .describe(
      'Marked, glossary, and terminology-section definitions come before definitions extracted from running text (in_text). Within each, the term exactly as written comes first, then its other forms; published documents before drafts, a term by itself before one that has defined_for, and then the newest document. A place that only repeats the term comes last.',
    ),
  similar_terms: z
    .array(z.string())
    .optional()
    .describe(
      'Other spellings of this term, joined or spaced differently, and then other terms that have every word of it, shortest first, 20 at most. They are not definitions of it: pass one as term to see its own. On the first page only.',
    ),
  similar_total: z
    .number()
    .optional()
    .describe('How many such terms there are. On the first page only.'),
  sections_with_heading: z
    .array(headedSchema)
    .optional()
    .describe(
      'Only on the first page, and only when no definition was found: sections whose heading is the term, 10 at most, those of current documents first and then the newest. They may explain it. standards_get_sections reads them.',
    ),
  coverage: z
    .array(coverageSchema)
    .optional()
    .describe('How much was searched, one row for each publisher. On the first page only.'),
  not_searched: z
    .array(notSearchedSchema)
    .optional()
    .describe('Documents that were wanted and could not be searched. On the first page only.'),
  documents: z.array(documentCardSchema).describe('The documents that definitions are from.'),
  next_cursor: z
    .string()
    .optional()
    .describe('Pass it as cursor for the next page. Absent on the last.'),
});

type Row = z.infer<typeof definitionSchema>;

const headedRow = ({ document: { currency, entry }, section }: HeadedSection) => ({
  ...sectionRef(entry.id, section),
  ...standing(currency),
});

function toRow(result: DefinitionResult): Row {
  const { definition, document, page, stepsFollow } = result;
  const { anchor, basis, definedFor, heading, sectionId, source, term, text, url } = definition;
  return known({
    term,
    defined_for: definedFor,
    document: document?.entry.id,
    source,
    section: sectionId,
    heading,
    anchor,
    page,
    ...standing({ ...result, status: result.status }),
    basis,
    text,
    text_missing: text === undefined,
    steps_follow: stepsFollow,
    url,
  });
}

function emptyNotice(
  { coverage = [], headed, similarTerms }: DefinitionResults,
  term: string,
): string {
  const sum = (count: (row: (typeof coverage)[number]) => number) =>
    coverage.reduce((total, row) => total + count(row), 0);
  const read = sum(({ indexed }) => indexed);
  // The number of a publisher's documents is known once its list has been read.
  const all = coverage.every(({ isListed }) => isListed)
    ? ` of ${sum(({ documents }) => documents)}`
    : '';
  const sections =
    headed.length > 0
      ? ' Sections with this heading are in sections_with_heading: read them with standards_get_sections.'
      : '';
  const similar =
    similarTerms.length > 0
      ? ' Other spellings or related terms exist: call again with one of similar_terms.'
      : '';
  return `No definition of "${term}" is marked in what was searched. Terminology sections were read in ${read}${all} documents.${sections}${similar} For uses of the phrase, search it in quotes with standards_search_sections.`;
}

/** What the counts and the gaps of a page mean for its reader. `isReading`: whether marked definitions are being read at this moment. `names`: whether the call names documents. */
function searchNotices(
  found: DefinitionResults,
  { isReading, names, term }: { isReading: boolean; names: boolean; term: string },
): (string | undefined)[] {
  const { marked, notSearched, supersededMatches, total, unread } = found;
  const missed = notSearched.length;
  return [
    total === 0 ? emptyNotice(found, term) : undefined,
    supersededMatches > 0
      ? `${supersededMatches} more ${supersededMatches === 1 ? 'definition is' : 'definitions are'} in documents that are no longer current. Set include_superseded to see them.`
      : undefined,
    marked && marked.read < marked.total
      ? `Marked definitions were read for ${marked.read} of ${marked.total} specs. The rest ${isReading ? 'are being read now: call' : 'could not be read. Call'} again in a minute.`
      : undefined,
    ...unread.map(({ bodies, error }) => {
      const publishers = listed.format(bodies.map((body) => BODIES[body].name));
      return `A list of ${publishers} terms or documents ${error === undefined ? 'is still being read' : 'could not be read'}, so what is on it is missing here. ${whenToCallAgain(error)}`;
    }),
    missed > 0
      ? `${missed} of the ${names ? 'named ' : ''}documents could not be searched; not_searched says why.`
      : undefined,
  ];
}

/** Where the words that a row lacks can be read. */
function whereNext({ anchor, document, section }: Row): string {
  const address = anchor ?? section;
  return document === undefined || address === undefined
    ? 'open the link'
    : `standards_get_sections, document ${code(document)}, sections ${code(address)}`;
}

const definitionLines = (row: Row): string =>
  blocks(
    line(
      `**term** ${code(row.term)}`,
      field('defined_for', row.defined_for && code(row.defined_for)),
    ),
    list([
      row.section === undefined
        ? line(
            field('document', row.document && code(row.document)),
            field('heading', row.heading && link(row.heading, row.url)),
            row.heading === undefined && link('', row.url),
          )
        : sectionLine({
            document: row.document,
            section: row.section,
            heading: row.heading ?? '',
            url: row.url,
          }),
      fact('source', row.source),
      line(...standingParts(row)),
      line(
        fact('basis', row.basis),
        field('anchor', row.anchor && code(row.anchor)),
        fact('page', row.page),
      ),
      row.text_missing &&
        `text_missing: true. Its words could not be read. To read them: ${whereNext(row)}.`,
      row.steps_follow &&
        `steps_follow: true. The steps come after this text. To read them: ${whereNext(row)}.`,
    ]),
    quoteIfAny('definition', row.text),
  );

export const standardsFindDefinitions = tool('standards_find_definitions', {
  title: 'Find definitions in standards',
  description:
    "Find how standards define a term, and compare definitions across specs. Returns the definition's own words with a link. Covers terms their authors marked as definitions, above all in W3C, WHATWG, and ECMAScript specs, the NIST glossary, terminology sections elsewhere, and terms RFCs define in running text. Case and plurals don't matter. For uses of a word rather than its definition, use standards_search_sections.",
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    term: z
      .string()
      .describe('The term, such as CORS-preflight request. Case and plurals do not matter.'),
    bodies: bodiesInput('Search only these publishers. Not used when documents is given.'),
    documents: optionalReferences(
      100,
      'Search only these documents, current or not, cited as people write them: RFC 9110, WCAG 2.2. The first 25 are searched, and read live when they are not stored.',
    ),
    include_superseded: flag(
      false,
      'Also return definitions from documents that were replaced, withdrawn, or expired. Not used when documents is given.',
    ),
    limit: limitInput(PAGE, 'definitions'),
    cursor: cursorInput(),
  }),
  output: outputSchema,
  enrichment: noticeEnrichment,
  enrichmentTrailer: noticeTrailer,
  errors: [
    {
      reason: 'invalid_input',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The term is blank, or limit is over the cap where the operator refuses that',
      recovery:
        'Correct the argument named in the message and call again. term takes the word or phrase to look up.',
      thrownBy: 'service',
    },
    {
      reason: 'invalid_cursor',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'The cursor is damaged, belongs to other arguments or another index, or a document has changed since the first page',
      recovery:
        'Repeat the call with the same arguments and no cursor to start again from the first page.',
      thrownBy: 'service',
    },
    {
      reason: 'source_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The publisher failed or was too slow, and nothing that is stored could be searched instead',
      recovery:
        'Wait a minute and call again. The message names the publisher that did not answer.',
      retryable: true,
      thrownBy: 'service',
    },
  ],

  async handler(input, ctx) {
    const { catalog, definitions } = getServices();
    const { limit, notice } = clampLimit(input.limit, PAGE, ctx);
    const found = await definitions.find(
      {
        term: input.term,
        bodies: input.bodies,
        documents: input.documents,
        includeSuperseded: input.include_superseded,
        limit,
        cursor: input.cursor,
      },
      callScope(ctx),
    );
    const shown = found.documents.map((document) => ({
      ...document,
      blocks: found.definitions.flatMap(({ definition: { text }, document: of, page }) =>
        of === document && text !== undefined ? { text, ...(page !== undefined && { page }) } : [],
      ),
      hasPage: catalog.sourceOf(document.entry.id)?.adapter.detail !== undefined,
    }));

    const lists = catalog.lists();
    const notices = new Notices();
    notices.add(
      ...searchNotices(found, {
        isReading: lists.some(({ parts }) => parts?.isReading),
        names: input.documents !== undefined,
        term: input.term.trim(),
      }),
      ...documentNotices(shown, { lists, showsStanding: true }),
      notice,
    );
    notices.send(ctx);

    return {
      total: found.total,
      superseded_matches: found.supersededMatches,
      definitions: found.definitions.map(toRow),
      ...(found.headed.length > 0 && { sections_with_heading: found.headed.map(headedRow) }),
      ...(found.coverage && {
        similar_terms: found.similarTerms,
        similar_total: found.similarTotal,
        coverage: found.coverage.map(coverageRow),
        not_searched: found.notSearched.map(notSearchedRow),
      }),
      documents: shown.map(documentCard),
      ...(found.nextCursor !== undefined && { next_cursor: found.nextCursor }),
    };
  },

  format: (result) => [
    {
      type: 'text',
      text: blocks(
        line(fact('total', result.total), fact('superseded_matches', result.superseded_matches)),
        ...result.definitions.map(definitionLines),
        list([
          line(
            field(
              'similar_terms, other terms and not definitions of this one',
              codes('pass one as term', result.similar_terms),
            ),
            fact('similar_total', result.similar_total),
          ),
          ...coverageLines(result.coverage),
          ...notSearchedLines(result.not_searched),
        ]),
        result.sections_with_heading &&
          blocks(
            '**sections_with_heading**',
            list(
              result.sections_with_heading.map((row) =>
                line(sectionLine(row), ...standingParts(row)),
              ),
            ),
          ),
        ...result.documents.map((document) => card(document)),
        more(result.next_cursor),
      ),
    },
  ],
});
