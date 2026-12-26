/**
 * @fileoverview Which words of a section a search result shows: the block, and where a long one is cut.
 * @module tests/services/search/passages
 */

import { describe, expect, it } from 'vitest';
import { passageOf } from '../../../src/services/search/passages.js';
import { BLOCK_GAP } from '../../../src/services/store/document-store.js';
import type { TextMatch } from '../../../src/services/store/search-store.js';
import { type BlockLike, block } from './search-world.js';

/** The passage for a query whose terms are these words, matched wherever a block has one, as the index marks them. */
function passage(blocks: readonly BlockLike[], ...terms: string[]) {
  const section = { blocks: blocks.map(block) };
  const text = section.blocks.map((each) => each.text).join(BLOCK_GAP);
  const matches = terms
    .flatMap((term, i): TextMatch[] =>
      [...text.matchAll(new RegExp(term, 'giu'))].map((match) => ({
        start: match.index,
        end: match.index + match[0].length,
        terms: [i],
      })),
    )
    .sort((a, b) => a.start - b.start);
  const shown = passageOf(section, matches);
  return shown && { ...shown, block: section.blocks.indexOf(shown.block) };
}

/** A sentence of exactly `length` characters: `S1 alpha xxxx.` */
const sentence = (name: string, length: number, words = '') =>
  `${`${name} ${words} `.padEnd(length - 1, 'x')}.`;

describe('the block', () => {
  it('is the one with the most of the terms, however often another has one of them', () => {
    const blocks = ['Alpha, alpha, and alpha again.', 'Beta and alpha.', 'Alpha, beta, gamma.'];
    expect(passage(blocks, 'alpha', 'beta', 'gamma')).toEqual({
      block: 2,
      text: 'Alpha, beta, gamma.',
      whole: true,
    });
  });

  it('is, of several with as many, the one with the term that the fewest blocks have', () => {
    const blocks = ['Nothing.', 'Beta here.', 'Alpha here.', 'Beta again.'];
    expect(passage(blocks, 'alpha', 'beta')?.block).toBe(2);
    // The rule on the longest password, beside one on the shortest.
    const rules = [
      'Verifiers allow a password of 15 characters in length.',
      'Verifiers permit a maximum password length of 64 characters.',
      'Verifiers allow a password manager.',
    ];
    expect(passage(rules, 'maximum', 'password', 'length', 'verifiers', 'allow')?.block).toBe(1);
  });

  // As in RFC 9110 § 10.2.3, where the grammar and the examples after the sentence are shorter.
  it('is the first of those, which says what the shorter ones after it are about', () => {
    const blocks = [
      'Servers send the "Retry-After" header field to say how long to wait.',
      'Retry-After = HTTP-date / delay-seconds',
      'Retry-After: 120',
    ];
    expect(passage(blocks, 'retry-after')?.block).toBe(0);
  });

  it('is the first with a letter or digit when the terms are only around the section', () => {
    expect(passage(['', '— * —', '§ 7', 'Words.'], 'alpha')).toEqual({
      block: 2,
      text: '§ 7',
      whole: true,
    });
  });

  it('is cut like any other then, from its beginning', () => {
    const [first, second] = [sentence('S1', 400), sentence('S2', 400)];
    expect(passage([`${first} ${second}`], 'alpha')).toEqual({
      block: 0,
      text: first,
      whole: false,
    });
  });

  it.each([[[]], [['—']]])('is absent for a section without words: %j', (blocks) => {
    expect(passage(blocks, 'alpha')).toBeUndefined();
  });

  it('has a phrase that runs on into the next block in both', () => {
    const blocks = ['It ends in status', 'code begins this one.'];
    const text = blocks.join(BLOCK_GAP);
    const phrase = { start: text.indexOf('status'), end: text.indexOf(' begins'), terms: [0] };
    const other = { start: text.indexOf('this'), end: text.indexOf(' one'), terms: [1] };
    const section = { blocks: blocks.map(block) };
    expect(passageOf(section, [phrase])?.block).toBe(section.blocks[0]);
    expect(passageOf(section, [phrase, other])?.block).toBe(section.blocks[1]);
  });
});

