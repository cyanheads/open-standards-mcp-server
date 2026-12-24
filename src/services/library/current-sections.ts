/**
 * @fileoverview Where the text of a section is now, when its document was replaced or its publisher moved it.
 * @module src/services/library/current-sections
 */

import { type AddressIndex, findAddress, indexAddresses } from '../../domain/address.js';
import { type PlacedSection, pairSections, type SectionRow } from '../../domain/compare.js';
import type { CatalogEntry, Currency, ParsedDocument, ParsedSection } from '../../domain/model.js';
import type { CatalogService } from '../catalog/catalog-service.js';
import type { CallScope } from '../sources/source-adapter.js';
import type { LibraryService, Opened, OpenRequest } from './library-service.js';

/** A section, and the one in a later document, or elsewhere in its own, that has its place now. */
export type PairedRow = Extract<SectionRow, { change: 'paired' }>;

/** A text whose sections are looked for. */
export interface OldText extends Pick<OpenRequest, 'version'> {
  /** Of this version, not of the entry's latest. */
  currency: Currency;
  document: ParsedDocument;
  entry: CatalogEntry;
}

export interface CurrentSections {
  /** By section id. An empty list: the documents in `later` were read whole, and no section of them pairs with it. A section that isn't here was not looked for, or could not be. */
  found: ReadonlyMap<string, readonly PairedRow[]>;
  /** Ids of the documents that came after this one, as its publisher has it. */
  later: string[];
  /** Those that a complete answer needed. `no_text`: this server can't read them, now or later. */
  missed: { name: string; why: 'late' | 'no_text' }[];
}

interface Services {
  catalog: Pick<CatalogService, 'entry'>;
  library: Pick<LibraryService, 'openMany'>;
}

const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** What took the place of a document that isn't current: what its publisher says replaced it, or else the version in force. */
const successorsOf = ({ isCurrent, newerInSeries, supersededBy }: Currency) => {
  if (isCurrent !== false) return [];
  return supersededBy.length > 0 ? supersededBy : newerInSeries.filter(({ inForce }) => inForce);
};

/**
 * The documents that have to be read to say where some sections of a text are now. Empty when nothing came after it and no other document has any of them.
 *
 * It reads the catalog only, so a caller can see what a search will cost.
 */
export function laterDocuments(
  { currency, entry }: Pick<OldText, 'currency' | 'entry'>,
  sections: readonly ParsedSection[],
  catalog: Services['catalog'],
): OpenRequest[] {
  const ids = [
    ...successorsOf(currency).map(({ document }) => document ?? ''),
    ...sections
      .flatMap(({ replacedBy = [] }) => replacedBy.map(({ document }) => document))
      .filter((id) => !sameId(id, entry.id)),
  ];
  const entries = ids.flatMap((id) => catalog.entry(id) ?? []);
  return [...new Map(entries.map((later) => [later.id, { entry: later }])).values()];
}

/**
 * Looks for the present place of each of `sections`. The publisher's own pointers go first, and the rest pairs as `pairSections()` does. A pointer to a section that was itself moved is followed.
 *
 * All of the later documents have to be there for an answer: a heading that is in only one of two can be in the other as well. What could not be read is in `missed`, and no failure of a publisher is thrown.
 *
 * Rejects only for the caller's cancellation, when the server stops, and when the store can't be read.
 */
