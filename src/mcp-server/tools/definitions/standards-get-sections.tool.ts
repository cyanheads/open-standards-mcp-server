/**
 * @fileoverview Reads sections of one standard word for word, with their errata and where a replaced text is now.
 * @module src/mcp-server/tools/definitions/standards-get-sections.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { nearestSections } from '../../../domain/address.js';
import { attributionFor, dueLegalNotice } from '../../../domain/attribution.js';
import { BODIES } from '../../../domain/bodies.js';
import { currencyFor } from '../../../domain/currency.js';
import { confirmText, decodeTextCursor, encodeTextCursor } from '../../../domain/cursor.js';
import type { Erratum } from '../../../domain/model.js';
import {
  childrenOf,
  type PageRow,
  pageOf,
  pathOf,
  spansOf,
  wholeText,
} from '../../../domain/reading.js';
import {
  type CurrentSections,
  findCurrentSections,
  uncheckedNote,
} from '../../../services/library/current-sections.js';
import {
  type DocumentErrata,
  isAccepted,
  placeErrata,
  readErrata,
} from '../../../services/library/document-errata.js';
import {
  endsWithPage,
  type Lookup,
  type OneDocument,
  openOneDocument,
  readRest,
} from '../../../services/library/one-document.js';
import { getServices, type Services } from '../../../services/services.js';
import type { CallScope } from '../../../services/sources/source-adapter.js';
import { documentHash } from '../../../services/store/document-store.js';
import { card } from '../render/card.js';
import { errataCountLine, erratumLines } from '../render/errata.js';
import {
  blocks,
  code,
  codes,
  currentSections,
  fact,
  line,
  list,
  more,
  pathPart,
  sectionLine,
  sectionMisses,
} from '../render/lines.js';
import { quote, quotedBlock } from '../render/quote.js';
import { callScope } from '../wire/call-scope.js';
import { documentCard, documentCardSchema, type ShownDocument } from '../wire/document-card.js';
import { errataCounts, errataCountsSchema, erratumSchema, wireErratum } from '../wire/errata.js';
import { choice, cursorInput, flag, optionalReferences, versionInput } from '../wire/inputs.js';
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
import {
  blockSchema,
  currentSection,
  currentSectionSchema,
  sectionMiss,
  sectionMissSchema,
  sectionName,
  sectionNameSchema,
  sectionState,
  sectionStateShape,
  wireBlock,
} from '../wire/section-ref.js';
import { readFailure, unresolvedFailure } from '../wire/unresolved.js';

const PAGE = { standard: 40, cap: 2000 };
/** How long the errata, and the documents that came after this one, may take on top of the text. */
const SIDE_MS = 12_000;

const listed = new Intl.ListFormat('en');

const ROLES = [
  'body',
  'front',
  'toc',
  'references',
  'boilerplate',
  'acknowledgements',
  'back-index',
  'changes',
] as const satisfies readonly PageRow['section']['role'][];

const sectionSchema = z
  .object({
    ...sectionNameSchema.shape,
    url: z.string().describe('A link to it in the text that was read.'),
    path: z.array(z.string()).describe('The headings above it, outermost first.'),
    role: z
      .enum(ROLES)
      .describe(
        'What the section is for. body: the text of the standard. changes: what changed since an earlier version. front: a title page, an abstract, or a status.',
      ),
    informative: z
      .boolean()
      .describe('True when the document marks the whole section as not normative.'),
    ...sectionStateShape,
    profiles: z
      .array(z.string())
      .optional()
      .describe(
        'The profiles that include it: A, AA, and AAA in WCAG, or low, moderate, high, and privacy for a NIST control. Absent when the document has none.',
      ),
    first_block: z
      .number()
      .describe(
        'Which block of the section comes first here, counted from 1. 0 when the section has no text of its own.',
      ),
    block_count: z
      .number()
      .describe(
        'How many blocks the section has. When blocks holds fewer, the rest is on another page or was not asked for.',
      ),
    blocks: z
      .array(blockSchema)
      .describe(
        'Its text, in order, without that of its subsections. Empty when the section is only a heading: its text is then in subsections.',
      ),
    subsections: z
      .array(sectionNameSchema)
      .describe('The sections directly under it, whose text is not in blocks. Empty when none.'),
    errata: z
      .array(erratumSchema)
      .optional()
      .describe(
        'Reported mistakes that name this section. blocks has the text as published. Given with the first block. Absent when errata is none, when the publisher keeps no list, or when it could not be read.',
      ),
    errata_not_shown: errataCountsSchema
      .optional()
      .describe(
        'How many more errata name this section, by status. Set errata to all to see them. Given together with errata.',
      ),
    current_sections: z
      .array(currentSectionSchema)
      .optional()
      .describe(
        'Where this text is now, when the document is no longer current or the publisher moved the section. Empty: no section of the later documents pairs with it. Absent: it was not looked for, or the notice says why it could not be. Given with the first block.',
      ),
  })
  .describe('A section, or the part of it that is on this page.');

