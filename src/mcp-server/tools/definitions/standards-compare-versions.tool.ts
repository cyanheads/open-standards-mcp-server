/**
 * @fileoverview Shows what changed between two versions of a standard, or between a standard and what replaced it.
 * @module src/mcp-server/tools/definitions/standards-compare-versions.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { attributionFor } from '../../../domain/attribution.js';
import { BODIES } from '../../../domain/bodies.js';
import type { PlacedSection } from '../../../domain/compare.js';
import {
  confirmText,
  decodeTextCursor,
  encodeTextCursor,
  type TextMark,
} from '../../../domain/cursor.js';
import type { CatalogEntry, DocumentRef, ParsedSection, Statement } from '../../../domain/model.js';
import type { VersionList } from '../../../services/catalog/catalog-service.js';
import {
  type ComparedRow,
  type ComparedText,
  type Comparison,
  type ComparisonOutcome,
  changedStatements,
  compareTexts,
  type Relation,
  readStatedChanges,
  type StatedChanges,
  wholeTextOf,
} from '../../../services/comparison/version-comparison.js';
import { getServices } from '../../../services/services.js';
import { documentHash } from '../../../services/store/document-store.js';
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
  sectionLine,
  sectionMisses,
} from '../render/lines.js';
import { quote, quoteIfAny } from '../render/quote.js';
import { callScope } from '../wire/call-scope.js';
import { documentCard, documentCardSchema, type ShownDocument } from '../wire/document-card.js';
import {
  choice,
  cursorInput,
  optionalChoices,
  optionalReferences,
  optionalText,
  readWholeNumber,
  wholeNumber,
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
  whenToCallAgain,
} from '../wire/notices.js';
import {
  matchedBySchema,
  sectionMiss,
  sectionMissSchema,
  sectionRef,
  sectionRefSchema,
  sectionState,
  sectionStateShape,
} from '../wire/section-ref.js';
import { statementShape, wireStatement } from '../wire/statement.js';
import { readFailure, unresolvedFailure } from '../wire/unresolved.js';

const PAGE = { standard: 25, cap: 300 };
const STATED_PAGE = { standard: 10, cap: 200, minimum: 0 } as const;
/** How long the publisher's own list of changes may take on top of the texts. */
const SIDE_MS = 12_000;

const listed = new Intl.ListFormat('en');
const eitherOf = new Intl.ListFormat('en', { type: 'disjunction' });

const CHANGES = [
  'added',
  'removed',
  'changed',
  'unpaired',
] as const satisfies readonly ComparedRow['change'][];

const RELATIONS = [
  'same_document',
  'same_series',
  'replaced_by',
] as const satisfies readonly Relation[];

const textRefSchema = z
  .object({
    document: z.string().describe('Its id.'),
    version: z
      .string()
      .describe(
        'The version of the text that was compared, as its publisher marks it. Where that is a commit, several editions can have the same one.',
      ),
    published: z
      .string()
      .optional()
      .describe('When that version was published. Absent when not known.'),
  })
  .describe('A text that was compared. documents has a card for it.');

const sideSchema = z
  .object({
    ...sectionRefSchema.shape,
    ...sectionStateShape,
    text: z
      .string()
      .optional()
      .describe(
        "The publisher's words, exactly, with a blank line between paragraphs and without list numbers. Empty when the section is only a heading. Given only when the call has sections.",
      ),
  })
  .describe('The section on one side.');

const statementSchema = z.object(statementShape).describe('A requirement sentence.');

const rowSchema = z
  .object({
    change: z
      .enum(CHANGES)
      .describe(
        'added: only the newer side has the section. removed: only the older side has it. changed: both have it, and its text, heading, or level differs, or the publisher withdrew it. unpaired: its heading is on the other side too, and nothing tells which section it became.',
      ),
    matched_by: matchedBySchema
      .optional()
      .describe(
        'What pairs the two sections of a changed row: the publisher says so, or they share an identifier, an anchor, a heading, or a heading under paired headings. Absent for other rows.',
      ),
    old: sideSchema.optional().describe('The section in the older text. Absent when added.'),
    new: sideSchema.optional().describe('The section in the newer text. Absent when removed.'),
    statements_removed: z
      .array(statementSchema)
      .optional()
      .describe(
        'Requirement sentences of the older section that are nowhere in the newer text. Renumbered references are no difference. Given only when detail is statements.',
      ),
    statements_added: z
      .array(statementSchema)
      .optional()
      .describe(
        'Requirement sentences of the newer section that are nowhere in the older text. Given only when detail is statements.',
      ),
  })
  .describe('One section that differs.');

