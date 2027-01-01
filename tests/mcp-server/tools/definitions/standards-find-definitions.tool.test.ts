/**
 * @fileoverview The search for definitions, called as a client calls it: its rows on both surfaces, their order, each notice and error, the hints that lead on, and walks through all pages.
 * @module tests/mcp-server/tools/definitions/standards-find-definitions.tool
 */

import '../tool-env.js';

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, vi } from 'vitest';
import type { Definition } from '../../../../src/domain/model.js';
import { standardsFindDefinitions } from '../../../../src/mcp-server/tools/definitions/standards-find-definitions.tool.js';
import { standardsGetSections } from '../../../../src/mcp-server/tools/definitions/standards-get-sections.tool.js';
import { standardsSearchSections } from '../../../../src/mcp-server/tools/definitions/standards-search-sections.tool.js';
import { readMarkdown } from '../../../../src/services/sources/shared/markdown-reader.js';
import { fixtureText } from '../../../helpers/fixtures.js';
import { type Answer, call, expectPieces, href, refusal } from '../read-back.js';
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
  textOf,
} from '../tool-world.js';

type Input = Parameters<typeof call<typeof standardsFindDefinitions>>[1];
type Found = Answer<Awaited<ReturnType<typeof call<typeof standardsFindDefinitions>>>['s']>;
type Row = Found['s']['definitions'][number];

/** Where the text says that the words of a row are to be read. */
const whereNext = ({ anchor, document, section: address }: Row) =>
  document !== undefined && (anchor ?? address) !== undefined
    ? `standards_get_sections, document ‹${document}›, sections ‹${anchor ?? address}›.`
    : 'open the link.';

/** Calls the tool, and finds each row in `content[]` with nothing added and nothing left out. */
async function find(input: Input): Promise<Found> {
  const answer = await call(standardsFindDefinitions, input);
  const { parts, s } = answer;
  expect(parts[0]?.head).toBe(`total: ${s.total} · superseded_matches: ${s.superseded_matches}`);
  for (const [i, row] of s.definitions.entries()) {
    const part = parts[i + 1];
    if (!part) throw new Error(`Row ${i} is missing.`);
    const { defined_for, document, heading, section: address, url } = row;
    expect(part.head).toBe(
      `term ‹${row.term}›${defined_for === undefined ? '' : ` · defined_for: ‹${defined_for}›`}`,
    );
    const link = `[${heading || href(url)}](${href(url)})`;
    const id = document === undefined ? '' : `‹${document}› `;
    if (address === undefined) {
      expectPieces(part, [
        ...(document === undefined ? [] : [`document: ‹${document}›`]),
        heading === undefined ? link : `heading: ${link}`,
      ]);
    } else expect(part.items[0]).toBe(`${id}§ ‹${address}›: ${link}`);
    expectPieces(part, [
      `is_current: ${row.is_current ?? 'unknown'}`,
      `is_draft: ${row.is_draft ?? 'unknown'}`,
      `basis: ${row.basis}`,
      ...(row.status === undefined ? [] : [`status: ${row.status}`]),
      ...(row.source === undefined ? [] : [`source: ${row.source}`]),
      ...(row.page === undefined ? [] : [`page: ${row.page}`]),
      ...(row.anchor === undefined ? [] : [`anchor: ‹${row.anchor}›`]),
    ]);
    const says = (name: string) => part.items.filter((item) => item.startsWith(`${name}: true`));
    expect(says('text_missing')).toEqual(
      row.text_missing
        ? [`text_missing: true. Its words could not be read. To read them: ${whereNext(row)}`]
        : [],
    );
    expect(says('steps_follow')).toEqual(
      row.steps_follow
        ? [`steps_follow: true. The steps come after this text. To read them: ${whereNext(row)}`]
        : [],
    );
    expect(part.fences).toEqual(
      row.text === undefined ? [] : [{ label: 'definition', text: row.text }],
    );
    expect(row.text === undefined).toBe(row.text_missing);
  }
  if (s.similar_terms?.length) {
    const line = `similar_terms, other terms and not definitions of this one: pass one as term: ${s.similar_terms.map((term) => `‹${term}›`).join(', ')} · similar_total: ${s.similar_total}`;
    expect(parts.flatMap(({ items }) => items)).toContain(line);
  }
  return answer;
}

