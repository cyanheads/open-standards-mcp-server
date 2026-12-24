/**
 * @fileoverview How headings and section elements become sections: nesting, numbers, addresses, what stands before the first heading, and what makes a section information only. The rules are those of `docs/sources/web.md` § Sections.
 * @module tests/services/sources/shared/html-reader.sections
 */

import { describe, expect, it } from 'vitest';
import type { ParsedSection } from '../../../../src/domain/model.js';
import {
  type HeadingMeaning,
  headingSlug,
  type PrintedHeading,
  type Profile,
  readHtml,
} from '../../../../src/services/sources/shared/html-reader.js';

const URL = 'https://www.example.org/spec';

/** Sections by section elements and headings, numbers in the heading's own words, and an `h1` for the title. */
const plain: Profile = {
  element(element) {
    if (element.has('secno')) return { as: 'number' };
    if (element.has('informative')) return { as: 'section', informative: true };
    if (element.has('normative')) return { as: 'section', informative: false };
    if (element.has('head')) return { as: 'block', region: 'head' };
    return element.has('caption') ? { as: 'caption' } : undefined;
  },
  heading({ container, element, heading, level, number }) {
    if (level === 1) return { as: 'title' };
    return {
      as: 'section',
      id: number ?? headingSlug(heading),
      anchor: container?.id ?? element.id,
    };
  },
};

const read = (html: string, using: Partial<Profile> = {}) =>
  readHtml([{ html, url: URL }], { ...plain, ...using });
const sectionsOf = (html: string, using?: Partial<Profile>) => read(html, using).sections;

/** Id, level, parent, and the text of a section's own blocks. */
const nesting = (sections: readonly ParsedSection[]) =>
  sections.map(({ blocks, id, level, parent }) => [
    id,
    level,
    parent,
    blocks.map(({ text }) => text).join(' '),
  ]);

describe('a section', () => {
  it('has its address, its number, and its heading without the number', () => {
    expect(sectionsOf('<h2 id="fields">5.1. Header <b>Fields</b></h2><p id="p1">Text</p>')).toEqual(
      [
        {
          id: '5.1',
          anchor: 'fields',
          ids: ['fields'],
          number: '5.1',
          heading: 'Header Fields',
          level: 1,
          informative: false,
          role: 'body',
          url: `${URL}#fields`,
          blocks: [{ kind: 'paragraph', text: 'Text', anchor: 'p1', ids: ['p1'] }],
        },
      ],
    );
  });

  it('links to the page when it has no fragment', () => {
    const [section] = sectionsOf('<h2>Fields</h2>');
    expect(section).toMatchObject({ id: 'fields', url: URL });
    expect(section).not.toHaveProperty('anchor');
    expect(section).not.toHaveProperty('ids');
    expect(section).not.toHaveProperty('number');
  });

  it('links to the section around it when it has no fragment', () => {
    const html = '<h2 id="a">1. A</h2><h3>1.1. B</h3><h4>1.1.1. C</h4><h2>2. D</h2>';
    expect(sectionsOf(html).map(({ id, url }) => [id, url])).toEqual([
      ['1', `${URL}#a`],
      ['1.1', `${URL}#a`],
      ['1.1.1', `${URL}#a`],
      ['2', URL],
    ]);
  });

  it('leaves an id that the page repeats to its first heading, since a link opens that one', () => {
    const html =
      '<h2 id="a">1. A</h2><h3 id="intro">1.1. Introduction</h3><h2 id="b">2. B</h2><h3 id="intro">2.1. Introduction</h3><h3 id="intro"><a id="own"></a>2.2. Introduction</h3><h3 id="c"><a id="also"></a>2.3. C</h3><h3 id="also">2.4. D</h3>';
    expect(sectionsOf(html).map(({ anchor, id, ids, url }) => [id, anchor, ids, url])).toEqual([
      ['1', 'a', ['a'], `${URL}#a`],
      ['1.1', 'intro', ['intro'], `${URL}#intro`],
      ['2', 'b', ['b'], `${URL}#b`],
      ['2.1', undefined, undefined, `${URL}#b`],
      ['2.2', 'own', ['own'], `${URL}#own`],
      ['2.3', 'c', ['c', 'also'], `${URL}#c`],
      ['2.4', undefined, undefined, `${URL}#b`],
    ]);
  });

  it('has a link that a browser follows, whatever is in the fragment', () => {
    const [section] = sectionsOf('<h2 id="dom-größe (x)&quot;%">Size</h2>');
    expect(section?.anchor).toBe('dom-größe (x)"%');
    const { hash } = new globalThis.URL(section?.url ?? '');
    expect(decodeURIComponent(hash)).toBe('#dom-größe (x)"%');
  });
});

