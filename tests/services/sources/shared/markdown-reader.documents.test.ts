import { describe, expect, it } from 'vitest';
import type { Block, ParsedSection } from '../../../../src/domain/model.js';
import type { AnchorStyle } from '../../../../src/services/sources/shared/markdown/anchors.js';
import {
  type MarkdownFile,
  readMarkdown,
} from '../../../../src/services/sources/shared/markdown-reader.js';
import { fixtureText } from '../../../helpers/fixtures.js';
import { markdownWords, sectionWords } from '../../../helpers/markdown-words.js';

const URL = 'https://example.org/page';

/** A file of `tests/fixtures/markdown/` as its publisher shows it: `.md` files, extensions, and OCI's and CloudEvents' are read on GitHub. */
function read(
  name: string,
  { style = 'mcp-site', ...file }: Partial<MarkdownFile> & { style?: AnchorStyle } = {},
): ParsedSection[] {
  const text = fixtureText(`markdown/${name}`);
  return readMarkdown([{ text, isMdx: name.endsWith('.mdx'), url: URL, ...file }], style);
}

const github = (name: string, id?: string) =>
  read(name, { style: 'github', ...(id !== undefined && { id }) });

const named = (sections: readonly ParsedSection[], heading: string): ParsedSection => {
  const found = sections.filter((section) => section.heading === heading);
  if (found.length !== 1) throw new Error(`${found.length} sections are headed "${heading}".`);
  return found[0] as ParsedSection;
};

const blocksOf = (sections: readonly ParsedSection[], heading: string): Block[] =>
  named(sections, heading).blocks;

/** Level, number, heading, and the ids of a section and its parent. */
const outline = (sections: readonly ParsedSection[]) =>
  sections.map(({ heading, id, level, number, parent }) => [level, number, heading, id, parent]);

/** How far in, the number of an item, the kind, and the first words. */
const shapes = (blocks: readonly Block[], words = 3) =>
  blocks.map(({ depth = 0, kind, marker, text }) => [
    depth,
    marker,
    kind,
    text.split(/\s+/, words).join(' '),
  ]);

