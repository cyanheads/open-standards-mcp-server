/**
 * @fileoverview OASIS's list of what it has approved: which documents its rows give, which of a row's files is the text, what each row says of its stage, and how the documents of a series stand to each other.
 * @module tests/services/sources/oasis/list
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import type { DocumentRef } from '../../../../src/domain/model.js';
import { loadCommitteeEditions } from '../../../../src/services/sources/oasis/committee-list.js';
import { loadOasisList } from '../../../../src/services/sources/oasis/list.js';
import type {
  CallScope,
  HttpRequest,
  ListedEntry,
  ScannedRoot,
} from '../../../../src/services/sources/source-adapter.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../../helpers/fake-hosts.js';
import { catalogEntries, entryIn, listedIn } from '../../../helpers/listed-entries.js';
import {
  allRows,
  approvalRow,
  approvalRows,
  changed,
  isStandard,
  LIST_URL,
  listPage,
} from '../../../helpers/oasis-list.js';

const DOCS = 'https://docs.oasis-open.org';
const FAILS = {
  code: JsonRpcErrorCode.ServiceUnavailable,
  data: { reason: 'source_unavailable', url: LIST_URL },
};

const loadPage = (page: FakePage) => loadOasisList(fakeHosts({ [LIST_URL]: page }).io);

/** The entries of a page with these rows, by id, without those of the rows that fill it up. */
async function load(rows: readonly string[]): Promise<ReadonlyMap<string, ListedEntry>> {
  const entries = listedIn(await loadPage(listPage(rows)));
  return new Map(
    entries.filter(({ id }) => !id.startsWith('UNNAMED-')).map((entry) => [entry.id, entry]),
  );
}

/** The ids that some rows give, without SAML's eight, which are on every list. */
const idsOf = async (rows: readonly string[]) =>
  [...(await load(rows)).keys()].filter((id) => !/^SAML-[A-Z-]+-2\.0$/.test(id));

function entry(entries: ReadonlyMap<string, ListedEntry>, id: string): ListedEntry {
  const found = entries.get(id);
  if (found === undefined) throw new Error(`The list has no ${id}.`);
  return found;
}

/** The kept rows in OASIS's order, and the other way round. */
const ORDERS = [
  ['in the order of the page', allRows()],
  ['in the opposite order', allRows().reverse()],
] as const;

describe('the page', () => {
  it('is asked for once, and its date is that of the request', async () => {
    const page = listPage([]);
    expect(page.lastModified).toBe('Wed, 23 Dec 2026 05:06:07 GMT');
    const { io, requests } = fakeHosts({ [LIST_URL]: page });
    expect(await loadOasisList(io)).toStrictEqual({
      state: 'loaded',
      stamp: { readAt: READ_AT },
      entries: expect.any(Array),
      groups: [
        {
          id: 'SAML-2.0',
          members: [
            'SAML-CORE-2.0',
            'SAML-BINDINGS-2.0',
            'SAML-PROFILES-2.0',
            'SAML-METADATA-2.0',
            'SAML-AUTHN-CONTEXT-2.0',
            'SAML-CONFORMANCE-2.0',
            'SAML-SEC-CONSIDER-2.0',
            'SAML-GLOSSARY-2.0',
          ],
        },
      ],
    });
    expect(requests).toStrictEqual([{ url: LIST_URL }]);
  });

  it('needs 400 approvals, and 180 standards among them', async () => {
    const count = (page: FakePage) => {
      const rows = String(page.body).match(/<details[\s\S]*?<\/details>/g) ?? [];
      return [rows.length, rows.filter(isStandard).length];
    };
    const least = listPage(allRows());
    expect(count(least)).toStrictEqual([400, 180]);
    await expect(loadPage(least)).resolves.toMatchObject({ state: 'loaded' });
    for (const [approvals, standards] of [
      [399, 180],
      [400, 179],
    ] as const) {
      const page = listPage(allRows(), { approvals, standards });
      expect(count(page)).toStrictEqual([approvals, standards]);
      await expect(loadPage(page)).rejects.toMatchObject(FAILS);
    }
  });

  it.each<[string, FakePage]>([
    ['without a row', { body: '<main><p class="filterable__no-posts">No results</p></main>' }],
    ['without a body', {}],
    ['in place of an error', { body: '<title>Just a moment...</title>' }],
    ['that leads elsewhere', { ...listPage(allRows()), finalUrl: 'https://www.oasis-open.org/' }],
    ['that is cut off', { ...listPage([]), fails: unreachable(LIST_URL) }],
    ['that isn’t there', { status: 404 }],
  ])('fails for one %s', async (_what, page) => {
    await expect(loadPage(page)).rejects.toMatchObject(FAILS);
  });

  it('passes on the error of a call that was cancelled', async () => {
    const reason = new Error('The caller has gone.');
    const { io } = fakeHosts({ [LIST_URL]: listPage([]) }, AbortSignal.abort(reason));
    await expect(loadOasisList(io)).rejects.toBe(reason);
  });

  it.each([
    ['no date', 'eContracts', 'Approved: 28 Apr 2007', 'Approved:'],
    ['a month that doesn’t exist', 'eContracts', '28 Apr 2007', '28 Avr 2007'],
    // Its files are in the folder CS01, and their names have no stage.
    ['no stage for its files', 'eContracts', '/CS01/', '/'],
    ['no stage and no files', 'RELAX NG Compact', 'OASIS Committee Specification.', 'OASIS.'],
  ])('fails for a row with %s', async (_what, title, from, to) => {
    const row = approvalRow(title);
    await expect(loadPage(listPage([row]))).resolves.toMatchObject({ state: 'loaded' });
    await expect(loadPage(listPage([changed(row, from, to)]))).rejects.toMatchObject(FAILS);
  });
});

