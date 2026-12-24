/**
 * @fileoverview The errata of documents, and which section each one is about.
 * @module src/services/library/document-errata
 */

import { type AddressIndex, findAddress } from '../../domain/address.js';
import type { CatalogEntry, Erratum } from '../../domain/model.js';
import type { CatalogService } from '../catalog/catalog-service.js';
import type { CallScope } from '../sources/source-adapter.js';

export type DocumentErrata =
  /** In the order they were reported. Empty: none was. */
  | { state: 'read'; errata: Erratum[] }
  /** The publisher keeps no list of errata for such a document. */
  | { state: 'none' }
  /** The list has never been read, and could not be now. */
  | { state: 'unread' };

/**
 * The errata of some documents, by entry id. It waits for the publishers' lists of them that have never been read, and for no other.
 *
 * Rejects only for the caller's cancellation and when the server stops.
 */
export async function readErrata(
  entries: readonly CatalogEntry[],
  catalog: Pick<CatalogService, 'errata' | 'load' | 'sourceOf'>,
  scope: CallScope,
): Promise<(id: string) => DocumentErrata> {
  const listOf = (id: string) =>
    catalog
      .sourceOf(id)
      ?.adapter.lists.find(
        ({ gives, ids }) => gives?.includes('errata') && ids?.test(id) !== false,
      );
  const concerned = entries.filter(({ id }) => listOf(id));
  const bodies = [...new Set(concerned.map(({ body }) => body))];
  const unread = bodies.length > 0 ? await catalog.load({ bodies, gives: 'errata' }, scope) : [];
  return (id) => {
    const list = listOf(id);
    if (!list) return { state: 'none' };
    if (unread.some((missing) => missing.list === list.id)) return { state: 'unread' };
    return { state: 'read', errata: catalog.errata(id) };
  };
}

/** The publisher says that the text is wrong: at once, or in the next version. */
export const isAccepted = ({ status }: Pick<Erratum, 'status'>): boolean =>
  status === 'verified' || status === 'held';

/** Errata by the id of each section their text names. One that names no section of the document is in `unplaced`, and nothing is guessed from its words. */
export function placeErrata(
  errata: readonly Erratum[],
  index: AddressIndex,
): { bySection: Map<string, Erratum[]>; unplaced: Erratum[] } {
  const bySection = new Map<string, Erratum[]>();
  const unplaced: Erratum[] = [];
  for (const erratum of errata) {
    const ids = new Set(
      erratum.sections
        .flatMap((value) => findAddress(index, { kind: 'number', value }))
        .map(({ section }) => section.id),
    );
    if (ids.size === 0) unplaced.push(erratum);
    for (const id of ids) {
      const held = bySection.get(id);
      if (held) held.push(erratum);
      else bySection.set(id, [erratum]);
    }
  }
  return { bySection, unplaced };
}