const outputSchema = z.object({
  document: z.string().describe('The id of the document that was read.'),
  version: z
    .string()
    .optional()
    .describe('The version of the text. Absent when the document has no text to read.'),
  total_blocks: z.number().describe('Blocks in everything the call asks for, on all pages.'),
  sections: z.array(sectionSchema).describe('What was asked for, each block once.'),
  not_found: z
    .array(sectionMissSchema)
    .describe('Addresses that led to no section. Empty when all of them did.'),
  left_out: z
    .array(sectionNameSchema)
    .describe(
      'When the whole document is read: sections that were skipped, such as contents, references, and legal notices. Each can be read by naming it in sections.',
    ),
  legal_notice: z
    .string()
    .optional()
    .describe(
      "The document's own copyright section, to pass on with the text. Given when this page holds more than a fifth of an IETF document.",
    ),
  documents: z.array(documentCardSchema).describe('The document, once.'),
  next_cursor: z
    .string()
    .optional()
    .describe('Pass it as cursor for the next page. Absent on the last.'),
});

type Row = z.infer<typeof sectionSchema>;

/** What a page says of its sections beside their text. */
interface Beside {
  children: ReadonlyMap<string, readonly PageRow['section'][]>;
  current: CurrentSections | undefined;
  /** Those of the document by section. Absent when they were not asked for or could not be read. */
  errata: ReadonlyMap<string, readonly Erratum[]> | undefined;
  isShown: (erratum: Erratum) => boolean;
  sectionsById: ReadonlyMap<string, PageRow['section']>;
}

function toRow({ end, first, isStart, section }: PageRow, beside: Beside): Row {
  const { children, current, errata, isShown, sectionsById } = beside;
  const own = isStart ? errata && (errata.get(section.id) ?? []) : undefined;
  return known({
    ...sectionName(section),
    url: section.url,
    path: pathOf(section, sectionsById),
    role: section.role,
    informative: section.informative,
    ...sectionState(section),
    profiles: section.profiles,
    first_block: section.blocks.length === 0 ? 0 : first + 1,
    block_count: section.blocks.length,
    blocks: section.blocks.slice(first, end).map((block) => wireBlock(block, section)),
    subsections: (children.get(section.id) ?? []).map(sectionName),
    errata: own?.filter(isShown).map(wireErratum),
    errata_not_shown: own && errataCounts(own.filter((erratum) => !isShown(erratum))),
    current_sections: isStart ? current?.found.get(section.id)?.map(currentSection) : undefined,
  });
}

/** An address that led nowhere. */
const missOf = ({ given, isUnread, locator }: Lookup, { index }: OneDocument) =>
  sectionMiss(given, isUnread ? 'not_read' : 'not_in_document', nearestSections(index, locator));

/** What is wrong with the addresses, in a sentence for each kind. */
function addressNotices(misses: readonly Lookup[], { entry: { id }, lookups }: OneDocument) {
  const unread = misses.filter(({ isUnread }) => isUnread).length;
  const absent = misses.length - unread;
  return [
    absent > 0 && absent === lookups.length
      ? `${id} has none of these sections. nearest lists close ones, and standards_get_documents with include: ["outline"] and a larger outline_depth lists them all.`
      : undefined,
    absent > 0 && absent < lookups.length
      ? `${absent} of the sections asked for ${absent === 1 ? 'is' : 'are'} not in ${id}. not_found names ${absent === 1 ? 'it' : 'them'}, with close ones.`
      : undefined,
    unread > 0
      ? `Not every page of ${id} could be read, so ${unread} of the sections asked for ${unread === 1 ? 'was' : 'were'} not checked. Call again in a minute.`
      : undefined,
  ];
}

