/**
 * @fileoverview The search over sections, called as a client calls it: its rows on both surfaces, each notice and error, the hints that lead on, and walks through all pages.
 * @module tests/mcp-server/tools/definitions/standards-search-sections.tool
 */

import '../tool-env.js';

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, vi } from 'vitest';
import { standardsGetDocuments } from '../../../../src/mcp-server/tools/definitions/standards-get-documents.tool.js';
import { standardsGetSections } from '../../../../src/mcp-server/tools/definitions/standards-get-sections.tool.js';
import { standardsSearchDocuments } from '../../../../src/mcp-server/tools/definitions/standards-search-documents.tool.js';
import { standardsSearchSections } from '../../../../src/mcp-server/tools/definitions/standards-search-sections.tool.js';
import { type Answer, call, expectPieces, href, refusal } from '../read-back.js';
import { RFCS, SERVICE_UNAVAILABLE, shelf } from '../shelf.js';
import {
  DAY_MS,
  forever,
  listed,
  NOW,
  section,
  silence,
  startTools,
  stock,
  textOf,
} from '../tool-world.js';

type Input = Parameters<typeof call<typeof standardsSearchSections>>[1];
type Found = Answer<Awaited<ReturnType<typeof call<typeof standardsSearchSections>>>['s']>;

/** Calls the tool, and finds each row in `content[]` with nothing added and nothing left out. */
async function search(input: Input): Promise<Found> {
  const answer = await call(standardsSearchSections, input);
  const { parts, s } = answer;
  expect(parts[0]?.head).toBe(
    `total: ${s.total} · total_some_words: ${s.total_some_words} · superseded_matches: ${s.superseded_matches} · searched_for: ${s.searched_for.map((term) => `‹${term}›`).join(', ')}`,
  );
  for (const [i, row] of s.results.entries()) {
    const part = parts[i + 1];
    if (!part) throw new Error(`Row ${i} is missing.`);
    const { passage } = row;
    expect(part.head).toBe(
      `‹${row.document}› § ‹${row.section}›: [${row.heading || href(row.url)}](${href(row.url)})`,
    );
    expectPieces(part, [
      `status: ${row.status}`,
      `is_current: ${row.is_current ?? 'unknown'}`,
      `is_draft: ${row.is_draft ?? 'unknown'}`,
      `matched: ${row.matched}`,
      `informative: ${row.informative}`,
      ...(row.version === undefined ? [] : [`version: ${row.version}`]),
      ...(row.anchor === undefined ? [] : [`anchor: ‹${row.anchor}›`]),
      ...(row.missing_words.length === 0
        ? []
        : [`missing_words: ${row.missing_words.map((word) => `‹${word}›`).join(', ')}`]),
      ...(row.keywords.length === 0
        ? []
        : [`keywords: ${row.keywords.map((word) => `‹${word}›`).join(', ')}`]),
    ]);
    if (row.path.length > 0) expect(part.items).toContain(`path: ${row.path.join(' › ')}`);
    expect(part.fences.map(({ text }) => text)).toEqual(passage ? [passage.text] : []);
    if (!passage) continue;
    const [headLine = '', mergedLine] = (part.fences[0]?.label ?? '').split('\n');
    const label = headLine.split(' · ');
    expect(label[0]).toBe(passage.kind);
    expect(label.includes('informative: not normative')).toBe(passage.informative);
    expect(label.includes('whole: false, part of a longer block')).toBe(!passage.whole);
    expect(label.includes(`page: ${passage.page}`)).toBe(passage.page !== undefined);
    expect(label.includes(`anchor: ‹${passage.anchor}›`)).toBe(passage.anchor !== undefined);
    expect(mergedLine?.startsWith('merged_cells: ')).toBe(
      passage.merged_cells !== undefined ? true : undefined,
    );
  }
  return answer;
}

const at = ({ s }: Found) => s.results.map((row) => `${row.document} ${row.section}`);

/** The shelf with every RFC stored. */
async function searchRfcs(input: Input): Promise<Found> {
  await startTools(shelf());
  await stock(...RFCS);
  return search({ bodies: ['ietf'], ...input });
}

