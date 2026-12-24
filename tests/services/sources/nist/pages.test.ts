/**
 * @fileoverview The publications that NIST keeps as web pages: which chapters are information only, where the footnotes go, and which answers aren't the page that was asked for. The structure of a page is in `../shared/profiles/sp800-63.test.ts`.
 * @module tests/services/sources/nist/pages
 */

import { describe, expect, it } from 'vitest';
import {
  PUBLICATION_PAGES,
  readPublicationPage,
} from '../../../../src/services/sources/nist/pages.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../../helpers/fake-hosts.js';
import { fixtureText } from '../../../helpers/fixtures.js';
import { htmlPage, replaced } from '../../../helpers/nist-site.js';

const UNAVAILABLE = { code: -32000, data: { reason: 'source_unavailable' } };
const SITE = 'https://pages.nist.gov/800-63-4';

const FIXTURES = {
  'SP800-63-4': 'sp800-63',
  'SP800-63A-4': 'sp800-63a',
  'SP800-63B-4': 'sp800-63b',
};
type Volume = keyof typeof FIXTURES;
const pageOf = (id: Volume) => fixtureText(`nist/pages/${FIXTURES[id]}.html`);
const urlOf = (id: Volume) => `${SITE}/${FIXTURES[id]}.html`;

/** Reads a volume, from its excerpt or from another answer at its address. */
function read(id: Volume, page: FakePage = htmlPage(pageOf(id)), signal?: AbortSignal) {
  const { io, requests } = fakeHosts({ [urlOf(id)]: page }, signal);
  return { result: readPublicationPage(id, urlOf(id), undefined, io), requests };
}

async function sectionsOf(id: Volume, html?: string) {
  const text = await read(id, html === undefined ? undefined : htmlPage(html)).result;
  if (text.state !== 'read') throw new Error(`${id} is ${text.state}.`);
  return text.sections;
}

const informativeIn = async (id: Volume, html?: string) =>
  (await sectionsOf(id, html)).filter(({ informative }) => informative).map((each) => each.id);

describe('the publications', () => {
  it('are the four volumes, each at its own address', () => {
    expect([...PUBLICATION_PAGES]).toEqual([
      ['SP800-63-4', 'https://pages.nist.gov/800-63-4/sp800-63.html'],
      ['SP800-63A-4', 'https://pages.nist.gov/800-63-4/sp800-63a.html'],
      ['SP800-63B-4', 'https://pages.nist.gov/800-63-4/sp800-63b.html'],
      ['SP800-63C-4', 'https://pages.nist.gov/800-63-4/sp800-63c.html'],
    ]);
  });

  it.each([
    ['SP800-63-4', 17],
    ['SP800-63A-4', 29],
    ['SP800-63B-4', 55],
  ] as const)('are read in one request: %s', async (id, count) => {
    const page = { ...htmlPage(pageOf(id)), lastModified: 'Tue, 26 Aug 2025 13:51:46 GMT' };
    const { requests, result } = read(id, page);
    const text = { sections: [], ...(await result) };
    expect({ ...text, sections: text.sections.length }).toEqual({
      state: 'read',
      sections: count,
      stamp: { lastModified: 'Tue, 26 Aug 2025 13:51:46 GMT', readAt: READ_AT },
    });
    expect(requests).toEqual([{ url: urlOf(id) }]);
  });
});

describe('the chapters that are information only', () => {
  it('are those that say so and those that § 1.2 names, with all that is in them', async () => {
    const page = pageOf('SP800-63B-4');
    // Appendix C says nothing of itself.
    expect(page).toMatch(/<h1 id="abbr"[\s\S]*?<\/h1>\s*<dl>/);
    expect(await informativeIn('SP800-63B-4', page)).toEqual([
      '1',
      '1.1',
      '1.2',
      '6',
      '6.1',
      'references',
      'A',
      'A.1',
      'C',
      'D',
      'E',
    ]);
  });

  it('can be one section of a chapter that isn’t', async () => {
    expect(await informativeIn('SP800-63A-4')).toEqual([
      '1',
      '1.1',
      '1.2',
      '1.3',
      '1.4',
      '2.1.1',
      'A',
      'A.1',
      'B',
      'B~2',
      'C',
      'D',
    ]);
  });

  it('are what a chapter says of itself, before what § 1.2 says', async () => {
    // Its sentence on "Appendix B" is about the second one.
    const page = replaced(
      pageOf('SP800-63A-4'),
      '<p><em>This section is informative.</em></p>\n\n<p>This appendix provides a guide',
      '<p><em>This section is normative.</em></p>\n\n<p>This appendix provides a guide',
    );
    const informative = await informativeIn('SP800-63A-4', page);
    expect(informative).not.toContain('B');
    expect(informative).toContain('B~2');
  });

  it('follow § 1.2 when they say nothing, the references too, to the end of the chapter', async () => {
    const silent = replaced(
      replaced(pageOf('SP800-63B-4'), '<p><em>This section is informative.</em></p>\n', ''),
      '<p><em>This appendix is normative.</em></p>\n',
      '',
    );
    expect(await informativeIn('SP800-63B-4', silent)).toEqual([
      '1',
      '1.1',
      '1.2',
      '6',
      '6.1',
      'references',
      'A',
      'A.1',
      'C',
      'D',
      'E',
    ]);
    const unlisted = replaced(silent, '>Section 6 provides', '>Chapter 6 provides');
    expect(await informativeIn('SP800-63B-4', unlisted)).toEqual([
      '1',
      '1.1',
      '1.2',
      'references',
      'A',
      'A.1',
      'C',
      'D',
      'E',
    ]);
  });
});

