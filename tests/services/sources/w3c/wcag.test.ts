/**
 * @fileoverview The success criteria of WCAG 2.0 and 2.2, from excerpts of both pages: their numbers and names, the level of each, and the levels whose claim includes it. WCAG 2.0 has no headings for its criteria, and 2.2 removed one. The values are written by hand from the pages.
 * @module tests/services/sources/w3c/wcag
 */

import { describe, expect, it } from 'vitest';
import type { CatalogEntry, ParsedDocument, ParsedSection } from '../../../../src/domain/model.js';
import { readPublicationText } from '../../../../src/services/sources/w3c/document.js';
import { fakeHosts, READ_AT } from '../../../helpers/fake-hosts.js';
import { fixtureBytes, fixtureText } from '../../../helpers/fixtures.js';
import { documentIds, documentWords, pageIds, pageWords } from '../../../helpers/page-words.js';

const PAGES = {
  WCAG20: {
    date: '2008-12-11',
    file: 'w3c/wcag/wcag20.html',
    uri: 'https://www.w3.org/TR/2008/REC-WCAG20-20081211/',
  },
  WCAG22: {
    date: '2024-12-12',
    file: 'w3c/wcag/wcag22.html',
    uri: 'https://www.w3.org/TR/2024/REC-WCAG22-20241212/',
  },
} as const;
type Name = keyof typeof PAGES;

/** `id` is the entry that the page is read for. */
async function documentOf(name: Name, id: string = name): Promise<ParsedDocument> {
  const { date, file, uri } = PAGES[name];
  const { io, requests } = fakeHosts({
    [uri]: { body: fixtureBytes(file), contentType: 'text/html; charset=utf-8' },
  });
  const entry = { id, title: 'Web Content Accessibility Guidelines' } as CatalogEntry;
  const result = await readPublicationText(
    { entry },
    { date, isLatest: true, status: 'Recommendation', uri },
    io,
  );
  if (result.state !== 'read') throw new Error(`${name} came back as ${result.state}.`);
  expect(requests).toEqual([{ url: uri }]);
  return result.document;
}

function sectionOf({ sections }: ParsedDocument, id: string): ParsedSection {
  const section = sections.find((each) => each.id === id);
  if (section === undefined) throw new Error(`No section has the id ${id}.`);
  return section;
}

const place = ({ heading, id, level, number, parent }: ParsedSection) => [
  number,
  heading,
  id,
  level,
  parent,
];
const standing = ({ conformanceLevel, number, profiles, withdrawn }: ParsedSection) => [
  number,
  conformanceLevel,
  profiles,
  withdrawn,
];
const none = undefined;

/** Every section that a claim of conformance can name, and one that was removed. */
const criteria = ({ sections }: ParsedDocument) =>
  sections.filter(
    ({ conformanceLevel, profiles, withdrawn }) =>
      conformanceLevel !== undefined || profiles !== undefined || withdrawn !== undefined,
  );

