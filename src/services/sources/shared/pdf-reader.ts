/**
 * @fileoverview Reads a publisher's PDF into sections, within limits of size and pages, one file at a time.
 * @module src/services/sources/shared/pdf-reader
 */

import { setImmediate as nextTurn } from 'node:timers/promises';
import { type McpError, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { getDocumentProxy } from 'unpdf';
import type { PDFDocumentProxy } from 'unpdf/pdfjs';
import type { ParsedSection } from '../../../domain/model.js';
import { settleContents } from './pdf/contents.js';
import { type PageText, placeArtifacts } from './pdf/furniture.js';
import { findHeadings } from './pdf/headings.js';
import { placeNotes } from './pdf/notes.js';
import { readOutline } from './pdf/outline.js';
import { type PageContent, readPageContent } from './pdf/page-content.js';
import { buildSections } from './pdf/sections.js';
import { readTaggedPage } from './pdf/tagged-page.js';

export interface PdfFile {
  /** The reader takes them over: the array is empty afterwards. */
  bytes: Uint8Array;
  signal: AbortSignal;
  /** Address of the file. A section's link is `${url}#page=${page}`. */
  url: string;
}

export type PdfReading =
  | { state: 'read'; sections: ParsedSection[] }
  | { state: 'unreadable'; why: 'no_text' | 'too_large' | 'too_long' };

const MOST_BYTES = 25 * 1024 * 1024;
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

const damaged = (url: string, cause: unknown): McpError =>
  serviceUnavailable(
    "The publisher's file could not be read as a PDF.",
    { reason: 'source_unavailable', url },
    { cause },
  );

/** Reads one page. A page that PDF.js can't read makes the whole file unreadable: a gap must not look like a removed section. */
async function readPage(
  document: PDFDocumentProxy,
  number: number,
  { signal, url }: PdfFile,
): Promise<PageContent> {
  await nextTurn();
  signal.throwIfAborted();
  try {
    const page = await document.getPage(number);
    const content = await readPageContent(page);
    page.cleanup();
    return content;
  } catch (error) {
    throw damaged(url, error);
  }
}

/** Pages looked at to tell whether a file's tags can be used. */
const SAMPLE = 8;

/** Whether most of the text of a file is in its tags. SP 800-92 has none, and of SP 800-16, a scan, half a percent of the text is in one. */
async function isTagged(document: PDFDocumentProxy, file: PdfFile): Promise<boolean> {
  let [inTags, inAll] = [0, 0];
  const step = Math.max(1, document.numPages / SAMPLE);
  for (let at = 1; at <= document.numPages; at += step) {
    const { items, tags } = await readPage(document, Math.floor(at), file);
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

async function readTagged(document: PDFDocumentProxy, file: PdfFile): Promise<ParsedSection[]> {
  const pages: PageText[] = [];
  for (let number = 1; number <= document.numPages; number++) {
    const { edges, items, page, tags } = await readPage(document, number, file);
    if (tags) pages.push({ edges, page, ...readTaggedPage(page, items, tags) });
  }
  const outline = await readOutline(document);
  const blocks = placeArtifacts(pages).flatMap((page) => settleContents(placeNotes(page)));
  return buildSections(blocks, findHeadings(blocks, outline), file.url);
}

async function readDocument(document: PDFDocumentProxy, file: PdfFile): Promise<PdfReading> {
  if (document.numPages > MOST_PAGES) return { state: 'unreadable', why: 'too_long' };
  // The one place where a file is found to have no usable tags.
  if (!(await isTagged(document, file))) return { state: 'unreadable', why: 'no_text' };
  const sections = await readTagged(document, file);
  return sections.length > 0
    ? { state: 'read', sections }
    : { state: 'unreadable', why: 'no_text' };
}

/**
 * Reads a file of up to 25 MB and 1,000 pages into sections, in document order. Every block has its page. Files wait for each other, and between two pages the event loop goes on.
 *
 * The text before the first heading is a section with the id and role `front`, and the lines of a contents list are in one with the role `toc`.
 *
 * @throws McpError with `data.reason: 'source_unavailable'` when the bytes are no PDF or a page of it is damaged. The signal's own reason when that fires, also while the file waits for its turn.
 */
export async function readPdf(file: PdfFile): Promise<PdfReading> {
  if (file.bytes.byteLength > MOST_BYTES) return { state: 'unreadable', why: 'too_large' };
  const endTurn = await takeTurn(file.signal);
  try {
    file.signal.throwIfAborted();
    const document = await getDocumentProxy(file.bytes, {
      fontExtraProperties: true,
      verbosity: 0,
    }).catch((error: unknown) => {
      throw damaged(file.url, error);
    });
    try {
      return await readDocument(document, file);
    } finally {
      await document.loadingTask.destroy();
    }
  } finally {
    endTurn();
  }
}
