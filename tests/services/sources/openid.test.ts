/**
 * @fileoverview The source for OpenID: the text of a specification and what it says of itself, its versions under the names their pages give them, a page that only names its new address, and an answer that isn't the page that was asked for.
 * @module tests/services/sources/openid
 */

import { describe, expect, it } from 'vitest';
import type { DocumentVersion, ParsedDocument } from '../../../src/domain/model.js';
import { extractStatements } from '../../../src/domain/statements.js';
import {
  isAbout,
  readSpecificationPage,
  type SpecificationPage,
  statusOf,
  versionOf,
} from '../../../src/services/sources/openid/page.js';
import { openidAdapter } from '../../../src/services/sources/openid.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../helpers/fake-hosts.js';
import { fixtureText } from '../../helpers/fixtures.js';
import { catalogEntries, entryIn, listedIn } from '../../helpers/listed-entries.js';
import { replaced } from '../../helpers/nist-site.js';
import { documentWords, pageWords } from '../../helpers/page-words.js';

const LIST = 'https://openid.net/developers/specs/';
const SPECS = 'https://openid.net/specs/';
const UNAVAILABLE = { code: -32000, data: { reason: 'source_unavailable' } };
const FINAL = 'Final';
const WITH_ERRATA = 'Final, incorporating errata';
const DRAFT = "Implementer's Draft";

const page = (path: string) => fixtureText(`openid/${path}.html`);
const html = (body: string, more: Partial<FakePage> = {}): FakePage => ({
  body,
  contentType: 'text/html',
  ...more,
});
const list = html(page('specs'));
/** OpenID answers an address that isn't there with a page of its website. */
const missing: FakePage = { ...html(page('error-404')), status: 404 };

const entries = catalogEntries(
  listedIn(await openidAdapter.loadList('openid', undefined, fakeHosts({ [LIST]: list }).io)),
);
const CORE = entryIn(entries, 'openid-connect-core-1_0');
const IDA = entryIn(entries, 'openid-connect-4-identity-assurance-1_0');
const FAPI = entryIn(entries, 'fapi-security-profile-2_0');
const CAEP = entryIn(entries, 'openid-caep-specification-1_0');
const AUTH = entryIn(entries, 'openid-authentication-1_1');
const LOGOUT = entryIn(entries, 'openid-connect-backchannel-1_0');
const RENAMED = entryIn(entries, 'fapi-grant-management');
type Entry = typeof CORE;

/** Reads an entry from `answer`, which stands at the address of its text. */
function reading(entry: Entry, answer: FakePage, signal?: AbortSignal) {
  const { io, requests } = fakeHosts({ [entry.textUrl ?? '']: answer }, signal);
  return { requests, result: openidAdapter.read?.({ entry }, io) };
}
async function documentOf(entry: Entry, body: string): Promise<ParsedDocument> {
  const answer = await reading(entry, html(body)).result;
  if (answer?.state !== 'read') throw new Error(`The text is ${answer?.state}.`);
  return answer.document;
}

describe('the list', () => {
  it('is one, read once a day, and there is no other', async () => {
    expect(openidAdapter.lists).toEqual([{ id: 'openid', bodies: ['openid'], refreshHours: 24 }]);
    const { io, requests } = fakeHosts({});
    await expect(openidAdapter.loadList('oidc', undefined, io)).rejects.toThrow('no list "oidc"');
    expect(requests).toEqual([]);
  });
});

