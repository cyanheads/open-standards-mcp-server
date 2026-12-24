/**
 * @fileoverview WHATWG's sites for `fakeHosts()`: the standards that are one page, and the HTML Standard in its 61 pages, from the excerpts in `tests/fixtures/whatwg/`.
 * @module tests/helpers/whatwg-site
 */

import type { FakePage } from './fake-hosts.js';
import { fixtureText } from './fixtures.js';

export const HTML = 'https://html.spec.whatwg.org/multipage/';

export const htmlPage = (body: string, more: Partial<FakePage> = {}): FakePage => ({
  body,
  contentType: 'text/html; charset=utf-8',
  ...more,
});

/** A line of the HTML Standard's contents, as printed. */
export interface PrintedLine {
  heading: string;
  id: string;
  number?: string;
  /** `forms`. */
  page: string;
}

const plain = (markup: string) =>
  markup
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** The lines of the full table of contents on the HTML Standard's first page, in order. */
export const contentsOf = (index: string): PrintedLine[] =>
  [
    ...index.matchAll(
      /<a href="?([a-z-]+)\.html#([^"\s>]+)"?>(?:<span class=secno>([^<]*)<\/span> )?([\s\S]*?)<\/a>/g,
    ),
  ].map(([, page = '', id = '', number, heading = '']) => ({
    page,
    id,
    heading: plain(heading),
    ...(number !== undefined && { number }),
  }));

/** The pages kept from the real site. */
const CAPTURED: ReadonlySet<string> = new Set([
  'forms',
  'form-control-infrastructure',
  'acknowledgements',
]);

/** A page that wasn't kept: the first lines and the last of `forms.html`, with the headings that the contents place on this page between them, in the site's markup. */
function headingsOnly(lines: readonly PrintedLine[]): string {
  const forms = fixtureText('whatwg/html/forms.html');
  const nav = /<nav>[\s\S]*?<\/nav>/.exec(forms)?.[0] ?? '';
  const headings = lines.map(({ heading, id, number }) => {
    const tag = `h${(number?.split('.').length ?? 1) + 1}`;
    const printed = number === undefined ? '' : `<span class=secno>${number}</span> `;
    return `  <${tag} id=${id}>${printed}${heading}<a href=#${id} class=self-link></a></${tag}>\n`;
  });
  return `${forms.slice(0, forms.indexOf(nav))}${nav}\n${headings.join('')}\n  ${nav}\n\n`;
}

/** Every page of the HTML Standard and its list of ids, by address. */
export function htmlStandard(
  index = fixtureText('whatwg/html/index.html'),
): Record<string, FakePage> {
  const lines = contentsOf(index);
  const pages = [...new Set(lines.map(({ page }) => page))];
  return {
    [HTML]: htmlPage(index, { etag: 'W/"6b297c9f-25edb"' }),
    [`${HTML}fragment-links.json`]: {
      body: fixtureText('whatwg/html/fragment-links.json'),
      contentType: 'application/json',
    },
    ...Object.fromEntries(
      pages.map((name) => [
        `${HTML}${name}.html`,
        htmlPage(
          CAPTURED.has(name)
            ? fixtureText(`whatwg/html/${name}.html`)
            : headingsOnly(lines.filter(({ page }) => page === name)),
        ),
      ]),
    ),
  };
}
