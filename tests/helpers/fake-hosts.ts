/**
 * @fileoverview A `HostClient` that answers from memory, for tests of the publishers' adapters. It keeps the contract in `source-adapter.ts`: validators bring `unchanged`, a status that wasn't expected throws, and bytes are decoded by the server's own code.
 * @module tests/helpers/fake-hosts
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { decodeText } from '../../src/services/http/decode-text.js';
import type {
  CallScope,
  HostClient,
  HttpRequest,
  SourceIo,
} from '../../src/services/sources/source-adapter.js';

/** What a host has at one address. */
export interface FakePage {
  /** A string is sent as UTF-8. Absent: an empty body. */
  body?: Uint8Array | string;
  contentType?: string;
  etag?: string;
  /** Thrown in place of an answer: a host that can't be reached, or a body that is cut short on its way. */
  fails?: Error;
  /** Where a redirect leads. */
  finalUrl?: string;
  lastModified?: string;
  /** Absent: 200. */
  status?: number;
}

/** A request as it went out, with the headers that make it conditional. */
export interface FakeRequest {
  ifModifiedSince?: string;
  ifNoneMatch?: string;
  url: string;
}

/** The time at which every answer was read. */
export const READ_AT = '2026-12-24T06:00:00.000Z';

const sourceUnavailable = (message: string, url: string) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url });

/** The error of a host that can't be reached. */
export const unreachable = (url: string) => sourceUnavailable('The host did not answer.', url);

/**
 * Hosts with these pages and no others. `pages` can change between two calls.
 *
 * An address that isn't there throws an `Error` that no adapter takes for an answer, and stands in `requests` like every other. For a page that the publisher doesn't have, give one with the status 404.
 */
export function fakeHosts(
  pages: Record<string, FakePage>,
  signal: AbortSignal = new AbortController().signal,
): { io: SourceIo; requests: FakeRequest[] } {
  const requests: FakeRequest[] = [];

  async function answer(
    request: HttpRequest,
    scope: CallScope,
    read: (bytes: Uint8Array, contentType: string) => unknown,
  ): Promise<unknown> {
    const { expect, have, maxBytes, url } = request;
    requests.push({
      url,
      ...(have?.etag !== undefined && { ifNoneMatch: have.etag }),
      ...(have?.lastModified !== undefined && { ifModifiedSince: have.lastModified }),
    });
    scope.signal.throwIfAborted();
    const page = pages[url];
    if (page === undefined) throw new Error(`The test has no page at ${url}`);
    if (page.fails) throw page.fails;
    const { contentType, etag, finalUrl = url, lastModified, status = 200 } = page;
    if (status !== 200) {
      if (expect?.includes(status)) return { state: 'status', status };
      throw sourceUnavailable(`The host answered ${status}.`, url);
    }
    const isSame =
      have?.etag === undefined
        ? have?.lastModified !== undefined && have.lastModified === lastModified
        : have.etag === etag;
    if (isSame) return { state: 'unchanged', stamp: { ...have, readAt: READ_AT } };
    const { body = '' } = page;
    const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
    if (maxBytes !== undefined && bytes.length > maxBytes) return { state: 'too_large' };
    return {
      state: 'ok',
      body: read(bytes, contentType ?? ''),
      url: finalUrl,
      stamp: {
        readAt: READ_AT,
        ...(etag !== undefined && { etag }),
        ...(lastModified !== undefined && { lastModified }),
      },
      ...(contentType !== undefined && { contentType }),
    };
  }

  const parse = (bytes: Uint8Array, url: string): unknown => {
    try {
      return JSON.parse(decodeText(bytes, []));
    } catch {
      throw sourceUnavailable('The body is not JSON.', url);
    }
  };
  const http = {
    bytes: (request: HttpRequest, scope: CallScope) => answer(request, scope, (bytes) => bytes),
    json: (request: HttpRequest, scope: CallScope) =>
      answer(request, scope, (bytes) => parse(bytes, request.url)),
    text: (request: HttpRequest, scope: CallScope) =>
      answer(request, scope, (bytes, contentType) => decodeText(bytes, [contentType])),
  } as HostClient;
  return {
    io: { http, signal, priority: 'call', deadlineAt: Date.parse(READ_AT) },
    requests,
  };
}
