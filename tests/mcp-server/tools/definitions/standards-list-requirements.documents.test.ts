/**
 * @fileoverview Which text standards_list_requirements reads: one kept as pages, some of which are missing, an older version, one that has no text, what there is to know of each, and every error.
 * @module tests/mcp-server/tools/definitions/standards-list-requirements.documents
 */

import '../tool-env.js';

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, vi } from 'vitest';
import type { ParsedDocument } from '../../../../src/domain/model.js';
import { standardsGetDocuments } from '../../../../src/mcp-server/tools/definitions/standards-get-documents.tool.js';
import { standardsListRequirements } from '../../../../src/mcp-server/tools/definitions/standards-list-requirements.tool.js';
import { standardsSearchSections } from '../../../../src/mcp-server/tools/definitions/standards-search-sections.tool.js';
import { type Input, list, texts } from '../list-requirements.js';
import { edition, onPage } from '../paged.js';
import { call, refusal } from '../read-back.js';
import { alone, GENERAL_HINTS } from '../read-sections.js';
import { shelf } from '../shelf.js';
import {
  DAY_MS,
  type FakeLists,
  forever,
  listed,
  NOW,
  section,
  silence,
  startTools,
  stock,
  stopTools,
  textOf,
  usedUp,
} from '../tool-world.js';

/** Two versions of WCAG 2.2, and the edition before it. */
const wcag = (): FakeLists => {
  const criterion = (words: string, version: string) =>
    textOf(
      '',
      [
        section('1.4.11', 'Non-text Contrast', [words], {
          conformanceLevel: 'AA',
          profiles: ['AA'],
        }),
      ],
      { version },
    );
  const lists = shelf();
  Object.assign(lists.w3c?.texts ?? {}, {
    WCAG22: criterion('New words.', '2024-12-12'),
    'WCAG22@2023-10-05': criterion('Old words.', '2023-10-05'),
    WCAG21: criterion('Words of 2.1.', ''),
  });
  return lists;
};

describe('a version', () => {
  it.each<[string, Input]>([
    ['beside the reference', { document: 'WCAG 2.2', version: '2023-10-05' }],
    ['by a day on which it was in force', { document: 'WCAG 2.2 §1.4.11', version: '2024-12-11' }],
    ['in the reference', { document: 'WCAG 2.2 as of 2024-11' }],
  ])('is read %s', async (_name, input) => {
    await startTools(wcag());
    const got = await list(input);
    expect(texts(got)).toEqual(['Old words.']);
    expect(got.s).toMatchObject({
      document: 'WCAG22',
      version: '2023-10-05',
      documents: [
        {
          version: '2023-10-05',
          url: 'https://www.w3.org/TR/2023/REC-WCAG22-20231005/',
          currency: { is_current: false },
        },
      ],
    });
    expect(got.notice).toEqual([
      'WCAG22@2023-10-05 is not the edition in force. WCAG22 (version 2024-12-12) is.',
    ]);
  });

  it('is what an empty list sends a search to', async () => {
    await startTools(wcag());
    const { notice } = await list({
      document: 'WCAG 2.2',
      version: '2023-10-05',
      keywords: ['MAY'],
      contains: 'old',
    });
    const documents = /documents set to (\S+)\.$/.exec(notice[0] ?? '')?.[1] ?? '';
    expect(documents).toBe('WCAG22@2023-10-05');
    const { s } = await call(standardsSearchSections, {
      query: 'old words',
      documents: [documents],
    });
    expect(s.results.map((row) => row.section)).toEqual(['1.4.11']);
  });

  it('goes before the one in the reference, and says so', async () => {
    await startTools(wcag());
    const { notice, s } = await list({ document: 'WCAG 2.1', version: '2.2' });
    expect([s.document, notice[0]]).toEqual([
      'WCAG22',
      'Read version 2.2. The reference said 2.1.',
    ]);
  });

  it('that does not exist fails with those that do', async () => {
    await startTools(wcag());
    const input: Input = { document: 'WCAG 2.2', version: '2022-01-01' };
    expect(await refusal(standardsListRequirements, input)).toEqual({
      code: JsonRpcErrorCode.NotFound,
      reason: 'document_not_found',
      message: 'Nothing matches "WCAG 2.2". This server lists no version 2022-01-01.',
      hint: 'Pass one of these as version: 2024-12-12, 2023-10-05.',
    });
    expect((await list({ ...input, version: '2023-10-05' })).s.version).toBe('2023-10-05');
  });
});

