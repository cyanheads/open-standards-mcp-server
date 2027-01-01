/**
 * @fileoverview A document as results show it: the card in `documents`, and the standing that a row repeats.
 * @module src/mcp-server/tools/wire/document-card
 */

import { z } from '@cyanheads/mcp-ts-core';
import { BODY_IDS, canTextChange } from '../../../domain/bodies.js';
import type {
  Block,
  CatalogEntry,
  Currency,
  DocumentRef,
  ParsedDocument,
} from '../../../domain/model.js';
import type { DetailedEntry } from '../../../services/catalog/catalog-service.js';
import type { DescribedDocument } from '../../../services/search/described-documents.js';
import { type TextAccess, textAccess } from '../../../services/search/document-search.js';
import type { ReadResult } from '../../../services/sources/source-adapter.js';
import { known } from './known.js';

/** Why a publisher's text can't be read. */
export type UnreadableReason = Extract<ReadResult, { state: 'unreadable' }>['why'];

/** A document of a result, with what the result shows of it. A `DescribedDocument` of the searches is one once `hasPage` is added. */
export interface ShownDocument
  extends Pick<DescribedDocument, 'attribution' | 'currency' | 'entry' | 'stored' | 'version'>,
    Partial<Pick<DetailedEntry, 'isChecked'>> {
  /** The blocks of its text that the result shows. Absent: none. */
  blocks?: readonly Pick<Block, 'page' | 'text'>[];
  /** The text that was read, `Opened.document`. Absent for a document known from the lists alone, and for one that `stored` describes. */
  document?: Pick<ParsedDocument, 'lacksChapters' | 'stamp' | 'version'>;
  /** Whether its publisher has a page of its own for each document: `catalog.sourceOf(id)?.adapter.detail !== undefined`. */
  hasPage: boolean;
  /** Why there is no text, when a read has just found that out. */
  why?: UnreadableReason;
}

const documentRefShape = {
  document: z
    .string()
    .optional()
    .describe('Its id, to cite it by. Absent when this server does not carry it.'),
  title: z.string().describe('Its title.'),
  url: z.string().describe('Its address.'),
  version: z
    .string()
    .optional()
    .describe('Its version. Given when both are versions of one specification.'),
  status: z
    .string()
    .optional()
    .describe('Its own status, given when it is a draft or no longer current itself.'),
  is_current: z
    .boolean()
    .optional()
    .describe('False when it is itself no longer current. Absent otherwise.'),
  is_draft: z.boolean().optional().describe('True when it is a draft. Absent otherwise.'),
  via: z
    .array(z.string())
    .optional()
    .describe('Ids of the documents between the two, nearest first. Absent when there are none.'),
  in_force: z
    .boolean()
    .optional()
    .describe('True when the publisher presents it as the one in force. Absent otherwise.'),
};
const documentRefSchema = z.object(documentRefShape).describe('Another document.');

/** The standing of a document, which each row about it repeats. */
export const standingShape = {
  is_current: z
    .boolean()
    .optional()
    .describe(
      'False when the publisher replaced, withdrew, or retired the document, when it expired, or when a later edition is in force. Absent when that is not known.',
    ),
  is_draft: z
    .boolean()
    .optional()
    .describe('True when the publisher has not finished the document. Absent when not known.'),
  status: z
    .string()
    .describe(
      "The publisher's status. For OpenTelemetry, Unknown means the text has not been verified and Not stated means the text gives no overall status.",
    ),
};

/** The fields of `standingShape`. A source outside the catalog can have no `status`, and then the field is absent. */
export const standing = <S extends string | undefined>({
  isCurrent,
  isDraft,
  status,
}: Pick<Currency, 'isCurrent' | 'isDraft'> & { status: S }) =>
  known({ is_current: isCurrent, is_draft: isDraft, status });

/** Access describes how a call gets the text. A release tag alone cannot confirm a file. */
export const textAccessSchema = z
  .enum(['indexed', 'live', 'link_only'])
  .describe(
    'indexed: standards_search_sections searches its text. live: the server tries to read it on request, so availability can be unknown. link_only: the server cannot read its text.',
  );

