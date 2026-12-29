/**
 * @fileoverview The search over documents, called as a client calls it: its rows on both surfaces, its filters and order, each notice and error, and walks through all pages.
 * @module tests/mcp-server/tools/definitions/standards-search-documents.tool
 */

import '../tool-env.js';

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, vi } from 'vitest';
import { standardsListReference } from '../../../../src/mcp-server/tools/definitions/standards-list-reference.tool.js';
import { standardsSearchDocuments } from '../../../../src/mcp-server/tools/definitions/standards-search-documents.tool.js';
import { standardsSearchSections } from '../../../../src/mcp-server/tools/definitions/standards-search-sections.tool.js';
import { type Answer, call, expectPieces, href, refusal } from '../read-back.js';
import { shelf } from '../shelf.js';
import { DAY_MS, type FakeLists, listed, NOW, startTools, stock } from '../tool-world.js';

type Input = Parameters<typeof call<typeof standardsSearchDocuments>>[1];
type Found = Answer<Awaited<ReturnType<typeof call<typeof standardsSearchDocuments>>>['s']>;

/** Calls the tool, and finds each row in `content[]` with nothing added and nothing left out. */
async function search(input: Input): Promise<Found> {
  const answer = await call(standardsSearchDocuments, input);
  const { parts, s } = answer;
  const some = s.total_some_words;
  expect(parts[0]?.head).toBe(
    `total: ${s.total}${some === undefined ? '' : ` · total_some_words: ${some}`}`,
  );
  const rows = parts.slice(1).filter(({ head }) => !head.startsWith('next_cursor'));
  expect(rows).toHaveLength(s.results.length);
  for (const [i, row] of s.results.entries()) {
    const part = rows[i];
    if (!part) throw new Error(`Row ${i} is missing.`);
    expect(part.head).toBe(`‹${row.id}›: [${row.title}](${href(row.url)})`);
    const { id: _, is_current, is_draft, superseded_by, title: __, url: ___, ...others } = row;
    const { missing_words: missing = [], ...rest } = others;
    expectPieces(part, [
      ...(missing.length === 0
        ? []
        : [`missing_words: ${missing.map((each) => `‹${each}›`).join(', ')}`]),
      `is_current: ${is_current ?? 'unknown'}`,
      `is_draft: ${is_draft ?? 'unknown'}`,
      ...Object.entries(rest).map(([name, value]) => `${name}: ${value}`),
      ...(superseded_by.length === 0
        ? []
        : [`superseded_by: ${superseded_by.map((each) => `‹${each}›`).join(', ')}`]),
    ]);
  }
  return answer;
}

const ids = ({ s }: Pick<Found, 's'>) => s.results.map(({ id }) => id);

async function searchShelf(input: Input): Promise<Found> {
  await startTools(shelf());
  return search(input);
}

describe('a result', () => {
  it('is the whole record of each document', async () => {
    await startTools(shelf());
    await stock('RFC9110');

    const { notice, s, text } = await search({ query: 'semantics', bodies: ['ietf'] });

    expect(notice).toEqual([]);
    expect(s).toEqual({
      total: 2,
      results: [
        {
          id: 'RFC9110',
          title: 'HTTP Semantics',
          body: 'ietf',
          published: '2022-06',
          group: 'httpbis',
          is_current: true,
          is_draft: false,
          matched: 'all_words',
          status: 'Internet Standard',
          superseded_by: [],
          text: 'indexed',
          url: 'https://www.rfc-editor.org/info/rfc9110',
        },
        {
          id: 'RFC7231',
          title: 'Hypertext Transfer Protocol (HTTP/1.1): Semantics and Content',
          body: 'ietf',
          published: '2014-06',
          group: 'httpbis',
          is_current: false,
          is_draft: false,
          matched: 'all_words',
          status: 'Proposed Standard',
          superseded_by: ['RFC9110'],
          text: 'live',
          url: 'https://www.rfc-editor.org/info/rfc7231',
        },
      ],
    });
    expect(text.split('\n').slice(0, 8)).toEqual([
      'total: 2',
      '',
      '`RFC9110`: [HTTP Semantics](<https://www.rfc-editor.org/info/rfc9110>)',
      '',
      '- status: Internet Standard · is_current: true · is_draft: false',
      '- matched: all_words',
      '- body: ietf · published: 2022-06 · group: httpbis · text: indexed',
      '',
    ]);
  });

  it('names what replaced it by title when that is not in the catalog, and leaves out what is not known', async () => {
    const lists = shelf();
    const { published: _, ...undated } = listed(
      'oasis',
      'ODD-1.0',
      'Odd </a> [x](y) `z` *w* & &amp; #',
      {
        status: 'A *new* state',
        supersededBy: [{ title: 'Elsewhere | `9`', url: 'https://else.test/' }],
      },
    );
    const { textUrl: __, ...linkOnly } = listed('oasis', 'ODD-2.0', 'Odd as well', {
      status: 'A *new* state',
    });
    lists.oasis?.entries?.push(undated, linkOnly);
    await startTools(lists);

    const { s } = await search({ query: 'odd' });

    const rows = new Map(s.results.map((row) => [row.id, row]));
    expect(rows.get('ODD-1.0')).toEqual({
      id: 'ODD-1.0',
      title: 'Odd </a> [x](y) `z` *w* & &amp; #',
      body: 'oasis',
      is_current: false,
      matched: 'all_words',
      status: 'A *new* state',
      superseded_by: ['Elsewhere | `9`'],
      text: 'live',
      url: 'https://oasis.test/ODD-1.0',
    });
    expect(rows.get('ODD-2.0')).toMatchObject({ text: 'link_only', superseded_by: [] });
    expect(rows.get('ODD-2.0')).not.toHaveProperty('is_current');
  });
});

