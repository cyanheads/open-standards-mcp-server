/**
 * @fileoverview Reads the outline of a PDF, the list of titles that a viewer shows beside the pages, with the place each one leads to.
 * @module src/services/sources/shared/pdf/outline
 */

import type { PDFDocumentProxy } from 'unpdf/pdfjs';

export interface OutlineEntry {
  /** Height on the page that the entry leads to, in points from the lower edge. Absent when it names only the page. */
  height?: number;
  /** Counted from 1. */
  page: number;
  /** Place of the enclosing entry in the list. Absent at the top. */
  parent?: number;
  title: string;
}

/** A place as a PDF writes it: `[page, { name: 'XYZ' }, left, top, zoom]`, where `page` is a reference or the page's index. */
async function readPlace(
  document: PDFDocumentProxy,
  dest: unknown,
): Promise<Pick<OutlineEntry, 'height' | 'page'> | undefined> {
  const place: unknown = typeof dest === 'string' ? await document.getDestination(dest) : dest;
  if (!Array.isArray(place)) return undefined;
  const [target, kind]: unknown[] = place;
  const index =
    typeof target === 'number'
      ? target
      : isReference(target) && (await pageIndex(document, target));
  if (typeof index !== 'number') return undefined;
  const name = typeof kind === 'object' && kind !== null && 'name' in kind ? kind.name : undefined;
  const height: unknown = name === 'XYZ' ? place[3] : name === 'FitH' ? place[2] : undefined;
  return { page: index + 1, ...(typeof height === 'number' && { height }) };
}

type Reference = Parameters<PDFDocumentProxy['getPageIndex']>[0];

const isReference = (target: unknown): target is Reference =>
  typeof target === 'object' && target !== null && 'num' in target && 'gen' in target;

/** Undefined when the reference leads to no page of the file, as an entry does whose page was taken out. */
const pageIndex = (document: PDFDocumentProxy, target: Reference): Promise<number | undefined> =>
  document.getPageIndex(target).catch(() => undefined);

/** Every entry that leads to a page and has a title, in the order shown. A file without an outline gives none. */
export async function readOutline(document: PDFDocumentProxy): Promise<OutlineEntry[]> {
  // The type leaves out that a file without an outline gives null.
  type Nodes = Awaited<ReturnType<PDFDocumentProxy['getOutline']>> | null;
  const roots: Nodes = await document.getOutline();
  const entries: OutlineEntry[] = [];
  const waiting = (roots ?? []).map((node) => ({ node, parent: undefined as number | undefined }));
  waiting.reverse();
  for (let next = waiting.pop(); next !== undefined; next = waiting.pop()) {
    const { node } = next;
    let { parent } = next;
    const title = node.title.replace(/[\p{Cc}\s]+/gu, ' ').trim();
    const place = title === '' ? undefined : await readPlace(document, node.dest);
    if (place) {
      entries.push({ ...place, title, ...(parent !== undefined && { parent }) });
      parent = entries.length - 1;
    }
    for (const child of node.items.toReversed()) waiting.push({ node: child, parent });
  }
  return entries;
}
