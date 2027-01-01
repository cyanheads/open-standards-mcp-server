/**
 * @fileoverview Files, commits, and addresses of specifications kept in GitHub repositories. Text comes from the raw host at a commit or tag, and the API, which allows 60 requests an hour without a token, only says which commit and which files there are.
 * @module src/services/sources/shared/github
 */

import { z } from '@cyanheads/mcp-ts-core';
import type { CatalogEntry, DocumentVersion, SourceStamp } from '../../../domain/model.js';
import type { HttpResult, SourceIo } from '../source-adapter.js';
import { broken } from './broken.js';

const API = 'https://api.github.com/repos';
/** No specification comes near it. */
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
const VERSIONS = 100;

/** A file at one state of a repository. */
export interface GitHubFile {
  path: string;
  /** A commit, tag, or branch. */
  ref: string;
  /** `owner/name`. */
  repo: string;
}

export const isCommit = (ref: string): boolean => /^[0-9a-f]{40}$/.test(ref);

/** Where the text of a file is read. */
export const rawUrl = ({ path, ref, repo }: GitHubFile): string =>
  `https://raw.githubusercontent.com/${repo}/${encodeURI(ref)}/${encodeURI(path)}`;

/** The page on which a person reads a file. */
export const blobUrl = ({ path, ref, repo }: GitHubFile): string =>
  `https://github.com/${repo}/blob/${encodeURI(ref)}/${encodeURI(path)}`;

/** The file that `rawUrl()` made an address of. A ref with a slash in it can't be told from the path, and none of these repositories has one. */
export function fileAt(url: string): GitHubFile | undefined {
  const [, repo, ref, path] =
    /^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/([^/]+)\/(.+)$/.exec(url) ?? [];
  if (repo === undefined || ref === undefined || path === undefined) return undefined;
  return { repo, ref: decodeURI(ref), path: decodeURI(path) };
}

/** The text of a file. `status` is 404 when it isn't there at that ref, and `too_large` stands for more than 2 MB. */
export const readFile = (
  file: GitHubFile,
  io: SourceIo,
  have?: SourceStamp,
): Promise<
  HttpResult<string, { url: string; expect: [404]; have: SourceStamp; maxBytes: number }>
> => io.http.text({ url: rawUrl(file), expect: [404], maxBytes: MAX_FILE_BYTES, have }, io);

/** The text of a file that has to be there. */
export async function requireFile(
  file: GitHubFile,
  io: SourceIo,
): Promise<{ stamp: SourceStamp; text: string }> {
  const answer = await io.http.text({ url: rawUrl(file) }, io);
  return { text: answer.body, stamp: answer.stamp };
}

/** A branch. */
interface Branch {
  /** Absent: `main`. */
  ref?: string;
  repo: string;
}

interface Head {
  commit: string;
  stamp: SourceStamp;
}

/** The commit a branch is at. Without the stamp of an earlier answer there is nothing it can be unchanged from. One API request. */
export function headCommit(branch: Branch, have: undefined, io: SourceIo): Promise<Head>;
export function headCommit(
  branch: Branch,
  have: SourceStamp | undefined,
  io: SourceIo,
): Promise<Head | { state: 'unchanged'; stamp: SourceStamp }>;
export async function headCommit(
  { ref = 'main', repo }: Branch,
  have: SourceStamp | undefined,
  io: SourceIo,
): Promise<Head | { state: 'unchanged'; stamp: SourceStamp }> {
  const url = `${API}/${repo}/commits/${ref}`;
  const answer = await io.http.text({ url, accept: 'application/vnd.github.sha', have }, io);
  if (answer.state === 'unchanged') return answer;
  const commit = answer.body.trim();
  if (!isCommit(commit)) throw broken(url, `GitHub gave no commit for ${repo}.`);
  return { commit, stamp: answer.stamp };
}

const Tree = z.object({
  sha: z.string().regex(/^[0-9a-f]{40}$/),
  tree: z.array(z.object({ path: z.string(), type: z.string() })),
  truncated: z.boolean(),
});