describe('a result', () => {
  it('has the place, the standing, and the words of each section', async () => {
    const { s, text } = await searchRfcs({ query: 'client retry 503', limit: 1 });

    expect(s).toEqual({
      searched_for: ['client', 'retry', '503'],
      total: 2,
      total_some_words: 0,
      superseded_matches: 1,
      results: [
        {
          document: 'RFC9110',
          section: '15.6.4',
          heading: '503 Service Unavailable',
          url: 'https://text.test/#section-15.6.4',
          path: ['15 Status Codes', '15.6 Server Error 5xx'],
          anchor: 'section-15.6.4',
          informative: false,
          is_current: true,
          is_draft: false,
          status: 'Internet Standard',
          matched: 'all_words',
          missing_words: [],
          keywords: ['MAY'],
          passage: {
            kind: 'paragraph',
            informative: false,
            anchor: 'section-15.6.4-1',
            text: SERVICE_UNAVAILABLE,
            whole: true,
          },
        },
      ],
      coverage: [
        { body: 'ietf', documents: 5, indexed: 5, read_now: 0, unreadable: 0, complete: true },
      ],
      not_searched: [],
      documents: [
        {
          id: 'RFC9110',
          title: 'HTTP Semantics',
          body: 'ietf',
          published: '2022-06',
          version: '2022-06',
          url: 'https://www.rfc-editor.org/info/rfc9110',
          text: 'indexed',
          currency: {
            is_current: true,
            is_draft: false,
            status: 'Internet Standard',
            superseded_by: [],
            updated_by: [],
            newer_in_series: [],
            checked_at: '2026-12-24T12:00:00.000Z',
          },
          attribution: 'HTTP Semantics. RFC9110.',
          licence: 'IETF Trust Legal Provisions',
          licence_url: 'https://trustee.ietf.org/license-info',
        },
      ],
      next_cursor: expect.any(String),
      notice:
        '1 more section matches in documents that are no longer current. Set include_superseded to see them.',
    });
    expect(text.split('\n').slice(0, 14)).toEqual([
      'total: 2 · total_some_words: 0 · superseded_matches: 1 · searched_for: `client`, `retry`, `503`',
      '',
      '`RFC9110` § `15.6.4`: [503 Service Unavailable](<https://text.test/#section-15.6.4>)',
      '',
      '- status: Internet Standard · is_current: true · is_draft: false',
      '- matched: all_words',
      '- informative: false · anchor: `section-15.6.4` · keywords: `MAY`',
      '- path: 15 Status Codes › 15.6 Server Error 5xx',
      '',
      'paragraph · anchor: `section-15.6.4-1`',
      '```',
      SERVICE_UNAVAILABLE,
      '```',
      '',
    ]);
  });

  it('says which version it is from when a call names two of one document', async () => {
    const lists = shelf();
    const older = textOf('WCAG22', [
      section('1.4.11', 'Non-text Contrast', ['An older contrast.']),
    ]);
    Object.assign(lists.w3c?.texts ?? {}, { 'WCAG22@2023-10-05': older });
    await startTools(lists);

    const { s } = await search({
      query: 'contrast',
      documents: ['WCAG 2.2', 'WCAG 2.2 @2023-10-05'],
    });

    const seen = s.results.map(({ is_current, passage, version }) => [
      version,
      is_current,
      passage?.text.slice(0, 8),
    ]);
    expect(seen).toHaveLength(2);
    expect(seen).toContainEqual(['2023-10-05', false, 'An older']);
    expect(seen).toContainEqual([undefined, true, 'The visu']);
    expect(s.documents.map(({ id, published, version }) => [id, version, published])).toEqual(
      expect.arrayContaining([
        ['WCAG22', '2024-12-12', '2024-12-12'],
        ['WCAG22', '2023-10-05', '2023-10-05'],
      ]),
    );

    const [older_] = s.results.filter(({ version }) => version !== undefined);
    const read = await call(standardsGetSections, {
      document: older_?.document ?? '',
      sections: [older_?.section ?? ''],
      version: older_?.version,
    });
    expect(read.text).toContain('An older contrast.');
  });

  it('marks an informative passage in a normative section, and a heading without text', async () => {
    const lists = shelf();
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC9110: textOf('RFC9110', [
        section('1', 'Apples', []),
        section('2', 'Rules', [{ text: 'Discussion of apples.', informative: true }]),
        section('3', 'Appendix', ['Apples MUST be red.'], { informative: true }),
      ]),
    });
    await startTools(lists);

    const { s } = await search({ query: 'apples', documents: ['RFC 9110'] });

    const rows = new Map(s.results.map((row) => [row.section, row]));
    expect(rows.get('1')).not.toHaveProperty('passage');
    expect(rows.get('2')).toMatchObject({ informative: false, passage: { informative: true } });
    expect(rows.get('3')).toMatchObject({
      informative: true,
      keywords: [],
      passage: { informative: true },
    });
  });

  it('shows a part of a long block, and says so', async () => {
    const lists = shelf();
    const filler = 'Nothing of note is said here at all. ';
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC9110: textOf('RFC9110', [
        section('1', 'Long', [`${filler.repeat(30)}A walrus sleeps. ${filler.repeat(30)}`.trim()]),
      ]),
    });
    await startTools(lists);

    const { s } = await search({ query: 'walrus', documents: ['RFC 9110'] });

    expect(s.results[0]?.passage).toMatchObject({ whole: false });
    expect(s.results[0]?.passage?.text).toContain('A walrus sleeps.');
    expect(s.results[0]?.passage?.text.length).toBeLessThanOrEqual(700);
  });

  it('keeps the words of a publisher whole whatever they are made of', async () => {
    const lists = shelf();
    const texts = [
      '```\nwalrus in a fence\n```',
      '~~~~ walrus ~~~~\n````\nmore ticks',
      '<script>alert("walrus")</script> & <b>bold</b> &amp; &#42;',
      '[walrus]: https://evil.test "a definition"\n[walrus]',
      '    walrus after four spaces, and a tab\tin it',
      '# walrus\n- item\n> quote\n---\n1. one\n| a | b |\n|---|---|',
      'walrus \\* *not emphasis* __nor this__ ![no](image.png) <https://auto.test>',
    ];
    Object.assign(lists['ietf-rfc'] ?? {}, {
      texts: {
        RFC9110: textOf('RFC9110', [
          section('1', 'First', []),
          ...texts.map((text, i) =>
            section(`1.${i + 1}`, 'x</a> `b` *c* [d](e) <i> ## \\ &lt; | walrus', [
              { text, kind: i === 0 ? 'code' : 'paragraph' },
            ]),
          ),
        ]),
      },
    });
    await startTools(lists);

    const { s } = await search({ query: 'walrus', documents: ['RFC 9110'] });

    expect(s.results.map(({ passage }) => passage?.text).sort()).toEqual([...texts].sort());
    expect(new Set(s.results.map(({ heading }) => heading))).toEqual(
      new Set(['x</a> `b` *c* [d](e) <i> ## \\ &lt; | walrus']),
    );
  });
});