const PREFLIGHT =
  'A CORS-preflight request is a CORS request that checks to see if the CORS protocol is understood. It uses `OPTIONS` as method and includes the following header:';

/** What the W3C keeps of terms: the place of each, without its words. */
const marked = (
  term: string,
  entryId: string,
  anchor: string,
  more: Partial<Definition> = {},
): Definition => ({
  term,
  entryId,
  anchor,
  basis: 'marked',
  url: `https://${entryId}.test/#${anchor}`,
  ...more,
});

const glossary = (term: string, text: string, more: Partial<Definition>): Definition => ({
  term,
  text,
  basis: 'glossary',
  url: `https://csrc.nist.gov/glossary/term/${encodeURIComponent(term)}`,
  ...more,
});

/** The shelf, with the places of terms in Fetch, a glossary, and the terminology of two RFCs. */
const library = (): FakeLists => {
  const lists = shelf();
  Object.assign(lists['ietf-rfc']?.texts ?? {}, {
    RFC9110: textOf('RFC9110', [
      section('3', 'Terminology and Core Concepts', []),
      section('3.3', 'Terminology', [
        {
          kind: 'definition',
          terms: ['client'],
          text: 'client\nA program that makes a connection.',
        },
        { kind: 'definition', terms: ['clients of old'], text: 'clients of old\nNo more.' },
      ]),
    ]),
    RFC2616: textOf('RFC2616', [
      section('1.3', 'Terminology', [
        {
          kind: 'definition',
          terms: ['client'],
          text: 'client\nA program that establishes connections for the purpose of sending requests.',
        },
      ]),
    ]),
  });
  return {
    ...lists,
    whatwg: {
      bodies: ['whatwg'],
      entries: [
        listed('whatwg', 'whatwg-fetch', 'Fetch Standard'),
        listed('whatwg', 'whatwg-html', 'HTML Standard'),
      ],
      texts: {
        'whatwg-fetch': textOf('whatwg-fetch', [
          section('3.3.2', 'HTTP requests', [
            {
              text: PREFLIGHT,
              ids: ['cors-preflight-request'],
              defines: [{ term: 'CORS-preflight request', id: 'cors-preflight-request' }],
            },
            { kind: 'list_item', depth: 1, text: '`Access-Control-Request-Method`' },
          ]),
          section('4', 'Fetching', [
            { text: 'To fetch, given a request, run the steps below.', ids: ['concept-fetch'] },
            {
              kind: 'list_item',
              depth: 1,
              marker: '1.',
              algorithm: true,
              text: 'Assert: it is a request.',
            },
          ]),
        ]),
        'whatwg-html': () => {
          throw silence('html.spec.whatwg.org');
        },
      },
    },
    webref: {
      bodies: ['whatwg', 'w3c'],
      gives: ['definitions'],
      needs: ['whatwg', 'w3c'],
      entries: [],
      parts: {
        'webref/fetch': [
          marked('CORS-preflight request', 'whatwg-fetch', 'cors-preflight-request'),
          marked('fetch', 'whatwg-fetch', 'concept-fetch'),
        ],
        'webref/html': [
          marked('module map', 'whatwg-html', 'module-map', { definedFor: 'Window' }),
        ],
      },
    },
    'nist-glossary': {
      bodies: ['nist'],
      gives: ['definitions'],
      needs: ['nist'],
      entries: [],
      definitions: [
        glossary('zero trust', 'A collection of concepts.', { entryId: 'SP800-207' }),
        glossary('client', 'A machine that uses a server.', {
          source: 'CNSSI 4009-2015 `x` *y* </b>',
          definedFor: 'client (application)',
        }),
        glossary('client', 'An old machine.', { source: 'SP 800-1', sourceStatus: 'Superseded' }),
      ],
    },
  };
};

const where = ({ s }: Pick<Found, 's'>) =>
  s.definitions.map(({ document, source, term }) => `${document ?? source}: ${term}`);

