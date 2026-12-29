/**
 * @fileoverview Finds the sections of standards that contain some words, and says how much was searched.
 * @module src/mcp-server/tools/definitions/standards-search-sections.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { BODIES } from '../../../domain/bodies.js';
import { parseReference } from '../../../domain/reference/parse.js';
import { MAX_QUERY_WORDS } from '../../../domain/text.js';
import type { BodyCoverage } from '../../../services/search/search-reads.js';
import type { SectionResult, SectionResults } from '../../../services/search/search-service.js';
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
  list,
  more,
  pathPart,
  sectionLine,
  standingParts,
} from '../render/lines.js';
import { blockLabel, quote } from '../render/quote.js';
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
  isOlderVersion,
  shownVersion,
  standing,
  standingShape,
} from '../wire/document-card.js';
import { bodiesInput, cursorInput, flag, optionalReferences } from '../wire/inputs.js';
import { known } from '../wire/known.js';
import { clampLimit, limitInput } from '../wire/limits.js';
import { documentNotices, Notices, noticeEnrichment, noticeTrailer } from '../wire/notices.js';
import { blockSchema, sectionRef, sectionRefSchema, wireBlock } from '../wire/section-ref.js';

const PAGE = { standard: 10, cap: 500 };
/** How many publishers the notice names of those that weren't searched whole. */
const MOST_NAMED = 3;

const listed = new Intl.ListFormat('en');

const passageSchema = z
  .object({
    ...blockSchema.pick({
      kind: true,
      label: true,
      informative: true,
      anchor: true,
      page: true,
      merged_cells: true,
    }).shape,
    text: z
      .string()
      .describe(
        "The publisher's words, exactly: the block with the most of the words searched for, or the part of it that has the most.",
      ),
    whole: z
      .boolean()
      .describe(
        'False when text is only part of a longer block. standards_get_sections returns all of it.',
      ),
  })
  .describe('The text of the section where the words are.');

const resultSchema = z
  .object({
    ...sectionRefSchema.shape,
    version: z
      .string()
      .optional()
      .describe(
        'The version of the document this text is from, when that is not the latest. standards_get_sections needs it in version to read the same text.',
      ),
    path: z.array(z.string()).describe('The headings above it, outermost first.'),
    anchor: z
      .string()
      .optional()
      .describe('Its fragment on the page of the document. Absent when it has none.'),
    informative: z
      .boolean()
      .describe(
        'True when the document marks the whole section as not normative. The passage has a mark of its own.',
      ),
    ...standingShape,
    matched: z
      .enum(['all_words', 'some_words'])
      .describe(
        'Whether it has every word searched for or only some. missing_words names the rest.',
      ),
    missing_words: z
      .array(z.string())
      .describe('The words and phrases searched for that it does not have. Empty for all_words.'),
    keywords: z
      .array(z.string())
      .describe(
        'Requirement keywords in its normative text, as written. Empty when it states nothing with one, which does not mean it requires nothing.',
      ),
    passage: passageSchema
      .optional()
      .describe(
        'Where the words stand, or the first text of the section when only its headings have them. Absent when the section is a heading without text.',
      ),
  })
  .describe('A section that matches.');

const outputSchema = z.object({
  searched_for: z
    .array(z.string())
    .describe(
      'The words and phrases that were searched for. Words such as "the" and "of", and must, shall, should, and may, are left out while others remain.',
    ),
  total: z.number().describe('Sections with every word, on all pages.'),
  total_some_words: z
    .number()
    .describe(
      'Sections with some of the words, on all pages. They come after those with every word.',
    ),
  superseded_matches: z
    .number()
    .describe(
      'More sections with every word, left out because their documents are no longer current.',
    ),
  results: z.array(resultSchema).describe('The best matches first.'),
  coverage: z
    .array(coverageSchema)
    .optional()
    .describe('How much was searched, one row for each publisher. On the first page only.'),
  not_searched: z
    .array(notSearchedSchema)
    .optional()
    .describe('Documents that were wanted and could not be searched. On the first page only.'),
  documents: z.array(documentCardSchema).describe('The documents that results are from.'),
  next_cursor: z
    .string()
    .optional()
    .describe('Pass it as cursor for the next page. Absent on the last.'),
});

type Row = z.infer<typeof resultSchema>;

function toRow(result: SectionResult): Row {
  const { document, keywords, missing, passage, path, section } = result;
  // Whether a document has a page of its own doesn't bear on which version was read.
  const shown = { ...document, hasPage: false };
  return known({
    ...sectionRef(document.entry.id, section),
    version: isOlderVersion(shown) ? shownVersion(shown) : undefined,
    path,
    anchor: section.anchor,
    informative: section.informative,
    ...standing(document.currency),
    matched: missing.length === 0 ? ('all_words' as const) : ('some_words' as const),
    missing_words: missing,
    keywords,
    passage: passage && toPassage(passage, section),
  });
}