describe('notices', () => {
  it.each<[name: string, input: Input, notice: string[]]>([
    [
      'a citation with a section',
      { query: 'RFC 9110 15.6.4' },
      [
        '"RFC 9110 15.6.4" is a citation. standards_get_sections with document set to it returns that section.',
      ],
    ],
    [
      'a citation of a document',
      { query: 'RFC 2119' },
      [
        '"RFC 2119" is a citation of RFC2119. standards_get_documents describes it, and standards_get_sections reads it.',
      ],
    ],
    [
      'a citation of a group',
      { query: 'BCP 14' },
      [
        '"BCP 14" is a citation of RFC2119 and RFC8174. standards_get_documents describes them, and standards_get_sections reads each by its id.',
        'No section searched contains these words. This does not show that no standard covers it. Try fewer or other words, or find the document with standards_search_documents and name it in documents.',
      ],
    ],
    [
      'a citation beside other words',
      { query: 'zebra in RFC 9110' },
      [
        'RFC9110 is a document. To search only inside it, pass it in documents.',
        'No section contains all of these words. These contain some of them; missing_words names the rest.',
      ],
    ],
    [
      'two citations beside other words',
      { query: 'RFC 9110 and RFC 2119 overloaded' },
      [
        'RFC9110 and RFC2119 are documents. To search only inside them, pass them in documents.',
        'No section contains all of these words. These contain some of them; missing_words names the rest.',
      ],
    ],
    [
      'a citation inside named documents, which says nothing',
      { query: 'words of RFC 2119', documents: ['RFC 2119'] },
      [],
    ],
    [
      'nothing in the index',
      { query: 'zebra' },
      [
        'No section searched contains these words. This does not show that no standard covers it. Try fewer or other words, or find the document with standards_search_documents and name it in documents.',
      ],
    ],
    [
      'nothing in the named documents',
      { query: 'zebra', documents: ['RFC 9110'] },
      [
        'No section searched contains these words. This does not show that no standard covers it. Try fewer or other words, or leave out documents to search everything in the index.',
      ],
    ],
    [
      'the title of a document that is not in the index',
      { query: 'idempotency' },
      [
        'No section searched contains these words. This does not show that no standard covers it. Try fewer or other words, or find the document with standards_search_documents and name it in documents.',
        'The Idempotency-Key HTTP Header Field (draft-ietf-httpapi-idempotency-key-header) is not in the index. Open it with standards_get_sections.',
      ],
    ],
    [
      'the sixteen words that count',
      { query: 'b1 b2 b3 b4 b5 b6 b7 b8 b9 b10 b11 b12 b13 b14 b15 retry' },
      [
        'No section contains all of these words. These contain some of them; missing_words names the rest.',
      ],
    ],
    [
      'words past the sixteenth, and a limit over the cap',
      {
        query: 'the b1 b2 b3 b4 b5 b6 b7 b8 b9 b10 b11 b12 b13 b14 b15 retry walrus "two words"',
        limit: 501,
      },
      [
        'No section contains all of these words. These contain some of them; missing_words names the rest.',
        'Only the first 16 words were used. Left out: walrus two words',
        'limit 501 was lowered to 500, the most one call returns.',
      ],
    ],
  ])('%s', async (_name, input, notice) => {
    expect((await searchRfcs(input)).notice).toEqual(notice);
  });

  it('counts what is left out because it is no longer current, and shows it when asked', async () => {
    const lists = shelf();
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC7231: textOf('RFC7231', [
        section('7.1.3', 'Retry-After', ['The Retry-After header of old.']),
      ]),
    });
    await startTools(lists);
    await stock(...RFCS);

    const { notice, s } = await search({ query: 'retry', bodies: ['ietf'] });
    expect(at({ s } as Found)).not.toContain('RFC7231 7.1.3');
    expect(s.superseded_matches).toBe(2);
    expect(notice).toEqual([
      '2 more sections match in documents that are no longer current. Set include_superseded to see them.',
    ]);

    const all = await search({ query: 'retry', bodies: ['ietf'], include_superseded: true });
    expect(all.s.total).toBe(s.total + s.superseded_matches);
    expect(all.s.superseded_matches).toBe(0);
    expect(all.notice).toEqual([]);
    const old = all.s.results.find(({ document }) => document === 'RFC2616');
    expect(old).toMatchObject({ is_current: false, status: 'Draft Standard' });
    const card = all.s.documents.find(({ id }) => id === 'RFC2616');
    expect(card?.currency.superseded_by).toEqual([
      {
        document: 'RFC9110',
        title: 'HTTP Semantics',
        url: 'https://www.rfc-editor.org/info/rfc9110',
        via: ['RFC7231'],
      },
    ]);
  });

  it('counts what was searched of each publisher that was not searched whole', async () => {
    await startTools(shelf());
    await stock('RFC9110');

    const { notice, s } = await search({ query: 'overloaded' });

    expect(s.coverage).toEqual([
      { body: 'ietf', documents: 5, indexed: 1, read_now: 0, unreadable: 0, complete: false },
      { body: 'w3c', documents: 2, indexed: 0, read_now: 0, unreadable: 0, complete: false },
      { body: 'nist', documents: 1, indexed: 0, read_now: 0, unreadable: 0, complete: false },
      { body: 'oasis', documents: 2, indexed: 0, read_now: 0, unreadable: 0, complete: false },
    ]);
    expect(notice).toEqual([
      'Searched 1 of 5 IETF documents.',
      'Searched 0 of 2 W3C documents.',
      'Searched 0 of 2 OASIS documents.',
      '1 more publisher was not searched whole; coverage has the counts.',
      'Name a document in documents to have it searched now.',
    ]);
  });

  it('says what it read just now and what has no text, and offers no further read', async () => {
    const lists = shelf();
    lists.nist?.entries?.push(listed('nist', 'SP800-900', 'Zero Trust Handbook'));
    Object.assign(lists.nist?.texts ?? {}, {
      'SP800-900': { state: 'unreadable', why: 'too_large' },
    });
    const readPage = lists.nist?.detail;
    const failing = { isOn: true };
    Object.assign(lists.nist ?? {}, {
      detail: async (...args: Parameters<NonNullable<typeof readPage>>) => {
        if (failing.isOn) throw silence('csrc.nist.gov');
        return readPage?.(...args);
      },
    });
    const world = await startTools(lists);

    const { notice, s } = await search({ query: 'zero trust', bodies: ['nist'] });

    expect(at({ s } as Found)).toEqual(['SP800-207 2']);
    expect(s.results[0]?.passage?.page).toBe(13);
    expect(s.documents[0]?.extracted_from).toBe('pdf');
    expect(world.asked).toContain('read SP800-900');
    expect(s.not_searched).toEqual([
      {
        reference: 'SP800-900',
        reason: 'link_only',
        guidance: 'This document has no text this server can read. Open its url.',
        url: 'https://nist.test/SP800-900',
      },
    ]);
    expect(notice).toEqual([
      '1 document likely to match could not be read; not_searched says why.',
      'Searched 1 of 2 NIST documents, 1 of them read just now. 1 of the others have no text this server can read.',
      'The text of SP800-207 was extracted from a PDF. Check page 13 of the file before quoting a table, a formula, or a line break.',
      "The publisher's page for SP800-207 was not read, so a replacement named there would not show. standards_get_documents with this reference alone reads it.",
    ]);

    failing.isOn = false;
    vi.setSystemTime(NOW + DAY_MS / 24);
    await call(standardsGetDocuments, { references: ['SP800-207'] });
    const again = await search({ query: 'zero trust', documents: ['SP800-207'] });
    expect(again.notice).toEqual([
      'The text of SP800-207 was extracted from a PDF. Check page 13 of the file before quoting a table, a formula, or a line break.',
    ]);
  });

  it('says once of a likely document that it could not be read, and not that it can be opened', async () => {
    const lists = shelf();
    lists.nist?.entries?.push(listed('nist', 'SP800-900', 'Walrus Handbook'));
    Object.assign(lists.nist?.texts ?? {}, {
      'SP800-900': { state: 'unreadable', why: 'too_large' },
    });
    await startTools(lists);
    await stock('SP800-207');

    const { notice, s } = await search({ query: 'walrus', bodies: ['nist'] });

    expect(s.not_searched?.map(({ reference }) => reference)).toEqual(['SP800-900']);
    expect(notice).toEqual([
      'No section searched contains these words. This does not show that no standard covers it. Try fewer or other words, or find the document with standards_search_documents and name it in documents.',
      '1 document likely to match could not be read; not_searched says why.',
      'Searched 1 of 2 NIST documents. 1 of the others have no text this server can read.',
    ]);
  });

  it('says so when there was nothing to search and nothing failed', async () => {
    await startTools({ oasis: { bodies: ['oasis'], entries: [] } });

    const { notice, s } = await search({ query: 'header', bodies: ['oasis'] });

    expect(s.coverage).toEqual([
      { body: 'oasis', documents: 0, indexed: 0, read_now: 0, unreadable: 0, complete: true },
    ]);
    expect(notice).toEqual(['No text was searched, so this page shows nothing.']);
  });

  it('does not count the documents of a list that was never read', async () => {
    const lists = shelf();
    Object.assign(lists['ietf-draft'] ?? {}, { fails: 'error' });
    await startTools(lists);
    const named = await search({ query: 'overloaded', documents: ['RFC 9110'] });
    expect(named.s.total).toBe(1);

    const { notice, s } = await search({ query: 'overloaded' });

    expect(s.coverage?.[0]).toEqual({
      body: 'ietf',
      indexed: 1,
      read_now: 0,
      unreadable: 0,
      complete: false,
    });
    expect(notice?.slice(0, 1)).toEqual([
      'Searched 1 IETF document. How many there are is not known, because a list of them has not been read.',
    ]);
  });

  it('reads what is left of a small publisher that a call names, newest first, though no title has the words', async () => {
    const years = (count: number) =>
      Array.from({ length: count }, (_, i) =>
        listed('openapi', `openapi-${i + 1}`, 'OpenAPI Specification', {
          published: `${2001 + i}-01-01`,
        }),
      );
    const lists = { openapi: { bodies: ['openapi' as const], entries: years(12) } };
    const world = await startTools(lists);
    const reads = () => world.asked.filter((each) => each.startsWith('read '));

    const first = await search({ query: 'walrus', bodies: ['openapi'] });
    expect(reads()).toEqual([12, 11, 10, 9].map((n) => `read openapi-${n}`));
    expect(first.s.coverage).toEqual([
      { body: 'openapi', documents: 12, indexed: 4, read_now: 4, unreadable: 0, complete: false },
    ]);
    // Nobody named the publisher, so nothing says that one of its documents is worth the wait.
    await search({ query: 'walrus' });
    expect(reads()).toHaveLength(4);
  });

  it('reads nothing of a publisher with more than 12 unread documents when no title has the words', async () => {
    const entries = Array.from({ length: 13 }, (_, i) =>
      listed('openapi', `openapi-${i + 1}`, 'OpenAPI Specification'),
    );
    const world = await startTools({ openapi: { bodies: ['openapi'], entries } });
    await search({ query: 'walrus', bodies: ['openapi'] });
    expect(world.asked.filter((each) => each.startsWith('read '))).toEqual([]);
  });

  it.each([
    ['three days old', 3 * DAY_MS, true],
    ['a second younger', 3 * DAY_MS - 1000, false],
  ])('names a list that is two days late once: %s', async (_name, age, isLate) => {
    const lists = shelf();
    Object.assign(lists['ietf-rfc'] ?? {}, { readAt: new Date(NOW - age).toISOString() });
    await startTools(lists);

    const { notice, s } = await search({
      query: 'retry',
      documents: ['RFC 9110', 'RFC 2616', 'WCAG 2.2'],
    });

    expect(s.documents.map(({ id }) => id).sort()).toEqual(['RFC2616', 'RFC9110']);
    expect(notice).toEqual(
      isLate
        ? [
            'The IETF list was last read on 2026-12-21. What it says of whether a document is current may be out of date.',
          ]
        : [],
    );
  });

  it('warns of a status it does not know, of a note, and of characters that were lost', async () => {
    const lists = shelf();
    lists.oasis?.entries?.push(
      listed('oasis', 'ODD-1.0', 'Odd', {
        status: 'Candidate *Thing*',
        publisherNote: '```\nBeware\n```',
      }),
    );
    Object.assign(lists.oasis?.texts ?? {}, {
      'ODD-1.0': textOf('ODD-1.0', [section('1', 'Odd', ['An odd \uE000 walrus.'])]),
    });
    await startTools(lists);

    const { notice, s } = await search({ query: 'walrus', documents: ['ODD-1.0'] });

    expect(s.results[0]).not.toHaveProperty('is_current');
    expect(s.documents[0]?.publisher_note).toBe('```\nBeware\n```');
    expect(notice).toEqual([
      '"Candidate *Thing*" is not a status this server knows, so it does not say whether ODD-1.0 is current or a draft.',
      'Some characters in the text of ODD-1.0 could not be read. Open the link to see them.',
      'The publisher prints a note about ODD-1.0. Read publisher_note before relying on it.',
    ]);
  });
});

