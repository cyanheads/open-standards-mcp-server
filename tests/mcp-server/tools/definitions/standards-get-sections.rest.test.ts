/**
 * @fileoverview What standards_get_sections does at its edges: a text that went to a document nobody here has, a list that could not be read, a page that is stored already, and headings and pages as they are printed.
 * @module tests/mcp-server/tools/definitions/standards-get-sections.rest.test
 */

import '../tool-env.js';
import { describe, expect, it } from 'vitest';
import type { ParsedSection } from '../../../../src/domain/model.js';
import { alone, ids, read, texts } from '../read-sections.js';
import { shelf } from '../shelf.js';
import { type FakeLists, listed, section, startTools, stock, textOf } from '../tool-world.js';

describe('where a text is now', () => {
  it('is not checked when it was replaced by a document outside the catalog, which is named', async () => {
    const lists = shelf();
    lists['ietf-rfc']?.entries?.push(
      listed('ietf', 'RFC1000', 'Old Marks', { aliases: ['RFC 1000'], supersededBy: ['ISO-1'] }),
    );
    await startTools(lists);
    const { notice, s } = await read({ document: 'RFC 1000 §1' });
    expect(s.sections).toHaveLength(1);
    expect(s.sections[0]).not.toHaveProperty('current_sections');
    expect(notice).toEqual([
      'RFC1000 was replaced by ISO-1.',
      'ISO-1 has no text this server can read, so where this text went was not checked.',
    ]);
  });

  it('is where the publisher’s pointer leads, also in another document, and can be read there', async () => {
    const entries = ['SP800-1', 'SP800-2'].map((id) =>
      listed('nist', id, `Controls of ${id}`, { series: id, seriesDefault: true }),
    );
    await startTools({
      nist: {
        bodies: ['nist'],
        entries,
        detail: async (target) =>
          'entry' in target ? entries.find(({ id }) => id === target.entry.id) : undefined,
        texts: {
          'SP800-1': textOf('SP800-1', [
            section('7', 'Moved', [], {
              withdrawn: true,
              replacedBy: [{ document: 'SP800-2', section: '3' }],
            }),
            section('8', 'Stays', ['Here still.']),
          ]),
          // The one of the same heading is another section.
          'SP800-2': textOf('SP800-2', [
            section('1', 'Moved', ['Another of this name.']),
            section('3', 'Kept', ['Here.']),
          ]),
        },
      },
    });
    const { notice, s } = await read({ document: 'SP800-1', sections: ['7', '8'] });
    const [moved, stays] = s.sections;
    expect(moved?.current_sections).toEqual([
      expect.objectContaining({ document: 'SP800-2', section: '3', matched_by: 'publisher' }),
    ]);
    expect(stays).not.toHaveProperty('current_sections');
    expect(notice).toContain('current_sections shows where this text is now.');

    const [to] = moved?.current_sections ?? [];
    const there = await read({ document: to?.document ?? '', sections: [to?.section ?? ''] });
    expect(texts(there)).toEqual(['Here.']);
  });
});

describe('a document without text', () => {
  /** A name that the W3C has, and whose document nobody can read. The list of WHATWG can have it as well, and fails. */
  const kit = (texts: FakeLists[string]['texts']): FakeLists => ({
    w3c: {
      bodies: ['w3c'],
      entries: [listed('w3c', 'kit-1', 'Kit Module', { aliases: ['Kit Module'] })],
      ...(texts && { texts }),
    },
    whatwg: { bodies: ['whatwg'], fails: 'error' },
  });
  const UNREAD = 'The WHATWG list could not be read. It may hold another document with this name.';

  it('is told from one with a text, beside which the list that failed is named', async () => {
    await startTools(kit({}));
    const { notice, s } = await read({ document: 'Kit Module' });
    expect(s.document).toBe('kit-1');
    expect(notice).toEqual([UNREAD]);
  });

  // The name was found while another list could not be read, and the notice names that list. It matters more here, since the other document can be the one with a text.
  it('comes with the same word about the list', async () => {
    await startTools(kit({ 'kit-1': { state: 'unreadable', why: 'no_text' } }));
    const { notice, s } = await read({ document: 'Kit Module' });
    expect([s.document, s.total_blocks]).toEqual(['kit-1', 0]);
    expect(notice).toHaveLength(2);
    expect(notice).toContain(UNREAD);
  });
});