/** Where the text of a document that isn't current went. */
function currentNotices(
  rows: readonly Row[],
  { later, missed }: CurrentSections,
): (string | undefined)[] {
  const checked = rows.flatMap(({ current_sections }) =>
    current_sections ? [current_sections] : [],
  );
  const paired = checked.filter((places) => places.length > 0);
  const ids = listed.format(later);
  return [
    paired.length > 0 ? 'current_sections shows where this text is now.' : undefined,
    checked.length > 0 && paired.length === 0 && later.length > 0
      ? `No section of ${ids} pairs with ${checked.length === 1 ? 'this one' : 'these'}. Look for the subject there with standards_search_sections and documents set to ${ids}.`
      : undefined,
    uncheckedNote({ missed }),
  ];
}

/** What the page doesn't show of the errata. */
function errataNotices(
  rows: readonly Row[],
  { errata, unplaced }: { errata: DocumentErrata; unplaced: readonly Erratum[] },
  { entry }: OneDocument,
  isFirstPage: boolean,
): (string | undefined)[] {
  const accepted = unplaced.filter(isAccepted).length;
  const hidden = rows.reduce(
    (sum, { errata_not_shown: counts }) => sum + (counts ? counts.reported + counts.rejected : 0),
    0,
  );
  return [
    errata.state === 'unread'
      ? `The errata of ${BODIES[entry.body].name} documents could not be read, so none are shown. Call again in a minute.`
      : undefined,
    isFirstPage && accepted > 0
      ? `${accepted} accepted ${accepted === 1 ? 'erratum names' : 'errata name'} no section of ${entry.id}. standards_get_documents with include: ["errata"] lists them.`
      : undefined,
    hidden > 0
      ? `${hidden} more ${hidden === 1 ? 'erratum was' : 'errata were'} reported and not accepted. Set errata to all to see ${hidden === 1 ? 'it' : 'them'}.`
      : undefined,
  ];
}

/** Headings whose text is all under them, so that an empty one doesn't read as an empty clause. `subsections`: that text is read as well. */
function headingNotice(rows: readonly Row[], subsections: boolean): string | undefined {
  const bare = rows.filter(
    ({ block_count, subsections: below }) => block_count === 0 && below.length > 0,
  );
  if (subsections || bare.length === 0) return;
  const names = listed.format(bare.slice(0, 3).map(({ section }) => section));
  const others = bare.length > 3 ? ` and ${bare.length - 3} more` : '';
  return `${names}${others} ${bare.length === 1 ? 'is a heading' : 'are headings'} without text of ${bare.length === 1 ? 'its' : 'their'} own. Set subsections to true to read what is under ${bare.length === 1 ? 'it' : 'them'}.`;
}

/** Named sections that can go on after the page they are on, where the pages that follow were not read. */
const goingOn = ({ document, lookups }: OneDocument): PageRow['section'][] => {
  const named = lookups.flatMap(({ places }) =>
    places.flatMap(({ blocks: part, section }) => (part ? [] : section)),
  );
  return [...new Set(named)].filter((section) => endsWithPage(section, document));
};

/** What is under a named section on pages that were not read. */
function nestedNotice(opened: OneDocument, subsections: boolean): string | undefined {
  const names = goingOn(opened).map(({ heading, number }) => number ?? heading);
  if (names.length === 0) return;
  const where = listed.format(names);
  return subsections
    ? `Not every page of ${opened.entry.id} could be read, so subsections of ${where} can be missing here. Call again in a minute.`
    : `${opened.entry.id} has several pages, and only those with the sections asked for were read. Subsections of ${where} on other pages are not named here. Set subsections to true to read them.`;
}

/** The errata of the document, unless the call wants none, and the present place of each section that begins on the page. Neither holds up the text for long. */
async function besideText(
  opened: OneDocument,
  page: readonly PageRow[],
  wantsErrata: boolean,
  services: Services,
  scope: CallScope,
): Promise<{ current: CurrentSections; errata: DocumentErrata }> {
  const side = { ...scope, deadlineAt: Math.min(scope.deadlineAt, Date.now() + SIDE_MS) };
  const { entry } = opened;
  const [errataOf, current] = await Promise.all([
    wantsErrata ? readErrata([entry], services.catalog, side) : undefined,
    findCurrentSections(
      opened,
      page.flatMap(({ isStart, section }) => (isStart ? [section] : [])),
      services,
      side,
    ),
  ]);
  return { current, errata: errataOf?.(entry.id) ?? { state: 'none' } };
}