describe('the text of a specification', () => {
  it('comes with what its page says of itself', async () => {
    const validators = {
      etag: '"6ad04-60c9a2f5720c0-gzip"',
      lastModified: 'Sat, 16 Dec 2023 05:56:59 GMT',
    };
    const { requests, result } = reading(CORE, html(page('core'), validators));
    const answer = await result;
    if (answer?.state !== 'read') throw new Error(`The text is ${answer?.state}.`);
    const { legal, sections, ...rest } = answer.document;
    expect(rest).toEqual({
      entryId: 'openid-connect-core-1_0',
      version: 'errata2',
      isLatest: true,
      partial: false,
      stamp: { ...validators, readAt: READ_AT },
      statusText: 'Final, incorporating errata, 2023-12-15',
      copyright: 'Copyright (c) 2023 The OpenID Foundation.',
      convention: {
        quote:
          'The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in RFC 2119 [RFC2119].',
        url: `${SPECS}openid-connect-core-1_0.html#rnc`,
        caseRule: 'upper',
      },
    });
    expect(sections).toHaveLength(18);
    // The Notices section, whole.
    expect(legal?.split('\n\n').map((text) => text.split(' ', 5).join(' '))).toEqual([
      'Copyright (c) 2023 The OpenID',
      'The OpenID Foundation (OIDF) grants',
      'The technology described in this',
    ]);
    expect(legal).toMatch(/required to practice this specification\.$/);
    expect(requests).toEqual([{ url: `${SPECS}openid-connect-core-1_0.html` }]);
  });

  it('keeps to its lowercase keywords in the style of ISO, and not to other words', async () => {
    const document = await documentOf(FAPI, page('fapi-security-profile-2_0-final'));
    expect(document).toMatchObject({
      version: 'final',
      statusText: 'Final, 2025-02-22',
      copyright: 'Copyright (c) 2025 The OpenID Foundation.',
      convention: {
        quote:
          'The keywords "shall", "shall not", "should", "should not", "may", and "can" in this document are to be interpreted as described in ISO Directive Part 2 [ISODIR2]. These keywords are not used as dictionary terms such that any occurrence of them shall be interpreted as keywords and are not to be interpreted with their natural language meanings.',
        url: `${SPECS}fapi-security-profile-2_0-final.html#section-note.3`,
        caseRule: 'any',
      },
    });
    const { statements } = extractStatements(document);
    const last = statements.findLast(({ sectionId }) => sectionId === '5.3.2.1');
    const rule = statements.find(({ text }) => text.startsWith('should restrict'));
    expect(last).toBeDefined();
    // "to the minimum required" is prose.
    expect(rule).toMatchObject({ keywords: ['should'], strength: 'should', sectionId: '5.3.2.1' });
  });

  it('has every word of a page in the newer markup, in order', async () => {
    const body = page('fapi-security-profile-2_0-final');
    const { sections } = await documentOf(FAPI, body);
    const words = documentWords(sections);
    expect(words).toEqual(
      pageWords(body, [
        // The running header, the way back to the contents, the marks after paragraphs, and the title.
        /<table class="ears">[\s\S]*?<\/table>/g,
        /<a href="#" onclick[\s\S]*?<\/a>/g,
        /<a [^>]*class="pilcrow">¶<\/a>/g,
        /<h1[\s\S]*?<\/h1>/g,
        /(?<=class="section-number selfRef">)Appendix/g,
      ]),
    );
    expect(words.length).toBeGreaterThan(700);
  });

  it('is read from the oldest markup, whose page gives a month', async () => {
    expect(await documentOf(AUTH, page('openid-authentication-1_1'))).toMatchObject({
      version: '2006-05',
      statusText: 'Obsolete, 2006-05',
    });
  });

  it('is a draft by the number in the title of its window', async () => {
    expect(await documentOf(CAEP, page('openid-caep-specification-1_0'))).toMatchObject({
      version: '02',
      statusText: "Implementer's Draft, 2021-08-09",
      copyright: 'Copyright (c) 2021 The OpenID Foundation.',
    });
  });

  it('is asked for with the validators of the stored copy', async () => {
    const have = { etag: '"6ad04"', readAt: '2026-12-01T00:00:00.000Z' };
    const url = CORE.textUrl ?? '';
    const { io, requests } = fakeHosts({ [url]: html(page('core'), { etag: '"6ad04"' }) });
    expect(await openidAdapter.read?.({ entry: CORE, have }, io)).toEqual({ state: 'unchanged' });
    expect(requests).toEqual([{ url, ifNoneMatch: '"6ad04"' }]);
  });
});

