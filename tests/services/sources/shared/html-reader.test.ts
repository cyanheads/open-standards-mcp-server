/**
 * @fileoverview How a page's elements become blocks: paragraphs, lists with their printed numbers, definitions, code, tables, notes, and the marks in them. The rules are those of `docs/sources/web.md` § From tags to blocks, for a profile that adds nothing to HTML but a few classes.
 * @module tests/services/sources/shared/html-reader
 */

import { describe, expect, it } from 'vitest';
import type { Block } from '../../../../src/domain/model.js';
import {
  headingSlug,
  type Meaning,
  type Profile,
  readHtml,
  visibleText,
} from '../../../../src/services/sources/shared/html-reader.js';

const char = String.fromCodePoint;

/** What a class makes of an element here, where a publisher's profile would know its own markup. */
const MEANINGS: Readonly<Record<string, Meaning>> = {
  aside: { as: 'block', note: true, informative: true },
  example: { as: 'block', informative: true, label: 'example' },
  json: { as: 'pre', language: 'json' },
  folded: { as: 'pre', isFolded: true },
  line: { as: 'line', indent: 2 },
  spaced: { as: 'spaced' },
  quoted: { as: 'inline', before: '“', after: '”' },
  joined: { as: 'inline', between: ' | ' },
  keyword: { as: 'keyword' },
  named: { as: 'dfn', term: 'atomic type' },
  numbered: { as: 'dl', holds: 'numbered' },
  caption: { as: 'caption' },
  steps: { as: 'ol', algorithm: true, start: 3, style: 'I' },
  left: { as: 'skip' },
};

const profile: Profile = {
  element(element) {
    for (const [name, meaning] of Object.entries(MEANINGS)) if (element.has(name)) return meaning;
    return;
  },
  heading: ({ element, heading, number }) => ({
    as: 'section',
    id: number ?? headingSlug(heading),
    anchor: element.id,
  }),
};

/** The blocks of a section that holds this markup. */
function blocksOf(html: string, using: Partial<Profile> = {}): Block[] {
  const { sections } = readHtml(
    [{ html: `<h2>1. Text</h2>${html}`, url: 'https://www.example.org/spec' }],
    { ...profile, ...using },
  );
  expect(sections).toHaveLength(1);
  return sections[0]?.blocks ?? [];
}

const paragraph = (text: string, more: Partial<Block> = {}): Block => ({
  kind: 'paragraph',
  text,
  ...more,
});
const item = (depth: number, marker: string | undefined, text: string): Block => ({
  kind: 'list_item',
  text,
  depth,
  ...(marker !== undefined && { marker }),
});

describe('paragraphs', () => {
  it('begin and end with a box, and with text that stands in none', () => {
    expect(blocksOf('a<div>b<p>c</p>d</div>e<p>f<p>g')).toEqual(
      ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((text) => paragraph(text)),
    );
  });

  it('go on over the parts of a sentence, each run of white space being one space', () => {
    expect(
      blocksOf('<p>\n  The <b>client</b>\n\t<i>MUST</i>&nbsp;\n send<span>.</span> </p>'),
    ).toEqual([paragraph('The client MUST send.')]);
  });

  it('keep the lines that the author made', () => {
    expect(blocksOf('<p>a <br> b<br/><br>c<br></p>')).toEqual([paragraph('a\nb\nc')]);
  });

  it('are nothing without text', () => {
    expect(blocksOf('<p> </p><p>&nbsp;</p><div><br></div><ul><li></li></ul><p>a</p>')).toEqual([
      paragraph('a'),
    ]);
  });

  it('have no characters that show nothing', () => {
    const invisible = [0x200b, 0x2060, 0xfeff, 0xad, 0x01, 0x0b, 0x1f];
    const text = invisible.map((code) => `a${char(code)}b`).join(' ');
    expect(blocksOf(`<p>${text}</p>`)).toEqual([
      paragraph(Array.from({ length: 7 }, () => 'ab').join(' ')),
    ]);
    expect(visibleText(`a\tb\nc${char(0)}d`)).toBe('a\tb\ncd');
  });

  it('leave out what a browser does not show', () => {
    const hidden = [
      '<script>x()</script>',
      '<style>x{}</style>',
      '<template><p>x</p></template>',
      '<noscript>x</noscript>',
      '<svg><text>x</text></svg>',
      '<button>x</button>',
      '<select><option>x</select>',
      '<textarea>x</textarea>',
      '<object>x</object>',
      '<div hidden><p>x</p></div>',
      '<img alt="x">',
      '<input value="x">',
      '<p class="left">x</p>',
    ];
    for (const html of hidden) {
      expect([html, blocksOf(`<p>a</p>${html}<p>b</p>`)]).toEqual([
        html,
        [paragraph('a'), paragraph('b')],
      ]);
    }
  });
});

