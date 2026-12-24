/**
 * @fileoverview W3C specifications of several pages, from excerpts of XHTML 1.1, HTML 4.01, SVG 1.1, SVG 2, and MathML 3: which pages are asked for, how their chapters are put together, and what a page that isn't the right one does. The values are written by hand from the pages.
 * @module tests/services/sources/w3c/document
 */

import { describe, expect, it } from 'vitest';
import type { CatalogEntry, Locator, ParsedDocument } from '../../../../src/domain/model.js';
import type { ReadRequest } from '../../../../src/services/sources/source-adapter.js';
import {
  type Publication,
  readPublicationText,
} from '../../../../src/services/sources/w3c/document.js';
import { type FakePage, fakeHosts, READ_AT } from '../../../helpers/fake-hosts.js';
import { fixtureBytes, fixtureText } from '../../../helpers/fixtures.js';
import { replaced } from '../../../helpers/nist-site.js';
import { documentWords, pageWords } from '../../../helpers/page-words.js';

interface Specification {
  /** Of its pages but the first, in the order of the contents. */
  chapters: readonly string[];
  title: string;
  uri: string;
}

const TR = 'https://www.w3.org/TR/';
const SPECIFICATIONS = {
  xhtml11: {
    uri: `${TR}2018/SPSD-xhtml11-20180327/`,
    title: 'XHTML™ 1.1 - Module-based XHTML - Second Edition',
    chapters: [
      'introduction.html',
      'conformance.html',
      'doctype.html',
      'changes.html',
      'references.html',
      'xhtml11_dtd.html',
      'xhtml11_schema.html',
      'acknowledgements.html',
    ],
  },
  // The contents name 30 pages, and the excerpt has the three that are read with one section.
  html401: {
    uri: `${TR}2018/SPSD-html401-20180327/`,
    title: 'HTML 4.01 Specification',
    chapters: ['about.html', 'conform.html', 'interact/forms.html'],
  },
  svg11: {
    uri: `${TR}2011/REC-SVG11-20110816/`,
    title: 'Scalable Vector Graphics (SVG) 1.1 (Second Edition)',
    chapters: [
      'intro.html',
      'render.html',
      'metadata.html',
      'java.html',
      'conform.html',
      'changes.html',
    ],
  },
  svg2: {
    uri: `${TR}2026/CR-SVG2-20261006/`,
    title: 'Scalable Vector Graphics (SVG) 2',
    chapters: ['intro.html', 'conform.html', 'changes.html'],
  },
  mathml3: {
    uri: `${TR}2014/REC-MathML3-20140410/`,
    title: 'Mathematical Markup Language (MathML) Version 3.0 2nd Edition',
    chapters: ['chapter1.html', 'chapter4.html', 'appendixa.html', 'appendixc.html'],
  },
} as const satisfies Record<string, Specification>;
type Name = keyof typeof SPECIFICATIONS;

const pathOf = (name: Name, page: string) => `w3c/pages/${name}/${page}`;
const html = (body: string): FakePage => ({ body, contentType: 'text/html' });

/** Every page of an excerpt, by address. `changed` replaces some of them, by name, with '' for the first. */
function site(name: Name, changed: Record<string, FakePage> = {}): Record<string, FakePage> {
  const { chapters, uri } = SPECIFICATIONS[name];
  const page = (file: string): FakePage => ({
    body: fixtureBytes(pathOf(name, file)),
    contentType: 'text/html',
  });
  return {
    [uri]: page('Overview.html'),
    ...Object.fromEntries(chapters.map((file) => [`${uri}${file}`, page(file)])),
    ...Object.fromEntries(Object.entries(changed).map(([file, to]) => [`${uri}${file}`, to])),
  };
}

function read(
  name: Name,
  {
    changed,
    publication,
    signal,
    ...request
  }: {
    changed?: Record<string, FakePage>;
    publication?: Partial<Publication>;
    signal?: AbortSignal;
  } & Partial<ReadRequest> = {},
) {
  const { title, uri } = SPECIFICATIONS[name];
  const { io, requests } = fakeHosts(site(name, changed), signal);
  const entry = { id: name, title } as CatalogEntry;
  const result = readPublicationText(
    { entry, ...request },
    { date: '2018-03-27', isLatest: true, status: 'Retired', uri, ...publication },
    io,
  );
  /** What was asked for, without the directory. */
  const asked = () => requests.map(({ url }) => url.slice(uri.length));
  return { asked, requests, result };
}

