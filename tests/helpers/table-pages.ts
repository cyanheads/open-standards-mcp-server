/**
 * @fileoverview Reads the excerpts in `tests/fixtures/pdf/tables/` as far as the search for tables needs: the text of each page with its places, the fonts, and the lines that the page draws.
 * @module tests/helpers/table-pages
 */

import { getDocumentProxy } from 'unpdf';
import type { PageText } from '../../src/services/sources/shared/pdf/furniture.js';
import type { PageBlock } from '../../src/services/sources/shared/pdf/page-block.js';
import {
  type PageContent,
  readPageContent,
} from '../../src/services/sources/shared/pdf/page-content.js';
import {
  type FontStyles,
  readFontStyles,
} from '../../src/services/sources/shared/pdf/page-rows.js';
import { type PageRules, readPageRules } from '../../src/services/sources/shared/pdf/page-rules.js';
import type { TextLine, TextRun } from '../../src/services/sources/shared/pdf/text-lines.js';
import {
  type PdfLayout,
  readUntaggedPages,
} from '../../src/services/sources/shared/pdf/untagged-page.js';
import { fixtureBytes, fixtureText } from './fixtures.js';

export interface TablePage {
  content: PageContent;
  rules: PageRules;
  /** In the order the page draws them. */
  runs: TextRun[];
  styles: FontStyles;
}

/** The pages of a PDF, from its bytes or from the path of an excerpt. */
export async function tablePages(file: string | Uint8Array): Promise<TablePage[]> {
  const bytes = typeof file === 'string' ? fixtureBytes(`pdf/tables/${file}`) : file;
  const document = await getDocumentProxy(bytes, { fontExtraProperties: true, verbosity: 0 });
  const pages: TablePage[] = [];
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number);
    const content = await readPageContent(page);
    const runs = content.items.flatMap((item) => (item.type === 'text' ? [item.run] : []));
    const styles = await readFontStyles(page, runs);
    pages.push({ content, rules: await readPageRules(page), runs, styles });
  }
  await document.loadingTask.destroy();
  return pages;
}

/** Rows as they are printed: bars between the cells, and a slash where a line of a cell ends. */
export const shownRows = (rows: readonly (readonly (readonly TextLine[])[])[]): string[] =>
  rows.map((cells) =>
    cells.map((lines) => lines.map(({ text }) => text.trim()).join(' / ')).join(' | '),
  );

/**
 * The blocks of the pages of an excerpt, without their footers. Two pages are too few for the reader to know those by itself.
 *
 * @param foot The footers stand below this height, in points.
 */
export async function readTablePages(
  path: string,
  layout: PdfLayout,
  foot: number,
): Promise<PageText[]> {
  const pages = (await tablePages(path)).map(({ content, ...page }) => {
    const items = content.items.filter((item) => item.type !== 'text' || item.run.baseline > foot);
    return { ...page, content: { ...content, items } };
  });
  return readUntaggedPages(pages, layout);
}

const wordsIn = (text: string) => text.match(/[\p{L}\p{N}]+/gu) ?? [];

/** The words of some lines. Two that are one word or address have no space between them. */
const wordsOf = (lines: readonly TextLine[]) =>
  wordsIn(lines.map(({ text, tight }) => (tight ? text.trimEnd() : `${text} `)).join(''));

const blockWords = (block: PageBlock): string[] =>
  block.kind === 'table'
    ? block.rows.flatMap(({ cells }) => cells.flatMap(wordsOf))
    : [...wordsIn(block.marker ?? ''), ...wordsOf(block.lines)];

/** What is left of `words` when each of `others` has taken out one like it, in their order. */
function without(words: readonly string[], others: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const word of others) counts.set(word, (counts.get(word) ?? 0) + 1);
  return words.filter((word) => {
    const count = counts.get(word) ?? 0;
    counts.set(word, count - 1);
    return count <= 0;
  });
}

/**
 * The words that `pdftotext -layout` finds on the pages of an excerpt, in the file beside it, and that its blocks don't have, and the other way round. The order is not compared, since that program reads a table line by line.
 *
 * @param leftOut What is no text of a page, on purpose, such as footers and the numbers of lines: patterns with the flags `gm`.
 * @throws Error when one of them matches nothing, so that the list says no more than is true.
 */
export function wordChanges(
  path: string,
  pages: readonly PageText[],
  leftOut: readonly RegExp[],
): { added: string[]; lost: string[] } {
  let text = fixtureText(`pdf/tables/${path.replace(/pdf$/, 'txt')}`);
  for (const pattern of leftOut) {
    const rest = text.replace(pattern, ' ');
    if (rest === text) throw new Error(`Nothing on the pages matches ${pattern}`);
    text = rest;
  }
  const printed = wordsIn(text);
  const read = pages.flatMap(({ blocks }) => blocks.flatMap(blockWords));
  return { added: without(read, printed), lost: without(printed, read) };
}
