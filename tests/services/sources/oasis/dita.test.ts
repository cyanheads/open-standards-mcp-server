/**
 * @fileoverview DITA 1.1, 1.2, and 1.3 through the OASIS source: which of their pages a caller and the background fill get, how the topics are put together as one document, and what is no topic of it.
 * @module tests/services/sources/oasis/dita
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { beforeAll, describe, expect, it } from 'vitest';
import type {
  CatalogEntry,
  Locator,
  ParsedDocument,
  ParsedSection,
} from '../../../../src/domain/model.js';
import { topicLines } from '../../../../src/services/sources/oasis/dita.js';
import { oasisAdapter } from '../../../../src/services/sources/oasis.js';
import type {
  HostClient,
  HttpRequest,
  ReadRequest,
  SourceIo,
} from '../../../../src/services/sources/source-adapter.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../../helpers/fake-hosts.js';
import { fixtureText } from '../../../helpers/fixtures.js';
import { catalogEntries, entryIn, listedIn } from '../../../helpers/listed-entries.js';
import { replaced } from '../../../helpers/nist-site.js';
import { LIST_URL, listPage } from '../../../helpers/oasis-list.js';
import { documentWords, pageWords } from '../../../helpers/page-words.js';

/** A document that is a set of pages. */
interface Publication {
  folder: string;
  id: string;
  /** The topic that stands in for those of which no page is kept: its path, its id, and its heading. */
  model: { heading: string; path: string; topic: string };
  /** Topics of which the page is kept, by their paths below the page with the contents. */
  real: readonly string[];
  url: string;
}

const ARCHSPEC: Publication = {
  id: 'DITA-1.1-ARCHSPEC',
  url: 'https://docs.oasis-open.org/dita/v1.1/OS/archspec/archspec.html',
  folder: '1.1-archspec',
  real: ['ditaintro', 'terminology'],
  model: {
    path: '1.1-archspec/ditaintro',
    topic: 'ditaintro',
    heading: 'An introduction to DITA',
  },
};
const LANGSPEC: Publication = {
  id: 'DITA-1.1-LANGSPEC',
  url: 'https://docs.oasis-open.org/dita/v1.1/OS/langspec/ditaref-type.html',
  folder: '1.1-langspec',
  real: ['langref/steps'],
  model: { path: '1.1-langspec/langref/steps', topic: 'steps', heading: 'steps' },
};
const DITA_12: Publication = {
  id: 'DITA-1.2-SPEC',
  url: 'https://docs.oasis-open.org/dita/v1.2/os/spec/DITA1.2-spec.html',
  folder: '1.2',
  real: [
    'introduction/dita-1.2_complete_overview',
    'introduction/c-terminology',
    'archSpec/ditaaddressing',
    'r-acknowledgments',
    'non-normative/non-normative-information',
  ],
  model: { path: '1.2/archSpec/ditaaddressing', topic: 'id', heading: '2.1.3.4 DITA addressing' },
};
const DITA_13: Publication = {
  id: 'DITA-1.3-PART1-BASE',
  url: 'https://docs.oasis-open.org/dita/dita/v1.3/errata02/os/complete/part1-base/dita-v1.3-errata02-os-part1-base-complete.html',
  folder: '1.3-part1',
  real: [
    'introduction/terminology',
    'archSpec/base/information-typing',
    'langRef/base/dlentry',
    'langRef/containers/hazard-d',
    'langRef/attributes/debugAttributes',
    'non-normative/non-normative-information',
  ],
  model: {
    path: '1.3-part1/langRef/containers/hazard-d',
    topic: 'hazard',
    heading: '3.5.1 Hazard statement elements',
  },
};

const MODIFIED = 'Tue, 19 Jun 2018 18:41:06 GMT';
/** OASIS sends no charset and no `ETag`. */
const html = (body: string): FakePage => ({
  body,
  contentType: 'text/html',
  lastModified: MODIFIED,
});

const topicPage = ({ folder }: Publication, path: string) =>
  fixtureText(`oasis/dita/${folder}/${path}.html`);
const contentsPage = ({ folder }: Publication) => fixtureText(`oasis/dita/${folder}/contents.html`);

/** A line of the contents, read with a pattern. */
interface Line {
  /** The number of no-break spaces before it. */
  indent: number;
  number: string;
  /** Without the ending. */
  path: string;
  /** As the page has it, markup and all. */
  title: string;
  /** The id of the topic. DITA 1.1 has it in the name of the file alone. */
  topic: string;
}
const LINE =
  /<p id="copy" name="copy" class="titlepageinfodescription">(\s*)(?:Appendix )?([\dA-Z.]+) <a (?:id="[^"]*" )?href="([^"#]+)\.html(?:#([^"]+))?">([^<]*)<\/a><\/p>\n?/g;

const linesOf = (contents: string): Line[] =>
  [...contents.matchAll(LINE)].map(
    ([, indent = '', number = '', path = '', topic, title = '']) => ({
      indent: indent.length,
      number,
      path,
      title,
      topic: topic ?? path.slice(path.lastIndexOf('/') + 1),
    }),
  );