const statedChangeSchema = z
  .object({
    title: z.string().describe('Its heading, or the title the publisher gives the change.'),
    url: z.string().describe('A link to it.'),
    text: z.string().describe("The publisher's words, exactly."),
  })
  .describe('One entry of what the publisher says changed.');

const outputSchema = z.object({
  old: textRefSchema.describe('The older text.'),
  new: z
    .array(textRefSchema)
    .describe('The newer text. Several when several documents replaced the older one.'),
  relation: z
    .enum(RELATIONS)
    .describe(
      'Why the two can be compared. same_document: two versions of one document. same_series: two documents of one specification. replaced_by: the publisher says the newer one replaced the older, directly or in steps.',
    ),
  stated_changes: z
    .array(statedChangeSchema)
    .describe(
      "One page of the publisher's own account of what changed. It can cover more versions than these two, and more than the sections a call names. Accounts of changes since other documents are left out, and so are rows of a table that name none of the call's sections. Empty with a row cursor, a zero limit, or no entries on this page. A notice identifies unread lists.",
    ),
  stated_changes_total: z
    .number()
    .optional()
    .describe(
      'Entries read before paging, after section filtering and any source limit. Absent with a row cursor or an unread list.',
    ),
  stated_changes_next_offset: z
    .number()
    .optional()
    .describe(
      'Pass as stated_changes_offset without cursor to continue. Absent on the last page, with cursor, or when stated_changes_limit is zero.',
    ),
  stated_changes_url: z
    .string()
    .optional()
    .describe(
      'Where the publisher describes additional changes, or a link to an entry omitted from this page. Absent when no such link is known.',
    ),
  counts: z
    .object({
      added: z.number().describe('Sections that only the newer side has.'),
      removed: z.number().describe('Sections that only the older side has.'),
      changed: z.number().describe('Pairs that differ.'),
      unpaired: z
        .number()
        .describe('Sections that nothing pairs although the other side has their heading.'),
      unchanged: z.number().describe('Pairs that are the same. They have no row.'),
    })
    .describe(
      'Every section compared, on all pages and whatever changes asks for. When the call has sections, those and what is under them.',
    ),
  total: z.number().describe('Rows that match, on all pages.'),
  rows: z
    .array(rowSchema)
    .describe(
      'Sections that differ, those of the specification itself first, and then its title page, contents, references, and notices. Each group is in the order of the newer text. When detail is statements and the call has no sections, only those with a requirement sentence that one side alone has.',
    ),
  not_found: z
    .array(sectionMissSchema)
    .describe('Addresses in sections that neither side has. Empty when all were found.'),
  documents: z
    .array(documentCardSchema)
    .describe(
      'Each text once, the older one first. Two versions of one document have the same id.',
    ),
  next_cursor: z
    .string()
    .optional()
    .describe('Pass it as cursor for the next page. Absent on the last.'),
});

type Row = z.infer<typeof rowSchema>;
type Side = z.infer<typeof sideSchema>;

/** What a row shows beside the names of its sections. */
interface Detail {
  hasText: boolean;
  /** Absent when the call doesn't ask for statements. */
  statements: ReadonlyMap<ParsedSection, readonly Statement[]> | undefined;
}

const toSide = ({ document, section }: PlacedSection, hasText: boolean): Side =>
  known({
    ...sectionRef(document.entryId, section),
    ...sectionState(section),
    text: hasText ? wholeTextOf(section) : undefined,
  });

function toRow(row: ComparedRow, { hasText, statements }: Detail): Row {
  const { change, new: to, old: from } = row;
  const of = (place: PlacedSection | undefined) =>
    place && statements && (statements.get(place.section) ?? []).map(wireStatement);
  return known({
    change,
    matched_by: change === 'changed' ? row.matchedBy : undefined,
    old: from && toSide(from, hasText),
    new: to && toSide(to, hasText),
    statements_removed: of(from),
    statements_added: of(to),
  });
}

