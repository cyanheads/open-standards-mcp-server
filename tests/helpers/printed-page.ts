/**
 * @fileoverview The words of a printed page and of the document read from it, to show that nothing was lost, added, or moved. It knows nothing of layout: the tags are cut out, and what is left is split at everything that isn't a letter or a digit.
 * @module tests/helpers/printed-page
 */

import type { ParsedSection } from '../../src/domain/model.js';

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  gt: '>',
  lt: '<',
  nbsp: ' ',
  quot: '"',
};

/** Dropped from both sides: the bullet `o`, and the word before the letter or number of a heading, "Appendix A". */
const NOT_KEPT = /^(?:o|appendix|annex|chapter)$/i;

const wordsIn = (text: string) =>
  (text.match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => !NOT_KEPT.test(word));

/** The text of every `pre`, one page after another, with a form feed between them. */
export const printedText = (html: string): string =>
  [...html.matchAll(/<pre\b[^>]*>([\s\S]*?)<\/pre>/g)]
    .map(([, page = '']) =>
      page
        .replace(/<[^>]*>/g, '')
        .replace(/&(?:#(\d+)|(\w+));/g, (whole, code, name) =>
          code ? String.fromCodePoint(Number(code)) : (ENTITIES[name] ?? whole),
        ),
    )
    .join('\n\f');

/** The lines that only a printed page needs, as someone who looks at it names them. */
export interface Furniture {
  /** Matches lines at the bottom of every page. */
  footer?: RegExp;
  /** Matches lines at the top of every page but the first, which has a title there. */
  header?: RegExp;
}

/** The words of a printed text in order, without its headers and footers. */
export const printedWords = (text: string, { footer, header }: Furniture = {}): string[] =>
  wordsIn(
    text
      .split('\f')
      .flatMap((page, i) =>
        page.split('\n').filter((line) => !footer?.test(line) && (i === 0 || !header?.test(line))),
      )
      .join('\n'),
  );

/** The words of a document in order: the number, the heading, and the blocks of each section. The heading of `front` is the title, which its blocks have too. */
export const documentWords = (sections: readonly ParsedSection[]): string[] =>
  wordsIn(
    sections
      .flatMap(({ id, number = '', heading, blocks }) => [
        ...(id === 'front' ? [] : [number, heading]),
        ...blocks.flatMap(({ marker = '', text }) => [marker, text]),
      ])
      .join('\n'),
  );
