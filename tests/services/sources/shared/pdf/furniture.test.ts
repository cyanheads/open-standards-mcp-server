/**
 * @fileoverview Which artifacts of a page are its running heads and feet, and where the others go.
 * @module tests/services/sources/shared/pdf/furniture.test
 */

import { describe, expect, it } from 'vitest';
import {
  type PageText,
  placeArtifacts,
} from '../../../../../src/services/sources/shared/pdf/furniture.js';
import type { PageBlock } from '../../../../../src/services/sources/shared/pdf/page-block.js';
import type { TextRun } from '../../../../../src/services/sources/shared/pdf/text-lines.js';
import { block, line, printedText, run, table } from '../../../../helpers/pdf-blocks.js';

const EDGES = { bottom: 0, top: 792 };
const page = (number: number, artifacts: TextRun[][], blocks: PageBlock[] = []): PageText => ({
  artifacts,
  blocks,
  edges: EDGES,
  page: number,
});

/** What each page has, as the kind and the text of its blocks. */
const place = (...pages: PageText[]) =>
  placeArtifacts(pages).map((blocks) => blocks.map((each) => `${each.kind}: ${printedText(each)}`));

describe('placeArtifacts', () => {
  it('drops what stands within an inch of the upper or the lower edge', () => {
    const at = (baseline: number) => page(1, [[run('Label', 72, baseline)]]);
    expect([721, 71].map((baseline) => place(at(baseline)))).toEqual([[[]], [[]]]);
    expect([720, 72].map((baseline) => place(at(baseline)))).toEqual([
      [['figure: Label']],
      [['figure: Label']],
    ]);
  });

  it('measures the inch from the edges of the page, wherever they are', () => {
    const shifted = { ...page(1, [[run('Label', 72, 130)]]), edges: { bottom: 100, top: 892 } };
    expect(place(shifted)).toEqual([[]]);
  });

  it('drops what another page has at the same place, whatever its numbers', () => {
    const head = (text: string, x = 72, y = 650) => [run(text, x, y)];
    expect(place(page(1, [head('Page 3 of 60')]), page(2, [head('Page 14 of 60')]))).toEqual([
      [],
      [],
    ]);
    expect(place(page(1, [head('xii')]), page(2, [head('iv')]))).toEqual([[], []]);
    // On either side of the border between two cells of eight points.
    expect(place(page(1, [head('Draft', 75.9, 651)]), page(2, [head('Draft', 76.1, 653)]))).toEqual(
      [[], []],
    );
    expect(place(page(1, [head('Draft')]), page(2, [head('Final')]))).toEqual([
      ['figure: Draft'],
      ['figure: Final'],
    ]);
    expect(place(page(1, [head('Draft')]), page(2, [head('Draft', 300)]))).toEqual([
      ['figure: Draft'],
      ['figure: Draft'],
    ]);
  });

  it('keeps what one page has twice', () => {
    const labels = [[run('L', 72, 650)], [run('L', 72, 650)]];
    expect(place(page(1, labels))).toEqual([['figure: L\nL']]);
  });

  it('keeps text that runs up the margin only when no other page has it', () => {
    const turned = [run('free of charge', 200, -20, { isTurned: true })];
    expect(place(page(1, [turned]), page(2, [turned]))).toEqual([[], []]);
    // Its baseline is no height, so it isn't in the lower margin.
    expect(place(page(1, [turned]))).toEqual([['figure: free of charge']]);
  });

  it('drops bullets and signs without a letter or a digit', () => {
    expect(place(page(1, [[run('•', 72, 400)], [run('⊕ =', 72, 300)]]))).toEqual([[]]);
  });

  it('puts the others before the first block below them, those at one place as one figure', () => {
    const blocks = [
      block('paragraph', [line('Above', { baseline: 600 })]),
      block('note', [line('A footnote', { baseline: 90 })]),
      table([['In the', 'table']]),
      block('paragraph', [line('Below', { baseline: 300 })]),
    ];
    const artifacts = [
      [run('Step 1', 72, 500)],
      [run('Step 2', 72, 450)],
      [run('Name:', 72, 350)],
      [run('The end', 72, 200)],
      [run('Title', 72, 650)],
    ];
    expect(place(page(4, artifacts, blocks))).toEqual([
      [
        'figure: Title',
        'paragraph: Above',
        'note: A footnote',
        'figure: Step 1\nStep 2',
        'table: In the|table',
        'figure: Name:',
        'paragraph: Below',
        'figure: The end',
      ],
    ]);
    expect(placeArtifacts([page(4, artifacts, blocks)])[0]?.[0]).toMatchObject({
      lastPage: 4,
      page: 4,
    });
  });

  it('gives a page without artifacts back as it is', () => {
    const blocks = [block('paragraph', ['Text'])];
    expect(placeArtifacts([page(1, [], blocks)])).toEqual([blocks]);
  });
});
