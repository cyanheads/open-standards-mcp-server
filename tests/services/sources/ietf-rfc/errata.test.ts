/**
 * @fileoverview The RFC Editor's list of errata: real reports against values written by hand from them, the sections that a report's free text names, and lists that are not to be believed.
 * @module tests/services/sources/ietf-rfc/errata
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import type { Erratum } from '../../../../src/domain/model.js';
import { loadErrata, sectionsNamed } from '../../../../src/services/sources/ietf-rfc/errata.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../../helpers/fake-hosts.js';
import { fixtureJson } from '../../../helpers/fixtures.js';

/** The address without the redirect: a conditional request needs it. */
const URL = 'https://www.rfc-editor.org/api/v1/errata.json';

type Report = Record<string, string | null>;
const REAL = fixtureJson('ietf/errata.json') as Report[];

/** Reports about nothing, up to the number at which a list counts as whole. */
const filler = (count: number): Report[] =>
  Array.from({ length: count }, (_, i) => ({
    errata_id: String(100_000 + i),
    'doc-id': 'RFC1',
    errata_status_code: 'Reported',
  }));

const listOf = (reports: readonly Report[], total = 7500): FakePage => ({
  body: JSON.stringify([...reports, ...filler(total - reports.length)]),
  etag: '"7f"',
  lastModified: 'Thu, 24 Dec 2026 01:00:00 GMT',
});

const load = (page: FakePage) => loadErrata(undefined, fakeHosts({ [URL]: page }).io);

/** The errata made from these reports. */
async function errataOf(...reports: Report[]): Promise<Erratum[]> {
  const loaded = await load(listOf(reports));
  if (loaded.state !== 'loaded') throw new Error('The list was not loaded.');
  return (loaded.errata ?? []).slice(0, reports.length);
}

/** One of the real reports, with some of its fields changed. */
function report(id: string, changes: Report = {}): Report {
  const found = REAL.find((each) => each.errata_id === id);
  if (found === undefined) throw new Error(`The excerpt has no report ${id}.`);
  return { ...found, ...changes };
}

describe('the errata', () => {
  it('have what the RFC Editor publishes of each, with line feeds, and without empty fields', async () => {
    expect(await errataOf(...REAL)).toEqual([
      {
        id: '4',
        entryId: 'RFC4866',
        status: 'verified',
        type: 'Editorial',
        sectionText: '6.2',
        sections: ['6.2'],
        original:
          '                                                           Enhanced\n    Router Optimization does not make assumptions on the relationship\n    ^^^^^^\n    between mobile and correspondent nodes.',
        corrected:
          '                                                           Enhanced\n    Route Optimization does not make assumptions on the relationship\n    ^^^^^  \n    between mobile and correspondent nodes.',
        notes: 'Page 43, 1st paragraph',
        submitted: '2007-05-14',
        url: 'https://www.rfc-editor.org/errata/eid4',
      },
      {
        id: '6',
        entryId: 'RFC4812',
        status: 'verified',
        type: 'Technical',
        sections: [],
        notes:
          'The running page footer displays the wrong status of the document; \nthe footer displays "Experimental".  However, RFC 4812 is an \nInformational document.  The status is displayed correctly in \nthe document header and in the RFC index.\n\n\n',
        submitted: '2007-03-29',
        url: 'https://www.rfc-editor.org/errata/eid6',
      },
      {
        id: '70',
        entryId: 'RFC4519',
        status: 'held',
        type: 'Editorial',
        sectionText: 'Appendix A says:',
        sections: ['A'],
        original:
          '      18. Removed Section 2.4 (Source).  Replaced the source table with\n          explicit references for each definition.',
        corrected:
          '      18. Removed Section 4 (Source).  Replaced the source table with\n          explicit references for each definition.',
        submitted: '2006-07-07',
        url: 'https://www.rfc-editor.org/errata/eid70',
      },
      {
        id: '495',
        entryId: 'RFC2119',
        status: 'verified',
        type: 'Technical',
        sectionText: '1',
        sections: ['1'],
        original:
          '1. MUST   This word, or the terms "REQUIRED" or "SHALL", mean that the\n   definition is an absolute requirement of the specification.\n\n',
        corrected:
          '1. MUST   This word, or the terms "REQUIRED" or "SHALL", means that the\n   definition is an absolute requirement of the specification.\n',
        submitted: '2001-05-31',
        url: 'https://www.rfc-editor.org/errata/eid495',
      },
      expect.objectContaining({
        id: '1400',
        entryId: 'RFC2819',
        status: 'rejected',
        sectionText: '1 2 &3',
        sections: ['1', '2', '3'],
      }),
      {
        id: '1784',
        entryId: 'RFC59',
        status: 'held',
        type: 'Editorial',
        sectionText: 'GLOBAL',
        sections: [],
        original: '"cease on link" flow control scheme\nproposed in RFC 35 by UCLA',
        corrected: '"cease on link" flow control scheme\nproposed in RFC 36 by UCLA',
        submitted: '2009-05-15',
        url: 'https://www.rfc-editor.org/errata/eid1784',
      },
      expect.objectContaining({ id: '7051', entryId: 'RFC793', status: 'rejected' }),
      expect.objectContaining({ id: '8850', entryId: 'RFC2119', status: 'reported' }),
    ]);
  });

  it('leave out who sent a report and who judged it', async () => {
    const [name, judge] = [report('4').submitter_name, report('4').verifier_name];
    expect([name, judge]).toEqual(['Alfred Hoenes', 'Christian Vogt']);
    const errata = JSON.stringify(await errataOf(...REAL));
    expect(errata).not.toContain('Hoenes');
    expect(errata).not.toContain('Vogt');
  });

  it('have no field for what a report lacks or has as null', async () => {
    const nothing = {
      correct_text: null,
      errata_type_code: null,
      notes: null,
      orig_text: null,
      section: null,
      submit_date: null,
    };
    const { errata_id, errata_status_code, 'doc-id': rfc } = report('4');
    const bare = { errata_id, errata_status_code, 'doc-id': rfc } as Report;
    const expected = {
      id: '4',
      entryId: 'RFC4866',
      status: 'verified',
      sections: [],
      url: 'https://www.rfc-editor.org/errata/eid4',
    };
    expect(await errataOf(report('4', nothing), bare)).toStrictEqual([expected, expected]);
  });

  it('have no NUL character', async () => {
    const nul = String.fromCodePoint(0);
    const [erratum] = await errataOf(report('4', { notes: `a${nul}b`, orig_text: nul }));
    expect(erratum).toMatchObject({ notes: 'ab' });
    expect(erratum).not.toHaveProperty('original');
  });

  it('name an RFC by its number, however the publisher pads it', async () => {
    const [erratum] = await errataOf(report('1784', { 'doc-id': 'RFC0059' }));
    expect(erratum?.entryId).toBe('RFC59');
  });
});

