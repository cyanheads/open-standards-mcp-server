import { describe, expect, it } from 'vitest';
import {
  decodeReferences,
  htmlText,
  inlineText,
  leadingTerm,
  type TextOptions,
} from '../../../../../src/services/sources/shared/markdown/inline-text.js';
import { tokensOf } from '../../../../../src/services/sources/shared/markdown/parser.js';

const MDX: TextOptions = { isMdx: true };
const MD: TextOptions = { isMdx: false };

/** The first line of text in a piece of Markdown. */
const lineOf = (markdown: string, { isMdx }: TextOptions = MDX) => {
  const token = tokensOf(markdown, isMdx).find(({ type }) => type === 'inline');
  if (!token) throw new Error('The piece has no line of text.');
  return token;
};
const read = (markdown: string, options = MDX) => inlineText(lineOf(markdown, options), options);
const textOf = (markdown: string, options = MDX) => read(markdown, options).text;

describe('inlineText', () => {
  it('reads stability badges without turning other images into prose', () => {
    expect(
      textOf(
        '**Status:** ![Deprecated](https://img.shields.io/badge/-deprecated-red)<br>Moved.',
        MD,
      ),
    ).toBe('Status: Deprecated\nMoved.');
    expect(
      textOf('![Release Candidate](https://img.shields.io/badge/-rc-orange)', {
        ...MD,
        isCell: true,
      }),
    ).toBe('Release Candidate');
    expect(textOf('![Stable](https://example.com/badge/-stable-green)', MD)).toBe('');
    expect(textOf('![Stable](https://img.shields.io.example.org/badge/-stable-green)', MD)).toBe(
      '',
    );
    expect(textOf('![Stable](https://img.shields.io/logo/stable)', MD)).toBe('');
  });
  it('drops the marks of emphasis, and code, without parting a word', () => {
    expect(textOf('**Servers** _MUST_ not re*do* `a  b` or ***c***')).toBe(
      'Servers MUST not redo a  b or c',
    );
  });

  it('decodes escapes and character references', () => {
    // SEP-1730 and MCP `server/tools`.
    expect(textOf('supports \\<date\\> &amp; more&mdash;the \\*rest\\* &#x2713;')).toBe(
      'supports <date> & more—the *rest* ✓',
    );
  });

  it('leaves a reference in code as it is written', () => {
    expect(textOf('write `&lt;` for &lt;')).toBe('write &lt; for <');
  });

  it('makes one space of a soft break and of a run of white space', () => {
    expect(textOf('one\ntwo   three\t\u00A0 four')).toBe('one two three four');
  });

  it.each([
    ['two spaces at the end of a line', 'one  \ntwo'],
    ['a backslash there', 'one\\\ntwo'],
    ['a <br>', 'one <br> two'],
    ['a <br/> inside a mark', '**one<br/>two**'],
  ])('breaks the line at %s, and not in a cell', (_, markdown) => {
    expect(textOf(markdown)).toBe('one\ntwo');
    expect(textOf(markdown, { ...MDX, isCell: true })).toBe('one two');
  });

  it('has no break at the start or the end', () => {
    expect(textOf('<br>one<br>')).toBe('one');
  });

  it('keeps a line feed and a tab out of the code in a cell', () => {
    expect(textOf('a `b\tc` d', { ...MD, isCell: true })).toBe('a b c d');
    expect(textOf('a `b\tc` d', MD)).toBe('a b\tc d');
  });

  it('gives the text of a link, and an address that is written out', () => {
    expect(
      textOf('See [the **core** spec](/specification "Spec") at <https://example.org/a>.'),
    ).toBe('See the core spec at https://example.org/a.');
  });

  it('lists the links, with their marks and pictures dropped', () => {
    const { links, text } = read(
      '[one *two*](a.md), [three][ref], [![alt](b.png)](c.md), [d](</e f>)\n\n[ref]: https://example.org/r',
    );
    expect(links).toEqual([
      { text: 'one two', href: 'a.md' },
      { text: 'three', href: 'https://example.org/r' },
      { text: '', href: 'c.md' },
      { text: 'd', href: '/e%20f' },
    ]);
    expect(text).toBe('one two, three, , d');
  });

  it('leaves pictures out, with the words that stand for them', () => {
    expect(textOf('before ![build diagram](img/build-diagram.png) after')).toBe('before after');
  });

  // SEP-1577 § Protocol changes.
  it('keeps the tildes of struck text', () => {
    expect(textOf('- ~~MUST throw an error when `context` is missing~~ now')).toBe(
      '~~MUST throw an error when context is missing~~ now',
    );
  });

  describe('raised text', () => {
    it.each([
      // `basic/transports/streamable-http`.
      ['(−2<sup>53</sup>+1 to 2<sup>53</sup>−1)', '(−2^53+1 to 2^53−1)'],
      ['10<sup>-3</sup> s', '10^(-3) s'],
      ['**x**<sup>n</sup>', 'x^n'],
      ['`2`<sup>8</sup>', '2^8'],
      // OCI Distribution.
      ['`/v2/` <sup>[end-3](#endpoints)</sup> (for manifests)', '/v2/ end-3 (for manifests)'],
      ['the 1<sup>st</sup> one', 'the 1st one'],
      ['table T22<sup>see note</sup>', 'table T22see note'],
      ['10 <sup>3</sup>', '10 3'],
      ['a<sup></sup>b', 'ab'],
      ['a<sup/>2', 'a2'],
      ['2<sup>1<sup>0</sup></sup> x', '2^10 x'],
    ])('makes %j into %j', (markdown, text) => {
      expect(textOf(markdown)).toBe(text);
    });

    it('is none when it is never closed', () => {
      expect(textOf('10<sup>3 and the rest')).toBe('103 and the rest');
    });
  });

  it('gives the ids of the tags in a line', () => {
    const { ids, text } = read(
      '<a name="old" />Title <span id="new">x</span> <b name="no">y</b><a id="">z</a>',
    );
    expect(ids).toEqual(['old', 'new']);
    expect(text).toBe('Title x yz');
  });

  it('drops comments', () => {
    expect(textOf('one <!-- **MUST** not show --> two')).toBe('one two');
  });

  it('parts words at the tag of a block and not at a tag within a line', () => {
    expect(textOf('a<b>b</b>c<div>d</div>e <ul><li>f</li><li>g</li></ul>')).toBe('abc d e f g');
  });

  it('keeps a tag that is no element as text', () => {
    // 2025-11-25 `basic/transports` has this one in a code span.
    const text = 'the <protocol-version> header, a <reference attr="x"> and </reference>';
    expect(textOf(text)).toBe(text);
  });

  it('drops the tags of a component in MDX, and keeps them in Markdown', () => {
    const markdown = 'the <Badge color="green">Final</Badge> text';
    expect(textOf(markdown, MDX)).toBe('the Final text');
    expect(textOf(markdown, MD)).toBe(markdown);
  });

  it('names what is closed in a line', () => {
    expect(read('text</Note> and <Tip>more</Tip>').closes).toEqual(['Note', 'Tip']);
  });

  it('gives nothing for no token', () => {
    expect(inlineText(undefined, MD)).toEqual({ text: '', ids: [], links: [], closes: [] });
  });
});