export async function findCurrentSections(
  old: OldText,
  sections: readonly ParsedSection[],
  { catalog, library }: Services,
  scope: CallScope,
): Promise<CurrentSections> {
  const { currency, entry, version } = old;
  const successors = successorsOf(currency);
  const requests = laterDocuments(old, sections, catalog);
  const missed: CurrentSections['missed'] = successors
    .filter(({ document }) => document === undefined || !catalog.entry(document))
    .map(({ document, title }) => ({ name: document ?? title, why: 'no_text' }));
  const later = successors.flatMap(({ document }) => document ?? []);
  const found = new Map<string, readonly PairedRow[]>();
  const result = { found, later, missed };
  const hasPointer = sections.some(({ replacedBy }) => replacedBy);
  if (missed.length > 0 || (requests.length === 0 && !hasPointer)) return result;

  // A heading counts only when it occurs once in the whole of each side.
  const isPart = old.document.partial && successors.length > 0;
  const outcomes = await library.openMany(
    isPart ? [{ entry, version }, ...requests] : requests,
    scope,
  );
  const opened: Opened[] = [];
  for (const outcome of outcomes) {
    if (outcome.state === 'open' && !outcome.document.partial) {
      opened.push(outcome);
      continue;
    }
    missed.push({
      name: outcome.entry.id,
      why: outcome.state === 'unreadable' ? 'no_text' : 'late',
    });
  }
  if (missed.length > 0) return result;

  const document = isPart ? (opened.shift()?.document ?? old.document) : old.document;
  const texts = new Texts([document, ...opened.map((each) => each.document)]);
  const newer = opened.filter(({ entry: { id } }) => later.some((each) => sameId(each, id)));
  const pairs = new Map<string, PairedRow>();
  if (newer.length > 0) {
    for (const row of pairSections({ document, entry }, newer)) {
      if (row.change === 'paired') pairs.set(row.old.section.id, row);
    }
  }
  for (const section of sections) {
    const place = { document, section };
    const pair = pairs.get(section.id);
    // Of a document that still stands, only the publisher can say that a section moved.
    const start = pair?.new ?? (newer.length === 0 ? place : undefined);
    const moved = start ? texts.follow(start) : [];
    if (moved.length > 0) {
      found.set(
        section.id,
        moved.map((to) => ({ change: 'paired', matchedBy: 'publisher', old: place, new: to })),
      );
    } else if (newer.length > 0) found.set(section.id, pair ? [pair] : []);
  }
  return result;
}

/** Documents by id, to follow the pointers from one section to the next. */
class Texts {
  readonly #texts: ReadonlyMap<string, { document: ParsedDocument; index: AddressIndex }>;

  /** Of two versions of one document, the later in the list is the one a pointer means. */
  constructor(documents: readonly ParsedDocument[]) {
    this.#texts = new Map(
      documents.map((document) => [
        document.entryId.toLowerCase(),
        { document, index: indexAddresses(document.sections) },
      ]),
    );
  }

  /** The ends of the publisher's pointers from a section. Empty when it has none that lead anywhere. */
  follow(start: PlacedSection): PlacedSection[] {
    const seen = new Set([start.section]);
    const queue = [start];
    const ends: PlacedSection[] = [];
    for (const at of queue) {
      const next = (at.section.replacedBy ?? []).flatMap((target) => {
        const text = this.#texts.get(target.document.toLowerCase());
        if (!text) return [];
        const { document, index } = text;
        const places = findAddress(index, { kind: 'anchor', value: target.section });
        return places.map(({ section }) => ({ document, section }));
      });
      for (const place of next) {
        if (seen.has(place.section)) continue;
        seen.add(place.section);
        queue.push(place);
      }
      if (next.length === 0 && at !== start) ends.push(at);
    }
    return ends;
  }
}

const listed = new Intl.ListFormat('en');

/** For the notice: why nothing is said of where a text went. Undefined when everything needed was read. */
export function uncheckedNote({ missed }: Pick<CurrentSections, 'missed'>): string | undefined {
  if (missed.length === 0) return;
  const late = missed.filter(({ why }) => why === 'late');
  const names = (these: CurrentSections['missed']) => listed.format(these.map(({ name }) => name));
  return late.length > 0
    ? `${names(late)} could not be read in time, so where this text went was not checked. Call again in a minute.`
    : `${names(missed)} ${missed.length === 1 ? 'has' : 'have'} no text this server can read, so where this text went was not checked.`;
}