async function documentOf(name: Name, addresses?: readonly Locator[]): Promise<ParsedDocument> {
  const result = await read(name, addresses && { addresses }).result;
  if (result.state !== 'read') throw new Error(`${name} came back as ${result.state}.`);
  return result.document;
}

const number = (value: string): Locator => ({ kind: 'number', value });
const none = undefined;
const NO_SOURCE = { data: { reason: 'source_unavailable' } };

describe('the pages of a whole specification', () => {
  it('are each read once, the first alone and the others four at a time', async () => {
    // The quick contents and the full ones both name every chapter.
    const contents = fixtureText(pathOf('xhtml11', 'Overview.html'));
    expect(contents.split('href="conformance.html#s_conform"')).toHaveLength(3);
    const { asked, result } = read('xhtml11');
    await result;
    const { chapters } = SPECIFICATIONS.xhtml11;
    expect(asked()).toHaveLength(9);
    expect(asked()[0]).toBe('');
    expect(new Set(asked().slice(1, 5))).toEqual(new Set(chapters.slice(0, 4)));
    expect(new Set(asked().slice(5))).toEqual(new Set(chapters.slice(4)));
  });

  it('leave out the copy in one page that the title page links', async () => {
    expect(fixtureText(pathOf('svg11', 'Overview.html'))).toContain('href="single-page.html"');
    const { asked, result } = read('svg11');
    await result;
    expect(new Set(asked())).toEqual(new Set(['', ...SPECIFICATIONS.svg11.chapters]));
  });

  // SVG Tiny 1.2 has `<a href="refs">References</a>` in its contents, and its chapter is lost without a word.
  it('include one whose link has no extension', async () => {
    const first = replaced(
      fixtureText(pathOf('svg11', 'Overview.html')),
      '<a href="changes.html">Appendix Q',
      '<a href="Overview">Title Page</a> <a href="changes">Appendix Q',
    );
    const changes = { body: fixtureBytes(pathOf('svg11', 'changes.html')) };
    const { asked, result } = read('svg11', { changed: { '': html(first), changes } });
    await result;
    expect(asked()).toContain('changes');
    // The first page by its name.
    expect(asked()).not.toContain('Overview');
  });

  /** What the document doesn't have of its pages: the title, and the links to the pages around each. */
  const LEFT_OUT: Partial<Record<Name, readonly RegExp[]>> = {
    xhtml11: [/<h1 id="title"[\s\S]*?<\/h1>/g, /<div class="navbar">[\s\S]*?<\/div>/g],
    svg11: [
      /<h1 id="pagetitle">[\s\S]*?<\/h1>/g,
      /<div class="header (?:top|bottom)">[\s\S]*?<\/div>/g,
      /(?<=<h1>)Appendix/g,
    ],
    svg2: [
      /<h1 id="pagetitle">[\s\S]*?<\/h1>/g,
      /<div class="header \{\{side\}\}">[\s\S]*?<\/div>/g,
      /(?<=<h1>)(?:Appendix|Chapter)/g,
    ],
    mathml3: [/<h1><a name="title"[\s\S]*?<\/h1>/g, /<div class="minitoc">[\s\S]*?<\/div>/g],
  };

  it.each(Object.keys(LEFT_OUT) as Name[])('give all their words: %s', async (name) => {
    const { partial, sections } = await documentOf(name);
    expect(partial).toBe(false);
    const pages = ['Overview.html', ...SPECIFICATIONS[name].chapters];
    const shown = pageWords(
      pages.map((page) => fixtureText(pathOf(name, page))).join('\n'),
      LEFT_OUT[name],
    );
    expect(shown.length).toBeGreaterThan(400);
    const words = documentWords(sections);
    expect(words.toSorted()).toEqual(shown.toSorted());
    // A chapter of SVG has the text below its own contents, which are a section after it.
    if (!name.startsWith('svg')) expect(words).toEqual(shown);
  });

  it('keep the sections of each in its own page', async () => {
    const { sections } = await documentOf('xhtml11');
    const { uri } = SPECIFICATIONS.xhtml11;
    expect(
      sections
        .slice(5)
        .map(({ heading, id, informative, level, number, parent, role, url }) => [
          number,
          heading,
          level,
          parent,
          role,
          informative,
          url.slice(uri.length) === `${url.slice(uri.length).split('#')[0]}#${id}` &&
            url.slice(uri.length).split('#')[0],
        ]),
    ).toEqual([
      ['1', 'Introduction', 1, none, 'body', false, 'introduction.html'],
      ['2', 'Conformance Definition', 1, none, 'body', false, 'conformance.html'],
      ['2.1', 'Document Conformance', 2, 's_conform', 'body', false, 'conformance.html'],
      ['2.1.1', 'Strictly Conforming Documents', 3, 'docconf', 'body', false, 'conformance.html'],
      ['2.2', 'User Agent Conformance', 2, 's_conform', 'body', false, 'conformance.html'],
      ['3', 'The XHTML 1.1 Document Type', 1, none, 'body', false, 'doctype.html'],
      ['A', 'Changes from XHTML 1.0 Strict', 1, none, 'changes', true, 'changes.html'],
      ['B', 'References', 1, none, 'references', false, 'references.html'],
      ['B.1', 'Normative References', 2, 'a_refs', 'references', false, 'references.html'],
      ['B.2', 'Informative References', 2, 'a_refs', 'references', false, 'references.html'],
      ['C', 'XHTML 1.1 Document Type Definition', 1, none, 'body', false, 'xhtml11_dtd.html'],
      [
        'C.1',
        'SGML Open Catalog Entry for XHTML 1.1',
        2,
        'a_xhtml11_dtd',
        'body',
        false,
        'xhtml11_dtd.html',
      ],
      ['C.2', 'XHTML 1.1 Driver', 2, 'a_xhtml11_dtd', 'body', false, 'xhtml11_dtd.html'],
      ['C.3', 'XHTML 1.1 Customizations', 2, 'a_xhtml11_dtd', 'body', false, 'xhtml11_dtd.html'],
      ['D', 'XHTML 1.1 XML Schema Definition', 1, none, 'body', false, 'xhtml11_schema.html'],
      [
        'D.1',
        'XHTML 1.1 Schema Driver',
        2,
        'a_xhtml11_schema',
        'body',
        false,
        'xhtml11_schema.html',
      ],
      [
        'D.2',
        'XHTML 1.1 Schema Modules',
        2,
        'a_xhtml11_schema',
        'body',
        false,
        'xhtml11_schema.html',
      ],
      [
        'D.3',
        'XHTML 1.1 Customizations',
        2,
        'a_xhtml11_schema',
        'body',
        false,
        'xhtml11_schema.html',
      ],
      [
        'D.4',
        'XML Schema Ruby Implementation',
        2,
        'a_xhtml11_schema',
        'body',
        false,
        'xhtml11_schema.html',
      ],
      ['E', 'Acknowledgements', 1, none, 'acknowledgements', true, 'acknowledgements.html'],
    ]);
  });
});