/** The contents without the lines that have other numbers than these. */
const only = (contents: string, isKept: (number: string) => boolean) =>
  contents.replace(LINE, (line, _indent, number: string) => (isKept(number) ? line : ''));

const fileOf = ({ url }: Publication) => url.slice(url.lastIndexOf('/') + 1);

/** The page of a topic of which none is kept: another one with its number, title, and id. */
function madePage(publication: Publication, { number, title, topic }: Line): string {
  const { heading, path, topic: id } = publication.model;
  let page = fixtureText(`oasis/dita/${path}.html`);
  page = replaced(
    page,
    `<body id="${id}"><a name="${id}">`,
    `<body id="${topic}"><a name="${topic}">`,
  );
  page = replaced(page, `${fileOf(publication)}#${id}"`, `${fileOf(publication)}#${topic}"`);
  page = replaced(
    page,
    `>${heading}</h1>`,
    `>${/^\d/.test(heading) ? `${number} ` : ''}${title}</h1>`,
  );
  return page;
}

/** The address of a page by its path below the one with the contents. */
const addressOf = ({ url }: Publication, path: string) => new URL(`${path}.html`, url).href;

/** Every page of a document, by its address. */
function site(
  publication: Publication,
  contents = contentsPage(publication),
): Record<string, FakePage> {
  const pages: Record<string, FakePage> = { [publication.url]: html(contents) };
  for (const line of linesOf(contents)) {
    const page = publication.real.includes(line.path)
      ? topicPage(publication, line.path)
      : madePage(publication, line);
    pages[addressOf(publication, line.path)] = html(page);
  }
  return pages;
}

let entries: ReadonlyMap<string, CatalogEntry>;
beforeAll(async () => {
  const rows = fixtureText('oasis/dita/rows.html').split(/(?<=<\/details>\n)\n/);
  const { io } = fakeHosts({ [LIST_URL]: listPage(rows) });
  entries = catalogEntries(listedIn(await oasisAdapter.loadList('oasis', undefined, io)));
});

interface Wanted extends Omit<ReadRequest, 'entry' | 'version'> {
  /** Called when a page has been sent. */
  onAnswer?: (url: string) => void;
  pages?: Record<string, FakePage>;
  priority?: SourceIo['priority'];
  signal?: AbortSignal;
}

/** Reads a document. `groups` has the pages that were asked for together, in the order in which the groups went out and sorted in each. */
function start(
  publication: Publication,
  { onAnswer, pages = site(publication), priority = 'call', signal, ...request }: Wanted = {},
) {
  const { io, requests } = fakeHosts(pages, signal);
  const asked: string[][] = [];
  let open = 0;
  const bytes = async (request: HttpRequest, scope: SourceIo) => {
    if (open === 0) asked.push([]);
    open += 1;
    asked.at(-1)?.push(request.url);
    try {
      return await io.http.bytes(request, scope);
    } finally {
      open -= 1;
      onAnswer?.(request.url);
    }
  };
  const http = { ...io.http, bytes } as HostClient;
  const result = oasisAdapter.read?.(
    { entry: entryIn(entries, publication.id), ...request },
    { ...io, http, priority },
  );
  if (result === undefined) throw new Error('The source reads nothing.');
  const folder = publication.url.slice(0, publication.url.lastIndexOf('/') + 1);
  const groups = () =>
    asked.map((urls) => urls.map((url) => url.replace(folder, '').replace('.html', '')).sort());
  return { groups, requests, result };
}

async function read(publication: Publication, wanted?: Wanted) {
  const { groups, requests, result } = start(publication, wanted);
  const answer = await result;
  if (answer.state !== 'read') throw new Error(`Not read: ${JSON.stringify(answer)}`);
  return { document: answer.document, groups: groups(), requests };
}

/** The numbers of the topics in a document, in its order. */
const numbersIn = ({ sections }: ParsedDocument) => sections.flatMap(({ number }) => number ?? []);

const text = (value: string): Locator => ({ kind: 'text', value });
const number = (value: string): Locator => ({ kind: 'number', value });
const anchor = (value: string): Locator => ({ kind: 'anchor', value });

const broken = (url: string, message: string) => ({
  code: JsonRpcErrorCode.ServiceUnavailable,
  message,
  data: { reason: 'source_unavailable', url },
});

const CONTENTS_OF_13 = 'dita-v1.3-errata02-os-part1-base-complete';

