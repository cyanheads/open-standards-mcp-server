/**
 * @fileoverview Looks up citations through the tool and finds in `content[]` exactly what `structuredContent` has, for the tests of `standards_get_documents`.
 * @module tests/mcp-server/tools/look-up
 */

import { expect } from 'vitest';
import { standardsGetDocuments } from '../../../src/mcp-server/tools/definitions/standards-get-documents.tool.js';
import { type Answer, call, href, type Part } from './read-back.js';
import { codes, counted, erratumPart, line, named, placed, placesNow } from './read-sections.js';

export type Input = Parameters<typeof call<typeof standardsGetDocuments>>[1];
type Options = Parameters<typeof call<typeof standardsGetDocuments>>[2];
export type Got = Answer<Awaited<ReturnType<typeof call<typeof standardsGetDocuments>>>['s']>;
export type Row = Got['s']['references'][number];
type Card = Got['s']['documents'][number];

/** Whether the text of a section went somewhere, so that a row without `current_sections` has to say that nobody looked. */
const isUnchecked = ({ is_current, section, version }: Row, cards: readonly Card[]) =>
  is_current === false &&
  section !== undefined &&
  section.current_sections === undefined &&
  cards.some(
    ({ currency: { newer_in_series, superseded_by }, id, version: own }) =>
      id === section.document &&
      (version === undefined || version === own) &&
      (superseded_by.length > 0 || newer_in_series.some(({ in_force }) => in_force)),
  );

/** What a row of `references` has to look like in `content[]`. */
const referencePart = (row: Row, cards: readonly Card[]): Part => {
  const { also_named, candidates = [], documents, guidance, nearest = [], section } = row;
  return {
    head: `reference ‹${row.reference}›`,
    items: [
      line(
        `outcome: ${row.outcome}`,
        documents.length > 0 && `documents: ${codes(documents)}`,
        row.version && `version: ${row.version}`,
        documents.length > 0 && `is_current: ${row.is_current ?? 'unknown'}`,
        documents.length > 0 && `is_draft: ${row.is_draft ?? 'unknown'}`,
      ),
      ...(guidance === undefined ? [] : [`guidance: ${guidance}`]),
      ...(section
        ? [`section: ‹${section.document}› ${placed(section)} · withdrawn: ${section.withdrawn}`]
        : []),
      ...placesNow(section?.current_sections),
      ...(isUnchecked(row, cards) ? ['current_sections: not checked.'] : []),
      ...nearest.map((near) => `nearest: ${named(near)}`),
      ...candidates.map(
        (each) =>
          `candidate: ‹${each.id}› [${each.title}](${href(each.url)}) · status: ${each.status}`,
      ),
      ...(also_named ? [`also_named: ${codes(also_named)}`] : []),
    ],
    fences: [],
  };
};

/** What the tool adds to a card, as the last items of its list. */
const addedItems = ({
  authors,
  citation,
  errata,
  errata_counts,
  errata_next_offset,
  outline,
  versions,
}: Card) => {
  const totalErrata =
    errata_counts === undefined
      ? 0
      : errata_counts.verified +
        errata_counts.held +
        errata_counts.reported +
        errata_counts.rejected;
  return [
    ...(authors ? [`authors: ${authors.join(', ')}`] : []),
    `citation: ${citation}`,
    ...(errata_counts ? [`errata_counts: ${counted(errata_counts)}`] : []),
    ...(versions ?? []).map((each) =>
      line(
        `versions: ‹${each.version}› [${href(each.url)}](${href(each.url)})`,
        each.published && `published: ${each.published}`,
        each.status && `status: ${each.status}`,
      ),
    ),
    ...(versions?.length === 0 ? ['versions: none are listed.'] : []),
    ...(outline ?? []).map((row) =>
      line(
        `outline: ${named(row)}`,
        `depth: ${row.depth}`,
        `role: ${row.role}`,
        row.level && `level: ${row.level}`,
        `subsections: ${row.subsections}`,
      ),
    ),
    ...(errata?.length === 0
      ? [totalErrata > 0 ? 'errata: none at this offset.' : 'errata: none were reported.']
      : []),
    ...(errata_next_offset === undefined ? [] : [`errata_next_offset: ${errata_next_offset}`]),
  ];
};

/** Calls the tool, and finds in `content[]` exactly what `structuredContent` has, in its order. `call()` compares the cards themselves. */
export async function lookUp(input: Input, options?: Options): Promise<Got> {
  const got = await call(standardsGetDocuments, input, options);
  const { deferred, documents, references } = got.s;
  const parts = structuredClone(got.parts);
  // A list has no line above it, so this one stands under whatever came last.
  const last = parts.at(-1)?.items ?? [];
  expect(last.splice(last.length - deferred.length)).toEqual(
    deferred.map((reference) => `deferred: ‹${reference}›`),
  );

  for (const row of references) {
    expect(parts.shift()).toEqual(referencePart(row, documents));
    if (row.erratum) expect(parts.shift()).toEqual(erratumPart(row.erratum));
  }
  for (const card of documents) {
    const added = addedItems(card);
    const items = parts.shift()?.items ?? [];
    expect(items.slice(-added.length)).toEqual(added);
    // One line for the publisher's words on its status, or its licence, comes before what is added.
    expect(items.at(-added.length - 1)).toMatch(/^(?:licence|status_text): /);
    const errata = card.errata ?? [];
    expect(parts.splice(0, errata.length)).toEqual(errata.map(erratumPart));
  }
  expect(parts).toEqual([]);
  return got;
}

/** The outcome of each reference with what it names. */
export const outcomes = ({ s }: Got) =>
  s.references.map(({ documents, outcome }) => [outcome, ...documents]);