describe('htmlText', () => {
  it('gives the text and the ids of a block of HTML', () => {
    expect(
      htmlText(
        '<p align="center" id="top">\n  A &lt;b&gt; <em>c</em>d<!-- no\n<p>e -->\n</p>\n<table><tr><td>f</td><td>g</td></tr></table>',
        MD,
      ),
    ).toEqual({ text: 'A <b> cd f g', ids: ['top'] });
  });

  it('shows nothing of a comment that is never closed', () => {
    expect(htmlText('a <!-- b', MD).text).toBe('a');
  });

  it('keeps a < that starts no tag', () => {
    expect(htmlText('<p>1 < 2 and 3 <= 4 <</p>', MD).text).toBe('1 < 2 and 3 <= 4 <');
  });
});

describe('decodeReferences', () => {
  it.each([
    ['R&amp;D &quot;x&quot;', 'R&D "x"'],
    ['&amp;lt;', '&lt;'],
    ['&#8212;&#x2014;', '——'],
    ['a < b & c <d>', 'a < b & c <d>'],
    ['plain', 'plain'],
  ])('makes %j into %j', (written, text) => {
    expect(decodeReferences(written)).toBe(text);
  });
});

describe('leadingTerm', () => {
  const termOf = (markdown: string) => leadingTerm(lineOf(markdown), MDX);

  it.each([
    ['**Modern**: protocol versions', 'Modern'],
    ['**Image Index:** a manifest', 'Image Index'],
    ['**`mounts`**: a list', 'mounts'],
    ['**Blob** : the binary form', 'Blob'],
    ['**[Tag](#tag)**: a pointer', 'Tag'],
  ])('is found in %j', (markdown, term) => {
    expect(termOf(markdown)).toBe(term);
  });

  it.each([
    ['no colon', '**Servers** MUST do it'],
    ['a colon further on', '**Servers** MUST: do it'],
    ['words before it', 'The **Blob**: the binary form'],
    ['no bold words', 'Blob: the binary form'],
    ['italics', '*Blob*: the binary form'],
    ['nothing but a colon', '**:** the binary form'],
  ])('is not there with %s', (_, markdown) => {
    expect(termOf(markdown)).toBeUndefined();
  });
});
