/**
 * @fileoverview Finds documents by what the publishers' lists say of them: title, abstract, keywords, group, status, and date.
 * @module src/mcp-server/tools/definitions/standards-search-documents.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { BODIES, BODY_IDS } from '../../../domain/bodies.js';
import type { BodyId } from '../../../domain/model.js';
import { MAX_QUERY_WORDS } from '../../../domain/text.js';
import type {
  DocumentResult,
  DocumentResults,
  FilterName,
} from '../../../services/search/document-search.js';
import { getServices } from '../../../services/services.js';
import {
  blocks,
  code,
  codes,
  fact,
  line,
  link,
  list,
  more,
  standingParts,
} from '../render/lines.js';
import { callScope } from '../wire/call-scope.js';
import { standing, standingShape } from '../wire/document-card.js';
import {
  bodiesInput,
  cursorInput,
  flag,
  optionalChoice,
  optionalReferences,
  optionalText,
} from '../wire/inputs.js';
import { known } from '../wire/known.js';
import { clampLimit, limitInput } from '../wire/limits.js';
import {
  lateListNotices,
  Notices,
  noticeEnrichment,
  noticeTrailer,
  whenToCallAgain,
} from '../wire/notices.js';

const PAGE = { standard: 20, cap: 1000 };

const either = new Intl.ListFormat('en', { type: 'disjunction' });

const resultSchema = z
  .object({
    id: z.string().describe('The id to cite it by in other tools.'),
    title: z.string().describe('Its title.'),
    body: z.enum(BODY_IDS).describe('The publisher.'),
    published: z
      .string()
      .optional()
      .describe('When it was published: a year, a month, or a day. Absent when not known.'),
    group: z
      .string()
      .optional()
      .describe('Its working group, committee, or series. Absent when the publisher names none.'),
    ...standingShape,
    matched: z
      .enum(['all_words', 'some_words'])
      .optional()
      .describe(
        'Whether it has every word of query, or is what query is a name of, or has only some of the words. missing_words names the rest. Absent when the call has no query.',
      ),
    missing_words: z
      .array(z.string())
      .optional()
      .describe('The words and phrases of query that it does not have. Given for some_words.'),
    superseded_by: z
      .array(z.string())
      .describe(
        'What the publisher says replaced it, at the end of any chain: an id, or a title for a document this server does not carry. Empty when it names nothing, even for a document that is no longer current.',
      ),
    text: z
      .enum(['indexed', 'live', 'link_only'])
      .describe(
        'indexed: standards_search_sections searches its text. live: its text is read when a call asks for it. link_only: it has no text this server can read.',
      ),
    url: z.string().describe('Its address, for a person to open.'),
  })
  .describe('A document that matches, and whether it still stands.');

const outputSchema = z.object({
  total: z.number().describe('How many documents match, on all pages.'),
  total_some_words: z
    .number()
    .optional()
    .describe(
      'Given when no document has every word of query, so that total is 0 and results are documents with some of them: how many there are, on all pages.',
    ),
  results: z
    .array(resultSchema)
    .describe(
      'The documents, in the order that sort asks for. Those with only some of the words are ordered by how many they have, and then as sort asks.',
    ),
  next_cursor: z
    .string()
    .optional()
    .describe('Pass it as cursor for the next page. Absent on the last.'),
});

type Row = z.infer<typeof resultSchema>;

function toRow({ entry, missing, text }: DocumentResult, hasQuery: boolean): Row {
  const matched = missing.length > 0 ? ('some_words' as const) : ('all_words' as const);
  const { body, currency, group, id, published, title, url } = entry;
  return known({
    id,
    title,
    body,
    published,
    group,
    ...standing(currency),
    matched: hasQuery ? matched : undefined,
    missing_words: missing.length > 0 ? missing : undefined,
    superseded_by: currency.supersededBy.map((ref) => ref.document ?? ref.title),
    text,
    url,
  });
}

/** The arguments as a caller writes them. */
const ARGUMENTS: Readonly<Record<FilterName, string>> = {
  query: 'query',
  bodies: 'bodies',
  statuses: 'statuses',
  group: 'group',
  publishedAfter: 'published_after',
  publishedBefore: 'published_before',
  includeDrafts: 'include_drafts',
};