describe('a result', () => {
  it("has the document's own words at the place that a list knows, with what they introduce", async () => {
    await startTools(library());

    const { notice, s } = await find({ term: 'cors preflight requests', bodies: ['whatwg'] });

    expect(notice).toEqual([]);
    expect(s).toMatchObject({
      total: 1,
      superseded_matches: 0,
      similar_terms: [],
      similar_total: 0,
    });
    expect(s.definitions).toEqual([
      {
        term: 'CORS-preflight request',
        document: 'whatwg-fetch',
        section: '3.3.2',
        heading: 'HTTP requests',
        anchor: 'cors-preflight-request',
        is_current: true,
        is_draft: false,
        status: 'Living Standard',
        basis: 'marked',
        text: `${PREFLIGHT}\n\`Access-Control-Request-Method\``,
        text_missing: false,
        steps_follow: false,
        url: 'https://text.test/#cors-preflight-request',
      },
    ]);
  });

  it("has a glossary's words, its source, and what the glossary says of that", async () => {
    await startTools(library());

    const { notice, s } = await find({
      term: 'client',
      bodies: ['nist'],
      include_superseded: true,
    });

    expect(notice).toEqual([]);
    const rows = new Map(s.definitions.map((row) => [row.source, row]));
    expect(rows.size).toBe(2);
    expect(rows.get('CNSSI 4009-2015 `x` *y* </b>')).toEqual({
      term: 'client',
      defined_for: 'client (application)',
      source: 'CNSSI 4009-2015 `x` *y* </b>',
      basis: 'glossary',
      text: 'A machine that uses a server.',
      text_missing: false,
      steps_follow: false,
      url: 'https://csrc.nist.gov/glossary/term/client',
    });
    expect(rows.get('SP 800-1')).toMatchObject({ is_current: false, status: 'Superseded' });
    expect(s.documents).toEqual([]);

    const own = await find({ term: 'zero trust', bodies: ['nist'] });
    expect(own.s.definitions[0]).toMatchObject({ document: 'SP800-207', status: 'Final' });
    expect(own.s.documents.map(({ id }) => id)).toEqual(['SP800-207']);
  });

  it('has the place alone when the words could not be read, and leads to them', async () => {
    const lists = library();
    await startTools(lists);

    const { s } = await find({ term: 'module map' });

    expect(s.definitions).toEqual([
      {
        term: 'module map',
        defined_for: 'Window',
        document: 'whatwg-html',
        anchor: 'module-map',
        is_current: true,
        is_draft: false,
        status: 'Living Standard',
        basis: 'marked',
        text_missing: true,
        steps_follow: false,
        url: 'https://whatwg-html.test/#module-map',
      },
    ]);
    Object.assign(lists.whatwg?.texts ?? {}, {
      'whatwg-html': textOf('whatwg-html', [
        section('8.1', 'Scripting', [{ text: 'A module map is a map.', ids: ['module-map'] }]),
      ]),
    });
    vi.setSystemTime(NOW + DAY_MS);
    const { document = '', anchor = '' } = s.definitions[0] ?? {};
    const read = await call(standardsGetSections, { document, sections: [anchor] });
    expect(read.text).toContain('A module map is a map.');
  });

  it('stops before the steps of an algorithm, and leads to them', async () => {
    await startTools(library());

    const { s } = await find({ term: 'fetch' });

    expect(s.definitions).toHaveLength(1);
    expect(s.definitions[0]).toMatchObject({
      text: 'To fetch, given a request, run the steps below.',
      steps_follow: true,
    });
    const { document = '', anchor = '' } = s.definitions[0] ?? {};
    const read = await call(standardsGetSections, { document, sections: [anchor] });
    expect(read.text).toContain('Assert: it is a request.');
  });

  it('compares the complete PDF wording before paging, including lists and trailing notes', async () => {
    const lists = library();
    Object.assign(lists.nist?.texts ?? {}, {
      'SP800-207': textOf('SP800-207', [
        section('B', 'Glossary', [
          {
            kind: 'definition',
            terms: ['Zero Trust'],
            text: 'Zero Trust\nA collection of concepts.',
            page: 18,
          },
          { kind: 'definition', terms: ['component'], text: 'component\nIncludes:', page: 19 },
          { kind: 'list_item', text: 'A server.', page: 19 },
          { kind: 'note', text: 'Note: More can follow.', page: 19 },
          { kind: 'definition', terms: ['other'], text: 'other\nMore.', page: 19 },
        ]),
      ]),
    });
    lists['nist-glossary']?.definitions?.push(
      glossary('component', 'Includes:', { entryId: 'SP800-207' }),
    );
    await startTools(lists);
    const documents = ['SP 800-207'];
    const { s } = await find({ term: 'zero trust', documents, limit: 1 });
    expect(s.total).toBe(1);
    expect(s.definitions[0]).toMatchObject({
      page: 18,
      section: 'B',
      basis: 'terminology_section',
    });
    const pair = await find({ term: 'component', documents });
    expect(pair.s.total).toBe(2);
    expect(pair.s.definitions.map((row) => row.text)).toContain(
      'component\nIncludes:\nA server.\nNote: More can follow.',
    );
  });

  it('indexes the OpenTelemetry glossary by term and leaves out the category introductions', async () => {
    const id = 'OTEL-GLOSSARY';
    const url =
      'https://github.com/open-telemetry/opentelemetry-specification/blob/v1.64.0/specification/glossary.md';
    const sections = readMarkdown(
      [{ url, isMdx: false, text: fixtureText('opentelemetry/glossary.md') }],
      'github',
    );
    await startTools({
      opentelemetry: {
        bodies: ['opentelemetry'],
        entries: [listed('opentelemetry', id, 'Glossary', { status: 'Stable' })],
        texts: { [id]: textOf(id, sections) },
      },
    });
    await stock(id);
    for (const [term, slug] of [
      ['Application Owner', 'application-owner'],
      ['Log Record', 'log-record'],
      ['Profiling', 'profiling'],
    ] as const) {
      const { s } = await find({ term, bodies: ['opentelemetry'] });
      expect(s.definitions).toMatchObject([
        { term, section: slug, url: `${url}#${slug}`, basis: 'terminology_section' },
      ]);
    }
    const { s } = await find({ term: 'Profiles', documents: [id] });
    expect(s.definitions.map((row) => row.term)).toEqual(['Profile']);
  });

  it('gives the page of a PDF, and warns of it', async () => {
    const lists = library();
    Object.assign(lists.nist?.texts ?? {}, {
      'SP800-207': textOf('SP800-207', [
        section('2.1', 'Definitions', [
          {
            kind: 'definition',
            terms: ['policy engine'],
            text: 'policy engine\n```\nIt decides.',
            page: 18,
          },
        ]),
      ]),
    });
    await startTools(lists);

    const { notice, s } = await find({ term: 'Policy Engines', documents: ['SP 800-207'] });

    expect(s.definitions).toHaveLength(1);
    expect(s.definitions[0]).toMatchObject({
      page: 18,
      text: 'policy engine\n```\nIt decides.',
      basis: 'terminology_section',
    });
    expect(s.documents[0]?.extracted_from).toBe('pdf');
    expect(notice).toEqual([
      'The text of SP800-207 was extracted from a PDF. Check page 18 of the file before quoting a table, a formula, or a line break.',
    ]);
  });

  it('counts a document whose words were read for the call', async () => {
    const world = await startTools(library());
    const { s } = await find({ term: 'fetch', bodies: ['whatwg'] });
    expect(world.asked).toContain('read whatwg-fetch');
    expect(s.coverage?.[0]).toMatchObject({ body: 'whatwg', indexed: 1, read_now: 1 });
  });
});

