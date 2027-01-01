import { describe, expect, it } from 'vitest';
import type { Block } from '../../../../src/domain/model.js';
import { documentDefinitions } from '../../../../src/domain/statements.js';
import type { AnchorStyle } from '../../../../src/services/sources/shared/markdown/anchors.js';
import {
  linkedBlocks,
  type MarkdownFile,
  markdownBlocks,
  markdownIds,
  readMarkdown,
} from '../../../../src/services/sources/shared/markdown-reader.js';

const URL = 'https://example.org/page';

const page = (text: string, file: Partial<MarkdownFile> = {}): MarkdownFile => ({
  id: 'page',
  isMdx: true,
  url: URL,
  text,
  ...file,
});
const read = (text: string, file?: Partial<MarkdownFile>, style: AnchorStyle = 'mcp-site') =>
  readMarkdown([page(text, file)], style);
/** The sections of a document's main file, which has no id. */
const readMain = (text: string) => readMarkdown([{ isMdx: false, url: URL, text }], 'github');
/** The blocks of a page that has only its title. */
const blocksOf = (text: string, file?: Partial<MarkdownFile>) => {
  const sections = read(`---\ntitle: T\n---\n${text}`, file);
  expect(sections).toHaveLength(1);
  return sections[0]?.blocks ?? [];
};
const kindsOf = (text: string, file?: Partial<MarkdownFile>) =>
  blocksOf(text, file).map(({ kind, label, text: words }) => [kind, label, words]);

const unavailable = { data: { reason: 'source_unavailable', url: URL } };

describe('the text of a file', () => {
  it('may have a mark at its start, and any line ends', () => {
    const text = '\uFEFF---\ntitle: A\n---\n\none\ntwo\n\n```\nx\ny\n```\n';
    const expected = read(text.slice(1));
    expect(expected[0]?.blocks.map((block) => block.text)).toEqual(['one two', 'x\ny']);
    expect(read(text)).toEqual(expected);
    expect(read(text.replaceAll('\n', '\r\n'))).toEqual(expected);
    expect(read(text.replaceAll('\n', '\r'))).toEqual(expected);
  });

  it('has no use for the null character', () => {
    expect(blocksOf('a\0b')).toEqual([{ kind: 'paragraph', text: 'ab' }]);
  });

  it.each([
    ['plain words', 'title: Key: Changes ', 'Key: Changes'],
    ['a JSON string', 'title: "SEP-1: \\"A\\" \\u2013 B"', 'SEP-1: "A" – B'],
    ['single quotes', "title: 'What''s new'", "What's new"],
  ])('reads a title in %s from the front matter, and leaves out the rest', (_, line, title) => {
    const [front, ...rest] = read(`---\nweight: 30\n${line}\n---\ntext`, {});
    expect(rest).toEqual([]);
    expect(front).toMatchObject({ heading: title, blocks: [{ text: 'text' }] });
  });

  it('refuses a title that is cut off', () => {
    expect(() => read('---\ntitle: "SEP-1\n---\ntext')).toThrow(
      expect.objectContaining(unavailable),
    );
  });

  it('is no front matter below the first line', () => {
    expect(read('text\n\n---\n\ntitle: B\n\n---\n\n## A')[0]).toMatchObject({
      heading: 'page',
      blocks: [{ text: 'text' }, { text: 'title: B' }],
    });
  });

  it.each([
    ['nothing', ''],
    ['a title alone', '---\ntitle: A\n---\n'],
    ['a comment alone', '---\ntitle: A\n---\n<!-- soon -->'],
    ['no title and no heading', 'text\n\nmore'],
    ['the message of another site', '<!DOCTYPE html>\n<title>Error</title>\n<h1>Try again</h1>\n'],
  ])('is refused with %s', (_, text) => {
    expect(() => read(text)).toThrow(expect.objectContaining(unavailable));
  });

  it('is refused without a title, unless it is a page with an id and has a heading', () => {
    const text = 'text\n\n## A\n';
    expect(() => readMain(text)).toThrow(expect.objectContaining(unavailable));
    expect(read(text).map(({ heading }) => heading)).toEqual(['page', 'A']);
  });

  it('may be nested so deep that the text is at level 98, and no deeper', () => {
    expect(blocksOf(`${'> '.repeat(97)}deep`)).toEqual([{ kind: 'paragraph', text: 'deep' }]);
    expect(() => read(`${'> '.repeat(98)}deep`)).toThrow(expect.objectContaining(unavailable));
    // Where the parser itself stops.
    expect(() => read(`${'> '.repeat(300)}deep`)).toThrow(expect.objectContaining(unavailable));
  });
});

