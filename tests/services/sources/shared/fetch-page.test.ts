/**
 * @fileoverview How the page of a document is asked for, and that no other page is taken for it.
 * @module tests/services/sources/shared/fetch-page
 */

import { expect, it } from 'vitest';
import { fetchPage, requirePage } from '../../../../src/services/sources/shared/fetch-page.js';
import { type FakePage, fakeHosts, READ_AT } from '../../../helpers/fake-hosts.js';

const URL_OF_IT = 'https://www.example.org/spec/1.0/';
const MOVED = 'https://www.example.org/news/';
const HTML = 'text/html; charset=windows-1252';
const PAGE: FakePage = { body: Uint8Array.of(0x32, 0xb0), contentType: HTML };

const at = (page: FakePage) => fakeHosts({ [URL_OF_IT]: page });
const leads = (message: string) => ({
  message,
  data: { reason: 'source_unavailable', url: URL_OF_IT },
});

it('gives the text in the charset that the host names, at the address that was asked for', async () => {
  const foundAt = URL_OF_IT.replace('https:', 'http:').slice(0, -1);
  const { io } = at({ ...PAGE, finalUrl: foundAt });
  const page = {
    state: 'ok',
    html: '2°',
    url: URL_OF_IT,
    foundAt,
    contentType: HTML,
    stamp: { readAt: READ_AT },
  };
  expect(await fetchPage({ name: 'SPEC-1.0', url: URL_OF_IT }, io)).toEqual(page);
  expect(await requirePage(URL_OF_IT, io)).toEqual(page);
});

it('fails when the address leads to another one', async () => {
  const { io } = at({ ...PAGE, finalUrl: MOVED });
  await expect(fetchPage({ name: 'SPEC-1.0', url: URL_OF_IT }, io)).rejects.toMatchObject(
    leads(`The address of SPEC-1.0 leads to ${MOVED}.`),
  );
  await expect(requirePage(URL_OF_IT, io)).rejects.toMatchObject(
    leads(`The page leads to another address, ${MOVED}.`),
  );
});

it('says when the stored copy still stands', async () => {
  const { io, requests } = at({ ...PAGE, etag: '"a"' });
  const have = { readAt: '2026-12-23T00:00:00.000Z', etag: '"a"' };
  expect(await fetchPage({ name: 'SPEC-1.0', url: URL_OF_IT, have }, io)).toEqual({
    state: 'unchanged',
  });
  expect(requests).toEqual([{ url: URL_OF_IT, ifNoneMatch: '"a"' }]);
});

it('that is not there is a broken link, or a failure where it has to be', async () => {
  const { io } = at({ status: 404 });
  expect(await fetchPage({ name: 'SPEC-1.0', url: URL_OF_IT }, io)).toEqual({
    state: 'unreadable',
    why: 'broken_link',
  });
  await expect(requirePage(URL_OF_IT, io)).rejects.toMatchObject({
    data: { reason: 'source_unavailable' },
  });
});