describe('the contents', () => {
  it('name each topic by its number, its page, and its id', () => {
    const at = (path: string) => new URL(path, DITA_12.url).href;
    expect(topicLines({ html: contentsPage(DITA_12), url: DITA_12.url })).toStrictEqual([
      {
        number: '1',
        text: 'Introduction',
        page: at('introduction/dita-1.2_complete_overview.html'),
        fragment: 'ditaspec',
      },
      {
        number: '1.1',
        text: 'Terminology',
        page: at('introduction/c-terminology.html'),
        fragment: 'terminology',
      },
      {
        number: '2',
        text: 'Architectural specification',
        page: at('architectural_specification.html'),
        fragment: 'architectural_specification',
      },
      {
        number: '2.1',
        text: 'Base architecture',
        page: at('archSpec-base.html'),
        fragment: 'archspec-base',
      },
      {
        number: '2.1.3',
        text: 'DITA processing',
        page: at('archSpec/behaviors.html'),
        fragment: 'behaviors',
      },
      {
        number: '2.1.3.4',
        text: 'DITA addressing',
        page: at('archSpec/ditaaddressing.html'),
        fragment: 'id',
      },
      // "Appendix A Acknowledgments"
      {
        number: 'A',
        text: 'Acknowledgments',
        page: at('r-acknowledgments.html'),
        fragment: 'r-acknowledgments',
      },
      {
        number: 'B',
        text: 'Non-normative information',
        page: at('non-normative/non-normative-information.html'),
        fragment: 'non-normative-information',
      },
    ]);
  });

  it.each([
    [ARCHSPEC, 86],
    [LANGSPEC, 15],
    [DITA_12, 8],
    [DITA_13, 36],
  ])('of $id name every topic and nothing else', (publication, count) => {
    const contents = contentsPage(publication);
    const lines = linesOf(contents);
    expect(lines).toHaveLength(count);
    // The title page has the other forms of the document in paragraphs of the same class.
    expect(contents.match(/<p [^>]*class="titlepageinfodescription"/g)?.length).toBeGreaterThan(
      count,
    );
    expect(topicLines({ html: contents, url: publication.url })).toStrictEqual(
      lines.map(({ number, path, title, topic }) => ({
        number,
        text: title.trim(),
        page: addressOf(publication, path),
        fragment: publication.id.startsWith('DITA-1.1') ? '' : topic,
      })),
    );
  });

  it('name no topic in a line without a page of this document', () => {
    const line = '<a href="langref/title.html">title</a>';
    const lead = (href: string) =>
      topicLines({
        html: replaced(contentsPage(LANGSPEC), line, `<a href="${href}">title</a>`),
        url: LANGSPEC.url,
      });
    const all = lead('langref/title.html');
    const rest = all.filter(({ number }) => number !== '2.02');
    expect(rest).toHaveLength(all.length - 1);
    expect(lead('../archspec/archspec.html')).toStrictEqual(rest);
    expect(lead('https://www.w3.org/TR/xml/')).toStrictEqual(rest);
    expect(lead('#title')).toStrictEqual(rest);
    expect(lead('https://[title')).toStrictEqual(rest);
    expect(lead('langref/title.html#the%20title')).toStrictEqual(
      all.map((each) => (each.number === '2.02' ? { ...each, fragment: 'the title' } : each)),
    );
  });

  it('are those of a page with this markup alone', () => {
    const page = replaced(contentsPage(DITA_12), 'titlepageinfodescription', 'toc-line');
    expect(topicLines({ html: page, url: DITA_12.url })).toStrictEqual([]);
  });
});