describe('the request for the list', () => {
  const have = {
    etag: '"7f"',
    lastModified: 'Thu, 24 Dec 2026 01:00:00 GMT',
    readAt: '2026-12-23',
  };

  it('has the validators of the copy at hand, and answers that it still stands', async () => {
    const { io, requests } = fakeHosts({ [URL]: listOf(REAL) });
    expect(await loadErrata(have, io)).toEqual({
      state: 'unchanged',
      stamp: { ...have, readAt: READ_AT },
    });
    expect(requests).toEqual([
      { url: URL, ifNoneMatch: '"7f"', ifModifiedSince: 'Thu, 24 Dec 2026 01:00:00 GMT' },
    ]);
  });

  it('gives a changed list with the validators it came with, and no entries', async () => {
    const { io, requests } = fakeHosts({ [URL]: listOf(REAL) });
    const loaded = await loadErrata({ ...have, etag: '"7e"' }, io);
    expect(loaded).toMatchObject({
      state: 'loaded',
      stamp: { ...have, readAt: READ_AT },
      entries: [],
    });
    expect(requests).toHaveLength(1);
  });

  it('goes to one address, once, when nothing is at hand', async () => {
    const { io, requests } = fakeHosts({ [URL]: listOf(REAL) });
    await loadErrata(undefined, io);
    expect(requests).toEqual([{ url: URL }]);
  });
});

describe('a list that is not to be believed', () => {
  const refused = {
    code: JsonRpcErrorCode.ServiceUnavailable,
    data: { reason: 'source_unavailable', url: URL },
  };

  it('is one with fewer than 7,500 reports', async () => {
    const whole = await load(listOf(REAL, 7500));
    expect(whole.state === 'loaded' && whole.errata?.length).toBe(7500);
    await expect(load(listOf(REAL, 7499))).rejects.toMatchObject({
      ...refused,
      message: 'The list of RFC errata came back with only 7499 of them.',
    });
  });

  it.each<[string, Report]>([
    ['a status nobody knows', report('4', { errata_status_code: 'Pending' })],
    ['no status', report('4', { errata_status_code: null })],
    ['an RFC without a number', report('4', { 'doc-id': 'RFC' })],
    ['a document that is no RFC', report('4', { 'doc-id': 'BCP14' })],
    ['an id that is no number', report('4', { errata_id: 'eid4' })],
    ['a date that is none', report('4', { submit_date: '2007-02-30' })],
  ])('is one that has %s', async (_, broken) => {
    await expect(load(listOf([...REAL, broken]))).rejects.toMatchObject({
      ...refused,
      message: 'The list of RFC errata does not have the form it should.',
    });
  });

  it.each<[string, FakePage]>([
    ['an object', { body: '{"errata":[]}' }],
    ['an empty body', {}],
    ['an error page with status 200', { body: '<html><body>Bad gateway</body></html>' }],
    ['a body cut short', { body: String(listOf(REAL).body).slice(0, -20) }],
    ['a status that is an error', { status: 503 }],
    ['no answer', { fails: unreachable(URL) }],
  ])('is %s', async (_, page) => {
    await expect(load(page)).rejects.toMatchObject(refused);
  });

  it('is not what a cancelled call reports', async () => {
    const reason = new DOMException('The caller left.', 'AbortError');
    const { io } = fakeHosts({ [URL]: listOf(REAL) }, AbortSignal.abort(reason));
    await expect(loadErrata(undefined, io)).rejects.toBe(reason);
  });
});

