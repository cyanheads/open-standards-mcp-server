/**
 * @fileoverview The repositories of the Model Context Protocol as GitHub answers for them: the commit of `main`, the files of the site, and the extensions. The texts are the excerpts in `tests/fixtures/mcp/`.
 * @module tests/helpers/mcp-repository
 */

import type { FakePage } from './fake-hosts.js';
import { fixtureText } from './fixtures.js';

const ORGANISATION = 'modelcontextprotocol/';
export const MCP = `${ORGANISATION}modelcontextprotocol`;
/** The commit all excerpts of the main repository were read at. */
export const MAIN = 'fb2bcf7ed6be7c262d60b4323690b08d08b8c1ad';

const API = 'https://api.github.com/repos/';

export const raw = (path: string, ref = MAIN, repo = MCP): string =>
  `https://raw.githubusercontent.com/${repo}/${ref}/${path}`;
export const head = (repo = MCP): string => `${API}${repo}/commits/main`;
export const tree = (repo: string, ref = 'main'): string =>
  `${API}${repo}/git/trees/${ref}?recursive=1`;
/** GitHub's list of commits to a path, with the rest of the query as it is sent. */
export const commits = (path: string, rest: string, repo = MCP): string =>
  `${API}${repo}/commits?path=${encodeURIComponent(path)}&${rest}`;

export const markdown = (body: string): FakePage => ({
  body,
  contentType: 'text/plain; charset=utf-8',
});
export const json = (body: string): FakePage => ({
  body,
  contentType: 'application/json; charset=utf-8',
});
export const excerpt = (path: string): FakePage => markdown(fixtureText(`mcp/${path}`));

/** The answer for the commit of `main`, with the validators it had. */
export const headAnswer: FakePage = {
  body: MAIN,
  contentType: 'application/vnd.github.sha; charset=utf-8',
  etag: `"${MAIN}"`,
  lastModified: 'Tue, 22 Dec 2026 03:10:08 GMT',
};

export const NAVIGATION = raw('docs/docs.json');
export const PROPOSALS = raw('docs/seps/index.mdx');
export const OVERVIEW = raw('docs/extensions/overview.mdx', 'main');

/** What the list `mcp` is read from. */
export const site = (): Record<string, FakePage> => ({
  [head()]: headAnswer,
  [NAVIGATION]: excerpt('lists/docs.json'),
  [PROPOSALS]: excerpt('lists/seps-index.mdx'),
});

/** The repositories that the overview names, in its order, with the commit of each. */
export const EXTENSIONS = {
  'ext-auth': '7b5b697afaf985f029c25b70147c9689d75e0ab6',
  'ext-apps': '28501ce9f6db6f3adf170915ebdbb2dac6915da3',
  'ext-tasks': '09781e83a0ff0367b7df591ceb21ad9562d0e229',
  'ext-skills': '1556add740cef9fb4322ee084f6ecaa4574fdece',
  'ext-server-card': '28db12c9b4a379489d46e49bf1bd4a991f05c9b7',
  'ext-events': '537c03d0815f422ce2b347651185164d53abbd32',
} as const;
export type ExtensionRepository = keyof typeof EXTENSIONS;

/** The address of a file at the commit that the list of its repository's files was read at. */
export const extensionFile = (repo: ExtensionRepository, path: string): string =>
  raw(path, EXTENSIONS[repo], ORGANISATION + repo);
export const extensionTree = (repo: ExtensionRepository): string => tree(ORGANISATION + repo);
export const DPOP = extensionFile('ext-auth', 'specification/experimental/dpop.mdx');
export const WORKLOAD = extensionFile(
  'ext-auth',
  'specification/experimental/workload-identity-federation.mdx',
);

/** What the list `mcp-extensions` is read from. */
export const extensions = (): Record<string, FakePage> => ({
  [OVERVIEW]: excerpt('lists/extensions-overview.mdx'),
  ...Object.fromEntries(
    (Object.keys(EXTENSIONS) as ExtensionRepository[]).map((repo) => [
      extensionTree(repo),
      json(fixtureText(`mcp/lists/${repo}-tree.json`)),
    ]),
  ),
  [DPOP]: excerpt('extensions/dpop.mdx'),
  [WORKLOAD]: excerpt('extensions/workload-identity-federation.mdx'),
});