describe('two words side by side', () => {
  it('match a name that writes them as one, unless they are in quotes', async () => {
    const entries = [
      listed('ietf', 'RFC6455', 'The WebSocket Protocol'),
      listed('ietf', 'RFC2', 'A Socket for the Web'),
      listed('ietf', 'RFC3', 'Socket Protocol'),
    ];
    await startTools({ ietf: { bodies: ['ietf'], entries } });
    expect(ids(await search({ query: 'web sockets' })).sort()).toEqual(['RFC2', 'RFC6455']);
    expect(ids(await search({ query: 'web sockets protocol' }))).toEqual(['RFC6455']);
    expect(ids(await search({ query: '"web" "socket"' }))).toEqual(['RFC2']);
    // Words that don't stand together are not joined.
    const apart = await search({ query: 'web protocol socket' });
    expect(apart.s.total).toBe(0);
  });
});

describe('when no document has every word', () => {
  const lists = (): FakeLists => ({
    ietf: {
      bodies: ['ietf'],
      entries: [
        listed('ietf', 'RFC1', 'HTTP Status Codes', { published: '2020' }),
        listed('ietf', 'RFC2', 'HTTP Headers', { published: '2010' }),
        listed('ietf', 'draft-limits', 'Rate Limits', {
          status: 'Active',
          adopted: true,
          abstract: 'Header fields for HTTP.',
          published: '2026',
        }),
        listed('ietf', 'draft-gone', 'HTTP Rate Header', { status: 'Expired', published: '2015' }),
      ],
    },
  });
  const query = 'HTTP rate limiting headers "teapot"';

  it('lists those with some of them, the most words first, and names what each lacks', async () => {
    await startTools(lists());
    const got = await search({ query });
    expect(got.s).toMatchObject({ total: 0, total_some_words: 3 });
    expect(got.s.results.map((row) => [row.id, row.matched, row.missing_words])).toEqual([
      ['draft-limits', 'some_words', ['teapot']],
      ['RFC2', 'some_words', ['rate', 'limiting', 'teapot']],
      ['RFC1', 'some_words', ['rate', 'limiting', 'headers', 'teapot']],
    ]);
    expect(got.notice[0]).toBe(
      'No document has all of these words in its title, abstract, or keywords. These have some of them, and missing_words names the rest. For wording inside a document, use standards_search_sections.',
    );
    const newest = await search({ query, sort: 'newest', limit: 2 });
    expect(ids(newest)).toEqual(['draft-limits', 'RFC2']);
    const rest = await search({ query, sort: 'newest', cursor: newest.s.next_cursor });
    expect(ids(rest)).toEqual(['RFC1']);
    expect(rest.s.total_some_words).toBe(3);
  });

  it('says which filter hides one that has them all', async () => {
    await startTools(lists());
    const got = await search({ query: 'http codes', published_after: '2021' });
    expect(ids(got)).toEqual(['draft-limits']);
    expect(got.notice[0]).toContain('Without published_after there is 1.');
  });

  it('has nothing to add for one word, or when no word is anywhere', async () => {
    await startTools(lists());
    for (const none of ['teapot', 'teapot kettle']) {
      const got = await search({ query: none });
      expect(got.s).toMatchObject({ total: 0, results: [] });
      expect(got.s).not.toHaveProperty('total_some_words');
      expect(got.notice[0]).toContain('No title, abstract, or keyword matches.');
    }
  });

  it('does not look for the words of a requirement', async () => {
    await startTools(lists());
    const got = await search({ query: 'what headers must HTTP have' });
    expect(got.s).toMatchObject({ total: 0, total_some_words: 3 });
    const asked = await search({ query: 'must HTTP headers' });
    expect(ids(asked)).toEqual(['RFC2', 'draft-limits']);
    expect(asked.s.total).toBe(2);
  });
});

