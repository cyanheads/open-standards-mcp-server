/**
 * @fileoverview The words of an HTML page and of the document read from it, to show that nothing was lost, added, or moved. It knows nothing of sections or blocks: the tags are cut out with patterns, and what is left is split at everything that isn't a letter or a digit.
 * @module tests/helpers/page-words
 */

import type { ParsedSection } from '../../src/domain/model.js';

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  apos: "'",
  copy: '©',
  ge: '≥',
  gt: '>',
  ldquo: '“',
  le: '≤',
  lt: '<',
  mdash: '—',
  minus: '−',
  nbsp: ' ',
  ndash: '–',
  quot: '"',
  rdquo: '”',
  reg: '®',
  rsquo: '’',
  sect: '§',
};

/** Elements that a browser doesn't show, and those of a program. */
const HIDDEN =
  /<!--[\s\S]*?-->|<(head|script|style|template|noscript|svg|button|select|textarea|object)\b[\s\S]*?<\/\1\s*>/gi;
/** Every other tag stands between two words. */
const IN_A_WORD =
  /<\/?(?:a|abbr|b|bdi|bdo|big|cite|code|data|del|dfn|em|font|i|ins|kbd|mark|q|rfc|s|samp|small|span|strong|sub|time|tt|u|var|wbr)\b[^>]*>/gi;
/** Zero-width space, word joiner, byte order mark, and soft hyphen: they split no word. */
const INVISIBLE = new RegExp(`[${String.fromCodePoint(0x200b, 0x2060, 0xfeff, 0xad)}]`, 'g');

const wordsIn = (text: string) => text.replace(INVISIBLE, '').match(/[\p{L}\p{N}]+/gu) ?? [];

/** A page without what a browser doesn't show, and without what `leftOut` matches. */
function shown(html: string, leftOut: readonly RegExp[]): string {
  let page = html.replace(HIDDEN, ' ');
  for (const pattern of leftOut) {
    const rest = page.replace(pattern, ' ');
    if (rest === page) throw new Error(`Nothing on the page matches ${pattern}`);
    page = rest;
  }
  return page;
}

/**
 * The words that a page shows, in order.
 *
 * @param leftOut What the document doesn't have, on purpose: patterns with the flag `g`, cut out one after another.
 * @throws Error when one of them matches nothing, so that the list says no more than is true, and for a character reference that `ENTITIES` doesn't have.
 */
export function pageWords(html: string, leftOut: readonly RegExp[] = []): string[] {
  return wordsIn(
    shown(html, leftOut)
      .replace(/<sup>(st|nd|rd|th)<\/sup>/gi, '$1')
      .replace(IN_A_WORD, '')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (whole, decimal, hex, name) => {
        if (decimal) return String.fromCodePoint(Number(decimal));
        if (hex) return String.fromCodePoint(Number.parseInt(hex, 16));
        const known = ENTITIES[name];
        if (known === undefined) throw new Error(`Add ${whole} to the test helper.`);
        return known;
      }),
  );
}

/** `4.`, `b.`, `iii.`: a number that a browser makes, so that the page's own text doesn't have it. */
const COUNTED = /^(?:\d+|[a-z]{1,5})\.$/i;

/** The words of a document in order: the number, the heading, and the blocks of each section. The heading of `front` is the title, which isn't one of its blocks. */
export const documentWords = (sections: readonly ParsedSection[]): string[] =>
  sections.flatMap(({ id, number = '', heading, blocks }) =>
    wordsIn(
      [
        ...(id === 'front' ? [] : [number, heading]),
        ...blocks.flatMap(({ marker = '', text }) => [COUNTED.test(marker) ? '' : marker, text]),
      ].join('\n'),
    ),
  );

/** The first words that a page shows from a fragment on: from the element with that id, or an `a` with that name. */
export function wordsAt(html: string, fragment: string, count = 6): string[] {
  const name = fragment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const at = html.search(new RegExp(`<[a-z][^<>]*\\s(?:id|name)=(["']?)${name}\\1[\\s>]`, 'i'));
  if (at === -1) throw new Error(`Nothing on the page has the id "${fragment}".`);
  return pageWords(html.slice(at, at + 20_000).replace(/<[^>]*$/, '')).slice(0, count);
}

/** The first words of a text, for comparison with `wordsAt()`. */
export const firstWords = (text: string, count = 6): string[] => wordsIn(text).slice(0, count);

/** Ids that a tool makes for its own links. Nobody cites them. */
const GENERATED = /^(?:ref-for-|_ref_|iref-|issue-container-|h-note)/;

/** Every id on a page that a citation can name, sorted. */
export const pageIds = (html: string, leftOut: readonly RegExp[] = []): string[] =>
  [...shown(html, leftOut).matchAll(/<[a-z][^<>]*?\sid=(["']?)([^"'\s>]+)\1/gi)]
    .map(([, , id = '']) => id)
    .filter((id) => !GENERATED.test(id))
    .sort();

/** Every id that finds a section or a block of a document, sorted. */
export const documentIds = (sections: readonly ParsedSection[]): string[] =>
  sections
    .flatMap(({ blocks, ids = [] }) => [...ids, ...blocks.flatMap((block) => block.ids ?? [])])
    .sort();