function emptyNotice({ backwardsDates, query, relaxed, totalSomeWords }: DocumentResults): string {
  const found = query
    ? totalSomeWords === undefined
      ? 'No title, abstract, or keyword matches.'
      : 'No document has all of these words in its title, abstract, or keywords. These have some of them, and missing_words names the rest.'
    : 'No document fits these filters.';
  if (backwardsDates) {
    return `${found} published_after (${backwardsDates.after}) is later than published_before (${backwardsDates.before}), so no date fits both.`;
  }
  if (relaxed) {
    const { total, without } = relaxed;
    return `${found} Without ${ARGUMENTS[without]} there ${total === 1 ? 'is' : 'are'} ${total}.`;
  }
  return query
    ? `${found} For wording inside a document, use standards_search_sections.`
    : `${found} Give words of a title in query instead.`;
}

/** What the counts and the gaps of a page mean for its reader. */
function searchNotices(
  found: DocumentResults,
  bodies: readonly BodyId[] = [],
): (string | undefined)[] {
  const {
    leftAtEnd,
    query,
    total,
    unknownGroup,
    unknownStatuses,
    unread,
    withoutStaleDrafts: stale,
  } = found;
  const publishers = either.format(bodies.map((body) => BODIES[body].name));
  return [
    total === 0 ? emptyNotice(found) : undefined,
    unknownGroup === undefined
      ? undefined
      : `No ${unknownGroup.scoped && bodies.length > 0 ? `${publishers} ` : ''}document has the group "${unknownGroup.group}". Groups are known for the IETF (httpbis), OASIS (mqtt), MCP (Standards Track), and OpenTelemetry (trace). For another publisher, give words of a title in query.`,
    ...unknownStatuses.map(
      (status) =>
        `No ${bodies.length > 0 ? `${publishers} ` : ''}document has the status "${status}". standards_list_reference with topic statuses lists them.`,
    ),
    stale > 0
      ? `${stale} expired, replaced, or withdrawn ${stale === 1 ? 'Internet-Draft also matches' : 'Internet-Drafts also match'}. Set statuses to Expired, Replaced, Withdrawn by Submitter, or Withdrawn by IETF to list them.`
      : undefined,
    ...unread.map(({ bodies: [body], error, list: name }) => {
      const which = body === undefined || body === name ? '' : ` "${name}"`;
      const publisher = body === undefined ? 'publisher' : BODIES[body].name;
      return `The ${publisher} list${which} ${error === undefined ? 'is still being read' : 'could not be read'}, so its documents are missing here. ${whenToCallAgain(error)}`;
    }),
    query && query.leftOut.length > 0
      ? `Only the first ${MAX_QUERY_WORDS} words were used. Left out: ${query.leftOut.join(' ')}`
      : undefined,
    leftAtEnd === undefined
      ? undefined
      : `This list ends here, with ${leftAtEnd} documents left. Add words or filters to reach the rest.`,
  ];
}

const resultLines = (row: Row): string =>
  blocks(
    `${code(row.id)}: ${link(row.title, row.url)}`,
    list([
      line(...standingParts(row), codes('superseded_by', row.superseded_by)),
      line(fact('matched', row.matched), codes('missing_words', row.missing_words)),
      line(
        fact('body', row.body),
        fact('published', row.published),
        fact('group', row.group),
        fact('text', row.text),
      ),
    ]),
  );

