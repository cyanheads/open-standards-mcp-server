/**
 * @fileoverview The three searches over their real stores, catalog, and library, with made-up publishers, a clock that a test moves, and a list of what the fill was told.
 * @module tests/services/search/search-world
 */

import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { onTestFinished, vi } from 'vitest';
import type {
  Block,
  BodyId,
  Definition,
  DocumentVersion,
  ParsedDocument,
  ParsedSection,
} from '../../../src/domain/model.js';
import { documentDefinitions } from '../../../src/domain/statements.js';
import { CatalogService } from '../../../src/services/catalog/catalog-service.js';
import { entryFacts } from '../../../src/services/catalog/entry-facts.js';
import { LibraryService } from '../../../src/services/library/library-service.js';
import {
  type DefinitionRequest,
  DefinitionService,
} from '../../../src/services/search/definition-service.js';
import type { DocumentRequest } from '../../../src/services/search/document-search.js';
import { SearchService, type SectionRequest } from '../../../src/services/search/search-service.js';
import type {
  CallScope,
  HostClient,
  ListContent,
  ListedEntry,
  ReadResult,
  SourceAdapter,
  SourceIo,
} from '../../../src/services/sources/source-adapter.js';
import { CatalogStore } from '../../../src/services/store/catalog-store.js';
import { Database } from '../../../src/services/store/database.js';
import { DefinitionStore } from '../../../src/services/store/definition-store.js';
import { type DocumentScope, DocumentStore } from '../../../src/services/store/document-store.js';
import { DATABASE_FILE_NAME } from '../../../src/services/store/schema.js';
import { SearchStore } from '../../../src/services/store/search-store.js';
import { DAY, FakeClock, Gate, newFolder } from '../index/fill-world.js';

/** What a read of a document gives: its sections, another result, or an error thrown. */
export type Served =
  | ParsedSection[]
  | ReadResult
  | ((io: SourceIo) => Promise<ParsedSection[] | ReadResult> | ParsedSection[] | ReadResult);

/** One list of a publisher. A test may change it between two calls. */
export interface FakeList {
  bodies: readonly BodyId[];
  definitions?: Definition[];
  detail?: SourceAdapter['detail'];
  entries?: ListedEntry[];
  gives?: readonly ListContent[];
  groups?: { id: string; members: string[] }[];
  /** Runs before the list answers. What it throws is the list's failure. */
  load?: (io: SourceIo) => Promise<void> | void;
  needs?: readonly string[];
  parserVersion?: number;
  /** Further lists by their ids. One without definitions fails to load. */
  parts?: Record<string, Definition[] | undefined>;
  /** Set when the publisher has more versions than it lists. */
  versionAt?: SourceAdapter['versionAt'];
  /** By the id of the entry. An entry that isn't here has one version. */
  versions?: Record<string, DocumentVersion[]> | SourceAdapter['versions'];
}

/** The time a call has when a test doesn't say. */
const CALL_MS = 45_000;
/** Turns of the event loop that nothing here comes near. */
const MOST_TURNS = 100_000;

/** Waits, one turn of the event loop at a time, until something is so. */
export async function until(isSo: () => boolean): Promise<void> {
  for (let turns = 0; !isSo(); turns += 1) {
    if (turns === MOST_TURNS) throw new Error(`Never so: ${isSo}`);
    await nextTurn();
  }
}

/** Whether a call is still going on after everything it could do by itself. */
export async function isWaiting(call: Promise<unknown>): Promise<boolean> {
  let isDone = false;
  const done = () => {
    isDone = true;
  };
  call.then(done, done);
  for (let turns = 0; turns < 20; turns += 1) await nextTurn();
  return !isDone;
}

/** A client that no fake adapter uses. */
const refuse = () => Promise.reject(new Error('A fake adapter sent a request.'));
const noHttp: HostClient = { bytes: refuse, json: refuse, text: refuse };