/** Documents with one word in common, one of each tier, listed the wrong way round. */
const teapots = (): FakeLists => ({
  'ietf-draft': {
    bodies: ['ietf'],
    entries: [
      listed('ietf', 'draft-jones-teapot', 'Teapot', { status: 'Active', published: '2026-12-01' }),
      listed('ietf', 'draft-old-teapot', 'Teapot Gone', {
        status: 'Expired',
        published: '2010-01',
      }),
      listed('ietf', 'draft-old2-teapot', 'Teapot Gone Too', {
        status: 'Replaced',
        published: '2011-01',
      }),
      listed('ietf', 'draft-ietf-pots-teapot', 'Teapot Work', {
        status: 'Active',
        adopted: true,
        group: 'pots',
        published: '2026-11-01',
      }),
    ],
  },
  'ietf-rfc': {
    bodies: ['ietf'],
    entries: [
      listed('ietf', 'RFC1', 'Teapot Control of Old', { status: 'Historic', published: '2001-04' }),
      listed('ietf', 'RFC2', 'Teapot Control', { published: '2014-04-01', group: 'pots' }),
    ],
  },
  w3c: {
    bodies: ['w3c'],
    entries: [
      listed('w3c', 'teapot', 'Teapot', { published: '1999-05', status: 'Retired' }),
      listed('w3c', 'pot-names', 'Names of the Teapot', { published: '2020' }),
    ],
  },
});

describe('order', () => {
  it('puts an exact title first, then current ones, adopted drafts, old ones, and drafts by individuals', async () => {
    await startTools(teapots());

    const found = ids(await search({ query: 'teapot' }));

    expect(found).toHaveLength(6);
    expect(found[0]).toBe('teapot');
    expect(found.slice(1, 3).sort()).toEqual(['RFC2', 'pot-names']);
    expect(found.slice(3)).toEqual(['draft-ietf-pots-teapot', 'RFC1', 'draft-jones-teapot']);
  });

  it.each<[string, Input]>([
    ['asked for', { query: 'teapot', sort: 'newest' }],
    ['in capitals', { query: 'teapot', sort: ' NEWEST ' as never }],
    ['without words', { bodies: ['ietf', 'w3c'] }],
    ['without words, whatever is asked', { bodies: ['ietf', 'w3c'], sort: 'relevance' }],
  ])('is by date when newest is %s', async (_name, input) => {
    await startTools(teapots());
    expect(ids(await search(input))).toEqual([
      ...['draft-jones-teapot', 'draft-ietf-pots-teapot', 'pot-names'],
      ...['RFC2', 'RFC1', 'teapot'],
    ]);
  });
});

