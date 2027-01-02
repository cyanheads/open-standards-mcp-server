/**
 * @fileoverview Checking citations in bulk, called as a client calls it: every outcome and what it tells the caller to do, the section a citation names and where its text is now, and what people paste.
 * @module tests/mcp-server/tools/definitions/standards-get-documents.tool
 */

import '../tool-env.js';

import { mkdirSync } from 'node:fs';
import type { CoreServices } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, onTestFinished } from 'vitest';
import { standardsCompareVersions } from '../../../../src/mcp-server/tools/definitions/standards-compare-versions.tool.js';
import { standardsFindDefinitions } from '../../../../src/mcp-server/tools/definitions/standards-find-definitions.tool.js';
import { standardsGetDocuments } from '../../../../src/mcp-server/tools/definitions/standards-get-documents.tool.js';
import { standardsGetSections } from '../../../../src/mcp-server/tools/definitions/standards-get-sections.tool.js';
import { standardsListRequirements } from '../../../../src/mcp-server/tools/definitions/standards-list-requirements.tool.js';
import { standardsSearchDocuments } from '../../../../src/mcp-server/tools/definitions/standards-search-documents.tool.js';
import { standardsSearchSections } from '../../../../src/mcp-server/tools/definitions/standards-search-sections.tool.js';
import { createServices, getServices } from '../../../../src/services/services.js';
import { type Input, lookUp, outcomes } from '../look-up.js';
import { call, refusal } from '../read-back.js';
import { alone, PLACES } from '../read-sections.js';
import { shelf } from '../shelf.js';
import { FOLDER } from '../tool-env.js';
import {
  type FakeList,
  type FakeLists,
  listed,
  section,
  silence,
  startTools,
  stopTools,
  textOf,
} from '../tool-world.js';

const BY_TITLE = 'Search by title with standards_search_documents.';
const OUTLINE =
  'Call again with include: ["outline"] and a larger outline_depth to see every section.';

/** Looks up one reference and gives its row. */
async function one(reference: string, more: Partial<Input> = {}) {
  const got = await lookUp({ references: [reference], ...more });
  const [row] = got.s.references;
  if (!row || got.s.references.length > 1) throw new Error('One row was expected.');
  return { ...got, row };
}

