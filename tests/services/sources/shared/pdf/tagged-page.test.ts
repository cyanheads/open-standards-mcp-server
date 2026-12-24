/**
 * @fileoverview One page of text with its tag tree, read into blocks. The trees are written as the publications named beside them have theirs.
 * @module tests/services/sources/shared/pdf/tagged-page.test
 */

import { describe, expect, it } from 'vitest';
import {
  type PageItem,
  readTaggedPage,
  type TagContent,
  type TagNode,
} from '../../../../../src/services/sources/shared/pdf/tagged-page.js';
import type { TextRun } from '../../../../../src/services/sources/shared/pdf/text-lines.js';
import { printedText, run } from '../../../../helpers/pdf-blocks.js';

const content = (id: string): TagContent => ({ id, type: 'content' });
/** A tag around others, and around marked content named by its id. */
const tag = (
  role: string,
  children: readonly (TagNode | string)[],
  given: Partial<TagNode> = {},
): TagNode => ({
  children: children.map((child) => (typeof child === 'string' ? content(child) : child)),
  role,
  ...given,
});

/** Text in marked content with an id. */
const marked = (id: string, ...runs: TextRun[]): PageItem[] => [
  { id, tag: 'P', type: 'begin' },
  ...runs.map((each) => ({ run: each, type: 'text' as const })),
  { type: 'end' },
];
const artifact = (...runs: TextRun[]): PageItem[] => [
  { tag: 'Artifact', type: 'begin' },
  ...runs.map((each) => ({ run: each, type: 'text' as const })),
  { type: 'end' },
];

const read = (items: readonly PageItem[], ...tags: TagNode[]) =>
  readTaggedPage(3, items, tag('Root', tags));
/** Each block as its kind, its number, and its text. */
const rows = (items: readonly PageItem[], ...tags: TagNode[]) =>
  read(items, ...tags).blocks.map((block) => [
    block.kind,
    ...(block.kind !== 'table' && block.marker !== undefined ? [block.marker] : []),
    printedText(block),
  ]);

/** One line of text for each id, from the top of the page down. */
const linesFor = (texts: Record<string, string>): PageItem[] =>
  Object.entries(texts).flatMap(([id, text], i) => marked(id, run(text, 72, 700 - 14 * i)));

describe('blocks', () => {
  it('come in the order of the tree, not of drawing, with the page and their kind', () => {
    const items = linesFor({ a: 'Drawn first', b: 'Drawn second', c: 'Drawn third' });
    const { blocks } = read(items, tag('H2', ['c']), tag('P', ['b']), tag('Caption', ['a']));
    expect(blocks.map(({ kind, lastPage, page }) => [kind, page, lastPage])).toEqual([
      ['heading', 3, 3],
      ['paragraph', 3, 3],
      ['paragraph', 3, 3],
    ]);
    expect(blocks.map(printedText)).toEqual(['Drawn third', 'Drawn second', 'Drawn first']);
    expect(blocks[0]).toMatchObject({ level: 2 });
  });

  it('have a kind for each tag', () => {
    const items = linesFor({
      a: 'A',
      b: 'B',
      c: 'C',
      d: 'D',
      e: 'E',
      f: 'F',
      g: 'G 1',
      h: 'H',
      i: 'I',
    });
    expect(
      rows(
        items,
        tag('H', ['a']),
        tag('BibEntry', ['b']),
        tag('BlockQuote', ['c']),
        tag('Figure', ['d']),
        tag('Artifact', ['e']),
        tag('Note', ['f']),
        tag('TOC', [tag('TOCI', ['g'])]),
        tag('Span', ['h']),
        tag('L', [tag('LI', [tag('LBody', ['i'])])]),
      ),
    ).toEqual([
      ['heading', 'A'],
      ['paragraph', 'B'],
      ['paragraph', 'C'],
      ['figure', 'D'],
      ['figure', 'E'],
      ['note', 'F'],
      ['contents', 'G 1'],
      ['paragraph', 'H'],
      ['list_item', 'I'],
    ]);
  });

  it('are the children of a paragraph that holds other blocks', () => {
    // FIPS 203, Algorithm 1.
    const items = linesFor({ a: 'Algorithm 1', b: '1: for', c: 'end', d: '2: return' });
    const container = tag('P', [tag('P', ['a']), 'b', tag('Span', ['c']), tag('P', ['d'])]);
    expect(rows(items, container)).toEqual([
      ['paragraph', 'Algorithm 1'],
      ['paragraph', '1: for\nend'],
      ['paragraph', '2: return'],
    ]);
  });

  it('put a footnote that stands inside a paragraph behind it', () => {
    const items = linesFor({ a: 'The key', b: 'See the other volume.', c: 'is fixed.' });
    expect(rows(items, tag('P', ['a', tag('Note', ['b']), 'c']))).toEqual([
      ['paragraph', 'The key\nis fixed.'],
      ['note', 'See the other volume.'],
    ]);
  });

  it('are none for a tag whose text is only space', () => {
    expect(
      rows(linesFor({ a: ' ', b: 'Text' }), tag('P', ['a']), tag('H1', ['a']), tag('P', ['b'])),
    ).toEqual([['paragraph', 'Text']]);
  });
});

