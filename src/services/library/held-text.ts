/**
 * @fileoverview Which of the addresses a call asks for a text settles, when only some pages of its document were read.
 * @module src/services/library/held-text
 */

import { findAddress, indexAddresses, type Place, pagesNamed } from '../../domain/address.js';
import type { DocumentPage, Locator } from '../../domain/model.js';
import type { Text } from './document-reader.js';

/** A text beside the addresses that are wanted of it. */
export interface Held extends Text {
  addresses: readonly Locator[];
  /** Addresses it lacks. They can be on a page that wasn't read. */
  missing: Locator[];
  /** Those it lacks, and those that a page that wasn't read can have as well. */
  unsettled: Locator[];
}

/** Kinds that name one place in a whole document, unless its files each have addresses of their own. A heading and an example number can come up again on any page. */
const NAMES_ONE_PLACE: ReadonlySet<Locator['kind']> = new Set([
  'number',
  'anchor',
  'control',
  'criterion',
  'requirement',
]);

/** `pages` is `CatalogEntry.pages`. */
export function hold(
  text: Text,
  addresses: readonly Locator[],
  pages: readonly DocumentPage[] | undefined,
): Held {
  const { partial, sections } = text.document;
  const held = { ...text, addresses, missing: [], unsettled: [] };
  if (!partial || addresses.length === 0) return held;

  const index = indexAddresses(sections, pages);
  // `server/tools#tool-names`: the files number and name their sections each for itself.
  const isPerFile = sections.some(({ id }) => id.includes('#'));
  // An address that names its page is on no other one.
  const isOnItsPages = (value: string, found: readonly Place[]) => {
    const named = pagesNamed(index, value);
    const isOn = (page: string) =>
      found.some(({ section: { id } }) => id === page || id.startsWith(`${page}#`));
    return named.length > 0 && named.every(isOn);
  };
  const places = addresses.map((address) => ({ address, found: findAddress(index, address) }));
  const missing = places.filter(({ found }) => found.length === 0);
  const unsettled = places.filter(
    ({ address: { kind, value }, found }) =>
      found.length === 0 ||
      !(isOnItsPages(value, found) || (!isPerFile && NAMES_ONE_PLACE.has(kind))),
  );
  return {
    ...held,
    missing: missing.map(({ address }) => address),
    unsettled: unsettled.map(({ address }) => address),
  };
}

/** Whether no other page has to be read for an answer. */
export const isComplete = ({ addresses, document, unsettled }: Held): boolean =>
  !document.partial || (addresses.length > 0 && unsettled.length === 0);

/** Whether every address was found. Then it answers for them once the source has said that these are the pages that hold them. */
export const hasAll = ({ addresses, document, missing }: Held): boolean =>
  !document.partial || (addresses.length > 0 && missing.length === 0);

/** Whether it is of any use when nothing more can be read. Some pages never stand for a whole document that was asked for. */
export const hasSome = ({ addresses, document, missing }: Held): boolean =>
  !document.partial || missing.length < addresses.length;
