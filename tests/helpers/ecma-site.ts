/**
 * @fileoverview Ecma's and TC39's sites for `fakeHosts()`: every edition of ECMA-262 and ECMA-402 at its address, and the drafts of the next ones, ECMA-262's in its 39 pages, from the excerpts in `tests/fixtures/ecma/`.
 * @module tests/helpers/ecma-site
 */

import type { FakePage } from './fake-hosts.js';
import { fixtureBytes, fixtureText } from './fixtures.js';
import { replaced } from './nist-site.js';

export const DRAFT_262 = 'https://tc39.es/ecma262/multipage/';
export const DRAFT_402 = 'https://tc39.es/ecma402/';
/** The script with which the pages of the draft send on old links. */
export const PAGES_OF_IDS = 'https://tc39.es/ecma262/assets/js/multipage.js';

/** TC39 names the charset, and Ecma leaves it to the page. */
export const draftPage = (body: string, more: Partial<FakePage> = {}): FakePage => ({
  body,
  contentType: 'text/html; charset=utf-8',
  ...more,
});

/** The editions of which more than the title page is kept. */
const EXCERPTS: ReadonlySet<string> = new Set([
  '262-5.1',
  '262-6',
  '262-7',
  '262-16',
  '262-17',
  '402-13',
]);

/** Where an excerpt of an edition is: `262-17`, `402-1`. */
export const editionPath = (name: string): string =>
  EXCERPTS.has(name) ? `ecma/${name}.html` : `ecma/titles/${name}.0.html`;

/** The page of an edition, by standard and number, with the validators that Ecma sent for the seventeenth. */
export const editionPage = (
  name: string,
  body: Uint8Array | string = fixtureBytes(editionPath(name)),
): FakePage => ({
  body,
  contentType: 'text/html',
  etag: '"7f64e8-655767ad65edc-gzip"',
  lastModified: 'Tue, 30 Jun 2026 11:00:15 GMT',
});

/** `https://262.ecma-international.org/17.0/` of `262-17`. */
export function editionAddress(name: string): string {
  const [standard, number = ''] = name.split('-');
  return `https://${standard}.ecma-international.org/${number.includes('.') ? number : `${number}.0`}/`;
}

/** A line of the menu of the ECMA-262 draft, as printed. */
export interface MenuLine {
  /** Without the number. */
  heading: string;
  id: string;
  /** `23.1.3`, and `B` of "Annex B". */
  number?: string;
  /** The name of the page, `index` for the first. */
  page: string;
  /** The markup of the number, for a heading. */
  printed: string;
}

const plain = (markup: string) =>
  markup
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** The menu of the draft's first page, in order. */
export const menuOf = (index: string): MenuLine[] =>
  [
    ...index.matchAll(
      /<a href=(?:\.\/|([a-z\d-]+)\.html)#([^\s>]+) title=(?:"[^"]*"|\S+?)>(<span class=secnum>(.*?)<\/span> )?((?:(?!<\/a>|<\/span>).)*)<\/a>/g,
    ),
  ].map(([, page = 'index', id = '', printed = '', number, heading = '']) => {
    const [, label] = /^(?:Annex )?([A-Z\d.]+)\b/.exec(plain(number ?? '')) ?? [];
    return { page, id, heading: plain(heading), printed, ...(label && { number: label }) };
  });

/** The pages kept from the real site. */
const CAPTURED: ReadonlySet<string> = new Set([
  'error-handling-and-language-extensions',
  'numbers-and-dates',
  'indexed-collections',
  'additional-ecmascript-features-for-web-browsers',
  'copyright-and-software-license',
]);

/** A page that wasn't kept: the first lines and the last of one that was, with the headings that the menu places on this page between them, each in the one before, in the site's markup. */
function headingsOnly(lines: readonly MenuLine[]): string {
  const whole = fixtureText('ecma/262-draft/error-handling-and-language-extensions.html');
  const from = whole.indexOf('<emu-clause');
  const end = '\n</emu-clause>';
  const headings = lines.reduceRight((inner, { heading, id, number, printed }) => {
    const [tag, back] =
      number === undefined ? ['emu-annex', ' back-matter=""'] : ['emu-clause', ''];
    const name = printed.includes('Annex') ? 'emu-annex' : tag;
    return `<${name}${back} id=${id}>\n  <h1>${printed}${heading}</h1>${inner}\n</${name}>`;
  }, '');
  return `${whole.slice(0, from)}${headings}${whole.slice(whole.lastIndexOf(end) + end.length)}`;
}

/** Every page of the ECMA-262 draft and its script of ids, by address. */
export function draft262(
  index = fixtureText('ecma/262-draft/index.html'),
): Record<string, FakePage> {
  const lines = menuOf(index).filter(({ page }) => page !== 'index');
  return {
    [DRAFT_262]: draftPage(index, { etag: 'W/"6b2b7e71-8f510"' }),
    [PAGES_OF_IDS]: {
      body: fixtureText('ecma/262-draft/multipage.js'),
      contentType: 'application/javascript; charset=utf-8',
    },
    ...Object.fromEntries(
      [...new Set(lines.map(({ page }) => page))].map((name) => [
        `${DRAFT_262}${name}.html`,
        draftPage(
          CAPTURED.has(name)
            ? fixtureText(`ecma/262-draft/${name}.html`)
            : headingsOnly(lines.filter(({ page }) => page === name)),
        ),
      ]),
    ),
  };
}

/** The draft of ECMA-402, on one page. */
export const draft402 = (): FakePage =>
  draftPage(fixtureText('ecma/402-draft.html'), { etag: 'W/"6b2be39f-115bdc"' });

/** The page of the seventeenth edition of ECMA-262 with another line of its edition, for one that isn't out yet. */
export const laterEdition = (line: string): FakePage =>
  editionPage(
    '262-18',
    replaced(fixtureText(editionPath('262-17')), 'ECMA-262, 17th edition, June 2026', line),
  );
