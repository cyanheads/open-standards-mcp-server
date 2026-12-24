/**
 * @fileoverview Which document standards_get_sections reads: a name for several, one kept as pages, one without a text, what there is to know of each, and every error.
 * @module tests/mcp-server/tools/definitions/standards-get-sections.documents
 */

import '../tool-env.js';

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, vi } from 'vitest';
import type { ParsedDocument } from '../../../../src/domain/model.js';
import { standardsGetSections } from '../../../../src/mcp-server/tools/definitions/standards-get-sections.tool.js';
import { standardsSearchDocuments } from '../../../../src/mcp-server/tools/definitions/standards-search-documents.tool.js';
import type { ReadRequest } from '../../../../src/services/sources/source-adapter.js';
import { call, refusal } from '../read-back.js';
import { alone, GENERAL_HINTS, type Input, ids, read, texts } from '../read-sections.js';
import { shelf } from '../shelf.js';
import {
  DAY_MS,
  type FakeList,
  type FakeLists,
  forever,
  listed,
  NOW,
  section,
  silence,
  startTools,
  stock,
  textOf,
  usedUp,
} from '../tool-world.js';

describe('a name for several documents', () => {
  const saml = (bindings: NonNullable<FakeList['texts']>[string]) => {
    const lists = shelf();
    Object.assign(lists.oasis?.texts ?? {}, {
      'SAML-CORE-2.0': textOf('SAML-CORE-2.0', [
        section('1', 'Introduction', ['Of the core.']),
        section('2.5.1', 'Element Conditions', ['Conditions.']),
      ]),
      'SAML-BINDINGS-2.0': bindings,
    });
    return lists;
  };
  const BINDINGS = () =>
    textOf('SAML-BINDINGS-2.0', [
      section('1', 'Introduction', ['Of the bindings.']),
      section('3.4', 'HTTP Redirect Binding', ['Redirect.']),
    ]);
  const ambiguous = (reference: string) => ({
    code: JsonRpcErrorCode.Conflict,
    reason: 'ambiguous_document',
    message: `"${reference}" names several documents: SAML-CORE-2.0, SAML-BINDINGS-2.0.`,
    hint: GENERAL_HINTS.ambiguous_document,
  });

  it('is the one that has the section', async () => {
    await startTools(saml(BINDINGS()));
    expect(texts(await read({ document: 'SAML 2.0 §2.5.1' }))).toEqual(['Conditions.']);
    const { s } = await read({ document: 'SAML 2.0', sections: ['3.4', '7'] });
    expect([s.document, s.not_found.map((miss) => miss.section)]).toEqual([
      'SAML-BINDINGS-2.0',
      ['7'],
    ]);
  });

  it('is refused with the ids when none or several have it, or no section is named', async () => {
    await startTools(saml(BINDINGS()));
    for (const reference of ['SAML 2.0', 'SAML 2.0 §1', 'SAML 2.0 §9.9']) {
      expect(await refusal(standardsGetSections, { document: reference })).toEqual(
        ambiguous(reference),
      );
    }
    expect(texts(await read({ document: 'SAML-BINDINGS-2.0', sections: ['1'] }))).toEqual([
      'Of the bindings.',
    ]);
  });

  it('is settled only when every other one was read or has no text', async () => {
    await startTools(saml({ state: 'unreadable', why: 'no_text' }));
    expect((await read({ document: 'SAML 2.0 §2.5.1' })).s.document).toBe('SAML-CORE-2.0');
  });

  it('is not settled by one while another could not be read', async () => {
    await startTools(
      saml(() => {
        throw silence('SAML-BINDINGS-2.0');
      }),
    );
    expect(await refusal(standardsGetSections, { document: 'SAML 2.0 §2.5.1' })).toEqual(
      ambiguous('SAML 2.0 §2.5.1'),
    );
  });
});