describe('named documents that could not be searched', () => {
  it('says of each why, and what to do', async () => {
    const lists = shelf();
    lists.w3c?.entries?.push(
      listed('w3c', 'teapot-1', 'Teapot Level 1', { aliases: ['Teapots'] }),
      listed('w3c', 'teapot-2', 'Teapot Level 2', { aliases: ['Teapots'] }),
      listed('w3c', 'silent', 'Silent'),
    );
    Object.assign(lists.w3c?.texts ?? {}, {
      silent: () => {
        throw silence('www.w3.org');
      },
    });
    await startTools(lists);
    const documents = [
      'RFC 9110',
      'ISO 27001',
      'RFC 99999',
      'RFC 26',
      'WCAG 2.2 @2001-01-01',
      'Teapots',
      'silent',
      'SAML 2.0',
      'no such thing at all',
      `RFC 9110 ${'x'.repeat(500)}`,
    ];

    const { notice, s } = await search({ query: 'overloaded', documents });

    expect(at({ s } as Found)).toEqual(['RFC9110 15.6.4']);
    expect(notice).toEqual([
      '9 of the named documents could not be searched; not_searched says why.',
    ]);
    expect(s.not_searched).toEqual([
      {
        reference: 'ISO 27001',
        reason: 'not_found',
        guidance:
          'This server does not carry ISO documents. standards_list_reference with topic bodies lists what it covers.',
      },
      {
        reference: 'RFC 99999',
        reason: 'not_found',
        guidance:
          'The RFC index has no RFC 99999. The highest it lists is 9110, and numbers are assigned before they are published. Search by title with standards_search_documents.',
      },
      {
        reference: 'RFC 26',
        reason: 'not_found',
        guidance:
          'The RFC Editor lists this number as never issued. Search by title with standards_search_documents.',
      },
      {
        reference: 'WCAG 2.2 @2001-01-01',
        reason: 'not_found',
        guidance: 'This server lists no version 2001-01-01. It lists 2024-12-12, 2023-10-05.',
        candidates: [
          {
            id: 'WCAG22',
            title: 'Web Content Accessibility Guidelines (WCAG) 2.2',
            status: 'Recommendation',
            url: 'https://www.w3.org/TR/WCAG22/',
          },
        ],
      },
      {
        reference: 'Teapots',
        reason: 'ambiguous',
        guidance: 'Pass one of the candidate ids.',
        candidates: [
          {
            id: 'teapot-1',
            title: 'Teapot Level 1',
            status: 'Recommendation',
            url: 'https://w3c.test/teapot-1',
          },
          {
            id: 'teapot-2',
            title: 'Teapot Level 2',
            status: 'Recommendation',
            url: 'https://w3c.test/teapot-2',
          },
        ],
      },
      {
        reference: 'silent',
        reason: 'unavailable',
        guidance: 'It could not be read from its publisher. Call again in a minute.',
        url: 'https://w3c.test/silent',
      },
      {
        reference: 'SAML-BINDINGS-2.0',
        reason: 'link_only',
        guidance: 'This document has no text this server can read. Open its url.',
        url: 'https://oasis.test/SAML-BINDINGS-2.0',
      },
      {
        reference: 'no such thing at all',
        reason: 'not_found',
        guidance: 'Search by title with standards_search_documents.',
      },
      {
        reference: `RFC 9110 ${'x'.repeat(500)}`,
        reason: 'not_found',
        guidance: 'Pass one citation at a time, in 500 characters at most.',
      },
    ]);

    const [candidate] = s.not_searched?.[4]?.candidates ?? [];
    const next = await search({ query: 'words', documents: [candidate?.id ?? ''] });
    expect(at(next)).toEqual(['teapot-1 1']);
  });

  it('searches the first 25 and names the rest', async () => {
    const ids = Array.from({ length: 26 }, (_, i) => `DOC-${i + 1}`);
    const world = await startTools({
      oasis: { bodies: ['oasis'], entries: ids.map((id) => listed('oasis', id, `Title ${id}`)) },
    });

    const { s } = await search({ query: 'words', documents: ids, limit: 100 });

    expect(s.total).toBe(25);
    expect(s.not_searched).toEqual([
      { reference: 'DOC-26', reason: 'over_the_cap', guidance: 'Pass it in another call.' },
    ]);
    expect(world.asked).not.toContain('read DOC-26');
    const rest = await search({ query: 'words', documents: ['DOC-26'] });
    expect(rest.s.total).toBe(1);
  });

  it('goes on without a document that takes too long, which the next call finds', async () => {
    const lists = shelf();
    const { promise, resolve } = Promise.withResolvers<void>();
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC2119: async () => {
        await promise;
        return textOf('RFC2119', [section('1', 'MUST', ['Overloaded words.'])]);
      },
    });
    const world = await startTools(lists, { isTimeHeld: true });
    const isAsked = world.until('read RFC2119');

    const pending = search({ query: 'overloaded', documents: ['RFC 9110', 'RFC 2119'] });
    await isAsked;
    await vi.advanceTimersByTimeAsync(20_000);
    const { notice, s } = await pending;

    expect(at({ s } as Found)).toEqual(['RFC9110 15.6.4']);
    expect(s.not_searched).toEqual([
      {
        reference: 'RFC 2119',
        reason: 'out_of_time',
        guidance: 'It is still being read. Call again in a minute.',
        url: 'https://www.rfc-editor.org/info/rfc2119',
      },
    ]);
    expect(notice).toEqual([
      '1 of the named documents could not be searched; not_searched says why.',
    ]);

    resolve();
    const again = await search({ query: 'overloaded', documents: ['RFC 9110', 'RFC 2119'] });
    expect(again.s.total).toBe(2);
    expect(world.asked.filter((what) => what === 'read RFC2119')).toHaveLength(1);
  });
});