describe('raised numbers', () => {
  it('keep their meaning, and other raised text is as it was', () => {
    expect(
      blocksOf(
        '<p>10<sup>3</sup> of 2<sup><i>62</i></sup>-1, 2<sup>-57</sup>, the 1<sup>st</sup></p>',
      ),
    ).toEqual([paragraph('10^3 of 2^62-1, 2^(-57), the 1st')]);
  });

  it('count over a letter in another element, and not over a space', () => {
    expect(blocksOf('<p><var>x</var><sup>2</sup> note <sup>2</sup>')).toEqual([
      paragraph('x^2 note 2'),
    ]);
  });

  it('count as words over a number, and not over a name that ends in one', () => {
    expect(
      blocksOf(
        '<p>2<sup><var>bits</var> - 1</sup> of T12<sup>low</sup>, RFC2109<sup>[4]</sup></p>',
      ),
    ).toEqual([paragraph('2^(bits - 1) of T12low, RFC2109[4]')]);
  });

  it('are read in a table, in code, in a term, and in a heading', () => {
    expect(
      blocksOf(
        '<table><tr><td>2<sup>8</sup><td>b</table><pre>2<sup>8</sup></pre><dl><dt>2<sup>8</sup><dd>c</dl>',
      ).map(({ text }) => text),
    ).toEqual(['2^8\tb', '2^8', '2^8\nc']);
    const { sections } = readHtml([{ html: '<h2>Up to 2<sup>8</sup></h2>', url: '' }], profile);
    expect(sections[0]?.heading).toBe('Up to 2^8');
  });

  it('are written as the publisher writes them elsewhere', () => {
    expect(blocksOf('<p>2<sup>53</sup></p>', { power: '**' })).toEqual([paragraph('2**53')]);
  });

  it('are raised once, and lowered ones are plain', () => {
    expect(blocksOf('<p>2<sup>3<sup>4</sup></sup> H<sub>2</sub>O</p>')).toEqual([
      paragraph('2^34 H2O'),
    ]);
  });
});