describe('a long block', () => {
  it('is whole up to 700 characters, and cut to whole sentences past them', () => {
    const first = sentence('S1', 350);
    const fits = `${first} ${sentence('S2', 349, 'alpha')}`;
    const last = sentence('S2', 350, 'alpha');
    expect(fits).toHaveLength(700);
    expect(passage([fits], 'alpha')).toEqual({ block: 0, text: fits, whole: true });
    expect(passage([`${first} ${last}`], 'alpha')).toEqual({ block: 0, text: last, whole: false });
  });

  it('takes as many sentences on both sides as fit into 700 characters', () => {
    const all = Array.from({ length: 12 }, (_, i) =>
      sentence(`S${i + 1}`, 99, i === 5 ? 'alpha' : ''),
    );
    const shown = passage([all.join(' ')], 'alpha');
    expect(shown?.text).toBe(all.slice(2, 9).join(' '));
    expect(shown?.text).toHaveLength(699);
  });

  it.each([
    ['the start', 0, [0, 7]],
    ['the end', 11, [5, 12]],
  ])('fills the room from the other side at %s', (_, at, [from, to]) => {
    const all = Array.from({ length: 12 }, (_, i) =>
      sentence(`S${i + 1}`, 99, i === at ? 'alpha' : ''),
    );
    expect(passage([all.join(' ')], 'alpha')?.text).toBe(all.slice(from, to).join(' '));
  });

  it('shows the sentences with the most terms and not those around the first', () => {
    const early = sentence('S1', 300, 'alpha alpha');
    const middle = sentence('S2', 650);
    const beta = sentence('S3', 300, 'beta');
    const alpha = sentence('S4', 300, 'alpha');
    const late = sentence('S5', 650, 'alpha');
    const text = [early, middle, beta, alpha, late].join(' ');
    expect(passage([text], 'alpha', 'beta')).toEqual({
      block: 0,
      text: `${beta} ${alpha}`,
      whole: false,
    });
  });

  it('counts a word with the sentence that begins with it', () => {
    const [first, second] = [sentence('S1', 600), sentence('Alpha', 600)];
    expect(passage([`${first} ${second}`], 'alpha')?.text).toBe(second);
  });

  it('shows the first of several places that are as good', () => {
    const [first, second] = [sentence('S1', 600, 'beta'), sentence('S2', 600, 'alpha')];
    expect(passage([`${first} ${second}`], 'alpha', 'beta')?.text).toBe(first);
  });

  it('drops a sentence in front whose terms come again, to make room for one more', () => {
    const [first, again] = [sentence('S1', 300, 'alpha'), sentence('S2', 300, 'alpha')];
    const last = sentence('S3', 300, 'beta');
    expect(passage([[first, again, last].join(' ')], 'alpha', 'beta')?.text).toBe(
      `${again} ${last}`,
    );
  });

  it('shows a sentence that is too long by itself, alone', () => {
    const [short, long] = [sentence('S1', 20), sentence('S2', 1200, 'alpha')];
    expect(passage([`${short} ${long} ${short}`], 'alpha')).toEqual({
      block: 0,
      text: long,
      whole: false,
    });
  });

  it('is whole when it is one sentence, with the space around it', () => {
    const text = `\n ${sentence('S1', 1200, 'alpha')} \n`;
    expect(passage([text], 'alpha')).toEqual({ block: 0, text, whole: true });
  });

  it.each(['table', 'code'] as const)('of kind %s is cut to whole lines', (kind) => {
    // Sentences end inside these lines, and none ends at the end of one.
    const lines = Array.from(
      { length: 10 },
      (_, i) => `Row${i}\tFirst. Second${i === 7 ? ' alpha' : ''} ${'y'.repeat(190)}`,
    );
    const shown = passage([{ kind, text: `${lines.join('\n\n')}\n` }], 'alpha');
    expect(shown).toEqual({ block: 0, text: lines.slice(6, 9).join('\n\n'), whole: false });
  });

  it.each([
    ['an emoji of several characters', '👩‍👩‍👧'],
    ['a combining accent', 'cafe\u0301'],
    ['a character outside the basic plane', '𝒳'],
  ])('keeps %s whole where it is cut', (_, mark) => {
    const parts = [1, 2, 3, 4].map((i) => `${mark} S${i} ${'x'.repeat(400)} ${mark}x.`);
    parts[2] = parts[2]?.replace('S3', 'S3 alpha') ?? '';
    const text = parts.join(' ');
    const shown = passage([text], 'alpha');
    expect(shown).toEqual({ block: 0, text: parts[2], whole: false });
    expect(text.split(shown?.text ?? '')).toHaveLength(2);
  });
});