describe('a page of modelcontextprotocol.io', () => {
  const basic = read('mcp-basic.mdx', { id: 'basic' });

  it('has a section for each heading, numbered as the site counts them', () => {
    expect(outline(basic)).toEqual([
      [1, undefined, 'Overview', 'basic', undefined],
      [2, '1', 'Messages', 'basic#messages', 'basic'],
      [3, '1.1', 'Responses', 'basic#responses', 'basic#messages'],
      [4, '1.1.1', 'Result Responses', 'basic#result-responses', 'basic#responses'],
      [5, '1.1.1.1', 'ResultType', 'basic#resulttype', 'basic#result-responses'],
      [4, '1.1.2', 'Error Responses', 'basic#error-responses', 'basic#responses'],
      [2, '2', 'JSON Schema Usage', 'basic#json-schema-usage', 'basic'],
      [3, '2.1', 'Example Usage', 'basic#example-usage', 'basic#json-schema-usage'],
      [
        4,
        '2.1.1',
        'Default dialect (2020-12):',
        'basic#default-dialect-2020-12-',
        'basic#example-usage',
      ],
      [
        4,
        '2.1.2',
        'Explicit dialect (draft-07):',
        'basic#explicit-dialect-draft-07-',
        'basic#example-usage',
      ],
      [
        3,
        '2.2',
        'Implementation Requirements',
        'basic#implementation-requirements',
        'basic#json-schema-usage',
      ],
      [3, '2.3', 'Schema Validation', 'basic#schema-validation', 'basic#json-schema-usage'],
      [3, '2.4', '$ref Resolution', 'basic#$ref-resolution', 'basic#json-schema-usage'],
    ]);
  });

  it('links to the anchors of the site, which has none for an h5', () => {
    const link = (heading: string) => {
      const { anchor, url } = named(basic, heading);
      return { anchor, url };
    };
    expect(link('Overview')).toEqual({ anchor: undefined, url: URL });
    expect(link('Result Responses')).toEqual({
      anchor: 'result-responses',
      url: `${URL}#result-responses`,
    });
    expect(link('ResultType')).toEqual({ anchor: undefined, url: `${URL}#result-responses` });
    expect(link('$ref Resolution')).toEqual({
      anchor: '$ref-resolution',
      url: `${URL}#$ref-resolution`,
    });
  });

  it('has no numbers on GitHub, where the switch for them does nothing, and an anchor for an h5', () => {
    const sections = github('mcp-basic.mdx');
    expect(sections.map(({ number }) => number)).toEqual(sections.map(() => undefined));
    expect(sections.slice(0, 5).map(({ anchor, id }) => [id, anchor])).toEqual([
      ['front', undefined],
      ['messages', 'messages'],
      ['responses', 'responses'],
      ['result-responses', 'result-responses'],
      ['resulttype', 'resulttype'],
    ]);
    expect(named(sections, 'Default dialect (2020-12):').id).toBe('default-dialect-2020-12');
  });

  it('counts a level that is left out as 0', () => {
    const sections = read('mcp-transports-2025-11-25.mdx', { id: 'basic/transports' });
    expect(sections.map(({ heading, level, number }) => [level, number, heading])).toEqual([
      [1, undefined, 'Transports'],
      [2, '1', 'stdio'],
      [2, '2', 'Streamable HTTP'],
      [3, '2.0.1', 'Security Warning'],
      [3, '2.1', 'Sending Messages to the Server'],
      [3, '2.2', 'Protocol Version Header'],
    ]);
    expect(shapes(blocksOf(sections, 'Security Warning'))).toEqual([
      [0, undefined, 'paragraph', 'When implementing Streamable'],
      [1, '1.', 'list_item', 'Servers MUST validate'],
      [2, undefined, 'list_item', 'If the Origin'],
      [1, '2.', 'list_item', 'When running locally,'],
      [1, '3.', 'list_item', 'Servers SHOULD implement'],
      [0, undefined, 'paragraph', 'Without these protections,'],
    ]);
  });

  it('keeps a tag in a code span that goes over two lines', () => {
    const sections = read('mcp-transports-2025-11-25.mdx', { id: 'basic/transports' });
    expect(blocksOf(sections, 'Protocol Version Header').map(({ text }) => text)).toEqual([
      'If using HTTP, the client MUST include the MCP-Protocol-Version: <protocol-version> HTTP header on all subsequent requests to the MCP server, allowing the MCP server to respond based on the MCP protocol version.',
    ]);
  });

  it('goes on under the nearest heading above when a level is left out, and numbers repeated anchors', () => {
    const sections = read('mcp-authorization-2025-03-26.mdx', { id: 'basic/authorization' });
    const page = 'basic/authorization';
    expect(outline(sections)).toEqual([
      [1, undefined, 'Authorization', page, undefined],
      [2, undefined, 'Introduction', `${page}#introduction`, page],
      [3, undefined, 'Purpose and Scope', `${page}#purpose-and-scope`, `${page}#introduction`],
      [2, undefined, 'Authorization Flow', `${page}#authorization-flow`, page],
      [3, undefined, 'Overview', `${page}#overview`, `${page}#authorization-flow`],
      [
        3,
        undefined,
        'Dynamic Client Registration',
        `${page}#dynamic-client-registration`,
        `${page}#authorization-flow`,
      ],
      [
        3,
        undefined,
        'Security Considerations',
        `${page}#security-considerations`,
        `${page}#authorization-flow`,
      ],
      [
        3,
        undefined,
        'Third-Party Authorization Flow',
        `${page}#third-party-authorization-flow`,
        `${page}#authorization-flow`,
      ],
      [4, undefined, 'Overview', `${page}#overview-2`, `${page}#third-party-authorization-flow`],
      [
        4,
        undefined,
        'Security Considerations',
        `${page}#security-considerations-2`,
        `${page}#third-party-authorization-flow`,
      ],
      [2, undefined, 'Best Practices', `${page}#best-practices`, page],
      // An h4 below an h2.
      [
        3,
        undefined,
        'Local clients as Public OAuth 2.1 Clients',
        `${page}#local-clients-as-public-oauth-2-1-clients`,
        `${page}#best-practices`,
      ],
      [
        3,
        undefined,
        'Authorization Metadata Discovery',
        `${page}#authorization-metadata-discovery`,
        `${page}#best-practices`,
      ],
      [
        3,
        undefined,
        'Dynamic Client Registration',
        `${page}#dynamic-client-registration-2`,
        `${page}#best-practices`,
      ],
    ]);
  });

  it('reads the blocks of a whole page in order', () => {
    const sections = read('mcp-subscriptions.mdx', { id: 'basic/patterns/subscriptions' });
    expect(
      sections.map(({ blocks, heading, number, role }) => [
        number,
        heading,
        role,
        blocks.map(({ kind }) => kind).join(' '),
      ]),
    ).toEqual([
      [undefined, 'Subscriptions', 'body', 'paragraph'],
      ['1', 'Opening a Stream', 'body', 'paragraph code'],
      ['1.1', 'Notification Filter', 'body', 'table paragraph'],
      // A message of the protocol, not a list of names.
      ['2', 'Acknowledgment', 'body', 'paragraph paragraph code paragraph'],
      ['3', 'Receiving Notifications', 'body', 'paragraph code'],
      ['4', 'Multiple Concurrent Subscriptions', 'body', 'paragraph'],
      ['5', 'Cancellation', 'body', 'paragraph list_item list_item list_item'],
      ['5.1', 'Graceful Closure', 'body', 'paragraph code paragraph paragraph paragraph paragraph'],
    ]);
    expect(blocksOf(sections, 'Notification Filter')[0]).toEqual({
      kind: 'table',
      headerRows: 1,
      text: [
        'Field\tType\tDescription',
        'toolsListChanged\tboolean\tReceive notifications/tools/list_changed when tools change',
        'promptsListChanged\tboolean\tReceive notifications/prompts/list_changed when prompts change',
        'resourcesListChanged\tboolean\tReceive notifications/resources/list_changed when list changes',
        'resourceSubscriptions\tstring[]\tReceive notifications/resources/updated for these resource URIs',
      ].join('\n'),
    });
    // The last line of the file defines the target of this link.
    expect(blocksOf(sections, 'Graceful Closure').at(-1)?.text).toBe(
      'See Cancellation for the full rules.',
    );
    expect(blocksOf(sections, 'Receiving Notifications')[1]).toEqual({
      kind: 'code',
      language: 'json',
      text: `{
  "jsonrpc": "2.0",
  "method": "notifications/resources/updated",
  "params": {
    "_meta": {
      "io.modelcontextprotocol/subscriptionId": 1
    },
    "uri": "file:///project/config.json"
  }
}`,
    });
  });

  it('marks what is in a warning, and leaves requirements in a box as they are', () => {
    const sections = read('mcp-tools.mdx', { id: 'server/tools' });
    expect(blocksOf(sections, 'Tools').map(({ kind }) => kind)).toEqual(['paragraph', 'note']);
    expect(blocksOf(sections, 'Tools')[1]).toEqual({
      kind: 'note',
      text: 'For brevity, the request examples on this page omit the _meta request metadata (io.modelcontextprotocol/protocolVersion, io.modelcontextprotocol/clientInfo, and io.modelcontextprotocol/clientCapabilities). Every request MUST include the required _meta fields; see _meta.',
    });
    expect(blocksOf(sections, 'User Interaction Model')).toEqual([
      {
        kind: 'paragraph',
        text: "Tools in MCP are designed to be model-controlled, meaning that the language model can discover and invoke tools automatically based on its contextual understanding and the user's prompts.",
      },
      {
        kind: 'paragraph',
        text: 'However, implementations are free to expose tools through any interface pattern that suits their needs—the protocol itself does not mandate any specific user interaction model.',
      },
      {
        kind: 'note',
        label: 'warning',
        text: 'For trust & safety and security, there SHOULD always be a human in the loop with the ability to deny tool invocations.',
      },
      { kind: 'note', label: 'warning', text: 'Applications SHOULD:' },
      {
        kind: 'list_item',
        depth: 1,
        label: 'warning',
        text: 'Provide UI that makes clear which tools are being exposed to the AI model',
      },
      {
        kind: 'list_item',
        depth: 1,
        label: 'warning',
        text: 'Insert clear visual indicators when tools are invoked',
      },
      {
        kind: 'list_item',
        depth: 1,
        label: 'warning',
        text: 'Present confirmation prompts to the user for operations, to ensure a human is in the loop',
      },
    ]);
    expect(sections.map(({ heading, informative }) => [heading, informative])).toEqual([
      ['Tools', false],
      ['User Interaction Model', false],
      ['Capabilities', false],
      ['Stateful Tools', true],
    ]);
  });

  it('reads the items of a terminology section as definitions', () => {
    const sections = read('mcp-versioning.mdx', { id: 'basic/versioning' });
    expect(blocksOf(sections, 'Terminology')).toEqual([
      {
        kind: 'paragraph',
        text: 'This page uses the following terms for interoperability across protocol revisions:',
      },
      {
        kind: 'definition',
        depth: 1,
        terms: ['Modern'],
        text: 'Modern: protocol versions that convey version, identity, and capabilities as per-request metadata (revision 2026-07-28 and later).',
      },
      {
        kind: 'definition',
        depth: 1,
        terms: ['Legacy'],
        text: 'Legacy: protocol versions that establish a session with an initialize handshake (2025-11-25 and earlier).',
      },
      {
        kind: 'definition',
        depth: 1,
        terms: ['Dual-era'],
        text: 'Dual-era: an implementation that supports both modern and legacy versions.',
      },
    ]);
    expect(blocksOf(sections, 'Protocol Version Negotiation')).toHaveLength(1);
  });

  it('shows the titles of cards, of which some have tags of several lines', () => {
    const sections = read('mcp-index-2025-11-25.mdx', { id: 'index' });
    expect(blocksOf(sections, 'Learn More')).toEqual(
      [
        'Explore the detailed specification for each protocol component:',
        'Architecture',
        'Base Protocol',
        'Server Features',
        'Client Features',
        'Contributing',
      ].map((text) => ({ kind: 'paragraph', text })),
    );
  });

  it('counts the items of a list that are all written 1.', () => {
    const sections = read('mcp-changelog-2025-03-26.mdx', { id: 'changelog', role: 'changes' });
    expect(shapes(blocksOf(sections, 'Major changes'), 2)).toEqual([
      [1, '1.', 'list_item', 'Added a'],
      [1, '2.', 'list_item', 'Replaced the'],
      [1, '3.', 'list_item', 'Added support'],
      [1, '4.', 'list_item', 'Added comprehensive'],
    ]);
    expect(blocksOf(sections, 'Major changes')[1]?.text).toBe(
      'Replaced the previous HTTP+SSE transport with a more flexible Streamable HTTP transport (PR #206)',
    );
    // The page's own role holds for every section of it.
    expect(sections.map(({ heading, role }) => [heading, role])).toEqual([
      ['Key Changes', 'changes'],
      ['Major changes', 'changes'],
      ['Other schema changes', 'changes'],
      ['Full changelog', 'changes'],
    ]);
  });
});