describe('lists', () => {
  it('have an item for the first text of each `li`, and paragraphs of the same depth for the rest', () => {
    expect(blocksOf('<ul><li><p>a</p><p>b</p></li><li>c<div>d</div></li></ul><p>e</p>')).toEqual([
      item(1, undefined, 'a'),
      paragraph('b', { depth: 1 }),
      item(1, undefined, 'c'),
      paragraph('d', { depth: 1 }),
      paragraph('e'),
    ]);
  });

  it('count the lists around an item', () => {
    expect(blocksOf('<ol><li>a<ul><li>b<ol><li>c</ol>d</ul>e<li>f</ol>')).toEqual([
      item(1, '1.', 'a'),
      item(2, undefined, 'b'),
      item(3, '1.', 'c'),
      paragraph('d', { depth: 2 }),
      paragraph('e', { depth: 1 }),
      item(1, '2.', 'f'),
    ]);
  });

  it('number an item whose own text comes after its list', () => {
    expect(blocksOf('<ol><li><ul><li>a</ul>b</ol>')).toEqual([
      item(2, undefined, 'a'),
      item(1, '1.', 'b'),
    ]);
  });

  it.each([
    ['numbers', '', ['1.', '2.', '3.']],
    ['a start', 'start=9', ['9.', '10.', '11.']],
    ['a start that is no number', 'start=x', ['1.', '2.', '3.']],
    ['small letters', 'type=a start=26', ['z.', 'aa.', 'ab.']],
    ['capital letters', 'type=A start=702', ['ZZ.', 'AAA.', 'AAB.']],
    ['small Roman numerals', 'type=i start=3', ['iii.', 'iv.', 'v.']],
    ['capital Roman numerals', 'type=I start=1998', ['MCMXCVIII.', 'MCMXCIX.', 'MM.']],
    ['Roman numerals up to the last', 'type=i start=3998', ['mmmcmxcviii.', 'mmmcmxcix.', '4000.']],
    ['letters that begin before the first', 'type=a start=-1', ['-1.', '0.', 'a.']],
    ['a style that is none', 'type=x', ['1.', '2.', '3.']],
  ])('count with %s', (_, attributes, markers) => {
    const blocks = blocksOf(`<ol ${attributes}><li>x<li>y<li>z</ol>`);
    expect(blocks.map(({ marker, text }) => [marker, text])).toEqual(
      markers.map((marker, i) => [marker, ['x', 'y', 'z'][i]]),
    );
  });

  it('go on from the number that an item gives itself', () => {
    const blocks = blocksOf('<ol><li>a<li value=7>b<li>c<li value=x>d</ol>');
    expect(blocks.map(({ marker }) => marker)).toEqual(['1.', '7.', '8.', '9.']);
  });

  it('take the styles of the publisher by turns, bullets not counted', () => {
    const nested = '<ol><li>x<ul><li>y<ol><li>z<ol><li>w<ol><li>v';
    expect(
      blocksOf(nested, { listStyles: ['1', 'a', 'i'] }).map(({ depth, marker }) => [depth, marker]),
    ).toEqual([
      [1, '1.'],
      [2, undefined],
      [3, 'a.'],
      [4, 'i.'],
      [5, '1.'],
    ]);
  });

  it('take a style and a start from the profile', () => {
    expect(blocksOf('<ol class="steps" type=a start=9><li>a<li>b</ol>')).toEqual([
      { ...item(1, 'III.', 'a'), algorithm: true },
      { ...item(1, 'IV.', 'b'), algorithm: true },
    ]);
  });

  it('are at least one deep for an `li` outside any', () => {
    expect(blocksOf('<li>a')).toEqual([item(1, undefined, 'a')]);
  });
});

describe('steps', () => {
  const steps = (before: string, list = '<ol><li>a<ul><li>b</ul></ol>') =>
    blocksOf(`<p>${before}</p>${list}`, { introducedSteps: true })
      .slice(1)
      .map(({ algorithm }) => algorithm);

  it.each([
    'Run these steps:',
    'To do so, use the following algorithm:',
    'The Procedure is:',
    'Do this step:',
  ])('are the numbered items after "%s"', (before) => {
    expect(steps(before)).toEqual([true, undefined]);
  });

  it.each(['Run these steps.', 'The following apply:', 'In its footsteps:'])(
    'are not the ones after "%s"',
    (before) => {
      expect(steps(before)).toEqual([undefined, undefined]);
    },
  );

  it('are the ones of lists inside, and no bullets', () => {
    expect(steps('Steps:', '<ol><li>a<ol><li>b</ol></ol>')).toEqual([true, true]);
    expect(steps('Steps:', '<ul><li>a</ul>')).toEqual([undefined]);
  });

  it('are only the ones right after it, and only for a publisher that writes so', () => {
    expect(steps('Steps:', '<p>x</p><ol><li>a</ol>')).toEqual([undefined, undefined]);
    expect(blocksOf('<p>Steps:</p><ol><li>a</ol>')).toEqual([
      paragraph('Steps:'),
      item(1, '1.', 'a'),
    ]);
  });
});

