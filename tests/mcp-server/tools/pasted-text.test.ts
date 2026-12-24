/**
 * @fileoverview Arguments as people paste them, with typographic quotation marks, dashes, spaces, and accents: each gives the whole result that its plain form gives.
 * @module tests/mcp-server/tools/pasted-text
 */

import './tool-env.js';
import { describe, expect, it } from 'vitest';
import { standardsCompareVersions } from '../../../src/mcp-server/tools/definitions/standards-compare-versions.tool.js';
import { standardsFindDefinitions } from '../../../src/mcp-server/tools/definitions/standards-find-definitions.tool.js';
import { standardsSearchDocuments } from '../../../src/mcp-server/tools/definitions/standards-search-documents.tool.js';
import { standardsSearchSections } from '../../../src/mcp-server/tools/definitions/standards-search-sections.tool.js';
import { call } from './read-back.js';
import { RFCS, shelf } from './shelf.js';
import { listed, section, startTools, stock, textOf } from './tool-world.js';

/** The shelf, with a title, a group, a status, terms, and words that have an apostrophe, a hyphen, or an accent. */
async function start(): Promise<void> {
  const lists = shelf();
  lists.w3c?.entries?.push(
    listed('w3c', 'cafe-1', 'The Caf\u00e9 Protocol', {
      aliases: ["Client's Caf\u00e9"],
      group: "Web Caf\u00e9 Editors' Group",
      status: "Editor's Draft-Caf\u00e9",
    }),
  );
  Object.assign(lists.w3c?.versions ?? {}, {
    'cafe-1': ['2020-01-01', '2019-01-01'].map((version, i) => ({
      version,
      published: version,
      url: `https://w3c.test/${version}`,
      isLatest: i === 0,
    })),
  });
  Object.assign(lists.w3c?.texts ?? {}, {
    'cafe-1@2019-01-01': textOf('cafe-1', [section('1', 'Orders', ['It keeps no order.'])]),
    'cafe-1': textOf('cafe-1', [
      section('1', 'Orders', ["The caf\u00e9 keeps the client's half-open order."]),
    ]),
  });
  Object.assign(lists.nist ?? {}, {
    gives: ['entries', 'definitions'],
    definitions: ["client's caf\u00e9", 'half-open connection'].map((term) => ({
      term,
      text: `A ${term}.`,
      basis: 'glossary',
      entryId: 'SP800-207',
      url: 'https://csrc.nist.gov/glossary',
    })),
  });
  await startTools(lists);
  await stock(...RFCS, 'WCAG22', 'cafe-1');
}

type Case = [plain: string, pasted: string];

const search = async (input: object) => {
  const { notice, s } = await call(standardsSearchSections, input as never);
  return { notice, s };
};
const searchDocuments = async (input: object) => {
  const { notice, s } = await call(standardsSearchDocuments, input as never);
  return { notice, s };
};
const define = async (term: string) => {
  const { notice, s } = await call(standardsFindDefinitions, { term });
  return { notice, s };
};
const compare = async (input: object) => {
  const { notice, s } = await call(standardsCompareVersions, input as never);
  return { notice, s };
};

/** The same words, whichever way a notice repeats what the caller wrote. */
async function expectAlike(
  ask: (text: string) => Promise<{ notice: string[]; s: unknown }>,
  [plain, pasted]: Case,
  isFound: (s: never) => boolean,
): Promise<void> {
  await start();
  const expected = await ask(plain);
  expect(isFound(expected.s as never)).toBe(true);
  expect(await ask(pasted)).toEqual(expected);
}

const hasRows = ({ results }: { results: unknown[] }) => results.length > 0;

