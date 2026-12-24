/**
 * @fileoverview The real services over made-up publishers, for tests that call tools. A test says what each publisher lists and serves, and nothing reaches the network.
 * @module tests/mcp-server/tools/tool-world
 */

import { mkdirSync, rmSync } from 'node:fs';
import type { CoreServices } from '@cyanheads/mcp-ts-core';
import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { onTestFinished, vi } from 'vitest';
import { getServerConfig } from '../../../src/config/server-config.js';
import type {
  Block,
  BodyId,
  Definition,
  DocumentVersion,
  Erratum,
  ParsedDocument,
  ParsedSection,
} from '../../../src/domain/model.js';
import { closeServices, createServices, getServices } from '../../../src/services/services.js';
import type {
  ListContent,
  ListedEntry,
  ReadRequest,
  ReadResult,
  SourceAdapter,
  SourceIo,
} from '../../../src/services/sources/source-adapter.js';
import { FOLDER } from './tool-env.js';

/** The day every test happens on. */
export const NOW = Date.parse('2026-12-24T12:00:00Z');
export const DAY_MS = 86_400_000;

/** What a read of a document gives: its text, another result, or an error thrown. */
export type Served =
  | ParsedDocument
  | ReadResult
  | ((
      request: ReadRequest,
      io: SourceIo,
    ) => Promise<ParsedDocument | ReadResult> | ParsedDocument | ReadResult);

/** One list of a publisher, with the documents it serves. A test may change it between two calls. */
export interface FakeList {
  bodies: readonly BodyId[];
  definitions?: Definition[];
  detail?: SourceAdapter['detail'];
  entries?: ListedEntry[];
  /** A second list of the same publisher, `ietf-rfc-errata` beside `ietf-rfc`. `ids`: the documents it is kept for. */
  errata?: { fails?: 'error' | 'hang'; ids?: RegExp; list: Erratum[] };
  /** How a load of it fails. `hang`: it answers only when it is told to stop. `quota`: as `usedUp()`. */
  fails?: 'error' | 'hang' | 'quota';
  gives?: readonly ListContent[];
  groups?: { id: string; members: string[] }[];
  ids?: RegExp;
  isNamed?: boolean;
  /** Lists that must be stored first: a definition finds its document only when that is there. */
  needs?: string[];
  neverIssued?: string[];
  /** Further lists by their ids, each with the definitions it holds. One without any fails to load. `hang`: as in `fails`. */
  parts?: Record<string, Definition[] | 'hang' | undefined>;
  /** When it was read. */
  readAt?: string;
  statedChanges?: SourceAdapter['statedChanges'];
  /** Texts by the id of their entry, and by `id@version`. A document without one has a text of one line. */
  texts?: Record<string, Served>;
  versionAt?: SourceAdapter['versionAt'];
  /** By the id of an entry. A function can fail. */
  versions?: Record<string, DocumentVersion[] | (() => DocumentVersion[])>;
}

export type FakeLists = Record<string, FakeList>;

/** What the publishers were asked for. */
export class World {
  /** In order: `list ietf-rfc`, `read RFC9110`, `page SP800-207`. */
  readonly asked: string[] = [];
  readonly #waiting = new Map<string, () => void>();

  note(what: string): void {
    this.asked.push(what);
    this.#waiting.get(what)?.();
  }

  /** Resolves when a publisher is asked for something that it hasn't been asked for yet. */
  until(what: string): Promise<void> {
    return new Promise((resolve) => this.#waiting.set(what, resolve));
  }
}

/** As the adapters throw it. */
export const silence = (what: string) =>
  serviceUnavailable(`${what} did not answer.`, { reason: 'source_unavailable' });

/** As the HTTP client throws it for a host that takes no more requests for the next half hour and 20 seconds. The notice of it says 12:31, for a test that hasn't moved the clock. */
export const usedUp = (host: string) => {
  const retryAt = new Date(Date.now() + 1_820_000).toISOString();
  return serviceUnavailable(`${host} takes no more requests until ${retryAt}.`, {
    reason: 'source_unavailable',
    retryAt,
  });
};

/** Resolves never. It rejects when `signal` fires. */
export const forever = ({ signal }: Pick<SourceIo, 'signal'>): Promise<never> =>
  new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });

/**
 * Starts the services with an empty store, and takes them down after the test. `isShared`: the caller takes them down with `stopTools()`, when several tests read one store. `isTimeHeld`: the services' timers wait too, until the test moves them with `vi.advanceTimersByTimeAsync()`.
 */
export async function startTools(
  lists: FakeLists,
  { isShared = false, isTimeHeld = false } = {},
): Promise<World> {
  const world = new World();
  const { dataDir } = getServerConfig();
  if (dataDir !== FOLDER)
    throw new Error(`The store would be in ${dataDir}: import tool-env.js first.`);
  mkdirSync(FOLDER, { recursive: true });
  vi.useFakeTimers({
    now: NOW,
    toFake: isTimeHeld ? ['Date', 'setTimeout', 'clearTimeout'] : ['Date'],
  });
  vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    world.note(`NETWORK ${String(input)}`);
    return Promise.reject(new Error('A test may not reach the network.'));
  });
  const config = { mcpServerVersion: '0.0.0', mcpTransportType: 'stdio' };
  await createServices({ config } as Pick<CoreServices, 'config'>, {
    adapters: Object.entries(lists).map(([id, list]) => adapterOf(id, list, world)),
  });
  if (!isShared) onTestFinished(stopTools);
  return world;
}

