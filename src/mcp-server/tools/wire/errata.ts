/**
 * @fileoverview Errata as results show them.
 * @module src/mcp-server/tools/wire/errata
 */

import { z } from '@cyanheads/mcp-ts-core';
import type { Erratum } from '../../../domain/model.js';
import { known } from './known.js';

const STATUSES = [
  'verified',
  'held',
  'reported',
  'rejected',
] as const satisfies readonly Erratum['status'][];

const STATUS_RANK: Record<Erratum['status'], number> = {
  verified: 0,
  held: 1,
  reported: 2,
  rejected: 3,
};

const ID_ORDER = new Intl.Collator('en', { numeric: true });

/** Accepted errata first (verified, held, reported, rejected), then numeric id order. */
export function sortErrata(errata: readonly Erratum[]): Erratum[] {
  return errata.toSorted(
    (a, b) =>
      STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
      ID_ORDER.compare(a.id, b.id) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

const erratumShape = {
  id: z.string().describe("The publisher's number for the erratum."),
  status: z
    .enum(STATUSES)
    .describe(
      'verified: the publisher confirms it. held: it is right, and waits for the next version. reported: nobody has judged it yet. rejected: the publisher says it is wrong.',
    ),
  type: z
    .string()
    .optional()
    .describe("The publisher's word for its kind, such as Technical. Absent when not given."),
  section_text: z
    .string()
    .optional()
    .describe('The place it is about, as the reporter wrote it. Absent when not given.'),
  original: z.string().optional().describe('The words it says are wrong. Absent when not given.'),
  corrected: z
    .string()
    .optional()
    .describe('The words it puts in their place. Absent when not given.'),
  notes: z
    .string()
    .optional()
    .describe("The reporter's and the publisher's remarks. Absent when there are none."),
  url: z.string().describe('A link to it.'),
};

/** One reported mistake. The text it is about is never altered. */
export const erratumSchema = z.object(erratumShape).describe('One reported mistake.');

export type WireErratum = z.infer<typeof erratumSchema>;

export const wireErratum = (erratum: Erratum): WireErratum =>
  known({
    id: erratum.id,
    status: erratum.status,
    type: erratum.type,
    section_text: erratum.sectionText,
    original: erratum.original,
    corrected: erratum.corrected,
    notes: erratum.notes,
    url: erratum.url,
  });

/** How many errata there are of each status. A field that has one of these says in its description which errata it counts. */
export const errataCountsSchema = z.object({
  verified: z.number().describe('Confirmed by the publisher.'),
  held: z.number().describe('Right, and waiting for the next version.'),
  reported: z.number().describe('Not judged yet.'),
  rejected: z.number().describe('Judged to be wrong.'),
});

export function errataCounts(errata: readonly Erratum[]): z.infer<typeof errataCountsSchema> {
  const counts = { verified: 0, held: 0, reported: 0, rejected: 0 };
  for (const { status } of errata) counts[status] += 1;
  return counts;
}