describe('a reference', () => {
  it('has the standing of its document, the section it cites, and where that is now', async () => {
    const lists = shelf();
    const [, , old] = lists['ietf-rfc']?.entries ?? [];
    Object.assign(old ?? {}, { authors: ['R. Fielding', 'J. Gettys'] });
    await startTools(lists);

    const { notice, s, text } = await lookUp({ references: [' RFC 2616 §10.5.4 '] });

    expect(notice).toEqual([]);
    expect(s).toEqual({
      references: [
        {
          reference: 'RFC 2616 §10.5.4',
          outcome: 'found',
          documents: ['RFC2616'],
          is_current: false,
          is_draft: false,
          section: {
            document: 'RFC2616',
            section: '10.5.4',
            heading: '503 Service Unavailable',
            url: 'https://text.test/#section-10.5.4',
            withdrawn: false,
            current_sections: [
              {
                document: 'RFC9110',
                section: '15.6.4',
                heading: '503 Service Unavailable',
                url: 'https://text.test/#section-15.6.4',
                matched_by: 'heading',
              },
            ],
          },
        },
      ],
      documents: [
        {
          id: 'RFC2616',
          title: 'Hypertext Transfer Protocol -- HTTP/1.1',
          body: 'ietf',
          version: '1999-06',
          published: '1999-06',
          url: 'https://www.rfc-editor.org/info/rfc2616',
          text: 'indexed',
          currency: {
            is_current: false,
            is_draft: false,
            status: 'Draft Standard',
            superseded_by: [
              {
                document: 'RFC9110',
                title: 'HTTP Semantics',
                url: 'https://www.rfc-editor.org/info/rfc9110',
                via: ['RFC7231'],
              },
            ],
            updated_by: [],
            newer_in_series: [],
            checked_at: '2026-12-24T12:00:00.000Z',
          },
          attribution: 'Hypertext Transfer Protocol -- HTTP/1.1. RFC2616. R. Fielding, J. Gettys.',
          licence: 'IETF Trust Legal Provisions',
          licence_url: 'https://trustee.ietf.org/license-info',
          authors: ['R. Fielding', 'J. Gettys'],
          citation:
            'R. Fielding, J. Gettys. Hypertext Transfer Protocol -- HTTP/1.1. RFC2616. IETF, 1999-06. https://www.rfc-editor.org/info/rfc2616',
        },
      ],
      deferred: [],
    });
    expect(text.split('\n').slice(0, 5)).toEqual(
      [
        '**reference** `RFC 2616 §10.5.4`',
        '',
        '- outcome: found · documents: `RFC2616` · is\\_current: false · is\\_draft: false',
        '- section: `RFC2616` § `10.5.4`: [503 Service Unavailable](<https://text.test/#section-10.5.4>) · withdrawn: false',
        '- current_sections: `RFC9110` § `15.6.4`: [503 Service Unavailable](<https://text.test/#section-15.6.4>) · matched_by: heading',
      ].map((each) => each.replaceAll('\\_', '_')),
    );
  });

  it('that fails is a row like any other, and each says what to do', async () => {
    await startTools(shelf());
    const tooLong = `RFC 9110 ${'and so on '.repeat(50)}`.trim();
    const rows: [reference: string, outcome: string, documents: string[], guidance?: string][] = [
      ['RFC 9110', 'found', ['RFC9110']],
      [
        'RFC 26',
        'never_issued',
        [],
        `The RFC Editor lists this number as never issued. ${BY_TITLE}`,
      ],
      [
        'ISO 27001 §5.2',
        'not_covered',
        [],
        'This server does not carry ISO documents. standards_list_reference with topic bodies lists what it covers.',
      ],
      [
        'RFC 99999',
        'not_found',
        [],
        `The RFC index has no RFC 99999. The highest it lists is 9110, and numbers are assigned before they are published. ${BY_TITLE}`,
      ],
      ['the teapot thing', 'not_found', [], BY_TITLE],
      ['§ 7', 'not_found', [], BY_TITLE],
      [tooLong, 'not_found', [], 'Pass one citation at a time, in 500 characters at most.'],
      ['RFC 2119 and RFC 8174', 'ambiguous', [], 'Pass one of the candidate ids.'],
      ['RFC 9110 §15.6.9', 'section_not_found', ['RFC9110'], OUTLINE],
      [
        'RFC 9110 §15.6.4 and §9.2',
        'section_not_found',
        ['RFC9110'],
        `Cite one section in each reference, or pass them all to standards_get_sections in sections. ${OUTLINE}`,
      ],
      [
        'WCAG 2.2 as of 2020',
        'not_found',
        [],
        'This server lists no version 2020-12-31. It lists 2024-12-12, 2023-10-05.',
      ],
      ['BCP 14', 'found', ['RFC2119', 'RFC8174']],
      ['RFC 9110 §10.2.3', 'found', ['RFC9110']],
    ];

    const { s } = await lookUp({ references: rows.map(([reference]) => reference) });

    expect(
      s.references.map(({ documents, guidance, outcome, reference }) =>
        guidance === undefined
          ? [reference, outcome, documents]
          : [reference, outcome, documents, guidance],
      ),
    ).toEqual(rows);
    // One card for each document, however often it is named, in the order of the references.
    expect(s.documents.map(({ id }) => id)).toEqual(['RFC9110', 'RFC2119', 'RFC8174']);
    const by = Object.fromEntries(s.references.map((row) => [row.reference, row]));
    expect(by['RFC 2119 and RFC 8174']?.candidates).toEqual([
      {
        id: 'RFC2119',
        title: 'Key words for use in RFCs to Indicate Requirement Levels',
        status: 'Best Current Practice',
        url: 'https://www.rfc-editor.org/info/rfc2119',
      },
      expect.objectContaining({ id: 'RFC8174' }),
    ]);
    expect(by['RFC 9110 §15.6.9']?.nearest).toEqual([
      { section: '15.6.4', heading: '503 Service Unavailable' },
      { section: '15.6', heading: 'Server Error 5xx' },
    ]);
    expect(by['RFC 9110 §15.6.4 and §9.2']?.nearest?.[0]?.section).toBe('15.6.4');
    for (const row of s.references) {
      expect('nearest' in row).toBe(row.outcome === 'section_not_found');
      expect('is_current' in row).toBe(row.documents.length > 0);
    }
  });

  it('leads on: candidates, versions, and near sections can be cited themselves', async () => {
    await startTools(shelf());
    const { s } = await lookUp({
      references: ['RFC 2119 and RFC 8174', 'RFC 9110 §15.6.9', 'WCAG 2.2 as of 2020', 'BCP 14'],
    });
    const [several, near, , group] = s.references;
    const next = [
      ...(several?.candidates ?? []).map(({ id }) => id),
      ...(near?.nearest ?? []).map((each) => `${near?.documents[0]} §${each.section}`),
      'WCAG 2.2 as of 2023-10-05',
      ...(group?.documents ?? []),
    ];
    expect(next).toHaveLength(2 + 2 + 1 + 2);
    const again = await lookUp({ references: next });
    // An id that comes twice is one reference.
    expect(outcomes(again)).toEqual([
      ['found', 'RFC2119'],
      ['found', 'RFC8174'],
      ['found', 'RFC9110'],
      ['found', 'RFC9110'],
      ['found', 'WCAG22'],
    ]);
  });

  it('that nothing matches leads to a search whose ids can be cited', async () => {
    await startTools(shelf());
    const { row } = await one('the teapot protocol');
    expect(row).toMatchObject({ outcome: 'not_found', guidance: BY_TITLE });
    const { s } = await call(standardsSearchDocuments, { query: 'teapot', statuses: ['Expired'] });
    expect((await one(s.results[0]?.id ?? '')).row).toMatchObject({
      outcome: 'found',
      documents: ['draft-smith-quantum-teapot'],
      is_current: false,
      is_draft: true,
    });
  });

  it('names the documents that are close to a version nobody has', async () => {
    const lists = shelf();
    Object.assign(lists.oasis ?? {}, {
      groups: [],
      entries: [
        listed('oasis', 'MQTT-5.0', 'MQTT Version 5.0', {
          series: 'MQTT',
          seriesDefault: true,
          version: '5.0',
        }),
        listed('oasis', 'MQTT-3.1.1', 'MQTT Version 3.1.1', { series: 'MQTT', version: '3.1.1' }),
      ],
    });
    await startTools(lists);
    const { row } = await one('MQTT 3.1');
    expect(row).toMatchObject({
      outcome: 'not_found',
      documents: [],
      guidance:
        'This server lists no version 3.1. Pass one of the candidate ids if it is the one meant.',
    });
    expect(row.candidates?.map(({ id }) => id).toSorted()).toEqual(['MQTT-3.1.1', 'MQTT-5.0']);
  });

  it('by a name goes to the document in force and names the one set aside', async () => {
    const lists = shelf();
    Object.assign(lists.w3c ?? {}, {
      entries: [listed('w3c', 'w3c-encoding', 'Encoding', { status: 'Retired' })],
    });
    lists.whatwg = {
      bodies: ['whatwg'],
      entries: [listed('whatwg', 'whatwg-encoding', 'Encoding Standard')],
    };
    await startTools(lists);
    const { row } = await one('Encoding');
    expect(row).toEqual({
      reference: 'Encoding',
      outcome: 'found',
      documents: ['whatwg-encoding'],
      is_current: true,
      is_draft: false,
      also_named: ['w3c-encoding'],
    });
  });

  it('to several documents is current only when all of them are', async () => {
    const lists = shelf();
    const rfcs = lists['ietf-rfc'] as FakeList;
    rfcs.entries = [
      listed('ietf', 'RFC1', 'One'),
      listed('ietf', 'RFC2', 'Two', { supersededBy: ['RFC1'] }),
      listed('ietf', 'RFC3', 'Three', { status: 'Strange' }),
    ];
    rfcs.groups = [
      { id: 'BCP1', members: ['RFC1', 'RFC2'] },
      { id: 'BCP2', members: ['RFC1', 'RFC3'] },
      { id: 'BCP3', members: ['RFC3', 'RFC2'] },
    ];
    await startTools(lists);
    const { notice, s } = await lookUp({ references: ['BCP 1', 'BCP 2', 'BCP 3'] });
    expect(s.references.map(({ is_current, is_draft }) => [is_current, is_draft])).toEqual([
      [false, false],
      [undefined, undefined],
      [false, undefined],
    ]);
    expect(notice).toEqual([
      '"Strange" is not a status this server knows, so it does not say whether RFC3 is current or a draft.',
    ]);
  });
});