describe('filters', () => {
  const published = { include_drafts: false };
  it.each<[name: string, input: Input, expected: string[]]>([
    ['a publisher', { bodies: ['w3c'] }, ['pot-names', 'teapot']],
    ['a publisher by another name', { bodies: 'WCAG' as never }, ['pot-names', 'teapot']],
    ['a status in any case', { statuses: ['proposed STANDARD'] }, ['RFC2']],
    ['a lone status', { statuses: 'Historic' as never }, ['RFC1']],
    [
      'stale drafts by status',
      { statuses: ['Expired', 'Replaced'] },
      ['draft-old2-teapot', 'draft-old-teapot'],
    ],
    ['a group in any case', { group: ' POTS ' }, ['draft-ietf-pots-teapot', 'RFC2']],
    ['no drafts', { group: 'pots', include_drafts: false }, ['RFC2']],
    ['no drafts, as text', { group: 'pots', include_drafts: 'False' as never }, ['RFC2']],
    ['from a day on', { published_after: '2014-04-01', ...published }, ['pot-names', 'RFC2']],
    ['from the day after', { published_after: '2014-04-02', ...published }, ['pot-names']],
    ['up to a day', { published_before: '2014-04-01', ...published }, ['RFC2', 'RFC1', 'teapot']],
    ['up to the day before', { published_before: '2014-03-31', ...published }, ['RFC1', 'teapot']],
    [
      'a date less precise than the filter, on a day in it',
      { published_after: '2020-12-31', published_before: '2020-12-31' },
      ['pot-names'],
    ],
    ['months', { published_after: '1999-05', published_before: '2001-04' }, ['RFC1', 'teapot']],
    ['a year', { published_after: '2014', published_before: '2014' }, ['RFC2']],
  ])('keeps to %s', async (_name, input, expected) => {
    await startTools(teapots());
    const { s } = await search(input);
    expect(ids({ s })).toEqual(expected);
    expect(s.total).toBe(expected.length);
  });
});

const STALE =
  '1 expired, replaced, or withdrawn Internet-Draft also matches. Set statuses to Expired, Replaced, Withdrawn by Submitter, or Withdrawn by IETF to list them.';

it('takes a year from before the first standard', async () => {
  await startTools(teapots());
  expect((await search({ bodies: ['w3c'], published_after: '1900' })).s.total).toBe(2);
});