/** Four documents that define a client, the newest in the middle. */
const clients = (): FakeLists => {
  const terms = { A: 'client', B: 'Client', C: 'clients', D: 'client' };
  const dates = { A: '2010', B: '2024', C: '2026', D: '2020' };
  return {
    oasis: {
      bodies: ['oasis'],
      entries: Object.entries(dates).map(([id, published]) =>
        listed('oasis', `DOC-${id}`, `Document ${id}`, { published }),
      ),
      texts: Object.fromEntries(
        Object.entries(terms).map(([id, term]) => [
          `DOC-${id}`,
          textOf(`DOC-${id}`, [
            section('1', 'Glossary', [
              { kind: 'definition', terms: [term], text: `${term}\nAs ${id} has it.` },
              ...Array.from({ length: 6 }, (_, i) => ({
                kind: 'definition' as const,
                terms: [`${'very '.repeat(i)}thin client ${id}`],
                text: `thin ${i}`,
              })),
            ]),
          ]),
        ]),
      ),
    },
  };
};
const CLIENTS = ['DOC-A', 'DOC-B', 'DOC-C', 'DOC-D'];

describe('order', () => {
  it.each([
    ['client', ['DOC-D', 'DOC-A', 'DOC-C', 'DOC-B']],
    ['Client', ['DOC-B', 'DOC-C', 'DOC-D', 'DOC-A']],
    ['clients', ['DOC-C', 'DOC-B', 'DOC-D', 'DOC-A']],
  ])('has the term as written first and then the newest: %s', async (term, order) => {
    await startTools(clients());
    await stock(...CLIENTS);
    const { s } = await find({ term });
    expect(s.definitions.map(({ document }) => document)).toEqual(order);
    expect(s.documents.map(({ id }) => id)).toEqual(order);
  });

  it('lists the twenty shortest other terms, and each leads to its own definition', async () => {
    await startTools(clients());
    await stock(...CLIENTS);

    const { s } = await find({ term: 'client' });

    expect(s.similar_total).toBe(24);
    expect(s.similar_terms).toHaveLength(20);
    const lengths = (s.similar_terms ?? []).map((term) => term.length);
    expect(lengths).toEqual(lengths.toSorted((a, b) => a - b));
    expect(s.similar_terms?.slice(0, 4).sort()).toEqual(
      ['A', 'B', 'C', 'D'].map((id) => `thin client ${id}`),
    );
    const [similar = ''] = s.similar_terms ?? [];
    expect((await find({ term: similar })).s.definitions).toMatchObject([{ term: similar }]);
  });
});

