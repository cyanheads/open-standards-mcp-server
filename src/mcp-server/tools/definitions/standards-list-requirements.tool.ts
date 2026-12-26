/**
 * @fileoverview Lists the requirements that one standard states, in document order, with counts of what the method can't list.
 * @module src/mcp-server/tools/definitions/standards-list-requirements.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { nearestSections } from '../../../domain/address.js';
import { attributionFor } from '../../../domain/attribution.js';
import { confirmText, decodeTextCursor, encodeTextCursor } from '../../../domain/cursor.js';
import { keywordStrength } from '../../../domain/keywords.js';
import type { ParsedDocument, RequirementStrength, Statement } from '../../../domain/model.js';
import type { NotListedReason } from '../../../domain/statements.js';
import { MAX_QUERY_WORDS } from '../../../domain/text.js';
import {
  openOneDocument,
  readRest,
  type WholeDocument,
} from '../../../services/library/one-document.js';
import {
  type FilterName,
  type ListedStatement,
  listRequirements,
  profilesOf,
  type RequirementList,
  unreadPages,
} from '../../../services/requirements/requirement-list.js';
import { getServices } from '../../../services/services.js';
import { documentHash } from '../../../services/store/document-store.js';
import type { SearchQuery } from '../../../services/store/search-store.js';
import { card } from '../render/card.js';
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
  plain,
  sectionLine,
  sectionMisses,
} from '../render/lines.js';
import { quote, quoteIfAny } from '../render/quote.js';
import { callScope } from '../wire/call-scope.js';
import { documentCard, documentCardSchema, type ShownDocument } from '../wire/document-card.js';
import {
  cursorInput,
  optionalChoice,
  optionalChoices,
  optionalReferences,
  optionalText,
  versionInput,
} from '../wire/inputs.js';
import { known } from '../wire/known.js';
import { clampLimit, limitInput } from '../wire/limits.js';
import {
  documentNotices,
  Notices,
  noticeEnrichment,
  noticeTrailer,
  uncheckedText,
  unreadListNotices,
} from '../wire/notices.js';
import { settledDocument, unreadableDocument } from '../wire/one-text.js';
import {
  sectionMiss,
  sectionMissSchema,
  sectionName,
  sectionNameSchema,
  sectionStateShape,
} from '../wire/section-ref.js';
import { STRENGTHS, statementShape, wireStatement } from '../wire/statement.js';

const PAGE = { standard: 50, cap: 2000 };

const listed = new Intl.ListFormat('en');

const PROFILES = ['A', 'AA', 'AAA', 'low', 'moderate', 'high', 'privacy'] as const;

/** The keyword a caller filters by for each thing a sentence can ask for. */
const KEYWORDS = {
  must: 'MUST',
  must_not: 'MUST NOT',
  should: 'SHOULD',
  should_not: 'SHOULD NOT',
  may: 'MAY',
} as const satisfies Record<RequirementStrength, string>;

const BASES = [
  'marked',
  'numbered',
  'keyword',
  'undeclared',
  'control',
  'success_criterion',
] as const satisfies readonly Statement['basis'][];

/** Why something isn't in the list, in words. The two for pages that weren't read are in `unreadNote()`. */
const NOTES: Readonly<Record<Exclude<NotListedReason, 'unread_pages'>, string>> = {
  algorithm_steps:
    'Steps of an algorithm, which state requirements without a keyword. Read them with standards_get_sections.',
  informative_text:
    'Keyword sentences in sections, notes, and examples the document marks informative.',
  code_blocks:
    'Keywords inside code, grammar, or tables drawn in text, such as a comment that says a field MUST be present. Read these sections to check them.',
  lowercase_keywords:
    'Lowercase words that this document gives no special meaning, or that only describe a noun, as in "an optional name".',
  conformance_rules:
    'What a claim of conformance has to meet, stated outside the success criteria.',
  withdrawn: 'The publisher withdrew these and left them in place.',
  repeated_in_appendix: 'The same statements appear again in this appendix.',
  surrounding_text:
    'Keyword sentences in the paragraph that defines the keywords, and in contents, references, acknowledgements, and legal notices.',
};

const unreadNote = (isReading: boolean) =>
  isReading
    ? 'Pages that were not read in time, so their requirements are missing here. The read goes on, and calling again in a minute adds them.'
    : 'Pages that could not be read, so their requirements are missing here. Call again in a minute.';

