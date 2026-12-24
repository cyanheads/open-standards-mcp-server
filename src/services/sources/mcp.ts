/**
 * @fileoverview The source for the Model Context Protocol: its versions with their types, its extensions, and its proposals, read from the publisher's repositories.
 * @module src/services/sources/mcp
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { indexAddresses } from '../../domain/address.js';
import type {
  Block,
  CatalogEntry,
  DocumentPage,
  DocumentVersion,
  Locator,
  ParsedDocument,
  ParsedSection,
  SourceStamp,
} from '../../domain/model.js';
import { normaliseText } from '../../domain/text.js';
import { loadExtensions } from './mcp/extensions.js';
import {
  loadSite,
  MCP_REPO,
  pagesAt,
  pageUrl,
  type SiteVersion,
  siteVersions,
} from './mcp/site.js';
import { documentNotices, keywordConvention } from './shared/document-notices.js';
import {
  blobUrl,
  commitsOf,
  fileAt,
  type GitHubFile,
  isCommit,
  rawUrl,
  readFile,
  requireFile,
} from './shared/github.js';
import {
  linkedBlocks,
  type MarkdownFile,
  readMarkdown,
  uniqueIds,
} from './shared/markdown-reader.js';
import { readTypes } from './shared/typescript-types.js';
import type {
  ReadRequest,
  ReadResult,
  SourceAdapter,
  SourceIo,
  StatedChange,
} from './source-adapter.js';

/** The page that says how the requirement keywords of all pages are to be read. */
const FIRST_PAGE = 'index';
const TYPES_PAGE = 'schema';
/** The site has a page of types from this version on. */
const FIRST_WITH_TYPES_PAGE = '2025-06-18';

const licenceOf = (repo: string) => `https://github.com/${repo}/blob/main/LICENSE`;

/** Licences of repositories that have one of their own. The one of MCP itself covers the others. */
const LICENCES: ReadonlyMap<string, string> = new Map([
  ['modelcontextprotocol/ext-auth', 'MIT'],
  ['modelcontextprotocol/ext-tasks', 'Apache-2.0'],
  ['modelcontextprotocol/ext-skills', 'Apache-2.0'],
  ['modelcontextprotocol/ext-events', 'Apache-2.0'],
]);

const broken = (file: GitHubFile, message: string) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url: rawUrl(file) });

/** `2025-11-25` or `draft` for a version of the protocol, and undefined for an extension or a proposal. */
const protocolVersion = (entryId: string) =>
  /^MCP-(\d{4}-\d\d-\d\d|draft)$/i.exec(entryId)?.[1]?.toLowerCase();

/**
 * A stamp for a text that is made of several files. Each has a validator of its own, so the commit stands for all of them, written as GitHub writes a commit's `ETag`.
 */
const commitStamp = (commit: string, readAt: string): SourceStamp => ({
  readAt,
  etag: `"${commit}"`,
});

/** The pages that hold `addresses`, with the first one. Undefined when one of them names no page, and any page can then have it. */
function pagesHolding(
  addresses: readonly Locator[] | undefined,
  pages: readonly DocumentPage[],
): ReadonlySet<string> | undefined {
  if (!addresses || addresses.length === 0) return undefined;
  const byName = indexAddresses([], pages).pages();
  const wanted = new Set([FIRST_PAGE]);
  for (const { value } of addresses) {
    const path = value.split('#', 1)[0]?.replace(/^\/|\/$/g, '') ?? '';
    const ids = byName.get(normaliseText(path).toLowerCase());
    if (!ids) return undefined;
    for (const id of ids) wanted.add(id);
  }
  return wanted;
}

const pageFile = ({
  file,
  ...page
}: {
  file: GitHubFile;
  id: string;
  text: string;
  url: string;
}): MarkdownFile => ({
  ...page,
  isMdx: file.path.endsWith('.mdx'),
  ...(page.id === 'changelog' && { role: 'changes' }),
});

/** A text at one commit, and whether that is the one the list has. */
interface TextAt {
  commit: string;
  isListed: boolean;
}

type Text = Pick<ParsedDocument, 'convention' | 'partial' | 'sections' | 'stamp'>;
type Read = Exclude<ReadResult, { state: 'read' }> | { state: 'text'; text: Text };

