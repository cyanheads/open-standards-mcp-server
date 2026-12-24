/**
 * @fileoverview Calls that follow from one another: the call that a notice names, and the next page of a list whose documents have changed meanwhile.
 * @module tests/mcp-server/tools/chains
 */

import './tool-env.js';

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, vi } from 'vitest';
import type { ParsedSection } from '../../../src/domain/model.js';
import { standardsFindDefinitions } from '../../../src/mcp-server/tools/definitions/standards-find-definitions.tool.js';
import { standardsGetSections } from '../../../src/mcp-server/tools/definitions/standards-get-sections.tool.js';
import { standardsSearchDocuments } from '../../../src/mcp-server/tools/definitions/standards-search-documents.tool.js';
import { standardsSearchSections } from '../../../src/mcp-server/tools/definitions/standards-search-sections.tool.js';
import { getServices } from '../../../src/services/services.js';
import { call, refusal } from './read-back.js';
import { GENERAL_HINTS, read } from './read-sections.js';
import { SERVICE_UNAVAILABLE, shelf } from './shelf.js';
import { DAY_MS, type FakeLists, listed, NOW, section, startTools, textOf } from './tool-world.js';

describe('a search for a citation', () => {
  it.each([
    'RFC 9110 §15.6.4',
    'rfc9110, section 15.6.4',
    'https://www.rfc-editor.org/rfc/rfc9110.html#section-15.6.4',
  ])('leads from %s to the call that returns the passage', async (query) => {
    await startTools(shelf());
    const { notice } = await call(standardsSearchSections, { query });
    const named = notice.flatMap((line) => {
      const said = /^"(.+)" is a citation\. (\w+) with (\w+) set to it returns that section\.$/;
      const [, value = '', tool, argument = ''] = said.exec(line) ?? [];
      return tool === undefined ? [] : [{ tool, input: { [argument]: value } }];
    });
    expect(named).toEqual([{ tool: standardsGetSections.name, input: { document: query } }]);

    const { s } = await read({ document: named[0]?.input.document ?? '' });
    expect(s.document).toBe('RFC9110');
    expect(s.sections).toHaveLength(1);
    expect(s.sections[0]).toMatchObject({
      section: '15.6.4',
      heading: '503 Service Unavailable',
      url: 'https://text.test/#section-15.6.4',
      block_count: 2,
    });
    expect(s.sections[0]?.blocks[0]).toEqual({
      kind: 'paragraph',
      text: SERVICE_UNAVAILABLE,
      anchor: 'section-15.6.4-1',
      informative: false,
    });
    expect([s.not_found, s.left_out]).toEqual([[], []]);
  });
});

describe('a cursor, once a document has changed since the first page', () => {
  const REFUSED = {
    code: JsonRpcErrorCode.InvalidParams,
    reason: 'invalid_cursor',
    message:
      'Documents that this search goes through have changed since the first page, and the rest of the list would leave results out.',
    hint: GENERAL_HINTS.invalid_cursor,
  };

  it('is refused by the search for documents, when one has another title', async () => {
    const titled = (title: string) => [
      listed('w3c', 'one', 'Zebra One', { published: '2021' }),
      listed('w3c', 'two', title, { published: '2022' }),
      listed('w3c', 'three', 'Zebra Three', { published: '2023' }),
    ];
    const lists: FakeLists = { w3c: { bodies: ['w3c'], entries: titled('Zebra Two') } };
    await startTools(lists);
    const input = { query: 'zebra', sort: 'newest', limit: 1 } as const;
    const ids = async (cursor?: string) => {
      const { s } = await call(standardsSearchDocuments, {
        ...input,
        ...(cursor !== undefined && { cursor }),
      });
      return { cursor: s.next_cursor, ids: s.results.map(({ id }) => id), total: s.total };
    };
    const first = await ids();
    expect(first).toMatchObject({ ids: ['three'], total: 3 });
    expect(await ids(first.cursor)).toMatchObject({ ids: ['two'], total: 3 });

    Object.assign(lists.w3c ?? {}, { entries: titled('Horse Two') });
    vi.setSystemTime(NOW + DAY_MS);
    const reread = new Promise((resolve) => getServices().catalog.onListChange(resolve));
    // A later page reads no list. Another call finds that it is due, and doesn't wait for it.
    expect(await ids(first.cursor)).toMatchObject({ ids: ['two'], total: 3 });
    expect(await ids()).toMatchObject({ ids: ['three'], total: 3 });
    await reread;

    expect(await refusal(standardsSearchDocuments, { ...input, cursor: first.cursor })).toEqual(
      REFUSED,
    );
    // Without the cursor, as the hint says, the list begins again.
    const again = await ids();
    expect(again).toMatchObject({ ids: ['three'], total: 2 });
    expect(await ids(again.cursor)).toEqual({ cursor: undefined, ids: ['one'], total: 2 });
  });

  it('is refused by the search for definitions, when one of them has gone', async () => {
    const defining = (id: string, terms: string[]): ParsedSection =>
      section(id, `Terminology ${id}`, [
        { kind: 'definition', terms, text: `${terms.join('\n')}\nAs section ${id} has it.` },
      ]);
    const text = (second: string[]) =>
      textOf('whatwg-fetch', [
        defining('1', ['client']),
        defining('2', second),
        defining('3', ['client']),
      ]);
    const lists: FakeLists = {
      whatwg: {
        bodies: ['whatwg'],
        entries: [listed('whatwg', 'whatwg-fetch', 'Fetch Standard')],
        texts: { 'whatwg-fetch': text(['client']) },
      },
    };
    const world = await startTools(lists);
    const input = { term: 'client', documents: ['whatwg-fetch'], limit: 1 };
    const sections = async (cursor?: string) => {
      const { s } = await call(standardsFindDefinitions, {
        ...input,
        ...(cursor !== undefined && { cursor }),
      });
      const places = s.definitions.map((row) => row.section);
      return { cursor: s.next_cursor, sections: places, total: s.total };
    };
    const first = await sections();
    expect(first).toMatchObject({ sections: ['1'], total: 3 });
    expect(await sections(first.cursor)).toMatchObject({ sections: ['2'], total: 3 });

    Object.assign(lists.whatwg ?? {}, { texts: { 'whatwg-fetch': text(['server']) } });
    vi.setSystemTime(NOW + 2 * DAY_MS);
    // A later page reads nothing. Another call does, and stores the new text.
    expect(await sections(first.cursor)).toMatchObject({ sections: ['2'], total: 3 });
    const again = await sections();
    expect(again).toMatchObject({ sections: ['1'], total: 2 });
    expect(world.asked.filter((what) => what === 'read whatwg-fetch')).toHaveLength(2);

    expect(await refusal(standardsFindDefinitions, { ...input, cursor: first.cursor })).toEqual(
      REFUSED,
    );
    expect(await sections(again.cursor)).toEqual({ cursor: undefined, sections: ['3'], total: 2 });
  });
});
