/**
 * @fileoverview Reads one text from its publisher and stores it with its definitions, unless something better has been stored meanwhile.
 * @module src/services/library/document-reader
 */

import { canTextChange } from '../../domain/bodies.js';
import type { CatalogEntry, DocumentVersion, Locator, ParsedDocument } from '../../domain/model.js';
import { settleReferences } from '../../domain/reference-sections.js';
import { documentDefinitions } from '../../domain/statements.js';
import type { CatalogService } from '../catalog/catalog-service.js';
import { withPublisher } from '../catalog/list-loader.js';
import {
  type Clock,
  isTimeUp,
  type LoadScope,
  sourceIo,
  throwIfCancelled,
} from '../catalog/shared-loads.js';
import type { HostClient, ReadResult, SourceAdapter } from '../sources/source-adapter.js';
import type { CatalogStore } from '../store/catalog-store.js';
import { type Database, storeFailure } from '../store/database.js';
import type { DefinitionStore } from '../store/definition-store.js';
import type { DocumentStore, StoredDocument } from '../store/document-store.js';
import { hasAll, hold } from './held-text.js';
import { mergePages } from './merge-pages.js';
import { isCheckDue, isListedVersion, isSameVersion, isStillLatest } from './text-standing.js';

export interface ReaderOptions {
  catalog: CatalogService;
  clock: Clock;
  database: Database;
  definitions: DefinitionStore;
  documents: DocumentStore;
  /** For the row numbers of entries. */
  entries: CatalogStore;
  http: HostClient;
}

/** One text of one entry. */
export interface Target {
  adapter: SourceAdapter;
  entry: CatalogEntry;
  /** The interval of the entry's list, and so the age at which a text that can change is checked. */
  refreshMs: number;
  /** Row number of the entry. */
  row: number;
  /** Absent: the latest. */
  version?: DocumentVersion;
}

/** A text, and where it is stored. Without `stored` it is in memory alone. */
export interface Text {
  document: ParsedDocument;
  stored?: StoredDocument;
}

/** A text that a read has just given. */
export interface FreshText extends Text {
  /** Whether the pages that were read hold every address they were read for. If not, the source couldn't tell where those are, even when an older page in `document` has one of them. */
  isAnswer: boolean;
}

export type Reading =
  | ({ state: 'read' } & FreshText)
  | Extract<ReadResult, { state: 'unreadable' | 'no_such_version' }>;

/**
 * Whether what is stored by now goes before a text that was just read.
 *
 * `seen` is when the text that was stored as the read began had been read. That one is what the read was to replace, whatever the clock said then.
 */
function isAhead(
  kept: StoredDocument,
  read: ParsedDocument,
  entry: CatalogEntry,
  seen: string | undefined,
): boolean {
  if (!kept.stamp) return false;
  const isSame = isSameVersion(kept.version, read.version);
  if (isSame && kept.partial) return false;
  if (isSame && read.partial) return true;
  if (kept.stamp.readAt === seen) return false;
  if (!isSame) {
    // A slower read can bring the version from before the list moved on.
    const isListed = isListedVersion(entry, kept.version);
    if (isListed !== isListedVersion(entry, read.version)) return isListed;
  }
  return kept.stamp.readAt > read.stamp.readAt;
}

/** Whether a stored text was made by the adapter's present parser, or by a later one of another process. */
export const isParsedAlike = ({ parser = 0 }: StoredDocument, { parserVersion }: SourceAdapter) =>
  parser >= parserVersion;

/** Whether the last failure of a document is an earlier parser's, so that the present one can fare better. */
export const hasLaterParser = (
  { failedParser }: StoredDocument,
  { parserVersion }: SourceAdapter,
): boolean => failedParser !== undefined && failedParser < parserVersion;

/** The only caller of `SourceAdapter.read()`. */
export class DocumentReader {
  readonly #options: ReaderOptions;

  constructor(options: ReaderOptions) {
    this.#options = options;
  }

  /**
   * Asks the publisher for a text and stores it. A write that the store can't take leaves the text in memory.
   *
   * @param addresses What the pages to read have to hold. Absent: the whole document.
   * @param onText Called with the text before it is stored, since the wait for the write lock can take seconds.
   */
  read(
    target: Target,
    addresses: readonly Locator[] | undefined,
    scope: LoadScope,
    onText: (text: FreshText) => void,
  ): Promise<Reading> {
    return this.#read(target, addresses, scope, onText, true);
  }