/** Starts the services with an empty store, and takes them down after the test. */
export async function searchWorld(
  lists: Readonly<Record<string, FakeList>>,
  served: Readonly<Record<string, Served>> = {},
) {
  const clock = new FakeClock();
  const gate = new Gate();
  /** In order: `list ietf`, `read RFC1`, `read WCAG22@2023-10-05`. */
  const asked: string[] = [];
  const texts = new Map(Object.entries(served));
  /** By publisher, how many documents the fill still has to read. */
  const waiting = new Map<BodyId, number>();
  /** Ids the fill was told to read, one list for each time. */
  const wanted: string[][] = [];

  const adapters = Object.entries(lists).map(([id, list]): SourceAdapter => {
    const { bodies, gives, needs } = list;
    return {
      parserVersion: list.parserVersion ?? 1,
      lists: [{ id, bodies, refreshHours: 24, ...(gives && { gives }), ...(needs && { needs }) }],
      async loadList(name, _have, io) {
        io.signal.throwIfAborted();
        asked.push(`list ${name}`);
        await list.load?.(io);
        const isPart = name !== id;
        const definitions = isPart ? list.parts?.[name] : list.definitions;
        if (isPart && !definitions) throw new Error(`${name} has no text.`);
        return {
          state: 'loaded',
          stamp: { readAt: isoNow() },
          entries: isPart ? [] : (list.entries ?? []),
          ...(definitions && { definitions }),
          ...(!isPart && list.groups && { groups: list.groups }),
          ...(!isPart && list.parts && { parts: Object.keys(list.parts) }),
        };
      },
      async read({ entry, version }, io) {
        io.signal.throwIfAborted();
        const name = version ? `${entry.id}@${version.version}` : entry.id;
        asked.push(`read ${name}`);
        const given = texts.get(name);
        const got = typeof given === 'function' ? await given(io) : given;
        if (got === undefined) throw new Error(`The test has no text for ${name}.`);
        return Array.isArray(got)
          ? {
              state: 'read',
              document: textOf(entry.id, got, {
                version: version?.version ?? entry.version ?? entry.published ?? 'live',
                isLatest: version === undefined,
                stamp: { readAt: isoNow() },
              }),
            }
          : got;
      },
      ...(list.detail && { detail: list.detail }),
      ...(list.versionAt && { versionAt: list.versionAt }),
      ...(list.versions && {
        versions: async (entry, io) => {
          io.signal.throwIfAborted();
          asked.push(`versions ${entry.id}`);
          const { versions } = list;
          return typeof versions === 'function'
            ? await versions(entry, io)
            : (versions?.[entry.id] ?? []);
        },
      }),
    };
  });

  const isoNow = () => new Date(clock.now()).toISOString();
  const folder = newFolder();
  const database = await Database.open(folder);
  if (database.problem) throw new Error(`The database is in memory: ${database.problem}`);
  const entries = new CatalogStore(database, entryFacts);
  const definitions = new DefinitionStore(database);
  const documents = new DocumentStore(database);
  const stores = { clock, database, definitions, documents, entries };
  const catalog = new CatalogService({
    ...stores,
    adapters,
    http: noHttp,
    store: entries,
  });
  const library = new LibraryService({ ...stores, catalog, http: noHttp });
  const fill = {
    waiting: (body: BodyId) => waiting.get(body) ?? 0,
    want: (some: readonly { id: string }[]) => {
      wanted.push(some.map(({ id }) => id));
    },
  };
  const options = { ...stores, catalog, fill, library, search: new SearchStore(database) };
  const searches = new SearchService(options);
  const definitionService = new DefinitionService(options);
  onTestFinished(async () => {
    await library.close();
    await catalog.close();
    database.close();
  });

  /** The scope of one call. */
  const call = ({
    ms = CALL_MS,
    signal = new AbortController().signal,
  }: {
    ms?: number;
    signal?: AbortSignal;
  } = {}): CallScope => ({ deadlineAt: clock.now() + ms, priority: 'call', signal });

  const rowOf = (id: string) => {
    const stored = entries.byId(id);
    if (!stored) throw new Error(`No list has ${id}.`);
    return stored.rowid;
  };

  const world = {
    asked,
    call,
    catalog,
    clock,
    database,
    documents,
    folder,
    gate,
    texts,
    waiting,
    wanted,

    sections: (request: Partial<SectionRequest> & { query: string }, scope = call()) =>
      searches.sections({ includeSuperseded: false, limit: 10, ...request }, scope),
    find: (request: Partial<DocumentRequest>, scope = call()) =>
      searches.documents({ includeDrafts: true, limit: 10, ...request }, scope),
    define: (request: Partial<DefinitionRequest> & { term: string }, scope = call()) =>
      definitionService.find({ includeSuperseded: false, limit: 10, ...request }, scope),

    /** Reads every list, as the first call of a server does. */
    async list(): Promise<void> {
      await catalog.load({ gives: 'entries' }, call());
      await catalog.load({ gives: 'definitions' }, call());
      asked.length = 0;
    },
    /** Lets a day pass, after which a list is read again with these entries. */
    async relist(id: string, entries: ListedEntry[]): Promise<void> {
      const list = lists[id];
      if (!list) throw new Error(`There is no list ${id}.`);
      list.entries = entries;
      clock.jump(DAY);
      const readAt = isoNow();
      await catalog.load({ gives: 'entries' }, call());
      await until(() => catalog.lists().every((each) => each.readAt === readAt));
      asked.length = 0;
    },
    /** Stores a text as the fill or another process does, over the one that was there. */
    async store(
      id: string,
      sections: ParsedSection[],
      { scope = 'index', ...more }: Partial<ParsedDocument> & { scope?: DocumentScope } = {},
    ): Promise<void> {
      const { published, version } = world.entry(id);
      const document = textOf(id, sections, {
        version: version ?? published ?? 'live',
        stamp: { readAt: isoNow() },
        ...more,
      });
      await database.write(() => {
        const stored = documents.put(document, { scope, parser: 1 });
        if (!stored) throw new Error(`${id} was not stored.`);
        if (document.isLatest) {
          definitions.replaceDocument(stored.entry, documentDefinitions(document));
        }
      });
    },
    /** Deletes the latest text of a document. */
    async remove(id: string): Promise<void> {
      const stored = documents.find(rowOf(id));
      if (!stored) throw new Error(`${id} isn't stored.`);
      await database.write(() => documents.remove(stored.rowid));
    },
    entry(id: string) {
      const entry = catalog.entry(id);
      if (!entry) throw new Error(`No list has ${id}.`);
      return entry;
    },
    /** What is stored of a document's latest text. */
    stored: (id: string) => documents.find(rowOf(id)),
    rowOf,
    definitions,
  };
  return world;
}