describe('text outside the tree', () => {
  it('goes with the text drawn before it when no tag has it', () => {
    // SP 800-207, page 10: ") hosting the enterprise resource."
    const items: PageItem[] = [
      ...marked('a', run('(see Section 2', 72, 700)),
      { run: run(') hosting', 156, 700), type: 'text' },
      { type: 'begin' },
      { run: run('the resource.', 215, 700), type: 'text' },
      { type: 'end' },
      ...marked('b', run('Next', 72, 686)),
    ];
    expect(rows(items, tag('P', ['a']), tag('P', ['b']))).toEqual([
      ['paragraph', '(see Section 2) hosting the resource.'],
      ['paragraph', 'Next'],
    ]);
  });

  it('goes into the line it stands on, whatever is drawn before it', () => {
    // FIPS 180-4 § 5.3.3: the names of the hash values are in no tag, "= 6a09e667" is in one.
    const loose = (text: string, y: number): PageItem => ({ run: run(text, 72, y), type: 'text' });
    const items: PageItem[] = [
      ...marked('a', run('The initial value', 72, 740)),
      loose('H0', 700.5),
      loose('H1', 680),
      loose('H9', 600),
      ...marked('b', run('= 6a09e667', 90, 700)),
      ...marked('c', run('= bb67ae85', 90, 680)),
    ];
    expect(rows(items, tag('P', ['a']), tag('P', ['b']), tag('P', ['c']))).toEqual([
      ['paragraph', 'The initial value\nH9'],
      ['paragraph', 'H0 = 6a09e667'],
      ['paragraph', 'H1 = bb67ae85'],
    ]);
  });

  it('is a paragraph of its own when it is drawn before everything', () => {
    const items: PageItem[] = [
      { run: run('Draft', 72, 740), type: 'text' },
      ...marked('a', run('Text', 72, 700)),
    ];
    expect(rows(items, tag('P', ['a']))).toEqual([
      ['paragraph', 'Draft'],
      ['paragraph', 'Text'],
    ]);
  });

  it('is an artifact when the file says so, one for each run of it', () => {
    const items = [
      ...artifact(run('NIST SP 800-207', 72, 747), run('ZERO TRUST', 300, 747)),
      ...marked('a', run('Text', 72, 700)),
      ...artifact(run('9', 303, 51)),
    ];
    const { artifacts, blocks } = read(items, tag('P', ['a']));
    expect(artifacts.map((runs) => runs.map(({ text }) => text))).toEqual([
      ['NIST SP 800-207', 'ZERO TRUST'],
      ['9'],
    ]);
    expect(blocks.map(printedText)).toEqual(['Text']);
  });

  it('is no artifact inside a marked run of the tree, or when the tree has the artifact', () => {
    const items: PageItem[] = [
      { id: 'a', tag: 'Artifact', type: 'begin' },
      { run: run('K0 ⊕ ipad', 72, 700), type: 'text' },
      { type: 'end' },
      { id: 'b', tag: 'P', type: 'begin' },
      { tag: 'Span', type: 'begin' },
      { run: run('Text', 72, 686), type: 'text' },
      { type: 'end' },
      { type: 'end' },
    ];
    const { artifacts, blocks } = read(items, tag('Artifact', ['a']), tag('P', ['b']));
    expect(artifacts).toEqual([]);
    expect(blocks.map(({ kind }) => kind)).toEqual(['figure', 'paragraph']);
  });
});

describe('soft hyphens', () => {
  it('are the hyphens in a tag whose text the file gives as U+00AD', () => {
    const soft = { alt: String.fromCodePoint(0xad) };
    const items = [
      ...marked('a', run('encapsula', 72, 700)),
      ...marked('b', run('-', 126, 700)),
      ...marked('c', run('tion', 72, 686)),
      ...marked('d', run('non', 72, 672)),
      ...marked('e', run('-', 90, 672)),
    ];
    const spans = [tag('Span', ['b'], soft), 'c', 'd', tag('Span', ['e'])];
    expect(rows(items, tag('P', ['a', ...spans]))).toEqual([
      ['paragraph', `encapsula${String.fromCodePoint(0xad)}\ntion\nnon-`],
    ]);
  });
});