const statementSchema = z
  .object({
    ...statementShape,
    basis: z
      .enum(BASES)
      .describe(
        'Why it counts as a requirement. marked: the author tagged the keyword. numbered: the publisher numbers it. keyword: it uses a keyword in the way the document defines. undeclared: the document defines no keywords, and the word stands in ordinary prose. control: a NIST control. success_criterion: a WCAG criterion.',
      ),
    level: sectionStateShape.level,
    ...sectionNameSchema.shape,
    anchor: z
      .string()
      .optional()
      .describe('The address of its paragraph. Absent when the paragraph has none.'),
    url: z.string().describe('A link to it.'),
  })
  .describe('One requirement.');

const countsSchema = z
  .object({
    must: z.number().describe('Statements with strength must.'),
    must_not: z.number().describe('Statements with strength must_not.'),
    should: z.number().describe('Statements with strength should.'),
    should_not: z.number().describe('Statements with strength should_not.'),
    may: z.number().describe('Statements with strength may.'),
  })
  .describe('How many statements match, by strength.');

const conventionSchema = z
  .object({
    declared: z
      .boolean()
      .describe('True when the document says how its requirement keywords are to be read.'),
    quote: z
      .string()
      .optional()
      .describe('Its own words on that. Absent when it says nothing of them.'),
    url: z.string().optional().describe('A link to those words. Given together with quote.'),
    lowercase_counts: z
      .boolean()
      .describe(
        'True when a lowercase must or should counts as a requirement here too. False when only capitals do.',
      ),
  })
  .describe('How the document defines its keywords.');

const notListedSchema = z
  .object({
    reason: z
      .enum([
        'algorithm_steps',
        'informative_text',
        'code_blocks',
        'lowercase_keywords',
        'conformance_rules',
        'withdrawn',
        'repeated_in_appendix',
        'surrounding_text',
        'unread_pages',
      ])
      .describe('Why it is not in statements.'),
    count: z
      .number()
      .optional()
      .describe(
        'How many there are: steps for algorithm_steps, blocks for code_blocks, words for lowercase_keywords, sections and struck sentences for withdrawn, pages for unread_pages, and sentences for the others. Absent when nobody knows.',
      ),
    count_with_words: z
      .number()
      .optional()
      .describe(
        'How many of them have the words of contains, themselves or in what introduces them. Above 0, a rule on it can stand there. Given when the call has contains and count is known.',
      ),
    note: z.string().describe('What it is, and how to see it.'),
    sections: z
      .array(z.string())
      .optional()
      .describe(
        'The addresses of the sections it is in, for standards_get_sections. When the call has contains, only of those counted in count_with_words, and absent when there are none. On the first page only.',
      ),
  })
  .describe('Something that can hold requirements and is not in statements.');

const outputSchema = z.object({
  document: z.string().describe('The id of the document that was read.'),
  version: z
    .string()
    .optional()
    .describe('The version of the text. Absent when the document has no text to read.'),
  total: z
    .number()
    .optional()
    .describe(
      'Statements that match, on all pages. Absent when the document has no text to read, so that nobody knows.',
    ),
  total_unfiltered: z
    .number()
    .optional()
    .describe(
      'Statements in the whole document, without sections, contains, keywords, and profile. Absent when the document has no text to read.',
    ),
  counts: countsSchema
    .optional()
    .describe(
      'Statements that match, by strength, on all pages. Absent when the document has no text to read.',
    ),
  statements: z
    .array(statementSchema)
    .describe('The requirements that match, in the order of the document.'),
  not_listed: z
    .array(notListedSchema)
    .describe(
      'What this method leaves out and can hold requirements. Its counts cover the sections the call names, or the whole document, whatever contains, keywords, and profile say, and count_with_words says how much of it has the words of contains. Read it before concluding that something is not required.',
    ),
  convention: conventionSchema
    .optional()
    .describe(
      'How the document defines its keywords. Absent when the document has no text to read.',
    ),
  not_found: z
    .array(sectionMissSchema)
    .describe('Addresses that led to no section. Empty when all of them did.'),
  documents: z.array(documentCardSchema).describe('The document, once.'),
  next_cursor: z
    .string()
    .optional()
    .describe('Pass it as cursor for the next page. Absent on the last.'),
});

type Row = z.infer<typeof statementSchema>;
type NotListedRow = z.infer<typeof notListedSchema>;

