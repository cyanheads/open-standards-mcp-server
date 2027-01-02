/**
 * @fileoverview Checks citations of standards in bulk, and describes the documents they name.
 * @module src/mcp-server/tools/definitions/standards-get-documents.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { BODIES } from '../../../domain/bodies.js';
import type { Erratum, Locator } from '../../../domain/model.js';
import { outlineOf } from '../../../domain/reading.js';
import type { VersionList } from '../../../services/catalog/catalog-service.js';
import {
  type CheckedDocument,
  type CitationResult,
  type CitedSection,
  checkCitations,
  type Unchecked,
} from '../../../services/library/citation-check.js';
import { uncheckedNote } from '../../../services/library/current-sections.js';
import { type DocumentErrata, readErrata } from '../../../services/library/document-errata.js';
import { getServices, type Services } from '../../../services/services.js';
import type { CallScope } from '../../../services/sources/source-adapter.js';
import { candidateLines, card } from '../render/card.js';
import { errataCountLine, erratumLines } from '../render/errata.js';
import {
  blocks,
  code,
  codes,
  currentSections,
  fact,
  field,
  line,
  link,
  list,
  type Part,
  plain,
  sectionLine,
} from '../render/lines.js';
import { quoteIfAny } from '../render/quote.js';
import { callScope } from '../wire/call-scope.js';
import {
  candidate,
  candidateSchema,
  type DocumentCard,
  documentCard,
  documentCardSchema,
  standingShape,
} from '../wire/document-card.js';
import {
  errataCounts,
  errataCountsSchema,
  erratumSchema,
  sortErrata,
  wireErratum,
} from '../wire/errata.js';
import { optionalChoices, readWholeNumber, references, wholeNumber } from '../wire/inputs.js';
import { known } from '../wire/known.js';
import { clampLimit, limitInput } from '../wire/limits.js';
import {
  documentNotices,
  Notices,
  noticeEnrichment,
  noticeTrailer,
  unreadListNotices,
} from '../wire/notices.js';
import {
  currentSection,
  currentSectionSchema,
  sectionName,
  sectionNameSchema,
  sectionRef,
  sectionRefSchema,
  sectionState,
  sectionStateShape,
} from '../wire/section-ref.js';
import { guidanceFor } from '../wire/unresolved.js';

/** How long the errata, versions, and abstracts may take on top of the citations. */
const SIDE_MS = 12_000;
/** How many references one call looks up. */
const MOST_CHECKED = 100;
/** How many documents `include` adds to. */
const MOST_INCLUDED = 5;
const OUTLINE_DEPTH = 2;
/** How many errata one call returns for each included document. */
const ERRATA_PAGE = { standard: 25, cap: 500 };

const listed = new Intl.ListFormat('en');

const citedSectionSchema = z
  .object({
    ...sectionRefSchema.shape,
    withdrawn: sectionStateShape.withdrawn,
    current_sections: z
      .array(currentSectionSchema)
      .optional()
      .describe(
        'Where its text is now, when the document is no longer current or the publisher moved the section. Empty: no section of the later documents pairs with it. Absent: nothing took its place, or the notice says what could not be read.',
      ),
  })
  .describe('The section that is cited.');