describe('a row', () => {
  it('gives a document its name, its date, and what OASIS says it is about', async () => {
    const entries = await load([approvalRow('MQTT v3.1.1'), ...approvalRows('stages')]);
    expect(entry(entries, 'MQTT-3.1.1')).toStrictEqual({
      id: 'MQTT-3.1.1',
      body: 'oasis',
      title: 'MQTT Version 3.1.1 Plus Errata 01',
      abstract:
        'A Client Server publish/subscribe messaging transport protocol. It is light weight, open, simple, and designed so as to be easy to implement. These characteristics make it ideal for use in many situations, including constrained environments such as for communication in Machine to Machine (M2M) and Internet of Things (IoT) contexts.',
      group: 'mqtt',
      version: '3.1.1',
      series: 'MQTT',
      seriesDefault: true,
      published: '2014-10-29',
      status: 'OASIS Standard incorporating Approved Errata 01',
      aliases: [
        'MQTT v3.1.1',
        'mqtt-v3.1.1',
        'mqtt-v3.1.1-os',
        'mqtt-v3.1.1-plus-errata01',
        'mqtt-v3.1.1-errata01-os-complete',
      ],
      url: `${DOCS}/mqtt/mqtt/v3.1.1/errata01/os/mqtt-v3.1.1-errata01-os-complete.html`,
      textUrl: `${DOCS}/mqtt/mqtt/v3.1.1/errata01/os/mqtt-v3.1.1-errata01-os-complete.html`,
      indexable: true,
    });
  });

  it('leaves out what OASIS doesn’t say', async () => {
    // It has no description, no committee, and no class for its type, and its citation marks no title.
    expect(entry(await load(approvalRows('stages')), 'LAYOUT-EXTENSION-1.0')).toStrictEqual({
      id: 'LAYOUT-EXTENSION-1.0',
      body: 'oasis',
      title: 'CACAO Layout Extension v1.0',
      version: '1.0',
      series: 'LAYOUT-EXTENSION',
      seriesDefault: true,
      published: '2024-04-01',
      status: 'Committee Specification 01',
      aliases: ['CACAO-Layout-Extension-v1.0', 'layout-extension-v1.0-cs01'],
      url: `${DOCS}/cacao/layout-extension/v1.0/cs01/layout-extension-v1.0-cs01.html`,
      textUrl: `${DOCS}/cacao/layout-extension/v1.0/cs01/layout-extension-v1.0-cs01.html`,
      indexable: false,
    });
  });

  // "WS-ReliableMessaging v1.1:" and "Web Services Security v1.0 (WS-Security 2004) [OASIS 200401]".
  it.each([':', ' [OASIS 200401]', ' [OASIS 200401', ','])(
    'leaves "%s" out of a title',
    async (mark) => {
      const name = 'Layout Extension v1.0';
      const entries = await load([changed(approvalRow('CACAO'), name, name + mark)]);
      expect(entry(entries, 'LAYOUT-EXTENSION-1.0').title).toBe(`CACAO ${name}`);
    },
  );

  it('sets the lines of a description apart, and reads its character references', async () => {
    const row = approvalRow('WSDM Management');
    expect(row).toContain('accessed via<br />\n15 Web services protocols');
    const entries = await load([
      changed(row, 'accessed via<br />\n15 Web', 'accessed via<br />15 Web'),
      ...approvalRows('errata'),
      approvalRow('Universal Description'),
    ]);
    const abstract = (id: string) => entry(entries, id).abstract;
    expect(abstract('WSDM-MANAGEMENT-USING-WEB-SERVICES-1.0-WSDM-MOWS')).toBe(
      'Defines A) how management of any resource can be accessed via 15 Web services protocols – Management Using Web Services, or MUWS, and B) 16 management of the Web services resources via the former – Management Of Web 17 Services, or MOWS. This document is the WSDM specification defining MOWS.',
    );
    expect(abstract('UNIVERSAL-DESCRIPTION-DISCOVERY-AND-INTEGRATION-3.0.2-UDDI')).toMatch(
      /^Universal Description Discovery & Integration \(UDDI\) is the definition/,
    );
    // Three paragraphs, and after them the subjects "Content technologies" and "Graphics".
    expect(abstract('WEBCGM-2.0')).toMatch(
      /ISO CGM standard\. WebCGM 2\.0 adds .* expeditiously\. The design criteria .* query of WebCGM picture content\.$/,
    );
  });

  it('gives a day of one digit two', async () => {
    const row = changed(approvalRow('CACAO'), 'Approved: 01 Apr 2024', 'Approved: 1 April 2024');
    expect(entry(await load([row]), 'LAYOUT-EXTENSION-1.0').published).toBe('2024-04-01');
  });

  // The words "OASIS Standard:" stand above the files of every row.
  it.each([
    ['MQTT-5.0', 'OASIS Standard', '2019-03-07', true],
    // No number in the names of its files, in its citation, or on its title page.
    ['LEGALXML-ECONTRACTS-SPECIFICATION-1.0', 'Committee Specification', '2007-04-28', false],
    // Its citation says 02.
    ['SSTC-SAML1-PROFILES-ASSERTION-SUBJECT', 'Committee Specification 01', '2008-10-07', false],
    ['XACML-3.0-RBAC-1.0', 'Committee Specification 02', '2014-10-23', false],
    ['CTAS-3.0', 'Project Specification 01', '2023-02-22', false],
    ['CALS-TABLE-MODEL-DTD', 'Technical Memorandum', '1995-10-19', false],
    ['CAP-1.1-ERRATA', 'Approved Errata', '2005-10-01', true],
    ['OPENDOCUMENT-1.0-ERRATA-02', 'Approved Errata 02', '2005-05-01', true],
    ['MQTT-3.1.1-ERRATA01', 'Approved Errata 01', '2014-10-29', true],
  ])('says of %s that it is a %s of %s', async (id, status, published, indexable) => {
    expect(allRows().every((row) => row.includes('>OASIS Standard:</h3>'))).toBe(true);
    expect(entry(await load(allRows()), id)).toMatchObject({ status, published, indexable });
  });

  it('takes the number of a stage from the citation, before the folder', async () => {
    const row = approvalRow('eContracts');
    const cited = async (stage: string) =>
      entry(
        await load([changed(row, 'OASIS Committee Specification.', `OASIS ${stage}.`)]),
        'LEGALXML-ECONTRACTS-SPECIFICATION-1.0',
      ).status;
    expect(await cited('Committee Specification 02')).toBe('Committee Specification 02');
    expect(await cited('Project Specification 03')).toBe('Project Specification 03');
  });
});

