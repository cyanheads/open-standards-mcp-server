/**
 * @fileoverview Reads what one page of a PDF holds from PDF.js: its pieces of text, corrected for their fonts, and its tags.
 * @module src/services/sources/shared/pdf/page-content
 */

import type { PDFPageProxy } from 'unpdf/pdfjs';
import { markDoubledLetters, needsFontName, readSymbols } from './font-text.js';
import type { PageItem, TagNode } from './tagged-page.js';
import { readRun } from './text-lines.js';

export interface PageContent {
  /** Heights of the lower and the upper edge, in points. */
  edges: { bottom: number; top: number };
  /** In the order the page draws them. */
  items: PageItem[];
  /** Counted from 1. */
  page: number;
  /** Absent on a page without tags. */
  tags?: TagNode;
}

/** The names that the page's fonts have in the file. PDF.js knows them only after it has read how the whole page is drawn. */
async function fontNames(page: PDFPageProxy): Promise<(id: string) => string | undefined> {
  await page.getOperatorList();
  return (id) => {
    const font: unknown = page.commonObjs.has(id) ? page.commonObjs.get(id) : undefined;
    const isNamed = typeof font === 'object' && font !== null && 'name' in font;
    return isNamed && typeof font.name === 'string' ? font.name : undefined;
  };
}

/** Reads one page. The document must be open with `fontExtraProperties`. */
export async function readPageContent(page: PDFPageProxy): Promise<PageContent> {
  const { items: found } = await page.getTextContent({ includeMarkedContent: true });
  // The type leaves out that a page without tags gives null.
  const tags: TagNode | null = await page.getStructTree();
  const runs = found.flatMap((item) => ('str' in item ? [readRun(item)] : []));
  const nameOf = runs.some(({ text }) => needsFontName(text)) ? await fontNames(page) : undefined;
  const texts = markDoubledLetters(
    runs.map((run) => ({ ...run, text: readSymbols(run.text, nameOf?.(run.font)) })),
  );

  let at = 0;
  const items = found.flatMap((item): PageItem[] => {
    if ('str' in item) {
      const run = texts[at++];
      return run ? [{ type: 'text', run }] : [];
    }
    if (item.type === 'endMarkedContent') return [{ type: 'end' }];
    // The type leaves out the tag, too.
    const tag = 'tag' in item && typeof item.tag === 'string' ? item.tag : undefined;
    return [{ type: 'begin', ...(item.id && { id: item.id }), ...(tag && { tag }) }];
  });
  const [, bottom = 0, , top = 0] = page.view;
  return { edges: { bottom, top }, items, page: page.pageNumber, ...(tags && { tags }) };
}
