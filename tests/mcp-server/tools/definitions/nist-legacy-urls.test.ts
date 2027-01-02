/**
 * @fileoverview Legacy CSRC detail URLs, FIPS draft stages, SP addenda/second editions, and unknown-qualifier candidate fallback through both tool wire surfaces.
 * @module tests/mcp-server/tools/definitions/nist-legacy-urls
 */
import '../tool-env.js';

import { describe, expect, it } from 'vitest';
import { standardsGetSections } from '../../../../src/mcp-server/tools/definitions/standards-get-sections.tool.js';
import type { ListedEntry } from '../../../../src/services/sources/source-adapter.js';
import { lookUp } from '../look-up.js';
import { refusal } from '../read-back.js';
import { listed, startTools } from '../tool-world.js';

const CSRC = 'https://csrc.nist.gov';
const LEGACY = `${CSRC}/publications/detail/`;

function nistWorld() {
  const detailCalls: string[] = [];
  const listedEntries: ListedEntry[] = [
    listed('nist', 'SP800-53r5', 'Security and Privacy Controls', {
      series: 'SP800-53',
      version: '5',
      seriesDefault: true,
      url: `${CSRC}/pubs/sp/800/53/r5/upd1/final`,
    }),
    listed('nist', 'SP800-207', 'Zero Trust Architecture', {
      series: 'SP800-207',
      seriesDefault: true,
      url: `${CSRC}/pubs/sp/800/207/final`,
    }),
    listed('nist', 'FIPS186-5', 'Digital Signature Standard (DSS)', {
      series: 'FIPS186',
      version: '5',
      seriesDefault: true,
      url: `${CSRC}/pubs/fips/186-5/final`,
    }),
    listed('nist', 'SP800-38A', 'Block Cipher Modes of Operation', {
      series: 'SP800-38A',
      seriesDefault: true,
      url: `${CSRC}/pubs/sp/800/38/a/final`,
    }),
    listed('nist', 'SP800-38A-sup', 'Three Variants of Ciphertext Stealing for CBC Mode', {
      series: 'SP800-38A-sup',
      seriesDefault: true,
      url: `${CSRC}/pubs/sp/800/38/a/sup/final`,
    }),
    listed('nist', 'SP800-22r1', 'A Statistical Test Suite for Random Number Generators', {
      series: 'SP800-22',
      version: '1',
      seriesDefault: true,
      url: `${CSRC}/pubs/sp/800/22/r1/upd1/final`,
    }),
    listed('nist', 'SP800-60v1r1', 'Guide for Mapping Information Types: Volume 1', {
      series: 'SP800-60v1',
      version: '1',
      seriesDefault: true,
      url: `${CSRC}/pubs/sp/800/60/v1/r1/final`,
    }),
    listed('nist', 'SP800-60v2r1', 'Guide for Mapping Information Types: Volume 2', {
      series: 'SP800-60v2',
      version: '1',
      seriesDefault: true,
      url: `${CSRC}/pubs/sp/800/60/v2/r1/final`,
    }),
    listed('nist', 'SP800-60r2-iwd', 'Guide for Mapping Information Types', {
      series: 'SP800-60',
      version: '2',
      status: 'Initial Working Draft',
      url: `${CSRC}/pubs/sp/800/60/r2/iwd`,
    }),
  ];
  const unlisted = new Map<string, ListedEntry>([
    [
      'SP800-53r5-ipd',
      listed('nist', 'SP800-53r5-ipd', 'Security and Privacy Controls', {
        series: 'SP800-53',
        version: '5',
        status: 'Initial Public Draft',
        supersededBy: ['SP800-53r5'],
        url: `${CSRC}/pubs/sp/800/53/r5/ipd`,
      }),
    ],
    [
      'SP800-207-ipd',
      listed('nist', 'SP800-207-ipd', 'Zero Trust Architecture', {
        series: 'SP800-207',
        status: 'Initial Public Draft',
        supersededBy: ['SP800-207'],
        url: `${CSRC}/pubs/sp/800/207/ipd`,
      }),
    ],
    [
      'FIPS186-5-ipd',
      listed('nist', 'FIPS186-5-ipd', 'Digital Signature Standard (DSS)', {
        series: 'FIPS186',
        version: '5',
        status: 'Initial Public Draft',
        supersededBy: ['FIPS186-5'],
        url: `${CSRC}/pubs/fips/186-5/ipd`,
      }),
    ],
    [
      'SP800-21-e2',
      listed('nist', 'SP800-21-e2', 'Guideline for Implementing Cryptography', {
        series: 'SP800-21',
        status: 'Withdrawn',
        url: `${CSRC}/pubs/sp/800/21/e2/final`,
      }),
    ],
    [
      'SP800-57pt1r5-ipd',
      listed('nist', 'SP800-57pt1r5-ipd', 'Recommendation for Key Management: Part 1', {
        series: 'SP800-57pt1',
        version: '5',
        status: 'Initial Public Draft',
        url: `${CSRC}/pubs/sp/800/57/pt1/r5/ipd`,
      }),
    ],
  ]);
  const byId = new Map(listedEntries.map((entry) => [entry.id, entry]));

  return {
    detailCalls,
    lists: {
      nist: {
        bodies: ['nist' as const],
        entries: listedEntries,
        groups: [{ id: 'SP800-60', members: ['SP800-60v1r1', 'SP800-60v2r1'] }],
        detail: async (target: { entry: { id: string } } | { id: string }) => {
          const id = 'id' in target ? target.id : target.entry.id;
          detailCalls.push(id);
          return unlisted.get(id) ?? byId.get(id);
        },
      },
    },
  };
}

