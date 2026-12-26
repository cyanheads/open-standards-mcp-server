/**
 * @fileoverview Blocks and the places of headings, made into sections: ids, levels, roles, what is informative, and the contents list.
 * @module tests/services/sources/shared/pdf/sections.test
 */

import { describe, expect, it } from 'vitest';
import { findHeadings } from '../../../../../src/services/sources/shared/pdf/headings.js';
import type { PageBlock } from '../../../../../src/services/sources/shared/pdf/page-block.js';
import { buildSections } from '../../../../../src/services/sources/shared/pdf/sections.js';
import { readPdf } from '../../../../../src/services/sources/shared/pdf-reader.js';
import { block, table } from '../../../../helpers/pdf-blocks.js';
import { blockLines, headLine, PDF_URL } from '../../../../helpers/pdf-pages.js';
import { smallPdf } from '../../../../helpers/small-pdf.js';

const heading = (text: string, level = 1) => block('heading', [text], { level });
const text = (words: string) => block('paragraph', [words]);
const listed = (words: string) => block('contents', [`${words} ..... 7`]);
const build = (...blocks: PageBlock[]) => buildSections(blocks, findHeadings(blocks, []), PDF_URL);
const heads = (...blocks: PageBlock[]) => build(...blocks).map(headLine);

describe('ids and levels', () => {
  it('come from the number, and a repeated one is counted', () => {
    expect(heads(heading('2.1 Keys', 3), heading('Notes on Use', 2), heading('2.1 Locks'))).toEqual(
      [
        '## 2.1 Keys (2.1, body) p1',
        '# Notes on Use (notes-on-use, body) p1',
        '## 2.1 Locks (2.1~2 in notes-on-use, body) p1',
      ],
    );
  });

  it('are one deeper in every outline that begins with the title, and are counted from the numbers', () => {
    // FIPS 203: its outline has "References" beside "8 Parameter Sets", both under the title.
    expect(heads(heading('8 Parameter Sets', 2), heading('References', 2))).toEqual([
      '# 8 Parameter Sets (8, body) p1',
      '# References (references, references) p1',
    ]);
    expect(heads(heading('8 Parameter Sets', 1), heading('Notes on Use', 2))).toEqual([
      '# 8 Parameter Sets (8, body) p1',
      '## Notes on Use (notes-on-use in 8, body) p1',
    ]);
  });

  it('take letters for numbers when the headings count from A on', () => {
    // FIPS 180-4 and SP 800-22.
    expect(heads(heading('A Security'), heading('B Examples'))).toEqual([
      '# A Security (A, body) p1',
      '# B Examples (B, body) p1',
    ]);
    expect(heads(heading('A Statistical Test Suite'), heading('Scope'))).toEqual([
      '# A Statistical Test Suite (a-statistical-test-suite, body) p1',
      '# Scope (scope, body) p1',
    ]);
  });
});

describe('roles', () => {
  it('are that of text for a numbered section inside text that is about what it names', () => {
    // SAML 2.0 Core § 5.4.2 is about the references in a signature.
    expect(
      heads(
        heading('5 Signatures'),
        heading('5.4 Profile', 2),
        heading('5.4.2 References', 3),
        heading('8 References'),
      ),
    ).toEqual([
      '# 5 Signatures (5, body) p1',
      '## 5.4 Profile (5.4 in 5, body) p1',
      '### 5.4.2 References (5.4.2 in 5.4, body) p1',
      '# 8 References (8, references) p1',
    ]);
  });
});

describe('informative', () => {
  it('is a section that says so, with those inside it', () => {
    // FIPS 186-5, Appendix C.
    expect(
      heads(
        heading('Appendix C: Bases'),
        text('(Informative)'),
        heading('C.1 Fields', 2),
        heading('Appendix D (Informative)'),
        heading('Appendix E: Tests'),
      ),
    ).toEqual([
      '# C Bases (C, body, informative) p1',
      '## C.1 Fields (C.1 in C, body, informative) p1',
      '# D (Informative) (D, body, informative) p1',
      '# E Tests (E, body) p1',
    ]);
  });
});

describe('the contents list', () => {
  it('is a section of its own, with its heading', () => {
    const [front, contents] = build(
      text('Cover'),
      text('Table of Contents'),
      listed('1 Scope'),
      heading('1 Scope'),
    );
    expect([front, contents].map((each) => each && headLine(each))).toEqual([
      '# Front matter (front, front) p1',
      '# Table of Contents (table-of-contents, toc) p1',
    ]);
    expect(front && blockLines(front)).toEqual(['p1 text Cover']);
    expect(contents && blockLines(contents)).toEqual(['p1 item 1 1 Scope ..... 7']);
  });

  it('is none when most lines with its tag have no page number', async () => {
    const pages = [
      ['The organization develops a policy.', 'It reviews the policy.', 'Scope ..... 7'].map(
        (words, i) => ({ tag: 'TOCI', text: words, y: 700 - 40 * i }),
      ),
    ];
    const reading = await readPdf({
      bytes: smallPdf({ pages }),
      signal: new AbortController().signal,
      url: PDF_URL,
    });
    expect(reading.state === 'read' && reading.sections.map(({ role }) => role)).toEqual(['body']);
  });
});

describe('blocks', () => {
  it('have the parts of their kind', () => {
    const [section] = build(
      block('list_item', ['One'], { marker: '1.', start: 72 }),
      block('note', ['See.'], { marker: '2' }),
      block('figure', ['K0']),
      table(
        [
          ['a', ''],
          ['b', 'c'],
        ],
        { headerRows: 1 },
      ),
    );
    expect(section?.blocks).toEqual([
      { depth: 1, kind: 'list_item', marker: '1.', page: 1, text: 'One' },
      { informative: true, kind: 'note', marker: '2', page: 1, text: 'See.' },
      { kind: 'paragraph', page: 1, text: 'K0' },
      { headerRows: 1, kind: 'table', page: 1, text: 'a\t\nb\tc' },
    ]);
  });

  it('are all there is of a document without a heading', () => {
    expect(heads(text('A letter.'))).toEqual(['# Front matter (front, body) p1']);
  });

  it('maps merged cell spans onto 1-based rows of a PDF table', () => {
    const [section] = build({
      ...table(
        [
          ['a', 'b', ''],
          ['', 'c', 'd'],
        ],
        { headerRows: 1 },
      ),
      spans: [
        { startIndex: 0, endIndex: 2, column: 1, columns: 1 },
        { startIndex: 0, endIndex: 1, column: 2, columns: 2 },
      ],
    });
    expect(section?.blocks[0]).toMatchObject({
      kind: 'table',
      mergedCells: [
        { row: 1, column: 1, rows: 2, columns: 1 },
        { row: 1, column: 2, rows: 1, columns: 2 },
      ],
    });
  });
});