const documentCardShape = {
  id: z.string().describe('The id that rows name it by, and to cite it by.'),
  title: z.string().describe('Its title.'),
  body: z.enum(BODY_IDS).describe('The publisher.'),
  version: z
    .string()
    .optional()
    .describe(
      'The version whose text this result shows, or the one listed when it shows none. Absent when the publisher prints none.',
    ),
  published: z
    .string()
    .optional()
    .describe('When it was published: a year, a month, or a day. Absent when not known.'),
  url: z.string().describe('Its address, for a person to open.'),
  text: textAccessSchema,
  text_read_on: z
    .string()
    .optional()
    .describe('The day its text was read. Given only for a document whose text changes in place.'),
  currency: z
    .object({
      ...standingShape,
      superseded_by: z
        .array(documentRefSchema)
        .describe('What the publisher says replaced it, at the end of any chain of replacements.'),
      updated_by: z
        .array(documentRefSchema)
        .describe('Documents that change this one. Their changes are not in its text.'),
      newer_in_series: z
        .array(documentRefSchema)
        .describe(
          'Later versions, editions, and drafts, which the publisher does not call a replacement.',
        ),
      withdrawn_on: z.string().optional().describe('The day it was withdrawn, when known.'),
      expires_on: z.string().optional().describe('The day it expires or expired, when known.'),
      checked_at: z
        .string()
        .describe("When the publisher's list this comes from was last read, ISO 8601."),
    })
    .describe('Whether it still stands, as its publisher has it.'),
  publisher_note: z
    .string()
    .optional()
    .describe('A warning the publisher prints beside the document. Absent when there is none.'),
  extracted_from: z
    .literal('pdf')
    .optional()
    .describe('pdf when text shown in this result was taken from a PDF. Absent otherwise.'),
  attribution: z.string().describe('The credit to pass on with its text.'),
  licence: z.string().describe('The terms its text is given under.'),
  licence_url: z.string().describe('Where the terms can be read.'),
  status_text: z
    .string()
    .optional()
    .describe(
      'The line in which the document states its own status and date. Absent when it has none, or its text was not read.',
    ),
};

/** The card. A tool that adds to it extends this, and describes the result again: `extend()` drops the description. */
export const documentCardSchema = z
  .object(documentCardShape)
  .describe('A document, whether it still stands, and the credit its text needs.');

export type DocumentCard = z.infer<typeof documentCardSchema>;

const documentRef = (ref: DocumentRef) =>
  known({
    document: ref.document,
    title: ref.title,
    url: ref.url,
    version: ref.version,
    status: ref.status,
    is_current: ref.isCurrent,
    is_draft: ref.isDraft,
    via: ref.via,
    in_force: ref.inForce,
  });

/** Whether what is shown is an older version of its entry. `currencyFor()` then leads to the latest one. */
export const isOlderVersion = ({ currency, entry }: Pick<ShownDocument, 'currency' | 'entry'>) =>
  currency.newerInSeries.some(({ document }) => document === entry.id);

/** The text a result is about, and when it was read. */
const readText = ({ document, stored }: ShownDocument) =>
  document ?? (stored?.stamp && { stamp: stored.stamp, version: stored.version });

/** The version that is shown: that of the text, or else the entry's own. */
export const shownVersion = (shown: ShownDocument): string | undefined =>
  shown.version?.version ?? readText(shown)?.version ?? shown.entry.version;

/** How the text of a document can be had. */
export function accessTo({ document, entry, hasPage, stored, why }: ShownDocument): TextAccess {
  if (why !== undefined) return 'link_only';
  if (document) return stored?.scope === 'index' ? 'indexed' : 'live';
  return textAccess(entry, stored, hasPage);
}

/** The card of one document. */
export function documentCard(shown: ShownDocument): DocumentCard {
  const { attribution, blocks = [], currency, entry, version } = shown;
  const isOlder = isOlderVersion(shown);
  const readAt = readText(shown)?.stamp.readAt;
  return known({
    id: entry.id,
    title: entry.title,
    body: entry.body,
    version: shownVersion(shown),
    // The entry's date is that of its latest version.
    published: isOlder ? version?.published : (version?.published ?? entry.published),
    url: version?.url ?? entry.url,
    text: accessTo(shown),
    text_read_on: !isOlder && canTextChange(entry) ? readAt?.slice(0, 10) : undefined,
    currency: known({
      ...standing(currency),
      superseded_by: currency.supersededBy.map(documentRef),
      updated_by: currency.updatedBy.map(documentRef),
      newer_in_series: currency.newerInSeries.map(documentRef),
      withdrawn_on: currency.withdrawnOn,
      expires_on: currency.expiresOn,
      checked_at: currency.checkedAt,
    }),
    publisher_note: entry.publisherNote,
    extracted_from: blocks.some(({ page }) => page !== undefined) ? ('pdf' as const) : undefined,
    attribution: attribution.credit,
    licence: attribution.licence,
    licence_url: attribution.licenceUrl,
    status_text: attribution.statusText,
  });
}

const candidateShape = {
  id: z.string().describe('Its id. Pass it in place of the reference.'),
  title: z.string().describe('Its title.'),
  status: z.string().describe("Its status in its publisher's own words."),
  is_current: z
    .boolean()
    .optional()
    .describe('False when it is no longer current. Absent otherwise.'),
  url: z.string().describe('Its address.'),
};

/** The fewest facts that tell candidates apart. */
export const candidateSchema = z
  .object(candidateShape)
  .describe('A document that the reference may mean.');

/** A document that a reference may mean. */
export const candidate = ({ currency, id, title, url }: CatalogEntry) =>
  known({
    id,
    title,
    status: currency.status,
    is_current: currency.isCurrent === false ? false : undefined,
    url,
  });
