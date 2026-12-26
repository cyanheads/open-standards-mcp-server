import { describe, expect, it } from 'vitest';
import type { ParsedSection } from '../../../../src/domain/model.js';
import { markdownIds } from '../../../../src/services/sources/shared/markdown-reader.js';
import {
  readTypes,
  type TypesFile,
} from '../../../../src/services/sources/shared/typescript-types.js';
import { fixtureText } from '../../../helpers/fixtures.js';
import { typeWords, wordsOfTypes } from '../../../helpers/markdown-words.js';

const URL = 'https://example.org/schema';

const read = (text: string, file?: Partial<TypesFile>): ParsedSection[] =>
  readTypes({ hasAnchors: true, id: 'schema', title: 'Schema Reference', url: URL, text, ...file });

const named = (sections: readonly ParsedSection[], heading: string): ParsedSection => {
  const found = sections.filter((section) => section.heading === heading);
  if (found.length !== 1) throw new Error(`${found.length} sections are headed "${heading}".`);
  return found[0] as ParsedSection;
};

/** The blocks of the only type in a text. */
const blocksOf = (text: string) => {
  const sections = read(text);
  expect(sections).toHaveLength(2);
  return sections[1]?.blocks ?? [];
};
const codeOf = (text: string) => blocksOf(text).find(({ kind }) => kind === 'code')?.text;
/** The paths of the members that have a comment. */
const pathsOf = (text: string) => blocksOf(text).flatMap(({ terms = [] }) => terms);

const unavailable = { data: { reason: 'source_unavailable', url: URL } };