describe('nesting', () => {
  it('follows the levels of headings', () => {
    expect(
      nesting(
        sectionsOf('<h2>1 A</h2>a<h3>1.1 B</h3>b<h4>1.1.1 C</h4>c<h3>1.2 D</h3>d<h2>2 E</h2>e'),
      ),
    ).toEqual([
      ['1', 1, undefined, 'a'],
      ['1.1', 2, '1', 'b'],
      ['1.1.1', 3, '1.1', 'c'],
      ['1.2', 2, '1', 'd'],
      ['2', 1, undefined, 'e'],
    ]);
  });

  it('takes a level that was left out for one step', () => {
    expect(nesting(sectionsOf('<h2>1 A</h2><h5>x</h5>x<h4>y</h4>y<h3>z</h3>z'))).toEqual([
      ['1', 1, undefined, ''],
      ['x', 2, '1', 'x'],
      ['y', 2, '1', 'y'],
      ['z', 2, '1', 'z'],
    ]);
  });

  it('follows section elements, and text after one belongs to the section around it', () => {
    expect(
      nesting(
        sectionsOf(
          '<section><h2>1 A</h2>a<section><h2>1.1 B</h2>b</section>c</section><section><h2>2 D</h2>d</section>',
        ),
      ),
    ).toEqual([
      ['1', 1, undefined, 'a c'],
      ['1.1', 2, '1', 'b'],
      ['2', 1, undefined, 'd'],
    ]);
  });

  it('puts a heading of any level in the section element around it', () => {
    expect(
      nesting(
        sectionsOf(
          '<section><h4>1 A</h4>a<h2>B</h2>b<h3>C</h3>c<h2>D</h2>d</section><h3>2 E</h3>e',
        ),
      ),
    ).toEqual([
      ['1', 1, undefined, 'a'],
      ['b', 2, '1', 'b'],
      ['c', 3, 'b', 'c'],
      ['d', 2, '1', 'd'],
      ['2', 1, undefined, 'e'],
    ]);
  });

  // WAI-ARIA 1.2 § Presentational Roles.
  it('puts a section element after a bare heading under that heading, unless its own is as high', () => {
    expect(
      nesting(
        sectionsOf('<h2>1 A</h2><section><h3>B</h3>b</section>a<section><h2>2 C</h2>c</section>'),
      ),
    ).toEqual([
      ['1', 1, undefined, 'a'],
      ['b', 2, '1', 'b'],
      ['2', 1, undefined, 'c'],
    ]);
  });

  it('looks past a section element that has no heading', () => {
    expect(
      nesting(
        sectionsOf(
          '<section><h2>1 A</h2><section>x<section><h2>1.1 B</h2>b</section></section>y</section>',
        ),
      ),
    ).toEqual([
      ['1', 1, undefined, 'x y'],
      ['1.1', 2, '1', 'b'],
    ]);
  });

  it('takes the level that the publisher knows better', () => {
    const heading = ({ heading: text, number }: PrintedHeading): HeadingMeaning => ({
      as: 'section',
      id: number ?? '',
      heading: text.toUpperCase(),
      level: number?.split('.').length ?? 1,
    });
    const sections = sectionsOf('<h3>1 a</h3><h3>1.1 b</h3><h3>1.1.1 c</h3><h3>2 d</h3>', {
      heading,
    });
    expect(nesting(sections)).toEqual([
      ['1', 1, undefined, ''],
      ['1.1', 2, '1', ''],
      ['1.1.1', 3, '1.1', ''],
      ['2', 1, undefined, ''],
    ]);
    expect(sections.map(({ heading: text }) => text)).toEqual(['A', 'B', 'C', 'D']);
  });

  it('does not go on with a list that the section stands in', () => {
    const sections = sectionsOf(
      '<h2>1 A</h2><ol><li>a<section><h3>B</h3><p>b<ol><li>c</ol></section><p>d</ol>',
    );
    expect(sections.map(({ blocks }) => blocks)).toEqual([
      [
        { kind: 'list_item', text: 'a', marker: '1.', depth: 1 },
        { kind: 'paragraph', text: 'd', depth: 1 },
      ],
      [
        { kind: 'paragraph', text: 'b' },
        { kind: 'list_item', text: 'c', marker: '1.', depth: 1 },
      ],
    ]);
  });
});