function countsOf({ rows, unchanged }: Comparison) {
  const counts = { added: 0, removed: 0, changed: 0, unpaired: 0, unchanged };
  for (const { change } of rows) counts[change]++;
  return counts;
}

/** The text of one side that a page shows. */
function shownBlocks(
  rows: readonly ComparedRow[],
  { document }: ComparedText,
  { hasText, statements }: Detail,
) {
  const sections = rows
    .flatMap(({ new: to, old: from }) => [from, to])
    .flatMap((place) => (place?.document === document ? [place.section] : []));
  return sections.flatMap((section) => [
    ...(hasText ? section.blocks : []),
    ...(statements?.get(section) ?? []).flatMap(({ context, page, text }) =>
      [...context, text].map((words) => known({ text: words, page })),
    ),
  ]);
}

/** A citation of a text, with its version when that isn't the latest. */
const nameOf = ({ entry, version }: ComparedText) =>
  version ? `${entry.id}@${version.version}` : entry.id;

/** What to know about the rows. */
function rowNotices(
  comparison: Comparison,
  total: number,
  changes: readonly ComparedRow['change'][] | undefined,
): (string | undefined)[] {
  const { asked, newer, old, rows, unchanged } = comparison;
  const counts = countsOf(comparison);
  const isShown = (change: ComparedRow['change']) => !changes || changes.includes(change);
  const missing = asked.filter(({ sections }) => sections.length === 0);
  const unread = missing.filter(({ isUnread }) => isUnread).length;
  const absent = missing.length - unread;
  const withdrawn = rows.filter(
    ({ new: to, old: from }) => to?.section.withdrawn === true && from?.section.withdrawn !== true,
  ).length;
  const hasLoss =
    (counts.added > 0 && isShown('added')) || (counts.removed > 0 && isShown('removed'));
  const partial = [old, ...newer].filter(({ document }) => document.partial);
  const names = listed.format(newer.map(nameOf));
  return [
    newer.length > 1
      ? `${nameOf(old)} was replaced by ${newer.length} documents. Each row names the one it pairs with.`
      : undefined,
    missing.length > 0 && missing.length === asked.length
      ? undefined
      : rows.length === 0
        ? `No section differs in the ${unchanged} ${unchanged === 1 ? 'pair' : 'pairs'} compared.`
        : total === 0 && changes
          ? `No row is ${eitherOf.format(changes)}. counts gives the others.`
          : undefined,
    hasLoss ? 'An added or removed section may have been renamed, split, or merged.' : undefined,
    withdrawn > 0
      ? withdrawn === 1
        ? '1 section was withdrawn and keeps its number. It is among the changed rows.'
        : `${withdrawn} sections were withdrawn and keep their numbers. They are among the changed rows.`
      : undefined,
    absent > 0
      ? `${absent} of the sections ${absent === 1 ? 'was' : 'were'} not found; not_found names ${absent === 1 ? 'it' : 'them'}.`
      : undefined,
    unread > 0
      ? `Not every page could be read, so ${unread} of the sections ${unread === 1 ? 'was' : 'were'} not checked. Call again in a minute.`
      : undefined,
    ...asked
      .filter(({ isSplit }) => isSplit)
      .map(
        ({ given }) =>
          `${given} is one section in ${nameOf(old)} and another in ${names}. The rows of both are here.`,
      ),
    partial.length > 0
      ? `Not every page of ${listed.format(partial.map(nameOf))} could be read, so a section on one of those pages can look added or removed.`
      : undefined,
  ];
}

const hasStatement = (
  { new: to, old: from }: ComparedRow,
  statements: ReadonlyMap<ParsedSection, readonly Statement[]>,
) => [from, to].some((place) => place && statements.has(place.section));

/** Which sections have no row because no requirement sentence differs in them. */
function withoutRowNotice(left: readonly ComparedRow[]): string | undefined {
  if (left.length === 0) return;
  const count = (change: ComparedRow['change']) =>
    left.filter((row) => row.change === change).length;
  const kinds = CHANGES.flatMap((change) =>
    count(change) > 0 ? `${count(change)} ${change}` : [],
  );
  const [differ, have, them] =
    left.length === 1 ? ['section differs', 'has', 'it'] : ['sections differ', 'have', 'them'];
  return `${left.length} more ${differ} (${listed.format(kinds)}) and ${have} no row here, since no requirement sentence of ${them} is on one side only. Steps of algorithms, code, and other text without a keyword can differ there: detail sections lists ${them}.`;
}