describe('a caller', () => {
  it('that names no topic gets the page with the contents', async () => {
    const { document, groups, requests } = await read(DITA_13);
    expect(requests).toStrictEqual([{ url: DITA_13.url }]);
    expect(groups).toStrictEqual([[CONTENTS_OF_13]]);
    expect(document).toMatchObject({ version: 'errata02', isLatest: true, partial: true });
    expect(
      document.sections.map(({ heading, id, level, role }) => [id, heading, level, role]),
    ).toStrictEqual([
      [
        'front',
        'Darwin Information Typing Architecture (DITA) Version 1.3 Part 1: Base Edition Plus Errata 02',
        1,
        'front',
      ],
      ['notices', 'Notices', 1, 'boilerplate'],
      ['table-of-contents', 'Table of Contents', 1, 'toc'],
    ]);
  });

  it.each([
    ['a number', number('9.9')],
    ['a number that only begins like one', number('2.2.1.41')],
    ['an id', anchor('dlentryhd')],
    ['a heading', text('DITA topic')],
    ['another kind of address', { kind: 'requirement', value: '3.5.1' } satisfies Locator],
  ])('gets no more for %s that the contents lack', async (_, address) => {
    const { document, groups } = await read(DITA_13, { addresses: [address] });
    expect(groups).toStrictEqual([[CONTENTS_OF_13]]);
    expect(numbersIn(document)).toStrictEqual([]);
    expect(document.partial).toBe(true);
  });

  it.each([
    ['its number', number('3.2.2.8')],
    ['its title in the contents', text('dlentry')],
    ['its title as the page prints it', text('<dlentry>')],
    ['its id', anchor('dlentry')],
    ['the id of a part of it', anchor('dlentry__example')],
  ])('gets a topic by %s', async (_, address) => {
    const { document, groups } = await read(DITA_13, { addresses: [address] });
    expect(groups).toStrictEqual([
      [CONTENTS_OF_13],
      ['introduction/terminology', 'langRef/base/dlentry'],
    ]);
    expect(document.partial).toBe(true);
    expect(numbersIn(document)).toStrictEqual(['1.2', '3.2.2.8']);
  });

  it('gets the page on how the requirement keywords are to be read with every topic', async () => {
    const { document } = await read(DITA_13, { addresses: [number('2.2.1.4')] });
    expect(numbersIn(document)).toStrictEqual(['1.2', '2.2.1.4']);
    expect(document.convention).toStrictEqual({
      quote: expect.stringMatching(
        /^The key words "MUST", "MUST NOT", .* to be interpreted as described in \[RFC 2119\]\.\nMUST\n/,
      ),
      url: `${addressOf(DITA_13, 'introduction/terminology')}#terminology`,
      caseRule: 'upper',
    });
  });

  it('gets no page on them when the document has none', async () => {
    const pages = site(
      DITA_13,
      only(contentsPage(DITA_13), (each) => each !== '1.2'),
    );
    const { document } = await read(DITA_13, { addresses: [number('3.1')], pages });
    // "2.1.1 DITA terminology and notation" is about other terms.
    expect(numbersIn(document)).toStrictEqual(['3.1']);
  });

  it('gets every topic with an id that several have', async () => {
    const { document } = await read(DITA_13, { addresses: [anchor('terminology')] });
    expect(numbersIn(document)).toStrictEqual(['1.2', '2.1.1']);
  });

  it('gets several topics in the order of the document, each once', async () => {
    const addresses = [number('B.11'), text('Information typing'), number('9.9'), number('B.11')];
    const { document, groups } = await read(DITA_13, { addresses });
    expect(numbersIn(document)).toStrictEqual(['1.2', '2.2.1.4', 'B.11']);
    expect(groups).toStrictEqual([
      [CONTENTS_OF_13],
      ['archSpec/base/information-typing', 'introduction/terminology', 'non-normative/speclimits'],
    ]);
  });

  it('gets the topics below the one it names, and none whose number only begins like it', async () => {
    const { document } = await read(DITA_13, { addresses: [number('3.5.1')] });
    expect(numbersIn(document)).toStrictEqual([
      '1.2',
      '3.5.1',
      '3.5.1.1',
      '3.5.1.2',
      '3.5.1.3',
      '3.5.1.4',
      '3.5.1.5',
      '3.5.1.6',
    ]);
    // 3.1 has none below it. 3.10 has two.
    const { document: other } = await read(DITA_13, { addresses: [number('3.1')] });
    expect(numbersIn(other)).toStrictEqual(['1.2', '3.1']);
  });

  it.each(['2', '2.0'])('finds chapter %s of DITA 1.1', async (value) => {
    const { document, groups } = await read(ARCHSPEC, { addresses: [number(value)] });
    expect(numbersIn(document)).toStrictEqual([
      '2.0',
      '2.1',
      '2.1.1',
      '2.1.2',
      '2.2',
      '2.3',
      '2.4',
    ]);
    expect(groups).toStrictEqual([
      ['archspec'],
      ['conover', 'definitions', 'ditaintro', 'terminology'],
      ['dtdorganization', 'fileext', 'schemaorganization'],
    ]);
  });

  it('finds a topic of DITA 1.1 by the name of its page, and by a part of it', async () => {
    const wanted = ['2.1.2', '3.1.2'];
    for (const value of ['dita_spec_23_whymaps', 'dita_spec_23_whymaps__p2']) {
      const { document } = await read(ARCHSPEC, { addresses: [anchor(value)] });
      expect(numbersIn(document)).toStrictEqual(['2.1.2', '3.2.2']);
    }
    const { document } = await read(ARCHSPEC, { addresses: [text('Why topics')] });
    expect(numbersIn(document)).toStrictEqual(wanted);
  });

  it('gets the whole of a document of 24 topics, and what it names of one of 25', async () => {
    const lines = linesOf(contentsPage(DITA_13)).map((line) => line.number);
    const cut = (count: number) =>
      site(
        DITA_13,
        only(contentsPage(DITA_13), (each) => lines.indexOf(each) < count),
      );
    const addresses = [number('2.1')];
    const whole = await read(DITA_13, { addresses, pages: cut(24) });
    expect(whole.document.partial).toBe(false);
    expect(numbersIn(whole.document)).toStrictEqual(lines.slice(0, 24));
    const part = await read(DITA_13, { addresses, pages: cut(25) });
    expect(part.document.partial).toBe(true);
    expect(numbersIn(part.document)).toStrictEqual(['1.2', '2.1', '2.1.1', '2.1.2']);
  });

  it('gets the topics below the one it names when all are fewer than 24', async () => {
    const chapter = linesOf(contentsPage(ARCHSPEC))
      .map((line) => line.number)
      .filter((each) => each.startsWith('3.'));
    expect(chapter.length).toBeGreaterThan(24);
    const cut = (count: number) =>
      site(
        ARCHSPEC,
        only(contentsPage(ARCHSPEC), (each) => {
          const at = chapter.indexOf(each);
          return at === -1 || at < count;
        }),
      );
    const addresses = [number('3')];
    const all = await read(ARCHSPEC, { addresses, pages: cut(23) });
    expect(numbersIn(all.document)).toStrictEqual(['2.1.2', ...chapter.slice(0, 23)]);
    const own = await read(ARCHSPEC, { addresses, pages: cut(24) });
    expect(numbersIn(own.document)).toStrictEqual(['2.1.2', '3.0']);
  });
});