describe('the number of a section', () => {
  it.each([
    ['3.1 Terms', '3.1', 'Terms'],
    ['3.1. Terms', '3.1', 'Terms'],
    ['3: Terms', '3', 'Terms'],
    ['Appendix B. Grammar', 'B', 'Grammar'],
    ['APPENDIX B: Grammar', 'B', 'Grammar'],
    ['Annex C Grammar', 'C', 'Grammar'],
    ['Appendix B.3 Grammar', 'B.3', 'Grammar'],
    ['B.3. Grammar', 'B.3', 'Grammar'],
    ['B. Grammar', 'B', 'Grammar'],
    ['Appendix B', 'B', 'Appendix B'],
    ['Guideline 1.4 Distinguishable', '1.4', 'Distinguishable'],
    ['Principle 1: Perceivable', '1', 'Perceivable'],
    ['Success Criterion 1.4.11 Contrast', '1.4.11', 'Contrast'],
  ])('is found in "%s"', (text, number, heading) => {
    expect(sectionsOf(`<h2>${text}</h2>`)[0]).toMatchObject({ id: number, number, heading });
  });

  it.each(['A Table of Timer Values', 'Terms', 'HTTP/1.1', '3xx Codes', 'Appendix', 'B2 Grammar'])(
    'is not made up for "%s"',
    (text) => {
      const [section] = sectionsOf(`<h2>${text}</h2>`);
      expect(section).toMatchObject({ heading: text });
      expect(section).not.toHaveProperty('number');
    },
  );

  it.each([
    ['3.1.', '3.1'],
    ['§ 3.1', '3.1'],
    ['Appendix B.', 'B'],
    ['Annex B:', 'B'],
    ['Success Criterion 1.4.11', '1.4.11'],
    ['Guideline 1.4', '1.4'],
    ['Annex B (normative)', 'B'],
    ['A.2.1 ', 'A.2.1'],
  ])('is read from its own element, "%s"', (printed, number) => {
    const html = `<h2><span class="secno">${printed}</span> 404 <i>Not</i> Found</h2>`;
    expect(sectionsOf(html)[0]).toMatchObject({ number, heading: '404 Not Found' });
  });

  it('is read where it stands behind the words', () => {
    expect(sectionsOf('<h2>Terms <b class="secno">3.1</b></h2>')[0]).toMatchObject({
      number: '3.1',
      heading: 'Terms',
    });
  });

  // RFC 9110 § 15.5.5.
  it('is missing where a publisher marks its numbers and this heading has no mark', () => {
    const [section] = sectionsOf('<h2>404 Not Found</h2>', { numbersAreMarked: true });
    expect(section).toMatchObject({ id: '404-not-found', heading: '404 Not Found' });
    expect(section).not.toHaveProperty('number');
  });

  it('does not take the place of a heading that has no words', () => {
    expect(sectionsOf('<h2><b class="secno">3.1</b></h2>')[0]).toMatchObject({
      number: '3.1',
      heading: '3.1',
    });
  });
});

describe('the id of a section', () => {
  it('is unique', () => {
    expect(
      sectionsOf(
        '<h2>Example</h2><h2>Example</h2><h2>Front</h2><h2>example</h2><h2>3 a</h2><h2>3 b</h2>',
      ).map(({ heading, id }) => [id, heading]),
    ).toEqual([
      ['example', 'Example'],
      ['example~2', 'Example'],
      ['front~2', 'Front'],
      ['example~3', 'example'],
      ['3', 'a'],
      ['3~2', 'b'],
    ]);
  });

  it.each([
    ['Status of This Memo', 'status-of-this-memo'],
    ["The Author's – and the Editors’ – Words!", 'the-authors-and-the-editors-words'],
    ['Größe in 日本', 'größe-in-日本'],
    ['«»', 'section'],
  ])('is made from the words "%s"', (heading, id) => {
    expect(sectionsOf(`<h2>${heading}</h2>`)[0]?.id).toBe(id);
  });

  it('is what the sections in it name as their parent, a repeated one too', () => {
    expect(
      sectionsOf('<h2>A</h2><h3>x</h3><h2>A</h2><h3>x</h3>').map(({ id, parent }) => [id, parent]),
    ).toEqual([
      ['a', undefined],
      ['x', 'a'],
      ['a~2', undefined],
      ['x~2', 'a~2'],
    ]);
  });
});