describe('the footnotes', () => {
  const placesIn = async (id: Volume, html?: string) =>
    (await sectionsOf(id, html)).flatMap(({ blocks, id: section }) =>
      blocks.flatMap(({ ids = [], kind, text }, i) =>
        ids.some((each) => each.startsWith('fn:'))
          ? [
              [
                section,
                i,
                kind,
                ids.join(),
                blocks[i - 1]?.ids?.join(),
                text.split(' ', 4).join(' '),
              ],
            ]
          : [],
      ),
    );

  it('follow the block with their mark, and are nowhere else', async () => {
    expect(await placesIn('SP800-63B-4')).toEqual([
      ['3.2.1', 1, 'note', 'fn:inval', 'fnref:inval', 'Invalidation can take several'],
      ['3.2.4', 1, 'note', 'fn:ent', 'fnref:ent', 'Federal enterprise systems include'],
      ['3.2.11.2', 2, 'note', 'fn:range', 'fnref:range', 'The limit of 240'],
      ['3.2.11.2', 6, 'note', 'fn:pcode', 'fnref:pcode', 'As used in this'],
      ['3.2.12', 1, 'note', 'fn:random', 'fnref:random', 'Detailed information on generating'],
      ['3.2.13', 1, 'note', 'fn:FIPS', 'fnref:FIPS', 'In this case, the'],
      ['B.2', 3, 'note', 'fn:fed', 'fnref:fed', 'Federal enterprise systems include'],
    ]);
  });

  it('follow an item of a list inside another', async () => {
    expect(await placesIn('SP800-63A-4')).toEqual([
      ['3.13', 4, 'note', 'fn:Note_DFAR', 'fnref:Note_DFAR', 'For the purposes of'],
      ['3.13', 6, 'note', 'fn:Note_DFRR', 'fnref:Note_DFRR', 'For the purposes of'],
    ]);
  });

  it('stay at the end of the chapter when nothing refers to them', async () => {
    const page = replaced(pageOf('SP800-63-4'), 'id="fnref:Practice"', 'id="practice"');
    expect((await placesIn('SP800-63-4', page)).map((place) => place.slice(0, 4))).toEqual([
      ['1.2', 1, 'note', 'fn:xALs'],
      ['3.4', 2, 'note', 'fn:Practice'],
    ]);
    const marks = replaced(pageOf('SP800-63-4'), 'id="fn:Practice"', 'id="fn:practice"');
    expect((await placesIn('SP800-63-4', marks)).map((place) => place.slice(0, 4))).toEqual([
      ['1.2', 1, 'note', 'fn:xALs'],
      ['3.4', 2, 'note', 'fn:practice'],
    ]);
  });
});

describe('an answer', () => {
  it('that the page is the same as before is no text', async () => {
    const lastModified = 'Tue, 26 Aug 2025 13:51:46 GMT';
    const url = urlOf('SP800-63B-4');
    const { io, requests } = fakeHosts({
      [url]: { ...htmlPage(pageOf('SP800-63B-4')), lastModified },
    });
    const have = { lastModified, readAt: '2026-12-01T00:00:00.000Z' };
    expect(await readPublicationPage('SP800-63B-4', url, have, io)).toEqual({ state: 'unchanged' });
    expect(requests).toEqual([{ url, ifModifiedSince: lastModified }]);
  });

  it('that there is no such page is a broken link', async () => {
    expect(await read('SP800-63B-4', { status: 404 }).result).toEqual({
      state: 'unreadable',
      why: 'broken_link',
    });
  });

  const page = pageOf('SP800-63B-4');
  it.each<[string, FakePage]>([
    ['of another volume', htmlPage(pageOf('SP800-63A-4'))],
    ['of the first volume', htmlPage(pageOf('SP800-63-4'))],
    ['of the next revision', htmlPage(replaced(page, '800-63B</title>', '800-63B-5</title>'))],
    ['from another address', { ...htmlPage(page), finalUrl: `${SITE}/` }],
    ['that was cut off', htmlPage(page.slice(0, page.indexOf('</html>')))],
    ['that is empty', htmlPage('')],
    ['that is an error', htmlPage(fixtureText('nist/lists/error-404.html'))],
    ['with another status', { ...htmlPage(''), status: 503 }],
    ['that never came', { fails: unreachable(urlOf('SP800-63B-4')) }],
  ])('%s is no text of SP 800-63B', async (_, answer) => {
    await expect(read('SP800-63B-4', answer).result).rejects.toMatchObject(UNAVAILABLE);
  });

  it('from the same address in another spelling is the page', async () => {
    const answer = { ...htmlPage(page), finalUrl: `${urlOf('SP800-63B-4')}#sec6` };
    expect(await read('SP800-63B-4', answer).result).toMatchObject({ state: 'read' });
  });

  it('is not waited for once the caller has left', async () => {
    const caller = new AbortController();
    const reason = new DOMException('The caller left.', 'AbortError');
    caller.abort(reason);
    await expect(read('SP800-63B-4', undefined, caller.signal).result).rejects.toBe(reason);
  });
});