const toRow = (statement: ListedStatement): Row =>
  known({
    ...wireStatement(statement),
    basis: statement.basis,
    level: statement.section.conformanceLevel,
    ...sectionName(statement.section),
    anchor: statement.anchor,
    url: statement.url,
  });

const conventionOf = ({ convention }: ParsedDocument) =>
  known({
    declared: convention !== undefined,
    quote: convention?.quote,
    url: convention?.url,
    lowercase_counts: convention === undefined || convention.caseRule === 'any',
  });

/** What is missing from the list, by reason. */
function notListedRows(
  { notListed }: RequirementList,
  { document, entry, isReading }: WholeDocument,
  isFirstPage: boolean,
): NotListedRow[] {
  const rows = notListed.flatMap((row): NotListedRow[] => {
    const { count, having, reason } = row;
    if (reason === 'unread_pages') return [];
    const { sections } = having ?? row;
    return [
      known({
        reason,
        count,
        count_with_words: having?.count,
        note: NOTES[reason],
        sections: isFirstPage && sections.length > 0 ? sections : undefined,
      }),
    ];
  });
  if (!document.partial) return rows;
  const count = unreadPages(document, entry);
  return [...rows, known({ reason: 'unread_pages' as const, count, note: unreadNote(isReading) })];
}

/** A document as `documents` of the searches takes it. */
const citedAs = ({ entry, version }: Pick<WholeDocument, 'entry' | 'version'>) =>
  version ? `${entry.id}@${version.version}` : entry.id;

/** What `not_listed` holds, and whether that has the words the call asks for. */
function gapsNote(notListed: RequirementList['notListed'], isPartial: boolean): string {
  const having = notListed.flatMap(({ having: { count = 0 } = {}, reason }) =>
    count > 0 ? [{ count, reason }] : [],
  );
  const names = 'not_listed names what this list cannot show';
  if (having.length > 0) {
    const has = having.length === 1 && having[0]?.count === 1 ? 'has' : 'have';
    const which = listed.format(having.map(({ count, reason }) => `${count} of its ${reason}`));
    return `${names}, and ${which} ${has} these words: read the sections it names.`;
  }
  // Nobody knows what is on the pages that weren't read.
  const isSilent = !isPartial && notListed.some((each) => each.having !== undefined);
  return isSilent
    ? 'not_listed counts what this list cannot show, and nothing there has these words.'
    : `${names}.`;
}

/** What to know about a call that nothing fits: how many there are in all, and what to change to see some of them. */
function emptyNotices(
  { notListed, remedy, totalUnfiltered }: RequirementList,
  {
    contains,
    isAlone,
    names,
  }: {
    contains: string | undefined;
    /** The call has one filter. */
    isAlone: boolean;
    names: Record<FilterName, string>;
  },
  opened: WholeDocument,
): (string | undefined)[] {
  if (!remedy) return [];
  const { id } = opened.entry;
  const { partial } = opened.document;
  const hasGaps = notListed.length > 0 || partial;
  const gaps = hasGaps ? `${gapsNote(notListed, partial)} ` : '';
  const elsewhere = `${gaps}For any mention at all, use standards_search_sections with documents set to ${citedAs(opened)}.`;
  const inPages = `In the pages of ${id} that were read,`;
  if (totalUnfiltered === 0) {
    const none = partial ? `${inPages} no sentence` : `No sentence of ${id}`;
    return [`${none} is one that this method lists as a requirement. ${elsewhere}`];
  }
  const none = partial
    ? `${inPages} no requirement statement`
    : `No requirement statement in ${id}`;
  const what =
    contains === undefined
      ? 'fits this call'
      : `${isAlone ? '' : 'that fits the rest of this call '}contains "${contains}"`;
  return [
    `${none} ${what}. ${partial ? 'They have' : 'It has'} ${totalUnfiltered} in all. ${elsewhere}`,
    ...remedy.words.map(({ count, word }) =>
      count === 1 ? `1 contains "${word}".` : `${count} contain "${word}".`,
    ),
    // Without its only filter a call gives the total, which is said already.
    ...(isAlone ? [] : remedy.without).map(
      ({ count, filter }) =>
        `Without ${names[filter]} there ${count === 1 ? 'is' : 'are'} ${count}.`,
    ),
    remedy.alone.length > 0
      ? `Leaving out one filter does not help. By itself, ${listed.format(remedy.alone.map(({ count, filter }) => `${names[filter]} finds ${count}`))}.`
      : undefined,
  ];
}

