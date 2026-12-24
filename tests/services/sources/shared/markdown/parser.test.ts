import type { Token } from 'markdown-it';
import { describe, expect, it } from 'vitest';
import {
  DIRECTIVE,
  readTag,
  tokensOf,
} from '../../../../../src/services/sources/shared/markdown/parser.js';

/** The tag at the start of a text, with its attributes as pairs. */
const tagIn = (source: string, start = 0) => {
  const tag = readTag(source, start);
  return tag && { ...tag, attributes: [...tag.attributes] };
};

const attributesOf = (source: string) => tagIn(source)?.attributes;

describe('readTag', () => {
  it('gives the name, the place, and the kind of a tag', () => {
    expect(tagIn('see <Note> it', 4)).toEqual({
      name: 'Note',
      attributes: [],
      start: 4,
      end: 10,
      isClosing: false,
      isEmpty: false,
    });
    expect(tagIn('</details>')).toMatchObject({ name: 'details', isClosing: true, end: 10 });
    expect(tagIn('<br />')).toMatchObject({ name: 'br', isEmpty: true, isClosing: false });
    expect(tagIn('<protocol-version>')).toMatchObject({ name: 'protocol-version' });
  });

  it('reads attributes in every form', () => {
    expect(
      attributesOf(`<Card title="It's" icon='a "b"' cols={5} open width=20 data-x:y="1">`),
    ).toEqual([
      ['title', "It's"],
      ['icon', 'a "b"'],
      ['cols', '5'],
      ['open', ''],
      ['width', '20'],
      ['data-x:y', '1'],
    ]);
  });

  it('keeps the first of two attributes with one name', () => {
    expect(attributesOf('<Card title="first" href="/x" title="second">')).toEqual([
      ['title', 'first'],
      ['href', '/x'],
    ]);
  });

  it('goes over lines to the first > outside quotes and braces', () => {
    const card = '<Card\n  title="a > b"\n  if={x > {y: 1}.y}\n  icon=\'>\'\n>';
    expect(tagIn(`${card} text >`)).toMatchObject({ name: 'Card', end: card.length });
  });

  it.each([
    ['another < before its end', '<Note a < b>'],
    ['no end', '<Note title="x"'],
    ['a quote that is never closed', '<Note title="x>'],
    ['a brace that is never closed', '<Note title={x>'],
    ['no name', '< Note>'],
    ['a number for a name', '<2 and 3>'],
    ['an address', '<https://example.com>'],
    ['a comment', '<!-- c -->'],
  ])('finds none with %s', (_, source) => {
    expect(readTag(source, 0)).toBeUndefined();
  });

  it('looks at the given place and nowhere else', () => {
    expect(readTag('a <b>', 0)).toBeUndefined();
    expect(readTag('a <b>', 2)?.name).toBe('b');
  });

  it('takes a tag of 4,096 characters and none that is longer', () => {
    const tag = (length: number) => `<Note title="${'x'.repeat(length - 15)}">`;
    expect(tag(4096)).toHaveLength(4096);
    expect(readTag(`${tag(4096)}text`, 0)?.end).toBe(4096);
    expect(readTag(`${tag(4097)}text`, 0)).toBeUndefined();
  });

  it('does not read past the limit it is given', () => {
    expect(readTag('<Note>', 0, 6)?.end).toBe(6);
    expect(readTag('<Note>', 0, 5)).toBeUndefined();
  });
});

/** Every token as its type, with the tag of a component and the text of a line. */
const outline = (text: string, isMdx = true) =>
  tokensOf(text, isMdx).map(({ content, tag, type }: Token) =>
    `${type} ${type.startsWith('component') ? tag : content}`.trim(),
  );

describe('tokensOf', () => {
  it('gives each tag of a component a token, and parses what is between them', () => {
    expect(outline('<Note>\n**a**\n- b\n</Note>')).toEqual([
      'component_open Note',
      'paragraph_open',
      'inline **a**',
      'paragraph_close',
      'bullet_list_open',
      'list_item_open',
      'paragraph_open',
      'inline b',
      'paragraph_close',
      'list_item_close',
      'bullet_list_close',
      'component_close Note',
    ]);
  });

  it('keeps the attributes, the slash of an empty component, and the lines of a tag', () => {
    const [card, close] = tokensOf('<Card\n  title="A"\n  href="/b"\n/>\n</Card>', true);
    expect(card).toMatchObject({
      type: 'component_open',
      tag: 'Card',
      attrs: [
        ['title', 'A'],
        ['href', '/b'],
      ],
      markup: '/',
      map: [0, 4],
    });
    expect(close).toMatchObject({ type: 'component_close', tag: 'Card', markup: '', map: [4, 5] });
  });

  it('makes a paragraph of the text on the line of a tag, up to the next tag', () => {
    expect(outline('<Tab><Info>one</Info> two\nthree\n\nfour')).toEqual([
      'component_open Tab',
      'component_open Info',
      'paragraph_open',
      'inline one',
      'paragraph_close',
      'component_close Info',
      'paragraph_open',
      'inline two\nthree',
      'paragraph_close',
      'paragraph_open',
      'inline four',
      'paragraph_close',
    ]);
  });

  it('leaves a tag in a code span to the text', () => {
    expect(outline('<Note>set `</Note>` last</Note>')).toEqual([
      'component_open Note',
      'paragraph_open',
      'inline set `</Note>` last',
      'paragraph_close',
      'component_close Note',
    ]);
  });

  it('reads the lines of a directive', () => {
    const [open, , , , close] = tokensOf('::: Tip  Mind the gap\ntext\n:::', false);
    expect(open).toMatchObject({
      type: 'component_open',
      tag: DIRECTIVE,
      info: 'tip',
      content: 'Mind the gap',
    });
    expect(close).toMatchObject({ type: 'component_close', tag: DIRECTIVE });
  });

  it('has indented code in Markdown, and none in MDX', () => {
    const text = 'a\n\n    b';
    expect(outline(text, false)).toEqual([
      'paragraph_open',
      'inline a',
      'paragraph_close',
      'code_block b',
    ]);
    expect(outline(text, true)).toEqual([
      'paragraph_open',
      'inline a',
      'paragraph_close',
      'paragraph_open',
      'inline b',
      'paragraph_close',
    ]);
  });
});