describe('the files of a row', () => {
  /** What the entries of some rows link and read, by id. */
  const addresses = async (rows: readonly string[]) =>
    Object.fromEntries(
      [...(await load(rows))].map(([id, { textUrl, url }]) => [
        id,
        textUrl === url ? url : { url, textUrl },
      ]),
    );

  it('are documents of their own, each with its own name and citation', async () => {
    const rows = [approvalRow('Advanced Message'), approvalRow('OData Version 4.01')];
    const part = (name: string) => `${DOCS}/amqp/core/v1.0/os/amqp-core-${name}-v1.0-os`;
    const odata = `${DOCS}/odata/odata/v4.01/os`;
    expect(await addresses(rows)).toMatchObject({
      'AMQP-CORE-COMPLETE-1.0': `${part('complete')}.pdf`,
      'AMQP-CORE-OVERVIEW-1.0': `${part('overview')}.html`,
      'AMQP-CORE-TYPES-1.0': `${part('types')}.html`,
      'AMQP-CORE-TRANSPORT-1.0': `${part('transport')}.html`,
      'AMQP-CORE-MESSAGING-1.0': `${part('messaging')}.html`,
      'AMQP-CORE-TRANSACTIONS-1.0': `${part('transactions')}.html`,
      'AMQP-CORE-SECURITY-1.0': `${part('security')}.html`,
      'ODATA-4.01-PART1-PROTOCOL': `${odata}/part1-protocol/odata-v4.01-os-part1-protocol.html`,
      'ODATA-4.01-PART2-URL-CONVENTIONS': `${odata}/part2-url-conventions/odata-v4.01-os-part2-url-conventions.html`,
    });
    expect(await idsOf(rows)).toHaveLength(9);
    const entries = await load(rows);
    expect(entry(entries, 'ODATA-4.01-PART2-URL-CONVENTIONS')).toMatchObject({
      title: 'OData Version 4.01. Part 2: URL Conventions',
      series: 'ODATA-PART2-URL-CONVENTIONS',
      aliases: ['OData Version 4.01', 'OData-Part2', 'odata-v4.01-os-part2-url-conventions'],
    });
    expect(entry(entries, 'AMQP-CORE-TYPES-1.0')).toMatchObject({
      title: 'OASIS Advanced Message Queuing Protocol (AMQP) Version 1.0 Part 1: Types',
      aliases: [
        'Advanced Message Queueing Protocol (AMQP) v1.0',
        'amqp-core-types-v1.0',
        'amqp-core-types-v1.0-os',
      ],
    });
  });

  it('have one title each, where a citation has several', async () => {
    const row = approvalRow('OSLC Tracked Resource Set');
    expect(row.match(/<em>/g)).toHaveLength(3);
    const entries = await load([row]);
    expect(entry(entries, 'OSLC-TRS-3.0-TRACKED-RESOURCE-SET').title).toBe(
      'OSLC Tracked Resource Set Version 3.0. Part 1: Specification',
    );
  });

  // OASIS cites the parts of this standard without names in brackets. Part 2 is called "OSLC Tracked Resource Set Version 3.0. Part 2: Vocabulary".
  it('have the name in their own citation when it has no label', async () => {
    const entries = await load([approvalRow('OSLC Tracked Resource Set')]);
    expect(
      [...entries.values()]
        .filter(({ id }) => id.startsWith('OSLC-TRS-'))
        .map(({ title }) => title),
    ).toStrictEqual([
      'OSLC Tracked Resource Set Version 3.0. Part 1: Specification',
      'OSLC Tracked Resource Set Version 3.0. Part 2: Vocabulary',
      'OSLC Tracked Resource Set Version 3.0. Part 3: Constraints',
    ]);
  });

  it('go into the index once, so the edition of AMQP with all its parts doesn’t', async () => {
    const entries = await load([approvalRow('Advanced Message')]);
    const indexed = [...entries.values()].filter(({ indexable }) => indexable);
    expect(entry(entries, 'AMQP-CORE-COMPLETE-1.0').indexable).toBe(false);
    expect(indexed.filter(({ id }) => id.startsWith('AMQP-'))).toHaveLength(6);
  });

  it('give a PDF as the text where no page has it', async () => {
    const rows = [
      approvalRow('Darwin Information'),
      approvalRow('WebCGM v2.1'),
      approvalRow('Akoma Ntoso'),
      approvalRow('Product Life Cycle'),
      approvalRow('Test Assertions Model'),
    ];
    const dita = `${DOCS}/dita/v1.0`;
    const akn = `${DOCS}/legaldocml/akn-core/v2.0/os/part2-specs/akn-core-v2.0-os-part2-specs.pdf`;
    const found = await addresses(rows);
    expect(await idsOf(rows)).toHaveLength(6);
    expect(found).toMatchObject({
      // The page is the contents of a set of pages.
      'DITA-1.0-LANGSPEC': {
        url: `${dita}/langspec/ditaref-type.toc.html`,
        textUrl: `${dita}/dita-v1.0-spec-os-LanguageSpecification.pdf`,
      },
      'DITA-1.0-ARCHSPEC': {
        url: `${dita}/archspec/ditaspec.toc.html`,
        textUrl: `${dita}/dita-v1.0-spec-os-ArchitecturalSpecification.pdf`,
      },
      'WEBCGM-2.1': {
        url: `${DOCS}/webcgm/v2.1/os/webcgm-v2.1-index.html`,
        textUrl: `${DOCS}/webcgm/v2.1/os/webcgm-v2.1.pdf`,
      },
      // It has no page at all.
      'AKN-CORE-2.0-PART2-SPECS': akn,
      // Its PDF is of the cover alone, as its page is.
      'PLCS-DEXLIB': { url: `${DOCS}/plcs/dexlib/cs01/oasis_cover.htm`, textUrl: undefined },
      // Its PDF comes first. "model" is above the folder of its stage, and part of the title.
      'TESTASSERTIONSMODEL-1.0': `${DOCS}/tag/model/v1.0/os/testassertionsmodel-1.0-os.html`,
    });
    const entries = await load(rows);
    const { indexable, ...cover } = entry(entries, 'PLCS-DEXLIB');
    expect(indexable).toBe(false);
    expect(cover).not.toHaveProperty('textUrl');
    expect(entry(entries, 'WEBCGM-2.1').indexable).toBe(true);
  });

  it('are left out when they are of a schema, a namespace, or marked changes', async () => {
    const schema = approvalRow('ebXML Business Process');
    expect(schema).toContain('/schema/documentation/ebxmlbp-v2.0.4-Document-os-Schema-en.html');
    expect(await idsOf([schema])).toStrictEqual([
      'EBXMLBP-2.0.4-SPEC',
      'EBXMLBP-2.0.4-SPEC-APPENDICES',
    ]);
    const trust = approvalRow('WS-Trust v1.4');
    expect(trust).toContain('/ws-trust-1.4-namespace.html');
    expect(await idsOf([trust])).toStrictEqual(['WS-TRUST-1.4', 'WS-TRUST-1.4-ERRATA01']);
    const marked = approvalRows('files').filter((row) => row.includes('-cs02-DIFF.pdf'));
    expect(marked).toHaveLength(1);
    expect(await idsOf(marked)).toStrictEqual(['GENERICODE-1.0']);
    expect(entry(await load(marked), 'GENERICODE-1.0').aliases).toStrictEqual([
      'Code List Representation (genericode) Version 1.0',
      'genericode-1.0',
      'genericode-v1.0-cs02',
    ]);
  });

  it.each(['schemas', 'xsd', 'example', 'examples', 'documentation', 'model', 'testcases'])(
    'are left out when they are in the folder %s of a stage',
    async (folder) => {
      const row = approvalRow('Akoma Ntoso');
      const beside = changed(row, '/os/part2-specs/akn', `/os/${folder}/akn`);
      expect(await idsOf([row])).toStrictEqual(['AKN-CORE-2.0-PART2-SPECS']);
      expect(await idsOf([beside])).toStrictEqual([
        'AKOMA-NTOSO-2.0-PART-2-SPECIFICATIONS-OF-AKN-3.1',
      ]);
    },
  );

  it('have one address, however it is written', async () => {
    const row = approvalRow('Test Assertions Model');
    const page = `${DOCS}/tag/model/v1.0/os/testassertionsmodel-1.0-os.html`;
    const http = '"http://docs.oasis-open.org/tag/';
    expect(row).toContain(http);
    for (const start of [http, '"//docs.oasis-open.org/tag/', `" ${DOCS}/tag/`]) {
      const entries = await load([changed(row, http, start)]);
      expect(entry(entries, 'TESTASSERTIONSMODEL-1.0')).toMatchObject({ url: page, textUrl: page });
    }
  });

  it('are read from the server of the open projects too, and from no other', async () => {
    const row = approvalRow('Test Assertions Model');
    const moved = (host: string) => changed(row, 'http://docs.oasis-open.org/', `https://${host}/`);
    expect(await idsOf([moved('docs.oasis-open-projects.org')])).toStrictEqual([
      'TESTASSERTIONSMODEL-1.0',
    ]);
    for (const host of ['www.oasis-open.org', 'docs.oasis-open.org.example', 'uddi.org']) {
      expect(await idsOf([moved(host)])).toStrictEqual(['TEST-ASSERTIONS-MODEL-1.0']);
    }
  });
});