/** Statements that a word in quotes keeps out, since they have it in another form. */
function otherFormsNotice(
  { otherForms }: RequirementList,
  { asWritten }: SearchQuery,
): string | undefined {
  if (otherForms === 0) return;
  const words = listed.format(asWritten.map((word) => `"${word}"`));
  const more =
    otherForms === 1
      ? '1 more statement that fits this call has'
      : `${otherForms} more statements that fit this call have`;
  return `${more} another form of ${words}. Without the quotes ${otherForms === 1 ? 'it is' : 'they are'} listed too.`;
}

/** Words of `contains` that were not looked for. */
function leftOutNotices(
  contains: string,
  { leftOut, unsearchable }: SearchQuery,
): (string | undefined)[] {
  const signs = contains
    .split(/["\s]+/)
    .filter((word) => word !== '' && !/[\p{L}\p{N}]/u.test(word));
  const dropped = [...new Set([...signs, ...unsearchable])];
  return [
    dropped.length > 0
      ? `${listed.format(dropped.map((word) => `"${word}"`))} ${dropped.length === 1 ? 'has' : 'have'} no letter or digit to look for, so ${dropped.length === 1 ? 'it was' : 'they were'} left out of contains.`
      : undefined,
    leftOut.length > 0
      ? `Only the first ${MAX_QUERY_WORDS} words of contains were used. Left out: ${leftOut.join(' ')}`
      : undefined,
  ];
}

/** What kept a named section, or a page, from being listed. */
function missingNotices(opened: WholeDocument): (string | undefined)[] {
  const { document, entry, lookups } = opened;
  const absent = lookups.filter(({ places }) => places.length === 0);
  const [is, their, them] = absent.length === 1 ? ['was', 'its', 'it'] : ['were', 'their', 'them'];
  return [
    absent.length > 0
      ? `${absent.length} of the sections ${is} not found, so ${their} requirements are missing here. not_found names ${them}.`
      : undefined,
    document.partial
      ? `Not every page of ${entry.id} was read, so requirements can be missing here. unread_pages in not_listed says more.`
      : undefined,
  ];
}

/** Whether the sentences count although nothing in the document says so. */
function undeclaredNotice(
  statements: readonly Statement[],
  { entry: { id } }: WholeDocument,
): string | undefined {
  const undeclared = statements.filter(({ basis }) => basis === 'undeclared').length;
  if (undeclared === 0) return;
  const which =
    undeclared === statements.length ? 'These sentences' : 'Those whose basis is undeclared';
  return `${id} does not say what must, shall, or should mean. ${which} use the words in ordinary prose.`;
}

const statementLines = (row: Row): string =>
  blocks(
    line(
      sectionLine(row),
      fact('strength', row.strength),
      codes('keywords', row.keywords),
      fact('basis', row.basis),
      field('requirement_id', row.requirement_id && code(row.requirement_id)),
      fact('level', row.level),
      field('anchor', row.anchor && code(row.anchor)),
      fact('page', row.page),
    ),
    ...row.context.map((text) => quote('context', text)),
    quote('statement', row.text),
  );

export const standardsListRequirements = tool('standards_list_requirements', {
  title: 'List the requirements of a standard',
  description:
    'List the requirements a standard states, in document order: each sentence with a keyword such as MUST or SHOULD, each NIST control statement, or each WCAG success criterion. Use it to settle "does the spec require…", because it finds rules that sit away from the obvious section and shows when no statement mentions something. Narrow by words, sections, keyword, or profile (WCAG A, AA, AAA; SP 800-53 low, moderate, high, privacy). Reports what the text says and does not judge conformance. not_listed names requirements this method cannot see.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    document: z
      .string()
      .describe(
        'One citation: RFC 9110, WCAG 2.2, SP 800-53, a spec URL, or an id from another result. A section in it (RFC 9110 §15.6.4) works like sections.',
      ),
    version: versionInput(),
    sections: optionalReferences(
      200,
      'Addresses to list the requirements of, with everything nested under them: 15.6.4, an anchor, a heading, AC-2(3), 1.4.11. Leave it out for the whole document.',
    ),
    contains: optionalText(
      'Words the statement, or the sentence that introduces it, must have, every one of them and in any form: cache also finds caching. One word in double quotes has to stand there as written, in any case: "origin" does not find original. Put a phrase in double quotes too, and its words match in any form. Words such as "the" and "of" are not looked for outside a phrase.',
    ),
    keywords: optionalChoices(
      Object.values(KEYWORDS),
      'Only statements with one of these. Each stands for all words that ask for the same: MUST also finds SHALL and REQUIRED, SHOULD finds RECOMMENDED, and MAY finds OPTIONAL. A sentence with MUST and MAY is found by both. Leave it out for all.',
      (word) => {
        const strength = keywordStrength(word.trim().replaceAll('_', ' '));
        return strength && KEYWORDS[strength];
      },
    ),
    profile: optionalChoice(
      PROFILES,
      'Only statements in this profile. AA includes level A, as a claim of AA has to. Leave it out for all, and for any document but WCAG and SP 800-53.',
    ),
    limit: limitInput(PAGE, 'statements'),
    cursor: cursorInput(),
  }),
  output: outputSchema,
  enrichment: noticeEnrichment,
  enrichmentTrailer: noticeTrailer,
  errors: [
    {
      reason: 'invalid_input',
      code: JsonRpcErrorCode.ValidationError,
      when: 'document is blank, contains has no word to look for, the document does not have the profile, or limit is over the cap where the operator refuses that',
      recovery:
        'Correct the argument named in the message and call again. standards_list_reference with topic references shows how to write a citation.',
    },
    {
      reason: 'invalid_cursor',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'The cursor is damaged, belongs to other arguments, or the document has changed since the first page',
      recovery:
        'Repeat the call with the same arguments and no cursor to start again from the first page.',
      thrownBy: 'service',
    },
    {
      reason: 'document_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'The reference or the version matches nothing',
      recovery:
        'Look the document up with standards_search_documents, then pass the id it returns.',
      thrownBy: 'service',
    },
    {
      reason: 'ambiguous_document',
      code: JsonRpcErrorCode.Conflict,
      when: 'The reference names several documents, and this tool reads one',
      recovery:
        'Pass one of the ids listed in the message. standards_get_documents describes each of them.',
      thrownBy: 'service',
    },
    {
      reason: 'source_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: "The publisher's site failed or was too slow, and nothing usable is stored",
      recovery:
        'Wait a minute and call again. The message names the publisher that did not answer.',
      retryable: true,
      thrownBy: 'service',
    },
  ],

  async handler(input, ctx) {
    const { contains, document: reference, keywords, profile, sections, version } = input;
    if (reference.trim() === '') {
      throw ctx.fail('invalid_input', 'document is blank. It takes one citation.');
    }
    const { limit, notice } = clampLimit(input.limit, PAGE, ctx);
    const args = { document: reference, version, sections, contains, keywords, profile };
    const walk =
      input.cursor === undefined
        ? undefined
        : decodeTextCursor('standards_list_requirements', args, input.cursor);

    const services = getServices();
    const { catalog, words } = services;
    const query = contains === undefined ? undefined : words.query(contains);
    if (query?.terms.length === 0) {
      throw ctx.fail('invalid_input', `contains has no word to look for: ${contains}`, {
        recovery: { hint: 'Give contains a word with letters or digits, or leave it out.' },
      });
    }
    const scope = callScope(ctx);
    const named = await openOneDocument({ reference, sections, version }, services, scope);
    // What is nested in a named section can be on another page, and a count of all requirements needs all of them.
    const opened = settledDocument(
      named.state === 'open' ? await readRest(named, services.library, scope) : named,
      { reference, version },
      ctx.fail,
    );
    const { entry } = opened;
    const hasPage = catalog.sourceOf(entry.id)?.adapter.detail !== undefined;
    const notices = new Notices();
    const lists = { lists: catalog.lists(), showsStanding: false };
    if (opened.state === 'unreadable') {
      const shown = unreadableDocument(opened, hasPage);
      notices.add(
        ...unreadListNotices(opened.unreadLists),
        ...documentNotices([shown], lists),
        `An empty list says nothing here of what ${entry.id} requires.`,
        notice,
      );
      notices.send(ctx);
      return {
        document: entry.id,
        statements: [],
        not_listed: [],
        not_found: [],
        documents: [documentCard(shown)],
      };
    }

    const { document, index, lookups, stored } = opened;
    const profiles = profilesOf(document);
    if (profile !== undefined && !profiles.includes(profile)) {
      throw ctx.fail(
        'invalid_input',
        profiles.length === 0
          ? `${entry.id} has no profiles, so profile ${profile} selects nothing in it.`
          : `${entry.id} has no profile ${profile}. It has ${listed.format(profiles)}.`,
        {
          recovery: {
            hint:
              profiles.length === 0
                ? 'Leave profile out. keywords and contains narrow the list of any document.'
                : `Pass one of these as profile, or leave it out: ${profiles.join(', ')}.`,
          },
        },
        { literals: profiles },
      );
    }
    const mark = {
      id: entry.id,
      version: document.version,
      hash: stored?.hash ?? documentHash(document),
    };
    const [before] = walk?.texts ?? [];
    if (before) confirmText(before, mark);

    const found = listRequirements(
      document,
      {
        contains: query,
        profile,
        sections: lookups.length === 0 ? undefined : lookups.flatMap(({ places }) => places),
        strengths: keywords?.flatMap((keyword) => keywordStrength(keyword) ?? []),
      },
      words,
    );
    const offset = walk?.offset ?? 0;
    const page = found.statements.slice(offset, offset + limit);
    const next = offset + limit < found.statements.length ? offset + limit : undefined;
    const shown: ShownDocument = {
      entry,
      attribution: attributionFor(entry, document),
      blocks: page.flatMap(({ context, page: at, text }) =>
        [...context, text].map((words) => known({ text: words, page: at })),
      ),
      currency: opened.currency,
      document,
      hasPage,
      ...(stored && { stored }),
      ...(opened.version && { version: opened.version }),
    };

    const { miss, otherVersion, unreadLists } = opened;
    const names: Record<FilterName, string> = {
      contains: 'contains',
      profile: 'profile',
      sections: sections ? 'sections' : 'the section in document',
      strengths: 'keywords',
    };
    const filters = [contains, keywords, profile, lookups.length > 0 || undefined];
    const isAlone = filters.filter((filter) => filter !== undefined).length === 1;
    notices.add(
      otherVersion && `Read version ${otherVersion.read}. The reference said ${otherVersion.said}.`,
      ...unreadListNotices(unreadLists),
      ...missingNotices(opened),
      ...emptyNotices(found, { contains, isAlone, names }, opened),
      query && otherFormsNotice(found, query),
      ...(query && contains !== undefined ? leftOutNotices(contains, query) : []),
      undeclaredNotice(found.statements, opened),
      ...documentNotices([shown], lists),
      miss && uncheckedText(opened),
      notice,
    );
    notices.send(ctx);

    return known({
      document: entry.id,
      version: document.version,
      total: found.statements.length,
      total_unfiltered: found.totalUnfiltered,
      counts: found.counts,
      statements: page.map(toRow),
      not_listed: notListedRows(found, opened, walk === undefined),
      convention: conventionOf(document),
      not_found: lookups
        .filter(({ places }) => places.length === 0)
        .map(({ given, isUnread, locator }) =>
          sectionMiss(
            given,
            isUnread ? 'not_read' : 'not_in_document',
            nearestSections(index, locator),
          ),
        ),
      documents: [documentCard(shown)],
      next_cursor:
        next === undefined
          ? undefined
          : encodeTextCursor('standards_list_requirements', args, { offset: next, texts: [mark] }),
    });
  },

  format: (result) => {
    const { convention, counts } = result;
    return [
      {
        type: 'text',
        text: blocks(
          line(
            `document: ${code(result.document)}`,
            fact('version', result.version),
            fact('total', result.total ?? 'unknown'),
            fact('total_unfiltered', result.total_unfiltered ?? 'unknown'),
          ),
          counts &&
            `counts: ${STRENGTHS.map((strength) => `${counts[strength]} ${strength}`).join(', ')}`,
          convention &&
            line(
              fact('convention declared', convention.declared),
              fact('lowercase_counts', convention.lowercase_counts),
              convention.url !== undefined && link('where it says so', convention.url),
            ),
          quoteIfAny("convention quote: the document's own words", convention?.quote),
          ...result.statements.map(statementLines),
          list([
            ...result.not_listed.map((row) =>
              line(
                fact('not_listed', row.reason),
                fact('count', row.count ?? 'unknown'),
                fact('count_with_words', row.count_with_words),
                plain(row.note),
                codes('sections', row.sections),
              ),
            ),
            ...sectionMisses(result.not_found),
          ]),
          ...result.documents.map((document) => card(document)),
          more(result.next_cursor),
        ),
      },
    ];
  },
});
