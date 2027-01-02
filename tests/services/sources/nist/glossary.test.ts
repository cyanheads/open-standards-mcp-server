/**
 * @fileoverview NIST's glossary, from an archive made here around records of the real export: the terms a definition stands under, the publication it is quoted from, its text without markup, and the archives that can't be read.
 * @module tests/services/sources/nist/glossary
 */

import { strToU8, type Zippable, zipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Definition } from '../../../../src/domain/model.js';
import { loadGlossary } from '../../../../src/services/sources/nist/glossary.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../../helpers/fake-hosts.js';
import { fixtureText } from '../../../helpers/fixtures.js';
import { htmlPage, replaced } from '../../../helpers/nist-site.js';

const URL = 'https://csrc.nist.gov/csrc/media/glossary/glossary-export.zip';
const NAME = 'glossary-export.json';
const DOI = 'https://doi.org/10.6028/NIST';
const UNAVAILABLE = { code: -32000, data: { reason: 'source_unavailable' } };

/** 30 records of the export, some of them with a part of their definitions. */
const RECORDS = fixtureText('nist/glossary-export.json');
/** A record without a definition, as the export has 5,251 of them. */
const FILLER =
  '{"term":"<em>X|Y</em>","link":"https://csrc.nist.gov/glossary/term/x_concat_y","definitions":null}';

