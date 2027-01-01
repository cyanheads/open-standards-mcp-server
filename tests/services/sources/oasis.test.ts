/**
 * @fileoverview The source for OASIS: its lists, and the stages of a document that OASIS's server keeps beside the one its list has. The list has tests of its own beside this file.
 * @module tests/services/sources/oasis
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { beforeAll, describe, expect, it } from 'vitest';
import type { CatalogEntry, DocumentVersion } from '../../../src/domain/model.js';
import { oasisAdapter } from '../../../src/services/sources/oasis.js';
import type { ListedEntry } from '../../../src/services/sources/source-adapter.js';
import { type FakePage, fakeHosts, unreachable } from '../../helpers/fake-hosts.js';
import { fixtureJson } from '../../helpers/fixtures.js';
import { catalogEntries, entryIn, listedIn } from '../../helpers/listed-entries.js';
import { allRows, LIST_URL, listPage } from '../../helpers/oasis-list.js';

const DOCS = 'https://docs.oasis-open.org';

/** What OASIS's server answers for a folder, by its path. */
const FOLDERS = fixtureJson('oasis/list/folders.json') as Readonly<Record<string, string>>;

const folders = (): Record<string, FakePage> =>
  Object.fromEntries(
    Object.entries(FOLDERS).map(([path, body]) => [
      DOCS + path,
      { body, contentType: 'text/html; charset=utf-8' },
    ]),
  );

let entries: ReadonlyMap<string, CatalogEntry>;
beforeAll(async () => {
  const { io } = fakeHosts({ [LIST_URL]: listPage(allRows()) });
  entries = catalogEntries(listedIn(await oasisAdapter.loadList('oasis', undefined, io)));
});

/** The versions of an entry, and the addresses asked for. */
async function versionsOf(id: string, pages = folders()) {
  const { io, requests } = fakeHosts(pages);
  const versions = await oasisAdapter.versions?.(entryIn(entries, id), io);
  return { versions: versions ?? [], asked: requests.map(({ url }) => url) };
}

const older = (version: string, status: string, url: string): DocumentVersion => ({
  version,
  status,
  url,
  textUrl: url,
  isLatest: false,
});

describe('the lists', () => {
  it('reads the approvals before the committee folders and SAML errata', async () => {
    expect(
      oasisAdapter.lists.map(({ id, needs, refreshHours }) => [id, needs, refreshHours]),
    ).toStrictEqual([
      ['oasis', undefined, 168],
      ['oasis-committee', ['oasis'], 168],
      ['oasis-errata', ['oasis'], 168],
    ]);
    await expect(
      oasisAdapter.loadList('oasis-drafts', undefined, fakeHosts({}).io),
    ).rejects.toThrow('The OASIS source has no list "oasis-drafts".');
  });

  it('keeps the latest committee stage per new version, including separate parts', async () => {
    const root = `${DOCS}/odata/odata/`;
    const base: ListedEntry = {
      id: 'ODATA-4.01-PART1-PROTOCOL',
      title: 'OData Version 4.01. Part 1: Protocol',
      body: 'oasis',
      aliases: [],
      indexable: true,
      version: '4.01',
      series: 'ODATA-PART1-PROTOCOL',
      status: 'OASIS Standard',
      url: `${root}v4.01/os/part1-protocol/odata-v4.01-os-part1-protocol.html`,
    };
    const dir = (...names: string[]) => ({
      body: `<html><body><h1>Index of /</h1><pre><a href="../">../</a>${names.map((name) => `<a href="${name}">${name}</a>`).join('')}</pre></body></html>`,
    });
    const stage = `${root}v4.02/cs01/`;
    const file = 'odata-v4.02-cs01-part1-protocol';
    const { io, requests } = fakeHosts({
      [root]: dir('v4.0/', 'V4.01/', 'v4.02/', 'v4.03/', 'https://elsewhere.test/v5.0/'),
      [`${root}v4.02/`]: dir('csd02/', 'csprd01/', 'cs01/'),
      [`${root}v4.03/`]: dir('cn01/', 'cnd01/'),
      [stage]: dir('part1-protocol/', 'schemas/', 'abnf/'),
      [`${stage}part1-protocol/`]: dir(
        `${file}.html`,
        `${file}.pdf`,
        `${file}-diff-from-v4.01.html`,
        `${file}-public-review-metadata.html`,
      ),
      [`${stage}part1-protocol/${file}.html`]: {
        body: '<html><head><title>OData Version 4.02. Part 1: Protocol</title></head><body></body></html>',
      },
    });
    const rows = listedIn(
      await oasisAdapter.loadList('oasis-committee', undefined, io, [
        base,
        { ...base, id: 'PART2' },
      ]),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 'ODATA-4.02-PART1-PROTOCOL',
      version: '4.02',
      title: 'OData Version 4.02. Part 1: Protocol',
      status: 'Committee Specification 01',
      indexable: false,
      series: 'ODATA-PART1-PROTOCOL',
      textUrl: `${stage}part1-protocol/${file}.html`,
    });
    expect(requests.filter(({ url }) => url === root)).toHaveLength(1);
    await expect(
      oasisAdapter.loadList(
        'oasis-committee',
        undefined,
        fakeHosts({ [root]: { body: '<html>Site down</html>' } }).io,
        [base],
      ),
    ).rejects.toMatchObject({ data: { reason: 'source_unavailable' } });
  });
});