describe('components', () => {
  it.each([
    ['Note', undefined],
    ['Info', undefined],
    ['Tip', undefined],
    ['Check', undefined],
    ['Warning', 'warning'],
    ['Danger', 'warning'],
  ])('<%s> is a box', (name, label) => {
    expect(kindsOf(`<${name}>\n  Servers **MUST** do it.\n</${name}>\n\nafter`)).toEqual([
      ['note', label, 'Servers MUST do it.'],
      ['paragraph', undefined, 'after'],
    ]);
  });

  it.each([
    ['note', undefined],
    ['info', undefined],
    ['tip', undefined],
    ['important', undefined],
    ['warning', 'warning'],
    ['danger', 'warning'],
    ['caution', 'warning'],
  ])('::: %s is a box', (name, label) => {
    expect(kindsOf(`::: ${name}\ntext\n:::\nafter`, { isMdx: false })).toEqual([
      ['note', label, 'text'],
      ['paragraph', undefined, 'after'],
    ]);
  });

  it('leaves out the title of a directive that only names the box', () => {
    const titled = (title: string) =>
      kindsOf(`::: tip ${title}\ntext\n:::`).map(([, , text]) => text);
    expect(titled('Note')).toEqual(['text']);
    expect(titled('TIP')).toEqual(['text']);
    expect(titled('Note on keys')).toEqual(['Note on keys', 'text']);
  });

  it.each([
    ['NOTE', undefined],
    ['TIP', undefined],
    ['IMPORTANT', undefined],
    ['WARNING', 'warning'],
    ['CAUTION', 'warning'],
  ])('> [!%s] is a box', (name, label) => {
    expect(kindsOf(`> [!${name}]\n> text\n> more\n>\n> - item\n\nafter`)).toEqual([
      ['note', label, 'text more'],
      ['list_item', label, 'item'],
      ['paragraph', undefined, 'after'],
    ]);
  });

  it('may have the text of an alert below an empty line', () => {
    expect(kindsOf('> [!WARNING]\n>\n> text')).toEqual([['note', 'warning', 'text']]);
  });

  it('sees through any other quote', () => {
    expect(kindsOf('> [!NOTE] in a line\n\n> [!OTHER]\n> text\n\n> text\n>\n> [!NOTE]')).toEqual([
      ['paragraph', undefined, '[!NOTE] in a line'],
      ['paragraph', undefined, '[!OTHER] text'],
      ['paragraph', undefined, 'text'],
      ['paragraph', undefined, '[!NOTE]'],
    ]);
  });

  it('reads what is inside as Markdown, with or without empty lines', () => {
    const inside = ['- **a**\n- b', '| c |\n|---|\n| d |', '```js\ne\n```', 'f'];
    const expected = [
      { kind: 'list_item', depth: 1, label: 'warning', text: 'a' },
      { kind: 'list_item', depth: 1, label: 'warning', text: 'b' },
      { kind: 'table', headerRows: 1, label: 'warning', text: 'c\nd' },
      { kind: 'code', language: 'js', text: 'e' },
      { kind: 'note', label: 'warning', text: 'f' },
    ];
    expect(blocksOf(`<Warning>\n\n${inside.join('\n\n')}\n\n</Warning>`)).toEqual(expected);
    expect(blocksOf(`<Warning>\n${inside.join('\n\n')}\n</Warning>`)).toEqual(expected);
  });

  it('ends a paragraph and a list at a tag', () => {
    expect(kindsOf('before\n<Note>\ntext\n</Note>\n- a\n- b\n<Tip>c</Tip>\nafter')).toEqual([
      ['paragraph', undefined, 'before'],
      ['note', undefined, 'text'],
      ['list_item', undefined, 'a'],
      ['list_item', undefined, 'b'],
      ['note', undefined, 'c'],
      ['paragraph', undefined, 'after'],
    ]);
  });

  it('ends a box at a tag after text', () => {
    // 2025-11-25 `index` has its version so.
    expect(kindsOf('<Info>**Protocol Revision**: 2025-11-25</Info>\nafter')).toEqual([
      ['note', undefined, 'Protocol Revision: 2025-11-25'],
      ['paragraph', undefined, 'after'],
    ]);
    expect(kindsOf('<Warning>\ntext</Warning>\n\nafter')).toEqual([
      ['note', 'warning', 'text'],
      ['paragraph', undefined, 'after'],
    ]);
  });

  it('gives a block the box that is nearest around it', () => {
    const text = [
      '<Warning>',
      'a',
      '<Note>',
      'b',
      '</Note>',
      '<Card title="c">',
      'd',
      '<Danger>',
      'e',
      '</Danger>',
      '</Card>',
      'f',
      '</Warning>',
      'g',
    ].join('\n');
    expect(kindsOf(text)).toEqual([
      ['note', 'warning', 'a'],
      ['note', undefined, 'b'],
      // A card is no box, so that the warning goes on in it.
      ['note', 'warning', 'c'],
      ['note', 'warning', 'd'],
      ['note', 'warning', 'e'],
      ['note', 'warning', 'f'],
      ['paragraph', undefined, 'g'],
    ]);
  });

  it('may stand in an item, with a table in a list inside it', () => {
    const text = [
      '1. a',
      '   <Note>',
      '   - b',
      '',
      '     | c | d |',
      '     |---|---|',
      '     | 1 | 2 |',
      '',
      '     1. e',
      '   </Note>',
      '2. f',
    ].join('\n');
    expect(blocksOf(text)).toEqual([
      { kind: 'list_item', depth: 1, marker: '1.', text: 'a' },
      { kind: 'list_item', depth: 2, text: 'b' },
      { kind: 'table', depth: 2, headerRows: 1, text: 'c\td\n1\t2' },
      { kind: 'list_item', depth: 3, marker: '1.', text: 'e' },
      { kind: 'list_item', depth: 1, marker: '2.', text: 'f' },
    ]);
  });

  it('shows the first title of a component, decoded, and nothing else of its tag', () => {
    expect(
      kindsOf(
        '<Tabs>\n<Tab title="R&amp;D  &quot;x&quot;" title="no" icon="i" href="/x">\na\n</Tab>\n</Tabs>',
      ),
    ).toEqual([
      ['paragraph', undefined, 'R&D "x"'],
      ['paragraph', undefined, 'a'],
    ]);
  });

  it('sees through a div and what a click opens', () => {
    expect(
      kindsOf(
        '<div class="x">\n<details>\n<summary>More *here*</summary>\n\ntext\n\n</details>\n</div>',
      ),
    ).toEqual([
      ['paragraph', undefined, 'More here'],
      ['paragraph', undefined, 'text'],
    ]);
  });

  it('loses nothing when a component is never closed', () => {
    const sections = read('a\n\n<Warning>\nb\n\n## C\n\n- d\n\n<Card title="e">\n\n## F\n\ng');
    expect(
      sections.map(({ blocks, heading }) => [heading, ...blocks.map(({ text }) => text)]),
    ).toEqual([
      ['page', 'a', 'b'],
      ['C', 'd', 'e'],
      ['F', 'g'],
    ]);
  });

  it('has no use for the end of what was never opened, or was closed with what it stood in', () => {
    expect(kindsOf('</Note>\na\n<Warning>\n<Card>\nb\n</Warning>\nc\n</Card>\n:::\nd')).toEqual([
      ['paragraph', undefined, 'a'],
      ['note', 'warning', 'b'],
      ['paragraph', undefined, 'c'],
      ['paragraph', undefined, 'd'],
    ]);
  });

  it('ends a quote with everything open in it', () => {
    expect(kindsOf('> <Warning>\n> a\n\nb')).toEqual([
      ['note', 'warning', 'a'],
      ['paragraph', undefined, 'b'],
    ]);
  });

  it('leaves out a badge at the start of a line, and only that when it is never closed', () => {
    expect(
      kindsOf(
        '<Badge color="green">\n  Final\n</Badge>\n\na <Badge>new</Badge>\n\n<Badge>\nDraft\n\nb',
      ),
    ).toEqual([
      ['paragraph', undefined, 'a new'],
      ['paragraph', undefined, 'b'],
    ]);
    // SEP index: one in each row.
    expect(blocksOf('| Status |\n|---|\n| <Badge>Final</Badge> |')).toEqual([
      { kind: 'table', headerRows: 1, text: 'Status\nFinal' },
    ]);
  });

  it('takes a line for text when its tag does not end, or is longer than 4,096 characters', () => {
    const tag = (length: number) => `<Card title="${'x'.repeat(length - 15)}">`;
    expect(kindsOf(`${tag(4096)}\na`)).toEqual([
      ['paragraph', undefined, 'x'.repeat(4081)],
      ['paragraph', undefined, 'a'],
    ]);
    expect(kindsOf(`${tag(4097)}\na`)).toEqual([['paragraph', undefined, `${tag(4097)} a`]]);
    expect(kindsOf('<Note a < b>\ntext')).toEqual([['paragraph', undefined, '<Note a < b> text']]);
  });

  it('keeps imports and expressions as they are written', () => {
    expect(kindsOf('import A from "./a"\n\nexport const b = 1\n\n{1 + 1}')).toEqual([
      ['paragraph', undefined, 'import A from "./a"'],
      ['paragraph', undefined, 'export const b = 1'],
      ['paragraph', undefined, '{1 + 1}'],
    ]);
  });
});