describe('the types of MCP 2026-07-28', () => {
  const sections = read(fixtureText('markdown/mcp-schema-2026-07-28.txt'));
  const blocks = (heading: string) => named(sections, heading).blocks;

  it('stand under their categories, in the order in which those are first used', () => {
    expect(
      sections.map(({ anchor, heading, id, level, parent }) => [
        level,
        heading,
        id,
        parent,
        anchor,
      ]),
    ).toEqual([
      [1, 'Schema Reference', 'schema', undefined, undefined],
      [2, 'Common Types', 'schema#common-types', 'schema', 'common-types'],
      [3, 'JSONValue', 'schema#jsonvalue', 'schema#common-types', 'jsonvalue'],
      [3, 'JSONObject', 'schema#jsonobject', 'schema#common-types', 'jsonobject'],
      [3, 'JSONArray', 'schema#jsonarray', 'schema#common-types', 'jsonarray'],
      [
        3,
        'RequestMetaObject',
        'schema#requestmetaobject',
        'schema#common-types',
        'requestmetaobject',
      ],
      [3, 'Result', 'schema#result', 'schema#common-types', 'result'],
      [3, 'EmptyResult', 'schema#emptyresult', 'schema#common-types', 'emptyresult'],
      [3, 'Icon', 'schema#icon', 'schema#common-types', 'icon'],
      [2, 'JSON-RPC', 'schema#json-rpc', 'schema', 'json-rpc'],
      [3, 'JSONRPCMessage', 'schema#jsonrpcmessage', 'schema#json-rpc', 'jsonrpcmessage'],
      // Internal ones, and codes without a comment, aren't on the publisher's page.
      [2, 'LATEST_PROTOCOL_VERSION', 'schema#latest_protocol_version', 'schema', undefined],
      [2, 'JSONRPC_VERSION', 'schema#jsonrpc_version', 'schema', undefined],
      [2, 'Request', 'schema#request', 'schema', undefined],
      [2, 'PARSE_ERROR', 'schema#parse_error', 'schema', undefined],
      [2, 'INVALID_REQUEST', 'schema#invalid_request', 'schema', undefined],
      [2, 'METHOD_NOT_FOUND', 'schema#method_not_found', 'schema', undefined],
      [2, 'INVALID_PARAMS', 'schema#invalid_params', 'schema', undefined],
      [2, 'INTERNAL_ERROR', 'schema#internal_error', 'schema', undefined],
      [2, 'Errors', 'schema#errors', 'schema', 'errors'],
      [3, 'ParseError', 'schema#parseerror', 'schema#errors', 'parseerror'],
      [3, 'HEADER_MISMATCH', 'schema#header_mismatch', 'schema#errors', 'header_mismatch'],
      [
        3,
        'UNSUPPORTED_PROTOCOL_VERSION',
        'schema#unsupported_protocol_version',
        'schema#errors',
        'unsupported_protocol_version',
      ],
      [
        3,
        'UnsupportedProtocolVersionError',
        'schema#unsupportedprotocolversionerror',
        'schema#errors',
        'unsupportedprotocolversionerror',
      ],
      [2, 'Multi Round-Trip', 'schema#multi-round-trip', 'schema', 'multi-round-trip'],
      [
        3,
        'InputRequiredResult',
        'schema#inputrequiredresult',
        'schema#multi-round-trip',
        'inputrequiredresult',
      ],
      [
        2,
        'InputResponseRequestParams',
        'schema#inputresponserequestparams',
        'schema',
        'inputresponserequestparams',
      ],
      [
        2,
        'notifications/cancelled',
        'schema#notifications/cancelled',
        'schema',
        'notifications/cancelled',
      ],
      [
        3,
        'CancelledNotificationParams',
        'schema#cancellednotificationparams',
        'schema#notifications/cancelled',
        'cancellednotificationparams',
      ],
      [2, 'server/discover', 'schema#server/discover', 'schema', 'server/discover'],
      [
        3,
        'ClientCapabilities',
        'schema#clientcapabilities',
        'schema#server/discover',
        'clientcapabilities',
      ],
      [2, 'CacheableResult', 'schema#cacheableresult', 'schema', undefined],
      [2, 'tools/call', 'schema#tools/call', 'schema', 'tools/call'],
      [3, 'CallToolResult', 'schema#calltoolresult', 'schema#tools/call', 'calltoolresult'],
    ]);
  });

  it('link to their anchors, and to the page without one', () => {
    expect(named(sections, 'CallToolResult')).toMatchObject({
      url: `${URL}#calltoolresult`,
      role: 'body',
      informative: false,
    });
    expect(named(sections, 'tools/call').url).toBe(`${URL}#tools/call`);
    expect(named(sections, 'Request').url).toBe(URL);
  });

  it('have their comments apart from the code, with a definition for each member', () => {
    expect(blocks('ClientCapabilities')).toEqual([
      {
        kind: 'paragraph',
        text: 'Capabilities a client may support. Known capabilities are defined here, in this schema, but this is not a closed set: any client can define its own, additional capabilities.',
      },
      {
        kind: 'code',
        language: 'typescript',
        text: `export interface ClientCapabilities {
  experimental?: { [key: string]: JSONObject };
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  roots?: {};
  sampling?: {
    context?: JSONObject;
    tools?: JSONObject;
  };
  elicitation?: {
    form?: JSONObject;
    url?: JSONObject;
  };
}`,
      },
      {
        kind: 'definition',
        terms: ['experimental'],
        text: 'experimental\nExperimental, non-standard capabilities that the client supports.',
      },
      {
        kind: 'definition',
        terms: ['roots'],
        text: 'roots\nPresent if the client supports listing roots.',
      },
      {
        kind: 'note',
        label: 'warning',
        text: 'Deprecated as of protocol version 2026-07-28 (SEP-2577). Remains in the specification for at least twelve months; see the deprecated features registry.',
      },
      {
        kind: 'definition',
        terms: ['sampling'],
        text: 'sampling\nPresent if the client supports sampling from an LLM.',
      },
      {
        kind: 'note',
        label: 'warning',
        text: 'Deprecated as of protocol version 2026-07-28 (SEP-2577). Remains in the specification for at least twelve months; see the deprecated features registry.',
      },
      {
        kind: 'definition',
        terms: ['sampling.context'],
        text: 'sampling.context\nWhether the client supports context inclusion via includeContext parameter. If not declared, servers SHOULD only use includeContext: "none" (or omit it).',
      },
      {
        kind: 'definition',
        terms: ['sampling.tools'],
        text: 'sampling.tools\nWhether the client supports tool use via tools and toolChoice parameters.',
      },
      {
        kind: 'definition',
        terms: ['elicitation'],
        text: 'elicitation\nPresent if the client supports elicitation from the server.',
      },
    ]);
  });

  it('keep what a comment says after its first paragraph, requirements among it', () => {
    expect(blocks('CallToolResult').slice(4)).toEqual([
      {
        kind: 'paragraph',
        text: "This can be any JSON value (object, array, string, number, boolean, or null) that conforms to the tool's outputSchema if one is defined.",
      },
      {
        kind: 'definition',
        terms: ['isError'],
        text: 'isError\nWhether the tool call ended in an error.',
      },
      {
        kind: 'paragraph',
        text: 'If not set, this is assumed to be false (the call was successful).',
      },
      {
        kind: 'paragraph',
        text: 'Any errors that originate from the tool SHOULD be reported inside the result object, with isError set to true, not as an MCP protocol-level error response. Otherwise, the LLM would not be able to see that an error occurred and self-correct.',
      },
      {
        kind: 'paragraph',
        text: 'However, any errors in finding the tool, an error indicating that the server does not support tool calls, or any other exceptional conditions, should be reported as an MCP error response.',
      },
    ]);
    expect(blocks('CallToolResult')[1]?.text).toBe(`export interface CallToolResult extends Result {
  content: ContentBlock[];

  structuredContent?: unknown;

  isError?: boolean;
}`);
    expect(
      blocks('CacheableResult')
        .slice(2, 6)
        .map(({ text, ...block }) => [block, text.split(/\s/, 5).join(' ')]),
    ).toEqual([
      [{ kind: 'definition', terms: ['ttlMs'] }, 'ttlMs A hint from the'],
      [{ kind: 'list_item', depth: 1 }, 'If 0, The response SHOULD'],
      [{ kind: 'list_item', depth: 1 }, 'If positive, the client SHOULD'],
      [{ kind: 'paragraph' }, '@minimum 0'],
    ]);
  });

  it('write links as words, and give a paragraph to each @see and to a tag of another kind', () => {
    expect(blocks('RequestMetaObject').slice(0, 3)).toEqual([
      {
        kind: 'paragraph',
        text: 'Extends MetaObject with additional request-specific fields. All key naming rules from MetaObject apply.',
      },
      { kind: 'paragraph', text: 'MetaObject for key naming rules and reserved prefixes.' },
      { kind: 'paragraph', text: 'General fields: _meta for more details.' },
    ]);
    expect(
      blocks('ParseError')
        .slice(0, 2)
        .map(({ text }) => text),
    ).toEqual([
      'A JSON-RPC error indicating that invalid JSON was received by the server. This error is returned when the server cannot parse the JSON text of a message.',
      'JSON-RPC 2.0 Error Object',
    ]);
    expect(blocks('RequestMetaObject').at(-2)?.text).toBe(
      'If absent, the server MUST NOT send any notifications/message notifications for this request. The client opts in to log messages by explicitly setting a level. Replaces the former logging/setLevel RPC.',
    );
    expect(blocks('Icon').at(-1)).toEqual({ kind: 'paragraph', text: '@format uri' });
  });

  it('name a member by its key, in quotes or not, and by those around it', () => {
    const terms = (heading: string) => blocks(heading).flatMap((block) => block.terms ?? []);
    expect(terms('RequestMetaObject')).toEqual([
      'progressToken',
      'io.modelcontextprotocol/protocolVersion',
      'io.modelcontextprotocol/logLevel',
    ]);
    // The type extends another one of three lines, and its members stand in `Error & { … }`.
    expect(terms('UnsupportedProtocolVersionError')).toEqual([
      'error.data.supported',
      'error.data.requested',
    ]);
    expect(
      blocks('UnsupportedProtocolVersionError')[1]?.text,
    ).toBe(`export interface UnsupportedProtocolVersionError extends Omit<
  JSONRPCErrorResponse,
  "error"
> {
  error: Error & {
    code: typeof UNSUPPORTED_PROTOCOL_VERSION;
    data: {
      supported: string[];
      requested: string;
    };
  };
}`);
  });

  it('are described by a plain comment right above, and not by one that heads a group', () => {
    expect(blocks('InputResponseRequestParams')[0]).toEqual({
      kind: 'paragraph',
      text: 'Request parameter type that includes input responses and request state. These parameters may be included in prompts/get, resources/read, and tools/call requests.',
    });
    // `/* JSON types */` above the first one, and `/* Empty result */`.
    expect(blocks('JSONValue').map(({ kind }) => kind)).toEqual(['code']);
    expect(blocks('EmptyResult').map(({ text }) => text)).toEqual([
      'A result that indicates success but carries no data.',
      'export type EmptyResult = Result;',
    ]);
    // Above it stands a comment of 19 lines on the ranges of codes.
    expect(blocks('HEADER_MISMATCH').map(({ kind }) => kind)).toEqual(['paragraph', 'code']);
  });

  it('keep the comments in the code that are no descriptions', () => {
    expect(blocks('Request').map(({ text }) => text)).toEqual([
      `export interface Request {
  method: string;
  // Allow unofficial extensions of \`Request.params\` without impacting \`RequestParams\`.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  params?: { [key: string]: any };
}`,
    ]);
    expect(blocks('InputRequiredResult').at(-1)?.text).toContain(`
  /* Request state to be passed back to the server when the client
   * retries the original request.
   * Note: The client must treat this as an opaque blob; it must not
   * interpret it in any way.
   */
  requestState?: string;`);
  });
});

