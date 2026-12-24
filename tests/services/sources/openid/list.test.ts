/**
 * @fileoverview OpenID's list of specifications: which pages are versions of one specification, which of them has the text in force, what its headings say of a page's standing, and a list that can't be trusted.
 * @module tests/services/sources/openid/list
 */

import { describe, expect, it } from 'vitest';
import {
  loadOpenIdList,
  pageAt,
  readPagesOf,
} from '../../../../src/services/sources/openid/list.js';
import { type FakePage, fakeHosts, READ_AT } from '../../../helpers/fake-hosts.js';
import { fixtureText } from '../../../helpers/fixtures.js';
import { catalogEntries, listedIn } from '../../../helpers/listed-entries.js';
import { replaced } from '../../../helpers/nist-site.js';

const LIST = 'https://openid.net/developers/specs/';
const SPECS = 'https://openid.net/specs/';
const page = fixtureText('openid/specs.html');
const UNAVAILABLE = { code: -32000, data: { reason: 'source_unavailable', url: LIST } };

const host = (body: string, more: Partial<FakePage> = {}) =>
  fakeHosts({ [LIST]: { body, contentType: 'text/html; charset=UTF-8', ...more } });
const entriesOf = async (body = page) => listedIn(await loadOpenIdList(undefined, host(body).io));
const entryOf = async (id: string, body = page) =>
  (await entriesOf(body)).find((entry) => entry.id === id);

/** The list without some of its links. */
const without = (files: readonly string[], body = page) =>
  files.reduce((text, file) => replaced(text, `/specs/${file}.html`, '/'), body);

/** One more link at the top of a part of the list. */
function linkUnder(heading: string, link: string, body = page): string {
  const at = body.indexOf('<ul', body.indexOf(`>${heading}`));
  if (at === -1) throw new Error(`The list has nothing under "${heading}".`);
  return `${body.slice(0, at)}${link}${body.slice(at)}`;
}

const F = 'Final';
const E = 'Final, incorporating errata';
const D = "Implementer's Draft";
const O = 'Obsolete';