describe('a document kept as several pages', () => {
  const page = (id: string, heading: string, ...inside: [string, string][]) => {
    const url = `https://mcp.test/${id}`;
    return [
      section(id, heading, [`About ${heading}.`], { level: 1, url, role: 'body' }),
      ...inside.map(([anchor, name], i) =>
        section(`${id}#${anchor}`, name, [`${name}, on ${id}.`], {
          level: 2,
          number: `${i + 1}`,
          anchor,
          parent: id,
          url: `${url}#${anchor}`,
        }),
      ),
    ];
  };
  const PAGES = [
    page('basic/lifecycle', 'Lifecycle', ['errors', 'Error Handling']),
    page('server/tools', 'Tools', ['tool-names', 'Tool Names'], ['errors', 'Error Handling']),
    page('server/prompts', 'Prompts', ['get', 'Getting a Prompt']),
  ];
  /** Reads the pages that a call wants, as far as their names tell, and otherwise every page. `rest` is what then comes. */
  const mcp = (
    rest: () => Promise<ParsedDocument> | ParsedDocument = () => textOf('', PAGES.flat()),
  ): { asked: string[]; lists: FakeLists } => {
    const asked: string[] = [];
    const isOn = (id: string, value: string) =>
      id === value.split('#')[0] || id.endsWith(`/${value.split('#')[0]}`);
    const text = ({ addresses }: ReadRequest) => {
      const pages = PAGES.filter(([first]) =>
        addresses?.some(({ value }) => isOn(first?.id ?? '', value)),
      );
      asked.push(pages.length > 0 ? pages.map(([first]) => first?.id).join(' ') : 'everything');
      return pages.length > 0 ? textOf('', pages.flat(), { partial: true }) : rest();
    };
    const lists: FakeLists = {
      mcp: {
        bodies: ['mcp'],
        entries: [
          listed('mcp', 'MCP-2025-11-25', 'Model Context Protocol', {
            aliases: ['MCP'],
            series: 'MCP',
            seriesDefault: true,
            status: 'Current',
            version: '2025-11-25',
            pages: PAGES.map(([first]) => ({ id: first?.id ?? '', path: `/${first?.id}` })),
          }),
        ],
        texts: { 'MCP-2025-11-25': text },
      },
    };
    return { asked, lists };
  };
  const UNREAD =
    'Not every page of MCP-2025-11-25 could be read, so 1 of the sections asked for was not checked. Call again in a minute.';

  it('is read a page at a time, and a place on one is found without the others', async () => {
    const { asked, lists } = mcp();
    await startTools(lists);
    const one = await read({ document: 'MCP server/tools' });
    expect(ids(one)).toEqual(['server/tools']);
    expect(one.s.sections[0]?.subsections.map((row) => row.section)).toEqual([
      'server/tools#tool-names',
      'server/tools#errors',
    ]);
    const place = await read({ document: 'MCP 2025-11-25', sections: ['server/tools#errors'] });
    expect(texts(place)).toEqual(['Error Handling, on server/tools.']);
    expect([one.notice, place.notice]).toEqual([[], []]);
    expect(asked).toEqual(['server/tools']);
    // The last part of a page's name stands for the page.
    const short = await read({ document: 'MCP tools', sections: ['prompts#get'] });
    expect(texts(short)).toEqual(['About Tools.', 'Getting a Prompt, on server/prompts.']);
  });

  it('has a heading or a number on several of them', async () => {
    const { asked, lists } = mcp();
    await startTools(lists);
    const got = await read({ document: 'MCP 2025-11-25', sections: ['Error Handling', '1'] });
    expect(ids(got)).toEqual([
      'basic/lifecycle#errors',
      'server/tools#errors',
      'server/tools#tool-names',
      'server/prompts#get',
    ]);
    expect(asked).toEqual(['everything']);
  });

  it('is asked for the rest before a place is said to be missing', async () => {
    const { asked, lists } = mcp();
    await startTools(lists);
    const { notice, s } = await read({
      document: 'MCP 2025-11-25',
      sections: ['server/tools', 'server/tools#get'],
    });
    expect(asked).toEqual(['server/tools', 'everything']);
    expect(s.not_found).toMatchObject([{ section: 'server/tools#get', reason: 'not_in_document' }]);
    expect(notice).toEqual([
      '1 of the sections asked for is not in MCP-2025-11-25. not_found names it, with close ones.',
    ]);
  });

  it('says of a place that could be on an unread page that nobody knows', async () => {
    let isDown = true;
    const { lists } = mcp(() => {
      if (isDown) throw silence('MCP');
      return textOf('', PAGES.flat());
    });
    await startTools(lists);
    const input: Input = { document: 'MCP 2025-11-25', sections: ['server/tools', 'Teapots'] };

    const got = await read(input);
    expect(ids(got)).toEqual(['server/tools']);
    expect(got.s.not_found).toEqual([{ section: 'Teapots', reason: 'not_read', nearest: [] }]);
    expect(got.notice[0]).toBe(UNREAD);

    isDown = false;
    const again = await read(input);
    expect(again.s.not_found).toEqual([
      { section: 'Teapots', reason: 'not_in_document', nearest: [] },
    ]);
    expect(again.notice).not.toContain(UNREAD);
  });

  it('counts what is missing apart from what was not checked', async () => {
    const { lists } = mcp(() => {
      throw silence('MCP');
    });
    await startTools(lists);
    const { notice, s } = await read({
      document: 'MCP 2025-11-25',
      sections: ['server/tools', 'Teapots', 'Kettles'],
    });
    expect(s.not_found.map((miss) => miss.reason)).toEqual(['not_read', 'not_read']);
    expect(notice[0]).toBe(
      'Not every page of MCP-2025-11-25 could be read, so 2 of the sections asked for were not checked. Call again in a minute.',
    );
  });

  it('fails when the pages that hold what is wanted cannot be read', async () => {
    const { lists } = mcp(() => {
      throw silence('MCP');
    });
    await startTools(lists);
    expect(
      await refusal(standardsGetSections, { document: 'MCP 2025-11-25', sections: ['Teapots'] }),
    ).toMatchObject({ reason: 'source_unavailable', hint: GENERAL_HINTS.source_unavailable });
  });

  it('says that some of the whole is missing', async () => {
    const { lists } = mcp(() => textOf('', PAGES.slice(1).flat(), { partial: true }));
    await startTools(lists);
    const got = await read({ document: 'MCP 2025-11-25' });
    expect(ids(got)[0]).toBe('server/tools');
    expect(got.notice).toEqual([
      'Not every page of MCP-2025-11-25 could be read, so some of its text is missing here. Call again in a minute.',
    ]);
  });

  it('can grow while someone walks through a part of it', async () => {
    const { asked, lists } = mcp();
    await startTools(lists);
    const input: Input = { document: 'MCP server/tools', subsections: true, limit: 1 };
    const first = await read(input);
    await read({ document: 'MCP server/prompts' });
    expect(asked).toEqual(['server/tools', 'server/prompts']);
    const second = await read({ ...input, cursor: first.s.next_cursor });
    const third = await read({ ...input, cursor: second.s.next_cursor });
    expect([first, second, third].flatMap(texts)).toEqual([
      'About Tools.',
      'Tool Names, on server/tools.',
      'Error Handling, on server/tools.',
    ]);
    expect(third.s).not.toHaveProperty('next_cursor');
  });
});

