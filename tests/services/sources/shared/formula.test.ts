/**
 * @fileoverview Formulas in MathML as plain text. Each one has to read as the formula that a browser draws: where its powers, fractions, and roots end, and what stands in which cell of a matrix. The longer ones are from SVG 2 and Filter Effects 1.
 * @module tests/services/sources/shared/formula
 */

import { describe, expect, it } from 'vitest';
import type { Block } from '../../../../src/domain/model.js';
import { type Profile, readHtml } from '../../../../src/services/sources/shared/html-reader.js';

const profile: Profile = {
  element: () => undefined,
  heading: ({ heading }) => ({ as: 'section', id: heading }),
};

const blocksOf = (html: string): Block[] =>
  readHtml([{ html: `<h2>Text</h2>${html}`, url: 'https://www.example.org/spec' }], profile)
    .sections[0]?.blocks ?? [];

/** The text of a formula, between two letters that show where it begins and ends. */
const read = (math: string) => {
  const [{ text } = { text: '' }] = blocksOf(`<p>is <math>${math}</math>.</p>`);
  return text.slice('is '.length, -1);
};

/** `mi`, `mn`, and `mo` of a formula written with a space between them: `a + b`. */
const row = (tokens: string) =>
  `<mrow>${tokens
    .split(' ')
    .map((token) => {
      const tag = /^\d/.test(token) ? 'mn' : /^\p{L}/u.test(token) ? 'mi' : 'mo';
      return `<${tag}>${token}</${tag}>`;
    })
    .join('')}</mrow>`;

const table = (...rows: string[][]) =>
  `<mtable>${rows.map((cells) => `<mtr>${cells.map((cell) => `<mtd>${cell}</mtd>`).join('')}</mtr>`).join('')}</mtable>`;

describe('a power', () => {
  it.each([
    ['of a name', `<msup>${row('x')}${row('2')}</msup>`, 'x^2'],
    ['with a sum above', `<msup>${row('x')}${row('n - 1')}</msup>`, 'x^(n-1)'],
    ['of a sum in brackets', `<msup>${row('( a + b )')}${row('2')}</msup>`, '(a+b)^2'],
    ['of a sum without them', `<msup>${row('a + b')}${row('2')}</msup>`, '(a+b)^2'],
    ['of a product', `<msup>${row('a b')}${row('2')}</msup>`, '(ab)^2'],
    ['of a power', `<msup><msup>${row('x')}${row('2')}</msup>${row('3')}</msup>`, '(x^2)^3'],
    ['of a closing bracket', `${row('( a')}<msup>${row(')')}${row('2')}</msup>`, '(a)^2'],
    ['before a name', `<msup>${row('x')}${row('2')}</msup>${row('y')}`, 'x^2 y'],
    ['before an operator', `<msup>${row('x')}${row('2')}</msup>${row('+ y')}`, 'x^2+y'],
  ])('%s', (_, math, text) => {
    expect(read(math)).toBe(text);
  });

  it('is none where a mark stands above, such as a prime', () => {
    const prime = `<msup><msub>${row('x')}${row('1')}</msub><mo>′</mo></msup>`;
    expect(read(prime)).toBe('x1′');
    expect(read(`<msup><mfenced>${prime}</mfenced>${row('2')}</msup>`)).toBe('(x1′)^2');
    expect(read('<mover><mi>u</mi><mo>⇀</mo></mover>')).toBe('u⇀');
  });
});

describe('what stands below', () => {
  it.each([
    ['a letter', `<msub>${row('r')}${row('x')}</msub>`, 'rx'],
    ['a letter, as a number', `<msub>${row('a')}${row('00')}</msub>`, 'a00'],
    ['a number', `<msub>${row('10')}${row('2')}</msub>`, '10_2'],
    ['a word', `<msub>${row('max')}${row('i')}</msub>${row('x')}`, 'max_i x'],
    ['a letter, as a sum', `<msub>${row('x')}${row('i + 1')}</msub>`, 'x_(i+1)'],
    ['with a power above', `<msubsup>${row('A')}${row('x')}${row('2')}</msubsup>`, 'Ax^2'],
    ['an arrow', `<munder>${row('lim')}${row('n → ∞')}</munder>${row('n')}`, 'lim_(n→∞)n'],
    [
      'a sum with its limits',
      `<munderover>${row('∑')}${row('i = 0')}${row('n - 1')}</munderover>${row('i')}`,
      '∑_(i=0)^(n-1)i',
    ],
    [
      'a sum to infinity',
      `<munderover>${row('∑')}${row('i = 0')}${row('∞')}</munderover>${row('x')}`,
      '∑_(i=0)^∞ x',
    ],
    ['a norm', `<msub>${row('L')}${row('∞')}</msub>${row('= 1')}`, 'L_∞=1'],
  ])('%s', (_, math, text) => {
    expect(read(math)).toBe(text);
  });
});