describe('a proposal', () => {
  it('has its status box and table in front, without the badges that repeat them', () => {
    const sections = read('sep-2663.mdx');
    const [front] = sections;
    expect(front).toMatchObject({
      id: 'front',
      heading: 'SEP-2663: Tasks Extension',
      level: 1,
      role: 'front',
      url: URL,
    });
    expect(front?.blocks.map(({ kind }) => kind)).toEqual(['note', 'table']);
    const rows = front?.blocks[1]?.text.split('\n').map((row) => row.split('\t')) ?? [];
    expect(rows.slice(0, 6)).toEqual([
      ['Field', 'Value'],
      ['SEP', '2663'],
      ['Title', 'Tasks Extension'],
      ['Status', 'Final'],
      ['Type', 'Extensions Track'],
      ['Created', '2026-04-27'],
    ]);
    expect(rows.at(-1)).toEqual(['PR', '#2663']);
  });

  it('keeps every item of a list in the cell that it stands in', () => {
    const table = blocksOf(read('sep-2663.mdx'), 'Backward Compatibility')[1];
    const rows = table?.text.split('\n').map((row) => row.split('\t')) ?? [];
    expect(rows.map((row) => row.length)).toEqual([3, 3, 3]);
    expect(rows[0]).toEqual([
      'Protocol Version',
      'tasks.* (legacy)',
      'io.modelcontextprotocol/tasks',
    ]);
    expect(rows[2]?.[2]).toBe(
      'The canonical case. Full task lifecycle as specified in this document, with the following wire-level differences from the 2025-11-25 experimental feature: tasks/result is removed; clients calling it MUST receive -32601 (Method Not Found). The task parameter on CallToolRequest is removed; servers MUST ignore it (treat the field as unknown) rather than using it as an opt-in. The tasks.requests.*, tasks.cancel, and tasks.list capability declarations are not part of this extension. Servers that previously advertised these MUST migrate to declaring io.modelcontextprotocol/tasks, and MUST NOT continue to advertise the legacy capabilities under any protocol version that includes this extension.',
    );
  });

  it('has a paragraph for each footnote, one that is only a link among them', () => {
    const sections = read('sep-2567.mdx');
    expect(
      blocksOf(sections, 'List endpoints cannot be cached across sessions')
        .map(({ text }) => text)
        .slice(2),
    ).toEqual([
      '[^py-sdk-cache]: modelcontextprotocol/python-sdk#2108, Feb 2026.',
      '[^agentgateway-cache]: agentgateway/agentgateway#1510, Apr 2026.',
    ]);
    expect(blocksOf(sections, 'Handle exposure').at(-1)).toEqual({
      kind: 'paragraph',
      text: '[^py-sdk-hijack]: modelcontextprotocol/python-sdk#2100.',
    });
    // Where it is used, the mark stays.
    expect(
      blocksOf(sections, 'List endpoints cannot be cached across sessions')[1]?.text,
    ).toContain('as an open question,[^py-sdk-cache] and gateway implementers');
  });

  it('writes the quotes in an anchor as the site does, and encodes them in the link', () => {
    const { anchor, id, url } = named(
      read('sep-2567.mdx'),
      "Session lifetime is undefined, and servers can't design around it",
    );
    const slug = 'session-lifetime-is-undefined-and-servers-can’t-design-around-it';
    expect([id, anchor]).toEqual([slug, slug]);
    expect(url).toBe(`${URL}#${slug.replace('’', '%E2%80%99')}`);
  });

  it('reads what a click opens, with the headings in it as sections without anchors', () => {
    const sections = read('sep-2322.mdx');
    const example = 'real-world-example-for-ephemeral-workflow';
    expect(outline(sections)).toEqual([
      [1, undefined, 'SEP-2322: Multi Round-Trip Requests', 'front', undefined],
      [1, undefined, 'Real-World Example for Ephemeral Workflow', example, undefined],
      [
        2,
        undefined,
        'Round 1 — Tool call triggers state change, server elicits Resolution',
        'round-1--tool-call-triggers-state-change-server-elicits-resolution',
        example,
      ],
      [1, undefined, 'Use Cases for Request State', 'use-cases-for-request-state', undefined],
    ]);
    expect(sections[2]).toMatchObject({ url: `${URL}#${example}` });
    expect(sections[2]).not.toHaveProperty('anchor');
    expect(sections[1]?.blocks.slice(1)).toEqual([
      { kind: 'paragraph', text: 'Click to expand ADO Custom Rules Example' },
      { kind: 'paragraph', text: 'Background — ADO Custom Rules in effect:' },
      {
        kind: 'list_item',
        depth: 1,
        text: 'Rule 1: When State changes to "Resolved" → require the "Resolution" field (e.g., Fixed, Won\'t Fix, Duplicate, By Design).',
      },
      {
        kind: 'list_item',
        depth: 1,
        text: 'Rule 2: When Resolution is "Duplicate" → require the "Duplicate Of" field (a link to the original work item).',
      },
    ]);
  });

  it('keeps the tildes of a requirement that was struck, and code at any depth of a list', () => {
    const sections = read('sep-1577.mdx');
    expect(shapes(blocksOf(sections, 'Protocol changes'))).toEqual([
      [1, undefined, 'list_item', 'sampling/createMessage'],
      [2, undefined, 'list_item', '~~MUST throw an'],
      [2, undefined, 'list_item', 'MUST throw an'],
      [2, undefined, 'list_item', 'Servers SHOULD avoid'],
      [2, undefined, 'list_item', 'CreateMessageRequest.messages MUST balance'],
      [3, undefined, 'list_item', 'Note: this is'],
      [2, undefined, 'list_item', 'SamplingMessage with tool'],
    ]);
    expect(blocksOf(sections, 'Protocol changes')[1]?.text).toBe(
      '~~MUST throw an error when includeContext is “thisServer” | “allServers” but clientCapabilities.sampling.context is missing~~',
    );
    expect(shapes(blocksOf(sections, 'Schema changes'), 2)).toEqual([
      [1, undefined, 'list_item', 'ClientCapabilities'],
      [1, undefined, 'code', 'interface ClientCapabilities'],
      [1, undefined, 'list_item', 'Notes:'],
      [2, undefined, 'list_item', 'Differences of'],
      [3, undefined, 'list_item', 'OpenAI: role:'],
      [4, undefined, 'code', '[ {'],
      [3, undefined, 'list_item', 'Claude API:'],
    ]);
    expect(blocksOf(sections, 'Schema changes')[1]).toEqual({
      kind: 'code',
      depth: 1,
      language: 'typescript',
      text: `interface ClientCapabilities {
  ...
  sampling?: {
    context?: object; // NEW: Allows CreateMessageRequest.params.includeContext != "none"
    tools?: object;   // NEW: Allows CreateMessageRequest.params.{tools,toolChoice}
  };
}`,
    });
  });
});