describe('a section that goes on over several pages', () => {
  const at = (page: string, id: string, heading: string) =>
    section(id, heading, [{ text: `About ${heading}.`, anchor: `p-${id}` }], {
      url: `https://html.test/${page}#section-${id}`,
    });
  const PAGES = [
    [
      at('syntax', '4', 'Elements'),
      at('syntax', '4.1', 'The root'),
      at('syntax', '4.1.1', 'The html element'),
      at('syntax', '4.2', 'Metadata'),
    ],
    [at('text', '4.3', 'Sections'), at('text', '4.3.1', 'The article element')],
    [at('loading', '5', 'Loading')],
  ];
  /** As its publisher lays it out: a read gives the pages that have the numbers it is asked for, and otherwise `rest`. */
  const html = (
    rest: () => Promise<ParsedDocument> | ParsedDocument = () => textOf('', PAGES.flat()),
  ) => {
    const asked: string[] = [];
    const text = ({ addresses = [] }: ReadRequest) => {
      const pages = PAGES.filter((page) =>
        page.some(({ id }) => addresses.some(({ value }) => value.replace('p-', '') === id)),
      );
      asked.push(pages.length > 0 ? pages.map(([first]) => first?.id).join(' ') : 'everything');
      return pages.length > 0 ? textOf('', pages.flat(), { partial: true }) : rest();
    };
    const lists: FakeLists = {
      whatwg: {
        bodies: ['whatwg'],
        entries: [listed('whatwg', 'whatwg-html', 'HTML Standard')],
        texts: { 'whatwg-html': text },
      },
    };
    return { asked, lists };
  };
  const named = (got: Awaited<ReturnType<typeof read>>) =>
    got.s.sections[0]?.subsections.map((row) => row.section);

  it('is read with those that are on other pages, when its subsections are wanted', async () => {
    const { asked, lists } = html();
    await startTools(lists);
    const got = await read({ document: 'whatwg-html', sections: ['4'], subsections: true });
    expect(ids(got)).toEqual(['4', '4.1', '4.1.1', '4.2', '4.3', '4.3.1']);
    expect(named(got)).toEqual(['4.1', '4.2', '4.3']);
    expect(got.notice).toEqual([]);
    expect(asked).toEqual(['4', 'everything']);
  });

  it('is read alone without them, and says that it names only those of its own page', async () => {
    const { asked, lists } = html();
    await startTools(lists);
    const got = await read({ document: 'whatwg-html', sections: ['4'] });
    expect([ids(got), named(got)]).toEqual([['4'], ['4.1', '4.2']]);
    expect(got.notice).toEqual([
      'whatwg-html has several pages, and only those with the sections asked for were read. Subsections of 4 on other pages are not named here. Set subsections to true to read them.',
    ]);
    expect(asked).toEqual(['4']);
    // As it says.
    await read({ document: 'whatwg-html', sections: ['4'], subsections: true });
    const again = await read({ document: 'whatwg-html', sections: ['4'] });
    expect([named(again), again.notice]).toEqual([['4.1', '4.2', '4.3'], []]);
  });

  it('says that some can be missing when the other pages could not be read', async () => {
    let isDown = true;
    const { lists } = html(() => {
      if (isDown) throw silence('html.spec.whatwg.org');
      return textOf('', PAGES.flat());
    });
    await startTools(lists);
    const input: Input = {
      document: 'whatwg-html',
      sections: ['4.3.1', '4', 'Elements'],
      subsections: true,
    };
    const got = await read(input);
    expect(ids(got)).toEqual(['4.3.1', '4', '4.1', '4.1.1', '4.2', '4.3']);
    // The page after the last one read can go on with either.
    expect(got.notice).toEqual([
      'Not every page of whatwg-html could be read, so subsections of 4.3.1 and 4 can be missing here. Call again in a minute.',
    ]);
    isDown = false;
    expect((await read(input)).notice).toEqual([]);
  });

  it('is not asked for more when it ends on the page it is on', async () => {
    const { asked, lists } = html();
    await startTools(lists);
    const got = await read({ document: 'whatwg-html', sections: ['4.1'], subsections: true });
    expect([ids(got), got.notice]).toEqual([['4.1', '4.1.1'], []]);
    // Nor for a paragraph of one that doesn't.
    const line = await read({ document: 'whatwg-html', sections: ['p-4'], subsections: true });
    expect([texts(line), line.notice]).toEqual([['About Elements.'], []]);
    expect(asked).toEqual(['4']);
  });
});

