/**
 * @fileoverview Entries as a caller gets them, with their currency resolved, and the lookups the reference resolver needs, over one state of the store.
 * @module src/services/catalog/catalog-reader
 */

import { currencyOf } from '../../domain/currency.js';
import type { BodyId, CatalogEntry } from '../../domain/model.js';
import type { CatalogLookup } from '../../domain/reference/resolve.js';
import { preferredEdition, withCommitteeEditions } from '../sources/oasis/committee.js';
import type { ListedEntry } from '../sources/source-adapter.js';
import type { CatalogStore, StoredEntry } from '../store/catalog-store.js';

/** Reads for one answer. Make a new one for the next: it keeps what it has looked up. */
export class CatalogReader implements CatalogLookup {
  readonly #entries = new Map<string, CatalogEntry>();
  readonly #listed = new Map<string, ListedEntry | undefined>();
  readonly #store: CatalogStore;
  #committee?: Map<string | undefined, ListedEntry[]>;
  readonly #preferred = new Map<string, string | undefined>();
  readonly unread: () => readonly BodyId[];

  /** `unread` gives the publishers of the lists that this answer needs and that have never been read. */
  constructor(store: CatalogStore, unread: () => readonly BodyId[] = () => []) {
    this.#store = store;
    this.unread = unread;
  }

  /** A stored entry as a caller gets it. Its currency follows the lists as they stand now, and has the date its list was read, or its own page when no list has it. */
  toEntry({ detailReadAt, entry, list, listed }: StoredEntry): CatalogEntry {
    const known = this.#entries.get(entry.id);
    if (known) return known;
    if (
      entry.body === 'oasis' &&
      entry.series &&
      this.#store.lists().get('oasis-committee')?.stamp
    ) {
      this.#committee ??= Map.groupBy(
        this.#store.fromList('oasis-committee'),
        (item) => item.series,
      );
      const { series } = entry;
      const extra = this.#committee.get(series);
      if (extra) {
        if (!this.#preferred.has(series)) {
          const members = this.#store.bySeries(series).map((row) => row.entry);
          this.#preferred.set(series, preferredEdition(members)?.id);
        }
        entry = withCommitteeEditions(entry, extra, this.#preferred.get(series));
      }
    }
    const {
      editionInForce: _,
      expiresOn: __,
      newerInSeries: ___,
      status: ____,
      supersededBy: _____,
      updatedBy: ______,
      withdrawnOn: _______,
      ...rest
    } = entry;
    const listReadAt = this.#store.lists().get(list)?.stamp?.readAt;
    const checkedAt = (listed ? listReadAt : detailReadAt) ?? detailReadAt ?? '';
    const made: CatalogEntry = {
      ...rest,
      currency: currencyOf(entry, (id) => this.#standing(id), checkedAt),
      ...(detailReadAt !== undefined && { detailReadAt }),
    };
    this.#entries.set(entry.id, made);
    return made;
  }

  address(url: string) {
    const found = this.#store.byUrl(url);
    if (!found) return;
    const { entry, version } = found;
    return { entry: this.toEntry(entry), ...(version !== undefined && { version }) };
  }

  entry(id: string): CatalogEntry | undefined {
    const stored = this.#store.byId(id);
    return stored && this.toEntry(stored);
  }

  group(id: string): CatalogEntry[] {
    return this.#store.inGroup(id).map((stored) => this.toEntry(stored));
  }

  erratum(id: string) {
    return this.#store.erratum(id);
  }

  highestRfc(): number | undefined {
    return this.#store.highestNumber('RFC');
  }

  isNeverIssued(id: string): boolean {
    return this.#store.wasNeverIssued(id);
  }

  named(key: string): CatalogEntry[] {
    return this.#store.byKey(key).map((stored) => this.toEntry(stored));
  }

  series(series: string): CatalogEntry[] {
    return this.#store.bySeries(series).map((stored) => this.toEntry(stored));
  }

  #standing(id: string): ListedEntry | undefined {
    const key = id.toLowerCase();
    if (!this.#listed.has(key)) this.#listed.set(key, this.#store.byId(id)?.entry);
    return this.#listed.get(key);
  }
}