const referenceSchema = z
  .object({
    reference: z.string().describe('The reference as the call gave it.'),
    outcome: z
      .enum([
        'found',
        'ambiguous',
        'section_not_found',
        'section_not_checked',
        'never_issued',
        'not_covered',
        'not_found',
        'unavailable',
      ])
      .describe(
        'found: the document exists, and so does the section when one was given. ambiguous: several documents fit, or several of a group have the section. section_not_found: the document exists and the section does not. section_not_checked: the document exists, and its text was not read. never_issued: the number was given to no document. not_covered: from a publisher this server does not carry. not_found: no list has it. unavailable: what is needed to tell could not be read, so nobody knows.',
      ),
    documents: z
      .array(z.string())
      .describe(
        'Ids of the documents it names: one, or several for a group such as BCP 14. Empty when it names none. documents describes each.',
      ),
    version: z
      .string()
      .optional()
      .describe(
        'The version it names, when that is not the latest. standards_get_sections takes it in version.',
      ),
    is_current: standingShape.is_current.describe(
      'False when a document it names was replaced, withdrawn, or retired, when it expired, or when a later edition is in force. Absent when that is not known.',
    ),
    is_draft: standingShape.is_draft.describe(
      'True when the publisher has not finished a document it names. Absent when that is not known.',
    ),
    section: citedSectionSchema.optional().describe('The section it cites, when that was found.'),
    erratum: erratumSchema
      .optional()
      .describe(
        'The RFC erratum cited directly, independent of include and errata paging. Its first matching section is shown when available.',
      ),
    nearest: z
      .array(sectionNameSchema)
      .optional()
      .describe('For section_not_found: sections with a close address or heading.'),
    candidates: z
      .array(candidateSchema)
      .optional()
      .describe('Documents it may mean. Offered, not chosen. Absent when there are none.'),
    also_named: z
      .array(z.string())
      .optional()
      .describe(
        'Ids of other documents with this name, set aside because they are no longer current or are earlier versions. Absent when there are none.',
      ),
    guidance: z.string().optional().describe('What to do next. Absent when nothing is open.'),
  })
  .describe('What became of one reference.');

const outlineRowSchema = z
  .object({
    ...sectionNameSchema.shape,
    depth: z.number().describe('How deep the heading is, 1 at the top.'),
    role: z
      .string()
      .describe('What it is for: body, changes, front, toc, references, boilerplate, and so on.'),
    level: sectionStateShape.level,
    subsections: z.number().describe('How many sections are nested in it, at every depth.'),
  })
  .describe('A section.');

const versionSchema = z
  .object({
    version: z
      .string()
      .describe('Its name. standards_get_sections and standards_compare_versions take it.'),
    published: z.string().optional().describe('When it was published. Absent when not known.'),
    status: z
      .string()
      .optional()
      .describe("Its status in its publisher's own words. Absent when not given."),
    url: z.string().describe('Its address.'),
  })
  .describe('A version of the document.');

const documentSchema = documentCardSchema
  .extend({
    authors: z
      .array(z.string())
      .optional()
      .describe('Its authors and editors, as the publisher lists them. Absent when it lists none.'),
    citation: z.string().describe('One line to cite it by.'),
    errata_counts: errataCountsSchema
      .optional()
      .describe(
        'How many errata were reported on it, by status. Absent when its publisher keeps no list, or when that could not be read.',
      ),
    outline: z
      .array(outlineRowSchema)
      .optional()
      .describe('For include outline: its sections down to outline_depth, in order.'),
    versions: z
      .array(versionSchema)
      .optional()
      .describe('For include versions: its versions, newest first.'),
    abstract: z
      .string()
      .optional()
      .describe("For include abstract: the publisher's own. Absent when it gives none."),
    errata: z
      .array(erratumSchema)
      .optional()
      .describe(
        'For include errata: one page of errata reported on it, accepted first (verified, held, reported, rejected), then by number. Starts at errata_offset, up to errata_limit.',
      ),
    errata_next_offset: z
      .number()
      .optional()
      .describe(
        'For include errata: pass as errata_offset to read the next page of errata. Absent on the last page.',
      ),
  })
  .describe('A document, whether it still stands, and the credit its text needs.');

const outputSchema = z.object({
  references: z.array(referenceSchema).describe('One row for each reference, in the order given.'),
  documents: z.array(documentSchema).describe('The documents that the references name, each once.'),
  deferred: z
    .array(z.string())
    .describe(
      `References that were not looked up, since one call takes ${MOST_CHECKED}. Pass them as references to continue. Empty when there are none.`,
    ),
});