describe.each(ORDERS)('the stages of a document, %s', (_order, rows) => {
  it('are one entry, and the latest is current', async () => {
    const entries = await load(rows);
    const mqtt = entry(entries, 'MQTT-5.0');
    expect(
      rows.filter((row) => row.startsWith('<details data-title="MQTT Version 5.0"')),
    ).toHaveLength(3);
    expect(mqtt).toMatchObject({
      status: 'OASIS Standard',
      published: '2019-03-07',
      url: `${DOCS}/mqtt/mqtt/v5.0/os/mqtt-v5.0-os.html`,
    });
    expect(mqtt.aliases.toSorted()).toStrictEqual([
      'mqtt-v5.0',
      'mqtt-v5.0-cs01',
      'mqtt-v5.0-cs02',
      'mqtt-v5.0-os',
    ]);
    // At its first stage the file was `cs-genericode-1.0/doc/oasis-code-list-representation-genericode`.
    const genericode = entry(entries, 'GENERICODE-1.0');
    expect(genericode).toMatchObject({
      status: 'OASIS Standard',
      published: '2023-01-31',
      url: `${DOCS}/codelist/genericode/v1.0/os/genericode-v1.0-os.html`,
    });
    expect(genericode.aliases).toContain('oasis-code-list-representation-genericode');
    expect([...entries.keys()].filter((id) => /GENERICODE|CODE-LIST/.test(id))).toHaveLength(1);
  });

  it('are those of the approval that is for the document', async () => {
    // The approval of EML 6.0 links the Data Dictionary of EML 5.0, whose file names no stage.
    const linking = rows.filter((row) => row.includes('/EML-Data-Dictionary-v5.0.html"'));
    expect(linking).toHaveLength(2);
    expect(entry(await load(linking), 'EML-DATA-DICTIONARY-5.0')).toMatchObject({
      title: 'Election Markup Language (EML) v5.0',
      status: 'OASIS Standard',
      published: '2007-12-01',
      indexable: true,
    });
  });

  it('come from the document’s own address, and not from that of the latest version', async () => {
    // TAXII 2.1 gives the address of TAXII 2.0 as its latest version.
    expect(
      rows.some((row) =>
        /TAXII\(TM\) Version 2\.1<.*Latest version: <a href="[^"]*\/v2\.0\/taxii-v2\.0\.html"/s.test(
          row,
        ),
      ),
    ).toBe(true);
    const entries = await load(rows);
    expect(entry(entries, 'TAXII-2.0')).toMatchObject({
      title: 'TAXII(TM) Version 2.0',
      published: '2017-07-19',
      status: 'Committee Specification 01',
      newerInSeries: ['TAXII-2.1'],
    });
    expect(entry(entries, 'TAXII-2.1')).toMatchObject({
      published: '2021-06-10',
      status: 'OASIS Standard',
    });
  });
});

describe.each(ORDERS)('a series, %s', (_order, rows) => {
  it.each([
    // The later version is a Committee Specification.
    ['BUSINESS-DOCUMENT-NDR', 'BUSINESS-DOCUMENT-NDR-1.0'],
    ['MQTT', 'MQTT-5.0'],
    ['TAXII', 'TAXII-2.1'],
    ['WEBCGM', 'WEBCGM-2.1'],
    // The standard with its corrections merged in is a standard.
    ['WS-TRUST', 'WS-TRUST-1.4'],
    ['CAP', 'CAP-1.2'],
    ['CTAS', 'CTAS-3.0'],
    // Version 1.0 of a profile for XACML 3.0.
    ['XACML-3.0-RBAC', 'XACML-3.0-RBAC-1.0'],
    // Its version is only in its title, "SAML V2.0 Kerberos Attribute Profile Version 1.0".
    ['SSTC-SAML-ATTRIBUTE-KERBEROS', 'SSTC-SAML-ATTRIBUTE-KERBEROS'],
  ])('%s means %s', async (series, id) => {
    const members = [...(await load(rows)).values()].filter((each) => each.series === series);
    expect(members.filter((each) => each.seriesDefault).map((each) => each.id)).toStrictEqual([id]);
  });

  it('has one entry that is meant', async () => {
    const entries = await load(rows);
    const members = Map.groupBy(entries.values(), ({ series }) => series);
    const without = members.get(undefined) ?? [];
    expect(without.some(({ seriesDefault }) => seriesDefault)).toBe(false);
    members.delete(undefined);
    expect(members.size).toBeGreaterThan(30);
    for (const [series, own] of members) {
      expect([series, own.filter(({ seriesDefault }) => seriesDefault).length]).toStrictEqual([
        series,
        1,
      ]);
    }
  });

  it('gives an entry the later versions, whatever their stage', async () => {
    const entries = await load(rows);
    const newer = (id: string) => entry(entries, id).newerInSeries;
    expect(newer('BUSINESS-DOCUMENT-NDR-1.0')).toStrictEqual(['BUSINESS-DOCUMENT-NDR-1.1']);
    expect(newer('BUSINESS-DOCUMENT-NDR-1.1')).toBeUndefined();
    expect(newer('MQTT-3.1.1')).toStrictEqual(['MQTT-5.0']);
    expect(newer('MQTT-5.0')).toBeUndefined();
    expect(newer('CAP-1.1')).toStrictEqual(['CAP-1.2']);
    expect(newer('XACML-3.0-RBAC-1.0')).toBeUndefined();
  });
});

describe.each(ORDERS)('versions whose files have another name, %s', (_order, rows) => {
  it.each([
    ['COMMON-ALERTING-PROTOCOL-1.0', ['CAP-1.1', 'CAP-1.2']],
    ['EXTENSIBLE-ACCESS-CONTROL-MARKUP-LANGUAGE-XACML-1.0', ['XACML-3.0-CORE-SPEC']],
    ['EML-SCHEMA-DESCRIPTIONS-5.0', ['EML-SPECIFICATION-6.0']],
    [
      'OPENDOCUMENT-1.0',
      ['OPENDOCUMENT-1.4-PART1-INTRODUCTION', 'OPENDOCUMENT-1.4-PART2-PACKAGES'],
    ],
  ])('are named by %s, which has the same title', async (id, later) => {
    const { newerInSeries = [] } = entry(await load(rows), id);
    expect(newerInSeries.toSorted()).toStrictEqual(later);
  });

  it('are not named by the newest, by a list of corrections, or beside a later one of the same part', async () => {
    const entries = await load(rows);
    const newer = (id: string) => entry(entries, id).newerInSeries;
    expect(newer('XACML-3.0-CORE-SPEC')).toBeUndefined();
    expect(newer('CAP-1.1-ERRATA')).toBeUndefined();
    expect(newer('ODATA-4.0-PART1-PROTOCOL')).toStrictEqual(['ODATA-4.01-PART1-PROTOCOL']);
  });
});