describe('a file that is read on GitHub', () => {
  it('has the title from its first heading, after a comment', () => {
    const sections = github('mcp-apps-2026-01-26.mdx');
    const anchor = 'sep-1865-mcp-apps-interactive-user-interfaces-for-mcp';
    expect(sections).toHaveLength(2);
    expect(sections[0]).toEqual({
      id: 'front',
      heading: 'SEP-1865: MCP Apps: Interactive User Interfaces for MCP',
      level: 1,
      role: 'front',
      informative: false,
      anchor,
      url: `${URL}#${anchor}`,
      blocks: [
        { kind: 'paragraph', text: 'Track: Extensions' },
        {
          kind: 'paragraph',
          text: 'Authors: Ido Salomon, Liad Yosef, Olivier Chafik, Jerome Swannack, Jonathan Hefner, Anton Pidkuiko, Nick Cooper, Bryan Ashley, Alexi Christakis',
        },
        { kind: 'paragraph', text: 'Status: Stable (2026-01-26)' },
        { kind: 'paragraph', text: 'Created: 2025-11-21' },
      ],
    });
  });

  it('has a box for each directive, and no section for a heading that repeats the title', () => {
    const sections = github('mcp-tasks.md');
    expect(outline(sections)).toEqual([
      [1, undefined, 'Tasks', 'front', undefined],
      [1, undefined, 'Extension Identifier', 'extension-identifier', undefined],
      [1, undefined, 'Capability Negotiation', 'capability-negotiation', undefined],
    ]);
    expect(shapes(blocksOf(sections, 'Tasks'))).toEqual([
      [0, undefined, 'note', 'This document is'],
      [0, undefined, 'note', 'This extension allows'],
      [0, undefined, 'note', 'Task creation is'],
      [0, undefined, 'paragraph', 'The Model Context'],
      [0, undefined, 'paragraph', 'Tasks are useful'],
    ]);
    expect(blocksOf(sections, 'Tasks')[0]).not.toHaveProperty('label');
  });

  it('has a box for each alert, without its marker', () => {
    const sections = github('mcp-apps-draft.mdx');
    const warning = blocksOf(sections, 'SEP-1865: MCP Apps: Interactive User Interfaces for MCP');
    expect(warning.at(-1)).toMatchObject({ kind: 'note', label: 'warning' });
    expect(warning.at(-1)?.text).toMatch(/^The document in the iframe that will host the MCP App/);
    const iframe = named(sections, 'Single Sandboxed Iframe');
    expect(iframe.informative).toBe(true);
    expect(iframe.blocks[0]).toEqual({
      kind: 'note',
      text: 'This subsection is non-normative, and is meant to provide examples for prospective Hosts.',
    });
    expect(shapes(iframe.blocks.slice(2, 7), 2)).toEqual([
      [1, '1.', 'list_item', 'Host server'],
      [1, '2.', 'list_item', 'Host server'],
      [1, '3.', 'list_item', 'Host front-end'],
      [2, undefined, 'list_item', 'The document'],
      [1, '4.', 'list_item', 'Host front-end'],
    ]);
  });

  it('has the numbers that are printed in its headings', () => {
    const sections = github('http-protocol-binding.md');
    expect(outline(sections)).toEqual([
      [1, undefined, 'HTTP Protocol Binding for CloudEvents - Version 1.0.2', 'front', undefined],
      [1, undefined, 'Abstract', 'abstract', undefined],
      [1, undefined, 'Table of Contents', 'table-of-contents', undefined],
      [1, '1', 'Introduction', '1-introduction', undefined],
      [2, '1.1', 'Conformance', '11-conformance', '1-introduction'],
      [1, '2', 'Use of CloudEvents Attributes', '2-use-of-cloudevents-attributes', undefined],
      [1, '3', 'HTTP Message Mapping', '3-http-message-mapping', undefined],
      [2, '3.1', 'Binary Content Mode', '31-binary-content-mode', '3-http-message-mapping'],
      [3, '3.1.1', 'HTTP Content-Type', '311-http-content-type', '31-binary-content-mode'],
      [3, '3.1.2', 'Event Data Encoding', '312-event-data-encoding', '31-binary-content-mode'],
      [3, '3.1.3', 'Metadata Headers', '313-metadata-headers', '31-binary-content-mode'],
      [4, '3.1.3.1', 'HTTP Header Names', '3131-http-header-names', '313-metadata-headers'],
      [1, '4', 'References', '4-references', undefined],
    ]);
    expect(
      sections.flatMap(({ heading, role }) => (role === 'body' ? [] : [[heading, role]])),
    ).toEqual([
      ['HTTP Protocol Binding for CloudEvents - Version 1.0.2', 'front'],
      ['Table of Contents', 'toc'],
      ['References', 'references'],
    ]);
    // Four spaces in, a list is code.
    expect(blocksOf(sections, 'HTTP Header Names')[2]).toEqual({
      kind: 'code',
      text: '* `time` maps to `ce-time`\n* `id` maps to `ce-id`\n* `specversion` maps to `ce-specversion`',
    });
    // Below the list, the file has 25 lines that define links.
    expect(blocksOf(sections, 'References')).toHaveLength(12);
  });

  it('leaves numbers in the headings when those of the second level do not run 1, 2, 3', () => {
    const sections = github('cloudevents-protobuf-format.md');
    expect(outline(sections).slice(3)).toEqual([
      [1, undefined, '1. Introduction', '1-introduction', undefined],
      [2, undefined, '1.1. Conformance', '11-conformance', '1-introduction'],
      [2, undefined, '1.2 Content-Type', '12-content-type', '1-introduction'],
      [1, undefined, '2. Attributes', '2-attributes', undefined],
      [1, undefined, '2.1 Type System', '21-type-system', undefined],
      [1, undefined, '2.3 REQUIRED Attributes', '23-required-attributes', undefined],
      [1, undefined, 'References', 'references', undefined],
    ]);
    expect(blocksOf(sections, '2.1 Type System')[1]?.text.split('\n').slice(4, 7)).toEqual([
      'Binary\tbytes',
      'URI\tstring following RFC 3986 §4.3',
      'URI-reference\tstring following RFC 3986 §4.1',
    ]);
  });

  it('is information only as a whole when it says so of the document', () => {
    const sections = github('cloudevents-primer.md');
    expect(sections.map(({ heading, informative }) => [heading, informative])).toEqual([
      ['CloudEvents Primer - Version 1.0.2', true],
      ['Abstract', true],
      ['Table of Contents', true],
      ['History', true],
      ['Eventing', true],
    ]);
    expect(sections[0]?.blocks).toEqual([]);
  });

  it('defines a term in each section under a terminology section, with its first block', () => {
    const sections = github('cloudevents-spec.md');
    expect(
      sections.map(({ blocks, heading }) => [
        heading,
        ...blocks.map(({ kind, terms }) => [kind, ...(terms ?? [])].join(' ')),
      ]),
    ).toEqual([
      ['CloudEvents - Version 1.0.2'],
      ['Abstract'],
      ['Notations and Terminology'],
      ['Notational Conventions', 'paragraph'],
      ['Terminology', 'paragraph'],
      ['Occurrence', 'definition Occurrence'],
      ['Event', 'definition Event'],
      ['Producer'],
      ['Protocol Binding', 'definition Protocol Binding', 'paragraph'],
      ['Context Attributes', 'paragraph'],
    ]);
    expect(blocksOf(sections, 'Protocol Binding')[0]).toEqual({
      kind: 'definition',
      terms: ['Protocol Binding'],
      text: 'A protocol binding describes how events are sent and received over a given protocol.',
    });
  });

  it('defines the terms of a glossary that is a page of its own', () => {
    const sections = github('runtime-glossary.md', 'glossary');
    expect(outline(sections).slice(0, 3)).toEqual([
      [1, undefined, 'Glossary', 'glossary', undefined],
      [2, undefined, 'Bundle', 'glossary#bundle', 'glossary'],
      [2, undefined, 'Configuration', 'glossary#configuration', 'glossary'],
    ]);
    expect(sections.flatMap(({ blocks }) => blocks.flatMap(({ terms = [] }) => terms))).toEqual([
      'Bundle',
      'Configuration',
      'Container',
      'Container namespace',
      'Features Structure',
      'JSON',
      'Runtime',
      'Runtime caller',
      'Runtime namespace',
    ]);
    expect(blocksOf(sections, 'Runtime caller').map(({ kind }) => kind)).toEqual([
      'definition',
      'paragraph',
      'paragraph',
    ]);
  });

  it('keeps the second name of a heading, and finds the section by either', () => {
    const sections = github('runtime-config.md');
    expect(sections.map(({ anchor, heading, ids }) => [heading, anchor, ids])).toEqual([
      ['Configuration', 'configuration', ['configuration']],
      ['Mounts', 'mounts', ['configMounts']],
      ['Linux mount options', 'linux-mount-options', ['configLinuxMountOptions']],
    ]);
  });

  it('reads a table without outer bars, and footnotes on neighbouring lines', () => {
    const [, table, ...rest] = blocksOf(github('runtime-config.md'), 'Linux mount options');
    const rows = table?.text.split('\n') ?? [];
    expect(rows).toHaveLength(15);
    expect(rows.slice(0, 4)).toEqual([
      'Option name\tRequirement\tDescription',
      'async\tMUST\t[^1]',
      'atime\tMUST\t[^1]',
      'bind\tMUST\tBind mount [^2]',
    ]);
    expect(rows.at(-1)).toBe(
      'nosymfollow\tSHOULD\t[^1] (Introduced in kernel 5.10, util-linux 2.38)',
    );
    expect(rest.slice(0, 4).map(({ text }) => text)).toEqual([
      '[^1]: Corresponds to mount(8) (filesystem-independent).',
      '[^2]: Corresponds to bind mounts and shared subtrees.',
      '[^3]: These AT_RECURSIVE options need kernel 5.12 or later. See mount_setattr(2)',
      'The "MUST" options correspond to mount(8).',
    ]);
  });

  it('reads escapes, and items four spaces in', () => {
    const blocks = blocksOf(github('runtime-config.md'), 'Mounts');
    expect(blocks.map(({ depth }) => depth)).toEqual([
      undefined,
      1,
      2,
      2,
      2,
      2,
      1,
      2,
      2,
      1,
      2,
      2,
      2,
    ]);
    expect(blocks[3]?.text).toBe(
      'Windows: This value MUST be an absolute path. One mount destination MUST NOT be nested within another mount (e.g., c:\\foo and c:\\foo\\bar).',
    );
  });

  it('reads the bold terms of a list of definitions, and a contents list of three levels', () => {
    const sections = github('distribution-spec.md');
    const definitions = blocksOf(sections, 'Definitions').slice(1);
    expect(definitions.map(({ kind, terms }) => [kind, ...(terms ?? [])])).toEqual(
      [
        'Registry',
        'Repository',
        'Client',
        'Push',
        'Pull',
        'Blob',
        'Manifest',
        'Image Index',
        'Image Manifest',
        'Config',
        'Object',
        'Descriptor',
        'Digest',
        'Tag',
        'Subject',
        'Referrers List',
      ].map((term) => ['definition', term]),
    );
    expect(definitions[7]?.text).toBe(
      'Image Index: a manifest containing a list of manifests, defined under the OCI Image Spec apdx-6.',
    );
    expect(shapes(blocksOf(sections, 'Table of Contents').slice(9, 16))).toEqual([
      [2, undefined, 'list_item', 'Workflow Categories'],
      [3, '1.', 'list_item', 'Pull'],
      [3, '2.', 'list_item', 'Push'],
      [3, '3.', 'list_item', 'Content Discovery'],
      [3, '4.', 'list_item', 'Content Management'],
      [1, undefined, 'list_item', 'Backwards Compatibility'],
      [2, undefined, 'list_item', 'Unavailable Referrers API'],
    ]);
  });

  it('is headed by its id when it has no title', () => {
    const sections = github('distribution-content-negotiation.md', 'content-negotiation');
    expect(outline(sections)).toEqual([
      [1, undefined, 'content-negotiation', 'content-negotiation', undefined],
      [
        2,
        undefined,
        'Content Negotiation',
        'content-negotiation#content-negotiation',
        'content-negotiation',
      ],
    ]);
    expect(sections[1]?.blocks[1]?.text.split('\n').slice(0, 4)).toEqual([
      'Accept\tMulti?\tResult (type)\tNotes',
      '<not present>\t:white_check_mark:\tmanifest.v1+prettyjws\tv1, linux/amd64, for backward compatibility with old, non-v2 clients',
      'manifest.list.v2+json\t:white_check_mark:\tmanifest.list.v2+json\tv2 manifest list, matching Accept header',
      'manifest.list.v2+json, manifest.v2+json, manifest.v1+json\t:white_check_mark:\tmanifest.list.v2+json\tv2 manifest list, matching first Accept header',
    ]);
  });

  it('shows no pictures', () => {
    const sections = github('image-spec.md');
    expect(outline(sections)).toEqual([
      [1, undefined, 'Open Container Initiative', 'front', undefined],
      [1, undefined, 'Image Format Specification', 'image-format-specification', undefined],
      [2, undefined, 'Table of Contents', 'table-of-contents', 'image-format-specification'],
      [1, undefined, 'Notational Conventions', 'notational-conventions', undefined],
      [1, undefined, 'Overview', 'overview', undefined],
      [
        2,
        undefined,
        'Understanding the Specification',
        'understanding-the-specification',
        'overview',
      ],
    ]);
    expect(shapes(blocksOf(sections, 'Overview'))).toEqual([
      [0, undefined, 'paragraph', 'At a high'],
      [0, undefined, 'paragraph', 'Once built the'],
    ]);
  });

  it('takes the language of code from the first word after the fence, in a list as well', () => {
    const sections = github('image-manifest.md');
    expect(blocksOf(sections, 'Guidance for an Empty Descriptor').at(-1)).toEqual({
      kind: 'code',
      language: 'json',
      text: `{
  "mediaType": "application/vnd.oci.empty.v1+json",
  "digest": "sha256:44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a",
  "size": 2,
  "data": "e30="
}`,
    });
    const [first, code, second] = blocksOf(sections, 'Guidelines for Artifact Usage').slice(2);
    expect(first).toMatchObject({ kind: 'list_item', depth: 1, marker: '1.' });
    expect(code).toMatchObject({ kind: 'code', depth: 1, language: 'json' });
    expect(code).not.toHaveProperty('marker');
    expect(code?.text.split('\n').slice(0, 2)).toEqual(['{', '  "schemaVersion": 2,']);
    expect(second).toMatchObject({ kind: 'list_item', depth: 1, marker: '2.' });
  });
});

