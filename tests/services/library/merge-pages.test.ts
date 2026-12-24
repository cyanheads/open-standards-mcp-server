/**
 * @fileoverview Pages of one version of a document that were read at different times, put together in the document's order.
 * @module tests/services/library/merge-pages.test
 */

import { describe, expect, it } from 'vitest';
import type { ParsedDocument, ParsedSection } from '../../../src/domain/model.js';
import { mergePages } from '../../../src/services/library/merge-pages.js';
import { at, section, textOf, unnumbered } from '../catalog/catalog-world.js';

/** A page: a file of its own, with these sections. */
const page = (file: string, ...sections: ParsedSection[]) =>
  sections.map((each) => ({ ...each, url: `https://x.test/${file}#${each.id}` }));

const pages = (...each: ParsedSection[][]) =>
  textOf({ id: 'X', published: '2020-01-01' }, at(0), { partial: true, sections: each.flat() });

const idsOf = ({ sections }: ParsedDocument) => sections.map(({ id }) => id);

const chapter = (number: string, ...under: string[]) =>
  page(`${number}.html`, ...[number, ...under].map((id) => section(id, `Text of ${id}.`)));

describe('mergePages()', () => {
  it('puts numbered pages in the order of their numbers, whichever was read first', () => {
    const [stored, read] = [
      pages(chapter('10'), chapter('B'), chapter('2', '2.1')),
      pages(chapter('A'), chapter('9'), chapter('2.2'), chapter('1')),
    ];
    const order = ['1', '2', '2.1', '2.2', '9', '10', 'A', 'B'];
    expect(idsOf(mergePages(stored, read))).toEqual(order);
    expect(idsOf(mergePages(read, stored))).toEqual(order);
  });

  it('puts front matter first, and what has no number after the numbered ones', () => {
    const front = page('index.html', unnumbered('front', '', { role: 'front' }));
    const contents = page('toc.html', unnumbered('toc', '', { role: 'toc' }));
    const references = page('refs.html', unnumbered('refs', '', { role: 'references' }));
    const order = ['toc', '1', '2', 'refs'];
    expect(
      idsOf(mergePages(pages(references, chapter('2')), pages(chapter('1'), contents))),
    ).toEqual(order);
    expect(idsOf(mergePages(pages(chapter('1'), references), pages(front)))).toEqual([
      'front',
      '1',
      'refs',
    ]);
  });

  it('counts a page as numbered when a later section on it is', () => {
    const mixed = page('two.html', unnumbered('intro', 'Two.'), section('2', 'Two.'));
    expect(idsOf(mergePages(pages(chapter('3'), mixed), pages(chapter('1'))))).toEqual([
      '1',
      'intro',
      '2',
      '3',
    ]);
  });

  it('takes a page that both have from the later read, with what the document says of itself', () => {
    const stored = {
      ...pages(chapter('1', '1.1'), chapter('2')),
      copyright: 'Old',
      legal: 'Terms',
    };
    const read = {
      ...pages(page('1.html', section('1', 'Text anew.'), section('1.2', 'Another.'))),
      copyright: 'New',
      stamp: { readAt: at(5) },
    };
    const merged = mergePages(stored, read);
    expect(idsOf(merged)).toEqual(['1', '1.2', '2']);
    expect(merged.sections[0]?.blocks).toEqual([{ kind: 'paragraph', text: 'Text anew.' }]);
    expect(merged).toMatchObject({
      copyright: 'New',
      legal: 'Terms',
      partial: true,
      stamp: { readAt: at(5) },
    });
  });

  it('leaves out a stored page whose section has moved to a page that was just read', () => {
    const stored = pages(
      page('old.html', section('1', 'Old.'), section('2', 'Old.')),
      chapter('3'),
    );
    expect(idsOf(mergePages(stored, pages(page('new.html', section('2', 'New.')))))).toEqual([
      '2',
      '3',
    ]);
  });

  it('goes by the publisher’s own order when that has every page', () => {
    const file = (id: string, ...parts: string[]) =>
      page(
        id,
        unnumbered(id, id),
        ...parts.map((part) => section(`${id}#${part}`, part, { number: part })),
      );
    const order = ['basic/index', 'server/tools', 'client/roots'].map((id) => ({
      id,
      path: `${id}.mdx`,
    }));
    const stored = pages(file('client/roots', '1'), file('server/tools', '9'));
    const read = pages(file('basic/index', '5'));
    const sorted = [
      'basic/index',
      'basic/index#5',
      'server/tools',
      'server/tools#9',
      'client/roots',
      'client/roots#1',
    ];
    expect(idsOf(mergePages(stored, read, order))).toEqual(sorted);
    // With one page that the order lacks, the numbers decide for all.
    expect(
      idsOf(mergePages(stored, read, order.slice(1))).filter((id) => id.includes('#')),
    ).toEqual(['client/roots#1', 'basic/index#5', 'server/tools#9']);
  });
});
