/**
 * @fileoverview Seven questions a reader brings to a standard, put to the built server over STDIO, which reads the publishers' sites for the answers. Each expected fact was read on the publisher's page. Run it with `bun run test:live`: the default run leaves it out.
 * @module tests/live/answers
 */

import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from '@cyanheads/mcp-ts-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ENTRY_POINT = fileURLToPath(new URL('../../dist/index.js', import.meta.url));

const Reply = z.object({
  id: z.number(),
  error: z.object({ message: z.string() }).optional(),
  result: z.record(z.string(), z.unknown()).optional(),
});

const ToolResult = z.object({
  content: z.array(z.object({ text: z.string() })),
  isError: z.boolean().optional(),
  structuredContent: z.record(z.string(), z.unknown()).optional(),
});

/** The server as a client starts it: a process of its own, spoken to over its standard streams. */
class ServerProcess {
  readonly #child: ChildProcessWithoutNullStreams;
  readonly #waiting = new Map<number, PromiseWithResolvers<Record<string, unknown>>>();
  #lastId = 0;
  #log = '';

  /** @param folder Holds the database and the logs. It is the working directory too, so that no `.env` is read. */
  constructor(folder: string) {
    this.#child = spawn(process.execPath, [ENTRY_POINT], {
      cwd: folder,
      env: {
        HOME: folder,
        LOGS_DIR: join(folder, 'logs'),
        MCP_TRANSPORT_TYPE: 'stdio',
        STANDARDS_DATA_DIR: join(folder, 'data'),
        STANDARDS_INDEX: 'off',
      },
    });
    this.#child.stderr.setEncoding('utf8').on('data', (text: string) => {
      this.#log += text;
    });
    let rest = '';
    // The encoding keeps a character whole that two chunks share.
    this.#child.stdout.setEncoding('utf8').on('data', (text: string) => {
      const lines = (rest + text).split('\n');
      rest = lines.pop() ?? '';
      for (const line of lines) this.#take(line);
    });
    this.#child.on('exit', (code) => {
      for (const { reject } of this.#waiting.values()) {
        reject(new Error(`The server ended with code ${code}.\n${this.#log}`));
      }
      this.#waiting.clear();
    });
  }

  #take(line: string): void {
    // A notification has no id and is of no use here.
    const reply = Reply.safeParse(JSON.parse(line));
    if (!reply.success) return;
    const { error, id, result } = reply.data;
    const waiter = this.#waiting.get(id);
    this.#waiting.delete(id);
    if (result) waiter?.resolve(result);
    else waiter?.reject(new Error(error?.message ?? line));
  }

  #send(message: object): void {
    this.#child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  }

  #request(method: string, params: object): Promise<Record<string, unknown>> {
    const waiter = Promise.withResolvers<Record<string, unknown>>();
    this.#lastId += 1;
    this.#waiting.set(this.#lastId, waiter);
    this.#send({ id: this.#lastId, method, params });
    return waiter.promise;
  }

  async initialize(): Promise<void> {
    await this.#request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'live-test', version: '0' },
    });
    this.#send({ method: 'notifications/initialized' });
  }

  /**
   * Calls one tool and returns its structured content.
   *
   * @throws Error with the tool's own text when the call failed.
   */
  async ask(name: string, args: object): Promise<Record<string, unknown>> {
    const { content, isError, structuredContent } = ToolResult.parse(
      await this.#request('tools/call', { name, arguments: args }),
    );
    if (isError || !structuredContent) throw new Error(content.map(({ text }) => text).join('\n'));
    return structuredContent;
  }

  /** Ends the server as a client does, by closing its input. */
  async stop(): Promise<void> {
    const ended = once(this.#child, 'exit');
    this.#child.stdin.end();
    await ended;
  }
}

