/**
 * @fileoverview How much a search went through, and which documents it could not: the fields that keep an empty result from reading as an answer.
 * @module src/mcp-server/tools/wire/coverage
 */

import { z } from '@cyanheads/mcp-ts-core';
import { BODY_IDS } from '../../../domain/bodies.js';
import { quotaEndsAt } from '../../../services/http/host-client.js';
import type { BodyCoverage, NotSearched } from '../../../services/search/search-reads.js';
import { candidate, candidateSchema } from './document-card.js';
import { known } from './known.js';
import { whenToCallAgain } from './notices.js';
import { guidanceFor } from './unresolved.js';

const coverageShape = {
  body: z.enum(BODY_IDS).describe('The publisher.'),
  documents: z
    .number()
    .optional()
    .describe(
      "How many of its documents the index is for, or how many the call names. Absent while the publisher's list has not been read.",
    ),
  indexed: z
    .number()
    .describe('How many of them had their text in the index, those of read_now included.'),
  read_now: z.number().describe('How many were read from the publisher for this call.'),
  unreadable: z.number().describe('How many have no text this server can read.'),
  complete: z.boolean().describe('True when nothing of this publisher was left out.'),
};

/** One publisher of a search. */
export const coverageSchema = z
  .object(coverageShape)
  .describe('How much of one publisher was searched.');

export const coverageRow = ({
  body,
  documents,
  indexed,
  isComplete,
  isListed,
  readNow,
  unreadable,
}: BodyCoverage) =>
  known({
    body,
    documents: isListed ? documents : undefined,
    indexed,
    read_now: readNow,
    unreadable,
    complete: isComplete,
  });

const notSearchedShape = {
  reference: z
    .string()
    .describe('The document, as the call named it, or its id when the call did not.'),
  reason: z
    .enum([
      'not_found',
      'ambiguous',
      'link_only',
      'unavailable',
      'out_of_time',
      'not_stored',
      'older_version',
      'over_the_cap',
    ])
    .describe('Why it was not searched. guidance says what to do.'),
  guidance: z.string().describe('What to do next.'),
  candidates: z
    .array(candidateSchema)
    .optional()
    .describe('Documents the reference may mean. Absent when there are none.'),
  url: z
    .string()
    .optional()
    .describe('The address of the document. Absent when it was not identified.'),
};

/** A document that a search left out. */
export const notSearchedSchema = z
  .object(notSearchedShape)
  .describe('A document that was not searched, and why.');

/** What to do next about a document that was not searched. */
function guidance(missed: NotSearched): string {
  switch (missed.reason) {
    case 'not_found':
      return guidanceFor(missed.reference, missed.answer);
    case 'ambiguous':
      return 'Pass one of the candidate ids.';
    case 'link_only':
      return 'This document has no text this server can read. Open its url.';
    case 'unavailable':
      return quotaEndsAt(missed.error) === undefined
        ? 'It could not be read from its publisher. Call again in a minute.'
        : whenToCallAgain(missed.error);
    case 'out_of_time':
      return missed.isReading
        ? 'It is still being read. Call again in a minute.'
        : 'The time ran out before it was read. Pass it alone in another call.';
    case 'not_stored':
      return 'It was read, but the index was locked. Call again in a minute.';
    case 'older_version':
      return 'Definitions are kept for the latest text. Read this version with standards_get_sections.';
    case 'over_the_cap':
      return 'Pass it in another call.';
    default:
      return missed satisfies never;
  }
}

/** The documents a reference may mean. */
function candidatesOf(missed: NotSearched) {
  if (missed.reason === 'ambiguous') return missed.candidates;
  return missed.reason === 'not_found' ? missed.answer.near : [];
}

export function notSearchedRow(missed: NotSearched): z.infer<typeof notSearchedSchema> {
  const candidates = candidatesOf(missed);
  return known({
    reference: missed.reference,
    reason: missed.reason,
    guidance: guidance(missed),
    candidates: candidates.length > 0 ? candidates.map(candidate) : undefined,
    url: 'entry' in missed ? missed.entry?.url : undefined,
  });
}