/** Where the requirement sentences say less than the change does. */
function statementNotice(page: readonly ComparedRow[], { statements }: Detail): string | undefined {
  if (!statements) return;
  const silent = page.filter(
    (row) => row.change === 'changed' && !hasStatement(row, statements),
  ).length;
  if (silent === 0) return;
  return `${silent} changed ${silent === 1 ? 'section on this page has' : 'sections on this page have'} no requirement sentence that only one side has. Steps of algorithms, code, and other text without a keyword can still differ there: compare the two texts.`;
}

function versionsNote(list: VersionList): string {
  if (list.state === 'unread') return ' The list of its versions could not be read.';
  const names = list.versions.map(({ version }) => version);
  return names.length > 1 ? ` Its versions are ${names.join(', ')}.` : '';
}

/** How to ask for an older text of a document that a call names as it is now. */
function olderHint(entry: CatalogEntry, list: VersionList): string {
  if (list.state === 'unread') {
    return `Pass an older version as old. To see which there are: ${whenToCallAgain(list.error)}`;
  }
  const older = list.versions.find(({ isLatest }) => !isLatest);
  if (older) return `Pass an older version as old, such as ${entry.id}@${older.version}.`;
  return `Pass an older document as old, such as the one ${entry.id} replaced, and ${entry.id} as new. standards_search_documents finds it by title.`;
}

type Refusal = Exclude<ComparisonOutcome, Comparison | { state: 'unresolved' | 'failed' | 'late' }>;

/** What the arguments of `ctx.fail()` are for two texts that a call can't have compared. */
function refusal(outcome: Refusal): {
  hint?: string;
  literals: string[];
  message: string;
  reason: 'invalid_input' | 'not_comparable';
} {
  switch (outcome.state) {
    case 'is_latest':
    case 'is_same': {
      const { entry, versions } = outcome;
      return {
        reason: 'invalid_input',
        message:
          outcome.state === 'is_latest'
            ? `${entry.id} is already the current text, so nothing came after it.${versionsNote(versions)}`
            : `old and new are the same text of ${entry.id}.${versionsNote(versions)}`,
        hint: olderHint(entry, versions),
        literals: versions.state === 'read' ? versions.versions.map(({ version }) => version) : [],
      };
    }
    case 'is_reversed': {
      const { earlier, later } = outcome;
      return {
        reason: 'invalid_input',
        message: `${later} is later than ${earlier}, so it can't be old here.`,
        hint: `Pass ${earlier} as old and ${later} as new.`,
        literals: [earlier, later],
      };
    }
    case 'unrelated': {
      const [a, b] = outcome.entries;
      const about = ({ currency, id, title }: CatalogEntry) =>
        `${id} is "${title}" (${currency.status}).`;
      return {
        reason: 'not_comparable',
        message: `${a.id} and ${b.id} are not versions of one another, and neither replaced the other. ${about(a)} ${about(b)}`,
        literals: [a.id, b.id],
      };
    }
    case 'not_carried': {
      const { entry, missing, successors } = outcome;
      const nameOf = ({ document, title }: DocumentRef) => document ?? title;
      return {
        reason: 'not_comparable',
        message: `${entry.id} was replaced by ${listed.format(successors.map(nameOf))}, and this server does not carry ${nameOf(missing)}.`,
        hint: `Open ${missing.url}, or pass another document as new.`,
        literals: [],
      };
    }
    case 'unreadable': {
      const { entry } = outcome;
      return {
        reason: 'not_comparable',
        message: `${entry.id} has no text to compare.`,
        hint: `${entry.id} has no text this server can read. Open ${entry.url}.`,
        literals: [entry.id],
      };
    }
    default:
      return outcome satisfies never;
  }
}

const sideLines = (name: 'old' | 'new', side: Side | undefined): string =>
  side === undefined
    ? ''
    : line(
        `${name}: ${sectionLine(side)}`,
        fact('level', side.level),
        fact('withdrawn', side.withdrawn),
      );