describe("OpenID's list", () => {
  it('has an entry for each specification, with the page that holds its text', async () => {
    const rows = (await entriesOf()).map(({ id, status, textUrl = '', title, url }) => [
      id,
      textUrl === url && textUrl.replace(`${SPECS}${id}`, '').replace('.html', ''),
      status,
      title,
    ]);
    const heart = 'Health Relationship Trust Profile for';
    const fhir = `${heart} Fast Healthcare Interoperability Resources (FHIR)`;
    const igov = 'International Government Assurance Profile (iGov) for';
    const fapi1 = 'Financial-grade API Security Profile (FAPI) 1.0 – Part';
    expect(rows).toEqual([
      ['openid-federation-1_1', '', F, 'OpenID Federation 1.1'],
      ['openid-federation-connect-1_1', '', F, 'OpenID Federation for OpenID Connect 1.1'],
      [
        ...['openid-connect-rp-metadata-choices-1_0', '-final', F],
        'OpenID Connect Relying Party Metadata Choices 1.0',
      ],
      // Both of its pages are listed as final.
      ['openid-federation-1_0', '', F, 'OpenID Federation 1.0'],
      ['openid-connect-core-1_0', '', E, 'OpenID Connect Core'],
      ['openid-connect-discovery-1_0', '', E, 'OpenID Connect Discovery'],
      ['openid-connect-registration-1_0', '', E, 'OpenID Connect Dynamic Client Registration'],
      ['oauth-v2-multiple-response-types-1_0', '', F, 'OAuth 2.0 Multiple Response Types'],
      ['oauth-v2-form-post-response-mode-1_0', '', F, 'OAuth 2.0 Form Post Response Mode'],
      ['openid-connect-migration-1_0', '', F, 'OpenID 2.0 to OpenID Connect Migration 1.0'],
      ['openid-connect-rpinitiated-1_0', '', F, 'OpenID Connect RP-Initiated Logout'],
      ['openid-connect-session-1_0', '', F, 'OpenID Connect Session Management'],
      ['openid-connect-frontchannel-1_0', '', F, 'OpenID Connect Front-Channel Logout'],
      ['openid-connect-backchannel-1_0', '', E, 'OpenID Connect Back-Channel Logout'],
      [
        ...['openid-connect-unmet-authentication-requirements-1_0', '', F],
        'OpenID Connect Core Error Code unmet_authentication_requirements',
      ],
      [
        ...['openid-connect-prompt-create-1_0', '', F],
        'Initiating User Registration via OpenID Connect',
      ],
      ['authorization-api-1_0', '', F, 'Authorization API 1.0'],
      [
        ...['openid-4-verifiable-credential-issuance-1_0', '', F],
        'OpenID for Verifiable Credential Issuance',
      ],
      [
        ...['openid-4-verifiable-presentations-1_0', '', F],
        'OpenID for Verifiable Presentations 1.0',
      ],
      [
        ...['openid4vc-high-assurance-interoperability-profile-1_0', '-final', F],
        'OpenID4VC High Assurance Interoperability Profile (HAIP)',
      ],
      ['openid-connect-eap-acr-values-1_0', '', F, 'EAP ACR Values'],
      [
        ...['openid-ida-verified-claims-1_0', '-errata1', E],
        'OpenID Identity Assurance Schema Definition 1.0',
      ],
      [
        ...['openid-connect-4-ida-claims-1_0', '-final', F],
        'OpenID Connect for Identity Assurance Claims Registration 1.0',
      ],
      // The page without a suffix is listed as a draft.
      [
        ...['openid-connect-4-identity-assurance-1_0', '-errata1', E],
        'OpenID Connect for Identity Assurance 1.0',
      ],
      ['fapi-message-signing-2_0', '-final', F, 'FAPI 2.0 Message Signing'],
      ['fapi-security-profile-2_0', '-final', F, 'FAPI 2.0 Security Profile'],
      ['fapi-attacker-model-2_0', '-final', F, 'FAPI 2.0 Attacker Model'],
      ['openid-financial-api-part-1-1_0', '', F, `${fapi1} 1: Baseline`],
      ['openid-financial-api-part-2-1_0', '', F, `${fapi1} 2: Advanced`],
      [...['oauth-v2-jarm', '', E], 'JWT Secured Authorization Response Mode for OAuth 2.0 (JARM)'],
      [
        ...['openid-client-initiated-backchannel-authentication-core-1_0', '', F],
        'OpenID Connect Client Initiated Backchannel Authentication Flow – Core',
      ],
      [
        ...['openid-connect-modrna-client-initiated-backchannel-authentication-1_0', '', F],
        'OpenID Connect Backchannel Authentication',
      ],
      [
        ...['openid-sharedsignals-framework-1_0', '-final', F],
        'OpenID Shared Signals and Events Framework Specification 1.0',
      ],
      ['openid-caep-1_0', '-final', F, 'OpenID Continuous Access Evaluation Profile 1.0'],
      // The descriptions of two final specifications cite these drafts.
      [
        ...['openid-caep-specification-1_0', '', D],
        'OpenID Continuous Access Evaluation Profile 1.0',
      ],
      ['openid-risc-1_0', '-final', F, 'OpenID RISC Profile Specification 1.0'],
      ['openid-risc-profile-specification-1_0', '', D, 'OpenID RISC Profile Specification 1.0'],
      // Its first link is to the "Second Implementer’s Draft".
      ['openid-connect-native-sso-1_0', '', D, 'OpenID Connect Native SSO for Mobile Apps'],
      ['openid-connect-self-issued-v2-1_0', '', D, 'Self-Issued OpenID Provider V2'],
      ['openid-connect-token-bound-authentication-1_0', '', D, 'Token Bound Authentication'],
      [
        ...['openid-financial-api-ciba', '', D],
        'Financial-grade API: Client Initiated Backchannel Authentication Profile',
      ],
      // The second is the first under its new name, and its link says only "Implementer’s Draft".
      ['fapi-grant-management', '', D, 'Grant Management for OAuth 2.0'],
      ['oauth-v2-grant-management', '-ID1', D, 'Grant Management for OAuth 2.0'],
      // "-03" is listed as well.
      ['fastfed-core-1_0', '-ID1', D, 'FastFed Core 1.0'],
      ['fastfed-saml-1_0', '-ID1', D, 'FastFed 1.0 SAML Profile'],
      ['fastfed-scim-1_0', '-ID1', D, 'FastFed 1.0 SCIM Profile'],
      ['openid-heart-oauth2-1_0', '', D, `${heart} OAuth 2.0`],
      ['openid-heart-fhir-oauth2-1_0', '', D, `${fhir} OAuth 2.0 Scopes`],
      ['openid-heart-uma2-1_0', '', D, `${heart} User-Managed Access 2.0`],
      ['openid-heart-fhir-uma2-1_0', '', D, `${fhir} UMA 2 Resources`],
      ['openid-igov-oauth2-1_0', '', D, `${igov} OAuth 2.0`],
      ['openid-igov-openid-connect-1_0', '', D, `${igov} OpenID Connect 1.0`],
      [
        ...['openid-connect-modrna-authentication-1_0', '', D],
        'OpenID Connect MODRNA Authentication Profile',
      ],
      ['openid-connect-account-porting-1_0', '', D, 'OpenID Connect Account Porting'],
      [
        ...['openid-connect-user-questioning-api-1_0', '', D],
        'OpenID Connect User Questioning API',
      ],
      // Only a description cites it, by a link to one of its references.
      ['openid-sse-framework-1_0', '-ID1', D, 'openid-sse-framework-1_0'],
      ['openid-caep-interoperability-profile-1_0', '-ID1', D, 'CAEP Interoperability Profile'],
      ['openid-authentication-1_1', '', O, 'OpenID Authentication 1.1'],
      ['openid-authentication-2_0', '', O, 'OpenID Authentication 2.0'],
      ['openid-attribute-exchange-1_0', '', O, 'OpenID Attribute Exchange 1.0'],
      [
        ...['openid-provider-authentication-policy-extension-1_0', '', O],
        'OpenID Provider Authentication Policy Extension 1.0',
      ],
      [
        ...['openid-simple-registration-extension-1_0', '', O],
        'OpenID Simple Registration Extension 1.0',
      ],
      [
        ...['openid-simple-registration-extension-1_1', '-01', O],
        'OpenID Simple Registration Extension 1.1 – Draft 1',
      ],
    ]);
  });

  it('gives an entry what the page says and no date, which it does not', async () => {
    expect(await entryOf('fapi-security-profile-2_0')).toEqual({
      id: 'fapi-security-profile-2_0',
      body: 'openid',
      aliases: ['FAPI 2.0'],
      title: 'FAPI 2.0 Security Profile',
      series: 'fapi-security-profile',
      seriesDefault: true,
      status: F,
      url: `${SPECS}fapi-security-profile-2_0-final.html`,
      textUrl: `${SPECS}fapi-security-profile-2_0-final.html`,
      indexable: true,
      version: '2.0',
    });
    // Its name has no number.
    const jarm = await entryOf('oauth-v2-jarm');
    expect(jarm?.series).toBe('oauth-v2-jarm');
    expect(jarm).not.toHaveProperty('version');
  });

  it('has the short names that people use', async () => {
    const names = (await entriesOf()).flatMap(({ aliases, id }) =>
      aliases.length > 0 ? [[id, ...aliases]] : [],
    );
    expect(names).toEqual([
      ['authorization-api-1_0', 'AuthZEN'],
      ['openid-4-verifiable-credential-issuance-1_0', 'OpenID4VCI', 'OID4VCI'],
      ['openid-4-verifiable-presentations-1_0', 'OpenID4VP', 'OID4VP'],
      ['fapi-security-profile-2_0', 'FAPI 2.0'],
      ['openid-financial-api-part-1-1_0', 'FAPI 1.0 Baseline'],
      ['openid-financial-api-part-2-1_0', 'FAPI 1.0 Advanced'],
      ['openid-client-initiated-backchannel-authentication-core-1_0', 'CIBA'],
      ['openid-sharedsignals-framework-1_0', 'Shared Signals Framework', 'SSF'],
      ['openid-caep-1_0', 'CAEP'],
      ['openid-connect-self-issued-v2-1_0', 'SIOPv2'],
    ]);
  });

  it('says which entries are current, which are drafts, and which are searched', async () => {
    const listed = await entriesOf();
    const count = new Map<string, number>();
    for (const { currency, indexable } of catalogEntries(listed).values()) {
      const row = [currency.status, currency.isCurrent, currency.isDraft, indexable].join();
      count.set(row, (count.get(row) ?? 0) + 1);
    }
    expect(Object.fromEntries(count)).toEqual({
      [`${F},true,false,true`]: 28,
      [`${E},true,false,true`]: 7,
      [`${D},true,true,true`]: 22,
      [`${O},false,false,false`]: 6,
    });
  });
});