  async #read(
    target: Target,
    addresses: readonly Locator[] | undefined,
    scope: LoadScope,
    onText: (text: FreshText) => void,
    canCompare: boolean,
  ): Promise<Reading> {
    const { clock, documents, http } = this.#options;
    const { adapter, row, version } = target;
    if (!adapter.read) return { state: 'unreadable', why: 'no_text' };
    let result: ReadResult;
    let have: StoredDocument | undefined;
    let seen: string | undefined;
    try {
      const entry = await this.#completed(target, scope);
      const kept = documents.find(row, version?.version);
      seen = kept?.stamp?.readAt;
      const canStand =
        canCompare &&
        !version &&
        kept?.stamp !== undefined &&
        !kept.partial &&
        // The controls can be the same as ever when the file with the chapters can be read again.
        kept.lacksChapters === undefined &&
        isParsedAlike(kept, adapter) &&
        isStillLatest({ version: kept.version, stamp: kept.stamp }, entry, clock.now()) &&
        // An unreadable stored text must not send a conditional stamp that can reply unchanged.
        documents.load(kept.rowid) !== undefined;
      have = canStand ? kept : undefined;
      result = await adapter.read(
        {
          entry,
          ...(version && { version }),
          ...(addresses && { addresses }),
          ...(have?.stamp && { have: have.stamp }),
        },
        sourceIo(scope, http),
      );
    } catch (error) {
      throwIfCancelled(scope);
      throw withPublisher(error, [target.entry.body]);
    }
    switch (result.state) {
      case 'read': {
        const document = settleReferences(result.document);
        const isAnswer = hasAll(hold({ document }, addresses ?? [], target.entry.pages));
        const text = await this.#keep(target, document, seen, scope, (inMemory) =>
          onText({ ...inMemory, isAnswer }),
        );
        return { state: 'read', isAnswer, ...text };
      }
      case 'unchanged': {
        if (!have) throw new Error(`The source of ${target.entry.id} compared it with nothing.`);
        const text = await this.#confirm(have, scope);
        // The stored text is gone or unreadable by now, so ask unconditionally once for the whole of it.
        return text
          ? { state: 'read', isAnswer: true, ...text }
          : this.#read(target, addresses, scope, onText, false);
      }
      case 'unreadable':
        if (!version) await this.#noteUnreadable(target, result.why, seen, scope);
        return result;
      case 'no_such_version':
        return result;
      default:
        return result satisfies never;
    }
  }

  #now(): string {
    return new Date(this.#options.clock.now()).toISOString();
  }

  /** The entry with what its own page adds. That page can be the only place that says where the text is, and then the read waits for it. */
  async #completed({ entry, version }: Target, scope: LoadScope): Promise<CatalogEntry> {
    const { catalog, clock } = this.#options;
    const isPlaced = (version?.textUrl ?? entry.textUrl) !== undefined;
    const canWait = !isPlaced || scope.priority === 'fill';
    const detailed = await catalog.detail(
      entry,
      scope,
      canWait ? Number.POSITIVE_INFINITY : undefined,
    );
    const { entry: completed, error, isChecked } = detailed;
    // Otherwise a page that didn't answer would read as a document without a text.
    if (!isChecked && !isPlaced && completed.textUrl === undefined) {
      if (error !== undefined) throw error;
      if (isTimeUp(scope, clock)) throw new DOMException('No time is left.', 'TimeoutError');
    }
    return completed;
  }

  /** Notes that the stored text still stands, and loads it. Undefined when it is gone. */
  async #confirm(have: StoredDocument, scope: LoadScope): Promise<Text | undefined> {
    const { database, documents } = this.#options;
    const stamp = { ...have.stamp, readAt: this.#now() };
    const wasNoted = await this.#write(scope, () => {
      const now = documents.byRowids([have.rowid]).get(have.rowid);
      // Another process has stored a later text, or checked this one.
      if (now?.stamp?.readAt === have.stamp?.readAt) documents.confirm(have.rowid, stamp);
    });
    return database.read(() => {
      const stored = documents.byRowids([have.rowid]).get(have.rowid);
      const document = documents.load(have.rowid);
      if (!stored || !document) return;
      const isSame = stored.hash === have.hash;
      return { document: isSame && !wasNoted ? { ...document, stamp } : document, stored };
    });
  }

  async #keep(
    target: Target,
    read: ParsedDocument,
    seen: string | undefined,
    scope: LoadScope,
    onText: (text: Text) => void,
  ): Promise<Text> {
    const { database, definitions, documents } = this.#options;
    const inMemory = database.read(() => this.#reconcile(target, read, seen));
    onText(inMemory);
    // Taken from the text beforehand, so that the write is short.
    const defined = read.isLatest && !read.partial ? documentDefinitions(read) : undefined;
    let written: Text = inMemory;
    const wasWritten = await this.#write(scope, () => {
      const best = this.#reconcile(target, read, seen);
      written = best;
      if (!best.isWanted) return;
      const { document } = best;
      const stored = documents.put(document, {
        parser: target.adapter.parserVersion,
        scope: document.isLatest && target.entry.indexable ? 'index' : 'named',
      });
      if (stored?.latest) {
        definitions.replaceDocument(stored.entry, defined ?? documentDefinitions(document));
      }
      if (stored) written = { document, stored };
    });
    // What a transaction found or wrote counts only once it has been committed.
    const { document, stored } = wasWritten ? written : inMemory;
    return { document, ...(stored && { stored }) };
  }

  /** The text to answer with: the one just read, with the pages that are stored of the same version, or what is stored when that is better. It is to be stored when `isWanted` is set. Call it inside `read()` or `write()`. */
  #reconcile(
    { adapter, entry: { id }, refreshMs }: Target,
    read: ParsedDocument,
    seen: string | undefined,
  ): Text & { isWanted: boolean } {
    const { catalog, clock, documents, entries } = this.#options;
    const entry = catalog.entry(id);
    const row = entries.byId(id)?.rowid;
    if (!entry || row === undefined) return { document: read, isWanted: false };
    const latest = read.isLatest ? documents.find(row) : undefined;
    const isLatest = latest !== undefined && isSameVersion(latest.version, read.version);
    const same = isLatest ? latest : documents.find(row, read.version);
    for (const kept of isLatest ? [latest] : [same, latest]) {
      if (!kept || !isAhead(kept, read, entry, seen)) continue;
      const document = documents.load(kept.rowid);
      if (!document) continue;
      return kept.partial
        ? { document: read, isWanted: false }
        : { document, isWanted: false, stored: kept };
    }
    if (!read.partial) return { document: read, isWanted: true };
    // Pages of a new version don't take the place of the whole text of an old one.
    if (latest?.stamp && !latest.partial && documents.load(latest.rowid) !== undefined) {
      return { document: read, isWanted: false };
    }

    if (!same?.stamp || same.parser !== adapter.parserVersion) {
      return { document: read, isWanted: true };
    }
    const now = clock.now();
    const canChange = read.isLatest && canTextChange(entry);
    const kept = { version: same.version, stamp: same.stamp };
    const isFresh = isStillLatest(kept, entry, now) && !isCheckDue(kept, entry, { now, refreshMs });
    const stored = canChange && !isFresh ? undefined : documents.load(same.rowid);
    if (!stored) return { document: read, isWanted: true };
    const merged = mergePages(stored, read, entry.pages);
    // The older pages can have changed since they were read, so the whole is as old as they are.
    const isOlder = canChange && stored.stamp.readAt < read.stamp.readAt;
    return {
      document: { ...merged, stamp: isOlder ? stored.stamp : read.stamp },
      isWanted: true,
    };
  }

  /** Remembers that the latest text can't be read, unless another process has stored one since the read began. */
  async #noteUnreadable(
    { adapter, entry, row }: Target,
    why: string,
    seen: string | undefined,
    load: LoadScope,
  ): Promise<void> {
    const { documents } = this.#options;
    await this.#write(load, () => {
      if (documents.find(row)?.stamp?.readAt !== seen) return;
      const at = this.#now();
      const scope = entry.indexable ? 'index' : 'named';
      documents.markUnreadable(row, { at, parser: adapter.parserVersion, scope, why });
      // `usedAt` then says since when, also for a document that was in the store before.
      const noted = documents.find(row);
      if (noted) documents.markUsed([noted.rowid], at);
    });
  }

  /** Runs a write, as background work while no call waits. False when the store can't take it: nothing was written, and the text in memory is the answer. */
  async #write(scope: LoadScope, work: () => void): Promise<boolean> {
    const { database } = this.#options;
    try {
      await database.write(work, { lease: scope.priority === 'fill', signal: scope.signal });
      return true;
    } catch (error) {
      throwIfCancelled(scope);
      const failure = storeFailure(error);
      if (failure === undefined || failure === 'store_closed') throw error;
      if (failure !== 'lease_lost') return false;
      // A call that has joined meanwhile doesn't need the lease.
      if (scope.priority === 'call') return await this.#write(scope, work);
      throw error;
    }
  }
}