describe('the versions of a document', () => {
  it('are its stages, the latest first, and beside a text with its corrections the ones before them', async () => {
    const folder = `${DOCS}/mqtt/mqtt/v3.1.1/`;
    const page = (stage: string) => `${folder}${stage}/mqtt-v3.1.1-${stage}.html`;
    const { asked, versions } = await versionsOf('MQTT-3.1.1');
    const merged = `${folder}errata01/os/mqtt-v3.1.1-errata01-os-complete.html`;
    expect(versions).toStrictEqual([
      {
        version: 'errata01',
        status: 'OASIS Standard incorporating Approved Errata 01',
        published: '2014-10-29',
        url: merged,
        textUrl: merged,
        isLatest: true,
      },
      older('os', 'OASIS Standard', page('os')),
      older('cos02', 'Candidate OASIS Standard 02', page('cos02')),
      older('cos01', 'Candidate OASIS Standard 01', page('cos01')),
      older('cs01', 'Committee Specification 01', page('cs01')),
      older('csd02', 'Committee Specification Draft 02', page('csd02')),
      older('csd01', 'Committee Specification Draft 01', page('csd01')),
      older('csprd02', 'Committee Specification Draft 02', page('csprd02')),
      older('csprd01', 'Committee Specification Draft 01', page('csprd01')),
    ]);
    // Each is looked up in the folder of its stage, once the folder above has named it.
    expect(asked[0]).toBe(folder);
    expect(asked.slice(1).toSorted()).toStrictEqual(
      ['cos01', 'cos02', 'cs01', 'csd01', 'csd02', 'csprd01', 'csprd02', 'os'].map(
        (stage) => `${folder}${stage}/`,
      ),
    );
  });

  it('have the texts with fewer corrections before the standard', async () => {
    const folder = `${DOCS}/odata/odata/v4.0/`;
    const complete = (errata: string) =>
      `${folder}${errata}/os/complete/part1-protocol/odata-v4.0-${errata}-os-part1-protocol-complete.html`;
    const { versions } = await versionsOf('ODATA-4.0-PART1-PROTOCOL');
    expect(versions.map((each) => [each.version, each.status, each.textUrl])).toStrictEqual([
      ['errata03', 'OASIS Standard incorporating Approved Errata 03', complete('errata03')],
      ['errata02', 'OASIS Standard incorporating Approved Errata 02', complete('errata02')],
      ['errata01', 'OASIS Standard incorporating Approved Errata 01', complete('errata01')],
      ['os', 'OASIS Standard', `${folder}os/part1-protocol/odata-v4.0-os-part1-protocol.html`],
      [
        'cos01',
        'Candidate OASIS Standard 01',
        `${folder}cos01/part1-protocol/odata-v4.0-cos01-part1-protocol.html`,
      ],
    ]);
  });

  it('have the name that the folder of their stage gives', async () => {
    const folder = `${DOCS}/ws-sx/ws-trust/v1.4/`;
    const { asked, versions } = await versionsOf('WS-TRUST-1.4');
    expect(versions.map(({ textUrl, version }) => [version, textUrl])).toStrictEqual([
      ['errata01', `${folder}errata01/os/ws-trust-1.4-errata01-os-complete.html`],
      // Not ws-trust-1.4-os.html, and not the page at the address of its namespace, ws-trust-1.4-rddl-200802-os.html.
      ['os', `${folder}os/ws-trust-1.4-spec-os.html`],
    ]);
    // The drafts lie together in cd/, which is the folder of no one stage.
    expect(FOLDERS['/ws-sx/ws-trust/v1.4/cd/']).toContain('href="ws-trust-1.4-spec-cd-01.html"');
    expect(asked.toSorted()).toStrictEqual([folder, `${folder}cd/`, `${folder}os/`]);
  });

  it('are PDFs where the listed one is, whatever pages lie beside them', async () => {
    const folder = `${DOCS}/webcgm/v2.1/`;
    const { versions } = await versionsOf('WEBCGM-2.1');
    expect(versions[0]).toMatchObject({
      url: `${folder}os/webcgm-v2.1-index.html`,
      textUrl: `${folder}os/webcgm-v2.1.pdf`,
      isLatest: true,
    });
    expect(FOLDERS['/webcgm/v2.1/cs02/']).toContain('href="WebCGM21-TOC.html"');
    // The list of the corrections is in a folder without a number.
    expect(FOLDERS['/webcgm/v2.1/errata/']).toContain('href="webcgm-v2.1-errata.pdf"');
    expect(versions.slice(1)).toStrictEqual([
      older('cs02', 'Committee Specification 02', `${folder}cs02/webcgm-v2.1.pdf`),
      older('cs01', 'Committee Specification 01', `${folder}cs01/webcgm-v2.1.pdf`),
      older('cd04', 'Committee Draft 04', `${folder}cd04/webcgm-v2.1.pdf`),
      older('cd03', 'Committee Draft 03', `${folder}cd03/webcgm-v2.1.pdf`),
      older('cd02', 'Committee Draft 02', `${folder}cd02/webcgm-v2.1.pdf`),
      older('cd01', 'Committee Draft 01', `${folder}cd01/webcgm-v2.1.pdf`),
    ]);
  });

  it('have the name of the listed one where a folder has the text twice', async () => {
    const folder = `${DOCS}/mqtt/mqtt/v3.1.1/cos02/`;
    const listing = FOLDERS['/mqtt/mqtt/v3.1.1/cos02/'] ?? '';
    const line = /^.*mqtt-v3\.1\.1-cos02\.html.*\n/m.exec(listing)?.[0] ?? '';
    const twice = listing.replace(line, line.replaceAll('cos02.html', 'cos02-en.html') + line);
    expect(twice.indexOf('cos02-en.html')).toBeLessThan(twice.indexOf('cos02.html'));
    const { versions } = await versionsOf('MQTT-3.1.1', {
      ...folders(),
      [folder]: { body: twice },
    });
    expect(versions.filter(({ version }) => version === 'cos02')).toStrictEqual([
      older('cos02', 'Candidate OASIS Standard 02', `${folder}mqtt-v3.1.1-cos02.html`),
    ]);
  });

  it('leave out a stage without a page', async () => {
    const folder = `${DOCS}/mqtt/mqtt/v3.1.1/`;
    const listing = FOLDERS['/mqtt/mqtt/v3.1.1/cos02/'] ?? '';
    const withoutPage = listing.replace(/^.*mqtt-v3\.1\.1-cos02\.html.*\n/m, '');
    expect(withoutPage.length).toBeLessThan(listing.length);
    expect(withoutPage).toContain('mqtt-v3.1.1-cos02.pdf');
    const { versions } = await versionsOf('MQTT-3.1.1', {
      ...folders(),
      [`${folder}cos02/`]: { body: withoutPage },
      [`${folder}cos01/`]: { status: 404 },
      [`${folder}cs01/`]: { status: 403 },
    });
    expect(versions.map(({ version }) => version)).toStrictEqual([
      'errata01',
      'os',
      'csd02',
      'csd01',
      'csprd02',
      'csprd01',
    ]);
  });

  it.each([403, 404])('are the listed one alone where the folder answers %i', async (status) => {
    const folder = `${DOCS}/mqtt/mqtt/v3.1.1/`;
    const { asked, versions } = await versionsOf('MQTT-3.1.1', { [folder]: { status } });
    expect(versions.map(({ version }) => version)).toStrictEqual(['errata01']);
    expect(asked).toStrictEqual([folder]);
  });

  it.each([
    // It has a link and no text.
    ['CAP-1.1', 'os'],
    ['PLCS-DEXLIB', 'cs01'],
    // `/ws-sx/ws-trust/200512/` is no folder of a stage.
    ['WS-TRUST-1.3', 'os'],
  ])('of %s are the listed one alone, without a request', async (id, version) => {
    const { asked, versions } = await versionsOf(id);
    const { currency, published, textUrl, url } = entryIn(entries, id);
    expect(versions).toStrictEqual([
      {
        version,
        status: currency.status,
        published,
        url,
        ...(textUrl !== undefined && { textUrl }),
        isLatest: true,
      },
    ]);
    expect(asked).toStrictEqual([]);
  });

  it('fail when a folder can’t be read', async () => {
    const folder = `${DOCS}/mqtt/mqtt/v3.1.1/`;
    for (const [url, page] of [
      [folder, { status: 500 }],
      [`${folder}cos02/`, { fails: unreachable(`${folder}cos02/`) }],
    ] as const) {
      await expect(versionsOf('MQTT-3.1.1', { ...folders(), [url]: page })).rejects.toMatchObject({
        code: JsonRpcErrorCode.ServiceUnavailable,
        data: { reason: 'source_unavailable', url },
      });
    }
  });

  // `errata01/kmip-spec-v1.4-errata01.html` is the list of the corrections, and no text has them merged in.
  it('are never the list of the corrections', async () => {
    expect(FOLDERS['/kmip/spec/v1.4/errata01/']).toContain('href="kmip-spec-v1.4-errata01.html"');
    const { versions } = await versionsOf('KMIP-SPEC-1.4');
    expect(versions.map(({ version }) => version)).toStrictEqual([
      'os',
      'cos01',
      'cs01',
      'csprd01',
    ]);
  });
});