describe('the numbers of one specification', () => {
  const standing = async (series: string, body = page) =>
    (await entriesOf(body))
      .filter((entry) => entry.series === series)
      .map(({ id, newerInSeries, seriesDefault }) => [id, seriesDefault, newerInSeries]);

  it('are in one series, whose highest is what its name means', async () => {
    const both = await standing('openid-federation');
    expect(both).toEqual([
      ['openid-federation-1_1', true, undefined],
      ['openid-federation-1_0', undefined, ['openid-federation-1_1']],
    ]);
    expect(await standing('openid-authentication')).toEqual([
      ['openid-authentication-1_1', undefined, ['openid-authentication-2_0']],
      ['openid-authentication-2_0', true, undefined],
    ]);
    expect((await entriesOf()).filter(({ seriesDefault }) => seriesDefault)).toHaveLength(60);
  });

  it('are compared as numbers', async () => {
    const body = page
      .replaceAll('openid-federation-1_1.', 'openid-federation-1_10.')
      .replaceAll('openid-federation-1_0', 'openid-federation-1_9');
    expect(await standing('openid-federation', body)).toEqual([
      ['openid-federation-1_10', true, undefined],
      ['openid-federation-1_9', undefined, ['openid-federation-1_10']],
    ]);
  });

  it('have a finished one as their default beside a later draft', async () => {
    const link = `<a href="${SPECS}openid-federation-1_2.html">OpenID Federation 1.2</a>`;
    const listed = await standing('openid-federation', linkUnder(`${D}s`, link));
    expect(listed).toEqual([
      ['openid-federation-1_1', true, ['openid-federation-1_2']],
      [...['openid-federation-1_0', undefined], ['openid-federation-1_2', 'openid-federation-1_1']],
      ['openid-federation-1_2', undefined, undefined],
    ]);
  });

  it('have a draft as their default before an obsolete one', async () => {
    const link = `<a href="${SPECS}openid-attribute-exchange-0_9.html">Attribute Exchange 0.9</a>`;
    const listed = await standing('openid-attribute-exchange', linkUnder(`${D}s`, link));
    expect(listed).toEqual([
      ['openid-attribute-exchange-0_9', true, ['openid-attribute-exchange-1_0']],
      ['openid-attribute-exchange-1_0', undefined, undefined],
    ]);
  });
});