describe('WCAG 2.0, whose criteria have no headings', () => {
  it('has a section for each, in its guideline, and none for its other lines in bold', async () => {
    const page = fixtureText(PAGES.WCAG20.file);
    // Six exceptions, two kinds of media, two requirements, and three levels have the class too.
    expect(page.split('class="sc-handle"')).toHaveLength(19);
    const { sections } = await documentOf('WCAG20');
    expect(sections.map(place)).toEqual([
      [none, 'Web Content Accessibility Guidelines (WCAG) 2.0', 'front', 1, none],
      [none, 'Abstract', 'abstract', 1, none],
      [none, 'Status of this Document', 'status', 1, none],
      [none, 'Table of Contents', 'contents', 1, none],
      [none, 'Introduction', 'intro', 1, none],
      [none, 'WCAG 2.0 Guidelines', 'guidelines', 1, none],
      [
        '1',
        'Perceivable - Information and user interface components must be presentable to users in ways they can perceive.',
        'perceivable',
        1,
        none,
      ],
      [
        '1.1',
        'Text Alternatives: Provide text alternatives for any non-text content so that it can be changed into other forms people need, such as large print, braille, speech, symbols or simpler language.',
        'text-equiv',
        2,
        'perceivable',
      ],
      ['1.1.1', 'Non-text Content', 'text-equiv-all', 3, 'text-equiv'],
      [
        '1.2',
        'Time-based Media: Provide alternatives for time-based media.',
        'media-equiv',
        2,
        'perceivable',
      ],
      [
        '1.2.1',
        'Audio-only and Video-only (Prerecorded)',
        'media-equiv-av-only-alt',
        3,
        'media-equiv',
      ],
      ['1.2.4', 'Captions (Live)', 'media-equiv-real-time-captions', 3, 'media-equiv'],
      ['1.2.6', 'Sign Language (Prerecorded)', 'media-equiv-sign', 3, 'media-equiv'],
      [
        '4',
        'Robust - Content must be robust enough that it can be interpreted reliably by a wide variety of user agents, including assistive technologies.',
        'robust',
        1,
        none,
      ],
      [
        '4.1',
        'Compatible: Maximize compatibility with current and future user agents, including assistive technologies.',
        'ensure-compat',
        2,
        'robust',
      ],
      ['4.1.1', 'Parsing', 'ensure-compat-parses', 3, 'ensure-compat'],
      [none, 'Conformance', 'conformance', 1, none],
      [none, 'Conformance Requirements', 'conformance-reqs', 2, 'conformance'],
      [none, 'Conformance Claims (Optional)', 'conformance-claims', 2, 'conformance'],
      [
        none,
        'Required Components of a Conformance Claim',
        'conformance-required',
        3,
        'conformance-claims',
      ],
      ['A', 'Glossary', 'glossary', 1, none],
      ['B', 'Acknowledgments', 'acknowledgments', 1, none],
      ['C', 'References', 'references', 1, none],
    ]);
  });

  it('gives each its level and every level whose claim includes it', async () => {
    expect(criteria(await documentOf('WCAG20')).map(standing)).toEqual([
      ['1.1.1', 'A', ['A', 'AA', 'AAA'], none],
      ['1.2.1', 'A', ['A', 'AA', 'AAA'], none],
      ['1.2.4', 'AA', ['AA', 'AAA'], none],
      ['1.2.6', 'AAA', ['AAA'], none],
      // 2.2 removed this one. In 2.0 it stands.
      ['4.1.1', 'A', ['A', 'AA', 'AAA'], none],
    ]);
  });

  it('keeps the kinds of media as items of a list, and the level in the text', async () => {
    const { blocks } = sectionOf(await documentOf('WCAG20'), 'media-equiv-av-only-alt');
    expect(blocks).toEqual([
      {
        kind: 'paragraph',
        text: 'For prerecorded audio-only and prerecorded video-only media, the following are true, except when the audio or video is a media alternative for text and is clearly labeled as such: (Level A)',
      },
      {
        kind: 'list_item',
        depth: 1,
        text: 'Prerecorded Audio-only: An alternative for time-based media is provided that presents equivalent information for prerecorded audio-only content.',
      },
      {
        kind: 'list_item',
        depth: 1,
        text: 'Prerecorded Video-only: Either an alternative for time-based media or an audio track is provided that presents equivalent information for prerecorded video-only content.',
      },
    ]);
  });

  it('keeps the numbered requirements of its Conformance as paragraphs of one section', async () => {
    const { blocks } = sectionOf(await documentOf('WCAG20'), 'conformance-reqs');
    const opening = blocks.map(({ depth, kind, marker, text }) => [
      kind,
      depth,
      marker,
      text.split(' ').slice(0, 5).join(' '),
    ]);
    expect(opening).toEqual([
      ['paragraph', none, none, 'In order for a Web'],
      ['paragraph', none, none, '1. Conformance Level: One of'],
      ['list_item', 1, none, 'Level A: For Level A'],
      ['list_item', 1, none, 'Level AA: For Level AA'],
      ['list_item', 1, none, 'Level AAA: For Level AAA'],
      ['note', none, none, 'Note 1: Although conformance can'],
      ['note', none, none, 'Note 2: It is not'],
      ['paragraph', none, none, '5. Non-Interference: If technologies are'],
      ['list_item', 1, '1.', 'when any technology that is'],
      ['list_item', 1, '2.', 'when any technology that is'],
      ['list_item', 1, '3.', 'when any technology that is'],
      ['paragraph', none, none, 'In addition, the following success'],
      ['list_item', 1, none, '1.4.2 - Audio Control,'],
      ['list_item', 1, none, '2.1.2 - No Keyboard Trap,'],
      ['list_item', 1, none, '2.3.1 - Three Flashes or'],
      ['list_item', 1, none, '2.2.2 - Pause, Stop, Hide.'],
    ]);
  });

  it('is informative where it says so, and declares no convention for its keywords', async () => {
    const document = await documentOf('WCAG20');
    expect(document.sections.filter(({ informative }) => informative).map(({ id }) => id)).toEqual([
      'intro',
      'acknowledgments',
      'references',
    ]);
    // It does use one: a claim "must include the following information".
    expect(sectionOf(document, 'conformance-required').blocks[0]?.text).toMatch(
      /the conformance claim must include the following information:$/,
    );
    expect(document).not.toHaveProperty('convention');
  });
});