describe('definitions', () => {
  it('are the term, a line feed, and the first text of the description', () => {
    expect(
      blocksOf('<dl><dt>cache</dt>\n<dd><p>A store.</p><p>Of <br>answers.</p></dd></dl>'),
    ).toEqual([
      { kind: 'definition', text: 'cache\nA store.', terms: ['cache'] },
      paragraph('Of\nanswers.'),
    ]);
  });

  // WebAuthn § 4.
  it('can be of several terms, one on a line', () => {
    expect(
      blocksOf(
        '<dl><dt>Authentication<dt> Authentication <br> Ceremony<dd>The ceremony.<dt>x<dd>y</dl>',
      ),
    ).toEqual([
      {
        kind: 'definition',
        text: 'Authentication\nAuthentication Ceremony\nThe ceremony.',
        terms: ['Authentication', 'Authentication Ceremony'],
      },
      { kind: 'definition', text: 'x\ny', terms: ['x'] },
    ]);
  });

  it('can have more descriptions than one, a list, or none', () => {
    expect(blocksOf('<dl><dt>a<dd>b<dd>c<dt>d<dd><ul><li>e</ul>f<dt>g</dl>h')).toEqual([
      { kind: 'definition', text: 'a\nb', terms: ['a'] },
      paragraph('c'),
      { kind: 'definition', text: 'd', terms: ['d'] },
      item(1, undefined, 'e'),
      paragraph('f'),
      { kind: 'definition', text: 'g', terms: ['g'] },
      paragraph('h'),
    ]);
  });

  it('are nested without being mixed', () => {
    expect(blocksOf('<dl><dt>a<dd>b<dl><dt>c<dd>d</dl>e</dl>')).toEqual([
      { kind: 'definition', text: 'a\nb', terms: ['a'] },
      { kind: 'definition', text: 'c\nd', terms: ['c'] },
      paragraph('e'),
    ]);
  });

  it('can stand in boxes, as HTML allows', () => {
    expect(
      blocksOf('<dl><div><dt>a</dt><dd>b</dd></div><div><dt>c</dt><dd>d</dd></div></dl>'),
    ).toEqual([
      { kind: 'definition', text: 'a\nb', terms: ['a'] },
      { kind: 'definition', text: 'c\nd', terms: ['c'] },
    ]);
  });

  it('keep the depth of the list around them', () => {
    expect(blocksOf('<ul><li>a<dl><dt>b<dd>c</dl></ul>')).toEqual([
      item(1, undefined, 'a'),
      { kind: 'definition', text: 'b\nc', terms: ['b'], depth: 1 },
    ]);
  });

  it('are the items of a list when they are the branches of an algorithm', () => {
    expect(
      blocksOf('<dl class="switch"><dt>If a<dt>or b<dd><p>Do c.<p>Then d.<dt>Else<dd>Do e.</dl>'),
    ).toEqual([
      item(1, undefined, 'If a\nor b\nDo c.'),
      paragraph('Then d.', { depth: 1 }),
      item(1, undefined, 'Else\nDo e.'),
    ]);
  });

  it('are the items of a list when their terms are its numbers', () => {
    expect(
      blocksOf(
        '<dl class="numbered"><dt> (a) <dd>b<p>c<dt>REQ1.<dd>d<dd>e</dl><dl class="numbered"><dd>f</dl>',
      ),
    ).toEqual([
      item(1, '(a)', 'b'),
      paragraph('c', { depth: 1 }),
      item(1, 'REQ1.', 'd'),
      paragraph('e', { depth: 1 }),
      paragraph('f', { depth: 1 }),
    ]);
  });
});

describe('code', () => {
  it('keeps its lines and its indentation, with 8 spaces for a tab', () => {
    expect(blocksOf('<p>x</p><pre>\n\n  if (a) {  \n\t<b>b</b>;\r\n\n  }\n  \n</pre>y')).toEqual([
      paragraph('x'),
      { kind: 'code', text: '  if (a) {\n        b;\n\n  }' },
      paragraph('y'),
    ]);
  });

  it('has a line for each box and each break in it', () => {
    expect(blocksOf('<pre><div>a</div><div>b</div>c<br>d<ul><li>e<li>f</ul>g</pre>')).toEqual([
      { kind: 'code', text: 'a\nb\nc\nd\ne\nf\ng' },
    ]);
  });

  it('names the language that the publisher names', () => {
    expect(blocksOf('<pre class="json">{}</pre><listing>x</listing>')).toEqual([
      { kind: 'code', text: '{}', language: 'json' },
      { kind: 'code', text: 'x' },
    ]);
  });

  it('can have its lines from elements and not from its white space', () => {
    expect(
      blocksOf(
        '<div class="folded">\n  A :\n  <span class="line">b\n   c</span> <span class="line">d</span>\n</div>',
      ),
    ).toEqual([{ kind: 'code', text: 'A :\n  b c\n  d' }]);
  });
});

