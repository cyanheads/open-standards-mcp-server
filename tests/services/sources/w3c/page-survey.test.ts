/**
 * @fileoverview What the first look at a W3C page says of it: its family of markup, the publication it is, its licence, whether it is whole, and where its contents lead. The values are written by hand from excerpts of pages of eleven kinds.
 * @module tests/services/sources/w3c/page-survey
 */

import { describe, expect, it } from 'vitest';
import { generatorOf } from '../../../../src/services/sources/shared/html-walk.js';
import { bikeshed } from '../../../../src/services/sources/shared/profiles/bikeshed.js';
import { respec } from '../../../../src/services/sources/shared/profiles/respec.js';
import { xmlspec } from '../../../../src/services/sources/shared/profiles/xmlspec.js';
import { surveyPage } from '../../../../src/services/sources/w3c/page-survey.js';
import { fixtureText } from '../../../helpers/fixtures.js';
import { replaced } from '../../../helpers/nist-site.js';

const URL = 'https://www.w3.org/TR/spec/';
const page = (name: string) => fixtureText(`w3c/${name}.html`);
const survey = (html: string) => surveyPage(html, URL);

/** The page without what a pattern matches. */
function without(html: string, pattern: RegExp): string {
  const rest = html.replace(pattern, '');
  if (rest === html) throw new Error(`Nothing on the page matches ${pattern}.`);
  return rest;
}

const FAMILIES = new Map([
  [respec, 'respec'],
  [bikeshed, 'bikeshed'],
  [xmlspec, 'xmlspec'],
]);
const familyOf = (html: string) => FAMILIES.get(survey(html).profile);

/** Each link of the contents: the printed number, the counted one, the title, and the address without the page's own directory. */
const contentsOf = (html: string) =>
  survey(html).contents.map(({ counted, fragment, number, title, url }) => [
    number,
    counted,
    title,
    `${url.replace(URL, '')}${fragment === undefined ? '' : `#${fragment}`}`,
  ]);

const none = undefined;