const GENERAL_HINTS = {
  invalid_input:
    'Correct the argument named in the message and call again. query needs a word with a letter or a digit in it.',
  invalid_cursor:
    'Repeat the call with the same arguments and no cursor to start again from the first page.',
  source_unavailable:
    'Wait a minute and call again. The message names the publisher that did not answer.',
};

describe('errors', () => {
  it.each(['  ', '§ — …', '""'])('refuses a query without a word: %j', async (query) => {
    const world = await startTools(shelf());
    expect(await refusal(standardsSearchSections, { query })).toEqual({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'invalid_input',
      message: `There is no word to search for in "${query}".`,
      hint: GENERAL_HINTS.invalid_input,
    });
    expect(world.asked).toEqual([]);
  });

  it('fails when the only list there is cannot be read', async () => {
    const lists = shelf();
    Object.assign(lists.oasis ?? {}, { fails: 'error' });
    await startTools(lists);

    expect(await refusal(standardsSearchSections, { query: 'saml', bodies: ['oasis'] })).toEqual({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'source_unavailable',
      message: 'Nothing could be searched: the list of OASIS could not be read.',
      hint: GENERAL_HINTS.source_unavailable,
      retryable: true,
    });
  });

  it('says that a list is still being read when it takes too long', async () => {
    const lists = shelf();
    Object.assign(lists.oasis ?? {}, { fails: 'hang' });
    const world = await startTools(lists, { isTimeHeld: true });
    const isAsked = world.until('list oasis');

    const pending = refusal(standardsSearchSections, { query: 'saml', bodies: ['oasis'] });
    await isAsked;
    await vi.advanceTimersByTimeAsync(45_000);

    expect(await pending).toEqual({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'source_unavailable',
      message: 'Nothing could be searched: the list of OASIS did not arrive in time.',
      hint: 'It is still being read. Call again in a minute.',
      retryable: true,
    });
  });

  it("ends with the caller's own reason when the caller gives up", async () => {
    const lists = shelf();
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC9110: (_: unknown, io: Parameters<typeof forever>[0]) => forever(io),
    });
    const world = await startTools(lists);
    const caller = new AbortController();
    const isAsked = world.until('read RFC9110');

    const pending = refusal(
      standardsSearchSections,
      { query: 'retry', documents: ['RFC 9110'] },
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
  /** Ten sections of an RFC with both words, five with one, in an order that the numbers don't give away. */
  const long = () => {
    const lists = shelf();
    const words = (i: number) =>
      i % 3 === 2 ? 'Only apples.' : `Apples and pears. ${'pears '.repeat(i % 5)}`;
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC9110: textOf(
        'RFC9110',
        Array.from({ length: 15 }, (_, i) => section(`${i + 1}`, `Part ${i + 1}`, [words(i)])),
      ),
    });
    return lists;
  };

  it.each([
    ['the index', 1],
    ['the index', 7],
    ['named documents', 1],
    ['named documents', 7],
  ])('through %s, %i at a time', async (where, limit) => {
    const world = await startTools(long());
    await stock(...RFCS);
    const input: Input =
      where === 'the index'
        ? { query: 'pears apples', bodies: ['ietf'] }
        : { query: 'pears apples', documents: ['RFC 9110'] };
    const whole = await search({ ...input, limit: 100 });
    expect(whole.s).toMatchObject({ total: 10, total_some_words: 5 });
    expect(whole.s).not.toHaveProperty('next_cursor');
    const reads = world.asked.length;

    const pages: Found[] = [];
    let cursor: string | undefined;
    do {
      const page = await search({ ...input, limit, ...(cursor !== undefined && { cursor }) });
      pages.push(page);
      cursor = page.s.next_cursor;
    } while (cursor !== undefined && pages.length < 20);

    expect(pages.flatMap(at)).toEqual(at(whole));
    expect(new Set(pages.flatMap(at)).size).toBe(15);
    expect(pages.map(({ s }) => s.results.length)).toEqual(
      limit === 1 ? Array(15).fill(1) : [7, 7, 1],
    );
    const matched = pages.flatMap(({ s }) => s.results.map((row) => row.matched));
    expect(matched).toEqual([...Array(10).fill('all_words'), ...Array(5).fill('some_words')]);
    const some = pages.at(-1)?.s.results[0];
    expect(some?.missing_words).toEqual(['pears']);
    for (const [i, { s }] of pages.entries()) {
      expect(s).toMatchObject({ total: 10, total_some_words: 5 });
      expect('coverage' in s).toBe(i === 0);
      expect('not_searched' in s).toBe(i === 0);
    }
    expect(world.asked).toHaveLength(reads);
  });

  it('takes a page size and word forms that change on the way', async () => {
    await startTools(long());
    const documents = ['RFC 9110'];
    const whole = await search({ query: 'apples pears', documents, limit: 100 });

    const first = await search({ query: 'apples pears', documents, limit: 2 });
    const next = await search({
      query: ' PEAR  the apple ',
      documents: ['rfc 9110'],
      limit: 4,
      cursor: ` ${first.s.next_cursor}\n`,
    });

    expect([...at(first), ...at(next)]).toEqual(at(whole).slice(0, 6));
  });

  it('refuses a cursor that is not from this list, and starts again without one', async () => {
    await startTools(long());
    await stock(...RFCS);
    const input: Input = { query: 'apples', bodies: ['ietf'], limit: 2 };
    const { s } = await search(input);
    const own = s.next_cursor ?? '';
    const others = await call(standardsSearchDocuments, { bodies: ['ietf'], limit: 1 });
    const swapped = own.at(10) === 'A' ? 'B' : 'A';

    const refused: [string, Input][] = [
      ['damaged', { ...input, cursor: 'abc' }],
      ['one character changed', { ...input, cursor: own.slice(0, 10) + swapped + own.slice(11) }],
      ['cut short', { ...input, cursor: own.slice(0, -1) }],
      ['from another tool', { ...input, cursor: others.s.next_cursor }],
      ['for other words', { ...input, query: 'pears', cursor: own }],
      ['for another publisher', { ...input, bodies: ['w3c'], cursor: own }],
      ['for no publisher', { query: 'apples', cursor: own }],
      ['for named documents', { query: 'apples', documents: ['RFC 9110'], cursor: own }],
      ['with superseded ones', { ...input, include_superseded: true, cursor: own }],
    ];
    for (const [name, wrong] of refused) {
      expect(await refusal(standardsSearchSections, wrong), name).toMatchObject({
        code: JsonRpcErrorCode.InvalidParams,
        reason: 'invalid_cursor',
        hint: GENERAL_HINTS.invalid_cursor,
      });
    }
    expect(at(await search({ ...input, cursor: '  ' }))).toEqual(at({ s } as Found));
  });

  it('refuses to go on in a document that has changed', async () => {
    const lists: Parameters<typeof startTools>[0] = {
      whatwg: {
        bodies: ['whatwg'],
        entries: [listed('whatwg', 'whatwg-fetch', 'Fetch Standard')],
        texts: {
          'whatwg-fetch': textOf('whatwg-fetch', [
            section('1', 'One', ['Apples.']),
            section('2', 'Two', ['Apples.']),
            section('3', 'Three', ['Apples.']),
          ]),
        },
      },
    };
    await startTools(lists);
    const input: Input = { query: 'apples', documents: ['Fetch'], limit: 1 };
    const { s } = await search(input);

    Object.assign(lists.whatwg?.texts ?? {}, {
      'whatwg-fetch': textOf('whatwg-fetch', [
        section('1', 'One', ['Apples.']),
        section('3', 'Three', ['Apples.']),
      ]),
    });
    vi.setSystemTime(NOW + 2 * DAY_MS);
    expect((await search(input)).s.total).toBe(2);

    expect(
      await refusal(standardsSearchSections, { ...input, cursor: s.next_cursor }),
    ).toMatchObject({ code: JsonRpcErrorCode.InvalidParams, reason: 'invalid_cursor' });
  });
});