describe('the chapters', () => {
  const rows = async (name: Name, page: string) =>
    (await documentOf(name)).sections
      .filter(({ url }) => url.includes(page))
      .map(({ blocks, heading, id, informative, number, role }) => [
        id,
        number,
        heading,
        role,
        informative,
        blocks.length,
      ]);

  it('have ids of their own where a fragment is on several pages', async () => {
    // "Introduction" is in the chapters 3 and 21 and in appendix G. "PaintersModel" is in one.
    expect(await rows('svg11', 'render.html')).toEqual([
      ['3', '3', 'Rendering Model', 'body', false, 0],
      ['toc~2', none, 'Contents', 'toc', false, 11],
      ['3.1', '3.1', 'Introduction', 'body', false, 2],
      ['PaintersModel', '3.2', 'The painters model', 'body', false, 1],
      ['RenderingOrder', '3.3', 'Rendering Order', 'body', false, 1],
    ]);
    const { sections } = await documentOf('svg11');
    expect(sections.find(({ id }) => id === '21.1')).toMatchObject({
      anchor: 'Introduction',
      parent: '21',
      url: `${SPECIFICATIONS.svg11.uri}metadata.html#Introduction`,
    });
  });

  it('take the text that goes on after their own contents, which can say that they are informative', async () => {
    expect(await rows('svg11', 'java.html')).toEqual([
      ['D', 'D', 'Java Language Binding', 'body', true, 1],
      ['toc~4', none, 'Contents', 'toc', true, 2],
      ['JavaBinding', 'D.1', 'The Java language binding', 'body', true, 3],
      ['UsingSVGWithJava', 'D.2', 'Using SVG with the Java language', 'body', true, 9],
    ]);
    const { sections } = await documentOf('svg11');
    const textOf = (wanted: string) =>
      sections.find(({ id }) => id === wanted)?.blocks.map(({ text }) => text);
    expect(textOf('D')).toEqual(['This appendix is informative, not normative.']);
    expect(textOf('toc~4')).toEqual([
      'D.1 The Java language binding',
      'D.2 Using SVG with the Java language',
    ]);
    // The same place in another appendix says the contrary.
    expect(textOf('G')).toEqual(['This appendix is normative.']);
    expect(sections.find(({ id }) => id === 'G.1')?.informative).toBe(false);
  });

  it('have the number that only the contents tell from the words', async () => {
    expect(await rows('svg2', 'conform.html')).toEqual([
      ['2', '2', 'Conformance Criteria', 'body', false, 0],
      ['Contents~2', none, 'Contents', 'toc', false, 25],
      ['conformance-overview', '2.1', 'Overview', 'body', false, 3],
      ['ConformingSVGViewers', '2.5.5', 'Conforming SVG Viewers', 'body', false, 9],
    ]);
    expect((await rows('mathml3', 'appendixa.html')).map((row) => row.slice(0, 3))).toEqual([
      ['parsing', 'A', 'Parsing MathML'],
      ['parsing.wellformed', 'A.1', 'Use of MathML as Well-Formed XML'],
    ]);
    // A rule for rewriting is a section, and the contents give it no number.
    expect((await rows('mathml3', 'chapter4.html')).at(-1)).toEqual([
      'contm-strict-cn-sep',
      none,
      'Rewrite: cn sep',
      'body',
      false,
      9,
    ]);
  });
});