function toPassage(
  { block, text, whole }: NonNullable<SectionResult['passage']>,
  section: SectionResult['section'],
): NonNullable<Row['passage']> {
  const { anchor, informative, kind, label, merged_cells, page } = wireBlock(block, section);
  return known({
    kind,
    label,
    informative,
    anchor,
    page,
    merged_cells: whole ? merged_cells : undefined,
    text,
    whole,
  });
}

/** What one publisher's row of `coverage` leaves open, for a row that isn't complete. */
function coverageSentence({
  body,
  documents,
  indexed,
  isListed,
  readNow,
  unreadable,
}: BodyCoverage) {
  const { name } = BODIES[body];
  if (!isListed) {
    const noun = indexed === 1 ? 'document' : 'documents';
    return `Searched ${indexed} ${name} ${noun}. How many there are is not known, because a list of them has not been read.`;
  }
  const now = readNow > 0 ? `, ${readNow} of them read just now` : '';
  const without =
    unreadable > 0 ? ` ${unreadable} of the others have no text this server can read.` : '';
  const old = indexed === documents ? ' Some have changed and wait to be read again.' : '';
  return `Searched ${indexed} of ${documents} ${name} documents${now}.${without}${old}`;
}

/** The publishers with the most left out, in a sentence each. */
function coverageNotices(coverage: readonly BodyCoverage[]): string[] {
  const leftOut = ({ documents, indexed, isListed }: BodyCoverage) =>
    isListed ? documents - indexed : Number.MAX_SAFE_INTEGER;
  const open = coverage
    .filter(({ isComplete }) => !isComplete)
    .sort((a, b) => leftOut(b) - leftOut(a));
  if (open.length === 0) return [];
  const others = open.length - MOST_NAMED;
  const canRead = open.some(
    ({ documents, indexed, isListed, unreadable }) => !isListed || indexed + unreadable < documents,
  );
  return [
    ...open.slice(0, MOST_NAMED).map(coverageSentence),
    ...(others > 0
      ? [
          `${others} more ${others === 1 ? 'publisher was' : 'publishers were'} not searched whole; coverage has the counts.`,
        ]
      : []),
    ...(canRead ? ['Name a document in documents to have it searched now.'] : []),
  ];
}

/** What to do with a query that cites documents. One that is a citation and nothing else asks for the text and not for a search. */
function citationNotice(query: string, { cited }: SectionResults): string | undefined {
  if (cited.length === 0) return;
  const ids = listed.format(cited.map(({ id }) => id));
  const citation = parseReference(query);
  if (citation && citation.target.kind !== 'name') {
    if (citation.locator) {
      return `"${query}" is a citation. standards_get_sections with document set to it returns that section.`;
    }
    return cited.length === 1
      ? `"${query}" is a citation of ${ids}. standards_get_documents describes it, and standards_get_sections reads it.`
      : `"${query}" is a citation of ${ids}. standards_get_documents describes them, and standards_get_sections reads each by its id.`;
  }
  return cited.length === 1
    ? `${ids} is a document. To search only inside it, pass it in documents.`
    : `${ids} are documents. To search only inside them, pass them in documents.`;
}

/** What the counts and the gaps of a page mean for its reader. `names`: whether the call names documents. */
function searchNotices(found: SectionResults, names: boolean): (string | undefined)[] {
  const { coverage = [], leftAtEnd, notSearched, query, supersededMatches, unindexed } = found;
  const { total, totalSomeWords } = found;
  const missed = notSearched.length;
  const isEmpty = total === 0 && totalSomeWords === 0;
  const hasSearched = coverage.some(({ indexed }) => indexed > 0);
  return [
    total === 0 && totalSomeWords > 0
      ? 'No section contains all of these words. These contain some of them; missing_words names the rest.'
      : undefined,
    isEmpty && hasSearched
      ? `No section searched contains these words. This does not show that no standard covers it. Try fewer or other words, or ${names ? 'leave out documents to search everything in the index' : 'find the document with standards_search_documents and name it in documents'}.`
      : undefined,
    isEmpty && !hasSearched ? 'No text was searched, so this page shows nothing.' : undefined,
    // One that was tried and could not be read is in not_searched, with what to do about it.
    ...unindexed
      .filter(({ id }) => notSearched.every(({ reference }) => reference !== id))
      .map(
        ({ id, title }) =>
          `${title} (${id}) is not in the index. Open it with standards_get_sections.`,
      ),
    query.leftOut.length > 0
      ? `Only the first ${MAX_QUERY_WORDS} words were used. Left out: ${query.leftOut.join(' ')}`
      : undefined,
    supersededMatches > 0
      ? `${supersededMatches} more ${supersededMatches === 1 ? 'section matches' : 'sections match'} in documents that are no longer current. Set include_superseded to see them.`
      : undefined,
    missed > 0
      ? names
        ? `${missed} of the named documents could not be searched; not_searched says why.`
        : `${missed} ${missed === 1 ? 'document' : 'documents'} likely to match could not be read; not_searched says why.`
      : undefined,
    ...(names ? [] : coverageNotices(coverage)),
    leftAtEnd === undefined
      ? undefined
      : `This list ends here, with ${leftAtEnd} sections left. Add words, or name documents or bodies, to reach the rest.`,
  ];
}