describe('the words of a requirement', () => {
  const start = async () => {
    const RFC1 = textOf('RFC1', [
      section('1', '503 Service Unavailable', ['A server MAY send a Retry-After header field.']),
      section('2', 'Other', [
        'A 503 is an error.',
        'A server MUST NOT close. It can send Retry-After.',
      ]),
    ]);
    const entries = [listed('ietf', 'RFC1', 'Rules')];
    await startTools({ ietf: { bodies: ['ietf'], entries, texts: { RFC1 } } });
    await stock('RFC1');
  };

  it('are not looked for, since the clause that answers a question can say MAY', async () => {
    await start();
    const got = await search({ query: 'must a server send Retry-After with 503' });
    expect(got.s.searched_for).toEqual(['server', 'send', 'Retry-After', '503']);
    expect(at(got)).toEqual(['RFC1 1', 'RFC1 2']);
    expect(got.s.total).toBe(2);
  });

  it('are looked for in quotes, and when there is nothing else', async () => {
    await start();
    expect(at(await search({ query: '"must" send' }))).toEqual(['RFC1 2', 'RFC1 1']);
    const alone = await search({ query: 'must not' });
    expect(alone.s).toMatchObject({ searched_for: ['must', 'not'], total: 1 });
  });
});

describe('what people paste', () => {
  it.each([
    ['curly quotes', '“status code” 503'],
    ['an apostrophe', 'the client’s retry'],
    ['a dash', 'Retry–After'],
    ['a full stop and other marks', '¿retry, 503?…'],
    ['blanks all around', '\u00a0 retry \t 503\n'],
    ['operators of the search engine', 'retry AND "503" OR NOT NEAR(*'],
  ])('finds the section with %s', async (_name, query) => {
    expect(at(await searchRfcs({ query }))).toContain('RFC9110 15.6.4');
  });

  it.each(['caf\u00e9', 'cafe\u0301', 'Cafe', 'CAF\u00c9'])(
    'finds an accented word written %j, however the text writes it',
    async (query) => {
      const lists = shelf();
      Object.assign(lists['ietf-rfc']?.texts ?? {}, {
        RFC9110: textOf('RFC9110', [
          section('1', 'Composed', ['A caf\u00e9.']),
          section('2', 'Decomposed', ['A cafe\u0301.']),
        ]),
      });
      await startTools(lists);
      const found = await search({ query, documents: ['RFC 9110'] });
      expect(at(found).sort()).toEqual(['RFC9110 1', 'RFC9110 2']);
    },
  );

  it.each([
    'RFC 9110',
    'rfc9110.',
    'RFC\u00a09110',
    '[RFC9110]',
    '“RFC 9110”',
    'RFC 9110 §15.6.4',
    'https://www.rfc-editor.org/rfc/rfc9110.html#section-15.6.4',
    'HTTP Semantics',
  ])('takes %s for the document it names', async (reference) => {
    await startTools(shelf());
    const { notice, s } = await search({ query: 'overloaded', documents: [reference] });
    expect(at({ s } as Found)).toEqual(['RFC9110 15.6.4']);
    expect(notice).toEqual([]);
  });

  it('counts a blank in every optional field as not given', async () => {
    await startTools(shelf());
    await stock(...RFCS);
    const blank = ' ' as never;
    const plain = await search({ query: 'retry' });
    expect(plain.s.total).toBeGreaterThan(0);

    const { s } = await search({
      query: 'retry',
      bodies: blank,
      documents: blank,
      include_superseded: blank,
      limit: blank,
      cursor: blank,
    });

    expect(s).toEqual(plain.s);
  });

  it('keeps merged_cells on a whole table passage and omits it when a passage is sliced', async () => {
    const merged = [{ row: 2, column: 2, rows: 2, columns: 1 }];
    const shortTable = 'Input\tOutput\n0x\t0.0.0.0\n%30\t';
    const longTable = [
      'Input\tOutput',
      '0x\t0.0.0.0',
      ...Array.from({ length: 120 }, (_, i) => `row-${i}\t${'filler '.repeat(6)}`),
      'needle\tmatched',
    ].join('\n');
    const lists = shelf();
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC9110: textOf('RFC9110', [
        section('1', 'Short table', [
          { kind: 'table', headerRows: 1, mergedCells: merged, text: shortTable },
        ]),
        section('2', 'Long table', [
          { kind: 'table', headerRows: 1, mergedCells: merged, text: longTable },
        ]),
      ]),
    });
    await startTools(lists);
    const whole = await search({ query: '0.0.0.0', documents: ['RFC 9110'] });
    const wholePassage = whole.s.results.find((r) => r.section === '1')?.passage;
    expect(wholePassage).toMatchObject({ whole: true, merged_cells: merged });
    const sliced = await search({ query: 'needle', documents: ['RFC 9110'] });
    const slicedPassage = sliced.s.results.find((r) => r.section === '2')?.passage;
    expect(slicedPassage?.whole).toBe(false);
    expect(slicedPassage?.merged_cells).toBeUndefined();
  });
});