describe('the background fill', () => {
  it('reads every topic, four pages at a time in the order of the contents', async () => {
    const paths = linesOf(contentsPage(ARCHSPEC)).map(({ path }) => path);
    const expected = Array.from({ length: 22 }, (_, i) => paths.slice(i * 4, i * 4 + 4).sort());
    const { document, groups } = await read(ARCHSPEC, { priority: 'fill' });
    expect(groups).toStrictEqual([['archspec'], ...expected]);
    expect(expected.flat()).toHaveLength(86);
    expect(document.partial).toBe(false);
  });

  it('reads every topic when some are named', async () => {
    const { document } = await read(DITA_13, {
      addresses: [number('3.2.2.8')],
      priority: 'fill',
    });
    expect(numbersIn(document)).toHaveLength(36);
    expect(document.partial).toBe(false);
  });

  it('asks for the topics without a condition when the contents have changed', async () => {
    const have = { readAt: READ_AT, lastModified: 'Wed, 01 Dec 2010 10:00:00 GMT' };
    const { requests } = await read(DITA_12, { have, priority: 'fill' });
    expect(requests).toHaveLength(9);
    const [first, ...topics] = requests;
    expect(first).toStrictEqual({ url: DITA_12.url, ifModifiedSince: have.lastModified });
    expect(topics.filter(({ ifModifiedSince }) => ifModifiedSince !== undefined)).toStrictEqual([]);
  });

  it('reads no topic when the contents have not changed', async () => {
    const have = { readAt: READ_AT, lastModified: MODIFIED };
    const { requests, result } = start(DITA_12, { have, priority: 'fill' });
    expect(await result).toStrictEqual({ state: 'unchanged' });
    expect(requests).toHaveLength(1);
  });
});

/** A section with its page, and without its blocks. */
const row = (publication: Publication) => {
  const folder = publication.url.slice(0, publication.url.lastIndexOf('/') + 1);
  return ({ heading, id, informative, level, number, parent, role, url }: ParsedSection) => [
    id,
    number,
    heading,
    level,
    parent,
    role,
    informative,
    url.replace(folder, ''),
  ];
};