describe('notices', () => {
  it.each<[name: string, input: Input, notice: string[]]>([
    [
      'words alone that nothing has',
      { query: 'zebra' },
      [
        'No title, abstract, or keyword matches. For wording inside a document, use standards_search_sections.',
      ],
    ],
    [
      'a filter alone that nothing has',
      { group: 'zebras' },
      [
        'No document fits these filters. Give words of a title in query instead.',
        'No document has the group "zebras". Groups are known for the IETF (httpbis), OASIS (mqtt), MCP (Standards Track), and OpenTelemetry (trace). For another publisher, give words of a title in query.',
      ],
    ],
    [
      'a known group excluded by other filters gets no unknown-group notice',
      { group: 'httpbis', bodies: ['w3c'] },
      ['No document fits these filters. Without group there are 2.'],
    ],
    [
      'a date range written backwards explains why no date fits both',
      { published_after: '2026-01-01', published_before: '2020-01-01' },
      [
        'No document fits these filters. published_after (2026-01-01) is later than published_before (2020-01-01), so no date fits both.',
      ],
    ],
    [
      'a valid overlapping partial date range (2026-06 with 2026) is not backwards',
      { published_after: '2026-06', published_before: '2026', bodies: ['nist'] },
      ['No document fits these filters. Without published_after there is 1.'],
    ],
    [
      'two filters in the way, with the one that helps most',
      { query: 'semantics', bodies: ['w3c'] },
      ['No title, abstract, or keyword matches. Without query there are 2.'],
    ],
    [
      'one document behind a filter',
      { group: 'httpapi', published_after: '2025-08', include_drafts: false },
      ['No document fits these filters. Without include_drafts there is 1.'],
    ],
    [
      'dates in the way',
      { bodies: ['nist'], published_before: '2019' },
      ['No document fits these filters. Without published_before there is 1.'],
    ],
    [
      'an unknown status of one publisher, beside a known one',
      { statuses: ['Gone', 'recommendation'], bodies: ['w3c'] },
      [
        'No W3C document has the status "Gone". standards_list_reference with topic statuses lists them.',
      ],
    ],
    [
      'an unknown status, and what helps',
      { statuses: ['Gone'], bodies: ['w3c', 'nist'] },
      [
        'No document fits these filters. Without statuses there are 3.',
        'No W3C or NIST document has the status "Gone". standards_list_reference with topic statuses lists them.',
      ],
    ],
    [
      'an unknown status of all publishers',
      { statuses: ['Gone'] },
      [
        'No document fits these filters. Give words of a title in query instead.',
        'No document has the status "Gone". standards_list_reference with topic statuses lists them.',
      ],
    ],
    [
      'drafts left out, and a limit over the cap',
      { query: 'quantum', limit: 1e20 },
      [
        'No title, abstract, or keyword matches. For wording inside a document, use standards_search_sections.',
        STALE,
        'limit 100000000000000000000 was lowered to 1000, the most one call returns.',
      ],
    ],
    [
      'more than sixteen words',
      { query: 'a1 a2 a3 a4 a5 a6 a7 a8 a9 a10 a11 a12 a13 a14 a15 a16 semantics http' },
      [
        'No title, abstract, or keyword matches. For wording inside a document, use standards_search_sections.',
        'Only the first 16 words were used. Left out: semantics http',
      ],
    ],
  ])('%s', async (_name, input, notice) => {
    expect((await searchShelf(input)).notice).toEqual(notice);
  });

  it.each<Input>([
    { query: 'semantics', bodies: ['w3c'], published_after: '2024' },
    { query: 'transfer', group: 'nobody' },
    { statuses: ['Final'], published_after: '2021', bodies: ['nist'] },
  ])('gives a number that the call without that filter returns: %j', async (input) => {
    const { notice } = await searchShelf(input);
    const [, name = '', count] =
      /Without (\w+) there (?:is|are) (\d+)\./.exec(notice[0] ?? '') ?? [];
    expect(Object.keys(input)).toContain(name);
    const wider = Object.fromEntries(Object.entries(input).filter(([key]) => key !== name));
    expect((await search(wider)).s.total).toBe(Number(count));
  });

  it('counts the stale drafts that naming their statuses lists', async () => {
    await startTools(teapots());
    const { notice } = await search({ query: 'teapot' });
    expect(notice).toEqual([
      '2 expired, replaced, or withdrawn Internet-Drafts also match. Set statuses to Expired, Replaced, Withdrawn by Submitter, or Withdrawn by IETF to list them.',
    ]);
    const { s } = await search({
      query: 'teapot',
      statuses: ['Expired', 'Replaced', 'Withdrawn by Submitter', 'Withdrawn by IETF'],
    });
    expect(s.total).toBe(2);
  });

  it('names a list that could not be read, by its own name where the publisher has several', async () => {
    const lists = shelf();
    Object.assign(lists['ietf-draft'] ?? {}, { fails: 'error' });
    Object.assign(lists.nist ?? {}, { fails: 'error' });
    await startTools(lists);

    const { notice, s } = await search({ query: 'semantics' });

    expect(s.total).toBe(2);
    expect(notice).toEqual([
      'The IETF list "ietf-draft" could not be read, so its documents are missing here. Call again in a minute.',
      'The NIST list could not be read, so its documents are missing here. Call again in a minute.',
    ]);
  });

  it('says when a site takes requests again whose hourly limit is used up, also on the next call', async () => {
    const lists = shelf();
    Object.assign(lists.nist ?? {}, { fails: 'quota' });
    await startTools(lists);
    const until = 'The site takes no more requests until 2026-12-24 12:31 UTC. Call again then.';
    for (const call of ['first', 'second']) {
      const { notice } = await search({ query: 'semantics' });
      expect(notice, call).toEqual([
        `The NIST list could not be read, so its documents are missing here. ${until}`,
      ]);
    }
    expect(await refusal(standardsSearchDocuments, { bodies: ['nist'] })).toMatchObject({
      reason: 'source_unavailable',
      hint: until,
    });
  });

  it('says that a list is still being read', async () => {
    const lists = shelf();
    Object.assign(lists.oasis ?? {}, { fails: 'hang' });
    const world = await startTools(lists, { isTimeHeld: true });
    const isAsked = world.until('list oasis');

    const pending = search({ query: 'semantics' });
    await isAsked;
    await vi.advanceTimersByTimeAsync(45_000);

    const { notice, s } = await pending;
    expect(s.total).toBe(2);
    expect(notice).toEqual([
      'The OASIS list is still being read, so its documents are missing here. Call again in a minute.',
    ]);
  });

  it('names a late list for the documents that come from it, and for no other', async () => {
    const lists = shelf();
    Object.assign(lists.w3c ?? {}, { readAt: new Date(NOW - 3 * DAY_MS).toISOString() });
    await startTools(lists);
    const late =
      'The W3C list was last read on 2026-12-21. What it says of whether a document is current may be out of date.';
    expect((await search({ query: 'accessibility' })).notice).toEqual([late]);
    expect((await search({ query: 'semantics' })).notice).toEqual([]);
    expect((await search({ bodies: ['w3c'], limit: 1 })).notice).toEqual([late]);
  });

  it('reports an unknown group for requested bodies on a fresh catalog, and skips it when a group-bearing list is unread', async () => {
    const lists = shelf();
    Object.assign(lists.oasis ?? {}, { fails: 'error' });
    await startTools(lists);

    // Fresh catalog scoped to IETF: only IETF is read, so the notice scopes to IETF.
    expect((await search({ group: 'zebras', bodies: ['ietf'] })).notice).toEqual([
      'No document fits these filters. Without group there are 6.',
      'No IETF document has the group "zebras". Groups are known for the IETF (httpbis), OASIS (mqtt), MCP (Standards Track), and OpenTelemetry (trace). For another publisher, give words of a title in query.',
    ]);

    // Unscoped search while OASIS (a group-bearing list) failed: suppress the unknown-group claim.
    const unscoped = (await search({ group: 'zebras' })).notice;
    expect(unscoped.some((line) => line.includes('No document has the group'))).toBe(false);
  });

  it('still reports an unscoped unknown group when only a non-group publisher list failed', async () => {
    const lists = shelf();
    Object.assign(lists.w3c ?? {}, { fails: 'error' });
    await startTools(lists);

    const { notice } = await search({ group: 'zebras' });
    expect(notice).toContain(
      'No document has the group "zebras". Groups are known for the IETF (httpbis), OASIS (mqtt), MCP (Standards Track), and OpenTelemetry (trace). For another publisher, give words of a title in query.',
    );
  });
});