describe('a name for several documents', () => {
  it('is the one that has the section, and is refused without one', async () => {
    const lists = shelf();
    Object.assign(lists.oasis?.texts ?? {}, {
      'SAML-CORE-2.0': textOf('', [section('2.5.1', 'Conditions', ['You MUST alpha.'])]),
      'SAML-BINDINGS-2.0': textOf('', [section('3.4', 'Redirect', ['You MUST bravo.'])]),
    });
    await startTools(lists);
    expect(texts(await list({ document: 'SAML 2.0', sections: ['3.4'] }))).toEqual([
      'You MUST bravo.',
    ]);
    const refused = await refusal(standardsListRequirements, { document: 'SAML 2.0' });
    expect(refused).toEqual({
      code: JsonRpcErrorCode.Conflict,
      reason: 'ambiguous_document',
      message: '"SAML 2.0" names several documents: SAML-CORE-2.0, SAML-BINDINGS-2.0.',
      hint: GENERAL_HINTS.ambiguous_document,
    });
    const ids = /: (.+)\.$/.exec(refused.message)?.[1]?.split(', ') ?? [];
    for (const document of ids) expect((await list({ document })).s.total).toBe(1);
    // The hint says who describes each.
    const cards = await call(standardsGetDocuments, { references: ids });
    expect(cards.s.documents.map(({ id }) => id)).toEqual(ids);
  });
});

describe('a document without a text', () => {
  it.each([
    ['no_text', 'the publisher offers none in a form it reads. Open the link.'],
    ['too_large', 'the file is larger than this server takes. Open the link.'],
    ['broken_link', "the publisher's link is broken. Its url may still lead to it."],
  ] as const)('is not said to require nothing: %s', async (why, reason) => {
    const lists = shelf();
    Object.assign(lists['ietf-rfc']?.texts ?? {}, { RFC2616: { state: 'unreadable', why } });
    await startTools(lists);
    const got = await list({
      document: 'RFC 2616 §10.5.4',
      contains: 'delay',
      profile: 'A',
      limit: 5000,
    });
    const { documents, notice: _, ...rest } = got.s as typeof got.s & { notice?: string };
    // Neither a count nor a convention: a 0 would read as an answer.
    expect(rest).toEqual({ document: 'RFC2616', statements: [], not_listed: [], not_found: [] });
    expect(documents).toMatchObject([
      { id: 'RFC2616', text: 'link_only', url: 'https://www.rfc-editor.org/info/rfc2616' },
    ]);
    expect(got.notice).toEqual([
      'RFC2616 was replaced by RFC9110.',
      `RFC2616 has no text this server can read: ${reason}`,
      'An empty list says nothing here of what RFC2616 requires.',
      'limit 5000 was lowered to 2000, the most one call returns.',
    ]);
    expect(got.text).toContain('total: unknown');
  });

  it('comes with a word about the list that could hold another document of its name', async () => {
    await startTools({
      w3c: {
        bodies: ['w3c'],
        entries: [listed('w3c', 'kit-1', 'Kit Module', { aliases: ['Kit Module'] })],
        texts: { 'kit-1': { state: 'unreadable', why: 'no_text' } },
      },
      whatwg: { bodies: ['whatwg'], fails: 'error' },
    });
    const { notice, s } = await list({ document: 'Kit Module' });
    expect(s.document).toBe('kit-1');
    expect(notice).toContain(
      'The WHATWG list could not be read. It may hold another document with this name.',
    );
  });

  it('can be an older version of one that has a text', async () => {
    const lists = wcag();
    Object.assign(lists.w3c?.texts ?? {}, {
      'WCAG22@2023-10-05': { state: 'unreadable', why: 'no_text' },
    });
    await startTools(lists);
    const { notice, s } = await list({ document: 'WCAG 2.2', version: '2023-10-05' });
    expect(s).not.toHaveProperty('total');
    expect(s.documents).toMatchObject([
      { version: '2023-10-05', text: 'link_only', currency: { is_current: false } },
    ]);
    expect(notice).toEqual([
      'WCAG22@2023-10-05 is not the edition in force. WCAG22 (version 2024-12-12) is.',
      'WCAG22 has no text this server can read: the publisher offers none in a form it reads. Open the link.',
      'An empty list says nothing here of what WCAG22 requires.',
    ]);
  });
});