type ReferenceRow = z.infer<typeof referenceSchema>;
type DocumentRow = z.infer<typeof documentSchema>;

/** What a call gets for a document beside its card. */
interface Extras {
  errata: DocumentErrata;
  /** `include` applies to it. */
  isIncluded: boolean;
  versions?: VersionList;
}

/** Which slice of each included document's sorted errata to return. */
interface ErrataWindow {
  limit: number;
  offset: number;
}

/** True or false when it is so for all the documents a reference names, or for one of them. */
function standingOf(documents: readonly CheckedDocument[]) {
  if (documents.length === 0) return {};
  const current = documents.map(({ currency }) => currency.isCurrent);
  const draft = documents.map(({ currency }) => currency.isDraft);
  return {
    is_current: current.includes(false) ? false : current.includes(undefined) ? undefined : true,
    is_draft: draft.includes(true) ? true : draft.includes(undefined) ? undefined : false,
  };
}

const citedSection = ({ current, document, section }: CitedSection) =>
  known({
    ...sectionRef(document.entry.id, section),
    withdrawn: sectionState(section).withdrawn,
    current_sections: current?.map(currentSection),
  });

const candidatesOf = (result: CitationResult) => {
  const entries =
    result.outcome === 'ambiguous'
      ? result.candidates
      : result.outcome === 'unresolved' && result.why === undefined
        ? result.answer.near
        : [];
  return entries.length > 0 ? entries.map(candidate) : undefined;
};

function toReferenceRow(result: CitationResult): ReferenceRow {
  const { alsoNamed, documents, reference } = result;
  const [only, ...others] = documents;
  return known({
    reference,
    outcome: result.outcome === 'unresolved' ? result.answer.outcome : result.outcome,
    documents: documents.map(({ entry }) => entry.id),
    version: others.length === 0 ? only?.version?.version : undefined,
    ...standingOf(documents),
    erratum: result.erratum && wireErratum(result.erratum),
    section:
      result.outcome === 'found' ? result.section && citedSection(result.section) : undefined,
    nearest: result.outcome === 'section_not_found' ? result.nearest.map(sectionName) : undefined,
    candidates: candidatesOf(result),
    also_named: alsoNamed.length > 0 ? alsoNamed : undefined,
    guidance: guidanceOf(result),
  });
}

/** What to do next about a reference that leaves something open. */
function guidanceOf(result: CitationResult): string | undefined {
  const { documents, reference } = result;
  switch (result.outcome) {
    case 'found': {
      const { alsoAt = [], document, section } = result.section ?? {};
      if (!section || !document || alsoAt.length === 0) return;
      const ids = [section, ...alsoAt].map(({ id }) => id);
      const named = ids.length > 5 ? [...ids.slice(0, 5), `${ids.length - 5} more`] : ids;
      return `${ids.length} sections of ${document.entry.id} fit this address: ${listed.format(named)}. standards_get_sections reads them all.`;
    }
    case 'ambiguous':
      return 'Pass one of the candidate ids.';
    case 'section_not_found': {
      const next =
        'Call again with include: ["outline"] and a larger outline_depth to see every section.';
      return namesSeveral(result.locator)
        ? `Cite one section in each reference, or pass them all to standards_get_sections in sections. ${next}`
        : next;
    }
    case 'section_not_checked':
      return guidanceForText(result.why, documents);
    case 'unresolved': {
      const { answer, why } = result;
      if (why !== undefined) {
        const [entry] = answer.near;
        return `Only the text of ${entry?.id ?? 'the document'} shows whether it has version ${answer.missingVersion}. ${guidanceForText(why, documents)}`;
      }
      return guidanceFor(reference, answer, { includeDeferred: false });
    }
    default:
      return result satisfies never;
  }
}

/** `15.6.4 and §9.2`. */
const namesSeveral = ({ value }: Locator) =>
  (value.match(/(?<![\w.])(?:[A-Z]|\d+)(?:\.\d+)+(?![\w])/g) ?? []).length > 1;