describe('an answer that is not the text', () => {
  it('has a reason when the page is not there, or only names another', async () => {
    expect(await reading(CORE, missing).result).toEqual({
      state: 'unreadable',
      why: 'broken_link',
    });
    expect(await reading(RENAMED, html(page('fapi-grant-management'))).result).toEqual({
      state: 'unreadable',
      why: 'no_text',
    });
  });

  it.each([
    ['a page of the website', html(page('error-404'))],
    ['empty', html('')],
    ['cut off', html(page('core').slice(0, -20))],
    ['another specification', html(page('openid-authentication-1_1'))],
    ['another address', html(page('core'), { finalUrl: 'https://openid.net/developers/specs/' })],
    ['an error of the host', { status: 503 }],
    ['none', { fails: unreachable(SPECS) }],
  ])('is an error when it is %s', async (_, answer) => {
    await expect(reading(CORE, answer).result).rejects.toMatchObject(UNAVAILABLE);
    const { io } = fakeHosts({ [CORE.textUrl ?? '']: answer });
    await expect(openidAdapter.detail?.({ entry: CORE }, io)).rejects.toMatchObject(UNAVAILABLE);
  });

  it('takes the same address in another spelling', async () => {
    const answer = html(page('core'), {
      finalUrl: 'https://openid.net/specs/openid-connect-core-1_0.html#toc',
    });
    expect(await reading(CORE, answer).result).toMatchObject({ state: 'read' });
  });

  it("passes on the caller's own cancellation", async () => {
    const reason = new Error('The caller has gone.');
    const { result } = reading(CORE, html(page('core')), AbortSignal.abort(reason));
    await expect(result).rejects.toBe(reason);
  });
});

describe('the details of an entry', () => {
  const detailOf = (entry: Entry, answer: FakePage) => {
    const { io } = fakeHosts({ [entry.textUrl ?? '']: answer });
    return openidAdapter.detail?.({ entry }, io);
  };

  it('are its date, with the title that the list gives', async () => {
    const { currency, ...listed } = CORE;
    expect(await detailOf(CORE, html(page('core')))).toEqual({
      ...listed,
      status: currency.status,
      published: '2023-12-15',
    });
  });

  it('are the title too when the list only cites it', async () => {
    const entry = entryIn(entries, 'openid-sse-framework-1_0');
    expect(entry.title).toBe('openid-sse-framework-1_0');
    expect(await detailOf(entry, html(page('versions/sse-framework-id1')))).toMatchObject({
      title: 'OpenID Shared Signals and Events Framework Specification 1.0 - draft 01',
      published: '2021-06-08',
    });
  });

  it('are the new name of a specification that has one', async () => {
    const detail = await detailOf(RENAMED, html(page('fapi-grant-management')));
    expect(detail).toMatchObject({
      id: 'fapi-grant-management',
      status: DRAFT,
      supersededBy: ['oauth-v2-grant-management'],
    });
    expect(detail).not.toHaveProperty('published');
    // The new name is on the list.
    expect(entries.has('oauth-v2-grant-management')).toBe(true);
  });

  it('are none for a page that is not there, or for an id that is not on the list', async () => {
    expect(await detailOf(CORE, missing)).toBeUndefined();
    const { io, requests } = fakeHosts({});
    expect(await openidAdapter.detail?.({ id: 'openid-connect-core-3_0' }, io)).toBeUndefined();
    expect(requests).toEqual([]);
  });
});