describe('the fragments of a heading', () => {
  it('are those of its section element, of anchors before it, and of what is in it', () => {
    expect(
      sectionsOf(
        '<p>x</p><section id=a><a name=b></a><div id=c><h2 id=d><a id=e href="#d">1</a> <dfn id=f>T</dfn><i id=a></i></h2></div>y</section>',
      ).map(({ anchor, ids }) => [anchor, ids]),
    ).toEqual([
      [undefined, undefined],
      ['a', ['a', 'b', 'c', 'd', 'e', 'f']],
    ]);
  });

  it('go on to the next heading when this one has no words', () => {
    expect(sectionsOf('<h2 id=a>\n<b id=b></b></h2><h2 id=c>T</h2>').map(({ ids }) => ids)).toEqual(
      [['a', 'b', 'c']],
    );
  });
});

describe('what stands before the first heading', () => {
  it('is one section with the title for its heading', () => {
    const { sections, title } = read(
      '<title>Page</title><p>a</p><h1>The  <i>Title</i></h1><p>b</p><section><p>c</p></section><h2>1 A</h2>d',
    );
    expect(title).toBe('The Title');
    expect(sections[0]).toEqual({
      id: 'front',
      heading: 'The Title',
      level: 1,
      informative: false,
      role: 'front',
      url: URL,
      blocks: ['a', 'b', 'c'].map((text) => ({ kind: 'paragraph', text })),
    });
    expect(nesting(sections)).toEqual([
      ['front', 1, undefined, 'a b c'],
      ['1', 1, undefined, 'd'],
    ]);
  });

  it('is headed by the title of the page when nothing else names the document', () => {
    const document = read('<title> A &amp;\n B </title><title>C</title>x<h2>1 A</h2>');
    expect(document.pageTitle).toBe('A & B');
    expect(document).not.toHaveProperty('title');
    expect(document.sections[0]?.heading).toBe('A & B');
    expect(read('x<h2>1 A</h2>').sections[0]?.heading).toBe('');
  });

  it('keeps a second title as text, and a repeated one once', () => {
    const { sections, title } = read('<h1>A</h1><h1 id=x>A</h1><h1 id=y>Part B</h1><h2>1 C</h2>');
    expect(title).toBe('A');
    expect(sections[0]?.blocks).toEqual([
      { kind: 'paragraph', text: 'Part B', anchor: 'x', ids: ['x', 'y'] },
    ]);
  });

  it('is not made up when there is nothing', () => {
    expect(sectionsOf('<h1>A</h1>\n<h2>1 B</h2>').map(({ id }) => id)).toEqual(['1']);
  });
});

describe('a heading that opens no section', () => {
  it('is a paragraph, or leaves its fragments to what follows', () => {
    const heading = (printed: PrintedHeading): HeadingMeaning => {
      if (printed.text === 'as text') return { as: 'paragraph' };
      return printed.text === 'left out' ? { as: 'skip' } : plain.heading(printed);
    };
    const [section] = sectionsOf(
      '<h2>1 A</h2><h3 id=a>as text</h3><h3 id=b>left out</h3><p>x</p>',
      { heading },
    );
    expect(section?.blocks).toEqual([
      { kind: 'paragraph', text: 'as text', anchor: 'a', ids: ['a'] },
      { kind: 'paragraph', text: 'x', anchor: 'b', ids: ['b'] },
    ]);
  });
});

describe('what a profile is told of a heading', () => {
  it('is all that was printed, and where', () => {
    const told: Omit<PrintedHeading, 'container' | 'element'>[] = [];
    const heading = (printed: PrintedHeading): HeadingMeaning => {
      const { container, element, ids, ...rest } = printed;
      told.push({
        ...rest,
        ids: [...ids],
        text: `${container?.id ?? 'none'} ${element.id}: ${printed.text}`,
      });
      return plain.heading(printed);
    };
    sectionsOf(
      '<h1 id=t>Title</h1><p>x</p><div class="head"><section id=s><h2 id=a><b class="secno">1.</b> A</h2><h3 id=b>B</h3></section></div>',
      { heading },
    );
    expect(told).toEqual([
      { heading: 'Title', ids: ['t'], level: 1, repeated: false, text: 'none t: Title' },
      {
        documentTitle: 'Title',
        heading: 'A',
        ids: ['s', 'a'],
        level: 2,
        number: '1',
        region: 'head',
        repeated: false,
        text: 's a: 1. A',
      },
      {
        documentTitle: 'Title',
        heading: 'B',
        ids: ['b'],
        level: 3,
        region: 'head',
        repeated: true,
        text: 'none b: B',
      },
    ]);
  });
});