it('names no later version of another part of the same specification', async () => {
  const second = approvalRow('Akoma Ntoso Version 2.0');
  const first = changed(
    changed(changed(second, '2.0', '1.0'), 'Part 2: Specifications', 'Part 1: XML Vocabulary'),
    'part2-specs',
    'part1-vocabulary',
  );
  const entries = await load([first, second]);
  expect(entry(entries, 'AKN-CORE-2.0-PART2-SPECS').version).toBe('2.0');
  expect(entry(entries, 'AKN-CORE-1.0-PART1-VOCABULARY').newerInSeries).toBeUndefined();
});

describe('a specification that went into another one', () => {
  it('names the later versions of that one', async () => {
    const [row = ''] = approvalRows('series').filter((each) => each.includes('"MQTT Version 5.0"'));
    const base = changed(row, 'mqtt', 'pkcs11-base');
    const whole = changed(changed(row, 'mqtt', 'pkcs11-spec'), '5.0', '5.1');
    const entries = await load([base, whole]);
    expect(entry(entries, 'PKCS11-BASE-5.0').newerInSeries).toStrictEqual(['PKCS11-SPEC-5.1']);
    expect(entry(entries, 'PKCS11-SPEC-5.1').newerInSeries).toBeUndefined();
  });
});

describe('a name that ends in -spec', () => {
  it('is in the series of the names that don’t', async () => {
    const row = approvalRow('ebXML Business Process');
    const later = changed(changed(row, '2.0.4-Spec-os', '2.1'), 'v2.0.4', 'v2.1');
    const entries = await load([row, later]);
    expect(entry(entries, 'EBXMLBP-2.0.4-SPEC')).toMatchObject({
      series: 'EBXMLBP',
      newerInSeries: ['EBXMLBP-2.1'],
    });
    expect(entry(entries, 'EBXMLBP-2.1')).toMatchObject({ series: 'EBXMLBP', seriesDefault: true });
  });

  it('keeps the rest of its name', async () => {
    const entries = await load([approvalRow('eXtensible Access')]);
    expect(entry(entries, 'XACML-3.0-CORE-SPEC').series).toBe('XACML-CORE-SPEC');
  });
});

describe('versions', () => {
  it.each([
    ['XACML-3.0-RBAC-1.0', '1.0'],
    ['XACML-3.0-CORE-SPEC', '3.0'],
    ['SSTC-SAML-ATTRIBUTE-KERBEROS', '1.0'],
    ['EBXMLBP-2.0.4-SPEC', '2.0.4'],
    // "Subject-based Profiles for SAML V1.1 Assertions" has none of its own.
    ['SSTC-SAML1-PROFILES-ASSERTION-SUBJECT', undefined],
    ['PLCS-DEXLIB', undefined],
  ])('of %s: %s', async (id, version) => {
    expect(entry(await load(allRows()), id).version).toBe(version);
  });
});

describe('the corrections of a standard', () => {
  it('are a document of their own, which is no version of the standard', async () => {
    const file = `${DOCS}/ws-sx/ws-trust/v1.3/errata01/os/ws-trust-1.3-errata01-os.html`;
    expect(entry(await load(approvalRows('errata')), 'WS-TRUST-1.3-ERRATA01')).toStrictEqual({
      id: 'WS-TRUST-1.3-ERRATA01',
      body: 'oasis',
      title: 'WS-Trust v1.3',
      abstract:
        'Defines extensions that build on [WS-Security] to provide a framework for requesting and issuing security tokens, and to broker trust relationships.',
      version: '1.3',
      published: '2007-03-01',
      status: 'Approved Errata 01',
      aliases: ['ws-trust-1.3-errata01-os'],
      url: file,
      textUrl: file,
      indexable: true,
    });
  });

  it.each([
    // Its text is that of 2007.
    ['WS-TRUST-1.3', 'OASIS Standard', ['WS-TRUST-1.3-ERRATA01']],
    ['CSAF-2.0', 'OASIS Standard', ['CSAF-2.0-ERRATA01']],
    ['WEBCGM-2.0', 'OASIS Standard', ['WEBCGM-2.0-ERRATA-02']],
    // One list for all the parts.
    ['OPENDOCUMENT-1.4-PART1-INTRODUCTION', 'OASIS Standard', ['OPENDOCUMENT-1.4-ERRATA01']],
    ['OPENDOCUMENT-1.4-PART2-PACKAGES', 'OASIS Standard', ['OPENDOCUMENT-1.4-ERRATA01']],
    // These have their corrections in the text.
    ['WS-TRUST-1.4', 'OASIS Standard incorporating Approved Errata 01', undefined],
    ['XACML-3.0-CORE-SPEC', 'OASIS Standard incorporating Approved Errata 01', undefined],
    ['MQTT-3.1.1', 'OASIS Standard incorporating Approved Errata 01', undefined],
    // These have none.
    ['MQTT-5.0', 'OASIS Standard', undefined],
    ['CAP-1.2', 'OASIS Standard', undefined],
  ])('stand beside %s unless its text has them', async (id, status, updatedBy) => {
    const found = entry(await load(allRows()), id);
    expect([found.status, found.updatedBy]).toStrictEqual([status, updatedBy]);
  });

  it('stand beside a text that has only the ones before them', async () => {
    const row = changed(approvalRow('WS-Trust v1.4'), '-errata01-os.', '-errata02-os.');
    const entries = await load([row]);
    expect([...entries.keys()]).toContain('WS-TRUST-1.4-ERRATA02');
    expect(entry(entries, 'WS-TRUST-1.4')).toMatchObject({
      status: 'OASIS Standard incorporating Approved Errata 01',
      updatedBy: ['WS-TRUST-1.4-ERRATA02'],
    });
  });

  it('leave a standard without its text an entry with a link', async () => {
    const entries = await load(approvalRows('errata'));
    expect(entry(entries, 'CAP-1.1')).toStrictEqual({
      id: 'CAP-1.1',
      body: 'oasis',
      title: 'Common Alerting Protocol v1.1',
      abstract: expect.stringMatching(/^General format for exchanging all-hazard .* experience\.$/),
      group: 'emergency',
      version: '1.1',
      series: 'CAP',
      newerInSeries: ['CAP-1.2'],
      updatedBy: ['CAP-1.1-ERRATA'],
      published: '2005-10-01',
      status: 'OASIS Standard',
      aliases: [],
      url: 'https://www.oasis-open.org/committees/download.php/15135/emergency-CAPv1.1-Corrected_DOM.pdf',
      indexable: false,
    });
    expect(entry(entries, 'CAP-1.1-ERRATA')).toMatchObject({
      textUrl: `${DOCS}/emergency/cap/v1.1/errata/approved/CAP-v1.1-errata.html`,
    });
    const odf = entry(entries, 'OPENDOCUMENT-1.0');
    expect(odf).toMatchObject({
      status: 'OASIS Standard',
      series: 'OPENDOCUMENT',
      updatedBy: ['OPENDOCUMENT-1.0-ERRATA-02'],
      url: 'https://www.oasis-open.org/committees/download.php/12572/OpenDocument-v1.0-os.pdf',
      indexable: false,
    });
    expect(odf).not.toHaveProperty('textUrl');
  });

  it('make no such entry of a standard whose parts are read', async () => {
    const lines = approvalRow('Open Document Format').split('\n');
    const isErrata = (line: string) => line.includes('/errata01/os/');
    const first = lines.findIndex((line) => line.includes('/os/part1-introduction/'));
    const rest = lines.filter((line) => !isErrata(line) || line.includes('Cite as'));
    // The list of the corrections stands above the parts.
    const row = rest.toSpliced(first, 0, ...lines.filter(isErrata).slice(0, 4)).join('\n');
    expect(await idsOf([row])).toStrictEqual([
      'OPENDOCUMENT-1.4-ERRATA01',
      'OPENDOCUMENT-1.4-PART1-INTRODUCTION',
      'OPENDOCUMENT-1.4-PART2-PACKAGES',
    ]);
  });

  it('leave it none when another approval has its text', async () => {
    const cap11 = approvalRow('Common Alerting Protocol v1.1');
    const text = changed(approvalRow('Common Alerting Protocol v1.2'), 'v1.2', 'v1.1');
    const url = `${DOCS}/emergency/cap/v1.1/CAP-v1.1-os.html`;
    for (const rows of [
      [cap11, text],
      [text, cap11],
    ]) {
      const entries = listedIn(await loadPage(listPage(rows))).filter(({ id }) => id === 'CAP-1.1');
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({ url, textUrl: url, updatedBy: ['CAP-1.1-ERRATA'] });
    }
  });

  it('give the parts of SAML 2.0 the date of their approval', async () => {
    const saml = (entries: ReadonlyMap<string, ListedEntry>) =>
      [...entries.values()].filter(({ id }) => /^SAML-[A-Z-]+-2\.0$/.test(id));
    const listed = saml(await load([approvalRow('Security Assertion')]));
    expect(listed).toHaveLength(8);
    for (const part of listed) {
      expect(part).toMatchObject({
        published: '2005-03-01',
        updatedBy: ['SSTC-SAML-APPROVED-ERRATA-2.0'],
        seriesDefault: true,
      });
    }
    const alone = saml(await load([]));
    expect(alone).toHaveLength(8);
    expect(alone.some((part) => 'published' in part || 'updatedBy' in part)).toBe(false);
  });

  // The committee never approved this list, and no text has its corrections merged in.
  it('stand beside WS-Reliability 1.1, as a draft', async () => {
    const entries = await load([approvalRow('WS-Reliability')]);
    expect(entry(entries, 'WSRM-WS_RELIABILITY-1.1-ERRATA-CD1.0').status).toBe(
      'Committee Draft 1.0',
    );
    expect(entry(entries, 'WSRM-WS_RELIABILITY-1.1-SPEC').updatedBy).toStrictEqual([
      'WSRM-WS_RELIABILITY-1.1-ERRATA-CD1.0',
    ]);
  });
});

