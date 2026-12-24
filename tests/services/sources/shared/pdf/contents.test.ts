/**
 * @fileoverview Lines of a contents list, and pages of text that a file gives their tag.
 * @module tests/services/sources/shared/pdf/contents.test
 */

import { describe, expect, it } from 'vitest';
import {
  printed,
  settleContents,
  withoutPage,
} from '../../../../../src/services/sources/shared/pdf/contents.js';
import { block, table } from '../../../../helpers/pdf-blocks.js';

describe('withoutPage', () => {
  it.each([
    ['4.5 Physical Security .......... 20', '4.5 Physical Security ..........'],
    ['Table 1: Constraints....29', 'Table 1: Constraints...'],
    ['Foreword iv ', 'Foreword'],
    ['Appendix A: Glossary _____ A-1', 'Appendix A: Glossary _____'],
    ['2.1 Scope 2-13', '2.1 Scope'],
    ['Executive Summary · · 1', 'Executive Summary · ·'],
  ])('takes the page off "%s"', (line, expected) => {
    expect(withoutPage(line)).toBe(expected);
  });

  it.each(['Requirements for SP800', 'The key is fixed.', 'Appendix', 'Introduction'])(
    'leaves "%s"',
    (line) => {
      expect(withoutPage(line)).toBe(line);
    },
  );
});

describe('printed', () => {
  it('writes the mark before the lines', () => {
    expect(printed(block('list_item', ['Purpose', 'and Scope'], { marker: '1.1' }))).toBe(
      '1.1 Purpose and Scope',
    );
  });
});

describe('settleContents', () => {
  const paged = block('contents', ['1.1 Purpose ..... 1']);
  const unpaged = block('contents', ['The organization develops a policy.']);
  const kinds = (blocks: Parameters<typeof settleContents>[0]) =>
    settleContents(blocks).map(({ kind }) => kind);

  it('keeps the lines when at least half of them end with a page number', () => {
    expect(kinds([paged, unpaged])).toEqual(['contents', 'contents']);
  });

  it('makes paragraphs of them when most do not, and leaves the other blocks', () => {
    // SP 800-53 Rev. 4 gives the tag to paragraphs of its body.
    const blocks = [block('heading', ['Scope']), paged, unpaged, table([['a', 'b']]), unpaged];
    expect(kinds(blocks)).toEqual(['heading', 'paragraph', 'paragraph', 'table', 'paragraph']);
    expect(settleContents(blocks)[2]).toEqual({ ...unpaged, kind: 'paragraph' });
  });
});
