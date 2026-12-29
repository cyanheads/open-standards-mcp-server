/**
 * @fileoverview Specifications that are Markdown files in a GitHub repository: their releases, a document read from its main file and the files that it links, and the versions of a draft.
 * @module src/services/sources/shared/github-documents
 */

import { createHash } from 'node:crypto';
import { z } from '@cyanheads/mcp-ts-core';
import { indexAddresses } from '../../../domain/address.js';
import type {
  Block,
  CatalogEntry,
  DocumentPage,
  DocumentVersion,
  Locator,
  ParsedDocument,
  SourceStamp,
} from '../../../domain/model.js';
import { normaliseText } from '../../../domain/text.js';
import type { ReadRequest, ReadResult, SourceIo } from '../source-adapter.js';
import { broken } from './broken.js';
import { documentNotices } from './document-notices.js';
import {
  blobUrl,
  commitsOf,
  fileAt,
  type GitHubFile,
  isCommit,
  rawUrl,
  readFile,
  versionOn,
} from './github.js';
import { linkedBlocks, markdownIds, readMarkdown } from './markdown-reader.js';
import { sectionRole } from './section-roles.js';

const Releases = z.array(
  z.object({
    body: z.string().nullable(),
    prerelease: z.boolean(),
    /** Null while a release is being prepared. */
    published_at: z.iso.datetime().nullable(),
    tag_name: z.string(),
  }),
);

/** A release that is out and not marked as a pre-release. Its tag can still say that it is one. */
export interface Release {
  /** Markdown, without e-mail addresses. */
  notes: string;
  /** `YYYY-MM-DD`. */
  published: string;
  tag: string;
}

/** ` <jane@example.org>` behind the name of someone who took part in a release. */
const ADDRESS = / ?<[^<>@\s]+@[^<>@\s]+>/g;

/** One page of a repository's releases, with its read stamp and the raw record count before filtering pre-releases. */
export interface ReleasesPage {
  /** Number of items GitHub returned before filtering; `< 100` means this is the last page. */
  rawCount: number;
  releases: Release[];
  stamp: SourceStamp;
}

/** One page of the releases of a repository, newest first. One API request. */
export async function readReleases(repo: string, io: SourceIo, page = 1): Promise<ReleasesPage> {
  const url = `https://api.github.com/repos/${repo}/releases?per_page=100${page > 1 ? `&page=${page}` : ''}`;
  const { body, stamp } = await io.http.json({ url }, io);
  const parsed = Releases.safeParse(body);
  if (!parsed.success) {
    throw broken(url, `GitHub's list of the releases of ${repo} can't be read.`, parsed.error);
  }
  const releases = parsed.data.flatMap((release) => {
    const { body: notes, prerelease, published_at: published, tag_name: tag } = release;
    if (prerelease || published === null) return [];
    return [{ tag, published: published.slice(0, 10), notes: (notes ?? '').replace(ADDRESS, '') }];
  });
  return { releases, stamp, rawCount: parsed.data.length };
}

/** The releases of a repository, newest first. One API request. */
export async function releasesOf(repo: string, io: SourceIo): Promise<Release[]> {
  return (await readReleases(repo, io)).releases;
}

/**
 * A stamp for a list that is made of several answers. GitHub has a validator for each and counts a conditional request like any other, so all are read, and what they said is compared with this.
 *
 * @param made What the list is made from, in a fixed order.
 */
export function listStamp(made: unknown, readAt: string): SourceStamp {
  const digest = createHash('sha256').update(JSON.stringify(made)).digest('hex');
  return { readAt, etag: `"${digest}"` };
}

/**
 * A stamp for a text that is made of several files. Each has a validator of its own, so the commit stands for all of them, written as GitHub writes a commit's `ETag`.
 */
export const commitStamp = (commit: string, readAt: string): SourceStamp => ({
  readAt,
  etag: `"${commit}"`,
});