describe('legacy CSRC URLs and NIST draft/addendum/edition citations', () => {
  it('resolves legacy drafts, addenda, second editions, and sibling identifiers on both wire surfaces', async () => {
    const { detailCalls, lists } = nistWorld();
    await startTools(lists);

    const { s } = await lookUp({
      references: [
        `${LEGACY}sp/800-53/rev-5/draft`,
        `${LEGACY}sp/800-207/draft`,
        `${LEGACY}fips/186/5/draft`,
        `${LEGACY}sp/800-38a/addendum/final`,
        `${LEGACY}sp/800-21/second-edition/archive/2005-12-01`,
        `${LEGACY}sp/800-57-part-1/rev-5/draft`,
        'FIPS 186-5 IPD',
        'SP 800-38A Addendum',
        'https://doi.org/10.6028/NIST.SP.800-21e2',
        'https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38a-add.pdf',
      ],
    });

    expect(
      s.references.map(({ documents, is_current, is_draft, outcome }) => [
        outcome,
        documents,
        is_current,
        is_draft,
      ]),
    ).toEqual([
      ['found', ['SP800-53r5-ipd'], false, true],
      ['found', ['SP800-207-ipd'], false, true],
      ['found', ['FIPS186-5-ipd'], false, true],
      ['found', ['SP800-38A-sup'], true, false],
      ['found', ['SP800-21-e2'], false, false],
      ['found', ['SP800-57pt1r5-ipd'], true, true],
      ['found', ['FIPS186-5-ipd'], false, true],
      ['found', ['SP800-38A-sup'], true, false],
      ['found', ['SP800-21-e2'], false, false],
      ['found', ['SP800-38A-sup'], true, false],
    ]);
    expect(detailCalls).toContain('SP800-53r5-ipd');
    expect(detailCalls).toContain('FIPS186-5-ipd');
    expect(detailCalls).toContain('SP800-21-e2');
  });

  it('offers catalog candidates without firing detail() for unrecognized legacy CSRC qualifiers', async () => {
    const { detailCalls, lists } = nistWorld();
    await startTools(lists);

    const { s } = await lookUp({
      references: [
        `${LEGACY}sp/800-22/rev-999q/final`,
        `${LEGACY}sp/800-22/rev-999q/draft`,
        `${LEGACY}sp/800-60/vol-2-rev-xyz/final`,
        `${LEGACY}sp/800-53/rev-5/draft/extra`,
        `${LEGACY}sp/800-38a/bogus/final`,
        `${LEGACY}sp/800-999/bogus/final`,
      ],
    });

    expect(detailCalls).toEqual([]);
    expect(
      s.references.map(({ candidates, documents, guidance, outcome }) => ({
        outcome,
        documents,
        candidates: candidates?.map(({ id }) => id),
        guidance,
      })),
    ).toEqual([
      {
        outcome: 'not_found',
        documents: [],
        candidates: ['SP800-22r1'],
        guidance: 'Pass one of the candidate ids if it is the one meant.',
      },
      {
        outcome: 'not_found',
        documents: [],
        candidates: ['SP800-22r1'],
        guidance: 'Pass one of the candidate ids if it is the one meant.',
      },
      {
        outcome: 'not_found',
        documents: [],
        candidates: ['SP800-60v1r1', 'SP800-60v2r1', 'SP800-60r2-iwd'],
        guidance: 'Pass one of the candidate ids if it is the one meant.',
      },
      {
        outcome: 'not_found',
        documents: [],
        candidates: ['SP800-53r5'],
        guidance: 'Pass one of the candidate ids if it is the one meant.',
      },
      {
        outcome: 'not_found',
        documents: [],
        candidates: ['SP800-38A', 'SP800-38A-sup'],
        guidance: 'Pass one of the candidate ids if it is the one meant.',
      },
      {
        outcome: 'not_found',
        documents: [],
        candidates: undefined,
        guidance: 'Search by title with standards_search_documents.',
      },
    ]);

    expect(
      await refusal(standardsGetSections, { document: `${LEGACY}sp/800-22/rev-999q/final` }),
    ).toMatchObject({
      reason: 'document_not_found',
      hint: 'Pass one of these ids: SP800-22r1.',
    });
    expect(detailCalls).toEqual([]);
  });
});