const treeUrl = ({ ref, repo }: Omit<GitHubFile, 'path'>) =>
  `${API}/${repo}/git/trees/${encodeURI(ref)}?recursive=1`;

function filesIn(body: unknown, url: string, repo: string): { commit: string; paths: string[] } {
  const parsed = Tree.safeParse(body);
  if (!parsed.success) {
    throw broken(url, `GitHub's list of the files in ${repo} can't be read.`, parsed.error);
  }
  const { sha: commit, tree, truncated } = parsed.data;
  if (truncated) throw broken(url, `GitHub's list of the files in ${repo} is not whole.`);
  return { commit, paths: tree.filter(({ type }) => type === 'blob').map(({ path }) => path) };
}

/** The paths of every file in a repository at `ref` (default `main`), and the tree sha. One API request. */
export async function repositoryFiles(
  { ref = 'main', repo }: { ref?: string; repo: string },
  io: SourceIo,
): Promise<{ commit: string; paths: string[] }> {
  const url = treeUrl({ repo, ref });
  const { body } = await io.http.json({ url }, io);
  return filesIn(body, url, repo);
}

/** The paths of every file in a repository at a commit. Undefined when it has no such commit. One API request. */
export async function filesAtCommit(
  { commit, repo }: { commit: string; repo: string },
  io: SourceIo,
): Promise<string[] | undefined> {
  const url = treeUrl({ repo, ref: commit });
  const answer = await io.http.json({ url, expect: [404, 422] }, io);
  return answer.state === 'status' ? undefined : filesIn(answer.body, url, repo).paths;
}

const Commits = z.array(
  z.object({
    sha: z.string().regex(/^[0-9a-f]{40}$/),
    commit: z.object({ committer: z.object({ date: z.iso.datetime() }) }),
  }),
);

/**
 * The commits on `main` that changed a file, newest first, 100 at most. One API request.
 *
 * @param folder Take the commits that changed anything in it, not only the file.
 * @param until `YYYY-MM-DD`: only the last commit up to the end of that day.
 */
export async function commitsOf(
  { path, repo }: Omit<GitHubFile, 'ref'>,
  io: SourceIo,
  { folder = path, until }: { folder?: string | undefined; until?: string } = {},
): Promise<DocumentVersion[]> {
  const query = new URLSearchParams({
    path: folder,
    per_page: String(until === undefined ? VERSIONS : 1),
    ...(until !== undefined && { until: `${until}T23:59:59Z` }),
  });
  const url = `${API}/${repo}/commits?${query}`;
  const { body } = await io.http.json({ url }, io);
  const parsed = Commits.safeParse(body);
  if (!parsed.success) {
    throw broken(url, `GitHub's list of commits to ${folder} can't be read.`, parsed.error);
  }
  return parsed.data.map(({ commit, sha }, i) => {
    const file = { repo, ref: sha, path };
    return {
      version: sha,
      published: commit.committer.date.slice(0, 10),
      isLatest: until === undefined && i === 0,
      url: blobUrl(file),
      textUrl: rawUrl(file),
    };
  });
}

/**
 * The version of an entry in force at the end of a day, `YYYY-MM-DD`: the last commit to its file, or to anything in `folder`. One API request. Undefined before the first commit.
 *
 * Of a day that isn't over, it is the text as the list has it, by the commit that text is stored under, and nothing is asked. Its last commit has the same words, which would be read again and stored over it with links to that commit.
 */
export async function versionOn(
  { id, published, textUrl = '', url }: CatalogEntry,
  date: string,
  io: SourceIo,
  folder?: string,
): Promise<DocumentVersion | undefined> {
  const file = fileAt(textUrl);
  if (!file) throw new Error(`${id} has no file.`);
  if (date >= new Date().toISOString().slice(0, 10)) {
    const { ref: version } = file;
    return { version, isLatest: true, url, textUrl, ...(published !== undefined && { published }) };
  }
  const [last] = await commitsOf(file, io, { folder, until: date });
  return last;
}