describe('an approval without a file that is read', () => {
  it('is an entry with a link, whose id is its title', async () => {
    const entries = await load(approvalRows('links'));
    expect(entry(entries, 'RELAX-NG-COMPACT-SYNTAX')).toMatchObject({
      id: 'RELAX-NG-COMPACT-SYNTAX',
      body: 'oasis',
      title: 'RELAX NG Compact Syntax',
      abstract: 'Specifies a compact, non-XML syntax for [RELAX NG].',
      published: '2002-11-01',
      status: 'Committee Specification',
      aliases: ['relax-ng'],
      url: 'https://www.oasis-open.org/committees/relax-ng/compact-20021121.html',
      indexable: false,
    });
    expect(entry(entries, 'CUSTOMER-INFORMATION-QUALITY-SPECIFICATIONS-3.0')).toMatchObject({
      version: '3.0',
      status: 'Committee Specification 02',
      aliases: ['ciq-v1.0'],
      url: 'https://www.oasis-open.org/committees/download.php/29877/OASIS%20CIQ%20V3.0%20CS02.zip',
    });
  });

  it('drops OASIS’s own number from its title, and keeps the title as an alias', async () => {
    const entries = await load(approvalRows('links'));
    const id = 'EXTENSIBLE-ACCESS-CONTROL-MARKUP-LANGUAGE-XACML-1.0';
    expect(entry(entries, id)).toMatchObject({
      title: 'Extensible Access Control Markup Language (XACML) v1.0',
      version: '1.0',
      aliases: ['Extensible Access Control Markup Language (XACML) v1.0 [OASIS 200301]'],
    });
    expect(await idsOf(approvalRows('links'))).toStrictEqual([
      'BUSINESS-CENTRIC-METHODOLOGY-BCM-1.0-SPECIFICATION',
      'COMMON-ALERTING-PROTOCOL-1.0',
      'CUSTOMER-INFORMATION-QUALITY-SPECIFICATIONS-3.0',
      'DOCBOOK-4.1',
      id,
      'RELAX-NG-COMPACT-SYNTAX',
      'RELAX-NG-SPECIFICATION',
      'UNIVERSAL-DESCRIPTION-DISCOVERY-AND-INTEGRATION-3.0.2-UDDI',
      'WSDM-MANAGEMENT-USING-WEB-SERVICES-1.0-WSDM-MOWS',
    ]);
  });

  it('belongs to no series, so that a bare name leads to none', async () => {
    const entries = await load([...approvalRows('links'), ...approvalRows('files')]);
    const [linked, read] = [approvalRows('links'), approvalRows('files')];
    expect([linked.length, read.length]).toStrictEqual([9, 11]);
    for (const id of await idsOf(linked)) {
      const found = entry(entries, id);
      for (const field of ['series', 'seriesDefault', 'textUrl', 'newerInSeries']) {
        expect(found).not.toHaveProperty(field);
      }
      expect(found.indexable).toBe(false);
    }
  });

  it('leads to the first address it links, or to the list itself', async () => {
    const row = approvalRow('RELAX NG Compact');
    const url = async (from: RegExp, to: string) =>
      entry(await load([row.replace(from, to)]), 'RELAX-NG-COMPACT-SYNTAX').url;
    expect(await url(/<p>(Committee Specification)</, '<p><a href="#syntax">$1</a><')).toBe(
      'https://www.oasis-open.org/committees/relax-ng/compact-20021121.html',
    );
    expect(await url(/<a href="[^"]*compact-[^"]*">/g, '<a>')).toBe(LIST_URL);
  });

  // Its row has the class `project_committee-relax-ng`, and a committee is given for every other entry.
  it('names its committee', async () => {
    const entries = await load(approvalRows('links'));
    expect(entry(entries, 'RELAX-NG-COMPACT-SYNTAX').group).toBe('relax-ng');
  });
});