const sectionLines = (row: Row): string =>
  blocks(
    sectionLine(row),
    list([
      pathPart(row.path),
      line(
        fact('role', row.role),
        fact('informative', row.informative),
        fact('withdrawn', row.withdrawn),
        fact('level', row.level),
        codes('profiles', row.profiles),
      ),
      line(fact('first_block', row.first_block), fact('block_count', row.block_count)),
      row.block_count === 0 &&
        (row.subsections.length > 0
          ? 'This is a heading. Its text is in the subsections named below.'
          : 'The document has no text here.'),
      ...currentSections(row.current_sections),
    ]),
    ...row.blocks.map(quotedBlock),
    list(row.subsections.map((below) => `subsection: ${sectionLine(below)}`)),
    ...(row.errata ?? []).map(erratumLines),
    row.errata_not_shown && errataCountLine('errata_not_shown', row.errata_not_shown),
  );

export const standardsGetSections = tool('standards_get_sections', {
  title: 'Read sections of a standard',
  description:
    'Read sections of a standard word for word, with links to each clause, known errata, and whether the text is still current. Address sections by number (15.6.4), anchor, heading, control id (AC-2(3)), success criterion (1.4.11), or requirement id (MQTT-3.1.0-2), either inside document ("RFC 9110 §15.6.4") or in sections. A section\'s subsections are named, and read when subsections is true. With no section it reads the document from the start, limit blocks at a time. Reads the latest published version unless the citation or version names another. An erratum is shown beside the text it corrects; the text itself is never altered.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    document: z
      .string()
      .describe(
        'One citation, with or without its section: RFC 9110 §15.6.4, WCAG 2.2, a spec URL, or an id from another result.',
      ),
    sections: optionalReferences(
      200,
      'Addresses to read, in this order, after the one in document. Leave it out to read the section in document, or the whole document when that names none.',
    ),
    version: versionInput(),
    subsections: flag(false, 'Also read everything nested under each section.'),
    errata: choice(
      ['accepted', 'all', 'none'],
      'accepted',
      'Which errata to show. accepted: those the publisher verified, or holds for the next version. all: also those that were rejected or not judged yet.',
    ),
    limit: limitInput(PAGE, 'blocks'),
    cursor: cursorInput(),
  }),
  output: outputSchema,
  enrichment: noticeEnrichment,
  enrichmentTrailer: noticeTrailer,
  errors: [
    {
      reason: 'invalid_input',
      code: JsonRpcErrorCode.ValidationError,
      when: 'document is blank, or limit is over the cap where the operator refuses that',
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
    },
  ],

  async handler(input, ctx) {
    const { document: reference, errata: which, sections, subsections, version } = input;
    if (reference.trim() === '') {
      throw ctx.fail('invalid_input', 'document is blank. It takes one citation.');
    }
    const { limit, notice } = clampLimit(input.limit, PAGE, ctx);
    const args = { document: reference, sections, version, subsections, errata: which };
    const walk =
      input.cursor === undefined
        ? undefined
        : decodeTextCursor('standards_get_sections', args, input.cursor);

    const services = getServices();
    const { catalog } = services;
    const scope = callScope(ctx);
    const named = await openOneDocument({ reference, sections, version }, services, scope);
    const isCutOff = named.state === 'open' && goingOn(named).length > 0;
    const opened = isCutOff && subsections ? await readRest(named, services.library, scope) : named;
    if (opened.state === 'unresolved') {
      const failure = unresolvedFailure(reference, opened.answer, version);
      throw ctx.fail(failure.reason, failure.message, failure.data, failure.options);
    }
    if (opened.state === 'failed') throw readFailure(opened.error);
    const { entry } = opened;
    if (opened.state === 'late') {
      const { name } = BODIES[entry.body];
      throw ctx.fail(
        'source_unavailable',
        `${entry.id} could not be read from ${name} in time.`,
        opened.isReading
          ? { recovery: { hint: 'It is still being read. Call again in a minute.' } }
          : undefined,
      );
    }

    const hasPage = catalog.sourceOf(entry.id)?.adapter.detail !== undefined;
    const notices = new Notices();
    const lists = { lists: catalog.lists(), showsStanding: false };
    if (opened.state === 'unreadable') {
      const { version: named, why } = opened;
      const shown: ShownDocument = {
        entry,
        attribution: attributionFor(entry),
        currency: currencyFor(entry, named),
        hasPage,
        why,
        ...(named && { version: named }),
      };
      notices.add(
        ...unreadListNotices(opened.unreadLists),
        ...documentNotices([shown], lists),
        notice,
      );
      notices.send(ctx);
      return {
        document: entry.id,
        total_blocks: 0,
        sections: [],
        not_found: [],
        left_out: [],
        documents: [documentCard(shown)],
      };
    }

    const { document, index, lookups, stored } = opened;
    const misses = lookups.filter(({ places }) => places.length === 0);
    const { leftOut, spans } =
      lookups.length === 0
        ? wholeText(document.sections)
        : {
            leftOut: [],
            spans: spansOf(
              lookups.flatMap(({ places }) => places),
              subsections ? document.sections : undefined,
            ),
          };
    /* A text that is read page by page grows while someone walks through it, so the mark is of what the walk goes through and not of the document. */
    const mark = {
      id: entry.id,
      version: document.version,
      hash: documentHash({
        ...document,
        partial: false,
        sections: spans.map(({ section }) => section),
      }),
    };
    const [before] = walk?.texts ?? [];
    if (before) confirmText(before, mark);
    const { next, rows, total } = pageOf(spans, walk?.offset ?? 0, limit);

    const { current, errata } = await besideText(opened, rows, which !== 'none', services, scope);
    const { bySection, unplaced } = placeErrata(
      errata.state === 'read' ? errata.errata : [],
      index,
    );
    const beside: Beside = {
      children: childrenOf(document.sections),
      current,
      errata: errata.state === 'read' ? bySection : undefined,
      isShown: which === 'all' ? () => true : isAccepted,
      sectionsById: new Map(document.sections.map((section) => [section.id, section])),
    };
    const page = rows.map((row) => toRow(row, beside));
    const shownBlocks = rows.flatMap(({ end, first, section }) => section.blocks.slice(first, end));
    const shown: ShownDocument = {
      entry,
      attribution: attributionFor(entry, document),
      blocks: shownBlocks,
      currency: opened.currency,
      document,
      hasPage,
      ...(stored && { stored }),
      ...(opened.version && { version: opened.version }),
    };

    const { miss, otherVersion, unreadLists } = opened;
    notices.add(
      otherVersion && `Read version ${otherVersion.read}. The reference said ${otherVersion.said}.`,
      ...unreadListNotices(unreadLists),
      ...addressNotices(misses, opened),
      document.partial && lookups.length === 0
        ? `Not every page of ${entry.id} could be read, so some of its text is missing here. Call again in a minute.`
        : undefined,
      headingNotice(page, subsections || lookups.length === 0),
      nestedNotice(opened, subsections),
      ...documentNotices([shown], lists),
      ...currentNotices(page, current),
      ...errataNotices(page, { errata, unplaced }, opened, walk === undefined),
      miss && uncheckedText(opened),
      notice,
    );
    notices.send(ctx);

    const shownCharacters = shownBlocks.reduce((sum, { text }) => sum + text.length, 0);
    return known({
      document: entry.id,
      version: document.version,
      total_blocks: total,
      sections: page,
      not_found: misses.map((lookup) => missOf(lookup, opened)),
      left_out: leftOut.map(sectionName),
      legal_notice: dueLegalNotice(entry, document, shownCharacters),
      documents: [documentCard(shown)],
      next_cursor:
        next === undefined
          ? undefined
          : encodeTextCursor('standards_get_sections', args, { offset: next, texts: [mark] }),
    });
  },

  format: (result) => [
    {
      type: 'text',
      text: blocks(
        line(
          `document: ${code(result.document)}`,
          fact('version', result.version),
          fact('total_blocks', result.total_blocks),
        ),
        ...result.sections.map(sectionLines),
        list([
          ...sectionMisses(result.not_found),
          ...result.left_out.map((section) => `left_out: ${sectionLine(section)}`),
        ]),
        ...result.documents.map((document) => card(document)),
        result.legal_notice !== undefined &&
          quote("legal_notice: the document's own copyright section", result.legal_notice),
        more(result.next_cursor),
      ),
    },
  ],
});