/** The text of a side, or that it has none. */
const sideText = (name: 'old' | 'new', side: Side | undefined) =>
  side?.text === ''
    ? `${name} text: none, this is only a heading.`
    : quoteIfAny(`${name} text`, side?.text);

const statementLines = (name: string, statements: Row['statements_added']): string =>
  statements === undefined
    ? ''
    : blocks(
        `${name}: ${statements.length}`,
        ...statements.flatMap((statement) => [
          ...statement.context.map((text) => quote(`${name} · context`, text)),
          quote(
            line(
              name,
              fact('strength', statement.strength),
              codes('keywords', statement.keywords),
              field('requirement_id', statement.requirement_id && code(statement.requirement_id)),
              fact('page', statement.page),
            ),
            statement.text,
          ),
        ]),
      );

const rowLines = (row: Row): string =>
  blocks(
    list([
      line(`**${row.change}**`, fact('matched_by', row.matched_by)),
      sideLines('old', row.old),
      sideLines('new', row.new),
    ]),
    sideText('old', row.old),
    sideText('new', row.new),
    statementLines('statements_removed', row.statements_removed),
    statementLines('statements_added', row.statements_added),
  );

const textLine = (
  name: 'old' | 'new',
  { document, published, version }: z.infer<typeof textRefSchema>,
) => line(`${name}: ${code(document)}`, fact('version', version), fact('published', published));

/** A failed read leaves the total unknown, even if other successors have entries. */
function statedPage(stated: StatedChanges, offset: number, limit: number, notices: Notices) {
  const { changes, isUnread, limited, more } = stated;
  const page = changes.slice(offset, offset + limit);
  const end = offset + page.length;
  const omitted = offset > 0 ? changes[0] : changes[end];
  const next = limit > 0 && end < changes.length ? end : undefined;
  if (isUnread) {
    notices.add(
      changes.length > 0
        ? "One of the publisher's lists of changes could not be read, so stated_changes has only the others."
        : "The publisher's list of changes could not be read, so stated_changes is empty.",
    );
  }
  if (limited) {
    notices.add(
      `The publisher's list was read only for the newest ${limited.count} commits, back to ${limited.oldest}. The earlier ones are at stated_changes_url.`,
    );
  }
  if (offset > 0 && offset >= changes.length && !isUnread) {
    notices.add(
      `stated_changes_offset ${offset} is past the end of the list (${changes.length} read).`,
    );
  } else if (limit === 0 && offset < changes.length) {
    notices.add(
      'To read the omitted entries, pass a positive stated_changes_limit without cursor.',
    );
  } else if (next !== undefined) {
    notices.add(
      `Pass stated_changes_offset ${next} without cursor to continue the publisher's list.`,
    );
  }
  return known({
    stated_changes: page,
    stated_changes_total: isUnread ? undefined : changes.length,
    stated_changes_next_offset: next,
    stated_changes_url: more ?? omitted?.url,
  });
}

