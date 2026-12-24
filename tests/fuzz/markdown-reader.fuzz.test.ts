/**
 * @fileoverview The cost of reading Markdown and TypeScript types follows their length, whatever is left open or repeated in them, and no word is lost on the way.
 * @module tests/fuzz/markdown-reader
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { readMarkdown } from '../../src/services/sources/shared/markdown-reader.js';
import { readTypes } from '../../src/services/sources/shared/typescript-types.js';

const markdown = (text: string) =>
  readMarkdown([{ id: 'p', isMdx: true, url: '', text: `# T\n\n${text}` }], 'github');
const types = (text: string) =>
  readTypes({
    hasAnchors: true,
    id: 's',
    title: 'T',
    url: '',
    text: `${text}\nexport type T = 1;`,
  });

/** How many letters `q` the headings and blocks hold. Every unit below has one. */
const lettersIn = (sections: ReturnType<typeof markdown>): number =>
  sections
    .flatMap(({ blocks, heading }) => [heading, ...blocks.map(({ text }) => text)])
    .join('')
    .split('q').length - 1;

/** The CPU time of one call, in microseconds. */
function cost(work: () => unknown): number {
  const start = process.cpuUsage();
  work();
  const { system, user } = process.cpuUsage(start);
  return user + system;
}

/** Eight times the input takes about 8 to 18 times as long in linear time, and over 40 in quadratic. */
function expectLinear(read: (count: number) => unknown, size: number): void {
  read(size);
  const best = (count: number) => Math.min(...[1, 2, 3].map(() => cost(() => read(count))));
  expect(best(size * 8) / Math.max(best(size), 200)).toBeLessThan(32);
}

describe('the cost of a page', () => {
  const SIZE = 400;
  it.each<[string, (count: number) => string]>([
    ['comments in a block of HTML', (n) => `<p>\n${'q<!-- a -->\n'.repeat(n)}</p>`],
    ['tags in a block of HTML', (n) => `<p>\n${'<i>q</i>\n'.repeat(n)}</p>`],
    ['comments that nothing closes', (n) => 'q <!-- \n\n'.repeat(n)],
    ['tags without an end', (n) => '<Card title="q\n\n'.repeat(n)],
    ['braces that nothing closes', (n) => '<Card a={ q\n\n'.repeat(n)],
    ['components that nothing closes', (n) => '<Note>\nq\n\n'.repeat(n)],
    ['ends of what is not open', (n) => '</Note>\nq\n\n'.repeat(n)],
    ['raised text in one paragraph', (n) => 'q<sup>2</sup> '.repeat(n)],
    ['headings of one name', (n) => '## q\n\n'.repeat(n)],
    ['footnotes', (n) => '[^1]: q\n'.repeat(n)],
  ])('grows with its length: %s', (_, build) => {
    for (const count of [SIZE, SIZE * 8]) expect(lettersIn(markdown(build(count)))).toBe(count);
    expectLinear((count) => markdown(build(count)), SIZE);
  });
});

describe('the cost of a file of types', () => {
  const SIZE = 400;
  it.each<[string, (count: number) => string]>([
    ['members with comments', (n) => `export interface A {\n${'/** q */ a: 1;\n'.repeat(n)}}`],
    ['links that nothing closes', (n) => `/** ${'{@link q '.repeat(n)}*/\nexport type A = 1;`],
    ['quotes that nothing closes', (n) => `export type A =\n${'" q\n'.repeat(n)};`],
    ['comparisons', (n) => `export const A = ${'q < '.repeat(n / 50)}1;\n`.repeat(50)],
  ])('grows with its length: %s', (_, build) => {
    for (const count of [SIZE, SIZE * 8]) expect(lettersIn(types(build(count)))).toBe(count);
    expectLinear((count) => types(build(count)), SIZE);
  });
});

it('keeps every word, in order, whatever it stands in', () => {
  const word = fc.stringMatching(/^[a-z]{3,8}$/).map((letters) => `w${letters}`);
  const piece = fc.oneof(
    word.map((w) => ({ words: [w], text: w })),
    word.map((w) => ({ words: [w], text: `## ${w}` })),
    word.map((w) => ({ words: [w], text: `<Note>\n${w}\n</Note>` })),
    word.map((w) => ({ words: [w], text: `<Warning>**${w}**</Warning>` })),
    word.map((w) => ({ words: [w], text: `::: tip\n${w}\n:::` })),
    word.map((w) => ({ words: [w], text: `> [!NOTE]\n> [${w}](https://example.org)` })),
    word.map((w) => ({ words: [w], text: `\`\`\`js\n${w}\n\`\`\`` })),
    word.map((w) => ({ words: [w], text: `[^1]: ${w}` })),
    word.map((w) => ({ words: [w], text: `<Card title="${w}" />` })),
    fc.tuple(word, word).map(([a, b]) => ({ words: [a, b], text: `1. ${a}\n   - \`${b}\`` })),
    fc
      .tuple(word, word)
      .map(([a, b]) => ({ words: [a, b], text: `| ${a} |\n|---|\n| <br>${b} |` })),
  );
  fc.assert(
    fc.property(fc.array(piece, { minLength: 1, maxLength: 12 }), (pieces) => {
      const sections = markdown(pieces.map(({ text }) => text).join('\n\n'));
      const found = sections
        .flatMap(({ blocks, heading }) => [heading, ...blocks.map(({ text }) => text)])
        .join(' ')
        .match(/\bw[a-z]{3,8}\b/g);
      expect(found).toEqual(pieces.flatMap(({ words }) => words));
    }),
    { numRuns: 300 },
  );
});