describe('what is printed above a heading in its section element', () => {
  it('is the first of its text, and the fragments stay with the heading', () => {
    const [section] = sectionsOf(
      '<section id=a><p id=b class="caption">Level <br>A</p><h2 id=c>1 X</h2><p>x</p></section>',
    );
    expect(section?.ids).toEqual(['a', 'c']);
    expect(section?.blocks).toEqual([
      { kind: 'paragraph', text: 'Level A', anchor: 'b', ids: ['b'] },
      { kind: 'paragraph', text: 'x' },
    ]);
  });

  const texts = (html: string) =>
    sectionsOf(html).map(({ id, blocks }) => [id, ...blocks.map(({ text }) => text)]);

  it('stays in its place when text comes before a heading, or no heading at all', () => {
    const above = '<p class="caption">Level A</p>';
    expect(texts(`<h2>1 X</h2><section>${above}<p>x</p></section><p>y</p>`)).toEqual([
      ['1', 'Level A', 'x', 'y'],
    ]);
    expect(texts(`<h2>1 X</h2><section>${above}</section><p>y</p>`)).toEqual([
      ['1', 'Level A', 'y'],
    ]);
    expect(texts(`<h2>1 X</h2><section>${above}<p>x</p><h3>1.1 Y</h3><p>y</p></section>`)).toEqual([
      ['1', 'Level A', 'x'],
      ['1.1', 'y'],
    ]);
  });

  it('belongs to the section around when a section element inside has the first heading', () => {
    expect(
      texts(
        '<h2>1 X</h2><section><p class="caption">a</p><section><p class="caption">b</p><h3>1.1 Y</h3><p>y</p></section></section>',
      ),
    ).toEqual([
      ['1', 'a'],
      ['1.1', 'b', 'y'],
    ]);
  });
});

describe('a heading in a box', () => {
  const boxed: Partial<Profile> = {
    element(element) {
      if (element.has('note')) return { as: 'block', note: true, informative: true };
      if (element.has('example')) return { as: 'block', label: 'example', informative: true };
      return element.has('informative') ? { as: 'block', informative: true } : undefined;
    },
  };
  const outline = (html: string) =>
    sectionsOf(html, boxed).map(({ id, blocks }) => [
      id,
      ...blocks.map(({ kind, text }) => `${kind} ${text}`),
    ]);

  // WAI-ARIA 1.2 § presentation, and the examples of the Verifiable Credentials Data Model 2.0.
  it.each([
    ['note', 'note'],
    ['example', 'paragraph'],
  ])('is a line of the %s, and what follows the box stays in its section', (box, kind) => {
    const [section, ...others] = sectionsOf(
      `<h2>1 X</h2><div class="${box}"><h3 id=n>2 N</h3><p>n</p></div><p>x</p>`,
      boxed,
    );
    expect(others).toEqual([]);
    const label = box === 'example' ? { label: 'example' } : {};
    expect(section?.blocks).toEqual([
      { kind, text: '2 N', anchor: 'n', ids: ['n'], informative: true, ...label },
      { kind, text: 'n', informative: true, ...label },
      { kind: 'paragraph', text: 'x' },
    ]);
  });

  it('is the first line of an item of a list in it', () => {
    expect(outline('<h2>1 X</h2><div class="note"><ul><li><h3>N</h3>n</ul></div>')).toEqual([
      ['1', 'list_item N', 'note n'],
    ]);
  });

  it('opens a section when it is in a section element of its own', () => {
    expect(
      outline(
        '<h2>1 X</h2><div class="note"><section><h3>1.1 N</h3><p>n</p></section></div><p>x</p>',
      ),
    ).toEqual([
      ['1', 'paragraph x'],
      ['1.1', 'note n'],
    ]);
  });

  // PROV-O marks whole sections so: `<div class="informative section">`.
  it('opens a section when the box only says that its text is informative', () => {
    expect(outline('<h2>1 X</h2><div class="informative"><h3>1.1 N</h3><p>n</p></div>')).toEqual([
      ['1'],
      ['1.1', 'paragraph n'],
    ]);
  });
});