describe('standards_compare_versions', () => {
  const isCompared = ({ rows }: { rows: unknown[] }) => rows.length > 0;

  it.each<Case>([
    ['WCAG22@2023-10-05', 'WCAG22@2023\u201310\u201305'],
    ['WCAG22@2023-10-05', '\u201cWCAG22@2023\u201110\u201105\u201d'],
    ['WCAG 2.2 as of 2023-10-05', '\u2018WCAG\u00a02.2 as\u00a0of 2023\u201110\u201105\u2019'],
    ['WCAG21', '\u201cWCAG\u00a02.1\u201d'],
  ])('reads %s when old is %s', (...texts) =>
    expectAlike((old) => compare({ old, new: 'WCAG22' }), texts, isCompared),
  );

  it.each<Case>([
    ['RFC9110', '\u201cRFC\u00a09110\u201d'],
    ['RFC9110', 'RFC\u20119110'],
    ['RFC9110', 'RFC\u20139110'],
    ['RFC9110', '\u2018HTTP\u00a0Semantics\u2019'],
    ['cafe-1', 'cafe\u20111'],
    ['The Caf\u00e9 Protocol', 'The Cafe\u0301 Protocol'],
    ["Client's Caf\u00e9", '\u201cClient\u2019s Cafe\u0301\u201d'],
  ])('reads %s when new is %s', (...texts) => {
    // Each beside the older text that it replaced.
    const old = texts[0].startsWith('RFC') ? 'RFC2616' : 'cafe-1@2019-01-01';
    return expectAlike((text) => compare({ old, new: text }), texts, isCompared);
  });
});

describe('standards_find_definitions', () => {
  it.each<Case>([
    ["client's caf\u00e9", 'client\u2019s caf\u00e9'],
    ["client's caf\u00e9", "client's cafe\u0301"],
    ["client's caf\u00e9", '\u201cclient\u2019s\u00a0cafe\u0301\u201d'],
    ['half-open connection', 'half\u2013open connection'],
    ['half-open connection', '\u2018half\u2011open\u00a0connection\u2019'],
  ])('finds %s when term is %s', async (...texts) => {
    // The result repeats the term as it was written.
    const ask = async (term: string) => {
      const { notice, s } = await define(term);
      return { notice, s: { ...s, term: undefined } };
    };
    await expectAlike(ask, texts, ({ total }: { total: number }) => total > 0);
  });
});

describe('standards_search_documents', () => {
  it.each<Case>([
    ['Proposed Standard', 'Proposed\u00a0Standard'],
    ["Editor's Draft-Caf\u00e9", 'Editor\u2019s Draft\u2013Caf\u00e9'],
    ["Editor's Draft-Caf\u00e9", "Editor's Draft\u2011Cafe\u0301"],
  ])('finds the status %s when statuses has %s', (...texts) =>
    expectAlike((status) => searchDocuments({ statuses: [status] }), texts, hasRows),
  );

  it.each<Case>([
    ["Web Caf\u00e9 Editors' Group", 'Web Caf\u00e9 Editors\u2019 Group'],
    ["Web Caf\u00e9 Editors' Group", "Web\u00a0Cafe\u0301 Editors' Group"],
  ])('finds the group %s when group is %s', (...texts) =>
    expectAlike((group) => searchDocuments({ group }), texts, hasRows),
  );

  // Quotation marks around a status or a group are no part of its name.
  it.each<[string, Case]>([
    ['statuses', ['Proposed Standard', '\u201cProposed Standard\u201d']],
    ['group', ['httpbis', '\u201chttpbis\u201d']],
  ])('finds what %s names in quotation marks', (field, texts) =>
    expectAlike(
      (text) => searchDocuments({ [field]: field === 'statuses' ? [text] : text }),
      texts,
      hasRows,
    ),
  );
});

describe('standards_search_sections', () => {
  it.each<Case>([
    ["the client's half-open order", 'the client\u2019s half\u2013open order'],
    ['"half-open order"', '\u201chalf\u2011open\u00a0order\u201d'],
    ['caf\u00e9 "half-open"', 'cafe\u0301 \u201chalf\u2013open\u201d'],
  ])('finds the words %s when query is %s', (...texts) =>
    expectAlike((query) => search({ query, documents: ['cafe-1'] }), texts, hasRows),
  );

  it.each<Case>([
    ['RFC 9110', 'RFC\u20119110'],
    ['RFC 9110', '\u2018RFC\u20139110\u2019'],
    ['WCAG22@2024-12-12', '\u201cWCAG22@2024\u201312\u201112\u201d'],
  ])('finds the document %s when documents has %s', (...texts) =>
    expectAlike(
      (reference) => search({ query: 'contrast OR retry', documents: [reference] }),
      texts,
      hasRows,
    ),
  );
});