/** What to do about a text that wasn't read. */
function guidanceForText(why: Unchecked, documents: readonly CheckedDocument[]): string {
  const [document] = documents;
  switch (why) {
    case 'being_read':
      return 'It is still being read. Call again in a minute.';
    case 'failed':
      return `It could not be read from ${document ? BODIES[document.entry.body].name : 'its publisher'}. Call again in a minute.`;
    case 'not_reached':
      return 'Call again with this reference alone.';
    case 'no_text':
      return document
        ? `${document.entry.id} has no text this server can read. Open ${document.version?.url ?? document.entry.url}.`
        : 'It has no text this server can read.';
    default:
      return why satisfies never;
  }
}

/** One printed line: authors, title, id with its version, publisher, date, and address. */
function citationOf(
  { body, id, published, title, url, version }: DocumentCard,
  authors: readonly string[] = [],
): string {
  const parts = [
    authors.join(', '),
    title,
    version === undefined || version === published ? id : `${id}, version ${version}`,
    [BODIES[body].name, published].filter(Boolean).join(', '),
  ];
  return [...parts.filter(Boolean).map((part) => `${part.replace(/\.$/, '')}.`), url].join(' ');
}

function sliceErrata(errata: readonly Erratum[], { limit, offset }: ErrataWindow) {
  const sorted = sortErrata(errata);
  const end = offset + limit;
  return {
    errata: sorted.slice(offset, end).map(wireErratum),
    nextOffset: end < sorted.length ? end : undefined,
  };
}

function toDocumentRow(
  document: CheckedDocument,
  { errata, isIncluded, versions }: Extras,
  {
    depth,
    errataWindow,
    include,
  }: { depth: number; errataWindow?: ErrataWindow | undefined; include: ReadonlySet<string> },
): DocumentRow {
  const { entry, text } = document;
  const wants = (what: string) => isIncluded && include.has(what);
  const own = shownOf(document);
  const base = documentCard(own);
  const errataPage =
    wants('errata') && errata.state === 'read' && errataWindow
      ? sliceErrata(errata.errata, errataWindow)
      : undefined;
  return known({
    ...base,
    authors: entry.authors,
    citation: citationOf(base, entry.authors),
    errata_counts: errata.state === 'read' ? errataCounts(errata.errata) : undefined,
    outline: wants('outline')
      ? text &&
        outlineOf(text.sections, depth).map(({ nested, section }) =>
          known({
            ...sectionName(section),
            depth: section.level,
            role: section.role,
            level: section.conformanceLevel,
            subsections: nested,
          }),
        )
      : undefined,
    versions:
      versions?.state === 'read'
        ? versions.versions.map(({ published, status, url, version }) =>
            known({ version, published, status, url }),
          )
        : undefined,
    abstract: wants('abstract') ? entry.abstract : undefined,
    errata: errataPage?.errata,
    errata_next_offset: errataPage?.nextOffset,
  });
}

/** A document as the card and the notices take it. */
const shownOf = ({ read, text: _, ...document }: CheckedDocument) => ({
  ...document,
  ...(read && { document: read }),
});

/** What `include` asks for that is not in the text or the list. Neither holds up the citations for long. */
async function extrasOf(
  documents: readonly CheckedDocument[],
  include: ReadonlySet<string>,
  { catalog }: Services,
  scope: CallScope,
): Promise<{ documents: CheckedDocument[]; extras: Extras[] }> {
  const side = { ...scope, deadlineAt: Math.min(scope.deadlineAt, Date.now() + SIDE_MS) };
  const [errataOf, completed] = await Promise.all([
    readErrata(
      documents.map(({ entry }) => entry),
      catalog,
      side,
    ),
    Promise.all(
      documents.map(async (document, i) => {
        const isIncluded = i < MOST_INCLUDED;
        const { entry, hasPage } = document;
        const needsPage = include.has('abstract') && entry.abstract === undefined && hasPage;
        const [page, versions] = await Promise.all([
          isIncluded && needsPage ? catalog.detail(entry, side, SIDE_MS) : undefined,
          isIncluded && include.has('versions') ? catalog.versions(entry, side) : undefined,
        ]);
        return {
          document: page ? { ...document, entry: page.entry, isChecked: page.isChecked } : document,
          isIncluded,
          versions,
        };
      }),
    ),
  ]);
  return {
    documents: completed.map(({ document }) => document),
    extras: completed.map(({ document, isIncluded, versions }) => ({
      errata: errataOf(document.entry.id),
      isIncluded,
      ...(versions && { versions }),
    })),
  };
}