describe('blocks', () => {
  it('has the number of each item, and the depth of what follows in it', () => {
    const text = [
      '5) a',
      '',
      '   second',
      '',
      '   - b',
      '',
      '     deep',
      '',
      '   third',
      '',
      '6) ```js',
      '   code',
      '   ```',
      '7)',
      '9) c',
      '',
      '***',
      '',
      '- d',
    ].join('\n');
    expect(blocksOf(text)).toEqual([
      { kind: 'list_item', depth: 1, marker: '5)', text: 'a' },
      { kind: 'paragraph', depth: 1, text: 'second' },
      { kind: 'list_item', depth: 2, text: 'b' },
      { kind: 'paragraph', depth: 2, text: 'deep' },
      { kind: 'paragraph', depth: 1, text: 'third' },
      { kind: 'code', depth: 1, marker: '6)', language: 'js', text: 'code' },
      // The seventh has no text. The page shows 8 for the next one, whatever is written.
      { kind: 'list_item', depth: 1, marker: '8)', text: 'c' },
      { kind: 'list_item', depth: 1, text: 'd' },
    ]);
  });

  it('starts at 1 again in the next list, and at 0 where the file does', () => {
    expect(blocksOf('1. a\n2. b\n\ntext\n\n1. c\n\n0) d').map(({ marker }) => marker)).toEqual([
      '1.',
      '2.',
      undefined,
      '1.',
      '0)',
    ]);
  });

  it('keeps code exactly, but for its last line end', () => {
    expect(blocksOf('~~~ts {1,3} title="a.ts"\n\ta  b \n# no heading\n<Note>\n\n\n~~~')).toEqual([
      { kind: 'code', language: 'ts', text: '\ta  b \n# no heading\n<Note>\n\n' },
    ]);
    expect(blocksOf('```json,title=A&mediatype=b\n{}\n```')).toEqual([
      { kind: 'code', language: 'json', text: '{}' },
    ]);
  });

  it('reads code to the end of the file when nothing closes it, and no empty code', () => {
    expect(blocksOf('```\n\n```\n\n```\na\n\n## b')).toEqual([{ kind: 'code', text: 'a\n\n## b' }]);
  });

  it('has indented code in Markdown, and none in MDX', () => {
    const text = '<Card>\n    a  b\n</Card>\n\n    c  d';
    expect(blocksOf(text)).toEqual([
      { kind: 'paragraph', text: 'a b' },
      { kind: 'paragraph', text: 'c d' },
    ]);
    expect(blocksOf(text, { isMdx: false })).toEqual([
      { kind: 'code', text: 'a  b' },
      { kind: 'code', text: 'c  d' },
    ]);
  });

  it('keeps cells apart, with neither tabs nor line feeds in them', () => {
    const text = [
      '| a \\| b | `c\td` | e |',
      '|:--|--:|---|',
      '| 1<br>2 | <ul><li>x</li><li>y</li></ul> |',
      '| [f](g) | **h** `i` | j | k |',
    ].join('\n');
    expect(blocksOf(text)).toEqual([
      { kind: 'table', headerRows: 1, text: 'a | b\tc d\te\n1 2\tx y\t\nf\th i\tj' },
    ]);
  });

  it('has no header row when it is empty, and no table when every cell is', () => {
    expect(blocksOf('| | |\n|---|---|\n| a | b |\n| c | d |')).toEqual([
      { kind: 'table', headerRows: 0, text: 'a\tb\nc\td' },
    ]);
    expect(blocksOf('| | |\n|---|---|\n| | |\n\ntext')).toEqual([
      { kind: 'paragraph', text: 'text' },
    ]);
  });

  it('gives the text of HTML, and nothing for a comment, a line, or a picture', () => {
    const text = [
      '<p align="center">',
      '  a &amp; <em>b</em><br>c',
      '</p>',
      '',
      '<!-- d',
      '',
      'e -->',
      '',
      '---',
      '',
      '![f](g.png)',
      '',
      'h',
    ].join('\n');
    expect(blocksOf(text, { isMdx: false })).toEqual([
      { kind: 'paragraph', text: 'a & b\nc' },
      { kind: 'paragraph', text: 'h' },
    ]);
  });

  it('leaves out the definitions of links, and keeps footnotes beside them', () => {
    const text = [
      'See [a][x], [x], and [^1].[^note]',
      '',
      '[x]: https://example.org/x "X"',
      '[^1]: https://example.org/1',
      '[^note]: b',
      '  goes on',
      '',
      '    c',
    ].join('\n');
    expect(blocksOf(text).map((block) => block.text)).toEqual([
      'See a, x, and [^1].[^note]',
      '[^1]: https://example.org/1',
      '[^note]: b goes on',
      'c',
    ]);
  });

  it('gives an anchor that stands alone to what comes next', () => {
    const text = [
      '<a name="one"></a>',
      '',
      '<div id="two">',
      '',
      '<a id="one"></a>first',
      '',
      '</div>',
      '',
      '| a | b |',
      '|---|---|',
      '| <a id="three"></a>c | <span id="four">d</span> |',
      '',
      '<a name="five"></a>',
      '',
      '## <a name="six" />Title',
      '',
      'last',
    ].join('\n');
    const sections = read(text);
    expect(sections.map(({ blocks, ids }) => [ids, ...blocks.map((block) => block.ids)])).toEqual([
      [undefined, ['one', 'two'], ['three', 'four']],
      [['five', 'six'], undefined],
    ]);
  });
});

