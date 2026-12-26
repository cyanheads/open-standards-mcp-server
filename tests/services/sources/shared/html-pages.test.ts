/**
 * @fileoverview How the pages of one specification become one document.
 * @module tests/services/sources/shared/html-pages
 */

import { expect, it } from 'vitest';
import {
  type ContentsLink,
  readPageSet,
} from '../../../../src/services/sources/shared/html-pages.js';
import type { Profile } from '../../../../src/services/sources/shared/html-reader.js';
import type { SourceIo } from '../../../../src/services/sources/source-adapter.js';

const BASE = 'https://spec.example.org/';

const profile: Profile = {
  element: () => undefined,
  heading: ({ element, heading }) => ({ as: 'section', id: heading, anchor: element.id }),
};

/** Answers with the pages given, by the last part of their address. */
const ioWith = (pages: Readonly<Record<string, string>>): SourceIo =>
  ({
    deadlineAt: Number.POSITIVE_INFINITY,
    http: {
      bytes: ({ url }: { url: string }) =>
        Promise.resolve({
          state: 'ok',
          body: new TextEncoder().encode(pages[url.slice(BASE.length)]),
          stamp: { readAt: '2026-01-01T00:00:00Z' },
          url,
        }),
    },
    priority: 'call',
    signal: new AbortController().signal,
  }) as unknown as SourceIo;

it('gives every section an id of its own when a heading comes up twice on one page and again on another', async () => {
  const pages = {
    'a.html': '<h2 id="a1">Steps</h2><p>a</p><h2 id="a2">Steps</h2><p>b</p>',
    'b.html': '<h2 id="b1">Steps</h2><p>c</p>',
  };
  const contents = [
    ['a.html', 'a1'],
    ['a.html', 'a2'],
    ['b.html', 'b1'],
  ].map(
    ([page = '', fragment = '']): ContentsLink => ({ fragment, page: BASE + page, text: 'Steps' }),
  );
  const { sections } = await readPageSet(
    {
      check: () => undefined,
      contents,
      first: { html: '<h2 id="top">Contents</h2><p>d</p>', url: BASE },
      pageOfIds: () => Promise.resolve(new Map()),
      profile,
    },
    [],
    ioWith(pages),
  );
  expect(sections.map(({ anchor, id }) => [id, anchor])).toEqual([
    ['Contents', 'top'],
    ['Steps', 'a1'],
    ['Steps~2', 'a2'],
    ['Steps~3', 'b1'],
  ]);
});