/** Stores the texts of documents, as the background fill would. */
export async function stock(...ids: string[]): Promise<void> {
  const { catalog, library } = getServices();
  const scope = {
    signal: new AbortController().signal,
    deadlineAt: Date.now() + 60_000,
    priority: 'call' as const,
  };
  await catalog.load({ gives: 'entries' }, scope);
  for (const id of ids) {
    const entry = catalog.entry(id);
    if (!entry) throw new Error(`No list has ${id}.`);
    await library.open({ entry }, scope);
  }
}

/** Stops the services and empties the store. */
export async function stopTools(): Promise<void> {
  await closeServices();
  vi.restoreAllMocks();
  vi.useRealTimers();
  rmSync(FOLDER, { recursive: true, force: true });
}

function adapterOf(id: string, list: FakeList, world: World): SourceAdapter {
  const { bodies, detail, errata, gives, ids, isNamed, needs, statedChanges, versions } = list;
  const errataId = `${id}-errata`;
  return {
    parserVersion: 1,
    lists: [
      {
        id,
        bodies,
        refreshHours: 24,
        ...(gives && { gives }),
        ...(ids && { ids }),
        ...(isNamed !== undefined && { isNamed }),
        ...(needs && { needs }),
      },
      ...(errata
        ? [
            {
              id: errataId,
              bodies,
              gives: ['errata' as const],
              needs: [id],
              refreshHours: 24 as const,
              ...(errata.ids && { ids: errata.ids }),
            },
          ]
        : []),
    ],
    async loadList(wanted, _have, io) {
      world.note(`list ${wanted}`);
      const { fails } = wanted === errataId ? (list.errata ?? {}) : list;
      if (fails === 'hang') await forever(io);
      if (fails === 'quota') throw usedUp('github.test');
      if (fails) throw silence(wanted);
      const stamp = { readAt: list.readAt ?? new Date().toISOString() };
      if (wanted === errataId) {
        return { state: 'loaded', stamp, entries: [], errata: list.errata?.list ?? [] };
      }
      if (wanted !== id) {
        const definitions = list.parts?.[wanted];
        if (definitions === 'hang') return await forever(io);
        if (!definitions) throw silence(wanted);
        return { state: 'loaded', stamp, entries: [], definitions };
      }
      return {
        state: 'loaded',
        stamp,
        entries: list.entries ?? [],
        ...(list.definitions && { definitions: list.definitions }),
        ...(list.groups && { groups: list.groups }),
        ...(list.neverIssued && { neverIssued: list.neverIssued }),
        ...(list.parts && { parts: Object.keys(list.parts) }),
      };
    },
    async read(request, io) {
      const { entry, version } = request;
      const name = version ? `${entry.id}@${version.version}` : entry.id;
      world.note(`read ${name}`);
      const served = list.texts?.[name];
      const got = typeof served === 'function' ? await served(request, io) : served;
      if (got && 'state' in got) return got;
      const text = got ?? textOf(entry.id, [section('1', 'Scope', [`The words of ${entry.id}.`])]);
      const { published, version: listed } = entry;
      return {
        state: 'read',
        document: {
          ...text,
          entryId: entry.id,
          version: version?.version ?? (text.version || (listed ?? published ?? 'live')),
          isLatest: version === undefined,
          stamp: { readAt: new Date().toISOString() },
        },
      };
    },
    ...(detail && {
      detail(target, io) {
        world.note(`page ${'id' in target ? target.id : target.entry.id}`);
        return detail(target, io);
      },
    }),
    ...(list.versionAt && { versionAt: list.versionAt }),
    ...(statedChanges && {
      statedChanges(older, newer, io) {
        world.note(`changes ${older.version} ${newer.version}`);
        return statedChanges(older, newer, io);
      },
    }),
    ...(versions && {
      versions: async ({ id: of }) => {
        world.note(`versions ${of}`);
        const known = versions[of] ?? [];
        return typeof known === 'function' ? known() : known;
      },
    }),
  };
}

const STATUSES: Partial<Record<BodyId, string>> = {
  ietf: 'Proposed Standard',
  w3c: 'Recommendation',
  whatwg: 'Living Standard',
  nist: 'Final',
  oasis: 'OASIS Standard',
};

/** One row of a publisher's list. */
export function listed(
  body: BodyId,
  id: string,
  title: string,
  more: Partial<ListedEntry> = {},
): ListedEntry {
  const url = `https://${body}.test/${id}`;
  return {
    id,
    aliases: [],
    body,
    indexable: true,
    published: '2020-01-01',
    status: STATUSES[body] ?? 'Final',
    title,
    url,
    textUrl: `${url}/text`,
    ...more,
  };
}

/** A block: a paragraph when only its text is given. */
export type BlockLike = string | (Partial<Block> & Pick<Block, 'text'>);

/** A section at `#section-{id}`, as deep as its number says, or as `more` does. */
export function section(
  id: string,
  heading: string,
  blocks: readonly BlockLike[],
  more: Partial<ParsedSection> = {},
): ParsedSection {
  const above = id.includes('.') ? id.slice(0, id.lastIndexOf('.')) : undefined;
  return {
    id,
    anchor: `section-${id}`,
    number: id,
    heading,
    level: id.split('.').length,
    ...(above !== undefined && { parent: above }),
    informative: false,
    role: 'body',
    url: `https://text.test/#section-${id}`,
    blocks: blocks.map((block) =>
      typeof block === 'string'
        ? { kind: 'paragraph', text: block }
        : { kind: 'paragraph', ...block },
    ),
    ...more,
  };
}

/** The text of a document. Without a `version` it has the one its entry is listed with. */
export const textOf = (
  entryId: string,
  sections: ParsedSection[],
  more: Partial<ParsedDocument> = {},
): ParsedDocument => ({
  entryId,
  version: '',
  isLatest: true,
  partial: false,
  sections,
  stamp: { readAt: new Date().toISOString() },
  ...more,
});