describe('list items', () => {
  it('take their number and their place from the label', () => {
    const items = [
      ...marked('n', run('2. ', 90, 700)),
      ...marked('a', run('Authority', 108, 700)),
      ...marked('b', run('of the agency', 108, 686)),
    ];
    const item = tag('LI', [tag('Lbl', ['n']), tag('LBody', ['a', 'b'])]);
    const [block] = read(items, tag('L', [item])).blocks;
    expect(block).toMatchObject({ kind: 'list_item', marker: '2.', start: 90 });
    expect(block && printedText(block)).toBe('Authority\nof the agency');
  });

  it('take a mark off the text when they have no label, and say when there is none', () => {
    const items = linesFor({ a: '• First', b: 'b) Second', c: 'and the rest' });
    const list = ['a', 'b', 'c'].map((id) => tag('LI', [tag('LBody', [id])]));
    const { blocks } = read(items, tag('L', list));
    expect(blocks).toMatchObject([
      { kind: 'list_item', start: 72 },
      { kind: 'list_item', marker: 'b)', start: 72 },
      { isUnmarked: true, kind: 'list_item', start: 72 },
    ]);
    expect(blocks[0]).not.toHaveProperty('marker');
    expect(blocks[0]).not.toHaveProperty('isUnmarked');
    expect(blocks.map((block) => printedText(block).trim())).toEqual([
      'First',
      'Second',
      'and the rest',
    ]);
  });

  it('give the number to a heading inside them', () => {
    // SP 800-38D: the number is the label of a list, and the title a heading in its body.
    const items = [
      ...marked('n', run('4.1 ', 72, 700)),
      ...marked('a', run('Definitions', 108, 700)),
      ...marked('b', run('Text', 72, 670)),
    ];
    const item = tag('LI', [tag('Lbl', ['n']), tag('LBody', [tag('H2', ['a']), tag('P', ['b'])])]);
    expect(rows(items, tag('L', [item]))).toEqual([
      ['heading', '4.1 Definitions'],
      ['paragraph', 'Text'],
    ]);
  });

  it('have their further paragraphs inside them, and a list in them as items of its own', () => {
    const items = linesFor({ a: '1. Check:', b: 'A comment.', c: '(a) the key', d: '2. Stop.' });
    const inner = tag('L', [tag('LI', [tag('LBody', ['c'])])]);
    const first = tag('LI', [tag('LBody', [tag('P', ['a']), tag('P', ['b']), inner])]);
    const { blocks } = read(items, tag('L', [first, tag('LI', [tag('Lbody', ['d'])])]));
    expect(
      blocks.map((block) => block.kind !== 'table' && [block.kind, block.marker, block.inItem]),
    ).toEqual([
      ['list_item', '1.', undefined],
      ['paragraph', undefined, true],
      ['list_item', '(a)', undefined],
      ['list_item', '2.', undefined],
    ]);
  });

  it('can be a label and nothing else', () => {
    const items = linesFor({ n: '3.' });
    expect(rows(items, tag('L', [tag('LI', [tag('Lbl', ['n']), tag('LBody', [])])]))).toEqual([
      ['paragraph', '3.'],
    ]);
  });
});

describe('footnotes', () => {
  const small = { size: 7 };

  it('take their number off, when it is smaller than the text or raised over it', () => {
    const items = [
      ...marked(
        'a',
        run('5 ', 72, 100, small),
        run('Use the current version.', 80, 97, { size: 9 }),
      ),
      ...marked('b', run('6', 72, 90, { size: 9 }), run('See the circular.', 80, 86, { size: 9 })),
      ...marked('c', run('7 bits', 72, 76, { size: 9 }), run(' are enough.', 100, 76, { size: 9 })),
    ];
    expect(rows(items, tag('Note', ['a']), tag('Note', ['b']), tag('Note', ['c']))).toEqual([
      ['note', '5', 'Use the current version.'],
      ['note', '6', 'See the circular.'],
      ['note', '7 bits are enough.'],
    ]);
  });

  it('are several when one tag holds a block for each', () => {
    const items = linesFor({ a: 'First.', b: 'Second.' });
    expect(rows(items, tag('Note', [tag('P', ['a']), tag('P', ['b'])]))).toEqual([
      ['note', 'First.'],
      ['note', 'Second.'],
    ]);
  });
});