describe('the versions of a specification', () => {
  const at = (id: string, end: string) => `${SPECS}${id}${end}.html`;
  const versionsOf = async (entry: Entry, pages: Record<string, FakePage>) => {
    const { io, requests } = fakeHosts({ [LIST]: list, ...pages });
    const versions = (await openidAdapter.versions?.(entry, io)) ?? [];
    return { requests: requests.map(({ url }) => url), versions };
  };
  const row = ({ isLatest, published, status, version }: DocumentVersion) => [
    version,
    published,
    status,
    isLatest,
  ];
  const assurance = (name: string) => html(page(`versions/ida-${name}`));
  const idaPages = {
    [at(IDA.id, '-errata1')]: assurance('errata1'),
    [at(IDA.id, '-final')]: assurance('final'),
    // The host has the same bytes at both.
    [at(IDA.id, '')]: assurance('errata1'),
    [at(IDA.id, '-ID4')]: assurance('id4'),
    [at(IDA.id, '-ID3')]: assurance('id3'),
    [at(IDA.id, '-ID2')]: assurance('id2'),
    [at(IDA.id, '-ID1')]: assurance('id1'),
  };

  it('are the errata set in force, the final text, and every draft that was approved', async () => {
    const { requests, versions } = await versionsOf(IDA, idaPages);
    expect(versions.map(row)).toEqual([
      ['errata1', '2026-07-01', WITH_ERRATA, true],
      ['final', '2024-10-01', FINAL, false],
      ['id4', '2022-08-19', DRAFT, false],
      ['id3', '2021-09-06', DRAFT, false],
      ['id2', '2020-05-05', DRAFT, false],
      ['id1', '2019-10-15', DRAFT, false],
    ]);
    expect(versions[2]).toEqual({
      version: 'id4',
      published: '2022-08-19',
      status: DRAFT,
      isLatest: false,
      url: at(IDA.id, '-ID4'),
      textUrl: at(IDA.id, '-ID4'),
    });
    // The list has the first four. The addresses of the others follow from them.
    expect(requests).toEqual([
      LIST,
      ...['-errata1', '-final', '', '-ID4', '-ID3', '-ID2', '-ID1'].map((end) => at(IDA.id, end)),
    ]);
  });

  it('leave out a page that is not there', async () => {
    const { versions } = await versionsOf(IDA, { ...idaPages, [at(IDA.id, '-ID2')]: missing });
    expect(versions.map(({ version }) => version)).toEqual([
      'errata1',
      'final',
      'id4',
      'id3',
      'id1',
    ]);
  });

  it('fail when the host does, so that a version never looks withdrawn', async () => {
    const pages = { ...idaPages, [at(IDA.id, '-ID2')]: { status: 503 } };
    await expect(versionsOf(IDA, pages)).rejects.toMatchObject(UNAVAILABLE);
  });

  it('are the texts before each errata set, which the list does not name', async () => {
    const { requests, versions } = await versionsOf(CORE, {
      [at(CORE.id, '')]: html(page('core')),
      [at(CORE.id, '-errata1')]: html(page('versions/core-errata1')),
      [at(CORE.id, '-final')]: html(page('versions/core-final')),
    });
    expect(versions.map(row)).toEqual([
      ['errata2', '2023-12-15', WITH_ERRATA, true],
      ['errata1', '2014-11-08', WITH_ERRATA, false],
      ['final', '2014-02-25', FINAL, false],
    ]);
    expect(requests).toHaveLength(4);
  });

  it('have the number that the page says, where the list says another', async () => {
    expect(page('specs')).toContain('>OpenID Connect Back-Channel Logout 1.0 Second Errata</a>');
    const { requests, versions } = await versionsOf(LOGOUT, {
      [at(LOGOUT.id, '')]: html(page('versions/backchannel')),
      [at(LOGOUT.id, '-final')]: html(page('versions/backchannel-final')),
    });
    expect(versions.map(row)).toEqual([
      ['errata1', '2023-12-15', WITH_ERRATA, true],
      ['final', '2022-09-12', FINAL, false],
    ]);
    expect(requests).toEqual([LIST, at(LOGOUT.id, ''), at(LOGOUT.id, '-final')]);
  });

  it('are one when two pages have the same text', async () => {
    // The page without a suffix is listed as a draft, and has been the final text since that was approved.
    const SSF = entryIn(entries, 'openid-sharedsignals-framework-1_0');
    const same = html(page('versions/ssf-final'));
    const pages = { [at(SSF.id, '-final')]: same, [at(SSF.id, '')]: same };
    const { requests, versions } = await versionsOf(SSF, pages);
    expect(versions.map(row)).toEqual([['final', '2025-08-29', FINAL, true]]);
    expect(requests).toEqual([LIST, at(SSF.id, '-final'), at(SSF.id, '')]);
  });

  it('are both the latest when the newest draft is the approved one too', async () => {
    // The host has the same bytes at both.
    const same = page('openid-caep-specification-1_0');
    const pages = { [at(CAEP.id, '')]: html(same), [at(CAEP.id, '-ID1')]: html(same) };
    const { requests, versions } = await versionsOf(CAEP, pages);
    expect(versions.map(row)).toEqual([
      ['02', '2021-08-09', DRAFT, true],
      ['id1', '2021-08-09', DRAFT, true],
    ]);
    expect(requests).toEqual([LIST, at(CAEP.id, ''), at(CAEP.id, '-ID1')]);
    // Without a day they may be two texts.
    const undated = html(replaced(same, 'August 09, 2021', 'August 2021'));
    const months = { [at(CAEP.id, '')]: undated, [at(CAEP.id, '-ID1')]: undated };
    expect((await versionsOf(CAEP, months)).versions.map(row)).toEqual([
      ['02', '2021-08', DRAFT, true],
      ['id1', '2021-08', DRAFT, false],
    ]);
  });

  it('are one when two pages have the same name', async () => {
    const link = `<a href="${at(CORE.id, '-errata2')}">OpenID Connect Core</a>`;
    const { versions } = await versionsOf(CORE, {
      [LIST]: html(replaced(page('specs'), '<h2', `${link}<h2`)),
      [at(CORE.id, '')]: html(page('core')),
      // Printed again on another day.
      [at(CORE.id, '-errata2')]: html(replaced(page('core'), 'December 15, 2023', 'May 1, 2024')),
      [at(CORE.id, '-errata1')]: missing,
      [at(CORE.id, '-final')]: missing,
    });
    expect(versions.map(row)).toEqual([['errata2', '2023-12-15', WITH_ERRATA, true]]);
  });

  describe('read one by one', () => {
    const version = (name: string, end: string): DocumentVersion => ({
      version: name,
      status: name.startsWith('id') ? DRAFT : FINAL,
      isLatest: false,
      url: at(IDA.id, end),
      textUrl: at(IDA.id, end),
    });
    const readVersion = (named: DocumentVersion, answer: FakePage) => {
      const { io } = fakeHosts({ [named.textUrl ?? '']: answer });
      return openidAdapter.read?.({ entry: IDA, version: named }, io);
    };

    it('say which they are', async () => {
      expect(await readVersion(version('id4', '-ID4'), assurance('id4'))).toMatchObject({
        state: 'read',
        document: {
          version: 'id4',
          isLatest: false,
          statusText: "Implementer's Draft, 2022-08-19",
          copyright: 'Copyright (c) 2022 The OpenID Foundation.',
        },
      });
      expect(await readVersion(version('final', '-final'), assurance('final'))).toMatchObject({
        document: { version: 'final', isLatest: false, statusText: 'Final, 2024-10-01' },
      });
    });

    it('are none when the page is not there or the version has no page', async () => {
      const gone = { state: 'no_such_version' };
      expect(await readVersion(version('id9', '-ID9'), missing)).toEqual(gone);
      const { textUrl: _, ...unprinted } = version('id9', '-ID9');
      const { io, requests } = fakeHosts({});
      expect(await openidAdapter.read?.({ entry: IDA, version: unprinted }, io)).toEqual(gone);
      expect(requests).toEqual([]);
    });

    it('fail when the page holds another version', async () => {
      const answer = readVersion(version('final', '-final'), assurance('errata1'));
      await expect(answer).rejects.toMatchObject(UNAVAILABLE);
    });
  });
});

