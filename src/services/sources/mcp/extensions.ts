/**
 * @fileoverview The list of MCP's extensions: which repositories hold them, the stage of each, and the files of each version.
 * @module src/services/sources/mcp/extensions
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import {
  blobUrl,
  type GitHubFile,
  rawUrl,
  repositoryFiles,
  requireFile,
} from '../shared/github.js';
import { linkedBlocks, readMarkdown } from '../shared/markdown-reader.js';
import type { ListedEntry, ListLoad, SourceIo } from '../source-adapter.js';
import { MCP_REPO } from './site.js';

const LEAST_FILES = 5;
const LEAST_REPOSITORIES = 3;
const AUTH = 'ext-auth';

/** Names under `io.modelcontextprotocol/`, which no file has in a form that can be relied on. */
const IDENTIFIERS: ReadonlyMap<string, string> = new Map([
  ['tasks', 'tasks'],
  ['apps', 'ui'],
  ['skills', 'skills'],
  ['events', 'events'],
  ['oauth-client-credentials', 'oauth-client-credentials'],
  ['enterprise-managed-authorization', 'enterprise-managed-authorization'],
]);

const broken = (url: string, message: string) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url });

/** A row of the publisher's tables of stages. */
interface StageRow {
  name: string;
  stage: string;
}

interface Overview {
  /** `ext-auth`, in the order of the page. */
  repositories: Set<string>;
  /** By the extension's name in its page's address, which is that of its file: `/extensions/auth/oauth-client-credentials`, `/extensions/tasks/overview`. */
  stages: Map<string, StageRow>;
}

function readOverview(text: string, url: string): Overview {
  const repositories = new Set<string>();
  const stages = new Map<string, StageRow>();
  for (const { rows, text: shown } of linkedBlocks({ text, isMdx: true, url })) {
    const repository = /^modelcontextprotocol\/(ext-[\w.-]+)$/.exec(shown)?.[1];
    if (repository !== undefined) repositories.add(repository);
    const [header, ...body] = rows ?? [];
    const column = header?.findIndex((cell) => cell.text === 'Stage') ?? -1;
    if (header?.[0]?.text !== 'Extension' || column === -1) continue;
    for (const row of body) {
      const [name] = row;
      const stage = row[column]?.text;
      const page = name?.links[0]?.href.replace(/\/overview$/, '');
      const key = page?.slice(page.lastIndexOf('/') + 1);
      if (name && stage && key) stages.set(key, { name: name.text, stage });
    }
  }
  // Otherwise every extension would read as one whose stage nobody has stated.
  if (stages.size === 0) throw broken(url, "The page of MCP's extensions has no table of stages.");
  return { repositories, stages };
}

/** `specification/stable/tasks/2026-07-28/tasks.mdx`. A stage, a folder of the extension's own, and a version may each be left out. */
const SPECIFICATION =
  /^specification\/(?:(stable|beta|experimental)\/)?(?:([^/]+)\/)?([^/]+)\.(mdx?)$/;
const NESTED =
  /^specification\/(?:(stable|beta|experimental)\/)?([^/]+)\/(\d{4}-\d\d-\d\d|draft)\/([^/]+)\.(mdx?)$/;
const isVersion = (folder: string) => /^(?:\d{4}-\d\d-\d\d|draft)$/.test(folder);

/** One version of an extension. */
interface ExtensionFile extends GitHubFile {
  /** `oauth-client-credentials`. */
  name: string;
  /** The path of its types. */
  schema?: string;
  /** The folder it is in: `stable`. */
  stage?: string;
  /** `2026-07-28`, or `draft`. */
  version?: string;
}

function placeOf(path: string): Pick<ExtensionFile, 'name' | 'stage' | 'version'> | undefined {
  const [, nestedStage, folder, nestedVersion, nestedName] = NESTED.exec(path) ?? [];
  if (nestedName !== undefined && nestedVersion !== undefined) {
    if (folder !== nestedName) return undefined;
    return {
      name: nestedName,
      version: nestedVersion,
      ...(nestedStage !== undefined && { stage: nestedStage }),
    };
  }
  const [, stage, inFolder, name] = SPECIFICATION.exec(path) ?? [];
  if (name === undefined || /^readme$/i.test(name)) return undefined;
  const version = inFolder !== undefined && isVersion(inFolder) ? inFolder : undefined;
  // Anything else in a folder of another name is a part or an attachment, or was ended: `archived/`.
  if (inFolder !== undefined && version === undefined && inFolder !== name) return undefined;
  return {
    name,
    ...(stage !== undefined && { stage }),
    ...(version !== undefined && { version }),
  };
}

/** The specifications among a repository's files. Of two that differ only in their extension, the `.md` one includes the other. */
function specificationsIn(repo: string, ref: string, paths: readonly string[]): ExtensionFile[] {
  const all = new Set(paths);
  return paths.flatMap((path): ExtensionFile[] => {
    const place = all.has(`${path}x`) ? undefined : placeOf(path);
    if (!place) return [];
    const folder = place.version ?? place.stage;
    const schema = folder === undefined ? undefined : `schema/${folder}/schema.ts`;
    const hasSchema = schema !== undefined && all.has(schema);
    return [{ ...place, repo, ref, path, ...(hasSchema && { schema }) }];
  });
}

