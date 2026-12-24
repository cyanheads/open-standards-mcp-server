/**
 * @fileoverview Turns what a source's list gives into entries of the catalog, whose standing is worked out by the server's own code, so that a test can read a document from the entry its list made for it.
 * @module tests/helpers/listed-entries
 */

import { currencyOf } from '../../src/domain/currency.js';
import type { CatalogEntry } from '../../src/domain/model.js';
import type { ListedEntry, ListLoad } from '../../src/services/sources/source-adapter.js';
import { READ_AT } from './fake-hosts.js';

/** The entries of a list that was read. @throws Error for one that wasn't. */
export function listedIn(list: ListLoad): ListedEntry[] {
  if (list.state !== 'loaded') throw new Error(`The list is ${list.state}.`);
  return list.entries;
}

/** The same entries with their standing, by id. @throws Error when two have one id. */
export function catalogEntries(listed: readonly ListedEntry[]): ReadonlyMap<string, CatalogEntry> {
  const byId = new Map(listed.map((entry) => [entry.id, entry]));
  if (byId.size !== listed.length) throw new Error('The list has an id twice.');
  return new Map(
    listed.map((entry) => {
      const { editionInForce: _, newerInSeries: __, status: ___, ...rest } = entry;
      return [entry.id, { ...rest, currency: currencyOf(entry, (id) => byId.get(id), READ_AT) }];
    }),
  );
}

/** An entry of the catalog. @throws Error when no list has it. */
export function entryIn(entries: ReadonlyMap<string, CatalogEntry>, id: string): CatalogEntry {
  const entry = entries.get(id);
  if (entry === undefined) throw new Error(`The list has no ${id}.`);
  return entry;
}