describe('notices', () => {
  it('says what was searched when nothing is found, and never that nothing defines it', async () => {
    await startTools(library());
    await stock('RFC9110');

    const { notice, s } = await find({ term: ' zebra crossing ' });

    expect(s).toMatchObject({ total: 0, definitions: [], similar_terms: [], similar_total: 0 });
    expect(notice).toEqual([
      'No definition of "zebra crossing" is marked in what was searched. Terminology sections were read in 1 of 12 documents. For uses of the phrase, search it in quotes with standards_search_sections.',
    ]);
  });

  it('offers other terms when nothing is found, and the search it names works', async () => {
    await startTools(library());
    await stock('RFC9110');

    const { notice, s } = await find({ term: 'preflight', bodies: ['whatwg'] });

    expect(s.similar_terms).toEqual(['CORS-preflight request']);
    expect(notice).toEqual([
      'No definition of "preflight" is marked in what was searched. Terminology sections were read in 0 of 2 documents. Other spellings or related terms exist: call again with one of similar_terms. For uses of the phrase, search it in quotes with standards_search_sections.',
    ]);
    expect((await find({ term: s.similar_terms?.[0] ?? '' })).s.total).toBe(1);
    const uses = await call(standardsSearchSections, { query: '"preflight"', bodies: ['whatwg'] });
    expect(uses.s.total).toBe(1);
  });

  it('leads to the sections that have the term for a heading when nothing defines it', async () => {
    await startTools({
      ietf: {
        bodies: ['ietf'],
        entries: [listed('ietf', 'RFC6749', 'The OAuth 2.0 Authorization Framework')],
        texts: {
          RFC6749: textOf('RFC6749', [
            section('1.4', 'Access *Token*', [{ text: 'Credentials used to access a resource.' }]),
          ]),
        },
      },
    });
    await stock('RFC6749');

    const { notice, parts, s } = await find({ term: 'access tokens' });

    expect(s.sections_with_heading).toEqual([
      {
        document: 'RFC6749',
        section: '1.4',
        heading: 'Access *Token*',
        url: 'https://text.test/#section-1.4',
        is_current: true,
        is_draft: false,
        status: 'Proposed Standard',
      },
    ]);
    expect(parts.find(({ head }) => head === 'sections_with_heading')?.items).toEqual([
      `‹RFC6749› § ‹1.4›: [Access *Token*](${href('https://text.test/#section-1.4')}) · status: Proposed Standard · is_current: true · is_draft: false`,
    ]);
    expect(notice).toEqual([
      'No definition of "access tokens" is marked in what was searched. Terminology sections were read in 1 of 1 documents. Sections with this heading are in sections_with_heading: read them with standards_get_sections. For uses of the phrase, search it in quotes with standards_search_sections.',
    ]);
    const { section: address = '', document = '' } = s.sections_with_heading?.[0] ?? {};
    const read = await call(standardsGetSections, { document, sections: [address] });
    expect(read.s.sections.map(({ heading }) => heading)).toEqual(['Access *Token*']);
  });

  it.each([1, 2])('counts what is left out because it is no longer current: %i', async (count) => {
    await startTools(library());
    await stock('RFC9110', ...(count === 2 ? ['RFC2616'] : []));
    const input: Input = { term: 'client', bodies: ['ietf', 'nist'] };

    const { notice, s } = await find(input);

    expect(s.superseded_matches).toBe(count);
    expect(notice).toEqual([
      count === 1
        ? '1 more definition is in documents that are no longer current. Set include_superseded to see them.'
        : '2 more definitions are in documents that are no longer current. Set include_superseded to see them.',
    ]);
    const all = await find({ ...input, include_superseded: true });
    expect(all.s).toMatchObject({ total: s.total + count, superseded_matches: 0 });
    expect(all.notice).toEqual([]);
  });

  it('says how much of the marked terms was read, and which list is missing', async () => {
    const lists = library();
    Object.assign(lists.webref?.parts ?? {}, { 'webref/html': undefined });
    Object.assign(lists.nist ?? {}, { fails: 'error' });
    await startTools(lists);

    const { notice, s } = await find({ term: 'module map' });

    expect(s.coverage?.find(({ body }) => body === 'whatwg')).toMatchObject({ complete: false });
    expect(notice).toEqual([
      'No definition of "module map" is marked in what was searched. Terminology sections were read in 0 documents. For uses of the phrase, search it in quotes with standards_search_sections.',
      'Marked definitions were read for 1 of 2 specs. The rest could not be read. Call again in a minute.',
      'A list of NIST terms or documents could not be read, so what is on it is missing here. Call again in a minute.',
    ]);
  });

  it('says that the rest of the marked terms are being read only while they are', async () => {
    const lists = library();
    Object.assign(lists.webref?.parts ?? {}, { 'webref/html': 'hang' });
    const world = await startTools(lists, { isTimeHeld: true });
    await stock('whatwg-fetch');
    const isAsked = world.until('list webref/html');
    const input: Input = { term: 'fetch', bodies: ['whatwg'] };

    const pending = find(input);
    await isAsked;
    await vi.advanceTimersByTimeAsync(15_000);

    const reading =
      'Marked definitions were read for 1 of 2 specs. The rest are being read now: call again in a minute.';
    expect((await pending).notice).toEqual([reading]);
    // The run over the parts has half an hour.
    await vi.advanceTimersByTimeAsync(1_770_000);
    expect((await find(input)).notice).toEqual([reading]);
    await vi.advanceTimersByTimeAsync(15_000);
    expect((await find(input)).notice).toEqual([
      'Marked definitions were read for 1 of 2 specs. The rest could not be read. Call again in a minute.',
    ]);
  });

  it('says when a list of terms can be had again whose site takes no more requests', async () => {
    const lists = library();
    Object.assign(lists['nist-glossary'] ?? {}, { fails: 'quota' });
    await startTools(lists);
    await stock('RFC9110');
    const { notice } = await find({ term: 'client', bodies: ['ietf', 'nist'] });
    expect(notice).toContain(
      'A list of NIST terms or documents could not be read, so what is on it is missing here. The site takes no more requests until 2026-12-24 12:31 UTC. Call again then.',
    );
  });

  it('says that a list of terms is still being read', async () => {
    const lists = library();
    Object.assign(lists['nist-glossary'] ?? {}, { fails: 'hang' });
    const world = await startTools(lists, { isTimeHeld: true });
    await stock('RFC9110');
    const isAsked = world.until('list nist-glossary');

    const pending = find({ term: 'client', bodies: ['ietf', 'nist'] });
    await isAsked;
    await vi.advanceTimersByTimeAsync(45_000);

    const { notice, s } = await pending;
    expect(s.total).toBe(1);
    expect(notice).toEqual([
      'A list of NIST terms or documents is still being read, so what is on it is missing here. Call again in a minute.',
    ]);
  });

  it('is complete only when all terms and all texts were read', async () => {
    const lists = library();
    Object.assign(lists.whatwg?.texts ?? {}, { 'whatwg-html': textOf('whatwg-html', []) });
    await startTools(lists);
    await stock('whatwg-fetch', 'whatwg-html');
    const { s } = await find({ term: 'fetch', bodies: ['whatwg'] });
    expect(s.coverage).toEqual([
      { body: 'whatwg', documents: 2, indexed: 2, read_now: 0, unreadable: 0, complete: true },
    ]);
  });
});