describe('the types of other files', () => {
  it('have the lines right above them as text, but for those written for a tool', () => {
    const sections = read(fixtureText('markdown/mcp-schema-2025-11-25.txt'));
    const texts = (heading: string) => named(sections, heading).blocks.map(({ text }) => text);
    expect(texts('PARSE_ERROR')).toEqual([
      'Standard JSON-RPC error codes',
      'export const PARSE_ERROR = -32700;',
    ]);
    expect(texts('INVALID_REQUEST')).toEqual(['export const INVALID_REQUEST = -32600;']);
    expect(texts('URL_ELICITATION_REQUIRED')).toEqual([
      'Implementation-specific JSON-RPC error codes [-32000, -32099]',
      'export const URL_ELICITATION_REQUIRED = -32042;',
    ]);
    expect(texts('ReadResourceRequestParams')).toEqual([
      'Parameters for a resources/read request.',
      'export interface ReadResourceRequestParams extends ResourceRequestParams {}',
    ]);
    // The line stands between the comment and the type.
    expect(texts('SingleSelectEnumSchema')).toEqual([
      'Combined single selection enumeration',
      'export type SingleSelectEnumSchema =\n  UntitledSingleSelectEnumSchema | TitledSingleSelectEnumSchema;',
    ]);
  });

  it('have the members of an array of objects under its name', () => {
    const sections = read(fixtureText('markdown/mcp-schema-2025-11-25.txt'));
    const { blocks } = named(sections, 'TitledSingleSelectEnumSchema');
    expect(blocks.slice(2).map(({ text }) => text)).toEqual([
      'title\nOptional title for the enum field.',
      'description\nOptional description for the enum field.',
      'oneOf\nArray of enum options with values and display labels.',
      'oneOf.const\nThe enum value.',
      'oneOf.title\nDisplay label for this option.',
      'default\nOptional default value.',
    ]);
  });

  it('hang from the page when they have no categories, and have no anchors without a page', () => {
    const sections = read(fixtureText('markdown/mcp-schema-2024-11-05.txt'), { hasAnchors: false });
    expect(sections.map(({ heading, level, parent }) => [level, heading, parent])).toEqual([
      [1, 'Schema Reference', undefined],
      [2, 'JSONRPCMessage', 'schema'],
      [2, 'LATEST_PROTOCOL_VERSION', 'schema'],
      [2, 'JSONRPC_VERSION', 'schema'],
      [2, 'ProgressToken', 'schema'],
      [2, 'Cursor', 'schema'],
      [2, 'Request', 'schema'],
      [2, 'PARSE_ERROR', 'schema'],
      [2, 'INVALID_REQUEST', 'schema'],
      [2, 'METHOD_NOT_FOUND', 'schema'],
      [2, 'INVALID_PARAMS', 'schema'],
      [2, 'INTERNAL_ERROR', 'schema'],
    ]);
    expect(sections.filter(({ anchor, url }) => anchor !== undefined || url !== URL)).toEqual([]);
    expect(named(sections, 'Request').blocks.at(-1)?.terms).toEqual(['params._meta.progressToken']);
  });

  it('come after the comment of the file, which is the page itself', () => {
    const sections = read(fixtureText('markdown/tasks-schema.txt'), { title: 'schema.ts' });
    expect(sections[0]).toEqual({
      id: 'schema',
      heading: 'schema.ts',
      level: 1,
      role: 'body',
      informative: false,
      url: URL,
      blocks: [
        {
          kind: 'paragraph',
          text: 'MCP Tasks Extension Schema (spec.types.ts) Extension Identifier: io.modelcontextprotocol/tasks',
        },
        {
          kind: 'paragraph',
          text: 'This file contains pure TypeScript interface definitions for the MCP Tasks extension. These types are the source of truth and are used to generate Zod schemas via ts-to-zod.',
        },
        {
          kind: 'list_item',
          depth: 1,
          text: 'Use @description JSDoc tags to generate .describe() calls on schemas',
        },
        {
          kind: 'list_item',
          depth: 1,
          text: 'This released snapshot is immutable; make changes in schema/draft/ instead',
        },
        { kind: 'paragraph', text: 'https://modelcontextprotocol.io/seps/2663-tasks-extension' },
      ],
    });
    expect(sections.slice(1).map(({ heading, id }) => [heading, id])).toEqual([
      ['tasks', 'schema#tasks'],
      ['TaskStatus', 'schema#taskstatus'],
      ['Task', 'schema#task'],
    ]);
  });

  // What `cancelled` means is lost, here and in MCP 2025-11-25. A comment on the line on which a type ends belongs to that type.
  it('keep the comment that stands behind their last semicolon', () => {
    const sections = read(fixtureText('markdown/tasks-schema.txt'));
    expect(named(sections, 'TaskStatus').blocks[1]?.text).toBe(`export type TaskStatus =
  | "working" // The request is currently being processed
  | "input_required" // The task is waiting for input (e.g., elicitation or sampling)
  | "completed" // The request completed successfully and results are available
  | "failed" // The associated request failed due to a JSON-RPC error during execution
  | "cancelled"; // The request was cancelled before completion`);
  });

  it('do not take a comment behind the statement before them', () => {
    const texts = (source: string) =>
      read(source)
        .slice(1)
        .map(({ blocks }) => blocks.map(({ text }) => text));
    expect(texts('export type A = 1; // about A\nexport type B = 2;')).toEqual([
      ['export type A = 1; // about A'],
      ['export type B = 2;'],
    ]);
    expect(texts('export type A = 1; /* one */ // two\n// three\nexport type B = 2;')).toEqual([
      ['export type A = 1; /* one */ // two'],
      ['three', 'export type B = 2;'],
    ]);
    // Of a statement that is no type, it goes with the statement. A doc comment belongs to what follows.
    expect(texts('import x from "x"; // one\nexport type B = 2;')).toEqual([
      ['export type B = 2;'],
    ]);
    expect(texts('export type A = 1; /** about B */\nexport type B = 2;')[1]).toEqual([
      'about B',
      'export type B = 2;',
    ]);
  });
});