describe('the pages of one specification', () => {
  const pagesOf = async (id: string, body = page) =>
    (await readPagesOf(id, host(body).io)).map(({ status, suffix, url }) => [
      url.replace(SPECS, '').replace('.html', ''),
      suffix,
      status,
    ]);
  const IDA = 'openid-connect-4-identity-assurance-1_0';

  it('have the text in force first', async () => {
    expect(await pagesOf(IDA)).toEqual([
      [`${IDA}-errata1`, 'errata1', E],
      [`${IDA}-final`, 'final', F],
      [IDA, undefined, D],
      [`${IDA}-ID4`, 'id4', D],
    ]);
    expect(await pagesOf('openid-federation-1_0')).toEqual([
      ['openid-federation-1_0', undefined, F],
      ['openid-federation-1_0-final', 'final', F],
    ]);
    expect(await pagesOf('fastfed-core-1_0')).toEqual([
      ['fastfed-core-1_0-ID1', 'id1', D],
      ['fastfed-core-1_0-03', '03', D],
    ]);
  });

  it('go by the number of a set or a draft', async () => {
    const more = ['errata2', 'errata10', 'ID12', '05', '04']
      .map((end) => `<a href="${SPECS}${IDA}-${end}.html">Identity Assurance</a>`)
      .join('');
    const files = (await pagesOf(IDA, linkUnder(`${D}s`, more))).map(([file]) => file);
    expect(files).toEqual([
      ...[`${IDA}-errata10`, `${IDA}-errata2`, `${IDA}-errata1`, `${IDA}-final`, IDA],
      ...[`${IDA}-ID12`, `${IDA}-ID4`, `${IDA}-05`, `${IDA}-04`],
    ]);
  });

  it('take the first of errata, final, and draft when several headings have them', async () => {
    const CORE = 'openid-connect-core-1_0';
    // It is listed as final and as corrected, and the description of a draft links it.
    expect(page.split(`/specs/${CORE}.html"`)).toHaveLength(5);
    expect(await pagesOf(CORE)).toEqual([[CORE, undefined, E]]);
    const body = replaced(page, '>Errata Corrections', '>Recent changes');
    await expect(pagesOf(CORE, body)).rejects.toMatchObject(UNAVAILABLE);
  });

  it('are none for a name that is not on the list', async () => {
    expect(await pagesOf('openid-connect-core')).toEqual([]);
  });

  it('have the words of a heading that is new', async () => {
    const link = `<h4>Proposed Specifications</h4><a href="${SPECS}openid-new-1_0.html">New</a>`;
    const body = replaced(
      page,
      '<h4 class="elementor-heading-title elementor-size-default">Obs',
      `${link}<h4>Obs`,
    );
    expect(await pagesOf('openid-new-1_0', body)).toEqual([
      ['openid-new-1_0', undefined, 'Proposed Specifications'],
    ]);
  });
});