export const standardsCompareVersions = tool('standards_compare_versions', {
  title: 'Compare versions of a standard',
  description:
    'Show what changed between two versions of a standard, or between a standard and what replaced it: sections added, removed, and changed, plus the publisher\'s own list of changes. Write a version in the reference: "WCAG 2.1", "MCP 2025-11-25", "URL Standard as of 2026-06-01". Leave out new to compare with the current text. Pass sections to get both texts of those that differ, or detail statements to see which requirement sentences differ. Sections pair by what their publisher kept (a pointer, an identifier, an anchor, or the heading), never by likeness, so a section renamed with none of these kept shows as one removed and one added.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    old: z
      .string()
      .describe(
        'The older text, as one citation with its version: RFC 7231, WCAG 2.1, WCAG 2.2 @2023-10-05, URL Standard as of 2026-06-01. A section in it works like sections.',
      ),
    new: optionalText(
      'The newer text, as one citation. Leave it out for what replaced old, else the edition in force, else the latest version.',
    ),
    sections: optionalReferences(
      200,
      'Compare only these sections, with everything nested under them, and give both texts of each that differs. One that is the same has no row and is in counts.unchanged. Each is an address on either side (6.5.4, an anchor, a heading, 1.4.11), or names its side: RFC 7231 §6.5.4.',
    ),
    detail: choice(
      ['sections', 'statements'],
      'sections',
      'sections: which sections differ. statements: only sections with a requirement sentence that one side alone has, and those sentences. Sections that the call names always have a row.',
    ),
    changes: optionalChoices(
      CHANGES,
      'Only rows with one of these. counts still covers all. Leave it out for all four.',
    ),
    limit: limitInput(PAGE, 'rows'),
    stated_changes_limit: limitInput(
      STATED_PAGE,
      "entries from the publisher's list of changes",
      'Use 0 to omit the entries. Ignored with cursor.',
    ),
    stated_changes_offset: z
      .preprocess((value) => readWholeNumber(value, 0), wholeNumber(0))
      .prefault(0)
      .meta({
        description:
          "Entries to skip in the publisher's list, 0 unless given. Pass stated_changes_next_offset without cursor to continue. Ignored with cursor.",
        type: 'integer',
      }),
    cursor: cursorInput(),
  }),
  output: outputSchema,
  enrichment: noticeEnrichment,
  enrichmentTrailer: noticeTrailer,
  errors: [
    {
      reason: 'invalid_input',
      code: JsonRpcErrorCode.ValidationError,
      when: 'old is blank, is already the current text, is the same text as new, or is later than new, or limit or stated_changes_limit exceeds a cap the operator enforces',
      recovery:
        'Correct the argument named in the message and call again. standards_list_reference with topic references shows how to write a citation.',
    },
    {
      reason: 'invalid_cursor',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'The cursor is damaged, belongs to other arguments, or one of the documents has changed since the first page',
      recovery:
        'Repeat the call with the same arguments and no cursor to start again from the first page.',
      thrownBy: 'service',
    },
    {
      reason: 'document_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'A reference or its version matches nothing',
      recovery:
        'Look the document up with standards_search_documents, then pass the id it returns.',
      thrownBy: 'service',
    },
    {
      reason: 'ambiguous_document',
      code: JsonRpcErrorCode.Conflict,
      when: 'A reference names several documents, and each side takes one',
      recovery:
        'Pass one of the ids listed in the message. standards_get_documents describes each of them.',
      thrownBy: 'service',
    },
    {
      reason: 'not_comparable',
      code: JsonRpcErrorCode.InvalidRequest,
      when: 'The two documents are not versions of one another and neither replaced the other, or one side has no readable text',
      recovery:
        'Read each with standards_get_sections, or compare a document with one listed in its superseded_by or newer_in_series.',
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
    const { changes, detail, new: newer, old, sections } = input;
    if (old.trim() === '') {
      throw ctx.fail('invalid_input', 'old is blank. It takes one citation.');
    }
    const { limit, notice } = clampLimit(input.limit, PAGE, ctx);
    const args = { old, new: newer, sections, detail, changes };
    const walk =
      input.cursor === undefined
        ? undefined
        : decodeTextCursor('standards_compare_versions', args, input.cursor);
    const window = walk
      ? undefined
      : clampLimit(input.stated_changes_limit, STATED_PAGE, ctx, 'stated_changes_limit');

    const services = getServices();
    const { catalog } = services;
    const scope = callScope(ctx);
    const compared = await compareTexts({ old, newer, sections }, services, scope);
    if (compared.state === 'unresolved') {
      const { data, message, options, reason } = unresolvedFailure(
        compared.reference,
        compared.answer,
      );
      throw ctx.fail(reason, message, data, options);
    }
    if (compared.state === 'failed') throw readFailure(compared.error);
    if (compared.state === 'late') {
      const { entry, isReading } = compared;
      throw ctx.fail(
        'source_unavailable',
        `${entry.id} could not be read from ${BODIES[entry.body].name} in time.`,
        isReading
          ? { recovery: { hint: 'It is still being read. Call again in a minute.' } }
          : undefined,
      );
    }
    if (compared.state !== 'compared') {
      const { hint, literals, message, reason } = refusal(compared);
      throw ctx.fail(reason, message, hint === undefined ? undefined : { recovery: { hint } }, {
        literals,
      });
    }

    const texts = [compared.old, ...compared.newer];
    const marks = texts.map(({ document, entry, stored }) => ({
      id: entry.id,
      version: document.version,
      hash: stored?.hash ?? documentHash(document),
    }));
    if (walk) confirmTexts(walk.texts, marks);

    const statements = detail === 'statements' ? changedStatements(compared) : undefined;
    const hasText = compared.asked.length > 0;
    const wanted = compared.rows.filter(({ change }) => !changes || changes.includes(change));
    // A section that the call names has its row in any case, with both texts.
    const { rows = [], left = [] } = Object.groupBy(wanted, (row) =>
      !statements || hasText || hasStatement(row, statements) ? 'rows' : 'left',
    );
    const offset = walk?.offset ?? 0;
    const page = rows.slice(offset, offset + limit);
    const next = offset + limit < rows.length ? offset + limit : undefined;
    const shows: Detail = { hasText, statements };

    const toShown = (text: ComparedText): ShownDocument => {
      const { currency, document, entry, stored, version } = text;
      return {
        entry,
        attribution: attributionFor(entry, document),
        blocks: shownBlocks(page, text, shows),
        currency,
        document,
        hasPage: catalog.sourceOf(entry.id)?.adapter.detail !== undefined,
        ...(stored && { stored }),
        ...(version && { version }),
      };
    };
    const shown = texts.map(toShown);
    const cards = shown.map(documentCard);
    const refTo = (text: ComparedText, published: string | undefined) =>
      known({
        document: text.entry.id,
        version: text.document.version,
        published,
      });

    const notices = new Notices();
    notices.add(
      ...compared.earliest.map(
        ({ id, taken }) =>
          `The earliest version available is ${taken}. That one was compared: ${id}.`,
      ),
      ...unreadListNotices(compared.unreadLists),
      ...rowNotices(compared, wanted.length, changes),
      withoutRowNotice(left),
      statementNotice(page, shows),
      window?.notice,
    );
    const stated = window
      ? statedPage(
          await readStatedChanges(compared, services, {
            ...scope,
            deadlineAt: Math.min(scope.deadlineAt, Date.now() + SIDE_MS),
          }),
          input.stated_changes_offset,
          window.limit,
          notices,
        )
      : { stated_changes: [] };
    notices.add(
      ...documentNotices(shown, { lists: catalog.lists(), showsStanding: false }),
      ...texts.flatMap((text) => (text.miss ? uncheckedText(text) : [])),
      notice,
    );
    notices.send(ctx);

    return known({
      old: refTo(compared.old, cards[0]?.published),
      new: compared.newer.map((text, i) => refTo(text, cards[i + 1]?.published)),
      relation: compared.relation,
      ...stated,
      counts: countsOf(compared),
      total: rows.length,
      rows: page.map((row) => toRow(row, shows)),
      not_found: compared.asked
        .filter((asked) => asked.sections.length === 0)
        .map(({ given, isUnread, nearest }) =>
          sectionMiss(given, isUnread ? 'not_read' : 'not_in_document', nearest),
        ),
      documents: cards,
      next_cursor:
        next === undefined
          ? undefined
          : encodeTextCursor('standards_compare_versions', args, { offset: next, texts: marks }),
    });
  },

  format: (result) => [
    {
      type: 'text',
      text: blocks(
        list([
          textLine('old', result.old),
          ...result.new.map((text) => textLine('new', text)),
          line(fact('relation', result.relation), fact('total', result.total)),
          `counts: ${Object.entries(result.counts)
            .map(([change, count]) => `${count} ${change}`)
            .join(', ')}`,
        ]),
        line(
          fact('stated_changes_total', result.stated_changes_total),
          fact('stated_changes_next_offset', result.stated_changes_next_offset),
        ),
        ...result.stated_changes.map(({ text, title, url }) =>
          quote(`stated_changes, in the publisher's words: ${link(title, url)}`, text),
        ),
        field(
          'stated_changes_url',
          result.stated_changes_url && link('', result.stated_changes_url),
        ),
        ...result.rows.map(rowLines),
        list(sectionMisses(result.not_found)),
        ...result.documents.map((document) => card(document)),
        more(result.next_cursor),
      ),
    },
  ],
});

/** Checks every text of a walk against the one that is read now. Both have the older one first. */
function confirmTexts(before: readonly TextMark[], now: readonly TextMark[]): void {
  const gone = { hash: '', version: '' };
  for (const [i, mark] of before.entries()) confirmText(mark, now[i] ?? gone);
  for (const mark of now.slice(before.length)) confirmText(mark, gone);
}
