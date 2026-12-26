/**
 * @fileoverview Builds every service in order, hands them to the tools, and takes them down again.
 * @module src/services/services
 */

import type { CoreServices } from '@cyanheads/mcp-ts-core';
import { logger, requestContextService } from '@cyanheads/mcp-ts-core/utils';
import { getServerConfig } from '../config/server-config.js';
import { CatalogService } from './catalog/catalog-service.js';
import { entryFacts } from './catalog/entry-facts.js';
import { type HostRule, PacedHostClient } from './http/host-client.js';
import { FillService } from './index/fill-service.js';
import { LibraryService } from './library/library-service.js';
import { DefinitionService } from './search/definition-service.js';
import { SearchService } from './search/search-service.js';
import { checkAdapters, SOURCE_ADAPTERS } from './sources/registry.js';
import type { SourceAdapter } from './sources/source-adapter.js';
import { CatalogStore } from './store/catalog-store.js';
import { Database, storeFailure } from './store/database.js';
import { DefinitionStore } from './store/definition-store.js';
import { DocumentStore } from './store/document-store.js';
import { SearchStore } from './store/search-store.js';

/** Inside the 10 seconds after which the framework ends the process, whatever is still going on. */
const CLOSE_WITHIN_MS = 8000;

/** What the tools work with. */
export interface Services {
  readonly catalog: CatalogService;
  /** The first search for a definition starts the background fill. */
  readonly definitions: Pick<DefinitionService, 'find'>;
  readonly documents: DocumentStore;
  readonly fill: Pick<FillService, 'state' | 'waiting'>;
  readonly library: LibraryService;
  /** The first search over sections starts the background fill. */
  readonly search: Pick<SearchService, 'documents' | 'sections'>;
  /** Finds words in texts that aren't indexed, in the forms a search finds. */
  readonly words: Pick<SearchStore, 'matching' | 'query'>;
}

/** In place of the publishers, for tests. */
export interface FakeSources {
  adapters: readonly SourceAdapter[];
  hosts?: readonly HostRule[];
}

/** One thing to close, by the name the log gives it. */
type Closing = readonly [name: string, close: () => Promise<void> | void];

interface Running {
  close: () => Promise<void>;
  fill: FillService;
  services: Services;
}

let running: Running | undefined;
let closing: Promise<void> | undefined;

/**
 * Builds the services. Call it in `setup()`. It opens the database and sends no request: over HTTP the background fill starts once this has returned.
 *
 * @throws ConfigurationError naming the environment variable at fault.
 * @throws Error when the adapters' lists don't fit together.
 */
export async function createServices(
  { config }: Pick<CoreServices, 'config'>,
  { adapters, hosts }: FakeSources = { adapters: SOURCE_ADAPTERS },
): Promise<void> {
  if (running) throw new Error('The services are already running.');
  const { dataDir, githubToken, index } = getServerConfig();
  if (adapters === SOURCE_ADAPTERS) checkAdapters(adapters);
  const database = await Database.open(dataDir);
  const entries = new CatalogStore(database, entryFacts);
  try {
    await noteVersion(entries, config.mcpServerVersion);
    running = build({
      adapters,
      database,
      entries,
      folder: dataDir,
      http: new PacedHostClient({
        version: config.mcpServerVersion,
        githubToken,
        ...(hosts && { hosts }),
      }),
      isOn: index,
    });
  } catch (error) {
    database.close();
    throw error;
  }
  closing = undefined;
  if (config.mcpTransportType === 'http') running.fill.start();
}

/**
 * The services, for a tool. Call it in the handler, each time: any call resumes a background fill that an earlier process of this installation has begun.
 *
 * @throws Error before `createServices()` has returned and after `closeServices()`.
 */
export function getServices(): Services {
  if (!running) throw new Error('The services are not running: createServices() makes them.');
  running.fill.resume();
  return running.services;
}

/**
 * Stops all work and closes the database, within 8 seconds. Call it in `teardown()`. It does nothing when no service was made, and a second call waits for the first.
 *
 * The order is that of the dependents: the fill, the documents, the lists, and the requests under them; then the lease, so that another process can go on with the fill at once; then the file.
 */
export function closeServices(): Promise<void> {
  const { close } = running ?? {};
  running = undefined;
  if (close) closing = close();
  return closing ?? Promise.resolve();
}

/** Lets the lists that an older version stored be read again. While the file can't be written, they stay as they are, and the next start tries again. */
async function noteVersion(entries: CatalogStore, version: string): Promise<void> {
  try {
    await entries.noteVersion(version, new Date().toISOString());
  } catch (error) {
    if (storeFailure(error) === undefined) throw error;
  }
}

function build({
  adapters,
  database,
  entries,
  folder,
  http,
  isOn,
}: {
  adapters: readonly SourceAdapter[];
  database: Database;
  entries: CatalogStore;
  folder: string;
  http: PacedHostClient;
  isOn: boolean;
}): Running {
  const definitions = new DefinitionStore(database);
  const documents = new DocumentStore(database);
  const search = new SearchStore(database);
  const catalog = new CatalogService({ adapters, database, definitions, http, store: entries });
  const library = new LibraryService({ catalog, database, definitions, documents, entries, http });
  const fill = new FillService({
    adapters,
    catalog,
    database,
    documents,
    entries,
    folder,
    isOn,
    library,
  });
  const shared = { catalog, database, documents, entries, fill, library, search };
  const searchService = new SearchService(shared);
  const definitionService = new DefinitionService({ ...shared, definitions });

  return {
    fill,
    services: {
      catalog,
      documents,
      fill,
      library,
      definitions: {
        find(request, scope) {
          fill.start();
          return definitionService.find(request, scope);
        },
      },
      search: {
        documents: (request, scope) => searchService.documents(request, scope),
        sections(request, scope) {
          fill.start();
          return searchService.sections(request, scope);
        },
      },
      words: search,
    },
    close: async () => {
      try {
        await closeInTurn([
          ['fill', () => fill.close()],
          ['library', () => library.close()],
          ['catalog', () => catalog.close()],
          ['requests', () => http.close()],
          ['lease', () => (database.lease.held ? database.lease.release() : undefined)],
        ]);
      } finally {
        database.close();
      }
    },
  };
}

/** Closes one after the other. One that fails is logged. Once the time is up nothing more is waited for, and each of the rest is still told to close. */
async function closeInTurn(steps: readonly Closing[]): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeUp = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), CLOSE_WITHIN_MS);
  });
  for (const [name, close] of steps) {
    const note = (what: string) =>
      logger.warning(
        `Stopping the server: ${name} ${what}`,
        requestContextService.createRequestContext({ operation: 'closeServices' }),
      );
    const done = (async () => await close())().catch((error: unknown) =>
      note(`could not be closed: ${error instanceof Error ? error.message : String(error)}`),
    );
    const end = await Promise.race([done, timeUp]);
    if (end === 'late') note('was still busy when the time ran out.');
  }
  clearTimeout(timer);
}