describe('a cited section', () => {
  it('that fits several gives the first and names the rest', async () => {
    const same = Array.from({ length: 7 }, (_, i) =>
      section(`${i + 1}`, 'Notes', [`Of ${i + 1}.`]),
    );
    await startTools(alone(textOf('RFC1', same)));
    const { row } = await one('RFC 1 §Notes');
    expect(row).toMatchObject({
      section: { section: '1' },
      guidance:
        '7 sections of RFC1 fit this address: 1, 2, 3, 4, 5, and 2 more. standards_get_sections reads them all.',
    });
    const { s } = await call(standardsGetSections, { document: 'RFC 1 §Notes' });
    expect(s.sections).toHaveLength(7);
  });

  it('is the one around the block that is cited', async () => {
    await startTools(alone(PLACES()));
    const { s } = await lookUp({
      references: ['RFC 1 #ipv4-number-parser', 'RFC 1 §Overview', 'RFC 1 example 3', 'RFC 1 §A.1'],
    });
    expect(s.references.map(({ guidance, section: at }) => [at?.section, guidance])).toEqual([
      ['2.1', undefined],
      [
        '2.2',
        '2 sections of RFC1 fit this address: 2.2 and 3.1. standards_get_sections reads them all.',
      ],
      ['2.2', undefined],
      ['A.1', undefined],
    ]);
  });

  it('of a control that was withdrawn has the places its publisher names', async () => {
    const entry = listed('nist', 'SP800-53r5', 'Security and Privacy Controls', {
      series: 'SP800-53',
      seriesDefault: true,
      version: '5',
    });
    const sections = [
      section('ac-3.6', 'Protection of User Information', [], {
        withdrawn: true,
        replacedBy: [{ document: 'SP800-53r5', section: 'mp-4' }],
      }),
      section('mp-4', 'Media Storage', ['Store it.']),
    ];
    await startTools({
      nist: {
        bodies: ['nist'],
        entries: [entry],
        detail: async () => entry,
        texts: { 'SP800-53r5': textOf('SP800-53r5', sections, { version: '5.2.0' }) },
      },
    });
    const { notice, s } = await lookUp({ references: ['SP 800-53 AC-3(6)', 'SP 800-53 MP-4'] });
    expect(s.references).toMatchObject([
      {
        is_current: true,
        section: {
          section: 'ac-3.6',
          withdrawn: true,
          current_sections: [{ section: 'mp-4', matched_by: 'publisher' }],
        },
      },
      { section: { section: 'mp-4', withdrawn: false } },
    ]);
    expect(s.references[1]?.section).not.toHaveProperty('current_sections');
    expect(notice).toEqual([]);
  });

  it('has an empty list when nothing pairs with it, and none when nothing came after it', async () => {
    await startTools(shelf());
    const { s } = await lookUp({ references: ['RFC 2616 §10', 'RFC 9110 §15.6.4'] });
    const [old, current] = s.references;
    expect(old?.section).toMatchObject({ section: '10', current_sections: [] });
    expect(current?.section).toMatchObject({ section: '15.6.4' });
    expect(current?.section).not.toHaveProperty('current_sections');
  });

  /** A name for two documents, of which both have a section 1. */
  const saml = (bindings: NonNullable<FakeList['texts']>[string]): FakeLists => {
    const lists = shelf();
    Object.assign(lists.oasis?.texts ?? {}, {
      'SAML-CORE-2.0': textOf('SAML-CORE-2.0', [
        section('1', 'Introduction', ['Of the core.']),
        section('2.5.1', 'Element Conditions', ['Conditions.']),
      ]),
      'SAML-BINDINGS-2.0': bindings,
    });
    return lists;
  };
  const BINDINGS = () =>
    textOf('SAML-BINDINGS-2.0', [section('1', 'Introduction', ['Of the bindings.'])]);

  it('of a name for several documents is looked for in each', async () => {
    await startTools(saml(BINDINGS()));
    const { s } = await lookUp({
      references: ['SAML 2.0 §2.5.1', 'SAML 2.0 §1', 'SAML 2.0 §9', 'SAML 2.0'],
    });
    expect(s.references).toMatchObject([
      { outcome: 'found', documents: ['SAML-CORE-2.0'], section: { document: 'SAML-CORE-2.0' } },
      {
        outcome: 'ambiguous',
        documents: [],
        guidance: 'Pass one of the candidate ids.',
        candidates: [{ id: 'SAML-CORE-2.0' }, { id: 'SAML-BINDINGS-2.0' }],
      },
      {
        outcome: 'section_not_found',
        documents: ['SAML-CORE-2.0', 'SAML-BINDINGS-2.0'],
        nearest: [],
      },
      { outcome: 'found', documents: ['SAML-CORE-2.0', 'SAML-BINDINGS-2.0'] },
    ]);
  });

  it('is not settled by one of several while another could not be read', async () => {
    await startTools(
      saml(() => {
        throw silence('SAML-BINDINGS-2.0');
      }),
    );
    const { row } = await one('SAML 2.0 §2.5.1');
    expect(row).toMatchObject({
      outcome: 'section_not_checked',
      documents: ['SAML-CORE-2.0', 'SAML-BINDINGS-2.0'],
      guidance: 'It could not be read from OASIS. Call again in a minute.',
    });
  });

  it('is settled by the others when one has no text', async () => {
    await startTools(saml({ state: 'unreadable', why: 'no_text' }));
    const { notice, s } = await lookUp({ references: ['SAML 2.0 §2.5.1', 'SAML 2.0 §9'] });
    expect(outcomes({ s } as never)).toEqual([
      ['found', 'SAML-CORE-2.0'],
      ['section_not_found', 'SAML-CORE-2.0', 'SAML-BINDINGS-2.0'],
    ]);
    expect(notice).toEqual([
      'SAML-BINDINGS-2.0 has no text this server can read: the publisher offers none in a form it reads. Open the link.',
    ]);
  });
});