describe('a document kept as several pages', () => {
  /** The publisher sends the pages asked for, and what it was asked for is in `asked`. */
  const pages = () => {
    const asked: (string[] | undefined)[] = [];
    const page = (id: string): ParsedSection[] => [
      section(id, `About ${id}`, [`The page ${id}.`], { level: 1 }),
      section(`${id}#errors`, 'Errors', [`Errors on ${id}.`], {
        level: 2,
        number: '1',
        anchor: 'errors',
        parent: id,
      }),
    ];
    const lists: FakeLists = {
      mcp: {
        bodies: ['mcp'],
        entries: [
          listed('mcp', 'MCP-2025-11-25', 'Model Context Protocol', {
            aliases: ['MCP'],
            series: 'MCP',
            seriesDefault: true,
            version: '2025-11-25',
            pages: ['server/tools', 'server/prompts'].map((id) => ({ id, path: `/${id}` })),
          }),
        ],
        texts: {
          'MCP-2025-11-25': ({ addresses }) => {
            asked.push(addresses?.map(({ value }) => value));
            return textOf('', page('server/tools'), { partial: true });
          },
        },
      },
    };
    return { asked, lists };
  };

  it('is not asked again for a place on a page that is stored', async () => {
    const { asked, lists } = pages();
    await startTools(lists);
    await read({ document: 'MCP', sections: ['server/tools'] });
    const got = await read({ document: 'MCP', sections: ['server/tools#errors'] });
    expect(texts(got)).toEqual(['Errors on server/tools.']);
    expect(asked).toEqual([['server/tools']]);
  });

  // `tools` is `server/tools`, and no other page has that name, so the stored page answers.
  it('is not asked again when the page has its short name', async () => {
    const { asked, lists } = pages();
    await startTools(lists);
    await read({ document: 'MCP', sections: ['server/tools'] });
    const got = await read({ document: 'MCP', sections: ['tools#errors'] });
    expect(texts(got)).toEqual(['Errors on server/tools.']);
    expect(asked).toEqual([['server/tools']]);
  });
});

describe('an address as it is printed', () => {
  const document = 'RFC 1';
  const at = async (sections: ParsedSection[], address: string) => {
    await startTools(alone(textOf('RFC1', sections)));
    const got = await read({ document, sections: [address] });
    return { ids: ids(got), missing: got.s.not_found.map((miss) => miss.section) };
  };

  // A result prints these headings, so each of them finds its section: WCAG 2.2 § 2.4.10, OpenAPI 3.1.1, and WAI-ARIA 1.2 have them.
  it.each(['Section Headings', 'Appendix A: Revision History', 'section role'])(
    'is a heading that begins like a citation: %s',
    async (heading) => {
      const { number: _, ...plain } = section('2', heading, ['Words.']);
      expect(await at([section('1', 'Scope', ['a']), plain], heading)).toEqual({
        ids: ['2'],
        missing: [],
      });
    },
  );

  /** RFC 5280 prints one module over the pages 137 to 139, and a section of it starts where page 2 does. */
  const PAGED = () => [
    section('1', 'Scope', [{ text: 'a', anchor: 'page-1', ids: ['page-1'] }]),
    section(
      'contents',
      'Table of Contents',
      [{ text: 'b', anchor: 'page-3', ids: ['page-3', 'page-4'] }],
      {
        anchor: 'page-2',
        ids: ['page-2'],
        level: 1,
      },
    ),
    section('2', 'Rules', [{ text: 'c', anchor: 'page-5', ids: ['page-5'] }]),
  ];

  it('is a page that begins and ends between two blocks', async () => {
    expect(await at(PAGED(), 'page 5')).toEqual({ ids: ['2'], missing: [] });
  });

  // A page whose break is inside a block is in that block, and one that begins with a heading is where the heading is.
  it.each(['page 3', '#page-2'])(
    'is a page that ends inside a block, or begins with a heading: %s',
    async (page) => {
      expect(await at(PAGED(), page)).toEqual({ ids: ['contents'], missing: [] });
    },
  );
});

describe('an answer', () => {
  it('is the caller’s own: what one does to it shows in no other', async () => {
    await startTools(shelf());
    await stock('RFC2616', 'RFC9110');
    const input = { document: 'RFC 2616', sections: ['10.5.4', '10.5'] };
    const first = await read(input);
    const before = structuredClone(first.s);
    for (const row of first.s.sections) {
      row.path.length = 0;
      row.blocks.length = 0;
      row.subsections.length = 0;
      row.current_sections?.pop();
    }
    first.s.documents[0]?.currency.superseded_by.pop();
    expect(before.sections.map(({ blocks, path }) => [path.length, blocks.length])).toEqual([
      [2, 1],
      [1, 0],
    ]);
    expect(before.sections[0]?.current_sections).toHaveLength(1);
    expect((await read(input)).s).toEqual(before);
  });
});
