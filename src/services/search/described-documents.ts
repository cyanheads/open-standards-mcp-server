/**
 * @fileoverview What a search result says of each document it shows: its entry, the standing of the text that was searched, and the credit that goes with its words.
 * @module src/services/search/described-documents
 */

import { attributionFor } from '../../domain/attribution.js';
import { currencyFor } from '../../domain/currency.js';
import type {
  Attribution,
  CatalogEntry,
  Currency,
  DocumentVersion,
  KeywordConvention,
} from '../../domain/model.js';
import type { CatalogService } from '../catalog/catalog-service.js';
import type { Clock } from '../catalog/shared-loads.js';
import { isStillLatest } from '../library/text-standing.js';
import type { DocumentStore, StoredDocument } from '../store/document-store.js';

/** A document that a page of results shows. */
export interface DescribedDocument {
  attribution: Attribution;
  /** How its text says its requirement keywords are to be read. Absent when it doesn't say, or when no text is stored. */
  convention?: KeywordConvention;
  /** Of the text that was searched, which can be older than the entry's latest. */
  currency: Currency;
  entry: CatalogEntry;
  /** Absent when no text is stored: a list knows where the document defines a term. */
  stored?: StoredDocument;
  /** The version a citation named, when that isn't the latest. */
  version?: DocumentVersion;
}

type Notices = NonNullable<ReturnType<DocumentStore['notices']>>;

/** A few KB each. */
const MOST_KEPT = 1000;

/** Describes stored documents. */
export class DescribedDocuments {
  readonly #catalog: CatalogService;
  readonly #clock: Clock;
  readonly #documents: DocumentStore;
  /** By the hash of the text, the longest unused first. */
  readonly #kept = new Map<string, Notices>();

  constructor(options: { catalog: CatalogService; clock: Clock; documents: DocumentStore }) {
    this.#catalog = options.catalog;
    this.#clock = options.clock;
    this.#documents = options.documents;
  }

  /**
   * By row number of the document, in the order given. One whose entry has left the catalog is absent. Call it inside `read()`, with the query that gave the numbers.
   *
   * @param versions The versions that citations named, by the same numbers.
   */
  describe(
    rowids: readonly number[],
    versions: ReadonlyMap<number, DocumentVersion> = new Map(),
  ): Map<number, DescribedDocument> {
    const stored = this.#documents.byRowids(rowids);
    const entries = this.#catalog.entries([...stored.values()].map(({ entry }) => entry));
    const described = new Map<number, DescribedDocument>();
    for (const rowid of rowids) {
      const document = stored.get(rowid);
      const entry = document && entries.get(document.entry);
      if (entry) described.set(rowid, this.#describe(entry, document, versions.get(rowid)));
    }
    return described;
  }

  /** By row number of the entry, whether or not its text is stored. Otherwise as `describe()`. */
  describeEntries(rowids: readonly number[]): Map<number, DescribedDocument> {
    const entries = this.#catalog.entries(rowids);
    const described = new Map<number, DescribedDocument>();
    for (const rowid of rowids) {
      const entry = entries.get(rowid);
      if (entry) described.set(rowid, this.#describe(entry, this.#documents.find(rowid)));
    }
    return described;
  }

  #describe(
    entry: CatalogEntry,
    stored: StoredDocument | undefined,
    version?: DocumentVersion,
  ): DescribedDocument {
    const text =
      stored?.hash === undefined ? undefined : this.#noticesOf(stored.rowid, stored.hash);
    return {
      attribution: attributionFor(entry, text),
      currency: this.#currency(entry, stored, version),
      entry,
      ...(text?.convention && { convention: text.convention }),
      ...(stored && text && { stored }),
      ...(version && { version }),
    };
  }

  /** A stored text that the list has moved past has the standing of an older version. */
  #currency(
    entry: CatalogEntry,
    stored: StoredDocument | undefined,
    version: DocumentVersion | undefined,
  ): Currency {
    if (version) return currencyFor(entry, version);
    if (!stored?.stamp) return entry.currency;
    const text = { version: stored.version, stamp: stored.stamp };
    return isStillLatest(text, entry, this.#clock.now())
      ? entry.currency
      : currencyFor(entry, { version: stored.version, isLatest: false, url: entry.url });
  }

  #noticesOf(rowid: number, hash: string): Notices | undefined {
    const notices = this.#kept.get(hash) ?? this.#documents.notices(rowid);
    if (!notices) return;
    this.#kept.delete(hash);
    this.#kept.set(hash, notices);
    if (this.#kept.size > MOST_KEPT) {
      const [oldest = hash] = this.#kept.keys();
      this.#kept.delete(oldest);
    }
    return notices;
  }
}