describe('answers from the publishers', () => {
  let folder: string;
  let server: ServerProcess;

  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'standards-live-'));
    server = new ServerProcess(folder);
    await server.initialize();
  });

  afterAll(async () => {
    await server.stop();
    await rm(folder, { recursive: true });
  });

  it('finds the rule on automatic retries of HTTP requests, away from the section on 503', async () => {
    const { statements } = await server.ask('standards_list_requirements', {
      document: 'RFC 9110',
      contains: 'retry',
    });

    expect(statements).toContainEqual(
      expect.objectContaining({
        section: '9.2.2',
        strength: 'should_not',
        text: 'A client SHOULD NOT automatically retry a request with a non-idempotent method unless it has some means to know that the request semantics are actually idempotent, regardless of the method, or some means to detect that the original request was never applied.',
      }),
    );
  });

  it('says that RFC 2616 §10.5.4 and RFC 8446 were replaced, and by what', async () => {
    const { documents, references } = await server.ask('standards_get_documents', {
      references: ['RFC 2616 §10.5.4', 'RFC 8446'],
    });

    expect(references).toMatchObject([
      {
        outcome: 'found',
        is_current: false,
        section: {
          heading: '503 Service Unavailable',
          current_sections: [{ document: 'RFC9110', section: '15.6.4', matched_by: 'heading' }],
        },
      },
      { outcome: 'found', is_current: false },
    ]);
    expect(documents).toContainEqual(
      expect.objectContaining({
        id: 'RFC8446',
        currency: expect.objectContaining({
          superseded_by: [expect.objectContaining({ document: 'RFC9846' })],
        }),
      }),
    );
  });

  it('lists the nine criteria that WCAG 2.2 added and the one it withdrew', async () => {
    const answer = await server.ask('standards_compare_versions', {
      old: 'WCAG 2.1',
      detail: 'statements',
      limit: 300,
    });
    const { rows } = z
      .object({
        rows: z.array(
          z.object({
            change: z.string(),
            old: z.object({ heading: z.string(), withdrawn: z.boolean() }).optional(),
            new: z.object({ heading: z.string(), withdrawn: z.boolean() }).optional(),
            statements_added: z.array(z.object({ requirement_id: z.string() })).optional(),
            statements_removed: z.array(z.object({ requirement_id: z.string() })).optional(),
          }),
        ),
      })
      .parse(answer);

    const added = rows
      .filter(({ change }) => change === 'added')
      .flatMap((row) =>
        (row.statements_added ?? []).map(
          ({ requirement_id: id }) => `${id} ${row.new?.heading ?? ''}`,
        ),
      );
    expect(added).toEqual([
      '2.4.11 Focus Not Obscured (Minimum)',
      '2.4.12 Focus Not Obscured (Enhanced)',
      '2.4.13 Focus Appearance',
      '2.5.7 Dragging Movements',
      '2.5.8 Target Size (Minimum)',
      '3.2.6 Consistent Help',
      '3.3.7 Redundant Entry',
      '3.3.8 Accessible Authentication (Minimum)',
      '3.3.9 Accessible Authentication (Enhanced)',
    ]);
    expect(rows.filter((row) => row.new?.withdrawn)).toEqual([
      {
        change: 'changed',
        old: { heading: 'Parsing', withdrawn: false },
        new: { heading: 'Parsing (Obsolete and removed)', withdrawn: true },
        statements_added: [],
        statements_removed: [{ requirement_id: '4.1.1' }],
      },
    ]);
  });

  it('reads SP 800-53 AC-2(3) as Rev. 5 prints it, with its parameters', async () => {
    const { document, sections } = await server.ask('standards_get_sections', {
      document: 'SP 800-53 AC-2(3)',
    });

    expect(document).toBe('SP800-53r5');
    expect(sections).toMatchObject([
      {
        heading: 'Disable Accounts',
        blocks: [
          {
            text: 'Disable accounts within [Assignment: organization-defined time period] when the accounts:',
          },
          { marker: '(a)', text: 'Have expired;' },
          { marker: '(b)', text: 'Are no longer associated with a user or individual;' },
          { marker: '(c)', text: 'Are in violation of organizational policy; or' },
          {
            marker: '(d)',
            text: 'Have been inactive for [Assignment: organization-defined time period].',
          },
          { informative: true },
        ],
      },
    ]);
  });

  it('reads what an MQTT 5.0 server does with a second CONNECT', async () => {
    const { sections } = await server.ask('standards_get_sections', {
      document: 'MQTT 5.0',
      sections: ['MQTT-3.1.0-2'],
    });

    expect(sections).toMatchObject([
      {
        section: '3.1',
        blocks: [
          {
            requirements: [
              {
                id: 'MQTT-3.1.0-2',
                text: 'The Server MUST process a second CONNECT packet sent from a Client as a Protocol Error and close the Network Connection',
              },
            ],
          },
        ],
      },
    ]);
  });

  it("finds Fetch's own definition of a CORS-preflight request", async () => {
    const { definitions } = await server.ask('standards_find_definitions', {
      term: 'CORS-preflight request',
    });

    expect(definitions).toContainEqual(
      expect.objectContaining({
        document: 'whatwg-fetch',
        anchor: 'cors-preflight-request',
        basis: 'marked',
        text: expect.stringMatching(
          /^A CORS-preflight request is a CORS request that checks to see if the CORS protocol is understood\./,
        ),
      }),
    );
  });

  // The answer changes on the day the draft becomes an RFC or expires.
  it('says that Idempotency-Key is an Internet-Draft of the HTTPAPI group and no standard yet', async () => {
    const { results } = await server.ask('standards_search_documents', {
      query: 'Idempotency-Key',
    });

    expect(results).toContainEqual(
      expect.objectContaining({
        id: 'draft-ietf-httpapi-idempotency-key-header',
        group: 'httpapi',
        is_draft: true,
        status: 'Active',
      }),
    );
  });
});