/** Paging notices for included errata: whether another page exists, and any document where `errata_offset` is past the end. */
function errataNotices(
  first: readonly CheckedDocument[],
  extras: readonly Extras[],
  window: ErrataWindow | undefined,
): string[] {
  if (!window) return [];
  const nextOffset = window.offset + window.limit;
  const more = new Set<string>();
  const pastEnd: string[] = [];
  for (const [i, { entry }] of first.entries()) {
    const errata = extras[i]?.errata;
    if (errata?.state !== 'read') continue;
    const total = errata.errata.length;
    if (nextOffset < total) more.add(entry.id);
    else if (window.offset > 0 && window.offset >= total) {
      pastEnd.push(
        `${entry.id} has ${total} ${total === 1 ? 'erratum' : 'errata'}, so errata_offset ${window.offset} is past the end.`,
      );
    }
  }
  return [
    ...(more.size > 0
      ? [
          `${listed.format([...more])} ${more.size === 1 ? 'has' : 'have'} more errata. Pass errata_offset ${nextOffset} to continue.`,
        ]
      : []),
    ...pastEnd,
  ];
}

/** What `include` asked for and the result doesn't have, or has only in part. */
function includeNotices(
  documents: readonly CheckedDocument[],
  extras: readonly Extras[],
  include: ReadonlySet<string>,
  errataWindow?: ErrataWindow,
): (string | undefined)[] {
  const first = documents.slice(0, MOST_INCLUDED);
  const without = include.has('outline')
    ? first.filter(({ text, why }) => !text && why === undefined).map(({ entry }) => entry.id)
    : [];
  return [
    include.size > 0 && documents.length > MOST_INCLUDED
      ? `What include asked for was added to the first ${MOST_INCLUDED} documents. Name the others in another call.`
      : undefined,
    without.length > 0
      ? `${listed.format(without)} could not be read in time, so ${without.length === 1 ? 'it has' : 'they have'} no outline here. Call again in a minute with ${without.length === 1 ? 'it' : 'them'} alone.`
      : undefined,
    ...first.map(({ entry, hasPage, isChecked }) =>
      include.has('abstract') && entry.abstract === undefined && hasPage && isChecked === false
        ? `The publisher's page for ${entry.id} could not be read, so its abstract is missing here. Call again in a minute.`
        : undefined,
    ),
    ...documents.flatMap(({ entry }, i) => {
      const versions = extras[i]?.versions;
      if (!versions) return [];
      if (versions.state === 'unread') {
        return `The versions of ${entry.id} could not be read. Call again in a minute.`;
      }
      if (!versions.isPartial) return [];
      return versions.versions.length > 1
        ? `${entry.id} has a version for every change, and only the latest are listed. Give a date for another, as in ${entry.id} as of 2026-06-01.`
        : `${entry.id} has a version for every change, so only the current one is listed. Give a date, as in ${entry.id} as of 2026-06-01.`;
    }),
    ...documents.map(({ entry }, i) =>
      extras[i]?.errata.state === 'unread'
        ? `The errata of ${BODIES[entry.body].name} documents could not be read, so none are counted. Call again in a minute.`
        : undefined,
    ),
    ...errataNotices(first, extras, errataWindow),
  ];
}

