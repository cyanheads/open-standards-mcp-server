/**
 * @fileoverview The lines of a document typed for a printer, from the RFC Editor's HTML or from a text file.
 * @module src/services/sources/shared/printed-lines
 */

import { visibleText } from './html-reader.js';
import { walkHtml } from './html-walk.js';

/** One printed line. */
export interface Line {
  /** Set when the line holds text that the RFC Editor marked as a heading. That is right most of the time. */
  heading?: { anchor?: string; level: number; end: number };
  ids: string[];
  /** Printed in grey: the RFC Editor's tool marks the first and last line of most pages that way. */
  isGrey: boolean;
  /** Part of a page's header or footer. Set by `leaveOutPageFurniture()`. */
  isLeftOut: boolean;
  /** Position of its page in the document. */
  page: number;
  /** Tabs are 8 spaces, and spaces at its end are dropped. */
  text: string;
}

/** A document's lines, with what is known of each page. */
export interface PrintedPages {
  lines: Line[];
  /** The fragment of each page that has one: `page-12`, `page-iii`. */
  pageIds: (string | undefined)[];
  /** In the same form, the number printed on a page. It can be cited where nothing can be linked to. Set by `leaveOutPageFurniture()`. */
  printedIds: (string | undefined)[];
}

export const isBlank = ({ text }: Line) => text === '';
export const indentOf = (text: string) => text.length - text.trimStart().length;

/** The title is marked as a heading of the first level that has no anchor. */
export const isTitle = ({ heading }: Line) => heading?.level === 1 && heading.anchor === undefined;

const newLine = (page: number): Line => ({
  ids: [],
  isGrey: false,
  isLeftOut: false,
  page,
  text: '',
});

/** Reads the lines out of the RFC Editor's page. Only text in a `pre` is the document's. */
function linesFromHtml(html: string): PrintedPages {
  const lines: Line[] = [];
  const pageIds: (string | undefined)[] = [undefined];
  let line = newLine(0);
  let preDepth = 0;
  let greyDepth = 0;
  let heading: { anchor?: string; level: number } | undefined;
  const endLine = (page: number) => {
    lines.push(line);
    line = newLine(page);
  };
  walkHtml(html, {
    open(element) {
      const { id, tag } = element;
      if (tag === 'pre') {
        preDepth++;
        if (element.has('newpage')) {
          pageIds.push(undefined);
          endLine(pageIds.length - 1);
        }
        return;
      }
      if (preDepth === 0) return;
      const level =
        tag === 'span' ? /^h([1-6])$/.exec(element.attributes.get('class') ?? '') : null;
      if (level) heading = { level: Number(level[1]) };
      if (tag === 'span' && element.has('grey')) greyDepth++;
      if (id === undefined) return;
      if (heading && element.has('selflink')) {
        heading.anchor = id;
        if (line.heading) line.heading.anchor = id;
      } else if (id.startsWith('page-')) pageIds[pageIds.length - 1] ??= id;
      else line.ids.push(id);
      return;
    },
    close(element) {
      if (element.tag === 'pre') preDepth--;
      else if (element.tag === 'span' && element.has('grey')) greyDepth--;
      else if (/^h[1-6]$/.test(element.attributes.get('class') ?? '')) heading = undefined;
    },
    text(text) {
      if (preDepth === 0) return;
      for (const [i, piece] of visibleText(text).split('\n').entries()) {
        if (i > 0) endLine(line.page);
        line.text += piece;
        if (!/\S/.test(piece)) continue;
        if (greyDepth > 0) line.isGrey = true;
        if (heading) {
          line.heading ??= { ...heading, end: 0 };
          line.heading.end = line.text.length;
        }
      }
    },
  });
  lines.push(line);
  return { lines, pageIds, printedIds: [] };
}

/** Reads the lines of a text file whose pages are separated by form feeds. */
function linesFromText(text: string): PrintedPages {
  const pages = text.replace(/\r\n?/g, '\n').split('\f');
  const lines = pages.flatMap((page, i) =>
    page.split('\n').map((line): Line => ({ ...newLine(i), text: visibleText(line) })),
  );
  return { lines, pageIds: pages.map(() => undefined), printedIds: [] };
}

/** Reads the lines of `document`, the RFC Editor's HTML or a text file with form feeds between its pages. */
export function readPrintedPages(document: string, format: 'html' | 'text'): PrintedPages {
  const pages = format === 'html' ? linesFromHtml(document) : linesFromText(document);
  for (const line of pages.lines) {
    line.text = line.text.replaceAll('\t', '        ').replace(/\s/g, ' ').trimEnd();
  }
  return pages;
}