/** Whether a text is of this commit, so that no file of it has to be read. */
export const isOfCommit = (have: SourceStamp | undefined, commit: string): boolean =>
  have?.etag === commitStamp(commit, '').etag;

/** A further file of a document. */
export interface LinkedPage extends DocumentPage {
  /** Set for one that no file links, so that some releases don't have it. */
  isOptional?: boolean;
}

/** With its final slash, and empty at the top of the repository. */
const folderOf = ({ path }: GitHubFile) => path.replace(/[^/]*$/, '');

/** The files that a document's main file links in its own folder, those of its table of contents first. */
export function linkedPages(text: string, main: GitHubFile): LinkedPage[] {
  const blocks = linkedBlocks({ text, isMdx: false, url: rawUrl(main) });
  const { contents = [], others = [] } = Object.groupBy(blocks, ({ heading = '' }) =>
    sectionRole(heading) === 'toc' ? 'contents' : 'others',
  );
  const folder = folderOf(main);
  const ids = new Set(
    [...contents, ...others]
      .flatMap(({ links }) => links)
      .flatMap(({ href }) => /^(?:\.\/)?([\w.-]+)\.md(?:#.*)?$/.exec(href)?.[1] ?? []),
  );
  return [...ids]
    .map((id) => ({ id, path: `${folder}${id}.md` }))
    .filter(({ path }) => path !== main.path);
}

/** The pages of a document that hold `addresses`. Undefined when there are none to look for, or when one of them names no page, and any page can then have it. */
export function pagesHolding(
  addresses: readonly Locator[] | undefined,
  pages: readonly DocumentPage[],
): ReadonlySet<string> | undefined {
  if (!addresses || addresses.length === 0) return undefined;
  const byName = indexAddresses([], pages).pages();
  const wanted = new Set<string>();
  for (const { value } of addresses) {
    const path = value.split('#', 1)[0]?.replace(/^\/|\/$/g, '') ?? '';
    const ids = byName.get(normaliseText(path).toLowerCase());
    if (!ids) return undefined;
    for (const id of ids) wanted.add(id);
  }
  return wanted;
}

type Text = Pick<ParsedDocument, 'convention' | 'partial' | 'sections' | 'stamp'>;

/** Finds a document's further files in the text of its main file. */
type PageFinder = (text: string, main: GitHubFile) => LinkedPage[];

/**
 * Reads a document's main file, and those of its further pages that are wanted.
 *
 * @param shownAt What the links lead to: a tag, a commit, or `main`.
 */
async function readFiles(
  { main, pagesIn, shownAt }: { main: GitHubFile; pagesIn?: PageFinder; shownAt: string },
  { addresses, entry, have }: ReadRequest,
  io: SourceIo,
): Promise<{ state: 'text'; text: Text } | { state: 'missing' | 'too_large' | 'unchanged' }> {
  if (pagesIn && isOfCommit(have, main.ref)) return { state: 'unchanged' };
  const top = await readFile(main, io, pagesIn ? undefined : have);
  if (top.state === 'status') return { state: 'missing' };
  if (top.state !== 'ok') return { state: top.state };

  const pages = pagesIn?.(top.body, main) ?? [];
  if (pagesIn && pages.every(({ isOptional }) => isOptional)) {
    throw broken(rawUrl(main), `The main file of ${entry.id} links none of its other files.`);
  }
  const wanted = pagesHolding(addresses, pages);
  const chosen = wanted ? pages.filter(({ id }) => wanted.has(id)) : pages;
  const answers = await Promise.all(
    chosen.map(async (page) => {
      const file = { ...main, path: page.path };
      return { file, page, answer: await readFile(file, io) };
    }),
  );

  const uniqueId = markdownIds();
  const parse = (file: GitHubFile, text: string, id?: string) => {
    const url = blobUrl({ ...file, ref: shownAt });
    return readMarkdown([{ text, url, isMdx: false, ...(id && { id }) }], 'github', uniqueId);
  };
  const sections = parse(main, top.body);
  for (const { answer, file, page } of answers) {
    if (answer.state === 'too_large') return { state: 'too_large' };
    if (answer.state === 'status' && page.isOptional) continue;
    if (answer.state !== 'ok') {
      throw broken(rawUrl(file), `The page ${page.id} of ${entry.id} is not where it is linked.`);
    }
    sections.push(...parse(file, answer.body, page.id));
  }
  return {
    state: 'text',
    text: {
      sections,
      partial: chosen.length < pages.length,
      stamp: pagesIn ? commitStamp(main.ref, top.stamp.readAt) : top.stamp,
      // The keyword convention is in OCI's main files, and word for word the same on every page of CloudEvents' extensions.
      ...documentNotices(sections),
    },
  };
}

/**
 * Reads an entry whose `textUrl` is its main file, at a tag when it has a `version` and at a commit of `main` when it has none.
 *
 * @param pagesIn The document's further files. Left out for a document of one file.
 */
export async function readRepositoryDocument(
  request: ReadRequest,
  io: SourceIo,
  pagesIn?: PageFinder,
): Promise<ReadResult> {
  const { entry, have, version } = request;
  const listed = fileAt(entry.textUrl ?? '');
  if (!listed) return { state: 'unreadable', why: 'no_text' };
  const { version: release } = entry;
  const listedVersion = release ?? listed.ref;
  const name = version?.version.toLowerCase() ?? listedVersion;
  const isListed = name === listedVersion;
  if (!isListed && (release !== undefined || !isCommit(name))) return { state: 'no_such_version' };
  // A tag is fixed.
  if (have && release !== undefined) return { state: 'unchanged' };

  const main = isListed ? listed : { ...listed, ref: name };
  const shownAt = isListed && release === undefined ? 'main' : main.ref;
  const files = { main, shownAt, ...(pagesIn && { pagesIn }) };
  const result = await readFiles(files, request, io);
  switch (result.state) {
    case 'text':
      return {
        state: 'read',
        document: {
          entryId: entry.id,
          version: name,
          isLatest: version?.isLatest ?? true,
          ...result.text,
        },
      };
    case 'missing':
      return isListed ? { state: 'unreadable', why: 'broken_link' } : { state: 'no_such_version' };
    case 'too_large':
      return { state: 'unreadable', why: 'too_large' };
    case 'unchanged':
      return { state: 'unchanged' };
    default:
      return result satisfies never;
  }
}

/**
 * The versions of an entry, newest first: the release itself, or the last commits to a draft. One API request for a draft.
 *
 * @param hasPages The document is several files. A commit to any file in the folder of the main one is then a version of it, and at the top of a repository that is every commit.
 * @param until `YYYY-MM-DD`: only the version in force at the end of that day.
 */
export async function repositoryVersions(
  entry: CatalogEntry,
  io: SourceIo,
  { hasPages, until }: { hasPages: boolean; until?: string },
): Promise<DocumentVersion[]> {
  const { id, published, textUrl, url, version } = entry;
  if (version === undefined) {
    const file = fileAt(textUrl ?? '');
    if (!file) throw new Error(`${id} has no file.`);
    const folder = hasPages ? folderOf(file).replace(/\/$/, '') : undefined;
    if (until === undefined) return await commitsOf(file, io, { folder });
    const found = await versionOn(entry, until, io, folder);
    return found ? [found] : [];
  }
  if (until !== undefined && (published === undefined || published > until)) return [];
  return [
    {
      version,
      url,
      isLatest: true,
      ...(published !== undefined && { published }),
      ...(textUrl !== undefined && { textUrl }),
    },
  ];
}

const asPrinted = ({ kind, marker, text }: Block) => {
  if (marker !== undefined) return `${marker} ${text}`;
  return kind === 'list_item' ? `- ${text}` : text;
};

/** The blocks of release notes or a changelog as plain text, with the marks of their lists. */
export const printedText = (blocks: readonly Block[]): string => blocks.map(asPrinted).join('\n\n');