describe('what to know of a document', () => {
  it('is said once for each thing, all together', async () => {
    const note = 'NIST plans to withdraw this.\n* soon *';
    const lists: FakeLists = {
      nist: {
        bodies: ['nist'],
        entries: [
          listed('nist', 'SP800-1', 'Old Advice', {
            series: 'SP800-1',
            seriesDefault: true,
            publisherNote: note,
            status: 'Shelved',
          }),
        ],
        texts: {
          'SP800-1': textOf('SP800-1', [
            section('1', 'All', [
              { page: 3, text: 'Good.' },
              { page: 5, text: 'Bad \ufffd.' },
              { page: 6, text: 'Bad \ue000.' },
            ]),
          ]),
        },
      },
    };
    await startTools(lists);
    const got = await read({ document: 'SP 800-1', limit: 2001 });
    expect(got.s.documents[0]).toMatchObject({ publisher_note: note, extracted_from: 'pdf' });
    expect(got.notice).toEqual([
      '"Shelved" is not a status this server knows, so it does not say whether SP800-1 is current or a draft.',
      'The text of SP800-1 was extracted from a PDF. Check pages 3 and 5 to 6 of the file before quoting a table, a formula, or a line break.',
      'Some characters on pages 5 to 6 of SP800-1 could not be read. Open the link to see them.',
      'The publisher prints a note about SP800-1. Read publisher_note before relying on it.',
      "The publisher's page for SP800-1 was not read, so a replacement named there would not show. standards_get_documents with this reference alone reads it.",
      'limit 2001 was lowered to 2000, the most one call returns.',
    ]);
    // Only what this page shows.
    const first = await read({ document: 'SP 800-1', limit: 1 });
    expect(first.notice).toContain(
      'The text of SP800-1 was extracted from a PDF. Check page 3 of the file before quoting a table, a formula, or a line break.',
    );
    expect(first.notice.join()).not.toContain('Some characters');
  });

  it.each([
    ['no_text', 'the publisher offers none in a form it reads. Open the link.'],
    ['too_large', 'the file is larger than this server takes. Open the link.'],
    ['too_long', 'it has more pages than this server takes. Open the link.'],
    ['broken_link', "the publisher's link is broken. Its url may still lead to it."],
  ] as const)('is that it has no text: %s', async (why, reason) => {
    const lists = shelf();
    Object.assign(lists['ietf-rfc']?.texts ?? {}, { RFC2616: { state: 'unreadable', why } });
    await startTools(lists);
    const { notice, s } = await read({ document: 'RFC 2616 §10.5.4', limit: 5000 });
    expect(s).toMatchObject({
      document: 'RFC2616',
      total_blocks: 0,
      sections: [],
      not_found: [],
      left_out: [],
      documents: [{ text: 'link_only', url: 'https://www.rfc-editor.org/info/rfc2616' }],
    });
    expect(notice).toEqual([
      'RFC2616 was replaced by RFC9110.',
      `RFC2616 has no text this server can read: ${reason}`,
      'limit 5000 was lowered to 2000, the most one call returns.',
    ]);
  });

  it('is that its publisher could not be asked whether it has changed', async () => {
    const lists: FakeLists = {
      whatwg: {
        bodies: ['whatwg'],
        entries: [listed('whatwg', 'whatwg-fetch', 'Fetch Standard')],
        texts: { 'whatwg-fetch': textOf('whatwg-fetch', [section('1', 'Goals', ['Words.'])]) },
      },
    };
    const world = await startTools(lists);
    await stock('whatwg-fetch');
    Object.assign(lists.whatwg?.texts ?? {}, {
      'whatwg-fetch': () => {
        throw silence('whatwg-fetch');
      },
    });
    vi.setSystemTime(NOW + 2 * DAY_MS);

    const got = await read({ document: 'whatwg-fetch' });
    expect(world.asked.filter((what) => what === 'read whatwg-fetch')).toHaveLength(2);
    expect(texts(got)).toEqual(['Words.']);
    expect(got.s.documents[0]?.text_read_on).toBe('2026-12-24');
    expect(got.notice).toEqual([
      'whatwg-fetch could not be checked with WHATWG just now. This is its text as read on 2026-12-24.',
    ]);
  });

  it('is that a list which could have another of its name was not read', async () => {
    const lists = shelf();
    Object.assign(lists.w3c ?? {}, { fails: 'error' });
    await startTools(lists);
    const { notice, s } = await read({ document: 'HTTP Semantics', sections: ['15.6.4'] });
    expect(s.document).toBe('RFC9110');
    expect(notice).toEqual([
      'The W3C list could not be read. It may hold another document with this name.',
    ]);
  });

  it('is its own copyright section, with more than a fifth of an RFC', async () => {
    const legal = 'Copyright (c) IETF Trust.\n\n```\nAll rights *reserved*.\n```';
    const text = textOf(
      'RFC1',
      ['1', '2', '3', '4', '5'].map((id) => section(id, `Part ${id}`, ['0123456789'])),
      { legal },
    );
    const notices = [];
    await startTools({ ...alone(text), w3c: { ...(shelf().w3c as FakeList) } });
    for (const sections of [['1'], ['1', '2']]) {
      notices.push((await read({ document: 'RFC 1', sections })).s.legal_notice);
    }
    expect(notices).toEqual([undefined, legal]);
  });
});

