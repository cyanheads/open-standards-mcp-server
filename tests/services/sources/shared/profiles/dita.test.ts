/**
 * @fileoverview The markup of the DITA Open Toolkit, in topics and pages of contents of DITA 1.1, 1.2, and 1.3: which headings open a section, how it is addressed, and what is left out.
 * @module tests/services/sources/shared/profiles/dita
 */

import { describe, expect, it } from 'vitest';
import type { ParsedSection } from '../../../../../src/domain/model.js';
import { readHtml } from '../../../../../src/services/sources/shared/html-reader.js';
import { dita } from '../../../../../src/services/sources/shared/profiles/dita.js';
import { fixtureText } from '../../../../helpers/fixtures.js';
import { replaced } from '../../../../helpers/nist-site.js';
import { documentWords, pageWords } from '../../../../helpers/page-words.js';
import { brief } from '../../../../helpers/pdf-pages.js';

const URL = 'https://docs.oasis-open.org/dita/topic.html';
const page = (name: string) => fixtureText(`oasis/dita/${name}.html`);
const read = (html: string) => readHtml([{ html, url: URL }], dita);

/** The address, the number, the heading, the level, the section around it, and the link of each section. */
const heads = (sections: readonly ParsedSection[]) =>
  sections.map(({ heading, id, level, number, parent, url }) => [
    id,
    number,
    heading,
    level,
    parent,
    url.replace(URL, ''),
  ]);

describe('a topic', () => {
  it('is addressed by its number, and its parts by their ids', () => {
    expect(heads(read(page('1.3-part1/langRef/base/dlentry')).sections)).toStrictEqual([
      ['3.2.2.8', '3.2.2.8', '<dlentry>', 1, undefined, '#dlentry'],
      ['dlentry__contains', undefined, 'Content models', 2, '3.2.2.8', '#dlentry__contains'],
      ['dlentry__inheritance', undefined, 'Inheritance', 2, '3.2.2.8', '#dlentry__inheritance'],
      ['dlentry__attributes', undefined, 'Attributes', 2, '3.2.2.8', '#dlentry__attributes'],
    ]);
  });

  it('without a number is addressed by its own id, and so are its parts', () => {
    // Three of these headings have no id. The contents of DITA 1.1 link the page alone.
    expect(heads(read(page('1.1-langspec/langref/steps')).sections)).toStrictEqual([
      ['steps', undefined, 'steps', 1, undefined, ''],
      ['steps__contains', undefined, 'Contains', 2, 'steps', ''],
      ['steps__contained-by', undefined, 'Contained by', 2, 'steps', ''],
      ['steps__inheritance', undefined, 'Inheritance:', 2, 'steps', ''],
      ['steps__attrs', undefined, 'Attributes', 2, 'steps', '#steps__attrs'],
    ]);
  });

  it('can have others inside it', () => {
    expect(heads(read(page('1.1-archspec/terminology')).sections)).toStrictEqual([
      ['terminology', undefined, 'Terminology', 1, undefined, ''],
      ['modelterminology', undefined, 'Model terminology', 2, 'terminology', '#modelterminology'],
      [
        'declarationterminology',
        undefined,
        'Declaration terminology',
        2,
        'terminology',
        '#declarationterminology',
      ],
      [
        'instanceterminology',
        undefined,
        'Instance terminology',
        2,
        'terminology',
        '#instanceterminology',
      ],
    ]);
  });

  it('is found by every id it has', () => {
    const [topic] = read(page('1.1-archspec/ditaintro')).sections;
    expect(topic).toMatchObject({ id: 'ditaintro', ids: ['ditaintro'] });
    expect(topic).not.toHaveProperty('anchor');
  });

  it.each([
    [
      '1.1-archspec/ditaintro',
      [/<li class="olchildlink">[\s\S]*?<\/li>/g, /<div class="(?:previous|next)link">.*<\/div>/g],
    ],
    ['1.2/archSpec/ditaaddressing', [/<div class="related-links">[\s\S]*?(?=<div><p\/>)/g]],
    [
      '1.3-part1/langRef/containers/hazard-d',
      [/<nav [^>]*class="related-links">[\s\S]*?<\/nav>/g, /<footer [\s\S]*?<\/footer>/g],
    ],
    [
      '1.3-part1/langRef/base/dlentry',
      [/<nav [^>]*class="related-links">[\s\S]*?<\/nav>/g, /<footer [\s\S]*?<\/footer>/g],
    ],
  ])('keeps every word of %s but its links to other topics and its foot', (name, leftOut) => {
    const { complete, sections } = read(page(name));
    expect(complete).toBe(true);
    // An example stands above the sections that the page has before it.
    expect(documentWords(sections).toSorted()).toStrictEqual(
      pageWords(page(name), leftOut).toSorted(),
    );
  });
});

