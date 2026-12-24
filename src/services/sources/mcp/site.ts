/**
 * @fileoverview The lists that modelcontextprotocol.io is built from: the versions of the protocol with their pages, and the index of proposals.
 * @module src/services/sources/mcp/site
 */

import { z } from '@cyanheads/mcp-ts-core';
import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type { DocumentPage, SourceStamp } from '../../../domain/model.js';
import { isoDate } from '../../../domain/reference/versions.js';
import {
  filesAtCommit,
  type GitHubFile,
  headCommit,
  rawUrl,
  readFile,
  requireFile,
} from '../shared/github.js';
import { linkedBlocks } from '../shared/markdown-reader.js';
import type { ListedEntry, ListLoad, SourceIo } from '../source-adapter.js';

export const MCP_REPO = 'modelcontextprotocol/modelcontextprotocol';
export const SITE = 'https://modelcontextprotocol.io';

const LEAST_VERSIONS = 6;
const LEAST_PROPOSALS = 46;

const broken = (file: GitHubFile, message: string, cause?: unknown) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url: rawUrl(file) }, { cause });

/** A page, or a group of them. */
type NavigationNode = string | { pages: NavigationNode[] };
const NavigationNode: z.ZodType<NavigationNode> = z.lazy(() =>
  z.union([z.string(), z.object({ pages: z.array(NavigationNode) })]),
);
const Navigation = z.object({
  navigation: z.object({
    tabs: z.array(z.object({ tab: z.string(), versions: z.unknown().optional() })).optional(),
  }),
  redirects: z.array(z.object({ source: z.string(), destination: z.string() })).optional(),
});
const Versions = z.array(
  z.object({
    version: z.string(),
    default: z.boolean().optional(),
    pages: z.array(NavigationNode),
  }),
);

/** A version of the protocol as the site lists it. */
export interface SiteVersion {
  /** The one the site shows when none is asked for. */
  isDefault: boolean;
  /** `2025-11-25`, or `draft`. */
  name: string;
  /** In order. The page `schema` has the path of the types it is made from. */
  pages: DocumentPage[];
}

const pathsIn = (node: NavigationNode): string[] =>
  typeof node === 'string' ? [node] : node.pages.flatMap(pathsIn);

const folderOf = (version: string) => `specification/${version}/`;

/** `basic/index` is `basic`, and the first page is `index`. */
const pageId = (path: string) => path.replace(/(?<=.)\/index$/, '');

/** The page of types is made from them, so they are read instead. */
const typesPage = (version: string): DocumentPage => ({
  id: 'schema',
  path: `schema/${version}/schema.ts`,
});