describe('named documents', () => {
  it('are searched whether current or not, and those that could not be are named', async () => {
    await startTools(library());

    const { notice, s } = await find({
      term: 'client',
      documents: ['RFC 2616', 'WCAG 2.2 @2023-10-05', 'ISO 9001'],
      limit: 1e20,
    });

    expect(where({ s })).toEqual(['RFC2616: client']);
    expect(s.superseded_matches).toBe(0);
    expect(s.not_searched).toEqual([
      {
        reference: 'WCAG 2.2 @2023-10-05',
        reason: 'older_version',
        guidance:
          'Definitions are kept for the latest text. Read this version with standards_get_sections.',
        url: 'https://www.w3.org/TR/WCAG22/',
      },
      {
        reference: 'ISO 9001',
        reason: 'not_found',
        guidance:
          'This server does not carry ISO documents. standards_list_reference with topic bodies lists what it covers.',
      },
    ]);
    expect(notice).toEqual([
      '2 of the named documents could not be searched; not_searched says why.',
      'limit 100000000000000000000 was lowered to 1000, the most one call returns.',
    ]);
  });
});

const HINTS = {
  invalid_input:
    'Correct the argument named in the message and call again. term takes the word or phrase to look up.',
  invalid_cursor:
    'Repeat the call with the same arguments and no cursor to start again from the first page.',
  source_unavailable:
    'Wait a minute and call again. The message names the publisher that did not answer.',
};