describe('the topics below one', () => {
  it('are left out in a list of either kind', () => {
    const html = page('1.1-archspec/ditaintro');
    const unordered = replaced(html, 'class="olchildlink"', 'class="ulchildlink"');
    expect(html).toContain('>DTD organization</a>');
    expect(read(unordered).sections).toStrictEqual(read(html).sections);
    expect(documentWords(read(unordered).sections)).not.toContain('DTD');
  });
});

describe('a box', () => {
  it('is an example, with the caption of its figure in a block of its own', () => {
    const [topic] = read(page('1.3-part1/langRef/base/dlentry')).sections;
    const example = { informative: true, label: 'example' };
    expect(topic?.blocks.slice(1)).toStrictEqual([
      {
        kind: 'paragraph',
        text: 'Example',
        anchor: 'dlentry__example',
        ids: ['dlentry__example'],
        ...example,
      },
      { kind: 'paragraph', text: 'Figure 1. Simple definition list example', ...example },
      {
        kind: 'code',
        text: expect.stringMatching(/^<dl>\n<dlentry>\n<dt>Bytes returned<\/dt>\n[\s\S]*\n<\/dl>$/),
        ...example,
      },
    ]);
  });

  it('keeps a caption apart from the text after it', () => {
    const caption = 'Simple definition list example</span>';
    const html = replaced(
      page('1.3-part1/langRef/base/dlentry'),
      caption,
      `${caption}Three terms.`,
    );
    const [topic] = read(html).sections;
    expect(topic?.blocks.slice(2, 4).map(({ text }) => text)).toStrictEqual([
      'Figure 1. Simple definition list example',
      'Three terms.',
    ]);
  });

  const boxes = (html: string) =>
    read(html).sections.flatMap(({ blocks }) =>
      blocks.filter(({ kind }) => kind === 'note').map(({ text, ...rest }) => [brief(text), rest]),
    );

  it('is a note, which states no rule', () => {
    const html = page('1.3-part1/langRef/attributes/debugAttributes');
    expect(boxes(html)).toStrictEqual([
      [
        'Note: While this group of attributes … common "univ-atts" attributes group.',
        { kind: 'note', informative: true },
      ],
    ]);
  });

  // The toolkit writes the type of a note as its second class.
  it.each(['attention', 'caution', 'danger', 'important', 'warning'])(
    'of the type "%s" is a warning, which can state one',
    (type) => {
      const html = page('1.3-part1/langRef/attributes/debugAttributes');
      expect(boxes(replaced(html, 'class="note note"', `class="note ${type}"`))).toStrictEqual([
        [
          'Note: While this group of attributes … common "univ-atts" attributes group.',
          { kind: 'note', label: 'warning' },
        ],
      ]);
    },
  );
});

describe('a page of contents', () => {
  it.each([
    ['1.1-archspec', 'DITA Version 1.1', 86],
    ['1.2', 'Darwin Information Typing Architecture (DITA) Version 1.2', 8],
    [
      '1.3-part1',
      'Darwin Information Typing Architecture (DITA) Version 1.3 Part 1: Base Edition Plus Errata 02',
      36,
    ],
  ])('of %s has its title, the notices, and a line for each topic', (name, title, topics) => {
    const document = read(page(`${name}/contents`));
    expect(document.title).toBe(title);
    expect(
      document.sections.map(({ heading, id, level, role }) => [id, heading, level, role]),
    ).toStrictEqual([
      ['front', title, 1, 'front'],
      ['notices', 'Notices', 1, 'boilerplate'],
      ['table-of-contents', 'Table of Contents', 1, 'toc'],
    ]);
    expect(document.sections[2]?.blocks).toHaveLength(topics);
  });

  it('can have headings of three levels', () => {
    const lines = ['heading1', 'heading2', 'heading3', 'heading4'];
    const html = replaced(
      page('1.2/contents'),
      '<p class="heading1">Table of Contents</p>',
      lines.map((name) => `<p class="${name}">Part ${name}</p>`).join('\n'),
    );
    expect(heads(read(html).sections.slice(2))).toStrictEqual([
      ['part-heading1', undefined, 'Part heading1', 1, undefined, ''],
      ['part-heading2', undefined, 'Part heading2', 2, 'part-heading1', ''],
      ['part-heading3', undefined, 'Part heading3', 3, 'part-heading2', ''],
    ]);
  });
});