describe('a version', () => {
  const contrast = (day: string) =>
    textOf(
      'WCAG22',
      [section('1.4.11', 'Non-text Contrast', ['Words.'], { conformanceLevel: 'AA' })],
      {
        version: day,
      },
    );
  const wcag = () => {
    const lists = shelf();
    Object.assign(lists.w3c?.texts ?? {}, {
      WCAG22: contrast('2024-12-12'),
      'WCAG22@2023-10-05': contrast('2023-10-05'),
    });
    return lists;
  };

  it('that is not the latest is named, is not current, and has a card of its own', async () => {
    await startTools(wcag());
    const { s } = await lookUp({
      references: ['WCAG 2.2 as of 2023-12 SC 1.4.11', 'WCAG 2.2 as of 2025', 'WCAG 2.2'],
    });
    expect(s.references).toMatchObject([
      {
        outcome: 'found',
        documents: ['WCAG22'],
        version: '2023-10-05',
        is_current: false,
        section: { current_sections: [{ document: 'WCAG22', section: '1.4.11' }] },
      },
      { outcome: 'found', documents: ['WCAG22'], is_current: true },
      { outcome: 'found', documents: ['WCAG22'], is_current: true },
    ]);
    expect(s.references[1]).not.toHaveProperty('version');
    expect(
      s.documents.map(({ citation, published, version }) => [published, version, citation]),
    ).toEqual([
      [
        '2023-10-05',
        '2023-10-05',
        'Web Content Accessibility Guidelines (WCAG) 2.2. WCAG22. W3C, 2023-10-05. https://www.w3.org/TR/2023/REC-WCAG22-20231005/',
      ],
      [
        '2024-12-12',
        // Nothing asked for its text, so this is the version that W3C prints.
        '2.2',
        'Web Content Accessibility Guidelines (WCAG) 2.2. WCAG22, version 2.2. W3C, 2024-12-12. https://www.w3.org/TR/WCAG22/',
      ],
    ]);
    // The row's version is one that the other tool takes.
    const { s: old } = await call(standardsGetSections, {
      document: 'WCAG22',
      version: s.references[0]?.version,
      sections: ['1.4.11'],
    });
    expect(old.version).toBe('2023-10-05');
  });

  // A section of a text that is in force never went anywhere: its row must not say "current_sections: not checked." because of the older version's card.
  it('does not make a section of the latest text look unchecked', async () => {
    await startTools(wcag());
    // `lookUp()` compares each row with `content[]`.
    const { s } = await lookUp({ references: ['WCAG 2.2 SC 1.4.11', 'WCAG 2.2 as of 2023-12'] });
    expect(s.references.map(({ is_current }) => is_current)).toEqual([true, false]);
  });

  const controls = (text: NonNullable<FakeList['texts']>[string]): FakeLists => {
    const entry = listed('nist', 'SP800-53r5', 'Security and Privacy Controls', {
      series: 'SP800-53',
      seriesDefault: true,
      version: '5',
    });
    return {
      nist: {
        bodies: ['nist'],
        entries: [entry],
        detail: async () => entry,
        texts: { 'SP800-53r5': text },
      },
    };
  };
  const TEXT = () =>
    textOf('SP800-53r5', [section('ac-1', 'Policy', ['Words.'])], {
      version: '5.2.0',
      statusText: 'September 2020, with updates',
    });

  it('that only the text shows is compared with the text', async () => {
    await startTools(controls(TEXT()));
    const { s } = await lookUp({
      references: ['SP 800-53', 'SP 800-53 Rev. 5.2.0', 'SP 800-53 Rev. 5.1.1 AC-1'],
    });
    expect(outcomes({ s } as never)).toEqual([
      ['found', 'SP800-53r5'],
      ['found', 'SP800-53r5'],
      ['not_found'],
    ]);
    expect(s.references[2]).toMatchObject({
      guidance: 'This server lists no version 5.1.1. It lists 5.2.0.',
      candidates: [{ id: 'SP800-53r5' }],
    });
    // Two spellings of one text have one card, with what the text says of itself.
    expect(s.documents).toMatchObject([
      { id: 'SP800-53r5', version: '5.2.0', status_text: 'September 2020, with updates' },
    ]);
  });

  it.each<[string, NonNullable<FakeList['texts']>[string], string]>([
    [
      'failed',
      () => {
        throw silence('NIST');
      },
      'It could not be read from its publisher. Call again in a minute.',
    ],
    [
      'has no text',
      { state: 'unreadable', why: 'no_text' },
      'It has no text this server can read.',
    ],
  ])('is not said to be missing when the text %s', async (_name, text, guidance) => {
    await startTools(controls(text));
    const { row } = await one('SP 800-53 Rev. 5.2.0');
    expect(row).toEqual({
      reference: 'SP 800-53 Rev. 5.2.0',
      outcome: 'unavailable',
      documents: [],
      guidance: `Only the text of SP800-53r5 shows whether it has version 5.2.0. ${guidance}`,
    });
  });
});