describe('tables', () => {
  const table = (text: string, headerRows: number): Block => ({ kind: 'table', text, headerRows });

  it('have a line for each row and a tab between cells', () => {
    expect(
      blocksOf(
        '<table><tr><th>a</th><th> b\n c </th></tr><tr><td>d<br>e</td><td></td></tr></table>f',
      ),
    ).toEqual([table('a\tb c\nd e\t', 1), paragraph('f')]);
  });

  it.each([
    ['in a `thead`', '<thead><tr><td>a<tr><td>b<tbody><tr><td>c', 2],
    ['made of `th` alone', '<tr><th>a<th>b<tr><th>c<td>d', 1],
    ['before the first other row', '<tr><td>a<tr><th>b', 0],
    ['when all are', '<tr><th>a<tr><th>b', 2],
    ['not counting one without text', '<tr><th> <tr><th>a<tr><td>b', 1],
  ])('count the leading header rows %s', (_, rows, headerRows) => {
    expect(blocksOf(`<table>${rows}</table>`)[0]?.headerRows).toBe(headerRows);
  });

  it('leave a place empty where a cell reaches over it', () => {
    expect(
      blocksOf(
        '<table><tr><td rowspan=2>a<td colspan=2>b<td>c<tr><td>d<td>e<td>f<tr><td>g<td>h<td>i<td>j</table>',
      ),
    ).toEqual([
      {
        ...table('a\tb\t\tc\n\td\te\tf\ng\th\ti\tj', 0),
        mergedCells: [
          { row: 1, column: 1, rows: 2, columns: 1 },
          { row: 1, column: 2, rows: 1, columns: 2 },
        ],
      },
    ]);
  });

  it('leave the last places empty too, and count a cell that is wide and high', () => {
    expect(
      blocksOf('<table><tr><td>a<td colspan=2 rowspan=3>b<tr><td>c<tr><td>d<tr><td>e<td>f</table>'),
    ).toEqual([
      {
        ...table('a\tb\t\nc\t\t\nd\t\t\ne\tf', 0),
        mergedCells: [{ row: 1, column: 2, rows: 3, columns: 2 }],
      },
    ]);
  });

  it('take a height of 0 for all rows that follow, and nonsense for 1', () => {
    expect(
      blocksOf(
        '<table><tr><td rowspan=0>a<td rowspan=x>b<td colspan=-2 rowspan=-1>c<tr><td>d<tr><td>e</table>',
      ),
    ).toEqual([
      {
        ...table('a\tb\tc\n\td\t\n\te\t', 0),
        mergedCells: [
          { row: 1, column: 1, rows: 3, columns: 1 },
          { row: 1, column: 3, rows: 3, columns: 1 },
        ],
      },
    ]);
  });

  it('counts merged cells by the kept rows when empty rows are dropped', () => {
    expect(
      blocksOf(
        '<table><tr><td>h1<td>h2<tr><td colspan=2></td></tr><tr><td rowspan=3>a<td>b<tr><td></td></tr><tr><td>c</table>',
      ),
    ).toEqual([
      {
        ...table('h1\th2\na\tb\n\tc', 0),
        mergedCells: [{ row: 2, column: 1, rows: 2, columns: 1 }],
      },
    ]);
  });

  it('follow a width of up to 100 columns', () => {
    const [block] = blocksOf('<table><tr><td>a<td colspan=5000>b<tr><td>c</table>');
    expect(block?.text.split('\n').map((row) => row.split('\t').length)).toEqual([100, 1]);
  });

  it('have the whole of a cell on one line', () => {
    expect(
      blocksOf(
        '<table><tr><td><ul><li>a<li>b</ul><p>c<p>d<td><pre>e\n  f</pre><dl><dt>g<dd>h</dl><td>i</table>',
      ),
    ).toEqual([table('a b c d\te f g h\ti', 0)]);
  });

  it('have a table in a cell as its words', () => {
    expect(
      blocksOf(
        '<table><tr><td>a<table><caption>t</caption><tr><th>b<td>c<tr><td>d</table>e<td>f</table>',
      ),
    ).toEqual([table('a t b c d e\tf', 0)]);
  });

  it('come after their caption', () => {
    expect(
      blocksOf('<table id=t><caption id=c>Table 1: <br> x</caption><tr><td>a</table>'),
    ).toEqual([
      paragraph('Table 1: x', { anchor: 'c', ids: ['c'] }),
      { ...table('a', 0), anchor: 't', ids: ['t'] },
    ]);
  });

  it('keep text that stands outside their cells', () => {
    const [block, ...others] = blocksOf('<table>a<tr>b<td>c</td>d</tr>e</table>');
    expect(others).toEqual([]);
    expect(block?.text.split(/[\n\t]/)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});

describe('notes and examples', () => {
  it('make notes of paragraphs, and leave everything else its kind', () => {
    expect(
      blocksOf(
        '<div class="aside"><p>a<ul><li>b</ul><pre>c</pre><table><tr><td>d</table><dl><dt>e<dd>f</dl></div><p>g',
      ),
    ).toEqual([
      { kind: 'note', text: 'a', informative: true },
      { ...item(1, undefined, 'b'), informative: true },
      { kind: 'code', text: 'c', informative: true },
      { kind: 'table', text: 'd', headerRows: 0, informative: true },
      { kind: 'definition', text: 'e\nf', terms: ['e'], informative: true },
      paragraph('g'),
    ]);
  });

  it('say what they are', () => {
    expect(blocksOf('<div class="example">a<pre>b</pre></div>c')).toEqual([
      paragraph('a', { informative: true, label: 'example' }),
      { kind: 'code', text: 'b', informative: true, label: 'example' },
      paragraph('c'),
    ]);
  });
});

describe('marked words', () => {
  it('are kept as they are written, in order', () => {
    expect(
      blocksOf(
        '<p>It <b class="keyword">MUST</b>, <b class="keyword">SHOULD <i>not</i></b>, and <b class="keyword">may</b>.',
      ),
    ).toEqual([
      paragraph('It MUST, SHOULD not, and may.', { keywords: ['MUST', 'SHOULD not', 'may'] }),
    ]);
  });

  // WAI-ARIA 1.2 tags nine keywords twice, one tag inside another.
  it('count once when one mark is inside another', () => {
    const twice = '<b class="keyword"><b class="keyword">MUST</b></b>';
    expect(blocksOf(`<p>${twice} a.</p>`)).toEqual([paragraph('MUST a.', { keywords: ['MUST'] })]);
  });

  it('belong to the block that they stand in, in every kind of block', () => {
    const must = '<b class="keyword">MUST</b> <dfn id=x>y</dfn>';
    const marks = { keywords: ['MUST'], defines: [{ term: 'y', id: 'x' }] };
    expect(
      blocksOf(
        `<ul><li>${must}</ul><pre>${must}</pre><table><tr><td>${must}</table><dl><dt>${must}<dd>z</dl>`,
      ).map(({ defines, keywords, kind }) => ({ kind, keywords, defines })),
    ).toEqual(['list_item', 'code', 'table', 'definition'].map((kind) => ({ kind, ...marks })));
  });

  it('define a term, by its text or by the name the publisher gives it', () => {
    expect(
      blocksOf(
        '<p><dfn>a\n b</dfn>, <dfn id=c><b>c</b></dfn>, <a id=d class="named"></a><dfn></dfn>e.',
      ),
    ).toEqual([
      paragraph('a b, c, e.', {
        anchor: 'c',
        ids: ['c', 'd'],
        defines: [{ term: 'a b' }, { term: 'c', id: 'c' }, { term: 'atomic type', id: 'd' }],
      }),
    ]);
  });
});

describe('what a publisher leaves to a style sheet', () => {
  it('is put before, after, and between', () => {
    expect(
      blocksOf('<p>a <i class="quoted">b</i> <i class="joined"><b>c</b><b>d</b><b>e</b></i></p>'),
    ).toEqual([paragraph('a “b” c | d | e')]);
  });

  it('is a space where two words would run together, and no second one', () => {
    expect(blocksOf('<p>a<i class="spaced">b</i> <i class="spaced">c</i></p>')).toEqual([
      paragraph('a b c'),
    ]);
    expect(blocksOf('<p>a<i class="line">b</i></p>')).toEqual([paragraph('a b')]);
  });
});

describe('captions', () => {
  it('come before the code that they are in', () => {
    expect(blocksOf('<pre id=p>a\n<i class="caption">Listing  1</i>\nb</pre>')).toEqual([
      paragraph('Listing 1'),
      { kind: 'code', text: 'a\n\nb', anchor: 'p', ids: ['p'] },
    ]);
  });
});

describe('fragments', () => {
  it('are kept on the text they land in, the outermost first', () => {
    expect(
      blocksOf('<div id=a><p id=b>x <a name=c>y</a> <i id=b>z</i></p><p>v</p></div><p id=d>w</p>'),
    ).toEqual([
      paragraph('x y z', { anchor: 'a', ids: ['a', 'b', 'c'] }),
      paragraph('v'),
      paragraph('w', { anchor: 'd', ids: ['d'] }),
    ]);
  });

  it('go on to the next text when they stand on nothing', () => {
    expect(
      blocksOf('<p>x</p><a id=a></a><p id=b> </p><table id=c></table><ul id=d><li id=e>y</ul>'),
    ).toEqual([
      paragraph('x'),
      { ...item(1, undefined, 'y'), anchor: 'a', ids: ['a', 'b', 'c', 'd', 'e'] },
    ]);
  });

  it('go back to the last text at the end of the page', () => {
    expect(blocksOf('<p id=a>x</p><p id=b></p>')).toEqual([
      paragraph('x', { anchor: 'a', ids: ['a', 'b'] }),
    ]);
  });

  it('land in a table, a row, a cell, a term, a description, and code', () => {
    expect(
      blocksOf(
        '<table id=a><tr id=b><td id=c>x<b id=d>y</b></table><dl id=e><dt id=f>t<dd id=g><p id=h>u</dl><pre id=i><b id=j>v</b></pre>',
      ).map(({ anchor, ids }) => [anchor, ids]),
    ).toEqual([
      ['a', ['a', 'b', 'c', 'd']],
      ['e', ['e', 'f', 'g', 'h']],
      ['i', ['i', 'j']],
    ]);
  });

  it('are left out when a tool made them for its own links', () => {
    const made = [
      'ref-for-x',
      '_ref_1',
      'iref-1',
      'ref-link-x',
      'issue-container-generatedID',
      'h-note',
      'h-note-3',
      'dfn-panel-for-x',
    ];
    expect(
      blocksOf(`<p>${made.map((id) => `<i id="${id}">x</i>`).join('')}<i id="reference">y</i>`),
    ).toEqual([paragraph('xxxxxxxxy', { anchor: 'reference', ids: ['reference'] })]);
  });

  it('are chosen by the publisher, when that knows better than to take the first', () => {
    const blockAnchor = (ids: readonly string[]) => ids.find((id) => id.startsWith('s'));
    expect(blocksOf('<p id=a><i id=s1>x</i></p><p id=b>y</p>', { blockAnchor })).toEqual([
      paragraph('x', { anchor: 's1', ids: ['a', 's1'] }),
      paragraph('y', { ids: ['b'] }),
    ]);
  });
});

describe('text that the publisher struck out', () => {
  it.each(['del', 's', 'strike'])('stands between two tildes on either side: %s', (tag) => {
    expect(blocksOf(`<p>A server MUST <${tag}>close</${tag}> <ins>reset</ins> it.</p>`)).toEqual([
      paragraph('A server MUST ~~close~~ reset it.'),
    ]);
  });

  it('keeps the space at its edges outside the marks', () => {
    expect(blocksOf('<p>a <del> b </del>c</p>')).toEqual([paragraph('a ~~b~~ c')]);
  });

  it('is one run when pieces of it touch or stand in each other', () => {
    expect(blocksOf('<p>a <del>b <s>c</s></del><del> <b>d</b></del> e</p>')).toEqual([
      paragraph('a ~~b c d~~ e'),
    ]);
  });

  it('is marked in each block that an element goes over', () => {
    expect(blocksOf('<del><p>a</p><ul><li>b</li></ul></del><p>c</p>')).toEqual([
      paragraph('~~a~~'),
      { kind: 'list_item', text: '~~b~~', depth: 1 },
      paragraph('c'),
    ]);
  });

  it('is marked in each cell of a table', () => {
    const [table] = blocksOf('<table><del><tr><td>a<td>b</tr></del><tr><td>c<td><s>d</s></table>');
    expect(table?.text).toBe('~~a~~\t~~b~~\nc\t~~d~~');
  });

  it('is marked in a program', () => {
    expect(blocksOf('<pre>a;\n<del>b;\n</del>c;</pre>')).toEqual([
      { kind: 'code', text: 'a;\n~~b;~~\nc;' },
    ]);
  });

  it('is marked in a heading', () => {
    const { sections } = readHtml(
      [{ html: '<h2>1 <del>Old</del> New</h2><p>a', url: 'https://www.example.org/' }],
      profile,
    );
    expect(sections[0]?.heading).toBe('~~Old~~ New');
  });

  it('leaves a heading that is struck out whole its number and its role', () => {
    const { sections } = readHtml(
      [{ html: '<h2><del>A.1 References</del></h2><p>a', url: 'https://www.example.org/' }],
      profile,
    );
    expect(sections[0]).toMatchObject({
      heading: '~~References~~',
      number: 'A.1',
      role: 'references',
    });
  });

  it('is no part of a term or a keyword', () => {
    const [block] = blocksOf(
      '<p><dfn><del>Peer</del><ins>Agent</ins></dfn> <del><em class="keyword">MAY</em></del> <em class="keyword">MUST</em> wait.</p>',
    );
    expect(block).toEqual(
      paragraph('~~Peer~~Agent ~~MAY~~ MUST wait.', {
        defines: [{ term: 'Agent' }],
        keywords: ['MAY', 'MUST'],
      }),
    );
  });
});

it('defines no term that the publisher struck out', () => {
  expect(blocksOf('<p>An <del><dfn>agent</dfn></del> waits.</p>')).toEqual([
    paragraph('An ~~agent~~ waits.'),
  ]);
});

describe('a term that is a link to another document', () => {
  const definesOf = (html: string) =>
    blocksOf(html).flatMap(({ defines = [] }) => defines.map(({ term }) => term));
  const link = '<a href="https://fetch.example.org/#origin">origin</a>';

  it.each([
    ['its name alone', `<ul><li><dfn id="o">${link}</dfn></ul>`],
    [
      'what kind of thing it is',
      `<ul><li>The <dfn id="o"><code>${link}</code></dfn> property</ul>`,
    ],
    [
      'where it is defined',
      `<p>The term <dfn id="o">${link}</dfn> is defined in Fetch. [FETCH]</p>`,
    ],
  ])('is not defined here when the text says no more than %s', (_, html) => {
    expect(definesOf(html)).toEqual([]);
    expect(blocksOf(html)[0]?.ids).toEqual(['o']);
  });

  it.each([
    ['a sentence says what it is', `<p>An <dfn>${link}</dfn> is a scheme, a host, and a port.</p>`],
    [
      'one sentence says what it is and another where its parts are defined',
      `<p>An <dfn>${link}</dfn> has a host. A host is defined in URL.</p>`,
    ],
    ['the link is to this document', '<li><dfn><a href="#origin">origin</a></dfn>'],
    ['the link is to a page beside this one', '<li><dfn><a href="b.html#origin">origin</a></dfn>'],
    [
      'the link has the whole address of a page beside this one',
      '<li><dfn><a href="https://www.example.org/b#origin">origin</a></dfn>',
    ],
    [
      'the link is a part of it',
      '<li><dfn>opaque origin <a href="https://a.example/">[A]</a></dfn>',
    ],
  ])('is defined here when %s', (_, html) => {
    expect(definesOf(html)).toHaveLength(1);
  });
});

it('keeps an id at the end of a page with that page', () => {
  const page = (name: string, html: string) => ({ html, url: `https://www.example.org/${name}` });
  const { sections } = readHtml(
    [
      page('a', '<h2 id="a">1 A</h2><p>a</p><a id="end"></a>'),
      page('b', '<h2 id="b">2 B</h2><p>b'),
    ],
    profile,
  );
  expect(sections.map(({ blocks, ids }) => [ids, blocks[0]?.ids])).toEqual([
    [['a'], ['end']],
    [['b'], undefined],
  ]);
});