/** Whether a document came after this one in which a section could be looked for. */
const hasSuccessor = ({ currency }: DocumentCard) =>
  currency.is_current === false &&
  (currency.superseded_by.length > 0 || currency.newer_in_series.some(({ in_force }) => in_force));

const referenceLines = (row: ReferenceRow, documents: readonly DocumentRow[]): string => {
  const { section } = row;
  const isUnchecked =
    row.is_current === false &&
    section !== undefined &&
    section.current_sections === undefined &&
    documents.some((document) => document.id === section.document && hasSuccessor(document));
  return blocks(
    `**reference** ${code(row.reference)}`,
    list([
      line(
        fact('outcome', row.outcome),
        codes('documents', row.documents),
        fact('version', row.version),
        row.documents.length > 0 && fact('is_current', row.is_current ?? 'unknown'),
        row.documents.length > 0 && fact('is_draft', row.is_draft ?? 'unknown'),
      ),
      field('guidance', row.guidance && plain(row.guidance)),
      section && line(`section: ${sectionLine(section)}`, fact('withdrawn', section.withdrawn)),
      ...currentSections(section?.current_sections),
      isUnchecked && 'current_sections: not checked.',
      ...(row.nearest ?? []).map((near) => `nearest: ${sectionLine(near)}`),
      ...candidateLines(row.candidates),
      codes('also_named', row.also_named),
    ]),
    row.erratum && erratumLines(row.erratum),
  );
};

const documentLines = (document: DocumentRow): string => {
  const {
    abstract,
    authors,
    citation,
    errata,
    errata_counts,
    errata_next_offset,
    outline,
    versions,
  } = document;
  const totalErrata =
    errata_counts === undefined
      ? 0
      : errata_counts.verified +
        errata_counts.held +
        errata_counts.reported +
        errata_counts.rejected;
  const extra: Part[] = [
    field('authors', (authors ?? []).map(plain).join(', ')),
    field('citation', plain(citation)),
    errata_counts && errataCountLine('errata_counts', errata_counts),
    ...(versions ?? []).map((each) =>
      line(
        `versions: ${code(each.version)} ${link('', each.url)}`,
        fact('published', each.published),
        fact('status', each.status),
      ),
    ),
    versions?.length === 0 && 'versions: none are listed.',
    ...(outline ?? []).map((section) =>
      line(
        `outline: ${sectionLine(section)}`,
        fact('depth', section.depth),
        fact('role', section.role),
        fact('level', section.level),
        fact('subsections', section.subsections),
      ),
    ),
    errata?.length === 0 &&
      (totalErrata > 0 ? 'errata: none at this offset.' : 'errata: none were reported.'),
    fact('errata_next_offset', errata_next_offset),
  ];
  return blocks(
    card(document, extra),
    quoteIfAny("abstract: the publisher's own", abstract),
    ...(errata ?? []).map(erratumLines),
  );
};