describe('WCAG 2.2', () => {
  it('has a section for each criterion, in its guideline', async () => {
    const { sections } = await documentOf('WCAG22');
    expect(sections.slice(7).map(place)).toEqual([
      ['1', 'Perceivable', 'perceivable', 1, none],
      ['1.4', 'Distinguishable', 'distinguishable', 2, 'perceivable'],
      ['1.4.3', 'Contrast (Minimum)', 'contrast-minimum', 3, 'distinguishable'],
      ['3', 'Understandable', 'understandable', 1, none],
      ['3.2', 'Predictable', 'predictable', 2, 'understandable'],
      ['3.2.5', 'Change on Request', 'change-on-request', 3, 'predictable'],
      ['3.2.6', 'Consistent Help', 'consistent-help', 3, 'predictable'],
      ['4', 'Robust', 'robust', 1, none],
      ['4.1', 'Compatible', 'compatible', 2, 'robust'],
      ['4.1.1', 'Parsing (Obsolete and removed)', 'parsing', 3, 'compatible'],
      ['5', 'Conformance', 'conformance', 1, none],
      [
        '5.1',
        'Interpreting Normative Requirements',
        'interpreting-normative-requirements',
        2,
        'conformance',
      ],
      ['5.2', 'Conformance Requirements', 'conformance-reqs', 2, 'conformance'],
      ['5.2.1', 'Conformance Level', 'cc1', 3, 'conformance-reqs'],
      ['5.3', 'Conformance Claims (Optional)', 'conformance-claims', 2, 'conformance'],
      [
        '5.3.1',
        'Required Components of a Conformance Claim',
        'conformance-required',
        3,
        'conformance-claims',
      ],
      ['6', 'Glossary', 'glossary', 1, none],
      ['A', 'Change Log', 'changelog', 1, none],
      ['C', 'References', 'references', 1, none],
      ['C.1', 'Informative references', 'informative-references', 2, 'references'],
    ]);
  });

  it('gives each its level, and 4.1.1, which it removed, only the word that it is withdrawn', async () => {
    const document = await documentOf('WCAG22');
    expect(criteria(document).map(standing)).toEqual([
      ['1.4.3', 'AA', ['AA', 'AAA'], none],
      ['3.2.5', 'AAA', ['AAA'], none],
      ['3.2.6', 'A', ['A', 'AA', 'AAA'], none],
      ['4.1.1', none, none, true],
    ]);
    // What is left of it is why it was removed.
    expect(sectionOf(document, 'parsing').blocks.map(({ kind }) => kind)).toEqual(['note', 'note']);
  });

  it('takes "Change on Request" for a criterion, and only its lists of changes for those', async () => {
    const { sections } = await documentOf('WCAG22');
    const of = (role: string) =>
      sections.filter((section) => section.role === role).map(({ id }) => id);
    expect(of('changes')).toEqual([
      'comparison-with-wcag-2-1',
      'new-features-in-wcag-2-2',
      'changelog',
    ]);
    expect(of('body')).toContain('change-on-request');
  });

  it('is not informative for the class of its body', async () => {
    expect(fixtureText(PAGES.WCAG22.file)).toContain('<body class="h-entry informative">');
    const { sections } = await documentOf('WCAG22');
    expect(sections.filter(({ informative }) => informative).map(({ id }) => id)).toEqual([
      'intro',
      'comparison-with-wcag-2-1',
      'new-features-in-wcag-2-2',
    ]);
  });

  it('keeps the exceptions of a criterion as terms with their text', async () => {
    const { blocks } = sectionOf(await documentOf('WCAG22'), 'contrast-minimum');
    expect(blocks).toEqual([
      { kind: 'paragraph', text: '(Level AA)' },
      {
        kind: 'paragraph',
        text: 'The visual presentation of text and images of text has a contrast ratio of at least 4.5:1, except for the following:',
      },
      {
        kind: 'definition',
        terms: ['Large Text'],
        text: 'Large Text\nLarge-scale text and images of large-scale text have a contrast ratio of at least 3:1;',
      },
      {
        kind: 'definition',
        terms: ['Incidental'],
        text: 'Incidental\nText or images of text that are part of an inactive user interface component, that are pure decoration, that are not visible to anyone, or that are part of a picture that contains significant other visual content, have no contrast requirement.',
      },
      {
        kind: 'definition',
        terms: ['Logotypes'],
        text: 'Logotypes\nText that is part of a logo or brand name has no contrast requirement.',
      },
    ]);
  });

  it('declares how its keywords are read, and has them tagged', async () => {
    const document = await documentOf('WCAG22');
    const quote =
      'The key words MAY, MUST, MUST NOT, NOT RECOMMENDED, RECOMMENDED, SHOULD, and SHOULD NOT are to be interpreted as described in [RFC2119].';
    expect(document.convention).toEqual({
      quote,
      url: `${PAGES.WCAG22.uri}#interpreting-normative-requirements`,
      caseRule: 'upper',
    });
    const { blocks } = sectionOf(document, 'interpreting-normative-requirements');
    expect(blocks[1]).toEqual({
      kind: 'paragraph',
      text: quote,
      keywords: [
        'MAY',
        'MUST',
        'MUST NOT',
        'NOT RECOMMENDED',
        'RECOMMENDED',
        'SHOULD',
        'SHOULD NOT',
      ],
    });
  });
});