describe('informative', () => {
  const marks = (html: string) => sectionsOf(html).map(({ id, informative }) => [id, informative]);

  it('is a chapter whose first section says so, as in MQTT 3.1.1', () => {
    const chapter = (opening: string, sentence: string) =>
      marks(
        `<h2>5 Security</h2>${opening}<h3>5.1 Introduction</h3><p>${sentence}<h3>5.2 Solutions</h3><p>s</p><h2>6 Network</h2>`,
      ).map(([, informative]) => informative);
    const stated = 'This Chapter is provided for guidance only and is Non Normative.';
    expect(chapter('', stated)).toEqual([true, true, true, false]);
    // It has text of its own, or the sentence is about the section.
    expect(chapter('<p>Text.', stated)).toEqual([false, true, false, false]);
    expect(chapter('', 'This section is non-normative.')).toEqual([false, true, false, false]);
    // A later section speaks for itself alone.
    expect(
      marks('<h2>5 A</h2><h3>5.1 B</h3><p>b<h3>5.2 C</h3><p>This chapter is informative.').map(
        ([, informative]) => informative,
      ),
    ).toEqual([false, false, true]);
  });

  it('is what the section element says, for the sections in it too, until one says otherwise', () => {
    expect(
      marks(
        '<section class="informative"><h2>1 A</h2><section><h2>1.1 A</h2><section class="normative"><h2>1.1.1 A</h2><section><h2>1.1.1.1 A</h2></section></section></section></section><section><h2>2 A</h2></section>',
      ),
    ).toEqual([
      ['1', true],
      ['1.1', true],
      ['1.1.1', false],
      ['1.1.1.1', false],
      ['2', false],
    ]);
  });

  it('is what the section element says, before what its heading does', () => {
    expect(
      marks(
        '<section class="informative"><h2>1 A (Normative)</h2></section><h2>2 B (Normative)</h2>',
      ),
    ).toEqual([
      ['1', true],
      ['2', false],
    ]);
  });

  it('is what the heading says', () => {
    expect(
      marks('<h2>1 A (Non-Normative)</h2><h3>1.1 B</h3><h3>1.2 C (Normative)</h3><h2>2 D</h2>'),
    ).toEqual([
      ['1', true],
      ['1.1', true],
      ['1.2', false],
      ['2', false],
    ]);
  });

  it('is what one of the first three paragraphs says', () => {
    const says = '<p><em>This section is non-normative.</em>';
    const filler = '<p>a';
    expect(
      marks(
        `<h2>1 A</h2>${says}<h3>1.1 A</h3><h2>2 A</h2>${filler}${filler}${says}<h2>3 A</h2>${filler}${filler}${filler}${says}<h2>4 A</h2><div>a</div><h2>5 A</h2><ul><li>This section is non-normative.</ul>`,
      ),
    ).toEqual([
      ['1', true],
      ['1.1', true],
      ['2', true],
      ['3', false],
      ['4', false],
      ['5', false],
    ]);
  });

  // DID Core § 1.4, under an introduction that is not normative, and XML Schema 1.1 § G.1.14, a list of changes.
  it('does not pass to the section on conformance, unless it only tells what changed', () => {
    const under = (heading: string) =>
      marks(
        `<section class="informative"><h2>1 ${heading}</h2><h3>1.1 Conformance</h3><h4>1.1.1 A</h4><h3>1.2 Conformance checks</h3></section>`,
      );
    expect(under('Introduction')).toEqual([
      ['1', true],
      ['1.1', false],
      ['1.1.1', false],
      ['1.2', true],
    ]);
    expect(under('Changes')).toEqual([
      ['1', true],
      ['1.1', true],
      ['1.1.1', true],
      ['1.2', true],
    ]);
    expect(marks('<h2>1 A</h2><h3>1.1 Conformance (Informative)</h3>')).toEqual([
      ['1', false],
      ['1.1', true],
    ]);
  });

  it('ends where a section says that it is normative', () => {
    expect(
      marks(
        '<section class="informative"><h2>1 A</h2><section><h2>1.1 A</h2><p>This section is normative.</section></section>',
      ),
    ).toEqual([
      ['1', true],
      ['1.1', false],
    ]);
  });
});