describe('a caller who asks for one section', () => {
  const pagesFor = async (name: Name, ...addresses: Locator[]) => {
    const { asked, result } = read(name, { addresses });
    const found = await result;
    return {
      asked: new Set(asked()),
      partial: found.state === 'read' && found.document.partial,
    };
  };

  it.each<[string, Name, Locator, string[]]>([
    // Its contents print no numbers, and their lists count.
    [
      'a number that the lists count',
      'html401',
      number('17.6'),
      ['about.html', 'conform.html', 'interact/forms.html'],
    ],
    [
      'a fragment',
      'html401',
      { kind: 'anchor', value: 'h-17.6.1' },
      ['about.html', 'conform.html', 'interact/forms.html'],
    ],
    [
      'a number below those that the contents have',
      'svg11',
      number('21.4.1'),
      ['intro.html', 'metadata.html', 'conform.html'],
    ],
    [
      'the letter of an appendix, in lower case',
      'svg11',
      number('d.2'),
      ['intro.html', 'java.html', 'conform.html'],
    ],
    [
      'a heading',
      'svg2',
      { kind: 'text', value: 'changes from svg 1.1' },
      ['intro.html', 'conform.html', 'changes.html'],
    ],
  ])('by %s gets its page with those that can say how MUST is read', async (...row) => {
    const [, name, address, pages] = row;
    const { asked, partial } = await pagesFor(name, address);
    expect(asked).toEqual(new Set(['', ...pages]));
    expect(partial).toBe(name !== 'svg2');
  });

  it('gets every page when none of those says it', async () => {
    const { asked, partial } = await pagesFor('mathml3', number('A.1'));
    expect(asked).toEqual(new Set(['', ...SPECIFICATIONS.mathml3.chapters]));
    expect(partial).toBe(false);
  });

  it('gets every page when the contents name none for one of the addresses', async () => {
    const { asked, partial } = await pagesFor('svg11', number('21.1'), number('99'));
    expect(asked).toEqual(new Set(['', ...SPECIFICATIONS.svg11.chapters]));
    expect(partial).toBe(false);
  });

  it('gets every page when the contents name several for a fragment', async () => {
    // "h-1.1" is in the first chapter and in the references.
    const missing = { status: 404 };
    const changed = { 'intro/intro.html': missing, 'intro/sgmltut.html': missing };
    const addresses: Locator[] = [{ kind: 'anchor', value: 'h-1.1' }];
    const { asked, result } = read('html401', { addresses, changed });
    await expect(result).rejects.toMatchObject(NO_SOURCE);
    expect(new Set(asked())).toEqual(
      new Set(['', 'about.html', 'intro/intro.html', 'intro/sgmltut.html', 'conform.html']),
    );
  });

  it('gets the section as the whole document has it, under the same id', async () => {
    const alone = await documentOf('svg11', [number('21.1')]);
    const whole = await documentOf('svg11');
    for (const id of ['21', '21.1', 'G.1']) {
      const section = whole.sections.find((each) => each.id === id);
      expect(section).toBeDefined();
      expect(alone.sections.find((each) => each.id === id)).toEqual(section);
    }
    // The contents don't list this one, so that a page that wasn't read could have the fragment too.
    const own = whole.sections.find(({ id }) => id === 'MetadataElement');
    expect(alone.sections.find(({ id }) => id === '21.2')).toEqual({ ...own, id: '21.2' });
    expect(alone.convention).toEqual(whole.convention);
    expect(alone.convention).toMatchObject({
      caseRule: 'any',
      url: `${SPECIFICATIONS.svg11.uri}intro.html#Terminology`,
    });
  });

  it('gets a number for an id where the rest could hold the fragment too', async () => {
    const { sections } = await documentOf('html401', [number('17.6')]);
    expect(
      sections.slice(7).map(({ anchor, id, number, parent }) => [id, number, anchor, parent]),
    ).toEqual([
      // The contents link the page and not the fragment.
      ['1', '1', 'h-1', none],
      // The references have an "h-1.2" too.
      ['1.2', '1.2', 'h-1.2', '1'],
      ['h-1.2.2', '1.2.2', 'h-1.2.2', '1.2'],
      ['4', '4', 'h-4', none],
      ['h-4.1', '4.1', 'h-4.1', '4'],
      ['17', '17', 'h-17', none],
      ['h-17.5', '17.5', 'h-17.5', '17'],
      ['h-17.6', '17.6', 'h-17.6', '17'],
      ['h-17.6.1', '17.6.1', 'h-17.6.1', 'h-17.6'],
    ]);
  });
});