describe('the family of a page', () => {
  it.each([
    ['kinds/indexeddb-3', 'bikeshed', 'Bikeshed version 49e9fdd4f, updated Tue Oct 13'],
    ['did-core', 'respec', 'ReSpec'],
    ['kinds/wot-td11', 'respec', 'HTML Tidy for HTML5 for Linux version 5.7.27'],
    ['kinds/inkml', 'xmlspec', 'HTML Tidy, see www.w3.org'],
    ['kinds/ldp-acr', 'respec', none],
    ['kinds/cors', 'bikeshed', none],
    ['kinds/xpath-31', 'xmlspec', none],
    ['kinds/uaag20', 'xmlspec', none],
    ['kinds/rif-bld', 'xmlspec', none],
    ['kinds/p3p', 'xmlspec', none],
    ['kinds/voicexml20', 'xmlspec', none],
    ['kinds/wd-proxy', 'xmlspec', none],
    ['pages/svg2/Overview', 'xmlspec', none],
  ])('is found for %s: %s', (name, family, generator) => {
    const html = page(name);
    expect(generatorOf(html)?.slice(0, generator?.length)).toBe(generator);
    expect(familyOf(html)).toBe(family);
  });

  it('is that of its generator, whatever else the page looks like', () => {
    // Both marks of ReSpec: a `section`, and numbers in elements of their own.
    const indexedDb = page('kinds/indexeddb-3');
    expect(indexedDb).toMatch(/<section>[\s\S]*<h3 /);
    expect(indexedDb).toContain('id="introduction"><span class="secno">1. </span>');
    expect(familyOf(indexedDb)).toBe('bikeshed');
    expect(
      familyOf(without(indexedDb, /<meta content="Bikeshed[^>]*>/)),
      'without its generator',
    ).toBe('respec');

    // No number at all, as with `noTOC` or `maxTocLevel: 0`.
    const thing = without(page('kinds/wot-td11'), /<bdi class=\s*"secno">\s*[\w.]+<\/bdi>/g);
    expect(survey(thing).hasMarkedNumbers).toBe(false);
    expect(familyOf(thing)).toBe('xmlspec');
    const named = without(thing, /<meta name="generator" content=\s*"HTML Tidy[^>]*>/);
    expect(generatorOf(named)).toBe('ReSpec 34.2.2');
    expect(familyOf(named)).toBe('respec');
  });

  it('isn’t told by the numbers in the contents, only by those in headings', () => {
    const xpath = page('kinds/xpath-31');
    expect(xpath).toContain('<a href="#id-introduction"><span class="secno">1 </span>');
    expect(survey(xpath)).toMatchObject({ hasMarkedNumbers: false, profile: xmlspec });
    expect(survey(page('kinds/cors')).hasMarkedNumbers).toBe(true);
  });

  it('is the XML one for a page in divisions, with marked numbers too', () => {
    const [heading, marked] = [
      '<h2><a id="id-introduction"></a>1 Introduction',
      '<h2><a id="id-introduction"></a><span class="secno">1 </span>Introduction',
    ];
    const both = replaced(page('kinds/xpath-31'), heading, marked);
    expect(survey(both)).toMatchObject({ hasMarkedNumbers: true, profile: xmlspec });
    expect(familyOf(replaced(both, '<div class="div1">', '<div>'))).toBe('bikeshed');
  });
});

describe('the publication that a page says it is', () => {
  it.each([
    ['kinds/ldp-acr', 'NOTE-ldp-acr-20140916'],
    ['kinds/cors', 'SPSD-cors-20200602'],
    ['kinds/indexeddb-3', 'WD-IndexedDB-3-20261030'],
    ['kinds/wot-td11', 'REC-wot-thing-description11-20231205'],
    ['kinds/xpath-31', 'REC-xpath-31-20170321'],
    ['kinds/rif-bld', 'REC-rif-bld-20130205'],
    ['kinds/inkml', 'REC-InkML-20110920'],
    ['kinds/p3p', 'OBSL-P3P-20180830'],
    ['kinds/voicexml20', 'REC-voicexml20-20040316'],
    ['pages/html401/Overview', 'SPSD-html401-20180327'],
  ])('is the one at "This version": %s', (name, publication) => {
    expect(survey(page(name)).publication).toBe(publication);
  });

  it('is not the companion document that is linked above its title', () => {
    const uaag = page('kinds/uaag20');
    const companion = 'https://www.w3.org/TR/2015/NOTE-UAAG20-Reference-20151215/';
    expect(uaag.indexOf(companion)).toBeLessThan(uaag.indexOf('This version:'));
    expect(survey(uaag).publication).toBe('NOTE-UAAG20-20151215');
    expect(survey(replaced(uaag, 'This version:', 'THIS VERSION')).publication).toBe(
      'NOTE-UAAG20-20151215',
    );
    // Where nothing says which is its own, the first counts.
    expect(survey(replaced(uaag, 'This version:', 'Address:')).publication).toBe(
      'NOTE-UAAG20-Reference-20151215',
    );
  });

  it('isn’t what a program on the page says', () => {
    const uaag = page('kinds/uaag20');
    const program = '<script>/* This version: */</script>';
    expect(
      survey(replaced(uaag, '<div class="gl-only">\n<p align', `${program}<p align`)),
    ).toHaveProperty('publication', 'NOTE-UAAG20-20151215');
  });

  it('can be printed without a link, and has six digits before 1998', () => {
    const uaag = page('kinds/uaag20');
    const own = 'www.w3.org/TR/2015/NOTE-UAAG20-20151215/';
    const text = replaced(
      uaag,
      `<a href="https://${own}">http://${own}</a></dd>
  <dt>Latest version`,
      `http://${own}</dd>
  <dt>Latest version`,
    );
    expect(survey(text).publication).toBe('NOTE-UAAG20-20151215');

    const proxy = page('kinds/wd-proxy');
    const directory = proxy.replaceAll('WD-proxy-960221.html', 'WD-proxy-960221');
    expect(survey(directory).publication).toBe('WD-proxy-960221');
  });

  it('is unknown where the address names a file, and on a page without a dated address', () => {
    expect(page('kinds/wd-proxy')).toContain('/TR/WD-proxy-960221.html"');
    expect(survey(page('kinds/wd-proxy'))).not.toHaveProperty('publication');
    expect(survey(page('pages/svg11/java')).publication).toBe('REC-SVG11-20110816');
    expect(survey('<p>See <a href="/TR/xml/">XML</a>.</p>')).not.toHaveProperty('publication');
  });
});

describe('the licence', () => {
  it.each([
    ['kinds/indexeddb-3', 'https://www.w3.org/copyright/software-license/'],
    ['kinds/wot-td11', 'https://www.w3.org/copyright/software-license-2023/'],
  ])('is the software licence when the notice links it: %s', (name, url) => {
    expect(survey(page(name)).licence).toEqual({
      name: 'W3C Software and Document License',
      url,
    });
  });

  it('is the software licence by an address on the same host too', () => {
    const address = 'https://www.w3.org/copyright/software-license/';
    const linked = page('kinds/indexeddb-3');
    expect(linked.split(address)).toHaveLength(2);
    const relative = linked.replace(address, '/copyright/software-license/');
    expect(survey(relative).licence?.url).toBe(address);
  });

  it.each([
    ['before', '/Consortium/Legal/copyright-documents-19990405'],
    ['after', 'https://www.w3.org/copyright/document-license/'],
  ])('is the document licence when the notice links that too, %s it', (_, address) => {
    const p3p = page('kinds/p3p');
    expect(p3p).toContain('/Consortium/Legal/copyright-software-19980720"');
    expect(survey(p3p)).not.toHaveProperty('licence');
    const alone = replaced(
      p3p,
      '<a href="https://www.w3.org/Consortium/Legal/copyright-documents-19990405">',
      '<a>',
    );
    expect(survey(alone).licence?.url).toMatch(/copyright-software-19980720$/);
    const notice = '<a href="https://www.w3.org/Consortium/Legal/copyright-software-19980720">';
    const link = `<a href="${address}">document use</a>`;
    const both = replaced(
      alone,
      notice,
      _ === 'before' ? link + notice : `${notice}software</a>${link}<a>`,
    );
    expect(survey(both)).not.toHaveProperty('licence');
  });

  it('is left to the publisher’s usual one when the notice doesn’t', () => {
    const cors = page('kinds/cors');
    const [link = ''] = /<a href="[^"]*copyright-documents[^"]*">/.exec(cors) ?? [];
    expect(link).not.toBe('');
    expect(survey(cors)).not.toHaveProperty('licence');
    // A link in the text is about something else: test suites have the software licence.
    const software = '<a href="https://www.w3.org/copyright/software-license/">licence</a>';
    const linked = replaced(cors, '<p><em>This section is', `<p>${software} <em>This section is`);
    expect(survey(linked)).not.toHaveProperty('licence');
  });
});

describe('the end of a page', () => {
  it('is closed when its last tag was read, and outside every element where that is left out', () => {
    const closed = ['ldp-acr', 'wot-td11', 'xpath-31', 'uaag20', 'inkml', 'p3p', 'wd-proxy'];
    expect(closed.map((name) => survey(page(`kinds/${name}`)).end)).toEqual(
      closed.map(() => 'closed'),
    );
    for (const name of ['cors', 'indexeddb-3']) {
      const html = page(`kinds/${name}`);
      expect(html).not.toContain('</html>');
      expect(survey(html).end, name).toBe('outside');
    }
    expect(survey(replaced(page('kinds/p3p'), '</body>\r\n</html>', '')).end).toBe('outside');
  });

  /** Up to the first place that has the words, and with them. */
  const upTo = (html: string, words: string) => {
    const at = html.indexOf(words);
    if (at === -1) throw new Error(`The page has no "${words}".`);
    return html.slice(0, at + words.length);
  };

  it.each([
    ['a sentence', 'cors', 'This specification is written for'],
    [
      'a paragraph, after the end tag of an element in it',
      'cors',
      '<p><em>This section is non-normative.</em>',
    ],
    ['a list', 'cors', 'Conformance</a></li>'],
    ['a section', 'ldp-acr', 'should not affect \n\t\tsemantics.</p>'],
    ['a tag', 'cors', '<h2 id="conformance"'],
    ['the script at the end', 'indexeddb-3', 'fixup.js">if (a'],
  ])('is inside when it was cut off in %s', (_where, name, words) => {
    const whole = page(`kinds/${name}`).replace('fixup.js">', 'fixup.js">if (a < b) go();');
    expect(survey(upTo(whole, words)).end).toBe('inside');
  });

  it('is inside when the last thing read is a heading, whose text would follow', () => {
    const cors = page('kinds/cors');
    expect(survey(upTo(cors, 'Conformance</h2>')).end).toBe('inside');
    expect(survey(`${upTo(cors, 'Conformance</h2>')}\n\n  `).end).toBe('inside');
    // The same place with one paragraph more can’t be told from a whole page.
    expect(survey(`${upTo(cors, 'Conformance</h2>')}<p>Text.</p>`).end).toBe('outside');
  });

  it('of an empty page is outside, and it has no contents', () => {
    expect(survey('')).toEqual({
      contents: [],
      end: 'outside',
      hasMarkedNumbers: false,
      profile: xmlspec,
    });
  });
});

describe('the table of contents', () => {
  it('can be a heading and what is under it, up to the next heading of its level', () => {
    const p3p = page('kinds/p3p');
    expect(p3p).toContain('\r\n');
    expect(contentsOf(p3p)).toEqual([
      [none, '1', 'Introduction', '#Introduction'],
      [none, '1.1', 'The P3P1.0 Specification', '#P3P1.0'],
      [none, '1.1.1', 'Goals and Capabilities of P3P1.0', '#goals_and_capabs'],
      [none, '1.1.2', 'Example of P3P in Use', '#intro_example'],
      [none, '1.1.3', 'P3P Policies', '#P3PPolicies'],
      [none, '1.1.4', 'P3P User Agents', '#UserAgents'],
      [none, '1.1.5', 'Implementing P3P1.0 on Servers', '#Implementing'],
      [none, '1.1.6', 'Future Versions of P3P', '#Future'],
      [none, '1.2', 'About this Specification', '#About'],
      [none, '1.3', 'Terminology', '#Terminology'],
      [none, '2', 'Appendices', '#Appendices'],
      // All in the same item.
      ['1', none, 'References (Normative)', '#References_normative'],
      ['2', none, 'References (Non-normative)', '#References_nonnormative'],
      ['3', none, 'The P3P base data schema Definition (Normative)', '#basedataxml'],
      ['4', none, 'XML Schema Definition (Normative)', '#Appendix_schema'],
      ['5', none, 'XML DTD Definition (Non-normative)', '#DTD'],
      ['6', none, 'ABNF Notation (Normative)', '#Appendix_Notation'],
      ['7', none, 'P3P Guiding Principles (Non-normative)', '#guiding_principles'],
      ['8', none, 'Working Group Contributors (Non-normative)', '#Appendix_Working'],
    ]);
    expect(p3p.slice(p3p.indexOf('<h1>1. ')), 'links after the contents').toContain('<a href="#');
  });

  it('can be printed short and in full under one heading', () => {
    const contents = contentsOf(page('kinds/voicexml20'));
    expect(contents).toEqual([
      ['1', none, 'Overview', '#dml1'],
      ['2', none, 'Dialog Constructs', '#dml2'],
      ['3', none, 'User Input', '#dml3'],
      ['4', none, 'System Output', '#dml4'],
      ['5', none, 'Control flow and scripting', '#dml5'],
      ['6', none, 'Environment and Resources', '#dml6'],
      [none, none, 'Appendices', '#dml7'],
      ['1', none, 'Overview', '#dml1'],
      ['1.1', none, 'Introduction', '#dml1.1'],
      ['1.2', none, 'Background', '#dml1.2'],
      [none, none, 'Appendices', '#dml7'],
      ['A', none, 'Glossary of Terms', '#dmlATerms'],
      ['B', none, 'VoiceXML Document Type Definition', '#dmlADTD'],
      ['P', none, 'Builtin Grammar Types', '#dmlABuiltins'],
    ]);
  });

  const INKML = [
    ['1', none, 'Overview', '#Overview'],
    ['1.1', none, 'Uses of InkML', '#OverviewUses'],
    ['1.2', none, 'Elements', '#OverviewElements'],
    ['1.3', none, 'Exchange Modes', '#OverviewModes'],
    ['1.4', none, 'Conventions used in this document', '#conventions'],
    ['2', none, 'Structure', '#structure'],
    ['2.1', none, '<ink> element', '#inkElement'],
    ['E', none, 'XML Schema', '#xsd'],
  ];

  it('isn’t a small heading "Contents:" over what an element holds', () => {
    const inkml = page('kinds/inkml');
    expect(inkml).toContain('<h2 class="notoc" id="contents">Table of Contents</h2>');
    expect(inkml).toMatch(
      /<h6><a [^>]*>Contents:<\/a><\/h6>\s*<div class="nlcontents">\s*<div><samp><a href="#canvas">/,
    );
    // The other of the two boxes on the page has the class of the next test.
    const plain = replaced(inkml, '<div class="contents">', '<div class="nlcontents">');
    expect(contentsOf(plain)).toEqual(INKML);
  });

  // InkML's `div.contents` is the grammar of an element: "trace ( definitions | context | …". Its links are no contents.
  it('isn’t a box of the class "contents" either, where the page has another', () => {
    expect(contentsOf(page('kinds/inkml'))).toEqual(INKML);
  });

  it('can be a table, and ends with it', () => {
    const rif = page('kinds/rif-bld');
    expect(rif.slice(rif.indexOf('</table>'))).toContain('<a href="#ref-common-logic"');
    expect(contentsOf(rif)).toEqual([
      ['1', none, 'Overview', '#Overview'],
      [
        '2',
        none,
        'Direct Specification of RIF-BLD Presentation Syntax',
        '#Direct_Specification_of_RIF-BLD_Presentation_Syntax',
      ],
      ['2.1', none, 'Alphabet of RIF-BLD', '#Alphabet_of_RIF-BLD'],
      ['2.2', none, 'Terms', '#Terms'],
      ['2.3', none, 'Formulas', '#Formulas'],
      ['2.6.2', none, 'EBNF for the Rule Language', '#EBNF_for_the_Rule_Language'],
      ['2.6.3', none, 'EBNF for Annotations', '#EBNF_for_Annotations'],
      ['7', none, 'Acknowledgements', '#Acknowledgements'],
      ['8', none, 'References', '#References'],
      ['8.1', none, 'Normative References', '#Normative_References'],
      ['8.2', none, 'Informational References', '#Informational_References'],
      ['9', none, 'Appendix: XML Schema for RIF-BLD', '#Appendix:_XML_Schema_for_RIF-BLD'],
      ['9.1', none, 'Condition Language', '#Condition_Language'],
      ['9.2', none, 'Rule Language', '#Rule_Language'],
      ['10', none, 'Appendix: Change Log (Informative)', '#Appendix:_Change_Log_.28Informative.29'],
    ]);
  });

  it('is known by the mark of its box alone', () => {
    const rif = page('kinds/rif-bld');
    const [, title = ''] = /<div id="toctitle">(<h2>.*?<\/h2>)<\/div>/.exec(rif) ?? [];
    expect(title).toBe('<h2>Table of Contents</h2>');
    expect(contentsOf(replaced(rif, title, ''))).toEqual(contentsOf(rif));
  });

  it('goes on through a heading inside it that has other words', () => {
    const contents = `<h2>Table of Contents</h2>
      <h3>Full Contents</h3><p>1 <a href="#a">Overview</a></p>
      <h3>Appendices</h3><p>A <a href="#b">Glossary</a></p>
      <h2>Overview</h2><p>2 <a href="#c">Elsewhere</a></p>`;
    expect(contentsOf(contents)).toEqual([
      ['1', none, 'Overview', '#a'],
      ['A', none, 'Glossary', '#b'],
    ]);
  });

  it('is read in time that grows with its length, in one line of many anchors too', () => {
    const cost = (anchors: number) => {
      const html = `<p class="toc">${'<a name="x">Words of a line. </a>'.repeat(anchors)}<a href="#end">End</a></p>`;
      const runs = Array.from({ length: 4 }, () => {
        const before = process.cpuUsage();
        expect(survey(html).contents).toHaveLength(1);
        const { system, user } = process.cpuUsage(before);
        return system + user;
      });
      return Math.min(...runs);
    };
    // Eight times the anchors take 64 times as long when each looks at the whole line before it.
    expect(cost(40_000) / cost(5_000)).toBeLessThan(18);
  });

  it('can be lines of a paragraph with the number before the link', () => {
    const contents = contentsOf(page('pages/mathml3/Overview'));
    expect(contents.slice(0, 7)).toEqual([
      ['1', none, 'Introduction', 'chapter1.html'],
      ['1.1', none, 'Mathematics and its Notation', 'chapter1.html#intro.notation'],
      ['1.2', none, 'Origins and Goals', 'chapter1.html#intro.origin'],
      ['1.2.1', none, 'Design Goals of MathML', 'chapter1.html#intro.goals'],
      ['1.3', none, 'Overview', 'chapter1.html#intro.overview'],
      ['1.4', none, 'A First Example', 'chapter1.html#intro.example'],
      ['4', none, 'Content Markup', 'chapter4.html'],
    ]);
    // Outside the link, a capital is no article.
    const appendix = contents.findIndex(([number]) => number === 'A');
    expect(contents.slice(appendix, appendix + 2)).toEqual([
      ['A', none, 'Parsing MathML', 'appendixa.html'],
      ['A.1', none, 'Use of MathML as Well-Formed XML', 'appendixa.html#parsing.wellformed'],
    ]);
  });

  it('has links without a number, and the word before a letter is no part of a title', () => {
    const contents = contentsOf(page('kinds/uaag20'));
    expect(contents).toHaveLength(22);
    expect(contents.slice(12, 15)).toEqual([
      [none, none, 'PRINCIPLE 1: Perceivable', '#principle-perceivable'],
      [none, none, 'Guideline 1.1: Alternative content', '#gl-access-alternative-content'],
      [none, none, 'Guideline 1.2: Missing content', '#gl-missing-alt'],
    ]);
    expect(contents.slice(-5)).toEqual([
      [none, none, 'Conformance', '#conformance'],
      ['A', none, 'Glossary', '#glossary'],
      ['B', none, 'How to refer to UAAG 2.0 from other documents', '#ref-this-doc'],
      ['C', none, 'References', '#references'],
      ['D', none, 'Acknowledgements', '#acknowledgments'],
    ]);
  });
});

describe('the numbers of the contents', () => {
  const html401 = () => contentsOf(page('pages/html401/Overview'));

  it('are counted where the lists count and nothing is printed: HTML 4.01', () => {
    // The quick contents have the chapters, and the full ones come after them.
    const full = html401().slice(30);
    const chapter17 = full.findIndex(([, , title]) => title === 'Forms');
    expect(full.slice(chapter17, chapter17 + 10)).toEqual([
      [none, '17', 'Forms', 'interact/forms.html'],
      [none, '17.1', 'Introduction to forms', 'interact/forms.html#h-17.1'],
      [none, '17.2', 'Controls', 'interact/forms.html#h-17.2'],
      [none, '17.2.1', 'Control types', 'interact/forms.html#h-17.2.1'],
      [none, '17.3', 'The FORM element', 'interact/forms.html#h-17.3'],
      [none, '17.4', 'The INPUT element', 'interact/forms.html#h-17.4'],
      [none, '17.4.1', 'Control types created with INPUT', 'interact/forms.html#h-17.4.1'],
      [
        none,
        '17.4.2',
        'Examples of forms containing INPUT controls',
        'interact/forms.html#h-17.4.2',
      ],
      [none, '17.5', 'The BUTTON element', 'interact/forms.html#h-17.5'],
      [none, '17.6', 'The SELECT, OPTGROUP, and OPTION elements', 'interact/forms.html#h-17.6'],
    ]);
  });

  it('are letters in a list of letters, and nothing in or under bullets', () => {
    const contents = html401();
    const changes = contents.findLastIndex(([, counted]) => counted === 'A');
    expect(contents.slice(changes, changes + 4)).toEqual([
      [none, 'A', 'Changes', 'appendix/changes.html'],
      [
        none,
        'A.1',
        'Changes between 24 April 1998 HTML 4.0 and 24 December 1999 HTML 4.01 versions',
        'appendix/changes.html#h-A.1',
      ],
      [none, 'A.1.1', 'Changes to the specification', 'appendix/changes.html#h-A.1.1'],
      [none, none, 'General changes', 'appendix/changes.html#h-A.1.1.1'],
    ]);
    // The list goes on after the bullets in one of its items. What the last bullets hold is numbered, and isn't "1".
    expect(contents.filter(([, counted]) => counted === 'A.1.2')).toHaveLength(1);
    expect(contents.slice(-6)).toEqual([
      [none, none, 'References', 'references.html'],
      [none, none, 'Normative references', 'references.html#h-1.1'],
      [none, none, 'Informative references', 'references.html#h-1.2'],
      [none, none, 'Index of Elements', 'index/elements.html'],
      [none, none, 'Index of Attributes', 'index/attributes.html'],
      [none, none, 'Index', 'index/list.html'],
    ]);
  });

  it('are printed and counted side by side, and the second link of an item has no count', () => {
    const contents = contentsOf(page('kinds/xpath-31'));
    expect(contents.slice(2, 7)).toEqual([
      ['3.11', '2.1', 'Maps and Arrays', '#id-maps-and-arrays'],
      ['3.11.1', '2.1.1', 'Maps', '#id-maps'],
      ['3.11.1.1', none, 'Map Constructors', '#id-map-constructors'],
      ['3.11.1.2', none, 'Map Lookup using Function Call Syntax', '#id-map-lookup'],
      ['3.11.2', '2.1.2', 'Arrays', '#id-arrays'],
    ]);
  });

  const listed = (item: string) => {
    const [link] = contentsOf(`<div class="toc"><ul><li>${item}</li></ul></div>`);
    return link?.filter((_, i) => i === 0 || i === 2);
  };

  it.each([
    ['<a href="#a">Appendix G: Conformance Criteria</a>', 'G', 'Conformance Criteria'],
    ['<a href="#a">appendix G Conformance</a>', 'G', 'Conformance'],
    ['<a href="#a">Annex B. Media Type</a>', 'B', 'Media Type'],
    ['<a href="#a">Chapter 2: Conformance Criteria</a>', '2', 'Conformance Criteria'],
    ['<a href="#a">Section 3.1 Scope</a>', '3.1', 'Scope'],
    ['<a href="#a">A. References</a>', 'A', 'References'],
    ['<a href="#a">B: References</a>', 'B', 'References'],
    ['<a href="#a">C.1.1 Section 4.3.6 Colors</a>', 'C.1.1', 'Section 4.3.6 Colors'],
    ['<b>D</b> <a href="#a">Expansion of References</a>', 'D', 'Expansion of References'],
    ['<a href="#a">10. </a>', '10', ''],
    // No number: an article, a word, and a digit that a letter follows.
    ['<a href="#a">A Common Approach</a>', none, 'A Common Approach'],
    ['<a href="#a">Annotations</a>', none, 'Annotations'],
    ['<a href="#a">2D Transform Functions</a>', none, '2D Transform Functions'],
    ['<a href="#a">9.1 2D Transform Functions</a>', '9.1', '2D Transform Functions'],
    ['<a href="#a">Sectional headings</a>', none, 'Sectional headings'],
  ])('are told from the words of %s', (item, number, title) => {
    expect(listed(item)).toEqual([number, title]);
  });

  it('go on in capitals up to Z, and not at all in other letters', () => {
    const items = '<li><a href="#a">Item</a></li>'.repeat(27);
    const counts = (type: string) =>
      contentsOf(`<ol class="toc" type="${type}">${items}</ol>`).map(([, counted]) => counted);
    expect(counts('A').slice(-2)).toEqual(['Z', '27']);
    expect(counts('1').slice(-2)).toEqual(['26', '27']);
    expect(counts('a')).toEqual(Array.from({ length: 27 }, () => none));
    expect(counts('i')).toEqual(Array.from({ length: 27 }, () => none));
    // A list right in a list: the outer one has counted nothing yet.
    expect(contentsOf('<ol class="toc"><ol><li><a href="#a">Item</a></li></ol></ol>')).toEqual([
      [none, none, 'Item', '#a'],
    ]);
  });
});

describe('the address in a link', () => {
  const linked = (href: string) =>
    survey(`<p class="toc"><a href="${href}">Forms</a> <a href="#b">Next</a></p>`).contents;

  it('is read against that of the page, and its fragment is decoded', () => {
    expect(linked('interact/forms.html#h-17.6')[0]).toEqual({
      fragment: 'h-17.6',
      title: 'Forms',
      url: `${URL}interact/forms.html`,
    });
    expect(linked('../other/#d%C3%A9finition')[0]).toEqual({
      fragment: 'définition',
      title: 'Forms',
      url: 'https://www.w3.org/TR/other/',
    });
    expect(linked('#')[0]).toEqual({ title: 'Forms', url: URL });
  });

  it('that can’t be read is left out, with its words', () => {
    expect(linked('https://[')).toEqual([{ fragment: 'b', title: 'Next', url: URL }]);
  });
});