describe('every word of a file of types', () => {
  /** A comment that heads a group of types. */
  const GROUPS = /^\/\*(?: .* \*\/\n(?=\n|\/\*\*)|\n[\s\S]*?\*\/\n\n)/gm;

  it.each([
    ['mcp-schema-2026-07-28.txt', [GROUPS]],
    ['mcp-schema-2025-11-25.txt', [/^\/\/ eslint.*$/gm]],
    ['mcp-schema-2024-11-05.txt', []],
    ['tasks-schema.txt', [GROUPS]],
  ])('of %s is in its text or its code, and no word twice', (name, leftOut) => {
    const text = fixtureText(`markdown/${name}`);
    const words = typeWords(text, leftOut);
    expect(words.length).toBeGreaterThan(90);
    expect(wordsOfTypes(read(text))).toEqual(words);
  });
});

describe('a declaration', () => {
  it('ends at its semicolon, whatever stands in strings, comments, and brackets before it', () => {
    const texts = [
      `export type A = "a;}" | 'b"{' | \`c;\n\${d}}\`;`,
      'export type B =\n  // one; "two\n  | { a: 1; b: 2 } /* three; } */\n  | "it\\"s;";',
      'export type C<T extends string> = (a: T, b: { c: 1; }) => Array<Map<T, [1, 2]>>;',
      'export const D = 1 < 2 ? { a: 1 } : 3 > 4;',
    ];
    const sections = read(texts.join('\n\n'));
    expect(sections.slice(1).map(({ blocks }) => blocks.map(({ text }) => text))).toEqual(
      texts.map((text) => [text]),
    );
  });

  it('ends at its closing brace when it is an interface, a class, a function, or an enumeration', () => {
    const texts = [
      'export interface A<T = { a: 1 }> extends B<{ b: 2 }> {\n  c: { d: 1 };\n}',
      'export interface E {}',
      'export enum F {\n  G = 1 << 2,\n  H,\n}',
      'export const enum I { J }',
      'export default class K { l = 1; }',
      'export declare namespace M { type N = 1; }',
      'export async function o(p: { q: 1 }): Promise<void> { return; }',
    ];
    const sections = read(texts.join('\n'));
    expect(sections.slice(1).map(({ blocks, heading }) => [heading, blocks[0]?.text])).toEqual(
      ['A', 'E', 'F', 'I', 'K', 'M', 'o'].map((name, i) => [name, texts[i]]),
    );
  });

  it('is left out when it exports nothing by a name, and does not take the next one with it', () => {
    const text = [
      'import type { A } from "./a.js";',
      'type Hidden = { /** no */ a: 1 };',
      'export { A as B };',
      'export * from "./b.js";',
      '/** c */\nexport type C = 1;',
    ].join('\n');
    expect(
      read(text).map(({ blocks, heading }) => [heading, ...blocks.map(({ text: t }) => t)]),
    ).toEqual([['Schema Reference'], ['C', 'c', 'export type C = 1;']]);
  });

  it('has an id of its own, without regard to case', () => {
    const ids = (sections: ParsedSection[]) => sections.map(({ id }) => id);
    const text =
      'export type Tool = 1;\nexport type TOOL = 2;\n/** @category Tool */\nexport type X = 3;';
    expect(ids(read(text))).toEqual([
      'schema',
      'schema#tool',
      'schema#tool~2',
      'schema#tool~3',
      'schema#x',
    ]);
    const unique = markdownIds();
    unique('schema');
    expect(
      ids(
        readTypes(
          { hasAnchors: false, id: 'schema', title: '', url: URL, text: 'export type A = 1;' },
          unique,
        ),
      ),
    ).toEqual(['schema~2', 'schema#a']);
  });

  it('is the same with any line ends', () => {
    const text = '/** a\n *\n * b */\nexport interface A {\n  /** c */\n  d: 1;\n}\n';
    expect(read(text.replaceAll('\n', '\r\n'))).toEqual(read(text));
    expect(read(text)[1]?.blocks.map((block) => block.text)).toEqual([
      'a',
      'b',
      'export interface A {\n  d: 1;\n}',
      'd\nc',
    ]);
  });

  it('goes under the first section of its category, wherever it stands', () => {
    const type = (name: string, category: string) =>
      `/** @category ${category} */\nexport type ${name} = 1;`;
    const text = [type('A', '`x/y`'), type('B', 'Z'), 'export type C = 1;', type('D', 'x/y')].join(
      '\n',
    );
    expect(read(text).map(({ heading, parent }) => [heading, parent])).toEqual([
      ['Schema Reference', undefined],
      ['x/y', 'schema'],
      ['A', 'schema#x/y'],
      ['D', 'schema#x/y'],
      ['Z', 'schema'],
      ['B', 'schema#z'],
      ['C', 'schema'],
    ]);
  });
});