describe('what to know of a document', () => {
  it('comes after what to know of the list, each thing once', async () => {
    const lists: FakeLists = {
      nist: {
        bodies: ['nist'],
        entries: [
          listed('nist', 'SP800-1', 'Old Advice', {
            series: 'SP800-1',
            seriesDefault: true,
            publisherNote: 'NIST plans to withdraw this.',
            status: 'Shelved',
          }),
        ],
        texts: {
          'SP800-1': textOf('', [section('1', 'All', [{ page: 3, text: 'You must alpha.' }])]),
        },
      },
    };
    await startTools(lists);
    const got = await list({
      document: 'SP 800-1',
      contains: 'alpha —',
      sections: ['1', '9'],
      limit: 2001,
    });
    expect(texts(got)).toEqual(['You must alpha.']);
    expect(got.notice).toEqual([
      '1 of the sections was not found, so its requirements are missing here. not_found names it.',
      '"—" has no letter or digit to look for, so it was left out of contains.',
      'SP800-1 does not say what must, shall, or should mean. These sentences use the words in ordinary prose.',
      '"Shelved" is not a status this server knows, so it does not say whether SP800-1 is current or a draft.',
      'The text of SP800-1 was extracted from a PDF. Check page 3 of the file before quoting a table, a formula, or a line break.',
      'The publisher prints a note about SP800-1. Read publisher_note before relying on it.',
      "The publisher's page for SP800-1 was not read, so a replacement named there would not show. standards_get_documents with this reference alone reads it.",
      'limit 2001 was lowered to 2000, the most one call returns.',
    ]);
    expect(got.s.documents[0]?.publisher_note).toBe('NIST plans to withdraw this.');
  });

  it('is what came after it, and what changed it', async () => {
    const lists = shelf();
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC2119: textOf('', [section('6', 'Guidance', ['They MUST be used with care.'])]),
    });
    await startTools(lists);
    expect((await list({ document: 'RFC 2616' })).notice.at(-1)).toBe(
      'RFC2616 was replaced by RFC9110.',
    );
    expect((await list({ document: 'RFC 2119' })).notice.at(-1)).toBe(
      'RFC8174 changes RFC2119. Its changes are not in this text. Read it too before relying on RFC2119.',
    );
  });

  it("is that the publisher's page, which can name a replacement, was not read", async () => {
    const lists = shelf();
    const page = lists.nist?.detail;
    let isDown = true;
    // It is asked for together with the text.
    Object.assign(lists.nist ?? {}, {
      detail: (...args: Parameters<NonNullable<typeof page>>) => {
        if (isDown) throw silence('csrc.nist.gov');
        return page?.(...args);
      },
    });
    await startTools(lists);
    const said = async () => (await list({ document: 'SP 800-207' })).notice;
    const UNREAD =
      "The publisher's page for SP800-207 was not read, so a replacement named there would not show. standards_get_documents with this reference alone reads it.";
    expect(await said()).toContain(UNREAD);
    // Once the page answers, that call reads it.
    isDown = false;
    await call(standardsGetDocuments, { references: ['SP 800-207'] });
    expect(await said()).not.toContain(UNREAD);
  });

  it('is that its publisher could not be asked whether it has changed', async () => {
    const lists: FakeLists = {
      whatwg: {
        bodies: ['whatwg'],
        entries: [listed('whatwg', 'whatwg-fetch', 'Fetch Standard')],
        texts: { 'whatwg-fetch': textOf('', [section('1', 'Goals', ['A name must alpha.'])]) },
      },
    };
    const world = await startTools(lists);
    await stock('whatwg-fetch');
    Object.assign(lists.whatwg?.texts ?? {}, {
      'whatwg-fetch': () => {
        throw silence('whatwg-fetch');
      },
    });
    vi.setSystemTime(NOW + 4 * DAY_MS);
    world.asked.length = 0;
    const got = await list({ document: 'whatwg-fetch', sections: ['1'] });
    // One question, and no other for the rest of a text that is whole.
    expect(world.asked.filter((what) => what.startsWith('read '))).toHaveLength(1);
    expect(texts(got)).toEqual(['A name must alpha.']);
    expect(got.notice.at(-1)).toBe(
      'whatwg-fetch could not be checked with WHATWG just now. This is its text as read on 2026-12-24.',
    );
  });

  it('is that a list which could have another of its name was not read', async () => {
    const lists = shelf();
    Object.assign(lists.w3c ?? {}, { fails: 'error' });
    await startTools(lists);
    const { notice, s } = await list({ document: 'HTTP Semantics' });
    expect(s.document).toBe('RFC9110');
    expect(notice[0]).toBe(
      'The W3C list could not be read. It may hold another document with this name.',
    );
  });
});