describe('the name in brackets in a citation', () => {
  it.each([
    ['LAYOUT-EXTENSION-1.0', 'CACAO-Layout-Extension-v1.0'],
    // Its brackets are outside the bold text.
    ['BUSINESS-DOCUMENT-NDR-1.1', 'Business-Document-NDR-v1.1'],
    // "[CTAS-v3.0] " ends in a space.
    ['CTAS-3.0', 'CTAS-v3.0'],
    ['CSAF-2.0-ERRATA01', 'csaf-v2.0-errata01'],
  ])('is an alias of %s: %s', async (id, label) => {
    expect(entry(await load(allRows()), id).aliases).toContain(label);
  });

  it('is read where OASIS prints a bracket twice', async () => {
    const row = approvalRow('eXtensible Access');
    expect(row).toContain('[[XACML-V3.0]');
    expect(entry(await load([row]), 'XACML-3.0-CORE-SPEC').aliases).toContain('XACML-V3.0');
  });

  // The titles in these citations are not in italics.
  it('is that of the document’s own citation in OpenDocument 1.4', async () => {
    const entries = await load([approvalRow('Open Document Format')]);
    const labels = (id: string) =>
      entry(entries, id).aliases.filter((name) =>
        /^OpenDocument-v1\.4-(?:part\d|errata01)(?:$|\])/.test(name),
      );
    expect(labels('OPENDOCUMENT-1.4-PART1-INTRODUCTION')).toStrictEqual([
      'OpenDocument-v1.4-part1',
    ]);
    expect(labels('OPENDOCUMENT-1.4-PART2-PACKAGES')).toStrictEqual(['OpenDocument-v1.4-part2']);
  });
});

describe('the standing of a document', () => {
  const newer = (document: string, title: string, version: string, url: string): DocumentRef => ({
    document,
    title,
    url,
    version,
  });

  it.each<[string, string, DocumentRef[], DocumentRef[]]>([
    // OASIS replaces and withdraws nothing, so an older version is current beside the newer one.
    [
      'MQTT-3.1.1',
      'OASIS Standard incorporating Approved Errata 01',
      [],
      [newer('MQTT-5.0', 'MQTT Version 5.0', '5.0', `${DOCS}/mqtt/mqtt/v5.0/os/mqtt-v5.0-os.html`)],
    ],
    // Finished work that is no OASIS Standard.
    ['XACML-3.0-RBAC-1.0', 'Committee Specification 02', [], []],
    [
      'CAP-1.1',
      'OASIS Standard',
      [
        {
          document: 'CAP-1.1-ERRATA',
          title: 'Common Alerting Protocol v1.1',
          url: `${DOCS}/emergency/cap/v1.1/errata/approved/CAP-v1.1-errata.html`,
        },
      ],
      [
        newer(
          'CAP-1.2',
          'Common Alerting Protocol v1.2',
          '1.2',
          `${DOCS}/emergency/cap/v1.2/CAP-v1.2-os.html`,
        ),
      ],
    ],
    ['CALS-TABLE-MODEL-DTD', 'Technical Memorandum', [], []],
  ])('%s, which is a %s', async (id, status, updatedBy, newerInSeries) => {
    const entries = catalogEntries(listedIn(await loadPage(listPage(allRows()))));
    expect(entryIn(entries, id).currency).toStrictEqual({
      isCurrent: true,
      isDraft: false,
      status,
      supersededBy: [],
      updatedBy,
      newerInSeries,
      checkedAt: READ_AT,
    });
  });

  it('is current for every one, and only an unapproved list of corrections is a draft', async () => {
    const entries = [...catalogEntries(listedIn(await loadPage(listPage(allRows())))).values()];
    expect(entries.length).toBeGreaterThan(400);
    const others = entries.filter(
      ({ currency }) => !currency.isCurrent || currency.isDraft !== false,
    );
    expect(
      others.map(({ currency, id }) => [id, currency.isCurrent, currency.isDraft]),
    ).toStrictEqual([['WSRM-WS_RELIABILITY-1.1-ERRATA-CD1.0', true, true]]);
  });
});