/** Real texts of the field `section`, each with the sections it names. */
describe('the sections that a report names', () => {
  it.each<[string, string[]]>([
    ['15.6.4', ['15.6.4']],
    ['5.1.', ['5.1']],
    [' 4.1 ', ['4.1']],
    ['3.3.3.2.1.', ['3.3.3.2.1']],
    ['s7.3', ['7.3']],
    ['section-7.1', ['7.1']],
    ['Section 4, 5', ['4', '5']],
    ['sec 2, page 4', ['2']],
    ['§ 4.2', ['4.2']],
    ['B.2', ['B.2']],
    ['A', ['A']],
    ['Appendix A.5', ['A.5']],
    ['appendix-C', ['C']],
    ['APPENDIX-I', ['I']],
    ['Annex B.1', ['B.1']],
    ['App. A,p.35', ['A']],
    ['Appendix A2 says:', ['A.2']],
    ['appendix b', ['B']],
    ['II', ['II']],
  ])('one in %j', (text, sections) => {
    expect(sectionsNamed(text)).toEqual(sections);
  });

  it.each<[string, string[]]>([
    ['1,3,4', ['1', '3', '4']],
    ['4.1 and 4.2', ['4.1', '4.2']],
    ['1; 4.1.3', ['1', '4.1.3']],
    ['12.1 / 12.2', ['12.1', '12.2']],
    ['1 2 &3', ['1', '2', '3']],
    ['2.4.1 + AppB', ['2.4.1', 'B']],
    ['3.1 4.8 7', ['3.1', '4.8', '7']],
    ['A.1 to A.4', ['A.1', 'A.4']],
    ['9.1 - 9.3', ['9.1', '9.3']],
    ['4.2-4.4', ['4.2', '4.4']],
    ['2-11', ['2', '11']],
    ['4.5.1/Appx.B', ['4.5.1', 'B']],
    ['4.1 and A. D', ['4.1', 'D']],
    ['A. C & A. D', ['C', 'D']],
    ['15 & Apdx A', ['15', 'A']],
    ['4.8 (also 4.10.1)', ['4.8', '4.10.1']],
    ['5.1 (and 4.4)', ['5.1', '4.4']],
    ['11.6 (also Appendix B.2.3, B.2.4)', ['11.6', 'B.2.3', 'B.2.4']],
    ['10.1 and 11.', ['10.1', '11']],
    ['In Sections 7.8, 7.9, and 8.4.1', ['7.8', '7.9', '8.4.1']],
    ['Section 13 2.1, 4.2, 4.3, 6.2', ['13', '2.1', '4.2', '4.3', '6.2']],
  ])('several in %j, in its order', (text, sections) => {
    expect(sectionsNamed(text)).toEqual(sections);
  });

  it('each of them once', () => {
    expect(sectionsNamed('4.2, 4.1, 4.2')).toEqual(['4.2', '4.1']);
  });

  /** The page, the figure, and the paragraph come after a section and are none. */
  it.each<[string, string[]]>([
    ['8.2, p.67', ['8.2']],
    ['12, page 37', ['12']],
    ['2.1.3 page 10', ['2.1.3']],
    ['2, pg.2/3', ['2']],
    ['4, 3rd para', ['4']],
    ['2.6, Table 1, first entry', ['2.6']],
    ['4, tables 1-4', ['4']],
    ['16.1 (4)', ['16.1']],
    ['1 (and 1.*)', ['1']],
    ['3.1.15-17', ['3.1.15']],
    ['4.6.3-1', ['4.6.3']],
    ['8.2.11 + .18', ['8.2.11']],
    ['6. of all scripts', ['6']],
    ['15.1. Normative Ref', ['15.1']],
    ['1 Introduction', ['1']],
    ['2.2 Cause', ['2.2']],
    ['Appendix A.2. 1993 ASN.1 Module says:', ['A.2']],
    ['In Section 3.7, page 43, it says:', ['3.7']],
    ['In Section A.2 The Options field:', ['A.2']],
  ])('and nothing else that %j mentions', (text, sections) => {
    expect(sectionsNamed(text)).toEqual(sections);
  });

  it.each([
    '',
    'N/A',
    'n/a',
    'GLOBAL',
    'Abstract',
    'Page 89',
    'On page 14, it says:',
    'Figure 3',
    'Table 1',
    'Introduction',
    'In the Header:',
    'In the Introduction, fourth paragraph, it says:',
    'A number of details in RFC 793 were corrected, modified, or clarified',
    'Appendix',
    'Appendix 1',
    'In the Appendix:',
    'Examples in various sections (2.4, 2.4.18, etc.)',
    'Errors (1)-(10) of 19',
    '4055',
    '202207990',
    '11a',
    'all',
    'IMAP protoco',
  ])('none in %j', (text) => {
    expect(sectionsNamed(text)).toEqual([]);
  });
});