describe('errors', () => {
  it.each(['', '  \n'])('refuses a blank document: %j', async (document) => {
    const world = await startTools(shelf());
    expect(await refusal(standardsGetSections, { document, sections: ['1'] })).toEqual({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'invalid_input',
      message: 'document is blank. It takes one citation.',
      hint: GENERAL_HINTS.invalid_input,
    });
    expect(world.asked).toEqual([]);
  });

  it.each([
    [
      'RFC 99999 §1',
      'Nothing matches "RFC 99999 §1". The RFC index has no RFC 99999. The highest it lists is 9110, and numbers are assigned before they are published.',
      GENERAL_HINTS.document_not_found,
    ],
    [
      'RFC 26',
      'The RFC Editor lists the number in "RFC 26" as never issued.',
      GENERAL_HINTS.document_not_found,
    ],
    [
      'ISO 27001 §5',
      '"ISO 27001 §5" is not in a collection this server carries.',
      'This server does not carry ISO documents. standards_list_reference with topic bodies lists what it covers.',
    ],
    ['RFC 2119 and RFC 9110', undefined, GENERAL_HINTS.ambiguous_document],
    [
      `RFC 9110 ${'x'.repeat(500)}`,
      `Nothing matches "RFC 9110 ${'x'.repeat(500)}".`,
      'Pass one citation at a time, in 500 characters at most.',
    ],
  ])('says of %.24s what is wrong and what to do', async (document, message, hint) => {
    await startTools(shelf());
    const refused = await refusal(standardsGetSections, { document });
    expect(refused).toMatchObject({
      reason: message === undefined ? 'ambiguous_document' : 'document_not_found',
      ...(message !== undefined && { message, code: JsonRpcErrorCode.NotFound }),
      hint,
    });
  });

  it('offers the documents that a wrong reference is close to, and those can be read', async () => {
    const lists = shelf();
    Object.assign(lists.oasis ?? {}, {
      entries: [
        listed('oasis', 'MQTT-5.0', 'MQTT Version 5.0', {
          series: 'MQTT',
          version: '5.0',
          seriesDefault: true,
        }),
        listed('oasis', 'MQTT-3.1.1', 'MQTT Version 3.1.1', { series: 'MQTT', version: '3.1.1' }),
      ],
      groups: [],
    });
    await startTools(lists);
    const { hint = '', reason } = await refusal(standardsGetSections, { document: 'MQTT 3.1' });
    expect(reason).toBe('document_not_found');
    const offered = /^Pass one of these ids: (.+)\.$/.exec(hint)?.[1]?.split(', ') ?? [];
    expect(offered.toSorted()).toEqual(['MQTT-3.1.1', 'MQTT-5.0']);
    for (const document of offered) expect((await read({ document })).s.document).toBe(document);

    // With the version beside it, the same version would fail again.
    const apart = await refusal(standardsGetSections, { document: 'MQTT', version: '3.1' });
    expect(apart.hint).toMatch(/^Pass one of these ids as document and leave version out: MQTT-/);
  });

  it('leads to a search whose ids it takes', async () => {
    await startTools(shelf());
    const { hint } = await refusal(standardsGetSections, { document: 'the teapot thing' });
    expect(hint).toBe(GENERAL_HINTS.document_not_found);
    const { s } = await call(standardsSearchDocuments, {
      query: 'teapot',
      include_drafts: true,
      statuses: ['Expired'],
    });
    const [found] = s.results;
    expect((await read({ document: found?.id ?? '' })).s.document).toBe(
      'draft-smith-quantum-teapot',
    );
  });

  it('says when a site takes requests again, where a used-up limit stopped it', async () => {
    const lists = shelf();
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC9110: () => {
        throw usedUp('www.rfc-editor.org');
      },
    });
    await startTools(lists);
    expect(await refusal(standardsGetSections, { document: 'RFC 9110 §15.6.4' })).toEqual({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'source_unavailable',
      message: 'www.rfc-editor.org takes no more requests until 2026-12-24T12:30:20.000Z.',
      hint: 'The site takes no more requests until 2026-12-24 12:31 UTC. Call again then.',
      retryable: true,
    });
  });

  it('names the publisher that failed, and works once that is back', async () => {
    const lists = shelf();
    const texts9110 = lists['ietf-rfc']?.texts?.RFC9110;
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC9110: () => {
        throw silence('www.rfc-editor.org');
      },
    });
    await startTools(lists);
    const input: Input = { document: 'RFC 9110 §15.6.4' };
    const refused = await refusal(standardsGetSections, input);
    expect(refused).toEqual({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'source_unavailable',
      message: 'www.rfc-editor.org did not answer.',
      hint: GENERAL_HINTS.source_unavailable,
      retryable: true,
    });
    Object.assign(lists['ietf-rfc']?.texts ?? {}, { RFC9110: texts9110 });
    expect((await read(input)).s.total_blocks).toBe(2);
  });

  it('fails when the list that has the document cannot be read', async () => {
    const lists = shelf();
    Object.assign(lists['ietf-rfc'] ?? {}, { fails: 'error' });
    await startTools(lists);
    expect(await refusal(standardsGetSections, { document: 'RFC 9110' })).toEqual({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'source_unavailable',
      message: 'The IETF list could not be read, so "RFC 9110" could not be looked up.',
      hint: GENERAL_HINTS.source_unavailable,
      retryable: true,
    });
  });

  it('ends after 45 seconds, while the read goes on for the next call', async () => {
    const lists = shelf();
    const { promise, resolve } = Promise.withResolvers<void>();
    const text = lists['ietf-rfc']?.texts?.RFC9110 as ParsedDocument;
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC9110: async () => {
        await promise;
        return text;
      },
    });
    const world = await startTools(lists, { isTimeHeld: true });
    const isAsked = world.until('read RFC9110');
    const pending = refusal(standardsGetSections, { document: 'RFC 9110 §15.6.4' });
    await isAsked;
    await vi.advanceTimersByTimeAsync(45_000);
    expect(await pending).toEqual({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'source_unavailable',
      message: 'RFC9110 could not be read from IETF in time.',
      hint: 'It is still being read. Call again in a minute.',
      retryable: true,
    });
    resolve();
    expect((await read({ document: 'RFC 9110 §15.6.4' })).s.total_blocks).toBe(2);
    expect(world.asked.filter((what) => what === 'read RFC9110')).toHaveLength(1);
  });

  it('does not say that a read is under way when no time was left to begin one', async () => {
    const lists = shelf();
    const versions = lists.w3c?.versions ?? {};
    Object.assign(lists.w3c ?? {}, {
      versions: {
        get WCAG22() {
          vi.setSystemTime(NOW + 45_000);
          return versions.WCAG22;
        },
      },
    });
    const world = await startTools(lists);
    expect(
      await refusal(standardsGetSections, { document: 'WCAG 2.2', version: '2023-10-05' }),
    ).toEqual({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'source_unavailable',
      message: 'WCAG22 could not be read from W3C in time.',
      hint: GENERAL_HINTS.source_unavailable,
      retryable: true,
    });
    expect(world.asked).not.toContain('read WCAG22@2023-10-05');
  });

  it.each([
    ['the text', 'read RFC2616'],
    ['the errata', 'list ietf-rfc-errata'],
    ['a later document', 'read RFC9110'],
  ])("ends with the caller's own reason while %s is read", async (_name, what) => {
    const lists = shelf();
    const stopped: unknown[] = [];
    const hang = async (_: unknown, io: Parameters<typeof forever>[0]) => {
      io.signal.addEventListener('abort', () => stopped.push(io.signal.reason));
      return await forever(io);
    };
    if (what.startsWith('read ')) {
      Object.assign(lists['ietf-rfc']?.texts ?? {}, { [what.slice(5)]: hang });
    } else Object.assign(lists['ietf-rfc'] ?? {}, { errata: { list: [], fails: 'hang' } });
    const world = await startTools(lists);
    const caller = new AbortController();
    const isAsked = world.until(what);
    const pending = refusal(
      standardsGetSections,
      { document: 'RFC 2616 §10.5.4' },
      { context: { signal: caller.signal } },
    );
    await isAsked;
    const reason = new Error('The user pressed stop.');
    caller.abort(reason);

    expect(await pending).toEqual({
      code: JsonRpcErrorCode.RequestCancelled,
      message: 'The user pressed stop.',
    });
    if (what.startsWith('read ')) expect(stopped).toEqual([reason]);
  });
});