describe('the comments of a declaration', () => {
  it('are the last one above it, and the lines that no empty line parts from it', () => {
    const text = [
      '// gone',
      '',
      '/* a group */',
      '',
      '/** the type */',
      '',
      '// one',
      '// biome-ignore lint: no',
      '// @ts-expect-error',
      '// two',
      'export type A = 1;',
    ].join('\n');
    expect(blocksOf(text).map(({ text: t }) => t)).toEqual([
      'one two',
      'the type',
      'export type A = 1;',
    ]);
  });

  it('are none when all that stands above is the heading of a group', () => {
    const texts = (text: string) => blocksOf(text).map(({ text: t }) => t);
    expect(texts('/* a group */\n\nexport type A = 1;')).toEqual(['export type A = 1;']);
    expect(texts('/* the type */\nexport type A = 1;')).toEqual(['the type', 'export type A = 1;']);
    expect(texts('/** the type */\n\nexport type A = 1;')).toEqual([
      'the type',
      'export type A = 1;',
    ]);
  });

  it('are read as Markdown, with a tag in a piece of code left as it is', () => {
    const text = [
      '/**',
      ' * One *two*:',
      ' * - three',
      ' * - four',
      ' *',
      ' * ```ts',
      ' *   @five()',
      ' * ```',
      ' *',
      ' * six',
      ' * @default "a"',
      ' *   b',
      ' * @internal',
      ' * @example seven',
      ' * eight',
      ' */',
      'export type A = 1;',
    ].join('\n');
    expect(blocksOf(text)).toEqual([
      { kind: 'paragraph', text: 'One two:' },
      { kind: 'list_item', depth: 1, text: 'three' },
      { kind: 'list_item', depth: 1, text: 'four' },
      { kind: 'code', language: 'ts', text: '  @five()' },
      { kind: 'paragraph', text: 'six' },
      { kind: 'paragraph', text: '@default "a" b' },
      { kind: 'code', language: 'typescript', text: 'export type A = 1;' },
    ]);
  });

  it('keep a tag without words as it is written', () => {
    expect(
      blocksOf('/** a\n * @deprecated\n * @see */\nexport type A = 1;').map(({ text }) => text),
    ).toEqual(['a', '@deprecated', '@see', 'export type A = 1;']);
  });

  it('warn of a deprecated type with every block of the tag, but for code', () => {
    const text =
      '/**\n * @deprecated Use {@link B}.\n * - now\n * ```\n * b\n * ```\n */\nexport type A = 1;';
    expect(blocksOf(text).slice(0, 3)).toEqual([
      { kind: 'note', label: 'warning', text: 'Use B.' },
      { kind: 'list_item', depth: 1, label: 'warning', text: 'now' },
      { kind: 'code', text: 'b' },
    ]);
  });

  it.each([
    ['{@link Tool}', 'Tool'],
    ['{@link CallToolRequest | tools/call}', 'tools/call'],
    ['{@link Tool|a tool}', 'a tool'],
    ['{@link Tool a tool}', 'a tool'],
    ['{@link https://example.org/a b c}', 'b c'],
    ['{@linkcode Tool.name}', 'Tool.name'],
    ['{@includeCode ./a.json}', '{@includeCode ./a.json}'],
  ])('show %s as %j', (link, words) => {
    expect(blocksOf(`/** see ${link}. */\nexport type A = 1;`)[0]?.text).toBe(`see ${words}.`);
  });

  it('show a link of 512 characters as words, and leave a longer one as it is written', () => {
    const shown = (length: number) =>
      blocksOf(`/** {@link A ${'x'.repeat(length - 2)}} */\nexport type A = 1;`)[0]?.text;
    expect(shown(512)).toBe('x'.repeat(510));
    expect(shown(513)).toBe(`{@link A ${'x'.repeat(511)}}`);
  });
});

