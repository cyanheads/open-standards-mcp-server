import { describe, expect, it } from 'vitest';
import {
  type AnchorStyle,
  anchorsOf,
  githubSlug,
} from '../../../../../src/services/sources/shared/markdown/anchors.js';

/** The anchors of a page's headings, given in order. */
const anchors = (style: AnchorStyle, ...headings: string[]) => {
  const anchorOf = anchorsOf(style);
  return headings.map((heading) => anchorOf(heading));
};

describe('anchors of modelcontextprotocol.io', () => {
  // The ids of the pages as the site serves them.
  it.each([
    ['Tool Names', 'tool-names'],
    ['https://', 'https//'],
    ['_meta', '_meta'],
    ['$ref Resolution', '$ref-resolution'],
    ['Default dialect (2020-12):', 'default-dialect-2020-12-'],
    ['Tool with default 2020-12 schema:', 'tool-with-default-2020-12-schema'],
    ['HTTP+SSE Transport (2024-11-05)', 'http+sse-transport-2024-11-05'],
    ['Security and Trust & Safety', 'security-and-trust-&-safety'],
    ['Local clients as Public OAuth 2.1 Clients', 'local-clients-as-public-oauth-2-1-clients'],
    ["What's Disallowed", 'what’s-disallowed'],
    [
      'Why remove sessions rather than just default them off?',
      'why-remove-sessions-rather-than-just-default-them-off',
    ],
    [
      'Splitting Reads (tasks/get) and Writes (tasks/update)',
      'splitting-reads-tasks/get-and-writes-tasks/update',
    ],
    [
      'Allow server to list & call clients’ tools (client/server → p2p)',
      'allow-server-to-list-&-call-clients’-tools-client/server-→-p2p',
    ],
  ])('makes %j into %j', (heading, anchor) => {
    expect(anchors('mcp-site', heading)).toEqual([anchor]);
  });

  it('sets quotes, dashes, and an ellipsis as the site does', () => {
    expect(
      anchors('mcp-site', `The "Late" ('old') Case`, "Clients' -- or", 'And --- so', 'Wait...'),
    ).toEqual(['the-“late”-‘old’-case', 'clients’-—-or', 'and-—-so', 'wait…']);
  });

  it('leaves out emoji with the characters that join and colour them', () => {
    expect(anchors('mcp-site', 'Support ✅ now', '⚠️ Risks 👩‍💻')).toEqual([
      'support--now',
      '-risks-',
    ]);
  });

  it('counts the uses of a slug from the second one on', () => {
    // 2025-03-26 `basic/authorization` has its headings twice, in two letter cases.
    expect(anchors('mcp-site', 'Overview', 'Roles', 'overview', 'Overview')).toEqual([
      'overview',
      'roles',
      'overview-2',
      'overview-3',
    ]);
  });

  it('takes a heading with half a character', () => {
    expect(anchors('mcp-site', 'Broken \uD83D')).toEqual(['broken-\uFFFD']);
  });
});

describe('anchors of github.com', () => {
  // The anchors in the pages as GitHub renders them.
  it.each([
    ['CloudEvents - Version 1.0.2', 'cloudevents---version-102'],
    ['3.2.3.1 Property Names', '3231-property-names'],
    ['Content Requirements:', 'content-requirements'],
    ['App Capabilities in ui/initialize', 'app-capabilities-in-uiinitialize'],
    ['Requests (View → Host)', 'requests-view--host'],
    ['Client<>Server Capability Negotiation', 'clientserver-capability-negotiation'],
    ['1. Connection & Discovery', '1-connection--discovery'],
    ['Example (POSIX platforms)', 'example-posix-platforms'],
  ])('makes %j into %j', (heading, anchor) => {
    expect(githubSlug(heading)).toBe(anchor);
  });

  it('keeps letters and marks of every script, and underscores', () => {
    expect(githubSlug(' Introduction/简介 of _meta ')).toBe('introduction简介-of-_meta');
    expect(githubSlug('Re\u0301sume\u0301 हिन्दी')).toBe('re\u0301sume\u0301-हिन्दी');
  });

  it('counts the uses of a slug from 1 at the second one', () => {
    // OCI Runtime `config-linux.md` goes on to `example-21`.
    expect(anchors('github', 'Example', 'Mounts', 'EXAMPLE', 'Example')).toEqual([
      'example',
      'mounts',
      'example-1',
      'example-2',
    ]);
  });

  it('skips a slug that another heading has', () => {
    expect(anchors('github', 'Example', 'Example 1', 'Example', 'Example')).toEqual([
      'example',
      'example-1',
      'example-2',
      'example-3',
    ]);
    expect(anchors('github', 'Example', 'Example', 'Example 1')).toEqual([
      'example',
      'example-1',
      'example-1-1',
    ]);
  });
});

it('starts every page anew', () => {
  for (const style of ['github', 'mcp-site'] as const) {
    expect([...anchors(style, 'Overview'), ...anchors(style, 'Overview')]).toEqual([
      'overview',
      'overview',
    ]);
  }
});