describe('errors', () => {
  it.each(['', '  \n'])('refuses a blank document: %j', async (document) => {
    const world = await startTools(shelf());
    expect(await refusal(standardsListRequirements, { document, contains: 'x' })).toEqual({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'invalid_input',
      message: 'document is blank. It takes one citation.',
      hint: GENERAL_HINTS.invalid_input,
    });
    expect(world.asked).toEqual([]);
  });

  it.each([
    [
      'RFC 99999',
      'Nothing matches "RFC 99999". The RFC index has no RFC 99999. The highest it lists is 9110, and numbers are assigned before they are published.',
      GENERAL_HINTS.document_not_found,
    ],
    [
      'ISO 27001',
      '"ISO 27001" is not in a collection this server carries.',
      'This server does not carry ISO documents. standards_list_reference with topic bodies lists what it covers.',
    ],
  ])('says that nothing is called %s', async (document, message, hint) => {
    await startTools(shelf());
    expect(await refusal(standardsListRequirements, { document })).toEqual({
      code: JsonRpcErrorCode.NotFound,
      reason: 'document_not_found',
      message,
      hint,
    });
  });

  it('says when a site takes requests again, where a used-up limit stopped it', async () => {
    const lists = shelf();
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC9110: () => {
        throw usedUp('www.rfc-editor.org');
      },
    });
    await startTools(lists);
    expect(await refusal(standardsListRequirements, { document: 'RFC 9110' })).toMatchObject({
      reason: 'source_unavailable',
      hint: 'The site takes no more requests until 2026-12-24 12:31 UTC. Call again then.',
      retryable: true,
    });
  });

  it('says of a reference that is too long how long one can be', async () => {
    await startTools(shelf());
    const document = `RFC 9110 ${'x'.repeat(500)}`;
    expect(await refusal(standardsListRequirements, { document })).toMatchObject({
      reason: 'document_not_found',
      hint: 'Pass one citation at a time, in 500 characters at most.',
    });
  });

  it('names the publisher that failed, and works once that is back', async () => {
    const lists = shelf();
    const rfcs = lists['ietf-rfc'];
    const good = rfcs?.texts?.RFC9110;
    Object.assign(rfcs?.texts ?? {}, {
      RFC9110: () => {
        throw silence('www.rfc-editor.org');
      },
    });
    await startTools(lists);
    const input: Input = { document: 'RFC 9110', keywords: ['MAY'] };
    expect(await refusal(standardsListRequirements, input)).toEqual({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'source_unavailable',
      message: 'www.rfc-editor.org did not answer.',
      hint: GENERAL_HINTS.source_unavailable,
      retryable: true,
    });
    Object.assign(rfcs?.texts ?? {}, { RFC9110: good });
    expect((await list(input)).s.total).toBe(1);
  });

  it('ends after 45 seconds, while the read goes on for the next call', async () => {
    const lists = shelf();
    const { promise, resolve } = Promise.withResolvers<ParsedDocument>();
    const text = lists['ietf-rfc']?.texts?.RFC9110 as ParsedDocument;
    Object.assign(lists['ietf-rfc']?.texts ?? {}, { RFC9110: () => promise });
    const world = await startTools(lists, { isTimeHeld: true });
    const isAsked = world.until('read RFC9110');
    let isDone = false;
    const pending = refusal(standardsListRequirements, { document: 'RFC 9110' }).finally(() => {
      isDone = true;
    });
    await isAsked;
    await vi.advanceTimersByTimeAsync(44_999);
    expect(isDone).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'source_unavailable',
      message: 'RFC9110 could not be read from IETF in time.',
      hint: 'It is still being read. Call again in a minute.',
      retryable: true,
    });
    resolve(text);
    expect((await list({ document: 'RFC 9110' })).s.total).toBe(1);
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
      await refusal(standardsListRequirements, { document: 'WCAG 2.2', version: '2023-10-05' }),
    ).toMatchObject({
      message: 'WCAG22 could not be read from W3C in time.',
      hint: GENERAL_HINTS.source_unavailable,
    });
    expect(world.asked).not.toContain('read WCAG22@2023-10-05');
  });

  it("ends with the caller's own reason when that stops the call", async () => {
    const lists = shelf();
    const stopped: unknown[] = [];
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC9110: async (_: unknown, io: Parameters<typeof forever>[0]) => {
        io.signal.addEventListener('abort', () => stopped.push(io.signal.reason));
        return await forever(io);
      },
    });
    const world = await startTools(lists);
    const caller = new AbortController();
    const isAsked = world.until('read RFC9110');
    const input: Input = { document: 'RFC 9110' };
    const pending = refusal(standardsListRequirements, input, {
      context: { signal: caller.signal },
    });
    await isAsked;
    const reason = new Error('The user pressed stop.');
    caller.abort(reason);
    expect(await pending).toEqual({
      code: JsonRpcErrorCode.RequestCancelled,
      message: 'The user pressed stop.',
    });
    expect(stopped).toEqual([reason]);
  });

  it('stops the wait for the other pages with the call', async () => {
    const stopped: unknown[] = [];
    const isAsked = Promise.withResolvers<void>();
    const { entry, text } = edition(
      '2025-11-25',
      [onPage('server', 'Server', ['You MUST alpha.']), onPage('client', 'Client', [])],
      (io) => {
        io.signal.addEventListener('abort', () => stopped.push(io.signal.reason));
        isAsked.resolve();
        return forever(io);
      },
    );
    await startTools({ mcp: { bodies: ['mcp'], entries: [entry], texts: { [entry.id]: text } } });
    const caller = new AbortController();
    const input: Input = { document: 'MCP 2025-11-25', sections: ['server'] };
    const pending = refusal(standardsListRequirements, input, {
      context: { signal: caller.signal },
    });
    await isAsked.promise;
    const reason = new Error('The user pressed stop.');
    caller.abort(reason);
    expect(await pending).toEqual({
      code: JsonRpcErrorCode.RequestCancelled,
      message: 'The user pressed stop.',
    });
    expect(stopped).toEqual([reason]);
  });

  it('refuses to go on with a walk once the text has changed, and not when only its date has', async () => {
    const lists: FakeLists = {
      whatwg: {
        bodies: ['whatwg'],
        entries: [listed('whatwg', 'whatwg-fetch', 'Fetch Standard')],
        texts: {},
      },
    };
    const rules = (...words: string[]) =>
      textOf(
        '',
        [
          section(
            '1',
            'Goals',
            words.map((word) => `A name must ${word}.`),
          ),
        ],
        {
          version: '1',
        },
      );
    const serve = (text: ParsedDocument) =>
      Object.assign(lists.whatwg?.texts ?? {}, { 'whatwg-fetch': text });
    serve(rules('alpha', 'bravo'));
    await startTools(lists);
    const input: Input = { document: 'whatwg-fetch', limit: 1 };
    const cursor = (await list(input)).s.next_cursor;
    vi.setSystemTime(NOW + 4 * DAY_MS);
    expect(texts(await list({ ...input, cursor }))).toEqual(['A name must bravo.']);

    serve(rules('alpha', 'charlie'));
    vi.setSystemTime(NOW + 8 * DAY_MS);
    expect(await refusal(standardsListRequirements, { ...input, cursor })).toEqual({
      code: JsonRpcErrorCode.InvalidParams,
      reason: 'invalid_cursor',
      message: 'whatwg-fetch has changed since the first page.',
      hint: GENERAL_HINTS.invalid_cursor,
    });
    expect(texts(await list({ ...input, limit: 2 }))).toEqual([
      'A name must alpha.',
      'A name must charlie.',
    ]);
  });
});