describe('the topics of a document', () => {
  it('have the number, the heading, and the place that the contents give them', async () => {
    const { document } = await read(DITA_12, { priority: 'fill' });
    expect(document.sections.map(row(DITA_12))).toStrictEqual([
      [
        'front',
        undefined,
        'Darwin Information Typing Architecture (DITA) Version 1.2',
        1,
        undefined,
        'front',
        false,
        'DITA1.2-spec.html',
      ],
      ['notices', undefined, 'Notices', 1, undefined, 'boilerplate', false, 'DITA1.2-spec.html'],
      [
        'table-of-contents',
        undefined,
        'Table of Contents',
        1,
        undefined,
        'toc',
        false,
        'DITA1.2-spec.html',
      ],
      [
        '1',
        '1',
        'Introduction',
        1,
        undefined,
        'body',
        false,
        'introduction/dita-1.2_complete_overview.html#ditaspec',
      ],
      [
        '1.1',
        '1.1',
        'Terminology',
        2,
        '1',
        'body',
        false,
        'introduction/c-terminology.html#terminology',
      ],
      [
        '2',
        '2',
        'Architectural specification',
        1,
        undefined,
        'body',
        false,
        'architectural_specification.html#architectural_specification',
      ],
      [
        '2.1',
        '2.1',
        'Base architecture',
        2,
        '2',
        'body',
        false,
        'archSpec-base.html#archspec-base',
      ],
      [
        '2.1.3',
        '2.1.3',
        'DITA processing',
        3,
        '2.1',
        'body',
        false,
        'archSpec/behaviors.html#behaviors',
      ],
      [
        '2.1.3.4',
        '2.1.3.4',
        'DITA addressing',
        4,
        '2.1.3',
        'body',
        false,
        'archSpec/ditaaddressing.html#id',
      ],
      [
        'A',
        'A',
        'Acknowledgments',
        1,
        undefined,
        'acknowledgements',
        expect.any(Boolean),
        'r-acknowledgments.html#r-acknowledgments',
      ],
      [
        'B',
        'B',
        'Non-normative information',
        1,
        undefined,
        'body',
        true,
        'non-normative/non-normative-information.html#non-normative-information',
      ],
    ]);
    expect(document.sections.find(({ id }) => id === 'A')?.blocks[0]?.text).toBe(
      '(Non-normative) Many individuals participated in the creation of this specification and are gratefully acknowledged.',
    );
  });

  // "(Non-normative) Many individuals participated…"
  it('are informative when their first words say so', async () => {
    const { document } = await read(DITA_12, { priority: 'fill' });
    expect(document.sections.find(({ id }) => id === 'A')?.informative).toBe(true);
  });

  it.each([ARCHSPEC, LANGSPEC, DITA_12, DITA_13])(
    'of $id stand under one another as the contents indent them',
    async (publication) => {
      const lines = linesOf(contentsPage(publication));
      /** The numbers of the lines that are still open, by their indentation. */
      const open: Line[] = [];
      const expected = lines.map((line) => {
        while ((open.at(-1)?.indent ?? -1) >= line.indent) open.pop();
        const parent = open.at(-1)?.number;
        open.push(line);
        // The page prints the name of an element in brackets.
        const heading = line.title === 'dlentry' ? '<dlentry>' : line.title.trim();
        return [line.number, heading, open.length, parent];
      });
      expect(Math.max(...expected.map(([, , level]) => Number(level)))).toBe(4);
      const { document } = await read(publication, { priority: 'fill' });
      expect(
        document.sections
          .filter((section) => section.number !== undefined)
          .map(({ heading, level, number, parent }) => [number, heading, level, parent]),
      ).toStrictEqual(expected);
    },
  );

  it('are without the marks around what an erratum of DITA 1.3 changed', async () => {
    const pages = site(DITA_13);
    const address = addressOf(DITA_13, 'introduction/terminology');
    const page = replaced(
      topicPage(DITA_13, 'introduction/terminology'),
      '<h1 class="title topictitle1" id="ariaid-title1">1.2 Terminology</h1>',
      '\u25ba\n  <h1 class="title topictitle1" id="ariaid-title1">1.2 <span style="color:red;" class="ph">\u25baTermi\u25c4</span>nology</h1>',
    );
    pages[address] = html(page);
    const wanted = { addresses: [number('1.2')] };
    const plain = await read(DITA_13, wanted);
    const marked = await read(DITA_13, { ...wanted, pages });
    expect(marked.document.sections).toStrictEqual(plain.document.sections);
  });

  it('are no part of the title page, whatever its headings', async () => {
    const contents = replaced(contentsPage(DITA_12), '>Notices</p>', '>Conventions</p>');
    const { document } = await read(DITA_12, { pages: site(DITA_12, contents) });
    expect(document.sections.slice(0, 5).map(({ id, role }) => [id, role])).toStrictEqual([
      ['front', 'front'],
      ['conventions', 'front'],
      ['table-of-contents', 'toc'],
      ['1', 'body'],
      ['1.1', 'body'],
    ]);
  });

  it('have the role of the one around them, unless they have their own', async () => {
    const contents = replaced(contentsPage(ARCHSPEC), '>DITA processing<', '>Acknowledgments<');
    const named = replaced(contents, '>Chunking<', '>Notices<');
    const rolesIn = async (page: string) => {
      const { document } = await read(ARCHSPEC, { pages: site(ARCHSPEC, page), priority: 'fill' });
      return document.sections.map(({ id, role }) => [id, role] as const);
    };
    /** The roles of chapter 4 when it stands at another number. */
    const rolesAt = async (place: string) => {
      const page = named.replace(
        /(titlepageinfodescription">\s*)4\.(\d)/g,
        (_, before: string, number: string) =>
          before + place + (number === '0' ? '' : `.${number}`),
      );
      const roles = await rolesIn(page);
      const own = roles.filter(([id]) => id === place || id.startsWith(`${place}.`));
      return own.map(([id, role]) => [id.slice(place.length), role]);
    };
    const own = [
      ['', 'acknowledgements'],
      ['.1', 'acknowledgements'],
      ['.2', 'acknowledgements'],
      ['.3', 'acknowledgements'],
      ['.4', 'acknowledgements'],
      ['.5', 'boilerplate'],
      ['.6', 'acknowledgements'],
      ['.6.1', 'acknowledgements'],
      ['.6.2', 'acknowledgements'],
      ['.6.3', 'acknowledgements'],
    ];
    // DITA 1.2 has its acknowledgments in Appendix A, and its references in 1.2 and 1.3.
    expect(await rolesAt('A')).toStrictEqual(own);
    expect(await rolesAt('1.5')).toStrictEqual(own);
    // From the second chapter on such a name is that of something in DITA.
    const subjects = own.map(([id]) => [id, 'body']);
    expect(await rolesAt('9')).toStrictEqual(subjects);
    expect(await rolesAt('18')).toStrictEqual(subjects);
  });

  // "3.1.8 Reference" is about a type of topic, and isn't the document's list of references.
  it('are body text when they are about something named like a part of a document', async () => {
    const { document } = await read(ARCHSPEC, { addresses: [number('3.1.8')] });
    expect(document.sections.at(-1)).toMatchObject({ id: '3.1.8', role: 'body' });
  });

  // "9.07 copyright" is about an element.
  it('give no text to the notices of the document', async () => {
    const line = '<p id="copy" name="copy" class="titlepageinfodescription">10.0 ';
    const contents = replaced(
      contentsPage(LANGSPEC),
      line,
      `${line.replace('10.0', '9.07')}<a href="langref/copyright.html">copyright</a></p>\n${line}`,
    );
    const { document } = await read(LANGSPEC, {
      pages: site(LANGSPEC, contents),
      priority: 'fill',
    });
    const { document: without } = await read(LANGSPEC, { priority: 'fill' });
    expect(document.legal).toBe(without.legal);
  });

  it('have the parts of their pages under them', async () => {
    const { document } = await read(DITA_13, { addresses: [number('3.2.2.8')] });
    expect(document.sections.slice(-4).map(row(DITA_13))).toStrictEqual([
      [
        '3.2.2.8',
        '3.2.2.8',
        '<dlentry>',
        4,
        undefined,
        'body',
        false,
        'langRef/base/dlentry.html#dlentry',
      ],
      ...[
        ['dlentry__contains', 'Content models'],
        ['dlentry__inheritance', 'Inheritance'],
        ['dlentry__attributes', 'Attributes'],
      ].map(([id, heading]) => [
        id,
        undefined,
        heading,
        5,
        '3.2.2.8',
        'body',
        false,
        `langRef/base/dlentry.html#${id}`,
      ]),
    ]);
  });

  it('take their numbers from the contents in DITA 1.1', async () => {
    const { document } = await read(ARCHSPEC, { addresses: [number('2.1.2')] });
    expect(document.sections.slice(3).map(row(ARCHSPEC))).toStrictEqual([
      ['2.1.2', '2.1.2', 'Terminology', 3, undefined, 'body', false, 'terminology.html'],
      ...[
        ['modelterminology', 'Model terminology'],
        ['declarationterminology', 'Declaration terminology'],
        ['instanceterminology', 'Instance terminology'],
      ].map(([id, heading]) => [
        id,
        undefined,
        heading,
        4,
        '2.1.2',
        'body',
        false,
        `terminology.html#${id}`,
      ]),
    ]);
  });

  it('are informative below "Non-normative information", and so are their parts', async () => {
    const pages = site(DITA_13);
    let page = topicPage(DITA_13, 'langRef/base/dlentry');
    page = replaced(page, 'id="dlentry"', 'id="speclimits"');
    page = replaced(page, `${CONTENTS_OF_13}.html#dlentry"`, `${CONTENTS_OF_13}.html#speclimits"`);
    page = replaced(page, '"dlentry__', '"speclimits__');
    page = replaced(page, '>3.2.2.8 <', '>B.11 <');
    pages[addressOf(DITA_13, 'non-normative/speclimits')] = html(page);
    const { document } = await read(DITA_13, { pages, priority: 'fill' });
    const marked = document.sections.filter(({ informative }) => informative);
    expect(marked.map(({ id, level, parent }) => [id, level, parent])).toStrictEqual([
      ['B', 1, undefined],
      ['B.1', 2, 'B'],
      ['B.11', 2, 'B'],
      ['speclimits__contains', 3, 'B.11'],
      ['speclimits__inheritance', 3, 'B.11'],
      ['speclimits__attributes', 3, 'B.11'],
    ]);
  });
});

const FOOT = [/<p>Return to [\s\S]*?<\/p>/g, /<p>OASIS DITA Version [\s\S]*?<\/p>/g];
const LINKS_11 = /<div class="familylinks">\n(?:<div .*<\/div>\n)+<\/div>/g;
const LINKS_12 = /<div class="related-links">[\s\S]*?(?=<div><p\/>)/g;
const OUTSIDE_13 = [/<nav [\s\S]*?<\/nav>/g, /<footer [\s\S]*?<\/footer>/g];
const LETTER = /\bAppendix (?=[AB] [\w -]+<\/h1>)/g;

describe('the words of a page', () => {
  it.each<{ leftOut: RegExp[]; path: string; publication: Publication }>([
    {
      publication: ARCHSPEC,
      path: 'ditaintro',
      leftOut: [/<li class="olchildlink">[\s\S]*?<\/li>/g, LINKS_11, ...FOOT],
    },
    { publication: ARCHSPEC, path: 'terminology', leftOut: [LINKS_11, ...FOOT] },
    { publication: LANGSPEC, path: 'langref/steps', leftOut: [LINKS_11, ...FOOT] },
    {
      publication: DITA_12,
      path: 'introduction/dita-1.2_complete_overview',
      leftOut: [LINKS_12, ...FOOT],
    },
    { publication: DITA_12, path: 'introduction/c-terminology', leftOut: [LINKS_12, ...FOOT] },
    { publication: DITA_12, path: 'archSpec/ditaaddressing', leftOut: [LINKS_12, ...FOOT] },
    { publication: DITA_12, path: 'r-acknowledgments', leftOut: [LETTER, LINKS_12, ...FOOT] },
    {
      publication: DITA_12,
      path: 'non-normative/non-normative-information',
      leftOut: [LETTER, LINKS_12, ...FOOT],
    },
    ...DITA_13.real.map((path) => ({ publication: DITA_13, path, leftOut: OUTSIDE_13 })),
  ])(
    'of $path in $publication.id are all there but for its links to other topics and its foot',
    async ({ leftOut, path, publication }) => {
      const { document } = await read(publication, { priority: 'fill' });
      const page = addressOf(publication, path);
      const own = document.sections
        .filter(({ url }) => url === page || url.startsWith(`${page}#`))
        // DITA 1.1 prints no number on the page.
        .map(({ number, ...section }) =>
          publication.id.startsWith('DITA-1.1') ? section : { ...section, number: number ?? '' },
        );
      const words = pageWords(topicPage(publication, path), leftOut);
      expect(words.length).toBeGreaterThan(25);
      // An example stands above the parts that the page has before it.
      const isMoved = ['langref/steps', 'langRef/base/dlentry'].includes(path);
      const inOrder = (all: string[]) => (isMoved ? all.toSorted() : all);
      expect(inOrder(documentWords(own))).toStrictEqual(inOrder(words));
    },
  );

  const NEXT_TOPIC = /<div class="familylinks">[\s\S]*?<\/div>\n<\/div>/g;
  const TITLE = /<p class="title">[\s\S]*?<\/p>/g;
  it.each([
    { publication: ARCHSPEC, leftOut: [TITLE] },
    { publication: LANGSPEC, leftOut: [TITLE] },
    { publication: DITA_12, leftOut: [TITLE, NEXT_TOPIC] },
    {
      publication: DITA_13,
      leftOut: [TITLE, NEXT_TOPIC, /<div class="footer">[\s\S]*(?=<\/body>)/g],
    },
  ])('with the contents of $publication.id are all there', async ({ leftOut, publication }) => {
    const { document } = await read(publication, { priority: 'fill' });
    const own = document.sections.filter(({ url }) => url.startsWith(publication.url));
    expect(documentWords(own)).toStrictEqual(pageWords(contentsPage(publication), leftOut));
  });
});

describe('a topic that fails', () => {
  const PATH = 'archSpec/ditaaddressing';
  const URL_OF_TOPIC = addressOf(DITA_12, PATH);
  const page = () => topicPage(DITA_12, PATH);

  /** Reads DITA 1.2 with something else at the address of 2.1.3.4, which is in the second group. */
  const readWith = (answer: FakePage) =>
    start(DITA_12, { pages: { ...site(DITA_12), [URL_OF_TOPIC]: answer } });

  it.each<[string, () => FakePage, string]>([
    [
      'is cut off below its heading',
      () => html(page().slice(0, page().indexOf('one for\n'))),
      'The page was cut off.',
    ],
    [
      'is cut off in its foot, below the link back',
      () => html(page().slice(0, page().indexOf('main page</a>'))),
      'The page was cut off.',
    ],
    [
      'is cut off above it',
      () => html(page().slice(0, page().indexOf('<body'))),
      "The publisher's page came back without the document's headings.",
    ],
    ['is empty', () => html(''), "The publisher's page came back without the document's headings."],
    [
      'is another topic',
      () => html(topicPage(DITA_12, 'introduction/c-terminology')),
      'The page came back without its section "DITA addressing".',
    ],
    [
      'is the page for an address that is not there',
      () => html(fixtureText('oasis/pages/not-found.html')),
      'The page came back without its section "DITA addressing".',
    ],
    [
      'has no link back to the contents',
      () => html(replaced(page(), 'DITA1.2-spec.html#id', 'DITA1.2-spec.html')),
      `The page is not one of the document at ${DITA_12.url}.`,
    ],
    ['is not there', () => ({ status: 404 }), 'The host answered 404.'],
    [
      'can not be reached',
      () => ({ fails: unreachable(URL_OF_TOPIC) }),
      'The host did not answer.',
    ],
  ])('fails the read when it %s', async (_, answer, message) => {
    const { groups, result } = readWith(answer());
    await expect(result).rejects.toMatchObject(broken(URL_OF_TOPIC, message));
    expect(groups()).toHaveLength(3);
  });

  it('fails the read when its address leads to another', async () => {
    const other = addressOf(DITA_12, 'archSpec/id');
    const { result } = readWith({ ...html(page()), finalUrl: other });
    await expect(result).rejects.toMatchObject(
      broken(URL_OF_TOPIC, `The page leads to another address, ${other}.`),
    );
  });

  it('fails the read when it is of another document', async () => {
    // Both have a page with the id "terminology".
    const url = addressOf(DITA_12, 'introduction/c-terminology');
    const pages = { ...site(DITA_12), [url]: html(topicPage(DITA_13, 'introduction/terminology')) };
    const { groups, result } = start(DITA_12, { pages });
    await expect(result).rejects.toMatchObject(
      broken(url, `The page is not one of the document at ${DITA_12.url}.`),
    );
    // It is in the first group, and the second isn't asked for.
    expect(groups()).toHaveLength(2);
  });
});

describe('a caller that cancels', () => {
  it('stops the read between two groups of pages', async () => {
    const controller = new AbortController();
    const first = addressOf(ARCHSPEC, 'ditaintro');
    const { groups, result } = start(ARCHSPEC, {
      priority: 'fill',
      signal: controller.signal,
      onAnswer: (url) => url === first && controller.abort(),
    });
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(groups()).toHaveLength(2);
  });

  it('stops the read after the last page has come', async () => {
    const controller = new AbortController();
    const last = addressOf(DITA_12, 'non-normative/non-normative-information');
    const { groups, result } = start(DITA_12, {
      signal: controller.signal,
      onAnswer: (url) => url === last && controller.abort(),
    });
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(groups()).toHaveLength(3);
  });
});