describe('sections', () => {
  const headings = (text: string, file?: Partial<MarkdownFile>, style?: AnchorStyle) =>
    read(text, file, style).map(({ heading, id, level, number, parent }) => [
      level,
      number,
      heading,
      id,
      parent,
    ]);

  it('has the text before the first heading of a main file in front, and that of a page under its id', () => {
    const text = '---\ntitle: T\n---\na\n\n## B\n\nc';
    expect(readMain(text)).toEqual([
      {
        id: 'front',
        heading: 'T',
        level: 1,
        role: 'front',
        informative: false,
        url: URL,
        blocks: [{ kind: 'paragraph', text: 'a' }],
      },
      {
        id: 'b',
        anchor: 'b',
        heading: 'B',
        level: 1,
        role: 'body',
        informative: false,
        url: `${URL}#b`,
        blocks: [{ kind: 'paragraph', text: 'c' }],
      },
    ]);
    expect(headings(text)).toEqual([
      [1, undefined, 'T', 'page', undefined],
      [2, undefined, 'B', 'page#b', 'page'],
    ]);
  });

  it('takes the first h1 for the title when the front matter has none or the same one', () => {
    expect(headings('# T\n\na')).toEqual([[1, undefined, 'T', 'page', undefined]]);
    expect(headings('---\ntitle: T\n---\n# T\n\na')).toHaveLength(1);
  });

  it('has a section for any other h1', () => {
    expect(headings('---\ntitle: T\n---\n# U\n\na\n\n## V\n\n# W')).toEqual([
      [1, undefined, 'T', 'page', undefined],
      [2, undefined, 'U', 'page#u', 'page'],
      [3, undefined, 'V', 'page#v', 'page#u'],
      [2, undefined, 'W', 'page#w', 'page'],
    ]);
    // It is not the first heading.
    expect(headings('## A\n\n# T')).toEqual([
      [1, undefined, 'page', 'page', undefined],
      [2, undefined, 'A', 'page#a', 'page'],
      [2, undefined, 'T', 'page#t', 'page'],
    ]);
  });

  it('reads underlined headings, and those in a box or a list', () => {
    expect(headings('T\n===\n\nA `b` *c*\n---\n\n<Note>\n### D\n</Note>\n\n- ### E')).toEqual([
      [1, undefined, 'T', 'page', undefined],
      [2, undefined, 'A b c', 'page#a-b-c', 'page'],
      [3, undefined, 'D', 'page#d', 'page#a-b-c'],
      [3, undefined, 'E', 'page#e', 'page#a-b-c'],
    ]);
  });

  it('goes on in the section above at a heading without text', () => {
    const sections = read('## A\n\nb\n\n##\n\nc');
    expect(sections.map(({ blocks }) => blocks.map(({ text }) => text))).toEqual([[], ['b', 'c']]);
  });

  it('gives h5 and h6 the link of the nearest heading that has an anchor', () => {
    const sections = read('## A\n\n#### B\n\n##### C\n\n###### D\n\n##### Q&A');
    expect(sections.slice(2).map(({ anchor, id, url }) => [id, anchor, url])).toEqual([
      ['page#b', 'b', `${URL}#b`],
      ['page#c', undefined, `${URL}#b`],
      ['page#d', undefined, `${URL}#b`],
      ['page#qa', undefined, `${URL}#b`],
    ]);
    expect(read('##### C', {}, 'mcp-site')[1]?.url).toBe(URL);
  });

  it('has the ids of one site and the links of another when its file is opened there', () => {
    const text = '# T\n\n## A & B\n\n## A & B\n\n##### C';
    const sections = read(text, { anchors: 'github' });
    expect(sections.map(({ anchor, id, url }) => [id, anchor, url])).toEqual([
      ['page', 't', `${URL}#t`],
      ['page#a-&-b', 'a--b', `${URL}#a--b`],
      ['page#a-&-b-2', 'a--b-1', `${URL}#a--b-1`],
      ['page#c', 'c', `${URL}#c`],
    ]);
  });

  it('counts headings from h2 on, and starts again below each', () => {
    const text =
      '<div id="enable-section-numbers" />\n\n## A\n### B\n#### C\n### D\n###### E\n## F\n#### G';
    expect(read(text).map(({ heading, number }) => [number, heading])).toEqual([
      [undefined, 'page'],
      ['1', 'A'],
      ['1.1', 'B'],
      ['1.1.1', 'C'],
      ['1.2', 'D'],
      ['1.2.0.0.1', 'E'],
      ['2', 'F'],
      ['2.0.1', 'G'],
    ]);
  });

  it('numbers every page of a document from 1', () => {
    const text = '<div id="enable-section-numbers" />\n\n## A';
    const sections = readMarkdown([page(text), page(text, { id: 'other' })], 'mcp-site');
    expect(sections.map(({ id, number }) => [id, number])).toEqual([
      ['page', undefined],
      ['page#a', '1'],
      ['other', undefined],
      ['other#a', '1'],
    ]);
  });

  it('takes the numbers out of headings that run 1, 2, 3, whatever stands between them', () => {
    expect(
      headings('## Abstract\n## 1. A\n### 1.1 B\n## 2 C\n## More\n## 3. D', {}, 'github'),
    ).toEqual([
      [1, undefined, 'page', 'page', undefined],
      [2, undefined, 'Abstract', 'page#abstract', 'page'],
      [2, '1', 'A', 'page#1-a', 'page'],
      [3, '1.1', 'B', 'page#11-b', 'page#1-a'],
      [2, '2', 'C', 'page#2-c', 'page'],
      [2, undefined, 'More', 'page#more', 'page'],
      [2, '3', 'D', 'page#3-d', 'page'],
    ]);
  });

  it.each([
    ['one of them', '## 1. A\n## B'],
    ['a second one that is no 2', '## 1. A\n## 3. C'],
    ['a first one that is no 1', '## 2. A\n## 3. C'],
    // SEP-2260 has "1. Add Warning Blocks to Feature Documentation" at its third level.
    ['numbers below the second level alone', '## A\n### 1. B\n### 2. C'],
  ])('leaves numbers in the headings with %s', (_, text) => {
    const sections = read(text);
    expect(sections.map(({ number }) => number)).toEqual(sections.map(() => undefined));
    expect(sections.at(-1)?.heading).toBe(text.split('\n').at(-1)?.replace(/^#+ /, ''));
  });

  it('gives every section an id of its own, over all pages', () => {
    const sections = readMarkdown(
      [page('## A~2\n## A'), page('## A\n## a', { id: 'PAGE' })],
      'github',
    );
    expect(sections.map(({ id }) => id)).toEqual([
      'page',
      'page#a2',
      'page#a',
      'PAGE~2',
      'PAGE#a~2',
      'PAGE#a-1',
    ]);
  });
});

describe('markdownIds', () => {
  it('counts the repeats of an id without regard to case, and skips an id that is taken', () => {
    const unique = markdownIds();
    expect(['a', 'A', 'a~3', 'a', 'b', 'a~3'].map(unique)).toEqual([
      'a',
      'A~2',
      'a~3',
      'a~4',
      'b',
      'a~3~2',
    ]);
  });

  it('goes on from what the caller has given out', () => {
    const unique = markdownIds();
    unique('page');
    expect(readMarkdown([page('# T\n\na')], 'github', unique)[0]?.id).toBe('page~2');
  });
});

describe('roles', () => {
  const roles = (text: string, file?: Partial<MarkdownFile>) =>
    read(text, file)
      .slice(1)
      .map(({ role }) => role);

  it.each([
    ['toc', ['Table of Contents', 'Contents']],
    [
      'references',
      [
        'References',
        'Normative References',
        'Informative References',
        'Other References',
        'REFERENCES:',
      ],
    ],
    ['acknowledgements', ['Acknowledgments', 'Acknowledgements', 'acknowledgments.']],
    ['changes', ['Changes', 'Changelog', 'Change Log', 'Revision History']],
    [
      'body',
      [
        'Acknowledgment',
        'Contributors',
        'Contributor',
        'Licensing',
        'Reference Implementation',
        'Protocol changes',
        'Schema Changes',
        'Overview',
      ],
    ],
  ])('has the role %s by the whole heading', (role, titles) => {
    const found = roles(titles.map((title) => `## ${title}`).join('\n\n'));
    expect(titles.map((title, i) => [title, found[i]])).toEqual(
      titles.map((title) => [title, role]),
    );
  });

  // The section is SEP-2567's own proposal, and no such heading is in the list of `src/services/sources/shared/section-roles.ts`: its role is `body`.
  it('is that of a subject for a summary of what a proposal changes', () => {
    expect(roles('## Specification\n\n### Summary of changes')).toEqual(['body', 'body']);
  });

  it('is found below a printed number, and goes on to the sections below', () => {
    expect(roles('## 1. A\n### B\n## 2. References\n### 2.1. Normative\n#### C\n## D')).toEqual([
      'body',
      'body',
      'references',
      'references',
      'references',
      'body',
    ]);
  });

  it('is that of the page for its sections, but for those with one of their own', () => {
    expect(read('a\n\n## B\n\n## References', { role: 'changes' }).map(({ role }) => role)).toEqual(
      ['changes', 'changes', 'references'],
    );
    expect(read('---\ntitle: References\n---\na').map(({ role }) => role)).toEqual(['references']);
  });
});

describe('information only', () => {
  const informative = (text: string) =>
    read(text, {}, 'github').map((section) => [section.heading, section.informative]);

  it.each([
    'This section is non-normative.',
    'This subsection is non-normative, and is meant to provide examples.',
    'This section is *not normative*.',
    'This section is informative.',
  ])('holds for a section that says "%s", and those below it', (words) => {
    expect(informative(`## A\n\none\n\n- two\n\n${words}\n\n### B\n\n#### C\n\n## D\n\nx`)).toEqual(
      [
        ['page', false],
        ['A', true],
        ['B', true],
        ['C', true],
        ['D', false],
      ],
    );
  });

  it('does not hold when a later block says so, or says it of something else', () => {
    expect(
      informative(
        '## A\n\none\n\ntwo\n\nthree\n\nThis section is non-normative.\n\n## B\n\nThis section is about non-normative text.',
      ),
    ).toEqual([
      ['page', false],
      ['A', false],
      ['B', false],
    ]);
  });

  it('holds for a heading that says so', () => {
    // SEP-3415.
    expect(informative('## Appendix A: SDK Guidance (non-normative)\n\na\n\n### B')).toEqual([
      ['page', false],
      ['Appendix A: SDK Guidance (non-normative)', true],
      ['B', true],
    ]);
  });

  it('holds for a document that says so in its first three blocks', () => {
    const words = 'This non-normative document provides an overview.';
    expect(informative(`one\n\n## A\n\ntwo\n\n${words}\n\n## B`)).toEqual([
      ['page', true],
      ['A', true],
      ['B', true],
    ]);
    expect(informative(`one\n\n## A\n\ntwo\n\nthree\n\n${words}\n\n## B`)).toEqual([
      ['page', false],
      ['A', false],
      ['B', false],
    ]);
  });
});

describe('definitions', () => {
  const defined = (text: string, sections = read(text)) =>
    sections.flatMap(({ blocks }) =>
      blocks.flatMap(({ kind, terms, text: words }) =>
        kind === 'definition' ? [[...(terms ?? []), words]] : [],
      ),
    );

  it.each(['Terminology', 'Definitions', 'Glossary', 'definitions:'])(
    'are the items below "%s" that begin with bold words and a colon',
    (heading) => {
      const list = '- **a**: one\n  - **b**: two\n- **c:** three\n- **d** four\n- e: five';
      expect(defined(`## ${heading}\n\n${list}\n\n## F\n\n- **g**: six`)).toEqual([
        ['a', 'a: one'],
        ['c', 'c: three'],
      ]);
    },
  );

  it('are not found below a heading with more words', () => {
    expect(
      defined('## Definitions of Done\n\n- **a**: one\n\n## Schema Definitions\n\n- **b**: two'),
    ).toEqual([]);
  });

  it('are the first blocks of the subsections, unless they are code or a table', () => {
    const text = [
      '## 1. Terminology',
      '### a',
      '- one\n- more',
      '#### Example',
      'text',
      '### b',
      '```\ncode\n```\n\nafter',
      '### c',
      '| x |\n|---|\n| y |',
      '### d',
      '**e**: two',
      '## 2. Others',
      '### f',
      'three',
    ].join('\n\n');
    expect(defined(text)).toEqual([
      ['a', 'one'],
      ['d', 'e: two'],
    ]);
  });

  it('are found on a page with that title, and not in front of a main file', () => {
    const text = '---\ntitle: Glossary\n---\n- **a**: one\n\n## b\n\ntwo';
    expect(defined(text)).toEqual([
      ['a', 'a: one'],
      ['b', 'two'],
    ]);
    expect(defined(text, readMain(text))).toEqual([['b', 'two']]);
  });

  it('inherits a main glossary title through categories without adding an outline level', () => {
    const sections = readMain(
      [
        '# Glossary',
        '- **Link**: front',
        '## Direct',
        'Direct meaning.',
        '### Example',
        'Ignore.',
        '## A',
        '### Application Owner',
        'First.',
        'More.',
        '## Profiles',
        'Category introduction.',
        '### Profiling',
        'Definition.',
        '#### Examples',
        'Example.',
        '## Contents',
        '- [A](#a)',
        '## Code',
        '```\nx\n```',
        '## Table',
        '| x |\n|---|\n| y |',
      ].join('\n\n'),
    );
    const rows = documentDefinitions({
      sections,
      entryId: 'OTEL-GLOSSARY',
      isLatest: true,
      partial: false,
      version: '1',
      stamp: { readAt: '2026-12-25' },
    });
    expect(rows.map(({ term, text, url }) => [term, text, url])).toEqual([
      ['Direct', 'Direct meaning.', `${URL}#direct`],
      ['Application Owner', 'First.', `${URL}#application-owner`],
      ['Profiling', 'Definition.', `${URL}#profiling`],
    ]);
    expect(sections[1]?.parent).toBeUndefined();
    expect(sections[4]).toMatchObject({ level: 2, parent: 'a' });
  });
});

describe('markdownBlocks', () => {
  it('reads a piece of Markdown, with a heading as a paragraph', () => {
    expect(
      markdownBlocks(
        'One *two*.\n\n## Three\n\n1. four\n\n    five\n\nsee <Name>\n\n    code',
        URL,
      ),
    ).toEqual([
      { kind: 'paragraph', text: 'One two.' },
      { kind: 'paragraph', text: 'Three' },
      { kind: 'list_item', depth: 1, marker: '1.', text: 'four' },
      { kind: 'paragraph', depth: 1, text: 'five' },
      { kind: 'paragraph', text: 'see <Name>' },
      { kind: 'code', text: 'code' },
    ] satisfies Block[]);
  });

  it('gives nothing for nothing', () => {
    expect(markdownBlocks(' \n', URL)).toEqual([]);
  });

  it('refuses text that is nested too deeply', () => {
    expect(() => markdownBlocks(`${'> '.repeat(98)}a`, URL)).toThrow(
      expect.objectContaining(unavailable),
    );
  });
});

describe('linkedBlocks', () => {
  it('gives the blocks of a file with their links and the heading above', () => {
    const text = [
      '---\ntitle: T\n---',
      'before [a](b)',
      '## H',
      '- [**c**](d.md) and [e](f.md#g)',
      '### I',
      '| [j](k) | l |\n|---|---|\n| [m](n) | o |',
      '<Card title="p" href="/q" />',
      '```\n[r](s)\n```',
    ].join('\n\n');
    const cells = (rows: { links: unknown; text: string }[][] = []) =>
      rows.map((row) => row.map(({ links, text: words }) => [words, links]));
    const blocks = linkedBlocks({ isMdx: true, url: URL, text });
    expect(blocks.map(({ rows: _, ...block }) => block)).toEqual([
      { kind: 'paragraph', text: 'before a', links: [{ text: 'a', href: 'b' }] },
      {
        kind: 'list_item',
        heading: 'H',
        text: 'c and e',
        links: [
          { text: 'c', href: 'd.md' },
          { text: 'e', href: 'f.md#g' },
        ],
      },
      {
        kind: 'table',
        heading: 'I',
        text: 'j\tl\nm\to',
        links: [
          { text: 'j', href: 'k' },
          { text: 'm', href: 'n' },
        ],
      },
      { kind: 'paragraph', heading: 'I', text: 'p', links: [] },
      { kind: 'code', heading: 'I', text: '[r](s)', links: [] },
    ]);
    expect(cells(blocks[2]?.rows)).toEqual([
      [
        ['j', [{ text: 'j', href: 'k' }]],
        ['l', []],
      ],
      [
        ['m', [{ text: 'm', href: 'n' }]],
        ['o', []],
      ],
    ]);
  });

  it('gives the rows of a table without a header from its first one on', () => {
    const [table] = linkedBlocks({
      isMdx: false,
      url: URL,
      text: '| | |\n|---|---|\n| a | [b](c) |',
    });
    expect(table?.rows?.map((row) => row.map((cell) => cell.text))).toEqual([['a', 'b']]);
  });
});