describe('what a page is a version of', () => {
  const titled = (windowTitle: string, published?: string): SpecificationPage => ({
    sections: [],
    title: windowTitle,
    windowTitle,
    ...(published !== undefined && { published }),
  });

  /** Titles of windows at openid.net, December 2026. */
  it.each([
    ['Final: OpenID Connect Core 1.0 incorporating errata set 2', 'final', FINAL, 'errata2'],
    ['OpenID Connect for Identity Assurance 1.0', 'id4', DRAFT, 'id4'],
    ['OpenID Connect Native SSO for Mobile Apps 1.0 - draft 07', 'id2', DRAFT, 'id2'],
    ['OpenID Connect Native SSO for Mobile Apps 1.0 - draft 07', undefined, DRAFT, '07'],
    ['Self-Issued OpenID Provider v2 - draft 13', undefined, DRAFT, '13'],
    ['Authorization API 1.0 – draft 01', '01', DRAFT, '01'],
    ['OpenID Federation 1.0', undefined, FINAL, 'final'],
    ['Final: OpenID Connect Core 1.0', undefined, DRAFT, 'final'],
    ['Draft: OpenID Example 1.0 - draft 3', undefined, DRAFT, '03'],
    ['OpenID Example 1.0, Implementer’s Draft 2', undefined, DRAFT, 'id2'],
    ['OpenID Example 1.0', undefined, DRAFT, '2017-05'],
  ])('is in its title first: %s, %s, %s', (title, suffix, status, version) => {
    expect(versionOf(titled(title, '2017-05'), suffix, status)).toBe(version);
  });

  it('has no date but the one on its title page', () => {
    const undated = replaced(page('openid-authentication-1_1'), 'May 2006', '&nbsp;');
    const body = replaced(undated, 'HTTP method: POST', 'May 2005');
    const url = `${SPECS}openid-authentication-1_1.html`;
    expect(readSpecificationPage(body, url)).not.toHaveProperty('published');
  });

  it('is a word of its own without a date', () => {
    expect(versionOf(titled('OpenID Example 1.0'), undefined, DRAFT)).toBe('undated');
  });

  it('gives its status, unless the specification is obsolete', () => {
    expect(statusOf('errata1', FINAL)).toBe(WITH_ERRATA);
    expect(statusOf('final', DRAFT)).toBe(FINAL);
    expect(statusOf('id2', DRAFT)).toBe(DRAFT);
    expect(statusOf('final', 'Obsolete')).toBe('Obsolete');
  });

  it('is the one with a telling word of its name', () => {
    const about = (window: string, { id, title }: Entry) => isAbout(titled(window), { id, title });
    // The list calls it "OpenID Connect Core".
    expect(about('Final: OpenID Connect Core 1.0', CORE)).toBe(true);
    expect(about('Final: OpenID Connect Discovery 1.0', CORE)).toBe(false);
    // Every word they share is in most of the names.
    expect(about('OpenID Connect 1.0', CORE)).toBe(false);
    expect(about('FAPI 2.0 Attacker Model', FAPI)).toBe(false);
    expect(
      about(
        'Final: Initiating User Registration via OpenID Connect 1.0',
        entryIn(entries, 'openid-connect-prompt-create-1_0'),
      ),
    ).toBe(true);
  });

  it('leads to a new name only by the address of a specification', () => {
    const renamed = page('fapi-grant-management');
    const url = `${SPECS}fapi-grant-management.html`;
    expect(readSpecificationPage(renamed, url)).toEqual({ newId: 'oauth-v2-grant-management' });
    const elsewhere = replaced(
      renamed,
      `URL=${SPECS}oauth-v2-grant-management.html`,
      'URL=https://openid.net/',
    );
    expect(() => readSpecificationPage(elsewhere, url)).toThrow(`The page at ${url} is not a`);
  });
});