describe('a fraction', () => {
  it.each([
    ['of names', `<mfrac>${row('a')}${row('b')}</mfrac>`, 'a/b'],
    ['over a sum', `<mfrac>${row('a')}${row('b + c')}</mfrac>`, 'a/(b+c)'],
    ['of a sum', `<mfrac>${row('a + b')}${row('2')}</mfrac>`, '(a+b)/2'],
    ['of a product', `<mfrac>${row('a ⋅ b')}${row('c')}</mfrac>`, 'a⋅b/c'],
    ['over a product', `<mfrac>${row('a')}${row('b ⋅ c')}</mfrac>`, 'a/(b⋅c)'],
    ['over a power', `<mfrac>${row('a')}<msup>${row('b')}${row('2')}</msup></mfrac>`, 'a/b^2'],
    [
      'over a fraction',
      `<mfrac>${row('a')}<mfrac>${row('b')}${row('c')}</mfrac></mfrac>`,
      'a/(b/c)',
    ],
    ['after a number', `${row('2')}<mfrac>${row('1')}${row('3')}</mfrac>`, '2(1/3)'],
    ['before a name', `<mfrac>${row('1')}${row('3')}</mfrac>${row('x')}`, '(1/3)x'],
    [
      'between operators',
      `${row('a +')}<mfrac>${row('1')}${row('3')}</mfrac>${row('= b')}`,
      'a+1/3=b',
    ],
    ['above', `<msup>${row('x')}<mfrac>${row('1')}${row('3')}</mfrac></msup>`, 'x^(1/3)'],
  ])('%s', (_, math, text) => {
    expect(read(math)).toBe(text);
  });
});

describe('a root', () => {
  it.each([
    ['of a name', `<msqrt>${row('a')}</msqrt>`, '√a'],
    ['of several parts', `<msqrt>${row('a')}${row('+')}${row('b')}</msqrt>`, '√(a+b)'],
    ['before a name', `<msqrt>${row('a')}</msqrt>${row('b')}`, '√a b'],
    ['with an index', `<mroot>${row('a + b')}${row('3')}</mroot>`, '(a+b)^(1/3)'],
    ['as a fraction', `<mfrac>${row('1')}<msqrt>${row('2')}</msqrt></mfrac>`, '1/√2'],
  ])('%s', (_, math, text) => {
    expect(read(math)).toBe(text);
  });
});

describe('a matrix', () => {
  it('has commas between its cells and semicolons between its rows', () => {
    const cells = table([row('- sin φ'), row('0')], [row('a + b'), row('1')]);
    expect(read(`<mfenced open="[" close="]">${cells}</mfenced>`)).toBe('[-sin φ, 0; a+b, 1]');
    expect(read(`<mo>(</mo>${cells}<mo>)</mo>`)).toBe('(-sin φ, 0; a+b, 1)');
  });

  it('gets no comma beside a cell that is one, and no row for an empty one', () => {
    expect(read(`<mfenced>${table([row('u'), '<mn>,</mn>', row('v')])}</mfenced>`)).toBe('(u, v)');
    expect(read(table([row('a = 1')], ['<mrow/>'], [row('b = 2')]))).toBe('a=1; b=2');
  });
});

it('keeps the brackets and separators that stand in attributes', () => {
  expect(read(`${row('r ←')}<mfenced open="|" close="|">${row('r')}</mfenced>`)).toBe('r←|r|');
  expect(read(`${row('f')}<mfenced>${row('x')}${row('y')}</mfenced>`)).toBe('f(x,y)');
  expect(read(`<mfenced separators=";">${row('x')}${row('y')}</mfenced>`)).toBe('(x;y)');
});