describe('the role of a section', () => {
  const roles = (html: string, using?: Partial<Profile>) =>
    sectionsOf(html, using).map(({ heading, role }) => [heading, role]);

  it('is that of text for a numbered one inside text that is about what it names', () => {
    // IndexedDB § 2.6.
    expect(roles('<h2>2 Constructs</h2><h3>2.6 Index</h3><h2>Index</h2>')).toEqual([
      ['Constructs', 'body'],
      ['Index', 'body'],
      ['Index', 'back-index'],
    ]);
  });

  it('passes to the sections in it, unless they have their own', () => {
    expect(
      roles(
        '<h2>9 References</h2><h3>9.1 Web pages</h3><h3>9.2 Acknowledgements</h3><h4>9.2.1 People</h4><h2>10 End</h2>',
      ),
    ).toEqual([
      ['References', 'references'],
      ['Web pages', 'references'],
      ['Acknowledgements', 'acknowledgements'],
      ['People', 'acknowledgements'],
      ['End', 'body'],
    ]);
  });

  // WebGPU § 26 is a heading over its appendices, and elsewhere "Appendices" is a list of them.
  it('does not pass on from a table of contents', () => {
    expect(roles('<h2>Appendices</h2><h3>A. Limits</h3>')).toEqual([
      ['Appendices', 'toc'],
      ['Limits', 'body'],
    ]);
  });

  it('is the one the profile gives, before the one of its words', () => {
    const heading = (printed: PrintedHeading): HeadingMeaning => ({
      as: 'section',
      id: printed.heading,
      role: 'boilerplate',
    });
    expect(roles('<h2>References</h2>', { heading })).toEqual([['References', 'boilerplate']]);
  });
});

describe('a document of several pages', () => {
  const pages = (...html: string[]) =>
    html.map((each, i) => ({ html: each, url: `${URL}/${i + 1}.html` }));

  it('has one front, whose repeated lines it holds once, and links to each page', () => {
    const { complete, sections } = readHtml(
      pages(
        '<html><p>Site</p><p>x</p><p>x</p><h2 id=a>1 A</h2>a</html>',
        '<html><p>Site</p><p>x</p><p>only here</p><h2 id=a>2 B</h2>b<h3>2.1 C</h3></html>',
      ),
      plain,
    );
    expect(complete).toBe(true);
    expect(sections.map(({ id, level, url }) => [id, level, url])).toEqual([
      ['front', 1, `${URL}/1.html`],
      ['1', 1, `${URL}/1.html#a`],
      ['2', 1, `${URL}/2.html#a`],
      ['2.1', 2, `${URL}/2.html#a`],
    ]);
    expect(sections[0]?.blocks.map(({ text }) => text)).toEqual(['Site', 'x', 'x', 'only here']);
  });

  it('has no link from one page to a section that begins on another', () => {
    const { sections } = readHtml(
      pages('<html><h2 id=a>1 A</h2></html>', '<html><h3>1.1 B</h3><h2 id=a>2 C</h2></html>'),
      plain,
    );
    expect(sections.map(({ id, parent, url }) => [id, parent, url])).toEqual([
      ['1', undefined, `${URL}/1.html#a`],
      ['1.1', '1', `${URL}/2.html`],
      ['2', undefined, `${URL}/2.html#a`],
    ]);
  });

  it('is complete when every page is', () => {
    const whole = '<html><h2>1 A</h2></html>';
    const cut = '<html><h2>1 A</h2>';
    const complete = (...html: string[]) => readHtml(pages(...html), plain).complete;
    expect([
      complete(whole, whole),
      complete(cut, whole),
      complete(whole, cut),
      complete(whole),
      complete(cut),
    ]).toEqual([true, false, false, true, false]);
  });
});

describe('a page that is not the document', () => {
  it.each([
    ['nothing', ''],
    ['text without a heading', '<html><body><p>404 - Not found</p></body></html>'],
    ['a title and no section', '<html><h1>404 Not Found</h1><hr>nginx</html>'],
    ['a heading without words', '<html><h2> </h2>x</html>'],
  ])('fails for %s', (_, html) => {
    expect(() => read(html)).toThrow(
      expect.objectContaining({
        data: expect.objectContaining({ reason: 'source_unavailable', url: URL }),
      }),
    );
  });
});
