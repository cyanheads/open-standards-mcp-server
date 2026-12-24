/**
 * @fileoverview NIST's site for publications, from excerpts of its lists and pages, and the control data it keeps on GitHub, for `fakeHosts()`.
 * @module tests/helpers/nist-site
 */

import type { FakePage } from './fake-hosts.js';
import { fixtureBytes, fixtureText } from './fixtures.js';

export const CSRC = 'https://csrc.nist.gov';
export const FIPS_LIST = `${CSRC}/publications/fips`;
export const SP_LIST = `${CSRC}/publications/sp800`;
const OSCAL = 'https://raw.githubusercontent.com/usnistgov/oscal-content/main/nist.gov';

const contentType = 'text/html; charset=utf-8';

/** An excerpt in `tests/fixtures/nist/lists/`, by its name without `.html`. */
export const pageText = (name: string): string => fixtureText(`nist/lists/${name}.html`);
export const htmlPage = (body: string): FakePage => ({ body, contentType });

/** `text` with `from` replaced where it stands. Throws when it isn't there, so that a changed fixture can't make a test check nothing. */
export function replaced(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`The page doesn't have "${from}".`);
  return text.replaceAll(from, () => to);
}

/** A row of the SP 800 list, as its markup has it: number, address, title, name with stage, status, and date. */
export type ListRow = readonly string[];

/** All 232 rows of the SP 800 list, in NIST's order. */
export const spRows = (): ListRow[] =>
  fixtureText('nist/lists/sp800.tsv')
    .trimEnd()
    .split('\n')
    .map((line) => line.split('\t'));

/** The page of the SP 800 list with these rows, in the markup of its first row, which every row of the real page shares. */
export function spList(rows: readonly ListRow[] = spRows(), stated = 232): string {
  const page = replaced(pageText('sp800'), 'records="232"', `records="${stated}"`);
  const [first = ''] = / *<tr id="result-1">[\s\S]*?<\/tr>\r\n/.exec(page) ?? [];
  const [own = []] = spRows();
  const made = rows.map((row, i) =>
    own.reduce(
      (markup, value, column) => {
        const pattern = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return markup.replace(
          new RegExp(`(?<=[>"]| {24})${pattern}(?=[<"\\r])`, 'g'),
          () => row[column] ?? '',
        );
      },
      first.replace(/(?<=id="[a-z-]+-)1(?=")/g, String(i + 1)),
    ),
  );
  return page.replace(first, () => made.join(''));
}

/** Another publication's page in place of one that wasn't captured: that of SP 800-38D, which nothing replaces, under the other name. */
export const unreplacedPage = (name: string): FakePage =>
  htmlPage(replaced(pageText('sp800-38d'), 'NIST SP 800-38D\r\n', `NIST ${name}\r\n`));

/** Pages of SP 800-126 for the versions whose own weren't captured: that of Rev. 2, which names no replacement, under the other name. */
const scapPage = (name: string): FakePage =>
  htmlPage(replaced(pageText('sp800-126r2'), 'NIST SP 800-126 Rev. 2\r\n', `NIST ${name}\r\n`));

/** The page of the first printing of SP 800-53 Rev. 4 in place of its first or second update, which weren't captured. */
const updatePage = (next: string): FakePage =>
  htmlPage(replaced(pageText('sp800-53r4'), '/r4/upd1/final', `/r4/${next}/final`));

/** Both lists and every captured page, by address. */
export const csrcPages = (): Record<string, FakePage> => ({
  [FIPS_LIST]: htmlPage(pageText('fips')),
  [SP_LIST]: htmlPage(spList()),
  ...Object.fromEntries(
    Object.entries({
      'fips/140-2/upd2/final': 'fips140-2',
      'fips/186-3/final': 'fips186-3',
      'fips/186-4/final': 'fips186-4',
      'fips/186-5/final': 'fips186-5',
      'fips/186-5/ipd': 'fips186-5-ipd',
      'sp/800/16/final': 'sp800-16',
      'sp/800/38/d/final': 'sp800-38d',
      'sp/800/38/d/r1/2prd': 'sp800-38dr1-2prd',
      'sp/800/53/r4/final': 'sp800-53r4',
      'sp/800/53/r4/upd3/final': 'sp800-53r4-upd3',
      'sp/800/53/r5/final': 'sp800-53r5',
      'sp/800/53/r5/upd1/final': 'sp800-53r5-upd1',
      'sp/800/63/2/final': 'sp800-63-2',
      'sp/800/126/r2/final': 'sp800-126r2',
    }).map(([path, name]) => [`${CSRC}/pubs/${path}`, htmlPage(pageText(name))]),
  ),
  [`${CSRC}/pubs/sp/800/53/r4/upd1/final`]: updatePage('upd2'),
  [`${CSRC}/pubs/sp/800/53/r4/upd2/final`]: updatePage('upd3'),
  [`${CSRC}/pubs/sp/800/126/r1/final`]: scapPage('SP 800-126 Rev. 1'),
  [`${CSRC}/pubs/sp/800/126/r3/final`]: scapPage('SP 800-126 Rev. 3'),
  [`${CSRC}/pubs/sp/800/126/a/final`]: scapPage('SP 800-126A'),
});

const jsonFile = (name: string, etag: string): FakePage => ({
  body: fixtureBytes(`nist/controls/${name}.json`),
  contentType: 'text/plain; charset=utf-8',
  etag,
});

const revisionOf53 = (revision: string, profiles: readonly string[]) => {
  const base = `${OSCAL}/SP800-53/rev${revision}/json/NIST_SP-800-53_rev${revision}`;
  return {
    [`${base}_catalog.json`]: jsonFile(`sp800-53r${revision}`, `W/"r${revision}"`),
    ...Object.fromEntries(
      profiles.map((profile) => [
        `${base}_${profile.toUpperCase()}-baseline_profile.json`,
        jsonFile(`sp800-53r${revision}-${profile}`, `W/"r${revision}-${profile}"`),
      ]),
    ),
  };
};

/** The control catalogs and baselines, by address. */
export const oscalFiles = (): Record<string, FakePage> => ({
  ...revisionOf53('4', ['low', 'moderate', 'high']),
  ...revisionOf53('5', ['low', 'moderate', 'high', 'privacy']),
  [`${OSCAL}/SP800-171/rev3/json/NIST_SP800-171_rev3_catalog.json`]: jsonFile(
    'sp800-171r3',
    'W/"171"',
  ),
  [`${OSCAL}/SP800-172/rev3/json/NIST_SP800-172_rev3_catalog.json`]: jsonFile(
    'sp800-172r3',
    'W/"172"',
  ),
  [`${OSCAL}/SP800-218/ver1/json/NIST_SP800-218_ver1_catalog.json`]: jsonFile(
    'sp800-218',
    'W/"218"',
  ),
  [`${OSCAL}/CSF/v2.0/json/NIST_CSF_v2.0_catalog.json`]: jsonFile('csf2.0', 'W/"csf"'),
  [`${OSCAL}/AI100-1/ver1/json/NIST_AI-RMF_v1_catalog.json`]: jsonFile('airmf1.0', 'W/"ai"'),
});