describe('every word of a file', () => {
  /** Files whose title is a heading too, which the document has once. */
  const REPEATED: Readonly<Record<string, RegExp[]>> = { 'mcp-tasks.md': [/^# Tasks$/gm] };

  it.each([
    'mcp-basic.mdx',
    'mcp-subscriptions.mdx',
    'mcp-tools.mdx',
    'mcp-versioning.mdx',
    'mcp-transports-2025-11-25.mdx',
    'mcp-index-2025-11-25.mdx',
    'mcp-authorization-2025-03-26.mdx',
    'mcp-changelog-2025-03-26.mdx',
    'mcp-apps-2026-01-26.mdx',
    'mcp-apps-draft.mdx',
    'mcp-tasks.md',
    'sep-1577.mdx',
    'sep-2322.mdx',
    'sep-2567.mdx',
    'sep-2663.mdx',
    'http-protocol-binding.md',
    'cloudevents-primer.md',
    'cloudevents-protobuf-format.md',
    'cloudevents-spec.md',
    'distribution-spec.md',
    'image-manifest.md',
    'image-spec.md',
    'runtime-config.md',
    'runtime-glossary.md',
  ])('is in the document made of %s, in order', (name) => {
    const text = fixtureText(`markdown/${name}`);
    const words = markdownWords(text, REPEATED[name]);
    expect(words.length).toBeGreaterThan(15);
    expect(sectionWords(read(name), text.includes('enable-section-numbers'))).toEqual(words);
  });
});