describe('an address on the list', () => {
  it.each([
    [`${SPECS}openid-connect-core-1_0.html`, 'openid-connect-core-1_0', undefined],
    ['/specs/fastfed-core-1_0-03.html', 'fastfed-core-1_0', '03'],
    [`${SPECS}oauth-v2-jarm-final.html#rfc.section.2`, 'oauth-v2-jarm', 'final'],
    [`${SPECS}openid-connect-native-sso-1_0-ID2.html`, 'openid-connect-native-sso-1_0', 'id2'],
    [`${SPECS}oauth-v2-jarm-errata12.html`, 'oauth-v2-jarm', 'errata12'],
  ])('names a specification and a version of it: %s', (href, id, suffix) => {
    const [address = ''] = new URL(href, LIST).href.split('#');
    expect(pageAt(href)).toEqual({ id, url: address, ...(suffix && { suffix }) });
    // The list has some that begin `http:`.
    expect(pageAt(address.replace('https:', 'http:'))?.url).toBe(address);
  });

  it.each([
    `${SPECS}openid-authentication-2_0.txt`,
    `${SPECS}specs-1.1.bml`,
    `${SPECS}yadis-v1.0.pdf`,
    `${SPECS}archive/openid-connect-core-1_0.html`,
    'https://openid.net/wg/connect/specifications/',
    'https://openid.net.example.org/specs/openid-connect-core-1_0.html',
    'https://openid.bitbucket.org/specs/draft-native-application-agent-core-01.html',
    'mailto:somebody@example.org',
    'https://[',
  ])('is no page of a specification: %s', (href) => {
    expect(pageAt(href)).toBeUndefined();
  });
});

describe('reading the list', () => {
  const have = { etag: 'W/"1"', lastModified: 'Tue, 22 Dec 2026 08:00:00 GMT', readAt: READ_AT };

  it('asks once, and a second time with the validators of the first', async () => {
    const { etag, lastModified } = have;
    const { io, requests } = host(page, { etag, lastModified });
    const first = await loadOpenIdList(undefined, io);
    expect(first).toMatchObject({
      state: 'loaded',
      stamp: { etag, lastModified, readAt: READ_AT },
    });
    expect(await loadOpenIdList({ ...have, readAt: '2026-12-22T09:00:00.000Z' }, io)).toEqual({
      state: 'unchanged',
      stamp: { etag, lastModified, readAt: READ_AT },
    });
    expect(requests).toEqual([
      { url: LIST },
      { url: LIST, ifNoneMatch: etag, ifModifiedSince: lastModified },
    ]);
  });

  /** Under "Implementer's Drafts", the numbered ones. */
  const drafts = [...new Set(page.match(/(?<=\/specs\/)[^/"#]+-ID\d(?=\.html)/g))];

  it('takes a list with 75 pages and none with fewer', async () => {
    expect(drafts).toHaveLength(23);
    // 89 pages, less 14.
    expect(await entriesOf(without(drafts.slice(0, 14)))).toHaveLength(62);
    await expect(entriesOf(without(drafts.slice(0, 15)))).rejects.toMatchObject(UNAVAILABLE);
  });

  it.each([
    'Final Specifications',
    "Implementer's Drafts",
    'Errata Corrections',
    'Obsolete Drafts',
  ])('fails without the heading "%s", whose pages would get a wrong status', async (heading) => {
    const body = replaced(page, `>${heading}`, '>Specifications');
    await expect(entriesOf(body)).rejects.toMatchObject(UNAVAILABLE);
  });

  it('knows its headings with another apostrophe, in capitals, and over two lines', async () => {
    const body = replaced(
      replaced(page, ">Implementer's Drafts", '>IMPLEMENTER’S\n\t\t<b>DRAFTS</b>'),
      '>Obsolete Drafts',
      '>Obsolete&nbsp;Drafts',
    );
    expect(await entriesOf(body)).toEqual(await entriesOf());
  });

  it.each([
    ['cut off after its last link', page.slice(0, page.indexOf('</body>'))],
    ['empty', ''],
    ['the page for an address that is not there', fixtureText('openid/error-404.html')],
  ])('fails when the answer is %s', async (_, body) => {
    await expect(entriesOf(body)).rejects.toMatchObject(UNAVAILABLE);
    await expect(readPagesOf('openid-connect-core-1_0', host(body).io)).rejects.toMatchObject(
      UNAVAILABLE,
    );
  });

  it('passes on the error of a host that fails', async () => {
    const { io } = host('', { status: 503 });
    await expect(loadOpenIdList(undefined, io)).rejects.toMatchObject(UNAVAILABLE);
    const reason = new Error('The caller has gone.');
    const { io: cancelled } = fakeHosts({ [LIST]: { body: page } }, AbortSignal.abort(reason));
    await expect(loadOpenIdList(undefined, cancelled)).rejects.toBe(reason);
  });
});