export const standardsGetDocuments = tool('standards_get_documents', {
  title: 'Look up standards documents',
  description:
    "Look up standards documents and check citations. Pass references as they are written in code, docs, or a bibliography, such as RFC 2616 §10.5.4, WCAG 2.1 SC 1.4.11, SP 800-53 AC-2(3), BCP 14, or a spec URL. Says for each whether it exists, whether it is current, what replaced it, and where a cited section's text lives now. Takes up to 100 at once. Can also return the outline, versions, abstract, and errata.",
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    references: references(
      500,
      `Citations, one document in each, with or without a section. For an RFC erratum, pass EID 7138 or its RFC Editor URL. The first ${MOST_CHECKED} are looked up, and the rest come back in deferred.`,
    ),
    include: optionalChoices(
      ['outline', 'versions', 'abstract', 'errata'],
      `What to add for the first ${MOST_INCLUDED} documents. Leave it out for the card alone.`,
    ),
    outline_depth: z
      .preprocess((value) => {
        if (typeof value !== 'string') return value;
        return value.trim() === '' ? OUTLINE_DEPTH : Number(value);
      }, wholeNumber())
      .prefault(OUTLINE_DEPTH)
      .meta({
        description: `How many levels of headings the outline has. ${OUTLINE_DEPTH} unless given. A number above the depth of the document returns every section.`,
        type: 'integer',
      }),
    errata_limit: limitInput(
      ERRATA_PAGE,
      'errata per document',
      'Ignored unless include has errata.',
    ),
    errata_offset: z
      .preprocess((value) => readWholeNumber(value, 0), wholeNumber(0))
      .prefault(0)
      .meta({
        description:
          'How many errata to skip for each document when include has errata. 0 unless given. Pass errata_next_offset from the page before to continue. Ignored unless include has errata.',
        type: 'integer',
      }),
  }),
  output: outputSchema,
  enrichment: noticeEnrichment,
  enrichmentTrailer: noticeTrailer,
  errors: [
    {
      reason: 'invalid_input',
      code: JsonRpcErrorCode.ValidationError,
      when: 'Every reference is blank, or errata_limit is over the cap where the operator refuses that',
      recovery:
        'Correct the argument named in the message and call again. standards_list_reference with topic references shows how to write a citation.',
    },
  ],

  async handler(input, ctx) {
    if (input.references.length === 0) {
      throw ctx.fail('invalid_input', 'references holds no citation: each item is blank.');
    }
    const include = new Set<string>(input.include);
    const clamped = include.has('errata')
      ? clampLimit(input.errata_limit, ERRATA_PAGE, ctx, 'errata_limit')
      : undefined;
    const errataWindow =
      clamped === undefined ? undefined : { limit: clamped.limit, offset: input.errata_offset };
    const services = getServices();
    const scope = callScope(ctx);
    const deferred = input.references.slice(MOST_CHECKED);
    const checked = await checkCitations(
      input.references.slice(0, MOST_CHECKED),
      { texts: include.has('outline') ? MOST_INCLUDED : 0 },
      services,
      scope,
    );
    const { documents, extras } = await extrasOf(
      distinct(checked.documents),
      include,
      services,
      scope,
    );

    const notices = new Notices();
    notices.add(
      clamped?.notice,
      deferred.length > 0
        ? `${deferred.length} references were not looked up. Pass deferred as references to continue.`
        : undefined,
      ...includeNotices(documents, extras, include, errataWindow),
      ...checked.results.flatMap(({ outcome, unreadLists }) =>
        outcome === 'unresolved'
          ? unreadListNotices(unreadLists.filter(({ deferred }) => deferred))
          : unreadListNotices(unreadLists),
      ),
      uncheckedNote(checked),
      ...documentNotices(documents.map(shownOf), {
        lists: services.catalog.lists(),
        showsStanding: true,
      }),
    );
    notices.send(ctx);

    return {
      references: checked.results.map(toReferenceRow),
      documents: documents.map((document, i) =>
        toDocumentRow(document, extras[i] ?? { errata: { state: 'none' }, isIncluded: false }, {
          depth: input.outline_depth,
          errataWindow,
          include,
        }),
      ),
      deferred,
    };
  },

  format: (result) => [
    {
      type: 'text',
      text: blocks(
        ...result.references.map((row) => referenceLines(row, result.documents)),
        ...result.documents.map(documentLines),
        list(result.deferred.map((reference) => `deferred: ${code(reference)}`)),
      ),
    },
  ],
});

/** One for each version of a document. `SP 800-53` and `SP 800-53 5.2.0` name the same text, and the row of one that was read says more. */
function distinct(documents: readonly CheckedDocument[]): CheckedDocument[] {
  const rows = new Map<string, CheckedDocument>();
  for (const document of documents) {
    const key = `${document.entry.id}@${document.version?.version ?? ''}`;
    const held = rows.get(key);
    if (!held || (!held.read && document.read)) rows.set(key, document);
  }
  return [...rows.values()];
}
