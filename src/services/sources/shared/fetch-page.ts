/**
 * @fileoverview Fetches a page of a document as text, and fails when its address leads to another one. A publisher that moves or withdraws a page often sends its readers on, and what they are sent to is another document.
 * @module src/services/sources/shared/fetch-page
 */

import type { SourceStamp } from '../../../domain/model.js';
import { canonicalUrl } from '../../../domain/reference/urls.js';
import type { HttpBody, SourceIo } from '../source-adapter.js';
import { broken } from './broken.js';
import type { HtmlPage } from './html-reader.js';
import { decodeHtml } from './html-walk.js';

/** A page with what its host said about it. `url` is the address that was asked for. */
export interface FetchedPage extends HtmlPage {
  contentType?: string;
  /** Where it was found. The two can differ in what makes no other address, such as a final slash. */
  foundAt: string;
  stamp: SourceStamp;
  state: 'ok';
}

function pageIn(
  { body, contentType, stamp, url: foundAt }: HttpBody<Uint8Array>,
  url: string,
  elsewhere: string,
): FetchedPage {
  if (canonicalUrl(foundAt) !== canonicalUrl(url)) throw broken(url, `${elsewhere} ${foundAt}.`);
  return {
    state: 'ok',
    html: decodeHtml(body, contentType),
    url,
    foundAt,
    stamp,
    ...(contentType !== undefined && { contentType }),
  };
}

/**
 * The page of a document. Every other state is what reading the document gives then: a stored copy that still stands, or a page that isn't there.
 *
 * @param request `name` is what the message about another address calls the document, and `have` is the stored copy.
 */
export async function fetchPage(
  { have, name, url }: { have?: SourceStamp | undefined; name: string; url: string },
  io: SourceIo,
): Promise<FetchedPage | { state: 'unchanged' } | { state: 'unreadable'; why: 'broken_link' }> {
  const answer = await io.http.bytes({ url, have, expect: [404] }, io);
  if (answer.state === 'unchanged') return { state: 'unchanged' };
  if (answer.state === 'status') return { state: 'unreadable', why: 'broken_link' };
  return pageIn(answer, url, `The address of ${name} leads to`);
}

/** A page that has to be there, such as a chapter that the contents of its document name. */
export async function requirePage(url: string, io: SourceIo): Promise<FetchedPage> {
  return pageIn(await io.http.bytes({ url }, io), url, 'The page leads to another address,');
}