describe('resumable committee scan checkpoints', () => {
  const dir = (...names: string[]): FakePage => ({
    body: `<html><body><h1>Index of /</h1><pre><a href="../">../</a>${names.map((name) => `<a href="${name}">${name}</a>`).join('')}</pre></body></html>`,
  });
  const html = (title: string): FakePage => ({
    body: `<html><head><title>${title}</title></head><body></body></html>`,
  });
  const approvedEntry = (slug: string, version: string, id: string): ListedEntry => ({
    id,
    body: 'oasis',
    title: `${slug} Version ${version}`,
    aliases: [],
    status: 'OASIS Standard',
    version,
    series: slug.toUpperCase(),
    url: `${DOCS}/${slug}/${slug}/v${version}/os/${slug}-v${version}-os.html`,
    textUrl: `${DOCS}/${slug}/${slug}/v${version}/os/${slug}-v${version}-os.html`,
    indexable: true,
  });

  const makeSite = () => {
    const base: ListedEntry[] = [
      approvedEntry('spec1', '1.0', 'SPEC1-1.0'),
      approvedEntry('spec2', '1.0', 'SPEC2-1.0'),
      approvedEntry('spec3', '1.0', 'SPEC3-1.0'),
      approvedEntry('spec4', '1.0', 'SPEC4-1.0'),
      approvedEntry('spec5', '1.0', 'SPEC5-1.0'),
      approvedEntry('odata', '4.01', 'ODATA-4.01-PART1-PROTOCOL'),
      approvedEntry('spec7', '1.0', 'SPEC7-1.0'),
    ];
    const pages: Record<string, FakePage> = {};
    for (const slug of ['spec1', 'spec2', 'spec3', 'spec4', 'spec5', 'spec7']) {
      const root = `${DOCS}/${slug}/${slug}/`;
      pages[root] = dir('v1.0/', 'v1.1/');
      pages[`${root}v1.1/`] = dir('csd01/', 'cs01/');
      pages[`${root}v1.1/cs01/`] = dir(`${slug}-v1.1-cs01.html`);
      pages[`${root}v1.1/cs01/${slug}-v1.1-cs01.html`] = html(`${slug} Version 1.1`);
    }
    // Nested multi-part directory tree (past first level) for OData 4.02.
    const odataRoot = `${DOCS}/odata/odata/`;
    pages[odataRoot] = dir('v4.01/', 'v4.02/');
    pages[`${odataRoot}v4.02/`] = dir('csd01/', 'cs01/');
    pages[`${odataRoot}v4.02/cs01/`] = dir('part1-protocol/', 'part2-url-conventions/', 'schemas/');
    pages[`${odataRoot}v4.02/cs01/part1-protocol/`] = dir('odata-v4.02-cs01-part1-protocol.html');
    pages[`${odataRoot}v4.02/cs01/part1-protocol/odata-v4.02-cs01-part1-protocol.html`] = html(
      'OData Version 4.02 Part 1: Protocol',
    );
    pages[`${odataRoot}v4.02/cs01/part2-url-conventions/`] = dir(
      'odata-v4.02-cs01-part2-url-conventions.html',
    );
    pages[
      `${odataRoot}v4.02/cs01/part2-url-conventions/odata-v4.02-cs01-part2-url-conventions.html`
    ] = html('OData Version 4.02 Part 2: URL Conventions');
    return { base, pages };
  };

  it('checkpoints every 5 roots and on transient failure, then resumes skipping finished roots', async () => {
    const { base, pages } = makeSite();
    // Fail on root 7 after root 5 periodic flush and root 6 (nested OData parts) finish.
    const failingPages = {
      ...pages,
      [`${DOCS}/spec7/spec7/`]: { status: 500, body: 'Server Error' },
    };
    const saves: ScannedRoot[][] = [];
    const first = fakeHosts(failingPages);
    await expect(
      loadCommitteeEditions(base, first.io, {
        roots: [],
        save: async (roots) => {
          saves.push(roots.map((item) => ({ ...item, entries: [...item.entries] })));
        },
      }),
    ).rejects.toMatchObject({ data: { reason: 'source_unavailable' } });

    // Periodic flush at 5 roots + error flush with 6 roots (including both nested OData parts).
    expect(saves.map((snapshot) => snapshot.length)).toEqual([5, 6]);
    const saved = saves.at(-1) ?? [];
    expect(
      saved.find((item) => item.root.includes('/odata/'))?.entries.map(({ id }) => id),
    ).toEqual(['ODATA-4.02-PART1-PROTOCOL', 'ODATA-4.02-PART2-URL-CONVENTIONS']);

    // Resume with full pages: roots 1..6 are NOT re-requested, only root 7 is scanned.
    const resumed = fakeHosts(pages);
    const loaded = listedIn(
      await loadCommitteeEditions(base, resumed.io, {
        roots: saved,
        save: async () => undefined,
      }),
    );
    expect(resumed.requests.map(({ url }) => url)).toEqual([
      `${DOCS}/spec7/spec7/`,
      `${DOCS}/spec7/spec7/v1.1/`,
      `${DOCS}/spec7/spec7/v1.1/cs01/`,
      `${DOCS}/spec7/spec7/v1.1/cs01/spec7-v1.1-cs01.html`,
    ]);
    expect(loaded.map(({ id }) => id)).toEqual([
      'SPEC1-1.1',
      'SPEC2-1.1',
      'SPEC3-1.1',
      'SPEC4-1.1',
      'SPEC5-1.1',
      'ODATA-4.02-PART1-PROTOCOL',
      'ODATA-4.02-PART2-URL-CONVENTIONS',
      'SPEC7-1.1',
    ]);
  });

  it('flushes progress on mid-scan abort without writing when aborted before root 1 finishes', async () => {
    const { base, pages } = makeSite();
    // Abort immediately before root 1 finishes: save must NOT be called.
    const emptyAbort = new AbortController();
    emptyAbort.abort(new Error('stopped early'));
    let emptySaves = 0;
    const zero = fakeHosts(pages);
    await expect(
      loadCommitteeEditions(
        base,
        { ...zero.io, signal: emptyAbort.signal },
        {
          roots: [],
          save: async () => {
            emptySaves += 1;
          },
        },
      ),
    ).rejects.toThrow('stopped early');
    expect(emptySaves).toBe(0);

    // Abort after 2 roots finish (below CHECKPOINT_EVERY=5): flushes those 2 roots on abort.
    const controller = new AbortController();
    const { io } = fakeHosts(pages);
    const wrappedIo = {
      ...io,
      signal: controller.signal,
      http: {
        ...io.http,
        async bytes<const R extends HttpRequest>(request: R, scope: CallScope) {
          if (request.url === `${DOCS}/spec3/spec3/`) controller.abort(new Error('shutdown'));
          return io.http.bytes(request, scope);
        },
      },
    };
    const snapshots: ScannedRoot[][] = [];
    await expect(
      loadCommitteeEditions(base, wrappedIo, {
        roots: [],
        save: async (roots) => {
          snapshots.push([...roots]);
        },
      }),
    ).rejects.toThrow('shutdown');
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]?.map(({ root }) => root)).toEqual([
      `${DOCS}/spec1/spec1/`,
      `${DOCS}/spec2/spec2/`,
    ]);
  });

  it('handles base approval changes mid-scan: scans new roots, re-scans upgraded roots, drops removed roots, and skips newly approved ids', async () => {
    const { pages } = makeSite();
    const checkpoint: ScannedRoot[] = [
      // Kept: same root and same latest version 1.0.
      {
        root: `${DOCS}/spec1/spec1/`,
        latest: '1.0',
        entries: [
          {
            ...approvedEntry('spec1', '1.1', 'SPEC1-1.1'),
            status: 'Committee Specification 01',
            indexable: false,
          },
        ],
      },
      // Upgraded in base (1.0 -> 1.1): must be re-scanned, dropping stale 1.1 entry.
      {
        root: `${DOCS}/spec2/spec2/`,
        latest: '1.0',
        entries: [
          {
            ...approvedEntry('spec2', '1.1', 'SPEC2-1.1'),
            status: 'Committee Specification 01',
            indexable: false,
          },
        ],
      },
      // Removed from base: must be omitted from final entries.
      {
        root: `${DOCS}/removed/removed/`,
        latest: '1.0',
        entries: [
          {
            ...approvedEntry('removed', '1.1', 'REMOVED-1.1'),
            status: 'Committee Specification 01',
            indexable: false,
          },
        ],
      },
    ];
    // New root `spec8` added mid-scan; `spec2` upgraded to approved 1.1 (with 1.2 committee draft); `spec1` already has SPEC1-1.1 approved separately.
    const nextBase: ListedEntry[] = [
      approvedEntry('spec1', '1.0', 'SPEC1-1.0'),
      approvedEntry('spec1', '1.1', 'SPEC1-1.1'),
      approvedEntry('spec2', '1.1', 'SPEC2-1.1'),
      approvedEntry('spec8', '1.0', 'SPEC8-1.0'),
    ];
    const updatedPages: Record<string, FakePage> = {
      ...pages,
      [`${DOCS}/spec1/spec1/`]: dir('v1.0/', 'v1.1/'),
      [`${DOCS}/spec2/spec2/`]: dir('v1.0/', 'v1.1/', 'v1.2/'),
      [`${DOCS}/spec2/spec2/v1.2/`]: dir('csd01/'),
      [`${DOCS}/spec2/spec2/v1.2/csd01/`]: dir('spec2-v1.2-csd01.html'),
      [`${DOCS}/spec2/spec2/v1.2/csd01/spec2-v1.2-csd01.html`]: html('spec2 Version 1.2'),
      [`${DOCS}/spec8/spec8/`]: dir('v1.0/', 'v1.1/'),
      [`${DOCS}/spec8/spec8/v1.1/`]: dir('cs01/'),
      [`${DOCS}/spec8/spec8/v1.1/cs01/`]: dir('spec8-v1.1-cs01.html'),
      [`${DOCS}/spec8/spec8/v1.1/cs01/spec8-v1.1-cs01.html`]: html('spec8 Version 1.1'),
    };
    const { io, requests } = fakeHosts(updatedPages);
    const loaded = listedIn(
      await loadCommitteeEditions(nextBase, io, {
        roots: checkpoint,
        save: async () => undefined,
      }),
    );
    // spec1 upgraded to 1.1 -> re-scanned (no newer folder > 1.1), spec2 upgraded -> re-scanned (finds 1.2), spec8 new -> scanned (finds 1.1), removed -> dropped.
    expect(loaded.map(({ id }) => id)).toEqual(['SPEC2-1.2', 'SPEC8-1.1']);
    expect(requests.some(({ url }) => url.includes('/removed/'))).toBe(false);
  });
});
