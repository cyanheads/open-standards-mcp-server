/**
 * @fileoverview The cost of reading a page follows its length, whatever is nested, left open, or repeated in it.
 * @module tests/fuzz/html-reader
 */

import { describe, expect, it } from 'vitest';
import {
  headingSlug,
  type Profile,
  readHtml,
} from '../../src/services/sources/shared/html-reader.js';

const profile: Profile = {
  element: ({ tag }) => (tag === 'b' ? { as: 'keyword' } : undefined),
  heading: ({ element, heading, number }) => ({
    as: 'section',
    id: number ?? headingSlug(heading),
    anchor: element.id,
  }),
};

/** How many letters `a` a page's sections and blocks hold. Every unit below has one. */
function lettersIn(html: string): number {
  const { sections } = readHtml([{ html: `<h2>1. X</h2>${html}`, url: '' }], profile);
  const texts = sections.flatMap(({ blocks, heading }) => [heading, ...blocks.map((b) => b.text)]);
  return texts.join('').split('a').length - 1;
}

/** The CPU time of one call, in microseconds. */
function cost(work: () => unknown): number {
  const start = process.cpuUsage();
  work();
  const { system, user } = process.cpuUsage(start);
  return user + system;
}

describe('the cost of a page', () => {
  const SIZE = 5000;
  // Eight times the input takes 8 to 18 times as long in linear time, since memory costs too, and over 40 in quadratic.
  it.each<[string, (count: number) => string]>([
    ['nested boxes', (n) => `${'<div>a'.repeat(n)}${'</div>'.repeat(n)}`],
    ['nested boxes that nothing closes', (n) => '<div>a'.repeat(n)],
    ['nested lists', (n) => '<ul><li>a'.repeat(n)],
    ['nested tables', (n) => '<table><tr><td>a'.repeat(n)],
    ['nested marks', (n) => `${'<b>a'.repeat(n)}${'</b>'.repeat(n)}`],
    ['raised text in raised text', (n) => 'a<sup>'.repeat(n)],
    ['powers in one paragraph', (n) => 'a<sup>2</sup>'.repeat(n)],
    [
      'lines in a deep part of a paragraph',
      (n) => `<p><button><q>${'<i>'.repeat(n)}${'<hr>'.repeat(n)}</button>${'a'.repeat(n)}`,
    ],
    ['paragraphs without end tags', (n) => '<p>a'.repeat(n)],
    ['end tags of nothing', (n) => 'a</em></li>'.repeat(n)],
    ['links in links', (n) => '<a>a'.repeat(n)],
    ['terms of one description', (n) => '<dt>a'.repeat(n)],
    ['cells of one row', (n) => `<table><tr>${'<td rowspan=0>a'.repeat(n)}</table>`],
    ['headings of one name', (n) => '<h3>a</h3>'.repeat(n)],
    ['section elements in each other', (n) => '<section><h2>a</h2>'.repeat(n)],
    ['opening brackets', (n) => 'a< '.repeat(n)],
    ['comments that end at once', (n) => 'a<!-->'.repeat(n)],
  ])('grows with its length, for %s', (_, make) => {
    const [small, large] = [make(SIZE), make(8 * SIZE)];
    for (const [page, count] of [
      [small, SIZE],
      [large, 8 * SIZE],
    ] as const) {
      expect(lettersIn(page)).toBe(count);
    }
    let [least, most] = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
    for (let round = 0; round < 5; round++) {
      for (let i = 0; i < 4; i++)
        least = Math.min(
          least,
          cost(() => lettersIn(small)),
        );
      most = Math.min(
        most,
        cost(() => lettersIn(large)),
      );
    }
    expect(most).toBeLessThan(28 * least);
  });
});