describe('the members of a declaration', () => {
  it('have their paths at any depth, through generics, unions, and functions', () => {
    const text = `export interface A {
  /** 1 */
  readonly b: string;
  /** 2 */
  readonly: boolean;
  /** 3 */
  'c-d'?: Record<string, { /** 4 */ e: 1 }>;
  /** 5 */
  [key: string]: unknown;
  f: | { /** 6 */ kind: "x"; g: { h: { /** 7 */ i: 1 }[] } } | null;
  j(k: number): { /** 8 */ l: 1 };
  /** 9 */
  m: 1, /** 10 */ n: 2;
}`;
    expect(pathsOf(text)).toEqual([
      'b',
      'readonly',
      'c-d',
      'c-d.e',
      '[key: string]',
      'f.kind',
      'f.g.h.i',
      'j.l',
      'm',
      'n',
    ]);
    expect(
      blocksOf(text)
        .filter(({ kind }) => kind === 'definition')
        .map(({ text: t }) => t.split('\n')[1]),
    ).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
  });

  it('begin with their name alone when the comment begins with a list or code', () => {
    const text = 'export interface A {\n  /**\n   * - b\n   * - c\n   */\n  d: 1;\n}';
    expect(blocksOf(text).slice(1)).toEqual([
      { kind: 'definition', terms: ['d'], text: 'd' },
      { kind: 'list_item', depth: 1, text: 'b' },
      { kind: 'list_item', depth: 1, text: 'c' },
    ]);
  });

  it('lose no comment that belongs to no member', () => {
    expect(blocksOf('export interface A {\n  b: 1;\n  /** More will come. */\n}')).toEqual([
      { kind: 'code', language: 'typescript', text: 'export interface A {\n  b: 1;\n}' },
      { kind: 'paragraph', text: 'More will come.' },
    ]);
  });

  it('leave no gaps in the code where their comments were', () => {
    const text = `export interface A {
  /** 1 */

  b: 1; /** 2 */

  /**
   * 3
   */
  c: 2;

  /** 4 */

  /* kept */
  d: 3;
}`;
    expect(codeOf(text)).toBe(`export interface A {
  b: 1; 

  c: 2;

  /* kept */
  d: 3;
}`);
  });
});

describe('a file that cannot be read whole', () => {
  it.each([
    ['in a type', 'export type A = 1;\nexport type B = { c: 1'],
    ['before the end of a statement', 'export type A = 1'],
    ['in a comment', 'export type A = 1;\n/** b'],
    ['in a template', 'export type A = `b'],
  ])('is refused when it stops %s', (_, text) => {
    expect(() => read(text)).toThrow(expect.objectContaining(unavailable));
  });

  it('is refused without a type in it', () => {
    expect(() => read('')).toThrow(expect.objectContaining(unavailable));
    expect(() => read('<!doctype html>\n<title>404</title>;')).toThrow(
      expect.objectContaining(unavailable),
    );
  });

  it('may have 100 brackets open, and no more', () => {
    const nested = (depth: number) => `export type A = ${'['.repeat(depth)}1${']'.repeat(depth)};`;
    expect(codeOf(nested(100))).toBe(nested(100));
    expect(() => read(nested(101))).toThrow(expect.objectContaining(unavailable));
  });
});