/** The text of an export with `count` terms, of which it states `stated`. */
function exportText(given: { count?: number; records?: string; stated?: number } = {}): string {
  const { count = 8000, records = RECORDS } = given;
  const held = records.match(/^\{"term"/gm)?.length ?? 0;
  const [head = '', body = ''] = replaced(
    records,
    '"totalRecords":9149',
    `"totalRecords":${given.stated ?? count}`,
  ).split('\n]}');
  return `${head}${`,\n${FILLER}`.repeat(count - held)}\n]}${body}`;
}

const BOM = String.fromCodePoint(0xfeff);
/** As NIST sends it: one file that starts with a byte order mark. */
const archive = (text: string, more: Zippable = {}) =>
  zipSync({ [NAME]: strToU8(BOM + text), ...more }, { level: 1 });

function load(page: FakePage, signal?: AbortSignal) {
  const { io, requests } = fakeHosts({ [URL]: page }, signal);
  return { list: loadGlossary(undefined, io), requests };
}

async function definitionsIn(text: string): Promise<Definition[]> {
  const list = await load({ body: archive(text) }).list;
  if (list.state !== 'loaded') throw new Error(`The glossary is ${list.state}.`);
  return list.definitions ?? [];
}

let definitions: readonly Definition[];
beforeAll(async () => {
  definitions = await definitionsIn(exportText());
});

/** The definitions under a term, spelled as it is here. */
const under = (term: string) => definitions.filter((each) => each.term === term);
/** The texts of a term, each once. */
const textsOf = (term: string) => [...new Set(under(term).map(({ text }) => text))];

describe('a definition', () => {
  it('has a row for each source, under the term which that source prints and under the heading', () => {
    const text =
      'Verifying the identity of a user, process, or device, often as a prerequisite to allowing access to resources in a system.';
    const row = { basis: 'glossary', text };
    const rows = [
      { source: 'NIST SP 800-12 Rev. 1', entryId: 'SP800-12r1', url: `${DOI}.SP.800-12r1` },
      { source: 'NIST SP 800-128', entryId: 'SP800-128', url: `${DOI}.SP.800-128` },
      {
        source: 'NIST SP 800-171 Rev. 2',
        entryId: 'SP800-171r2',
        url: `${DOI}.SP.800-171r2`,
        sourceStatus: 'Superseded',
      },
      {
        source: 'NIST SP 800-33',
        entryId: 'SP800-33',
        url: `${DOI}.SP.800-33`,
        sourceStatus: 'Withdrawn',
      },
    ].flatMap((source, i) => {
      // As printed: "under Authentication", then three times "under authentication".
      const printed = i === 0 ? 'Authentication' : 'authentication';
      return [
        { ...row, ...source, term: printed },
        { ...row, ...source, term: 'authenticate', definedFor: printed },
      ];
    });
    expect(definitions.filter((each) => each.text === text)).toEqual(rows);
  });

  it('has one row when the source prints the heading, whatever its case, or prints no term', () => {
    expect(
      definitions.filter(({ text }) => /^To confirm the identity|^See Auth/.test(text ?? '')),
    ).toEqual([
      {
        term: 'authenticate',
        basis: 'glossary',
        source: 'CNSSI 4009-2015',
        text: 'To confirm the identity of an entity when that identity is presented.',
        url: 'https://www.cnss.gov/CNSS/issuances/Instructions.cfm',
      },
      {
        term: 'Authenticate',
        basis: 'glossary',
        source: 'NIST SP 800-32',
        entryId: 'SP800-32',
        sourceStatus: 'Withdrawn',
        text: 'To confirm the identity of an entity when that identity is presented.',
        url: `${DOI}.SP.800-32`,
      },
      {
        term: 'Authenticate',
        basis: 'glossary',
        source: 'NIST SP 800-63-3',
        entryId: 'SP800-63-3',
        sourceStatus: 'Superseded',
        text: 'See Authentication.',
        url: `${DOI}.SP.800-63-3`,
      },
    ]);
  });

  it('can be found by a name that is no heading', () => {
    expect(RECORDS).not.toMatch(/"term":"password/i);
    expect(under('Password')).toEqual([
      {
        term: 'Password',
        basis: 'glossary',
        source: 'NIST SP 800-63-3',
        entryId: 'SP800-63-3',
        sourceStatus: 'Superseded',
        text: 'See memorized secret.',
        url: `${DOI}.SP.800-63-3`,
      },
    ]);
    expect(
      definitions
        .filter(({ definedFor, term }) => term === 'memorized secret' && definedFor)
        .map(({ definedFor }) => definedFor),
    ).toEqual(['Password', 'Memorized secret tokens']);
  });

  it('is there once when the glossary has it under two headings', async () => {
    const text =
      'An entity, recognized by the Federal PKI Policy Authority or comparable Agency body as having the authority to verify the association of attributes to an identity.';
    expect(RECORDS.split(text)).toHaveLength(3);
    const row = {
      basis: 'glossary',
      source: 'NIST SP 800-32',
      entryId: 'SP800-32',
      sourceStatus: 'Withdrawn',
      text,
      url: `${DOI}.SP.800-32`,
    };
    expect(definitions.filter((each) => each.text === text)).toEqual([
      { ...row, term: 'Attribute Authority' },
      { ...row, term: 'AA', definedFor: 'Attribute Authority' },
    ]);
    const records = replaced(
      RECORDS,
      '" under Attribute Authority "',
      '" under attribute authority "',
    );
    const inLowerCase = await definitionsIn(exportText({ records }));
    expect(inLowerCase.filter((each) => each.text === text).map(({ term }) => term)).toEqual([
      'Attribute Authority',
      'AA',
    ]);
  });

  it('is there once when its source has no link and each heading has a page of its own', () => {
    expect(RECORDS.split('A standardized image compression function')).toHaveLength(3);
    const row = { source: 'FIPS 201', url: 'https://csrc.nist.gov/glossary/term/jpeg' };
    const rows = definitions.filter(({ text }) => text?.startsWith('A standardized image'));
    expect(
      rows.map(({ definedFor, source, term, url }) => [term, definedFor, { source, url }]),
    ).toEqual([
      ['JPEG', undefined, row],
      [
        'Joint Photographic Experts Group',
        'JPEG',
        { ...row, url: 'https://csrc.nist.gov/glossary/term/joint_photographic_experts_group' },
      ],
    ]);
  });

  it('is there for each name when one publication uses it for two', () => {
    expect(
      definitions
        .filter(({ text }) => text === 'See Capability, Security.')
        .map(({ definedFor, term }) => [term, definedFor]),
    ).toEqual([
      ['Capability', undefined],
      ['Capability, Security', 'Capability'],
      ['Security Capability', undefined],
      ['Capability, Security', 'Security Capability'],
    ]);
  });

  it('without a source is the glossary’s own', () => {
    expect(under('accreditation')).toEqual([
      {
        term: 'accreditation',
        basis: 'glossary',
        source: 'NIST CSRC Glossary',
        text: 'Formal recognition that a laboratory is competent to carry out specific tests or calibrations or types of tests or calibrations.',
        url: 'https://csrc.nist.gov/glossary/term/accreditation',
      },
    ]);
  });

  it('whose source has no link leads to the term’s page in the glossary', () => {
    expect(under('On-Card').map(({ entryId, source, url }) => [source, entryId, url])).toEqual([
      ['FIPS 201', 'FIPS201', 'https://csrc.nist.gov/glossary/term/on_card'],
      ['FIPS 201-3', 'FIPS201-3', `${DOI}.FIPS.201-3`],
    ]);
  });

  it('is not made of an abbreviation that only stands for other words', () => {
    expect(RECORDS).toContain('"term":"CAVP"');
    expect(under('CAVP')).toEqual([]);
    expect(definitions.filter(({ text }) => !text || /Validation Program/.test(text))).toEqual([]);
    // 52 under the terms that sources print, and 15 of them under another heading too.
    expect(definitions).toHaveLength(67);
    expect(definitions.filter(({ definedFor }) => definedFor)).toHaveLength(15);
  });
});

describe('a source', () => {
  /** The id for each printed name. */
  const ids = (from: readonly Definition[]) =>
    new Map(from.map(({ entryId, source }) => [source, entryId]));

  it('has its printed name, and the id of a NIST publication in either style of name', () => {
    expect(Object.fromEntries(ids(definitions))).toEqual({
      'CNSSI 4009-2015': undefined,
      'CNSSI 4009-2022': undefined,
      'FIPS 197': 'FIPS197',
      'FIPS 201': 'FIPS201',
      'FIPS 201-3': 'FIPS201-3',
      'NIST AI 100-2e2025': undefined,
      'NIST CSRC Glossary': undefined,
      'NIST Cybersecurity Framework 2.0': 'CSF2.0',
      'NIST IR 8406': undefined,
      'NIST IR 8459': undefined,
      'NIST SP 1800-10B': 'SP1800-10B',
      'NIST SP 800-107 Rev. 1': 'SP800-107r1',
      'NIST SP 800-108': 'SP800-108',
      'NIST SP 800-108r1': 'SP800-108r1',
      'NIST SP 800-12 Rev. 1': 'SP800-12r1',
      'NIST SP 800-128': 'SP800-128',
      'NIST SP 800-133 Rev. 2': 'SP800-133r2',
      'NIST SP 800-133 Rev.1': 'SP800-133r1',
      'NIST SP 800-160v1r1': 'SP800-160v1r1',
      'NIST SP 800-161r1-upd1': 'SP800-161r1',
      'NIST SP 800-171 Rev. 2': 'SP800-171r2',
      'NIST SP 800-22 Rev. 1a': 'SP800-22r1',
      'NIST SP 800-32': 'SP800-32',
      'NIST SP 800-33': 'SP800-33',
      'NIST SP 800-38A': 'SP800-38A',
      'NIST SP 800-38C': 'SP800-38C',
      'NIST SP 800-45 Version 2': 'SP800-45ver2',
      'NIST SP 800-56A Rev. 2': 'SP800-56Ar2',
      'NIST SP 800-56B Rev. 1': 'SP800-56Br1',
      'NIST SP 800-56B Rev. 2': 'SP800-56Br2',
      'NIST SP 800-57 Part 2 Rev.1': 'SP800-57pt2r1',
      'NIST SP 800-63-3': 'SP800-63-3',
      'NIST SP 800-63-4': 'SP800-63-4',
      'NIST SP 800-63Bsup1': 'SP800-63B-sup',
      'NIST SP 800-73pt1-5': 'SP800-73pt1-5',
      'NIST SP 800-86': 'SP800-86',
      'NIST SP 800-88 Rev. 1': 'SP800-88r1',
      'NIST TN 2060': undefined,
      'NISTIR 8011 Vol. 1': undefined,
      'NISTIR 8040': undefined,
    });
  });

  it('has the same id when its volume and revision are spelled out', async () => {
    const records = replaced(RECORDS, 'NIST SP 800-160v1r1', 'NIST SP 800-160 Vol. 1 Rev. 1');
    const found = ids(await definitionsIn(exportText({ records })));
    expect(found.get('NIST SP 800-160 Vol. 1 Rev. 1')).toBe('SP800-160v1r1');
  });

  it('has the standing that the glossary gives it, and none from another note', () => {
    const standing = new Map(definitions.map(({ source, sourceStatus }) => [source, sourceStatus]));
    const held = [...standing].filter(([, status]) => status).toSorted();
    expect(held).toEqual([
      // " [Superseded]"
      ['NIST SP 800-108', 'Superseded'],
      ['NIST SP 800-133 Rev.1', 'Superseded'],
      ['NIST SP 800-171 Rev. 2', 'Superseded'],
      // " [Withdrawn]"
      ['NIST SP 800-32', 'Withdrawn'],
      ['NIST SP 800-33', 'Withdrawn'],
      ['NIST SP 800-56A Rev. 2', 'Superseded'],
      ['NIST SP 800-56B Rev. 1', 'Superseded'],
      // " [<p>Superseded</p>]"
      ['NIST SP 800-63-3', 'Superseded'],
      ['NIST SP 800-88 Rev. 1', 'Superseded'],
    ]);
    for (const note of [
      ' [11/1/2024 errata update]',
      ' [<p>&nbsp;&nbsp;</p>]',
      ' [version unknown]',
      ' [Update 1]',
      ' [Supplement to NIST SP 800-63B. Will be withdrawn when NIST SP 800-63B-4 is published]',
    ]) {
      expect(RECORDS).toContain(JSON.stringify(note));
    }
  });

  it('has no standing from a note with more to say', async () => {
    const records = replaced(
      replaced(RECORDS, ' [version unknown]', ' [Superseded] in part'),
      ' [11/1/2024 errata update]',
      ' [Not Superseded]',
    );
    const found = (await definitionsIn(exportText({ records }))).filter(({ source }) =>
      ['FIPS 201', 'NIST SP 800-161r1-upd1'].includes(source ?? ''),
    );
    expect(found).toHaveLength(4);
    expect(found.filter(({ sourceStatus }) => sourceStatus)).toEqual([]);
  });
});

describe('the text', () => {
  it('has no markup, in a term either', () => {
    const left = definitions.filter(({ definedFor = '', term, text = '' }) =>
      /<\/?[a-z]+[ >]|&\w+;/.test(`${term} ${definedFor} ${text}`.replace('0<a<b', '')),
    );
    expect(left).toEqual([]);
    expect(textsOf('{X}')).toEqual([
      'Used to indicate that data X is an optional input to the key derivation function.',
      'Indicates that the inclusion of X is optional.',
    ]);
    expect(under('Q')).toHaveLength(1);
    expect(under('Quasi')).toMatchObject([{ definedFor: 'Q' }]);
  });

  it('has the character that an entity names, without a tag beside it too', async () => {
    // So far the export has these only in terms without a definition, such as "C&amp;S".
    const records = replaced(RECORDS, 'Imperfection or defect.', 'Imperfection &amp; defect.');
    const found = await definitionsIn(exportText({ records }));
    expect(found.find(({ term }) => term === 'flaw')?.text).toBe('Imperfection & defect.');
  });

  it('keeps a raised number a power', () => {
    expect(textsOf('KiB')).toEqual([
      'Kibi Byte, Measuring Unit 2^10 Bytes = 1024 Bytes',
      '2^10 bytes.',
    ]);
    // The variable is in an element of its own: 2<i><sup>m</sup></i>.
    expect(textsOf('q').at(1)).toBe(
      'When used as an ECC domain parameter, q is the field size. It is either an odd prime p or equal to 2^m, for some prime integer m.',
    );
  });

  it('keeps a "less than" that starts no tag', () => {
    expect(textsOf('[x]m')).toEqual([
      'The binary representation of the non-negative integer x, in m bits, where x<2m.',
    ]);
    expect(textsOf('min(x, y)').at(1)).toBe(
      'The minimum of x and y; min(x, y) = x if x < y, and min(x, y) = y otherwise.',
    );
    expect(textsOf('Confluent Hypergeometric Function')).toEqual([
      'The confluent hypergeometric function is defined as\nΦ(a;b;z)=(Γ(b))/(Γ(a)Γ(b-a)) ∫_0^1〖e^zt t^(a-1) 〖(1-t)〗^(b-a-1) dt,0<a<b〗',
    ]);
  });

  it('has one space for a space that doesn’t break, and no soft hyphen', () => {
    expect(textsOf('State')).toEqual([
      'Intermediate result of the AES block cipher that is represented as a two-dimensional array of bytes with four rows and \\(Nb\\) columns.',
    ]);
    expect(RECORDS).toContain(`sam${String.fromCodePoint(0xad)}ples`);
    expect(textsOf('label limit')).toEqual([
      'A capability with which an attacker does not control the labels of training samples in supervised learning.',
    ]);
  });

  it('has a line for each paragraph, item, and printed line', () => {
    const [text = ''] = textsOf('system high security mode');
    expect(text.split('\n').map((line) => line.split(' ', 5).join(' '))).toEqual([
      'The mode of operation in',
      'A system is operating in',
      'A valid personnel clearance for',
      'Formal access approval for, and',
      'A valid need-to-know for some',
    ]);
    expect(textsOf('WORM')).toEqual(['Write-Once Read Many.\nAlso see CD-R.']);
  });
});

describe('the archive', () => {
  it('is asked for once, with the validators of the copy that is kept', async () => {
    const page = { body: archive(exportText()), etag: '"0b6f6b9ae74dc1:0"' };
    const first = load(page);
    expect(await first.list).toMatchObject({
      state: 'loaded',
      entries: [],
      stamp: { etag: '"0b6f6b9ae74dc1:0"', readAt: READ_AT },
    });
    expect(first.requests).toEqual([{ url: URL }]);

    const { io, requests } = fakeHosts({ [URL]: page });
    const have = { etag: '"0b6f6b9ae74dc1:0"', readAt: '2026-12-17T00:00:00.000Z' };
    expect(await loadGlossary(have, io)).toEqual({
      state: 'unchanged',
      stamp: { etag: '"0b6f6b9ae74dc1:0"', readAt: READ_AT },
    });
    expect(requests).toEqual([{ url: URL, ifNoneMatch: '"0b6f6b9ae74dc1:0"' }]);
  });

  it('may hold other files, and a character that two pieces of it share', async () => {
    // Three bytes each, in no order that repeats, so that the pieces end inside one.
    const signs = Array.from({ length: 100_000 }, (_, i) =>
      String.fromCodePoint(0x4e00 + ((i * i * 7919) % 20_011)),
    ).join('');
    const text = replaced(exportText(), '"comment":"', `"comment":"${signs}`);
    const body = archive(text, { 'README.txt': strToU8('Read me.') });
    const list = { definitions: undefined, ...(await load({ body }).list) };
    expect(list.definitions).toEqual(definitions);
  });

  it('may have 8,000 terms and no fewer, and as many as it states', async () => {
    const answer = (text: string) => load({ body: archive(text) }).list;
    await expect(answer(exportText({ count: 7999 }))).rejects.toMatchObject(UNAVAILABLE);
    await expect(answer(exportText({ stated: 8001 }))).rejects.toMatchObject(UNAVAILABLE);
    await expect(answer(exportText({ count: 8001 }))).resolves.toMatchObject({ state: 'loaded' });
  });

  it('may unpack to 32,000,000 bytes and no more', async () => {
    const text = exportText();
    const size = strToU8(BOM + text).length;
    // Stored as they are, since packing so many blanks takes longer than reading them.
    const filled = (bytes: number) => ({
      body: zipSync({ [NAME]: strToU8(BOM + text + ' '.repeat(bytes - size)) }, { level: 0 }),
    });
    await expect(load(filled(32_000_000)).list).resolves.toMatchObject({ state: 'loaded' });
    await expect(load(filled(32_000_001)).list).rejects.toMatchObject({
      ...UNAVAILABLE,
      message: "NIST's glossary is larger than 32000000 bytes.",
    });
  });

  // Made here, since packing it takes longer than the case.
  const body = zipSync({ [NAME]: new Uint8Array(64_000_000) }, { level: 9 });
  it('is unpacked no further once it is too large', async () => {
    const pieces: number[] = [];
    const count = Object.assign(body, {
      subarray(start: number, end: number) {
        pieces.push(start);
        return Uint8Array.prototype.subarray.call(body, start, end);
      },
    });
    await expect(load({ body: count }).list).rejects.toMatchObject(UNAVAILABLE);
    // A thousandth of the size, in pieces of 8,192 bytes: 8 in all.
    expect(body.length).toBeGreaterThan(7 * 8192);
    expect(pieces).toEqual([0, 8192, 16_384, 24_576]);
  });

  const whole = archive(exportText());
  // What was read of it is all of the JSON, and the file isn't whole.
  const tail = archive(exportText() + ' '.repeat(2_000_000)).slice(0, -1000);
  const latin1 = strToU8(exportText());
  latin1[exportText().indexOf('This file')] = 0xe9;
  const records = (from: string, to: string) =>
    archive(exportText({ records: replaced(RECORDS, from, to) }));
  it.each<[string, FakePage]>([
    ['is cut off in its file', { body: whole.slice(0, whole.length / 2) }],
    ['is cut off in the blanks at its end', { body: tail }],
    ['ends before its list of files', { body: whole.slice(0, 200) }],
    ['is empty', { body: '' }],
    ['is a page', htmlPage(fixtureText('nist/lists/error-404.html'))],
    ['has no JSON file', { body: zipSync({ 'glossary.txt': strToU8(exportText()) }) }],
    ['has two', { body: archive(exportText(), { 'older.json': strToU8('{}') }) }],
    ['has a file that is no JSON', { body: archive('Not a glossary') }],
    ['has a file that is no UTF-8', { body: zipSync({ [NAME]: latin1 }) }],
    ['has a file of another shape', { body: archive('{"totalRecords":0,"terms":[]}') }],
    ['has a term without a name', { body: records('"term":"KiB",', '') }],
    ['has a term whose name is blank', { body: records('"term":"KiB"', '"term":" "') }],
    [
      'has a term that says nothing of definitions',
      { body: records('"definitions":null', '"x":1') },
    ],
    ['has a definition without words', { body: records('"Imperfection or defect."', '""') }],
    ['has a source without a name', { body: records('"text":"FIPS 201",', '') }],
    ['is not there', { status: 404 }],
    ['never comes', { fails: unreachable(URL) }],
  ])('that %s is no glossary', async (_, page) => {
    await expect(load(page).list).rejects.toMatchObject(UNAVAILABLE);
  });

  it('is not waited for once the caller has left', async () => {
    const caller = new AbortController();
    const reason = new DOMException('The caller left.', 'AbortError');
    caller.abort(reason);
    await expect(load({ body: whole }, caller.signal).list).rejects.toBe(reason);
  });
});