describe('what people paste', () => {
  it('means what the plain form means', async () => {
    const lists = alone(PLACES());
    lists.w3c = {
      bodies: ['w3c'],
      entries: [listed('w3c', 'cafe-1', 'Café Résumé Module Level 1', { aliases: ['cafe-1'] })],
    };
    await startTools(lists);
    const references = [
      'RFC 1 §3.1.1',
      'RFC 1 § 3.1.1.',
      '[RFC1], Section 3.1.1',
      '“RFC 1, Section 3.1.1”',
      'see RFC 1, sec. 3.1.1;',
      'Section 3.1.1 of RFC 1',
      'RFC\u00a01\u00a0§3.1.1',
      'rfc-1#section-3.1.1',
      'https://www.rfc-editor.org/rfc/rfc1#section-3.1.1',
      'https://datatracker.ietf.org/doc/html/rfc1#section-3.1.1:~:text=Be%20discreet',
      'RFC 1 §“Clients’ Rights – Notes”',
      "RFC 1 §Clients' Rights - Notes",
      'RFC 1 §Z\u00fcrich Forms',
      'RFC 1 §Zu\u0308rich Forms',
      'Caf\u00e9 R\u00e9sum\u00e9 1',
      'Cafe\u0301 Re\u0301sume\u0301 1',
      'cafe resume level 1',
    ];
    const { s } = await lookUp({ references });
    expect(s.references.map((row) => row.reference)).toEqual(references);
    const found = s.references.map(({ documents, section: at }) => [...documents, at?.section]);
    expect(found).toEqual([
      ...Array(10).fill(['RFC1', '3.1.1']),
      ['RFC1', 'A.1'],
      ['RFC1', 'A.1'],
      ['RFC1', 'A'],
      ['RFC1', 'A'],
      ...Array(3).fill(['cafe-1', undefined]),
    ]);
  });

  it('is read as a list when it is one, and blanks and repeats are left out', async () => {
    await startTools(shelf());
    const rows = async (references: unknown, more: object = {}) =>
      (await lookUp({ references, ...more } as never)).s.references.map((row) => row.reference);

    expect(await rows(['RFC 9110', ' ', 'RFC 9110 ', '', 'BCP 14'])).toEqual([
      'RFC 9110',
      'BCP 14',
    ]);
    expect(await rows('["RFC 9110", "BCP 14"]')).toEqual(['RFC 9110', 'BCP 14']);
    expect(await rows('[RFC9110]')).toEqual(['[RFC9110]']);
    expect(await rows('RFC 9110', { include: '', outline_depth: ' ' })).toEqual(['RFC 9110']);
  });

  it('is refused when it can be one citation or two', async () => {
    const world = await startTools(shelf());
    const references = 'RFC 9110, Section 15.6.4' as never;
    expect(await refusal(standardsGetDocuments, { references })).toMatchObject({
      code: JsonRpcErrorCode.InvalidParams,
      message: expect.stringContaining('references'),
    });
    expect(world.asked).toEqual([]);
  });
});