export const standardsSearchDocuments = tool('standards_search_documents', {
  title: 'Search standards documents',
  description:
    'Find standards documents by title, topic, working group, status, or date, including retired specs, and the Internet-Drafts and Notes that standards_search_sections leaves out. Expired, replaced, and withdrawn Internet-Drafts are listed only when statuses names them. Each row says whether the document is current, a draft, or replaced. Searches titles, abstracts, and keywords, not section text.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    query: optionalText(
      'Words from the title, abstract, or keywords, or phrases in double quotes. Two words side by side also match as one: web socket finds WebSocket. When no document has all of them, those with some are listed, the most words first. Words such as "the" and "of", and must, shall, should, and may, are not looked for outside a phrase. Needed unless bodies, statuses, group, or a date is given.',
    ),
    bodies: bodiesInput('Only documents of these publishers.'),
    statuses: optionalReferences(
      50,
      "Only documents with one of these statuses, in the publisher's own terms and in any case, such as Proposed Standard. standards_list_reference with topic statuses lists them.",
    ),
    group: optionalText(
      "Only documents of this group: an IETF working group (httpbis) or an OASIS committee (mqtt) by its short name, the type of an MCP proposal (Standards Track), or an OpenTelemetry specification area (trace). Other publishers' documents have none.",
    ),
    published_after: optionalText(
      'Only documents published on this date or later: YYYY, YYYY-MM, or YYYY-MM-DD. A document whose date is less precise matches when any day in it does.',
    ),
    published_before: optionalText(
      'Only documents published on this date or earlier, written and matched as in published_after.',
    ),
    include_drafts: flag(
      true,
      'false leaves out drafts, those that became RFCs included, since the RFC has a row of its own.',
    ),
    sort: optionalChoice(
      ['relevance', 'newest'],
      'relevance unless given, which puts the documents that query is a name of first (SMTP, TLS 1.3), then current published ones, and drafts by individuals last. Without a query it is always newest.',
    ),
    limit: limitInput(PAGE, 'documents'),
    cursor: cursorInput(),
  }),
  output: outputSchema,
  enrichment: noticeEnrichment,
  enrichmentTrailer: noticeTrailer,
  errors: [
    {
      reason: 'invalid_input',
      code: JsonRpcErrorCode.ValidationError,
      when: 'There is nothing to search by, a date does not exist, the query has no word, or limit is over the cap where the operator refuses that',
      recovery:
        'Correct the argument named in the message and call again. Give query or at least one of bodies, statuses, group, published_after, and published_before, and write a date as YYYY, YYYY-MM, or YYYY-MM-DD.',
      thrownBy: 'service',
    },
    {
      reason: 'invalid_cursor',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'The cursor is damaged, belongs to other arguments or another index, or a list has changed since the first page',
      recovery:
        'Repeat the call with the same arguments and no cursor to start again from the first page.',
      thrownBy: 'service',
    },
    {
      reason: 'source_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'No list of the publishers in question has ever been read, and none could be read now',
      recovery:
        'Wait a minute and call again. The message names the publisher that did not answer.',
      retryable: true,
      thrownBy: 'service',
    },
  ],

  async handler(input, ctx) {
    const { catalog, search } = getServices();
    const { limit, notice } = clampLimit(input.limit, PAGE, ctx);
    const found = await search.documents(
      {
        query: input.query,
        bodies: input.bodies,
        statuses: input.statuses,
        group: input.group,
        publishedAfter: input.published_after,
        publishedBefore: input.published_before,
        includeDrafts: input.include_drafts,
        sort: input.sort,
        limit,
        cursor: input.cursor,
      },
      callScope(ctx),
    );

    const notices = new Notices();
    notices.add(
      ...searchNotices(found, input.bodies),
      ...lateListNotices(
        found.results.map(({ entry }) => entry),
        catalog.lists(input.bodies),
      ),
      notice,
    );
    notices.send(ctx);

    return {
      total: found.total,
      ...(found.totalSomeWords !== undefined && { total_some_words: found.totalSomeWords }),
      results: found.results.map((result) => toRow(result, found.query !== undefined)),
      ...(found.nextCursor !== undefined && { next_cursor: found.nextCursor }),
    };
  },

  format: ({ next_cursor, results, total, total_some_words }) => [
    {
      type: 'text',
      text: blocks(
        line(fact('total', total), fact('total_some_words', total_some_words)),
        ...results.map(resultLines),
        more(next_cursor),
      ),
    },
  ],
});