const seriesOf = (name: string) => `MCP-${name.toUpperCase()}`;
const idOf = ({ name, version }: ExtensionFile) =>
  version === undefined ? seriesOf(name) : `${seriesOf(name)}-${version}`;

/** The entries of one extension. `files` are all of its versions. */
function toEntries(
  files: readonly ExtensionFile[],
  row: StageRow | undefined,
  title: string,
): ListedEntry[] {
  const dated = files
    .filter(({ version }) => version !== undefined && version !== 'draft')
    .toSorted((a, b) => (a.version ?? '').localeCompare(b.version ?? '', 'en'));
  const drafts = files.filter(({ version }) => version === 'draft').map(idOf);
  const newest = dated.at(-1);
  const usual = newest ?? files.find(({ version }) => version === undefined) ?? files[0];
  return files.map((file): ListedEntry => {
    const { name, path, schema, stage, version } = file;
    const label = title.replace(/^MCP | (?:over|for) MCP$/g, '');
    const names = new Set([label, label.replace(/ Profile$/, '')]);
    const suffix = version === undefined ? '' : ` ${version}`;
    const identifier = IDENTIFIERS.get(name);
    const isDraft = version === 'draft';
    const isOlder = newest !== undefined && !isDraft && file !== newest;
    // Without a table or a folder that tells, the stage is not known, and no word is made up for it.
    const inFolder = stage && stage.charAt(0).toUpperCase() + stage.slice(1);
    return {
      id: idOf(file),
      body: 'mcp',
      series: seriesOf(name),
      seriesDefault: file === usual,
      title,
      aliases: [
        ...[...names].flatMap((name) => [
          `MCP ${name}${suffix}`,
          `${name} extension`,
          `MCP ${name} extension`,
        ]),
        ...(identifier === undefined ? [] : [`io.modelcontextprotocol/${identifier}`]),
      ],
      group: file.repo.slice(file.repo.indexOf('/') + 1),
      status: isDraft ? 'Draft' : (row?.stage ?? inFolder ?? 'Stage not stated'),
      url: blobUrl({ ...file, ref: 'main' }),
      textUrl: rawUrl(file),
      indexable: !isDraft,
      ...(schema !== undefined && {
        pages: [
          { id: 'front', path },
          { id: 'schema', path: schema },
        ],
      }),
      ...(version !== undefined && !isDraft && { version, published: version }),
      ...(isOlder && { editionInForce: idOf(newest), newerInSeries: [idOf(newest)] }),
      ...(file === usual && !isDraft && drafts.length > 0 && { newerInSeries: drafts }),
    };
  });
}

/** The title a file gives itself, for an extension that is in no table. */
async function titleOf(file: ExtensionFile, io: SourceIo): Promise<string> {
  const { text } = await requireFile(file, io);
  const isMdx = file.path.endsWith('.mdx');
  const [top] = readMarkdown([{ text, isMdx, url: rawUrl(file) }], 'github');
  return top?.heading ?? file.name;
}

/**
 * The list `mcp-extensions`. One API request for each repository, and one file, with one more for each extension that no table names.
 *
 * It takes no stamp: a repository can change while the page that names it doesn't.
 */
export async function loadExtensions(io: SourceIo): Promise<ListLoad> {
  const overview = { repo: MCP_REPO, ref: 'main', path: 'docs/extensions/overview.mdx' };
  const { stamp, text } = await requireFile(overview, io);
  const url = rawUrl(overview);
  const { repositories, stages } = readOverview(text, url);
  const trees = await Promise.all(
    [...repositories].map(async (name) => {
      const repo = `modelcontextprotocol/${name}`;
      const { commit, paths } = await repositoryFiles({ repo }, io);
      return specificationsIn(repo, commit, paths);
    }),
  );
  const files = trees.flat();
  const holding = trees.filter((found) => found.length > 0).length;
  if (files.length < LEAST_FILES || holding < LEAST_REPOSITORIES) {
    throw broken(
      url,
      `Only ${files.length} specifications in ${holding} repositories were found for MCP's extensions.`,
    );
  }
  const extensions = Map.groupBy(files, ({ name }) => name);
  const entries = await Promise.all(
    [...extensions].map(async ([name, versions]) => {
      const row = stages.get(name);
      const [first] = versions;
      const title = row?.name ?? (first ? await titleOf(first, io) : name);
      return toEntries(versions, row, title);
    }),
  );
  const listed = entries.flat();
  const members = listed
    .filter(({ group, seriesDefault }) => group === AUTH && seriesDefault)
    .map(({ id }) => id);
  return {
    state: 'loaded',
    stamp: { readAt: stamp.readAt },
    entries: listed,
    groups: [{ id: 'MCP-AUTH', members }],
  };
}