describe('web addresses', () => {
  it('are the text of a link that is one, not of every link', () => {
    const items = [
      ...marked('a', run('https://doi.org/', 72, 700)),
      ...marked('b', run('10.6028', 72, 686)),
      ...marked('c', run('the first', 72, 672)),
      ...marked('d', run('edition', 72, 658)),
    ];
    const { blocks } = read(items, tag('P', [tag('Link', ['a', 'b']), tag('Link', ['c', 'd'])]));
    const [block] = blocks;
    expect(block?.kind !== 'table' && block?.lines.map(({ tight }) => tight)).toEqual([
      true,
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe('tables', () => {
  const row = (role: string, ...cells: (string | TagNode)[]) =>
    tag(
      'TR',
      cells.map((cell) => (typeof cell === 'string' ? tag(role, cell === '' ? [] : [cell]) : cell)),
    );

  it('keep the rows that have text on this page, each with its place in the whole table', () => {
    // The tree has the whole table on every page it touches.
    const items = linesFor({ a: 'Term', b: 'Meaning', c: 'Key', d: 'A secret.' });
    const rowsOfAll = [
      row('TH', 'a', 'b'),
      row('TD', '', ''),
      row('TD', 'c', 'd'),
      row('TD', '', ''),
    ];
    const [table] = read(items, tag('Table', rowsOfAll)).blocks;
    expect(table).toMatchObject({ headerRows: 1, kind: 'table', page: 3, rowsInTree: 4 });
    expect(table?.kind === 'table' && table.rows.map(({ index }) => index)).toEqual([0, 2]);
    expect(table && printedText(table)).toBe('Term|Meaning\nKey|A secret.');
  });

  it('count as header rows the first ones that are made only of header cells', () => {
    const items = linesFor({ a: 'A', b: 'B', c: 'C', d: 'D', e: 'E', f: 'F' });
    const headerRows = (...all: TagNode[]) => {
      const [table] = read(items, tag('Table', all)).blocks;
      return table?.kind === 'table' && table.headerRows;
    };
    expect(headerRows(row('TH', 'a', 'b'), row('TH', 'c'), row('TD', 'd'), row('TH', 'e'))).toBe(2);
    expect(headerRows(row('TD', 'a'), row('TH', 'b'))).toBe(0);
    expect(headerRows(tag('TR', [tag('TH', ['a']), tag('TD', ['b'])]), row('TD', 'c'))).toBe(0);
    expect(
      headerRows(tag('THead', [row('TH', 'a')]), tag('TBody', [row('TD', 'b')]), tag('TFoot', [])),
    ).toBe(1);
  });

  it('leave a cell empty that another one covers, to the right and below', () => {
    const items = linesFor({
      a: 'Prime',
      b: 'Size',
      c: 'low',
      d: 'high',
      e: 'p224',
      f: '1',
      g: '2',
    });
    const first = tag('TR', [tag('TH', ['a'], { rowSpan: 2 }), tag('TH', ['b'], { colSpan: 2 })]);
    const [table] = read(
      items,
      tag('Table', [first, row('TH', 'c', 'd'), row('TD', 'e', 'f', 'g')]),
    ).blocks;
    expect(table && printedText(table)).toBe('Prime|Size|\n|low|high\np224|1|2');
  });

  it('bound the columns that a cell can claim to span', () => {
    const items = linesFor({ a: 'A' });
    const [table] = read(
      items,
      tag('Table', [tag('TR', [tag('TD', ['a'], { colSpan: 1e9 })])]),
    ).blocks;
    expect(table?.kind === 'table' && table.rows[0]?.cells).toHaveLength(256);
  });

  it('have a caption beside them, and a list in a cell as its lines', () => {
    const items = linesFor({ t: 'Table 1', a: 'Clear', b: '• wipe', c: '• reset' });
    const list = tag(
      'L',
      ['b', 'c'].map((id) => tag('LI', [tag('LBody', [id])])),
    );
    const table = tag('Table', [
      tag('Caption', ['t']),
      tag('TR', [tag('TD', ['a']), tag('TD', [list])]),
    ]);
    expect(rows(items, table)).toEqual([
      ['paragraph', 'Table 1'],
      ['table', 'Clear|• wipe • reset'],
    ]);
  });

  it('are nothing on a page that has none of their text', () => {
    const items = linesFor({ a: 'Text' });
    expect(rows(items, tag('Table', [row('TD', '', '')]), tag('P', ['a']))).toEqual([
      ['paragraph', 'Text'],
    ]);
  });

  // FIPS 180-4, Figure 1: SHA-384 takes messages of less than 2 to the power of 128 bits. FIPS 203, Table 1, has 2 to the power of −138.8.
  it('write a power also in a cell that holds little else', () => {
    const items = [
      ...marked('a', run('SHA-384 and SHA-512', 72, 700)),
      ...marked('b', run('< 2', 200, 700), run('128', 218, 705, { size: 8 })),
    ];
    expect(rows(items, tag('Table', [row('TD', 'a', 'b')]))).toEqual([
      ['table', 'SHA-384 and SHA-512|< 2^128'],
    ]);
  });
});