/** The pages of a protocol version. Of another commit than the listed one, that commit says which there were. */
async function readVersion(
  name: string,
  { commit, isListed }: TextAt,
  { addresses, entry, have }: ReadRequest,
  io: SourceIo,
): Promise<Read> {
  if (have && have.etag === commitStamp(commit, '').etag) return { state: 'unchanged' };
  const { pages: known = [] } = entry;
  const pages = isListed ? known : await pagesAt(name, commit, known, io);
  if (!pages) return { state: 'no_such_version' };
  const wanted = pagesHolding(addresses, pages);
  const chosen = wanted ? pages.filter(({ id }) => wanted.has(id)) : pages;
  const files = chosen.map(({ id, path }) => ({ id, file: { repo: MCP_REPO, ref: commit, path } }));
  const answers = await Promise.all(
    files.map(async ({ file, id }) => ({ id, file, answer: await readFile(file, io) })),
  );

  const uniqueId = uniqueIds();
  const sections: ParsedSection[] = [];
  let readAt: string | undefined;
  for (const { answer, file, id } of answers) {
    if (answer.state === 'too_large') return { state: 'unreadable', why: 'too_large' };
    if (answer.state !== 'ok') {
      throw broken(file, `The page ${id} of ${entry.id} is not where MCP's site says it is.`);
    }
    readAt ??= answer.stamp.readAt;
    const { body: text } = answer;
    const isTypes = id === TYPES_PAGE;
    const isOnSite = isListed && (!isTypes || name >= FIRST_WITH_TYPES_PAGE);
    const url = isOnSite ? pageUrl(name, id) : blobUrl(file);
    const page = isTypes
      ? readTypes({ id, text, url, title: 'Schema Reference', hasAnchors: isOnSite }, uniqueId)
      : readMarkdown([pageFile({ id, file, text, url })], 'mcp-site', uniqueId);
    sections.push(...page);
  }
  if (readAt === undefined) throw new Error(`${entry.id} has no pages.`);
  const isOnFirstPage = ({ id }: ParsedSection) =>
    id === FIRST_PAGE || id.startsWith(`${FIRST_PAGE}#`);
  const convention = keywordConvention(sections.filter(isOnFirstPage));
  return {
    state: 'text',
    text: {
      sections,
      partial: chosen.length < pages.length,
      stamp: commitStamp(commit, readAt),
      ...(convention && { convention }),
    },
  };
}

/** An extension or a proposal: one file, and the types of an extension that has them. */
async function readSingle(
  main: GitHubFile,
  { isListed }: TextAt,
  { entry, have }: ReadRequest,
  io: SourceIo,
): Promise<Read> {
  const { ref: commit, repo } = main;
  const isProposal = repo === MCP_REPO;
  const typesPath = entry.pages?.find(({ id }) => id === TYPES_PAGE)?.path;
  const types = typesPath === undefined ? undefined : { repo, ref: commit, path: typesPath };
  if (types && have?.etag === commitStamp(commit, '').etag) return { state: 'unchanged' };
  const [answer, second] = await Promise.all([
    readFile(main, io, types ? undefined : have),
    types && readFile(types, io),
  ]);
  if (answer.state === 'unchanged') return { state: 'unchanged' };
  if (answer.state === 'too_large' || second?.state === 'too_large') {
    return { state: 'unreadable', why: 'too_large' };
  }
  if (answer.state === 'status') {
    return isListed ? { state: 'unreadable', why: 'broken_link' } : { state: 'no_such_version' };
  }
  // The types were added to some repositories later than the text.
  if (types && second?.state === 'status' && isListed) {
    throw broken(types, `The types of ${entry.id} are not where they were listed.`);
  }

  const uniqueId = uniqueIds();
  const ref = isListed ? 'main' : commit;
  const sections = readMarkdown(
    [
      {
        text: answer.body,
        isMdx: main.path.endsWith('.mdx'),
        url: isListed ? entry.url : blobUrl(main),
      },
    ],
    isProposal ? 'mcp-site' : 'github',
    uniqueId,
  );
  if (types && second?.state === 'ok') {
    const url = blobUrl({ ...types, ref });
    const { body: text } = second;
    const page = { id: TYPES_PAGE, text, url, title: 'schema.ts', hasAnchors: false };
    sections.push(...readTypes(page, uniqueId));
  }
  const { stamp } = answer;
  return {
    state: 'text',
    text: {
      sections,
      partial: false,
      stamp: types ? commitStamp(commit, stamp.readAt) : stamp,
      ...documentNotices(sections),
    },
  };
}

async function read(request: ReadRequest, io: SourceIo): Promise<ReadResult> {
  const { entry, version } = request;
  const listed = fileAt(entry.textUrl ?? '');
  if (!listed) return { state: 'unreadable', why: 'no_text' };
  const commit = version?.version.toLowerCase() ?? listed.ref;
  if (!isCommit(commit)) return { state: 'no_such_version' };
  const at = { commit, isListed: commit === listed.ref };
  const name = protocolVersion(entry.id);
  const result =
    name === undefined
      ? await readSingle({ ...listed, ref: commit }, at, request, io)
      : await readVersion(name, at, request, io);
  if (result.state !== 'text') return result;
  const licence = LICENCES.get(listed.repo);
  return {
    state: 'read',
    document: {
      entryId: entry.id,
      version: commit,
      isLatest: version?.isLatest ?? true,
      ...result.text,
      ...(licence !== undefined && { licence: { name: licence, url: licenceOf(listed.repo) } }),
    },
  };
}