it('separates words, and drops white space of the source and operators that show nothing', () => {
  expect(
    read('\n <mi>r</mi>\n <mo>&InvisibleTimes;</mo>\n <mi>cos</mi><mo>&af;</mo> <mi>θ</mi>\n'),
  ).toBe('r cos θ');
  expect(
    read('<mn>1</mn><mi> </mi><mtext>if</mtext><mfenced open="|" close="|"><mi>x</mi></mfenced>'),
  ).toBe('1 if |x|');
  expect(read('<mn>180</mn><mi>°</mi><mo>=</mo><mi>Δ</mi><mi>θ</mi>')).toBe('180°=Δθ');
});

it('leaves out the notation that a tool keeps beside a formula, and keeps HTML in its words', () => {
  expect(
    read(
      `<semantics>${row('a = b')}<annotation encoding="StarMath 5.0">a = b</annotation></semantics>`,
    ),
  ).toBe('a=b');
  expect(read('<mtext>the <b>first</b> one</mtext><mo>&lt;</mo><mn>2</mn>')).toBe(
    'the first one<2',
  );
});

it('is part of the text around it, and its ids are too', () => {
  const math = `<math id="eq"><msup id="p">${row('x')}${row('2')}</msup></math>`;
  expect(blocksOf(`<p>If ${math} is <dfn>odd</dfn>`)).toEqual([
    {
      kind: 'paragraph',
      text: 'If x^2 is odd',
      anchor: 'eq',
      ids: ['eq', 'p'],
      defines: [{ term: 'odd' }],
    },
  ]);
  expect(blocksOf(`<table><tr><td>${math}<td>b</table>`)).toMatchObject([{ text: 'x^2\tb' }]);
  expect(blocksOf(`<p>2<sup><math>${row('n')}</math></sup>`)).toMatchObject([{ text: '2^n' }]);
  expect(blocksOf(`<div>${math}</div>`)).toMatchObject([{ text: 'x^2', ids: ['eq', 'p'] }]);
});

it('reads the radii of an arc in SVG 2 and the convolution of Filter Effects 1', () => {
  const sub = (name: string, below: string) => `<msub>${row(name)}${row(below)}</msub>`;
  const squared = (base: string) => `<msup>${base}<mn>2</mn></msup>`;
  const prime = (base: string) =>
    `<mfenced open="(" close=")"><msup>${base}<mo>′</mo></msup></mfenced>`;
  const [rx, ry, x1, y1] = [sub('r', 'x'), sub('r', 'y'), sub('x', '1'), sub('y', '1')];
  expect(
    read(
      `<mi>Λ</mi><mo>=</mo><mfrac>${squared(prime(x1))}${squared(rx)}</mfrac><mo>+</mo><mfrac>${squared(prime(y1))}${squared(ry)}</mfrac>`,
    ),
  ).toBe('Λ=(x1′)^2/rx^2+(y1′)^2/ry^2');
  expect(
    read(
      `<mo>±</mo><msqrt><mfrac><mrow>${squared(rx)}<mtext> </mtext>${squared(ry)}<mo>-</mo>${squared(rx)}${squared(prime(y1))}</mrow>${squared(rx)}</mfrac></msqrt>`,
    ),
  ).toBe('±√((rx^2 ry^2-rx^2(y1′)^2)/rx^2)');
  const sum = (index: string, order: string) =>
    `<munderover><mo>∑</mo>${row(`${index} = 0`)}${row(`${order} − 1`)}</munderover>`;
  expect(
    read(
      `<msub><mi>color</mi><mrow><mi>X</mi><mi>,</mi><mi>Y</mi></mrow></msub><mo>=</mo><mfrac><mrow>${sum('i', 'orderY')}${sum('j', 'orderX')}<msub><mi>source</mi>${row('x + j , y + i')}</msub></mrow><mi>divisor</mi></mfrac>`,
    ),
  ).toBe('color_(X,Y)=∑_(i=0)^(orderY−1)∑_(j=0)^(orderX−1) source_(x+j,y+i)/divisor');
});
