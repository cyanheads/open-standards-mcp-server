/**
 * @fileoverview Reads a publisher's PDF into sections, within limits of size and pages, one file at a time.
 * @module src/services/sources/shared/pdf-reader
 */

import { setImmediate as nextTurn } from 'node:timers/promises';
import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { getDocumentProxy } from 'unpdf';
import type { PDFDocumentProxy, PDFPageProxy } from 'unpdf/pdfjs';
import type { ParsedSection } from '../../../domain/model.js';
import { settleContents } from './pdf/contents.js';
import { type PageText, placeArtifacts } from './pdf/furniture.js';
import { findHeadings } from './pdf/headings.js';
import { hasOnlyHiddenText } from './pdf/hidden-text.js';
import { placeNotes } from './pdf/notes.js';
import { readOutline } from './pdf/outline.js';
import { readPageContent } from './pdf/page-content.js';
import { readFontStyles } from './pdf/page-rows.js';
import { readPageRules } from './pdf/page-rules.js';
import { buildSections } from './pdf/sections.js';
import { readTaggedPage } from './pdf/tagged-page.js';
import { type PdfLayout, readUntaggedPages, type UntaggedPage } from './pdf/untagged-page.js';

export interface PdfFile {
  /** The reader takes them over: the array is empty afterwards. */
  bytes: Uint8Array;
  /** What the publisher's files without tags have in common. It says nothing about one that is read by its tags. */
  layout?: PdfLayout;
  signal: AbortSignal;
  /** Address of the file. A section's link is `${url}#page=${page}`. */
  url: string;
}

export type PdfReading =
  | { state: 'read'; sections: ParsedSection[] }
  | { state: 'unreadable'; why: 'no_text' | 'too_large' | 'too_long' };

/** A larger file is not read. */
export const MOST_BYTES = 25 * 1024 * 1024;
const MOST_PAGES = 1000;

/** The callers that wait while another file is read, first come first. */
const waiting: (() => void)[] = [];
let isReading = false;

/** Waits until no other file is being read. Call the result when done. Rejects with the signal's reason when that fires first. */
async function takeTurn(signal: AbortSignal): Promise<() => void> {
  signal.throwIfAborted();
  if (isReading) {
    const { promise, reject, resolve } = Promise.withResolvers<void>();
    const start = () => {
      signal.removeEventListener('abort', leave);
      resolve();
    };
    const leave = () => {
      waiting.splice(waiting.indexOf(start), 1);
      reject(signal.reason);
    };
    signal.addEventListener('abort', leave, { once: true });
    waiting.push(start);
    await promise;
  }
  isReading = true;
  return () => {
    const next = waiting.shift();
    // The turn goes straight to the next caller, so that nobody new gets in between.
    if (next) next();
    else isReading = false;
  };
}

/** Whether PDF.js found something wrong with a file. It names such an error by its kind, `InvalidPDFException`, `PasswordException`, or `UnknownErrorException` for all that it has no kind for. Any other error is a mistake in this program, or the caller's own. */
const isDamage = (error: unknown) => error instanceof Error && error.name.endsWith('Exception');

/** Reads one page with `read`. A page that PDF.js can't read makes the whole file unreadable: a gap must not look like a removed section. */
async function readPage<T>(
  document: PDFDocumentProxy,
  number: number,
  { signal }: PdfFile,
  read: (page: PDFPageProxy) => Promise<T>,
): Promise<T> {
  await nextTurn();
  signal.throwIfAborted();
  const page = await document.getPage(number);
  const content = await read(page);
  page.cleanup();
  return content;
}

/** Pages looked at to tell what kind of file it is. */
const SAMPLE = 8;

/** What `read` gives for a few pages, spread over the whole file. */
async function readSample<T>(
  document: PDFDocumentProxy,
  file: PdfFile,
  read: (page: PDFPageProxy) => Promise<T>,
): Promise<T[]> {
  const sample: T[] = [];
  const step = Math.max(1, document.numPages / SAMPLE);
  for (let at = 1; at <= document.numPages; at += step) {
    sample.push(await readPage(document, Math.floor(at), file, read));
  }
  return sample;
}

/** Whether a file is a scan, such as SP 800-16. A cover that was added later is typeset. */
async function isScan(document: PDFDocumentProxy, file: PdfFile): Promise<boolean> {
  const sample = await readSample(document, file, hasOnlyHiddenText);
  return sample.filter(Boolean).length > sample.length / 2;
}