const HINTS = {
  invalid_input:
    'Correct the argument named in the message and call again. Give query or at least one of bodies, statuses, group, published_after, and published_before, and write a date as YYYY, YYYY-MM, or YYYY-MM-DD.',
  invalid_cursor:
    'Repeat the call with the same arguments and no cursor to start again from the first page.',
  source_unavailable:
    'Wait a minute and call again. The message names the publisher that did not answer.',
};
const NOTHING_GIVEN =
  'There is nothing to search by: give words, a publisher, a status, a group, or a date.';

describe('errors', () => {
  it.each<[name: string, input: Input, message: string]>([
    ['nothing to search by', {}, NOTHING_GIVEN],
    [
      'only what narrows nothing down',
      { include_drafts: false, sort: 'newest', limit: 5 },
      NOTHING_GIVEN,
    ],
    [
      'blanks',
      {
        query: ' ',
        bodies: '' as never,
        statuses: [' '],
        group: '',
        published_after: ' ',
        cursor: '',
      },
      NOTHING_GIVEN,
    ],
    ['a query without a word', { query: '§ …' }, 'There is no word to search for in "§ …".'],
    [
      'a day that does not exist',
      { published_after: '2026-02-30' },
      '"2026-02-30" is not a date. Write it as YYYY, YYYY-MM, or YYYY-MM-DD.',
    ],
    [
      'a month that does not exist',
      { published_before: '2026-13' },
      '"2026-13" is not a date. Write it as YYYY, YYYY-MM, or YYYY-MM-DD.',
    ],
  ])('refuses %s', async (_name, input, message) => {
    const world = await startTools(shelf());
    expect(await refusal(standardsSearchDocuments, input)).toEqual({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'invalid_input',
      message,
      hint: HINTS.invalid_input,
    });
    expect(world.asked).toEqual([]);
  });

  it('fails when no list of the publishers in question can be read', async () => {
    const lists = shelf();
    for (const id of ['oasis', 'nist']) Object.assign(lists[id] ?? {}, { fails: 'error' });
    await startTools(lists);
    expect(await refusal(standardsSearchDocuments, { bodies: ['nist', 'oasis'] })).toEqual({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'source_unavailable',
      message:
        'Nothing could be searched: the list of NIST and the list of OASIS could not be read.',
      hint: HINTS.source_unavailable,
      retryable: true,
    });
  });

  it("ends with the caller's own reason when the caller gives up", async () => {
    const lists = shelf();
    Object.assign(lists.oasis ?? {}, { fails: 'hang' });
    const world = await startTools(lists);
    const caller = new AbortController();
    const isAsked = world.until('list oasis');
    const pending = refusal(
      standardsSearchDocuments,
      { bodies: ['oasis'] },
      { context: { signal: caller.signal } },
    );
    await isAsked;
    caller.abort(new Error('The user pressed stop.'));
    expect(await pending).toEqual({
      code: JsonRpcErrorCode.RequestCancelled,
      message: 'The user pressed stop.',
    });
  });
});