describe('how many', () => {
  const many = (count: number) => Array.from({ length: count }, (_, i) => `RFC ${i + 1}`);
  const numbered = (count: number): FakeLists => ({
    'ietf-rfc': {
      bodies: ['ietf'],
      entries: many(count).map((name, i) =>
        listed('ietf', name.replace(' ', ''), `Number ${i + 1}`),
      ),
    },
  });

  it('are looked up is 100, and the rest can be passed back', async () => {
    await startTools(numbered(103));
    const full = await lookUp({ references: many(100) });
    expect([full.s.references.length, full.s.deferred, full.notice]).toEqual([100, [], []]);

    const over = await lookUp({ references: many(103) });
    expect(over.s.references.map(({ reference }) => reference)).toEqual(many(100));
    expect(over.s.deferred).toEqual(['RFC 101', 'RFC 102', 'RFC 103']);
    expect(over.notice).toEqual([
      '3 references were not looked up. Pass deferred as references to continue.',
    ]);
    const rest = await lookUp({ references: over.s.deferred });
    expect(outcomes(rest)).toEqual([
      ['found', 'RFC101'],
      ['found', 'RFC102'],
      ['found', 'RFC103'],
    ]);
  });

  it('can be sent is 500, repeats not counted', async () => {
    const world = await startTools(numbered(1));
    const { s } = await lookUp({ references: [...many(500), 'RFC 1', ' RFC 2'] });
    expect(s.deferred).toHaveLength(400);
    const asked = world.asked.length;
    const { code, message } = await refusal(standardsGetDocuments, { references: many(501) });
    expect(code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(message).toContain('references');
    expect(world.asked).toHaveLength(asked);
  });

  it.each([[[]], [[' ', '\n']], ['  ']])('may not be none: %j', async (references) => {
    const world = await startTools(shelf());
    expect(await refusal(standardsGetDocuments, { references } as never)).toEqual({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'invalid_input',
      message: 'references holds no citation: each item is blank.',
      hint: 'Correct the argument named in the message and call again. standards_list_reference with topic references shows how to write a citation.',
    });
    expect(world.asked).toEqual([]);
  });
});

describe('deferred oasis-committee across tools', () => {
  async function startDeferredWorld(
    mode: 'hang' | 'fail',
    { w3cFail = false }: { w3cFail?: boolean } = {},
  ) {
    const READ_AT = new Date().toISOString();
    mkdirSync(FOLDER, { recursive: true });
    const makeText = (
      entryId: string,
      heading = 'Overview',
      text = `Normative text of ${entryId}.`,
    ) => ({
      state: 'read' as const,
      document: {
        entryId,
        version: '2022-06-01',
        isLatest: true,
        partial: false,
        stamp: { readAt: READ_AT },
        sections: [
          {
            id: '1',
            number: '1',
            heading,
            level: 1,
            role: 'body' as const,
            informative: false,
            url: `https://text.test/${entryId}#1`,
            blocks: [{ kind: 'paragraph' as const, text }],
          },
        ],
      },
    });
    const committeeFailed = Promise.withResolvers<void>();
    const adapters = [
      {
        parserVersion: 1,
        lists: [
          {
            id: 'ietf-rfc',
            bodies: ['ietf'] as const,
            ids: /^(?:RFC|BCP|STD|FYI)\d+$/i,
            refreshHours: 24 as const,
          },
        ],
        loadList: async () => ({
          state: 'loaded' as const,
          stamp: { readAt: READ_AT },
          entries: [listed('ietf', 'RFC9110', 'HTTP Semantics', { group: 'httpbis' })],
        }),
        read: async ({ entry }: { entry: { id: string } }) =>
          makeText(entry.id, 'HTTP Semantics', 'Clients MUST send Host.'),
      },
      {
        parserVersion: 1,
        lists: [{ id: 'whatwg', bodies: ['whatwg'] as const, refreshHours: 24 as const }],
        loadList: async () => ({
          state: 'loaded' as const,
          stamp: { readAt: READ_AT },
          entries: [
            listed('whatwg', 'whatwg-encoding', 'Encoding Standard', { aliases: ['Encoding'] }),
          ],
        }),
        read: async ({ entry }: { entry: { id: string } }) =>
          makeText(entry.id, 'Encoding', 'Encoders MUST decode UTF-8.'),
      },
      {
        parserVersion: 1,
        lists: [{ id: 'w3c', bodies: ['w3c'] as const, refreshHours: 24 as const }],
        loadList: async () => {
          if (w3cFail) {
            throw serviceUnavailable('api.w3.org did not answer.', {
              reason: 'source_unavailable',
              body: 'w3c',
            });
          }
          return {
            state: 'loaded' as const,
            stamp: { readAt: READ_AT },
            entries: [listed('w3c', 'w3c-encoding', 'Encoding', { status: 'Retired' })],
          };
        },
        read: async ({ entry }: { entry: { id: string } }) => makeText(entry.id),
      },
      {
        parserVersion: 2,
        lists: [
          { id: 'oasis', bodies: ['oasis'] as const, refreshHours: 168 as const },
          {
            id: 'oasis-committee',
            bodies: ['oasis'] as const,
            needs: ['oasis'] as const,
            refreshHours: 168 as const,
            deferred: true,
          },
        ],
        loadList: async (id: string, _have: unknown, io: { signal: AbortSignal }) => {
          if (id === 'oasis') {
            return {
              state: 'loaded' as const,
              stamp: { readAt: READ_AT },
              entries: [
                listed('oasis', 'VIRTIO-1.2', 'Virtual I/O Device (VIRTIO) Version 1.2', {
                  series: 'VIRTIO',
                  version: '1.2',
                  seriesDefault: true,
                  status: 'Committee Specification 01',
                  group: 'virtio',
                  aliases: ['VirtIO'],
                  url: 'https://docs.oasis-open.org/virtio/virtio/v1.2/cs01/virtio-v1.2-cs01.html',
                  textUrl:
                    'https://docs.oasis-open.org/virtio/virtio/v1.2/cs01/virtio-v1.2-cs01.html',
                  indexable: false,
                }),
                listed('oasis', 'MQTT-5.0', 'MQTT Version 5.0', {
                  series: 'MQTT',
                  version: '5.0',
                  seriesDefault: true,
                  status: 'OASIS Standard',
                  group: 'mqtt',
                  url: 'https://docs.oasis-open.org/mqtt/mqtt/v5.0/os/mqtt-v5.0-os.html',
                  textUrl: 'https://docs.oasis-open.org/mqtt/mqtt/v5.0/os/mqtt-v5.0-os.html',
                }),
              ],
            };
          }
          if (mode === 'fail') {
            committeeFailed.resolve();
            throw serviceUnavailable('docs.oasis-open.org did not answer.', {
              reason: 'source_unavailable',
              body: 'oasis',
            });
          }
          return await new Promise<never>((_, reject) => {
            io.signal.addEventListener('abort', () => reject(io.signal.reason), { once: true });
          });
        },
        read: async ({ entry }: { entry: { id: string } }) => makeText(entry.id),
      },
    ];
    await createServices(
      { config: { mcpServerVersion: '0.2.2', mcpTransportType: 'stdio' } } as Pick<
        CoreServices,
        'config'
      >,
      { adapters },
    );
    onTestFinished(stopTools);
    const { catalog, library } = getServices();
    const scope = {
      deadlineAt: Date.now() + 10_000,
      priority: 'call' as const,
      signal: new AbortController().signal,
    };
    await catalog.load({ gives: 'entries' }, scope);
    if (mode === 'fail') {
      await committeeFailed.promise;
      // Wait for ListLoader.#noteFailure and SharedLoads.#run to settle.
      for (let i = 0; i < 20; i += 1) {
        const unread = await catalog.load({ gives: 'entries', includeDeferred: true }, scope);
        if (unread.some(({ error, list }) => list === 'oasis-committee' && error !== undefined)) {
          break;
        }
        await new Promise((resolve) => setImmediate(resolve));
      }
    }
    for (const id of ['RFC9110', 'MQTT-5.0']) {
      const entry = catalog.entry(id);
      if (entry) await library.open({ entry }, scope);
    }
  }

  it.each(['hang', 'fail'] as const)(
    'returns normal not_found outcomes, candidates, and clean deferred notices while oasis-committee is %s',
    async (mode) => {
      await startDeferredWorld(mode);

      const expectedDeferred =
        mode === 'hang'
          ? 'The OASIS committee publications list is still being read, so newer OASIS committee editions are not covered yet.'
          : 'The OASIS committee publications list could not be read, so newer OASIS committee editions are not covered yet.';

      // standards_get_documents batch
      const batch = await lookUp({
        references: ['HTTP Semantics and Content', 'Encoding', 'VirtIO', 'VirtIO 1.4', 'MQTT 6.0'],
      });
      expect(batch.s.references.map(({ outcome, reference }) => [reference, outcome])).toEqual([
        ['HTTP Semantics and Content', 'not_found'],
        ['Encoding', 'found'],
        ['VirtIO', 'found'],
        ['VirtIO 1.4', 'not_found'],
        ['MQTT 6.0', 'not_found'],
      ]);
      expect(batch.s.references[0]?.candidates?.map(({ id }) => id)).toEqual(['RFC9110']);
      expect(batch.s.references[0]?.guidance).not.toContain(expectedDeferred);
      expect(batch.s.references[4]?.candidates?.map(({ id }) => id)).toEqual(['MQTT-5.0']);
      expect(batch.notice).toContain(expectedDeferred);
      expect(batch.notice.some((line) => line.includes('may hold another document'))).toBe(false);

      // Exact non-OASIS match alone carries NO notice from oasis-committee.
      const encodingOnly = await lookUp({ references: ['Encoding'] });
      expect(encodingOnly.notice).toEqual([]);

      // Exact OASIS match — by name and by canonical ID — carries the deferred committee notice once.
      const virtioOnly = await lookUp({ references: ['VirtIO'] });
      expect(virtioOnly.notice).toEqual([expectedDeferred]);
      const virtioId = await lookUp({ references: ['VIRTIO-1.2'] });
      expect(virtioId.notice).toEqual([expectedDeferred]);
      const rfcId = await lookUp({ references: ['RFC9110'] });
      expect(rfcId.notice).toEqual([]);

      // Unresolved call alone carries the deferred committee notice once (top-level notice, not duplicated in guidance).
      const missOnly = await lookUp({ references: ['HTTP Semantics and Content'] });
      expect(missOnly.notice).toEqual([expectedDeferred]);
      expect(missOnly.s.references[0]?.guidance).toBe(
        'Pass one of the candidate ids if it is the one meant.',
      );

      // standards_get_sections, standards_list_requirements, standards_compare_versions return document_not_found with RFC9110.
      for (const failed of [
        await refusal(standardsGetSections, { document: 'HTTP Semantics and Content' }),
        await refusal(standardsListRequirements, { document: 'HTTP Semantics and Content' }),
        await refusal(standardsCompareVersions, { old: 'HTTP Semantics and Content' }),
      ]) {
        expect(failed.reason).toBe('document_not_found');
        expect(failed.hint).toContain('RFC9110');
        expect(failed.message).toContain(expectedDeferred);
      }

      // standards_get_sections("Encoding") has no namesake notice; ("VirtIO") has deferred notice.
      expect((await call(standardsGetSections, { document: 'Encoding' })).notice).toEqual([]);
      expect((await call(standardsGetSections, { document: 'VirtIO' })).notice).toEqual([
        expectedDeferred,
      ]);

      // standards_search_sections(documents) returns not_searched with not_found + RFC9110 + deferred disclosure.
      const searchedNamed = await call(standardsSearchSections, {
        query: 'Host',
        documents: ['HTTP Semantics and Content'],
      });
      expect(searchedNamed.s.not_searched).toMatchObject([
        {
          reference: 'HTTP Semantics and Content',
          reason: 'not_found',
          candidates: [{ id: 'RFC9110' }],
          guidance: expect.stringContaining(expectedDeferred),
        },
      ]);

      // standards_search_sections(bodies: ['oasis']) & standards_find_definitions(bodies: ['oasis']) treat OASIS as listed/complete.
      const oasisSections = await call(standardsSearchSections, {
        query: 'Normative',
        bodies: ['oasis'],
      });
      expect(oasisSections.s.coverage).toEqual([
        { body: 'oasis', documents: 1, indexed: 1, read_now: 0, unreadable: 0, complete: true },
      ]);
      expect(oasisSections.notice).toEqual([]);

      const oasisDefs = await call(standardsFindDefinitions, {
        term: 'nonexistent',
        bodies: ['oasis'],
      });
      expect(oasisDefs.s.coverage).toEqual([
        { body: 'oasis', documents: 1, indexed: 1, read_now: 0, unreadable: 0, complete: true },
      ]);
      expect(oasisDefs.notice.some((line) => line.includes('of 1 documents'))).toBe(true);
      expect(oasisDefs.notice.some((line) => line.includes('still being read'))).toBe(false);
      expect(oasisDefs.notice.some((line) => line.includes('could not be read'))).toBe(false);
    },
  );

  it('still fails unmatched names with unavailable naming W3C when W3C fails alongside deferred oasis-committee', async () => {
    await startDeferredWorld('hang', { w3cFail: true });
    const failed = await refusal(standardsGetSections, { document: 'HTTP Semantics and Content' });
    expect(failed.reason).toBe('source_unavailable');
    expect(failed.message).toContain('The W3C list could not be read');

    const batch = await lookUp({ references: ['HTTP Semantics and Content', 'Encoding'] });
    expect(batch.s.references[0]?.outcome).toBe('unavailable');
    expect(batch.s.references[0]?.guidance).toContain('The W3C list could not be read');
    expect(batch.notice).toEqual([
      'The W3C list could not be read. It may hold another document with this name.',
    ]);
  });
});