describe('a document kept as several pages', () => {
  const VERSION = '2025-11-25';
  const document = `MCP ${VERSION}`;
  const PAGES = [
    onPage('basic', 'Overview', ['You MUST alpha.']),
    onPage('server', 'Server', ['A server MUST bravo.']),
    onPage('server/tools', 'Tools', ['A tool MUST charlie.'], { parent: 'server', level: 2 }),
    onPage('server/tools#names', 'Names', ['A name SHOULD delta.'], { level: 3 }),
    onPage('client', 'Client', ['A client MAY echo.']),
  ];
  const start = async (
    rest?: Parameters<typeof edition>[2],
    { isTimeHeld = false, sections = PAGES } = {},
  ) => {
    const { asked, entry, text } = edition(VERSION, sections, rest);
    const lists: FakeLists = {
      mcp: { bodies: ['mcp'], entries: [entry], texts: { [entry.id]: text } },
    };
    await startTools(lists, { isTimeHeld });
    return { asked, entry };
  };
  const NOT_WHOLE =
    'Not every page of MCP-2025-11-25 was read, so requirements can be missing here. unread_pages in not_listed says more.';
  const FAILED =
    'Pages that could not be read, so their requirements are missing here. Call again in a minute.';
  const GOES_ON =
    'Pages that were not read in time, so their requirements are missing here. The read goes on, and calling again in a minute adds them.';

  it('is read whole, for what is nested on another page and for the count of all', async () => {
    const { asked } = await start();
    const got = await list({ document, sections: ['server'] });
    expect(asked).toEqual(['server', 'everything']);
    expect(texts(got)).toEqual([
      'A server MUST bravo.',
      'A tool MUST charlie.',
      'A name SHOULD delta.',
    ]);
    expect(got.s).toMatchObject({ total: 3, total_unfiltered: 5, not_listed: [], not_found: [] });
    expect(got.notice.join()).not.toContain('page');
    // Once it is stored, nobody is asked again.
    expect((await list({ document })).s.total).toBe(5);
    expect(asked).toHaveLength(2);
  });

  it('says how many pages could not be read, and has them once they can', async () => {
    let isDown = true;
    await start(() => {
      if (isDown) throw silence('MCP');
      return textOf('', PAGES);
    });
    const input: Input = { document, sections: ['server'] };
    const got = await list(input);
    expect(texts(got)).toEqual(['A server MUST bravo.']);
    expect(got.s).toMatchObject({ total: 1, total_unfiltered: 1 });
    expect(got.s.not_listed).toEqual([{ reason: 'unread_pages', count: 3, note: FAILED }]);
    expect(got.notice).toContain(NOT_WHOLE);

    // The gap is said to be one in an empty list too.
    const none = await list({ ...input, contains: 'charlie' });
    expect(none.notice.slice(0, 2)).toEqual([
      NOT_WHOLE,
      'In the pages of MCP-2025-11-25 that were read, no requirement statement that fits the rest of this call contains "charlie". They have 1 in all. not_listed names what this list cannot show. For any mention at all, use standards_search_sections with documents set to MCP-2025-11-25.',
    ]);

    isDown = false;
    expect((await list(input)).s).toMatchObject({ total: 3, total_unfiltered: 5, not_listed: [] });
  });

  it('counts the pages that a whole read left out, beside what else is not listed', async () => {
    const grammar = { kind: 'code' as const, text: 'name ; MUST be there' };
    const sections = [...PAGES, onPage('schema#types', 'Types', [grammar])];
    await start(() => textOf('', sections.slice(1), { partial: true }), { sections });
    const got = await list({ document });
    expect(texts(got)[0]).toBe('A server MUST bravo.');
    expect(got.s.not_listed).toMatchObject([
      { reason: 'code_blocks', count: 1, sections: ['schema#types'] },
      { reason: 'unread_pages', count: 1, note: FAILED },
    ]);
    expect(got.notice).toContain(NOT_WHOLE);
  });

  it('does not say that a whole read showed a section to be missing, where that left out pages', async () => {
    await start(() => textOf('', PAGES.slice(1), { partial: true }));
    // It is on the page that did not come.
    const { s } = await list({ document, sections: ['Overview', 'client'] });
    expect(s.not_found).toEqual([{ section: 'Overview', reason: 'not_read', nearest: [] }]);
  });

  it('does not say how many are missing when its publisher names no pages', async () => {
    const text = textOf('RFC1', [section('1', 'Rules', ['You MUST alpha.'])], { partial: true });
    const world = await startTools(alone(text));
    const { s } = await list({ document: 'RFC 1' });
    expect(s.not_listed).toEqual([{ reason: 'unread_pages', note: FAILED }]);
    // The whole was asked for, so nobody is asked for the rest of it.
    expect(world.asked.filter((what) => what.startsWith('read '))).toEqual(['read RFC1']);
  });

  it('is empty as far as it was read', async () => {
    const part = (words: string) =>
      alone(textOf('RFC1', [section('1', 'Rules', [words])], { partial: true }));
    const REST =
      'not_listed names what this list cannot show. For any mention at all, use standards_search_sections with documents set to RFC1.';
    await startTools(part('Here are none.'));
    expect((await list({ document: 'RFC 1' })).notice.at(-1)).toBe(
      `In the pages of RFC1 that were read, no sentence is one that this method lists as a requirement. ${REST}`,
    );
    await stopTools();
    await startTools(part('You MUST alpha.'));
    expect((await list({ document: 'RFC 1', keywords: ['MAY'] })).notice.at(-1)).toBe(
      `In the pages of RFC1 that were read, no requirement statement fits this call. They have 1 in all. ${REST}`,
    );
  });

  it('is waited for 15 seconds when every section of the call was found', async () => {
    const rest = Promise.withResolvers<ParsedDocument>();
    const isAsked = Promise.withResolvers<void>();
    const { asked } = await start(
      () => {
        isAsked.resolve();
        return rest.promise;
      },
      { isTimeHeld: true },
    );
    const input: Input = { document, sections: ['server'] };
    let isDone = false;
    const pending = list(input).finally(() => {
      isDone = true;
    });
    await isAsked.promise;
    await vi.advanceTimersByTimeAsync(14_999);
    expect(isDone).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const got = await pending;
    expect(texts(got)).toEqual(['A server MUST bravo.']);
    expect(got.s.not_listed).toEqual([{ reason: 'unread_pages', count: 3, note: GOES_ON }]);
    expect(got.notice).toContain(NOT_WHOLE);

    // The read went on, as the note says, and the next call has what it brought.
    rest.resolve(textOf('', PAGES));
    expect((await list(input)).s).toMatchObject({ total: 3, not_listed: [] });
    expect(asked).toEqual(['server', 'everything']);
  });

  it.each([
    ['the first time', 1],
    ['when the first try failed', 2],
  ])(
    'is waited for as long as the call has when a section was not found, %s',
    async (_name, tries) => {
      const isAsked = Promise.withResolvers<void>();
      let count = 0;
      await start(
        (io) => {
          count++;
          if (count < tries) throw silence('MCP');
          isAsked.resolve();
          return forever(io);
        },
        { isTimeHeld: true },
      );
      let isDone = false;
      const pending = list({ document, sections: ['server', 'Teapots'] }).finally(() => {
        isDone = true;
      });
      await isAsked.promise;
      await vi.advanceTimersByTimeAsync(44_999);
      expect(isDone).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      const got = await pending;
      expect(count).toBe(tries);
      expect(texts(got)).toEqual(['A server MUST bravo.']);
      expect(got.s.not_found).toEqual([{ section: 'Teapots', reason: 'not_read', nearest: [] }]);
      expect(got.s.not_listed).toEqual([{ reason: 'unread_pages', count: 3, note: GOES_ON }]);
      expect(got.notice.slice(0, 2)).toEqual([
        '1 of the sections was not found, so its requirements are missing here. not_found names it.',
        NOT_WHOLE,
      ]);
    },
  );

  it('has a paragraph that the call names also in the whole', async () => {
    const rule = { text: 'A server MUST bravo.', anchor: 'rule', ids: ['rule'] };
    const sections = [onPage('server', 'Server', [rule]), ...PAGES.slice(3)];
    const { asked } = await start(undefined, { sections });
    const got = await list({ document, sections: ['server#rule'] });
    expect(asked).toEqual(['server', 'everything']);
    expect(got.s).toMatchObject({ total: 1, total_unfiltered: 3, not_found: [] });
  });

  it('tells a section that is not there from one on a page nobody read', async () => {
    let isDown = true;
    await start(() => {
      if (isDown) throw silence('MCP');
      return textOf('', PAGES);
    });
    const input: Input = { document, sections: ['server', 'Teapots'] };
    const reasons = async () => (await list(input)).s.not_found.map(({ reason }) => reason);
    expect(await reasons()).toEqual(['not_read']);
    isDown = false;
    expect(await reasons()).toEqual(['not_in_document']);
  });

  it('fails when it is asked for whole and nothing of it comes', async () => {
    await start(() => {
      throw silence('modelcontextprotocol.io');
    });
    expect(await refusal(standardsListRequirements, { document })).toEqual({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'source_unavailable',
      message: 'modelcontextprotocol.io did not answer.',
      hint: GENERAL_HINTS.source_unavailable,
      retryable: true,
    });
  });

  it('that has grown since the first page of a walk is another text', async () => {
    let isDown = true;
    await start(() => {
      if (isDown) throw silence('MCP');
      return textOf('', PAGES);
    });
    const input: Input = { document, sections: ['server/tools'], limit: 1 };
    const first = await list(input);
    expect(first.s.total).toBe(2);
    isDown = false;
    const cursor = first.s.next_cursor;
    expect(await refusal(standardsListRequirements, { ...input, cursor })).toMatchObject({
      reason: 'invalid_cursor',
      message: 'MCP-2025-11-25 has changed since the first page.',
    });
  });
});