/** Where an entry's changes are recorded: its file, or the folder of a protocol version, which its page of types is in. */
function history(entry: CatalogEntry): { file: GitHubFile; folder?: string } {
  const file = fileAt(entry.textUrl ?? '');
  if (!file) throw new Error(`${entry.id} has no file.`);
  const isVersion = protocolVersion(entry.id) !== undefined;
  return { file, ...(isVersion && { folder: file.path.replace(/\/[^/]*$/, '') }) };
}

async function versions(entry: CatalogEntry, io: SourceIo): Promise<DocumentVersion[]> {
  const { file, folder } = history(entry);
  return await commitsOf(file, io, { ...(folder !== undefined && { folder }) });
}

async function versionAt(
  entry: CatalogEntry,
  date: string,
  io: SourceIo,
): Promise<DocumentVersion | undefined> {
  const { file, folder } = history(entry);
  const [version] = await commitsOf(file, io, {
    until: date,
    ...(folder !== undefined && { folder }),
  });
  return version;
}

const asPrinted = ({ kind, marker, text }: Block) => {
  if (marker !== undefined) return `${marker} ${text}`;
  return kind === 'list_item' ? `- ${text}` : text;
};

/** One change for each section of a version's changelog. The version stands before its heading, since every changelog has the same headings. */
function changesIn(version: string, sections: readonly ParsedSection[]): StatedChange[] {
  const [page, ...rest] = sections;
  const changes: { change: StatedChange; ids: Set<string> }[] = [];
  for (const { blocks, heading, id, parent, url } of rest) {
    const text = blocks.map(asPrinted);
    const last = changes.at(-1);
    if (last && parent !== undefined && last.ids.has(parent)) {
      last.ids.add(id);
      last.change.text = [last.change.text, heading, ...text].filter(Boolean).join('\n\n');
    } else if (parent === page?.id) {
      const change = { title: `${version}: ${heading}`, url, text: text.join('\n\n') };
      changes.push({ change, ids: new Set([id]) });
    }
  }
  return changes.map(({ change }) => change);
}

/** From the changelog of every version after the older one, up to the newer one, oldest first. */
async function statedChanges(
  older: ParsedDocument,
  newer: ParsedDocument,
  io: SourceIo,
): Promise<{ changes: StatedChange[]; more?: string }> {
  const [from, to] = [protocolVersion(older.entryId), protocolVersion(newer.entryId)];
  // `draft` sorts after every date.
  if (from === undefined || to === undefined || from >= to) return { changes: [] };
  const { version: commit } = newer;
  const versionsThen = (await siteVersions(commit, io)) ?? [];
  const logs = versionsThen
    .filter(({ name }) => name > from && name <= to)
    .toSorted((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap(({ name, pages }: SiteVersion) => {
      const page = pages.find(({ id }) => id === 'changelog');
      return page ? [{ name, file: { repo: MCP_REPO, ref: commit, path: page.path } }] : [];
    });
  const read = await Promise.all(
    logs.map(async ({ file, name }) => {
      const { text } = await requireFile(file, io);
      const url = newer.isLatest ? pageUrl(name, 'changelog') : blobUrl(file);
      const page = { id: 'changelog', isMdx: true, text, url };
      const links = linkedBlocks(page).filter(({ heading }) => heading === 'Full changelog');
      return {
        changes: changesIn(name, readMarkdown([page], 'mcp-site')),
        more: links.flatMap((block) => block.links)[0]?.href,
      };
    }),
  );
  const more = read.at(-1)?.more;
  return {
    changes: read.flatMap(({ changes }) => changes),
    ...(more !== undefined && { more }),
  };
}

/** The Model Context Protocol. The publisher corrects every version in place, so a version of an entry is a commit. */
export const mcpAdapter: SourceAdapter = {
  parserVersion: 1,
  lists: [
    {
      id: 'mcp',
      bodies: ['mcp'],
      ids: /^(?:MCP(?:-(?:\d{4}-\d\d-\d\d|draft))?|SEP-\d+)$/i,
      refreshHours: 24,
    },
    {
      id: 'mcp-extensions',
      bodies: ['mcp'],
      ids: /^MCP-(?!(?:\d{4}-\d\d-\d\d|draft)$)[\w-]+$/i,
      refreshHours: 24,
    },
  ],
  loadList(id, have, io) {
    if (id === 'mcp') return loadSite(have, io);
    if (id === 'mcp-extensions') return loadExtensions(io);
    return Promise.reject(new Error(`The MCP source has no list "${id}".`));
  },
  versions,
  versionAt,
  read,
  statedChanges,
};