describe('a walk through all pages', () => {
  it.each<[number, Input]>([
    [1, { query: 'teapot' }],
    [7, { query: 'teapot' }],
    [1, { bodies: ['ietf', 'w3c'] }],
    [4, { bodies: ['ietf', 'w3c'] }],
  ])('%i at a time, by %j', async (limit, input) => {
    await startTools(teapots());
    const whole = await search({ ...input, limit: 1000 });
    expect(whole.s.total).toBe(6);
    expect(whole.s).not.toHaveProperty('next_cursor');

    const pages: Found[] = [];
    let cursor: string | undefined;
    do {
      const page = await search({ ...input, limit, ...(cursor !== undefined && { cursor }) });
      pages.push(page);
      cursor = page.s.next_cursor;
    } while (cursor !== undefined && pages.length < 10);

    expect(pages.flatMap(ids)).toEqual(ids(whole));
    expect(pages.map(({ s }) => s.total)).toEqual(pages.map(() => 6));
    expect(pages).toHaveLength(Math.ceil(6 / limit));
  });

  it('refuses a cursor that is not from this list', async () => {
    await startTools(teapots());
    const input: Input = { query: 'teapot', limit: 1 };
    const { s } = await search(input);
    const own = s.next_cursor ?? '';
    await stock('RFC1', 'RFC2');
    const others = await call(standardsSearchSections, {
      query: 'words',
      documents: ['RFC 1', 'RFC 2'],
      limit: 1,
    });
    expect(others.s.next_cursor).toBeDefined();
    const refused: [string, Input][] = [
      ['damaged', { ...input, cursor: 'x.y' }],
      ['from another tool', { ...input, cursor: others.s.next_cursor }],
      ['for other words', { ...input, query: 'control', cursor: own }],
      ['for a publisher', { ...input, bodies: ['ietf'], cursor: own }],
      ['for a status', { ...input, statuses: ['Active'], cursor: own }],
      ['for a group', { ...input, group: 'pots', cursor: own }],
      ['for a date', { ...input, published_after: '1990', cursor: own }],
      ['for another end', { ...input, published_before: '2030', cursor: own }],
      ['without drafts', { ...input, include_drafts: false, cursor: own }],
      ['in another order', { ...input, sort: 'newest', cursor: own }],
    ];
    for (const [name, wrong] of refused) {
      expect(await refusal(standardsSearchDocuments, wrong), name).toMatchObject({
        code: JsonRpcErrorCode.InvalidParams,
        reason: 'invalid_cursor',
        hint: HINTS.invalid_cursor,
      });
    }
    const next = await search({ ...input, sort: 'relevance', cursor: own });
    expect(next.s.results).toHaveLength(1);
  });
});

describe('what people paste', () => {
  it.each(['HTTP Semantics', '“HTTP Semantics”', 'http  semantics.', 'RFC 9110', 'rfc9110'])(
    'finds the document called %s first',
    async (query) => {
      expect(ids(await searchShelf({ query }))[0]).toBe('RFC9110');
    },
  );

  it.each(['Caf\u00e9 Protocol', 'Cafe\u0301 Protocol', 'cafe protocol', 'Caf\u00e9–Protocol'])(
    'finds an accented title written %j',
    async (query) => {
      const lists = shelf();
      lists.w3c?.entries?.push(listed('w3c', 'cafe', 'The Caf\u00e9 Protocol'));
      await startTools(lists);
      expect(ids(await search({ query }))).toEqual(['cafe']);
    },
  );

  it('knows every status that the reference lists for a publisher', async () => {
    await startTools(shelf());
    const { s } = await call(standardsListReference, { topic: 'statuses' });
    expect(s.statuses?.length).toBeGreaterThan(50);
    const bodies = Object.groupBy(s.statuses ?? [], ({ body }) => body);
    for (const [body, rows = []] of Object.entries(bodies)) {
      const statuses = rows.map(({ status }) =>
        status
          .replace(/^\{number\}/, '2nd')
          .replace('{number}', '01')
          .replace('{release}', '1.0.3'),
      );
      expect(statuses.join()).not.toContain('{');
      const { notice } = await search({
        bodies: [body as never],
        statuses,
        published_after: '1960',
      });
      expect(
        notice.filter((line) => line.includes('has the status')),
        body,
      ).toEqual([]);
    }
  });
});