describe('errors', () => {
  it.each(['', ' \u00a0\n'])('refuses a blank term: %j', async (term) => {
    const world = await startTools(library());
    expect(await refusal(standardsFindDefinitions, { term })).toEqual({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'invalid_input',
      message: 'The term is blank.',
      hint: HINTS.invalid_input,
    });
    expect(world.asked).toEqual([]);
  });

  it('fails when neither terms nor documents could be read', async () => {
    const lists = library();
    for (const id of ['nist', 'nist-glossary']) Object.assign(lists[id] ?? {}, { fails: 'error' });
    await startTools(lists);
    expect(await refusal(standardsFindDefinitions, { term: 'client', bodies: ['nist'] })).toEqual({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'source_unavailable',
      message: 'Nothing could be searched: the list of NIST could not be read.',
      hint: HINTS.source_unavailable,
      retryable: true,
    });
  });

  it("ends with the caller's own reason when the caller gives up", async () => {
    const lists = library();
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC9110: (_: unknown, io: Parameters<typeof forever>[0]) => forever(io),
    });
    const world = await startTools(lists);
    const caller = new AbortController();
    const isAsked = world.until('read RFC9110');
    const pending = refusal(
      standardsFindDefinitions,
      { term: 'client', documents: ['RFC 9110'] },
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
  /** Nine documents that define a client, each with a date of its own. */
  const many = (): FakeLists => {
    const ids = Array.from({ length: 9 }, (_, i) => `DOC-${i + 1}`);
    return {
      oasis: {
        bodies: ['oasis'],
        entries: ids.map((id, i) =>
          listed('oasis', id, `Document ${i}`, { published: `20${10 + ((i * 4) % 9)}` }),
        ),
        texts: Object.fromEntries(
          ids.map((id) => [
            id,
            textOf(id, [
              section('1', 'Terminology', [
                { kind: 'definition', terms: ['client'], text: `client\nAs ${id} has it.` },
              ]),
            ]),
          ]),
        ),
      },
    };
  };
  const NINE = Array.from({ length: 9 }, (_, i) => `DOC-${i + 1}`);

  it.each([
    ['the index', 1],
    ['the index', 7],
    ['named documents', 1],
    ['named documents', 7],
  ])('through %s, %i at a time', async (place, limit) => {
    const world = await startTools(many());
    await stock(...NINE);
    const input: Input = {
      term: 'client',
      ...(place === 'named documents' && { documents: NINE }),
    };
    const whole = await find({ ...input, limit: 100 });
    expect(whole.s.total).toBe(9);
    const reads = world.asked.length;

    const pages: Found[] = [];
    let cursor: string | undefined;
    do {
      const page = await find({ ...input, limit, ...(cursor !== undefined && { cursor }) });
      pages.push(page);
      cursor = page.s.next_cursor;
    } while (cursor !== undefined && pages.length < 12);

    expect(pages.flatMap(where)).toEqual(where(whole));
    expect(new Set(pages.flatMap(where)).size).toBe(9);
    expect(pages).toHaveLength(Math.ceil(9 / limit));
    for (const [i, { s }] of pages.entries()) {
      expect(s.total).toBe(9);
      const firstOnly = ['coverage', 'not_searched', 'similar_terms', 'similar_total'];
      expect(firstOnly.filter((name) => name in s)).toEqual(i === 0 ? firstOnly : []);
    }
    expect(world.asked).toHaveLength(reads);
  });

  it('refuses a cursor that is not from this list', async () => {
    await startTools(many());
    await stock(...NINE);
    const input: Input = { term: 'client', limit: 2 };
    const { s } = await find(input);
    const own = s.next_cursor ?? '';
    const others = await call(standardsSearchSections, { query: 'client', limit: 2 });
    expect(others.s.next_cursor).toBeDefined();
    const refused: [string, Input][] = [
      ['damaged', { ...input, cursor: '!!' }],
      ['from another tool', { ...input, cursor: others.s.next_cursor }],
      ['for another term', { ...input, term: 'server', cursor: own }],
      ['for a publisher', { ...input, bodies: ['oasis'], cursor: own }],
      ['for named documents', { ...input, documents: ['DOC-1'], cursor: own }],
      ['with superseded ones', { ...input, include_superseded: true, cursor: own }],
    ];
    for (const [name, wrong] of refused) {
      expect(await refusal(standardsFindDefinitions, wrong), name).toMatchObject({
        code: JsonRpcErrorCode.InvalidParams,
        reason: 'invalid_cursor',
        hint: HINTS.invalid_cursor,
      });
    }
    const next = await find({ term: ' CLIENTS ', limit: 3, cursor: own });
    expect(next.s.definitions).toHaveLength(3);
  });
});

describe('what people paste', () => {
  it.each([
    'CORS-preflight request',
    'cors preflight requests',
    '“CORS\u2010preflight request”',
    'CORS–preflight request.',
    'the CORS-preflight\u00a0request',
  ])('finds the term written %j', async (term) => {
    await startTools(library());
    expect(where(await find({ term }))).toEqual(['whatwg-fetch: CORS-preflight request']);
  });

  it.each(['r\u00e9sum\u00e9', 're\u0301sume\u0301', 'resume', 'R\u00c9SUM\u00c9S'])(
    'finds an accented term written %j',
    async (term) => {
      const lists = library();
      lists['nist-glossary']?.definitions?.push(
        glossary('r\u00e9sum\u00e9', 'A summary.', { entryId: 'SP800-207' }),
      );
      await startTools(lists);
      expect(where(await find({ term, bodies: ['nist'] }))).toEqual([
        'SP800-207: r\u00e9sum\u00e9',
      ]);
    },
  );
});