describe('what is known of the publication', () => {
  it('goes into the document', async () => {
    const { result } = read('svg2', { publication: { date: '2026-10-06', isLatest: false } });
    expect(await result).toMatchObject({
      state: 'read',
      document: {
        entryId: 'svg2',
        version: '2026-10-06',
        isLatest: false,
        partial: false,
        stamp: { readAt: READ_AT },
        statusText: 'W3C Candidate Recommendation Snapshot 06 October 2026',
        copyright: 'Copyright © 2026 World Wide Web Consortium.',
        licence: {
          name: 'W3C Software and Document License',
          url: 'https://www.w3.org/copyright/software-license/',
        },
      },
    });
    expect(await documentOf('xhtml11')).not.toHaveProperty('licence');
  });

  it('gives the line of its status when the title page has none', async () => {
    const line = 'W3C Recommendation <em>16 August 2011</em>';
    const first = replaced(fixtureText(pathOf('svg11', 'Overview.html')), line, 'Second Edition');
    const { result } = read('svg11', {
      changed: { '': html(first) },
      publication: { date: '2011-08-16', status: 'Recommendation' },
    });
    expect(await result).toMatchObject({ document: { statusText: 'Recommendation, 2011-08-16' } });
  });

  it('is asked for with the validators of the stored copy, which can still stand', async () => {
    const page = { ...site('svg11')[SPECIFICATIONS.svg11.uri], etag: '"a"' };
    const have = { etag: '"a"', readAt: '2026-12-01T00:00:00.000Z' };
    const same = read('svg11', { changed: { '': page }, have });
    expect(await same.result).toEqual({ state: 'unchanged' });
    expect(same.requests).toEqual([{ url: SPECIFICATIONS.svg11.uri, ifNoneMatch: '"a"' }]);
  });
});