describe('a term of the glossary', () => {
  const MEANING =
    'with at least 18 point or 14 point bold or font size that would yield equivalent size for Chinese, Japanese and Korean (CJK) fonts';

  it.each([
    ['WCAG20', 'larger-scaledef', none],
    ['WCAG22', 'dfn-large-scale', [{ term: 'large scale', id: 'dfn-large-scale' }]],
  ] as const)('is found with its meaning: %s', async (name, id, defines) => {
    const { blocks } = sectionOf(await documentOf(name), 'glossary');
    expect(blocks.filter(({ ids }) => ids?.includes(id))).toEqual([
      {
        kind: 'definition',
        anchor: id,
        ids: [id],
        terms: ['large scale (text)'],
        text: `large scale (text)\n${MEANING}`,
        ...(defines && { defines }),
      },
    ]);
  });
});

describe('another document with this markup', () => {
  // Those that W3C publishes beside WCAG quote its criteria, and nobody claims conformance to them.
  it.each(['UNDERSTANDING-WCAG20', 'WCAG20-TECHS', 'wcag2ict-22'])(
    'has no levels: %s',
    async (id) => {
      const { sections } = await documentOf('WCAG22', id);
      expect(sections).toHaveLength(27);
      expect(sections.map(({ number }) => number)).toContain('4.1.1');
      expect(criteria({ sections } as ParsedDocument)).toEqual([]);
    },
  );

  it('has them when it is a version of WCAG 2', async () => {
    expect(criteria(await documentOf('WCAG22', 'WCAG21'))).toHaveLength(4);
  });
});

describe('the page', () => {
  it.each([
    [
      'WCAG20',
      {
        version: '2008-12-11',
        statusText: 'W3C Recommendation 11 December 2008',
        copyright: 'Copyright © 2008 W3C® (MIT, ERCIM, Keio), All Rights Reserved.',
        legal:
          'Copyright © 2008 W3C® (MIT, ERCIM, Keio), All Rights Reserved. W3C liability, trademark and document use rules apply.',
      },
    ],
    [
      'WCAG22',
      {
        version: '2024-12-12',
        statusText: 'W3C Recommendation 12 December 2024',
        copyright: 'Copyright © 2020-2024 World Wide Web Consortium.',
        legal:
          'Copyright © 2020-2024 World Wide Web Consortium. W3C® liability, trademark and document use rules apply.',
      },
    ],
  ] as const)('says which publication it is and who holds it: %s', async (name, said) => {
    const { convention: _, sections: _sections, ...rest } = await documentOf(name);
    expect(rest).toEqual({
      entryId: name,
      isLatest: true,
      partial: false,
      stamp: { readAt: READ_AT },
      ...said,
    });
  });

  /** What the documents don't have of their pages. The words before a number are not part of it. */
  const LEFT_OUT: Record<Name, readonly RegExp[]> = {
    WCAG20: [
      /<h1>[\s\S]*?<\/h1>/g,
      /<p class="(?:und-gl-link|supportlinks)">[\s\S]*?<\/p>/g,
      /(?<=<h\d[^>]*><a [^>]*> <\/a>\s*)(?:Principle|Guideline|Appendix)/g,
    ],
    WCAG22: [
      /<h1 [\s\S]*?<\/h1>/g,
      /<div class="doclinks">[\s\S]*?<\/div>/g,
      /(?<=<bdi class="secno">)(?:Guideline|Success Criterion)/g,
      /<div class="dfn-panel"[\s\S]*?<\/ul>/g,
    ],
  };

  it.each(['WCAG20', 'WCAG22'] as const)('loses no word: %s', async (name) => {
    const shown = pageWords(fixtureText(PAGES[name].file), LEFT_OUT[name]);
    expect(shown.length).toBeGreaterThan(1500);
    expect(documentWords((await documentOf(name)).sections)).toEqual(shown);
  });

  it.each([
    ['WCAG20', []],
    ['WCAG22', ['back-to-top', 'dfn-panel-for-dfn-large-scale']],
  ] as const)('can be found by every id on it: %s', async (name, leftOut) => {
    const ids = pageIds(fixtureText(PAGES[name].file)).filter(
      (id) => !(leftOut as readonly string[]).includes(id),
    );
    expect(ids.length).toBeGreaterThan(25);
    expect(documentIds((await documentOf(name)).sections)).toEqual(ids);
  });
});