export type SearchWorld = Awaited<ReturnType<typeof searchWorld>>;

/** Two processes use one file: the other one holds the write lock, and the call's patience is over at its first try. */
export function lockStore({ folder }: Pick<SearchWorld, 'folder'>): void {
  const other = new DatabaseSync(join(folder, DATABASE_FILE_NAME));
  other.exec('BEGIN IMMEDIATE');
  let now = performance.now();
  const spy = vi.spyOn(performance, 'now').mockImplementation(() => {
    now += 10_000;
    return now;
  });
  onTestFinished(() => {
    spy.mockRestore();
    other.close();
  });
}

/** A block: a paragraph when only its text is given. */
export type BlockLike = string | (Partial<Block> & Pick<Block, 'text'>);

export const block = (like: BlockLike): Block =>
  typeof like === 'string' ? { kind: 'paragraph', text: like } : { kind: 'paragraph', ...like };

/** A section at `#s{id}`, as deep as its number says. */
export function section(
  id: string,
  heading: string,
  blocks: readonly BlockLike[],
  more: Partial<ParsedSection> = {},
): ParsedSection {
  const above = id.includes('.') ? id.slice(0, id.lastIndexOf('.')) : undefined;
  return {
    id,
    anchor: `s${id}`,
    number: id,
    heading,
    level: id.split('.').length,
    ...(above !== undefined && { parent: above }),
    informative: false,
    role: 'body',
    url: `https://text.test/#s${id}`,
    blocks: blocks.map(block),
    ...more,
  };
}

/** A text of one line for each document: `The words of RFC1.` */
export const linesOf = (...ids: readonly string[]): Record<string, ParsedSection[]> =>
  Object.fromEntries(ids.map((id) => [id, [section('1', 'Scope', [`The words of ${id}.`])]]));

/** The latest text of a document, whole unless `more` says otherwise. */
const textOf = (
  entryId: string,
  sections: ParsedSection[],
  more: Partial<ParsedDocument> & Pick<ParsedDocument, 'stamp' | 'version'>,
): ParsedDocument => ({ entryId, isLatest: true, partial: false, sections, ...more });