/** The names that pages of a version had, by the page the site sends a reader to. */
function formerNames(
  version: string,
  redirects: readonly { destination: string; source: string }[],
): Map<string, string[]> {
  const folder = `/${folderOf(version)}`;
  const names = new Map<string, string[]>();
  for (const { destination, source } of redirects) {
    if (!source.startsWith(folder) || !destination.startsWith(folder)) continue;
    const id = pageId(destination.slice(folder.length).replace(/#.*$/, ''));
    const former = pageId(source.slice(folder.length));
    names.set(id, [...(names.get(id) ?? []), former]);
  }
  return names;
}

/** The versions in the site's navigation at a commit, with their pages. A version that is neither dated nor the draft is not among them. Undefined when the navigation has no versions. */
function versionsIn(text: string, file: GitHubFile): SiteVersion[] | undefined {
  let read: unknown;
  try {
    read = JSON.parse(text);
  } catch (cause) {
    throw broken(file, "The navigation of MCP's site is not JSON.", cause);
  }
  const navigation = Navigation.safeParse(read);
  if (!navigation.success) {
    throw broken(file, "The navigation of MCP's site can't be read.", navigation.error);
  }
  const { navigation: menu, redirects = [] } = navigation.data;
  // The tab `Documentation` lists the same version names.
  const tab = menu.tabs?.find((each) => each.tab === 'Specification');
  if (tab?.versions === undefined) return undefined;
  const versions = Versions.safeParse(tab.versions);
  if (!versions.success) {
    throw broken(file, "The versions on MCP's site can't be read.", versions.error);
  }
  return versions.data.flatMap(({ default: isDefault = false, pages, version }) => {
    const name = /^(?:Version )?(\d{4}-\d\d-\d\d|draft)(?: \(latest\))?$/i
      .exec(version)?.[1]
      ?.toLowerCase();
    if (name === undefined) return [];
    const folder = folderOf(name);
    const former = formerNames(name, redirects);
    const schema = typesPage(name);
    const listed = pages.flatMap(pathsIn).map((path): DocumentPage => {
      if (!path.startsWith(folder)) {
        throw broken(file, `MCP's site lists the page ${path} under ${version}.`);
      }
      const id = pageId(path.slice(folder.length));
      if (id === schema.id) return schema;
      const was = former.get(id);
      return { id, path: `docs/${path}.mdx`, ...(was && { was }) };
    });
    const hasSchema = listed.some(({ id }) => id === schema.id);
    return { name, isDefault, pages: hasSchema ? listed : [...listed, schema] };
  });
}

/** The versions of the protocol as they were at a commit. Undefined for a commit from before the site's navigation listed them. */
export async function siteVersions(
  commit: string,
  io: SourceIo,
): Promise<SiteVersion[] | undefined> {
  const file = { repo: MCP_REPO, ref: commit, path: 'docs/docs.json' };
  const answer = await readFile(file, io);
  if (answer.state === 'status') return undefined;
  if (answer.state !== 'ok') throw broken(file, "The navigation of MCP's site is too large.");
  return versionsIn(answer.body, file);
}

/**
 * The pages of one version as they were at a commit. Undefined when it had none, and when there is no such commit.
 *
 * For a commit from before the site's navigation listed versions, they are the files of the version's folder, for one API request. They then stand in the order of `known`, and the others after them.
 */
export async function pagesAt(
  version: string,
  commit: string,
  known: readonly DocumentPage[],
  io: SourceIo,
): Promise<DocumentPage[] | undefined> {
  const versions = await siteVersions(commit, io);
  if (versions) return versions.find(({ name }) => name === version)?.pages;
  const paths = await filesAtCommit({ repo: MCP_REPO, commit }, io);
  if (!paths) return undefined;
  const folder = `docs/${folderOf(version)}`;
  const types = typesPage(version);
  const pages = paths.flatMap((path): DocumentPage[] => {
    if (path === types.path) return [types];
    const name = path.startsWith(folder) && /^(.+)\.mdx?$/.exec(path.slice(folder.length))?.[1];
    // The first weeks had `_index.md`.
    const id = name && pageId(name.replace(/(?<=^|\/)_index$/, 'index'));
    return id && id !== types.id ? [{ id, path }] : [];
  });
  if (!pages.some(({ id }) => id === 'index')) return undefined;
  const places = new Map(known.map(({ id }, i) => [id, i]));
  const placeOf = ({ id }: DocumentPage) => places.get(id) ?? places.size;
  return pages.toSorted((a, b) => placeOf(a) - placeOf(b));
}

/** The first page is at the version's own address. */
export const pageUrl = (version: string, id: string): string =>
  `${SITE}/specification/${version}${id === 'index' ? '' : `/${id}`}`;

const versionId = (name: string) => `MCP-${name}`;

function versionEntries(versions: readonly SiteVersion[], commit: string): ListedEntry[] {
  const inForce = versions.find(({ isDefault }) => isDefault);
  const draft = versions.find(({ name }) => name === 'draft');
  return versions.map(({ isDefault, name, pages }): ListedEntry => {
    const isDraft = name === 'draft';
    const isOlder = !isDefault && !isDraft && inForce !== undefined;
    return {
      id: versionId(name),
      body: 'mcp',
      series: 'MCP',
      seriesDefault: isDefault,
      title: `Model Context Protocol ${name}`,
      aliases: [`MCP ${name}`, `MCP spec ${name}`],
      status: isDraft ? 'Draft' : isDefault ? 'Current' : 'Final',
      url: pageUrl(name, 'index'),
      textUrl: rawUrl({ repo: MCP_REPO, ref: commit, path: `docs/${folderOf(name)}index.mdx` }),
      pages,
      indexable: !isDraft,
      ...(!isDraft && { version: name, published: name }),
      ...(isOlder && {
        editionInForce: versionId(inForce.name),
        newerInSeries: [versionId(inForce.name)],
      }),
      ...(isDefault && draft && { newerInSeries: [versionId(draft.name)] }),
    };
  });
}

/** What each Final proposal says of itself in its first paragraph. */
const FINAL_NOTE =
  'This SEP has reached Final status and is preserved as a historical record of the design as accepted. Refer to the current specification and its changelog for authoritative requirements.';

/** The rows of the table that lists every proposal. */
function proposalsIn(text: string, file: GitHubFile): ListedEntry[] {
  const table = linkedBlocks({ text, isMdx: true, url: rawUrl(file) }).find(
    ({ heading, rows }) => rows && heading === 'All SEPs',
  );
  const [header = [], ...rows] = table?.rows ?? [];
  const at = (name: string) => header.findIndex((cell) => cell.text === name);
  const columns = {
    sep: at('SEP'),
    title: at('Title'),
    status: at('Status'),
    type: at('Type'),
    created: at('Created'),
  };
  if (Object.values(columns).includes(-1)) {
    throw broken(file, "The index of MCP's proposals has other columns than it had.");
  }
  return rows.map((row): ListedEntry => {
    const link = row[columns.sep]?.links[0];
    const number = /^SEP-(\d+)$/.exec(link?.text ?? '')?.[1];
    const page = /^\/seps\/([\w.-]+)$/.exec(link?.href ?? '')?.[1];
    const [title, status, type, created] = [
      columns.title,
      columns.status,
      columns.type,
      columns.created,
    ].map((column) => row[column]?.text || undefined);
    if (number === undefined || page === undefined || !title || !status) {
      throw broken(file, "The index of MCP's proposals has a row that can't be read.");
    }
    const id = `SEP-${number}`;
    const published = isoDate(created ?? '');
    return {
      id,
      body: 'mcp',
      title: `${id}: ${title}`,
      aliases: [`SEP ${number}`, `SEP${number}`, `MCP ${id}`],
      status,
      url: `${SITE}/seps/${page}`,
      textUrl: rawUrl({ repo: MCP_REPO, ref: file.ref, path: `docs/seps/${page}.mdx` }),
      indexable: false,
      ...(type && { group: type }),
      ...(published !== undefined && { published }),
      ...(status === 'Final' && { publisherNote: FINAL_NOTE }),
    };
  });
}

/** The list `mcp`: versions of the protocol and proposals. One API request, and two files when `main` has moved. */
export async function loadSite(have: SourceStamp | undefined, io: SourceIo): Promise<ListLoad> {
  const head = await headCommit({ repo: MCP_REPO }, have, io);
  if ('state' in head) return head;
  const { commit, stamp } = head;
  const index = { repo: MCP_REPO, ref: commit, path: 'docs/seps/index.mdx' };
  const [versions = [], { text }] = await Promise.all([
    siteVersions(commit, io),
    requireFile(index, io),
  ]);
  const defaults = versions.filter(({ isDefault }) => isDefault).length;
  if (versions.length < LEAST_VERSIONS || defaults !== 1) {
    const file = { ...index, path: 'docs/docs.json' };
    throw broken(file, `MCP's site lists ${versions.length} versions, ${defaults} as the default.`);
  }
  const proposals = proposalsIn(text, index);
  if (proposals.length < LEAST_PROPOSALS) {
    throw broken(index, `The index of MCP's proposals has only ${proposals.length} rows.`);
  }
  return {
    state: 'loaded',
    stamp,
    entries: [...versionEntries(versions, commit), ...proposals],
  };
}