describe('a first page that is not the publication', () => {
  it('is a broken link when it is missing, and no such version when it is an old one', async () => {
    const changed = { '': { status: 404 } };
    expect(await read('svg11', { changed }).result).toEqual({
      state: 'unreadable',
      why: 'broken_link',
    });
    expect(await read('svg11', { changed, publication: { isLatest: false } }).result).toEqual({
      state: 'no_such_version',
    });
  });

  it('has no text when it is a file of another kind', async () => {
    const changed = { '': { body: '%PDF-1.4', contentType: 'application/pdf' } };
    expect(await read('svg11', { changed }).result).toEqual({
      state: 'unreadable',
      why: 'no_text',
    });
  });

  it.each<[string, FakePage, RegExp | undefined]>([
    ['leads elsewhere', { ...html('x'), finalUrl: `${TR}SVG2/` }, /leads to/],
    ['is empty', html(''), none],
    ['is an error page', html('<html><body><h1>Sorry</h1><p>Try again.</p></body></html>'), none],
    [
      'is another publication',
      html(fixtureText(pathOf('svg2', 'Overview.html')).replace(/<nav id="toc"[\s\S]*<\/nav>/, '')),
      /REC-SVG11-20110816 holds CR-SVG2-20261006/,
    ],
    [
      'was cut off',
      html(
        fixtureText(pathOf('svg11', 'Overview.html')).split('</ol></div>')[0]?.slice(0, 3000) ?? '',
      ),
      none,
    ],
  ])('fails when it %s', async (_, page, message) => {
    const { result } = read('svg11', { changed: { '': page } });
    await expect(result).rejects.toMatchObject({
      ...NO_SOURCE,
      ...(message && { message: expect.stringMatching(message) }),
    });
  });
});

describe('a chapter that is not there', () => {
  const chapter = fixtureText(pathOf('svg11', 'metadata.html'));

  it.each<[string, FakePage]>([
    ['is missing', { status: 404 }],
    ['leads to another specification', { ...html(chapter), finalUrl: `${TR}SVG2/metadata.html` }],
    ['was cut off in a word', html(chapter.slice(0, chapter.indexOf('structured data about')))],
    ['was cut off after a heading', html(chapter.split(/(?<=21\.1 Introduction<\/h2>)/)[0] ?? '')],
  ])('fails the whole when it %s', async (_, page) => {
    expect(chapter).toContain('structured data about');
    const { result } = read('svg11', { changed: { 'metadata.html': page } });
    await expect(result).rejects.toMatchObject(NO_SOURCE);
  });

  // The contract: "A page that comes back without the headings it should have throws `source_unavailable`: a missing section must not look like a removed one."
  it.each<[string, FakePage]>([
    ['is an error page', html('<html><body><p>Try again later.</p></body></html>')],
    ['is a page of another document', html(fixtureText(pathOf('xhtml11', 'changes.html')))],
    ['is another chapter', html(fixtureText(pathOf('svg11', 'changes.html')))],
  ])('fails the whole when it %s', async (_, page) => {
    const { result } = read('svg11', { changed: { 'metadata.html': page } });
    await expect(result).rejects.toMatchObject(NO_SOURCE);
  });

  it('takes a chapter whose headings read otherwise, when it has a place that the contents name', async () => {
    const chapter = fixtureText(pathOf('xhtml11', 'conformance.html'));
    const headings = chapter.replace(/(?<=<h[1-6][^>]*>)[^<]*/g, 'Rules');
    expect(headings.split('>Rules<')).toHaveLength(5);
    const { result } = read('xhtml11', { changed: { 'conformance.html': html(headings) } });
    expect(await result).toMatchObject({ state: 'read', document: { partial: false } });
  });

  it('passes on the caller’s own cancellation', async () => {
    const controller = new AbortController();
    controller.abort();
    const { asked, result } = read('svg11', { signal: controller.signal });
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(asked()).toEqual(['']);
  });
});

describe('the most pages that are read', () => {
  /** SVG 1.1 with its contents repeated: `count` chapters, all alike but for their names. */
  const withChapters = (count: number) => {
    const names = Array.from({ length: count }, (_, i) => `c${i + 1}.html`);
    const items = names.map((name, i) => `<li><a href="${name}">${i + 1} Changes</a></li>`);
    const first = fixtureText(pathOf('svg11', 'Overview.html')).replace(
      /(?<=<ol class="toc">)[\s\S]*<\/li>/,
      items.join(''),
    );
    const page = { body: fixtureBytes(pathOf('svg11', 'changes.html')) };
    return read('svg11', {
      changed: { '': html(first), ...Object.fromEntries(names.map((name) => [name, page])) },
    });
  };

  it('are 100, the first included', async () => {
    const most = withChapters(99);
    expect(await most.result).toMatchObject({ state: 'read', document: { partial: false } });
    expect(new Set(most.asked()).size).toBe(100);
    const more = withChapters(100);
    expect(await more.result).toEqual({ state: 'unreadable', why: 'too_long' });
    expect(more.asked()).toEqual(['']);
  });
});