const resultLines = (row: Row): string =>
  blocks(
    sectionLine(row),
    list([
      line(...standingParts(row), fact('version', row.version)),
      line(fact('matched', row.matched), codes('missing_words', row.missing_words)),
      line(
        fact('informative', row.informative),
        field('anchor', row.anchor && code(row.anchor)),
        codes('keywords', row.keywords),
      ),
      pathPart(row.path),
    ]),
    row.passage &&
      quote(
        line(blockLabel(row.passage), !row.passage.whole && 'whole: false, part of a longer block'),
        row.passage.text,
      ),
  );

export const standardsSearchSections = tool('standards_search_sections', {
  title: 'Search standards text',
  description:
    'Search the text of technical standards and return the sections that match, each with a passage, a link to the clause, and whether the document is still current. Covers RFCs, W3C, WHATWG, NIST, OASIS, ECMAScript, OpenID, OpenAPI, JSON Schema, GraphQL, MCP, CloudEvents, OCI, CommonMark, and OpenTelemetry. Internet-Drafts, W3C Notes, OASIS Committee Specifications, and some other drafts and older editions are searched only when named in documents. Sections containing every word come first, ordered by BM25 with headings weighted above text, then sections containing some of them. Naming the spec in the query helps. Read a result in full with standards_get_sections. To settle whether a spec requires something, follow with standards_list_requirements, since the rule often sits in another section.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    query: z
      .string()
      .describe(
        `Words, or phrases in double quotes. Word forms match (retry, retries), in quotes too. Words such as "the" and "of", and must, shall, should, and may, are not looked for outside a phrase, since the clause that answers a question can word its rule otherwise. The first ${MAX_QUERY_WORDS} of the others count.`,
      ),
    bodies: bodiesInput('Search only these publishers. Not used when documents is given.'),
    documents: optionalReferences(
      100,
      'Search only inside these documents, current or not, cited as people write them: RFC 9110, WCAG 2.2. The first 25 are searched, and read live when they are not in the index.',
    ),
    include_superseded: flag(
      false,
      'Also return sections of documents that were replaced, withdrawn, or expired. Not used when documents is given.',
    ),
    limit: limitInput(PAGE, 'sections'),
    cursor: cursorInput(),
  }),
  output: outputSchema,
  enrichment: noticeEnrichment,
  enrichmentTrailer: noticeTrailer,
  errors: [
    {
      reason: 'invalid_input',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The query has no word to search for, or limit is over the cap where the operator refuses that',
      recovery:
        'Correct the argument named in the message and call again. query needs a word with a letter or a digit in it.',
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
    const { catalog, search } = getServices();
    const { limit, notice } = clampLimit(input.limit, PAGE, ctx);
    const found = await search.sections(
      {
        query: input.query,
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
      blocks: found.results.flatMap(({ document: of, passage }) =>
        of === document && passage ? { ...passage.block, text: passage.text } : [],
      ),
      hasPage: catalog.sourceOf(document.entry.id)?.adapter.detail !== undefined,
    }));

    const notices = new Notices();
    notices.add(
      citationNotice(input.query, found),
      ...searchNotices(found, input.documents !== undefined),
      ...documentNotices(shown, { lists: catalog.lists(), showsStanding: true }),
      notice,
    );
    notices.send(ctx);

    return {
      searched_for: found.query.terms.map(({ text }) => text),
      total: found.total,
      total_some_words: found.totalSomeWords,
      superseded_matches: found.supersededMatches,
      results: found.results.map(toRow),
      ...(found.coverage && {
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
        line(
          fact('total', result.total),
          fact('total_some_words', result.total_some_words),
          fact('superseded_matches', result.superseded_matches),
          codes('searched_for', result.searched_for),
        ),
        ...result.results.map(resultLines),
        list([...coverageLines(result.coverage), ...notSearchedLines(result.not_searched)]),
        ...result.documents.map((document) => card(document)),
        more(result.next_cursor),
      ),
    },
  ],
});
