/**
 * @fileoverview The arguments that several tools share, sent the ways people and clients write them, through a tool that gives back what it was handed.
 * @module tests/mcp-server/tools/wire/inputs
 */

import '../tool-env.js';

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { describe, expect, it } from 'vitest';
import {
  bodiesInput,
  choice,
  cursorInput,
  flag,
  optionalChoice,
  optionalReferences,
  optionalText,
  references,
  versionInput,
} from '../../../../src/mcp-server/tools/wire/inputs.js';
import { limitInput } from '../../../../src/mcp-server/tools/wire/limits.js';

const echo = tool('echo', {
  description: 'Gives back what the handler gets.',
  input: z.object({
    needed: references(3, 'Citations.').optional(),
    text: optionalText('Text.'),
    version: versionInput(),
    cursor: cursorInput(),
    bodies: bodiesInput('Publishers.'),
    documents: optionalReferences(3, 'Citations.'),
    sort: optionalChoice(['relevance', 'newest'], 'Order.'),
    errata: choice(['accepted', 'all', 'none'], 'accepted', 'Errata.'),
    flag: flag(true, 'Yes or no.'),
    limit: limitInput({ cap: 100, standard: 10 }, 'rows'),
  }),
  output: z.object({ got: z.string().describe('The arguments as JSON.') }),
  handler: (input) => ({ got: JSON.stringify(input) }),
  format: ({ got }) => [{ type: 'text', text: got }],
});

const STANDARD = { errata: 'accepted', flag: true, limit: 10 };

/** The arguments as the handler gets them, or the error. */
async function send(input: Record<string, unknown>) {
  const { isError, structuredContent } = await runToolContract(echo, input as never);
  const { error, got: read = '{}' } = structuredContent as {
    error?: { code: number; message: string };
    got?: string;
  };
  return { isError, error, all: JSON.parse(read) as Record<string, unknown> };
}

/** What the handler gets of the fields that were sent. */
async function got(input: Record<string, unknown>): Promise<unknown> {
  const { all, error } = await send(input);
  if (error) throw new Error(error.message);
  return Object.fromEntries(Object.entries(all).filter(([name]) => name in input));
}

describe('blanks', () => {
  it('count as not given in every field', async () => {
    const names = ['text', 'version', 'cursor', 'bodies', 'documents', 'sort'];
    for (const blank of ['', ' \n\t ']) {
      expect(
        (
          await send(
            Object.fromEntries([...names, 'errata', 'flag', 'limit'].map((name) => [name, blank])),
          )
        ).all,
      ).toEqual(STANDARD);
    }
    expect((await send({ bodies: [], documents: ['', '  '] })).all).toEqual(STANDARD);
  });

  it('leave a list that is needed empty, for the tool to refuse', async () => {
    expect(await got({ needed: [' ', ''] })).toEqual({ needed: [] });
    expect(await got({ needed: ' ' })).toEqual({ needed: [] });
  });
});

describe('readings', () => {
  it.each<[sent: Record<string, unknown>, read: Record<string, unknown>]>([
    [{ text: '  two words ' }, { text: 'two words' }],
    [
      { documents: ['RFC 9110', ' RFC 9110 ', 'rfc9110', ''] },
      { documents: ['RFC 9110', 'rfc9110'] },
    ],
    [{ documents: 'RFC 9110' }, { documents: ['RFC 9110'] }],
    [{ documents: '["RFC 9110", "WCAG 2.2"]' }, { documents: ['RFC 9110', 'WCAG 2.2'] }],
    [{ documents: '[RFC9110]' }, { documents: ['[RFC9110]'] }],
    [{ needed: ' [RFC9110] ' }, { needed: ['[RFC9110]'] }],
    [{ bodies: 'rfc' }, { bodies: ['ietf'] }],
    [{ bodies: 'RFCs, W3C\nwcag' }, { bodies: ['ietf', 'w3c'] }],
    [{ bodies: '["TC39","ECMAScript","ecma"]' }, { bodies: ['ecma'] }],
    [
      { bodies: ['FIPS', 'oidc', 'JSON Schema', 'json-schema', ' '] },
      { bodies: ['nist', 'openid', 'json-schema'] },
    ],
    [{ sort: ' Newest ' }, { sort: 'newest' }],
    [{ errata: 'ALL' }, { errata: 'all' }],
    [{ flag: false }, { flag: false }],
    [{ flag: ' FALSE ' }, { flag: false }],
    [{ flag: 'true' }, { flag: true }],
    [{ limit: '25' }, { limit: 25 }],
    [{ limit: ' 7 ' }, { limit: 7 }],
    [{ limit: 1e20 }, { limit: 1e20 }],
    [{ limit: 101 }, { limit: 101 }],
  ])('%j', async (sent, read) => {
    expect(await got(sent)).toEqual(read);
  });
});

describe('refusals', () => {
  it.each<[sent: Record<string, unknown>, field: string]>([
    // One citation or two: nobody can tell.
    [{ documents: 'RFC 9110, RFC 9112' }, 'documents'],
    [{ needed: 'RFC 9110\nRFC 9112' }, 'needed'],
    [{ documents: ['1', '2', '3', '4'] }, 'documents'],
    [{ bodies: ['iso'] }, 'bodies'],
    [{ bodies: ['constructor'] }, 'bodies'],
    [{ sort: 'oldest' }, 'sort'],
    [{ errata: 'some' }, 'errata'],
    [{ flag: 'yes' }, 'flag'],
    [{ flag: 1 }, 'flag'],
    [{ limit: 0 }, 'limit'],
    [{ limit: -1 }, 'limit'],
    [{ limit: 2.5 }, 'limit'],
    [{ limit: '2.5' }, 'limit'],
    [{ limit: 'ten' }, 'limit'],
    [{ limit: '0x10' }, 'limit'],
    [{ limit: '1e3' }, 'limit'],
  ])('%j', async (sent, field) => {
    const { error, isError } = await send(sent);
    expect(isError).toBe(true);
    expect(error?.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(error?.message).toContain(`echo: ${field}`);
  });

  it('takes the most there may be, repeats not counted', async () => {
    expect(await got({ documents: ['1', '2', '3', '3', ' '] })).toEqual({
      documents: ['1', '2', '3'],
    });
  });
});