/** Whether most of the text of a file is in its tags. SP 800-92 has none, and of SP 800-16, a scan, half a percent of the text is in one. */
async function isTagged(document: PDFDocumentProxy, file: PdfFile): Promise<boolean> {
  let [inTags, inAll] = [0, 0];
  for (const { items, tags } of await readSample(document, file, readPageContent)) {
    const known = new Set<string>();
    const nodes = tags ? [tags] : [];
    for (let node = nodes.pop(); node; node = nodes.pop()) {
      for (const child of node.children) {
        if ('role' in child) nodes.push(child);
        else known.add(child.id);
      }
    }
    const open: boolean[] = [];
    for (const item of items) {
      if (item.type === 'begin') {
        open.push((open.at(-1) ?? false) || (item.id !== undefined && known.has(item.id)));
      } else if (item.type === 'end') open.pop();
      else {
        const length = item.run.text.trim().length;
        inAll += length;
        if (open.at(-1)) inTags += length;
      }
    }
  }
  return inTags > inAll / 2;
}

async function readTagged(document: PDFDocumentProxy, file: PdfFile): Promise<PageText[]> {
  const pages: PageText[] = [];
  for (let number = 1; number <= document.numPages; number++) {
    const content = await readPage(document, number, file, readPageContent);
    const { edges, items, page, tags } = content;
    if (tags) pages.push({ edges, page, ...readTaggedPage(page, items, tags) });
  }
  return pages;
}

async function readUntagged(document: PDFDocumentProxy, file: PdfFile): Promise<PageText[]> {
  const pages: UntaggedPage[] = [];
  for (let number = 1; number <= document.numPages; number++) {
    pages.push(
      await readPage(document, number, file, async (page) => {
        const content = await readPageContent(page);
        const runs = content.items.flatMap((item) => (item.type === 'text' ? [item.run] : []));
        const styles = await readFontStyles(page, runs);
        return file.layout?.hasRuledTables
          ? { content, rules: await readPageRules(page), styles }
          : { content, styles };
      }),
    );
  }
  return readUntaggedPages(pages, file.layout);
}

async function readDocument(document: PDFDocumentProxy, file: PdfFile): Promise<PdfReading> {
  if (document.numPages > MOST_PAGES) return { state: 'unreadable', why: 'too_long' };
  const hasTags = !file.layout?.ignoresTags && (await isTagged(document, file));
  if (!hasTags && (await isScan(document, file))) return { state: 'unreadable', why: 'no_text' };
  const pages = await (hasTags ? readTagged : readUntagged)(document, file);
  const outline = await readOutline(document);
  const blocks = placeArtifacts(pages).flatMap((page) => settleContents(placeNotes(page)));
  const { omitsUsualParts } = file.layout ?? {};
  let headings = findHeadings(blocks, outline, omitsUsualParts);
  if (!hasTags) {
    // The outline of the AI RMF leads to the wrong pages for a third of its chapters, and the contents list names them all.
    const listed = findHeadings(blocks, [], omitsUsualParts);
    if (listed.length > headings.length) headings = listed;
  }
  const sections = buildSections(blocks, headings, file.url);
  return sections.length > 0
    ? { state: 'read', sections }
    : { state: 'unreadable', why: 'no_text' };
}

/**
 * Reads a file of up to 25 MB and 1,000 pages into sections, in document order. Every block has its page. Files wait for each other, and between two pages the event loop goes on.
 *
 * The text before the first heading is a section with the id and role `front`, and the lines of a contents list are in one with the role `toc`.
 *
 * @throws McpError with `data.reason: 'source_unavailable'` when the bytes are no PDF, ask for a password, or are damaged in any place that is read. The signal's own reason when that fires, also while the file waits for its turn.
 */
export async function readPdf(file: PdfFile): Promise<PdfReading> {
  if (file.bytes.byteLength > MOST_BYTES) return { state: 'unreadable', why: 'too_large' };
  const endTurn = await takeTurn(file.signal);
  try {
    file.signal.throwIfAborted();
    const document = await getDocumentProxy(file.bytes, {
      fontExtraProperties: true,
      verbosity: 0,
    });
    try {
      return await readDocument(document, file);
    } finally {
      await document.loadingTask.destroy();
    }
  } catch (cause) {
    if (!isDamage(cause)) throw cause;
    throw serviceUnavailable(
      "The publisher's file could not be read as a PDF.",
      { reason: 'source_unavailable', url: file.url },
      { cause },
    );
  } finally {
    endTurn();
  }
}
