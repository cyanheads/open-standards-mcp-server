/**
 * @fileoverview Listing the requirements of one text, called as a client calls it: what is said of each, every filter, what the list leaves out, what an empty one says, and walks that give each requirement once.
 * @module tests/mcp-server/tools/definitions/standards-list-requirements.tool
 */

import '../tool-env.js';

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import type { KeywordConvention, ParsedDocument } from '../../../../src/domain/model.js';
import { standardsGetSections } from '../../../../src/mcp-server/tools/definitions/standards-get-sections.tool.js';
import { standardsListRequirements } from '../../../../src/mcp-server/tools/definitions/standards-list-requirements.tool.js';
import { standardsSearchSections } from '../../../../src/mcp-server/tools/definitions/standards-search-sections.tool.js';
import { documentNotices } from '../../../../src/services/sources/shared/document-notices.js';
import { type Got, type Input, list, texts } from '../list-requirements.js';
import { call, refusal } from '../read-back.js';
import { alone, GENERAL_HINTS, read, ids as sectionIds } from '../read-sections.js';
import { type FakeLists, listed, section, startTools, stock, textOf } from '../tool-world.js';

const KEY_WORDS =
  'The key words "MUST", "MUST NOT", "SHOULD", and "MAY" in this document are to be interpreted as described in BCP 14 when, and only when, they appear in all capitals.';
const CAPITALS: KeywordConvention = {
  quote: KEY_WORDS,
  url: 'https://text.test/#section-1',
  caseRule: 'upper',
};

/** A made-up document. Each requirement has a word of its own: alpha, bravo, and so on. */
const RULES = (more: Partial<ParsedDocument> = { convention: CAPITALS }) =>
  textOf(
    'RFC1',
    [
      section('1', 'Conventions', [KEY_WORDS]),
      section('2', 'Clients', []),
      section('2.1', 'Caching', [
        { text: 'A client MUST cache alpha.', anchor: 'section-2.1-1' },
        'A client SHOULD NOT cache bravo.',
        'A proxy MAY keep charlie, but it MUST NOT share it.',
      ]),
      section('2.2', 'Retrying', [
        'Before retrying, a client SHOULD:',
        { kind: 'list_item', text: 'wait for delta;', depth: 1 },
        { kind: 'list_item', text: 'ask echo.', depth: 1 },
      ]),
      section('3', 'Servers', [
        'Keeping foxtrot in a cache is OPTIONAL.',
        'A server SHALL send golf.',
      ]),
      section('3.1', 'Quotas', ['A limit on hotel is RECOMMENDED.']),
      section('4', 'History', ['There are no rules in here.']),
    ],
    more,
  );

const start = (text = RULES()) => startTools(alone(text));
/** The word that each requirement of a result has to itself. */
const marks = (got: Got) =>
  texts(got).map((text) => /alpha|bravo|charlie|delta|echo|foxtrot|golf|hotel/.exec(text)?.[0]);
const ALL = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel'];

describe('a requirement', () => {
  it('counts only the words defined by a single NIST glossary row', async () => {
    const quote = 'Shall\nA requirement that must be fulfilled. Shall may be coupled with not.';
    const sections = [
      section('1', 'Definitions', [
        { kind: 'definition', terms: ['Shall'], text: quote, page: 2 },
        'A client may wait. It shall reply.',
      ]),
    ];
    await start(textOf('RFC1', sections, documentNotices(sections, 'nist')));
    const { s } = await list({ document: 'RFC 1' });
    expect(s.convention).toMatchObject({ declared: true, quote, lowercase_counts: true });
    expect(s.statements).toMatchObject([{ basis: 'keyword', keywords: ['shall'] }]);
    expect(s.not_listed).toContainEqual(expect.objectContaining({ reason: 'lowercase_keywords' }));
  });
  it('has its words, what it asks for, where it stands, and the way the document defines its keywords', async () => {
    await start();

    const { notice, s, text } = await list({ document: 'RFC 1', sections: ['2.2', '2.1'] });

    expect(notice).toEqual([]);
    const { documents, ...rest } = s;
    expect(documents.map(({ id }) => id)).toEqual(['RFC1']);
    const caching = {
      section: '2.1',
      heading: 'Caching',
      basis: 'keyword',
      context: [],
      url: 'https://text.test/#section-2.1',
    };
    const retrying = {
      section: '2.2',
      heading: 'Retrying',
      basis: 'keyword',
      context: ['Before retrying, a client SHOULD:'],
      keywords: ['SHOULD'],
      strength: 'should',
      url: 'https://text.test/#section-2.2',
    };
    expect(rest).toEqual({
      document: 'RFC1',
      version: '2020-01-01',
      total: 5,
      total_unfiltered: 8,
      counts: { must: 1, must_not: 1, should: 2, should_not: 1, may: 0 },
      convention: {
        declared: true,
        quote: KEY_WORDS,
        url: 'https://text.test/#section-1',
        lowercase_counts: false,
      },
      statements: [
        {
          ...caching,
          text: 'A client MUST cache alpha.',
          strength: 'must',
          keywords: ['MUST'],
          anchor: 'section-2.1-1',
          url: 'https://text.test/#section-2.1-1',
        },
        {
          ...caching,
          text: 'A client SHOULD NOT cache bravo.',
          strength: 'should_not',
          keywords: ['SHOULD NOT'],
        },
        {
          ...caching,
          text: 'A proxy MAY keep charlie, but it MUST NOT share it.',
          strength: 'must_not',
          keywords: ['MAY', 'MUST NOT'],
        },
        { ...retrying, text: 'wait for delta;' },
        { ...retrying, text: 'ask echo.' },
      ],
      not_listed: [],
      not_found: [],
    });
    expect(text.split('\n').slice(0, 18)).toEqual([
      'document: `RFC1` · version: 2020-01-01 · total: 5 · total_unfiltered: 8',
      '',
      'counts: 1 must, 1 must_not, 2 should, 1 should_not, 0 may',
      '',
      'convention declared: true · lowercase_counts: false · [where it says so](<https://text.test/#section-1>)',
      '',
      "convention quote: the document's own words",
      '```',
      KEY_WORDS,
      '```',
      '',
      '§ `2.1`: [Caching](<https://text.test/#section-2.1-1>) · strength: must · keywords: `MUST` · basis: keyword · anchor: `section-2.1-1`',
      '',
      'statement',
      '```',
      'A client MUST cache alpha.',
      '```',
      '',
    ]);
  });

  it('says why it counts, and what its publisher calls it', async () => {
    const lists: FakeLists = {
      ...alone(
        textOf(
          'RFC1',
          [
            section('1', 'Rules', [
              { text: 'You MUST tag.', keywords: ['MUST'] },
              { text: 'You MUST match.' },
              {
                text: 'You MUST count.',
                requirements: [{ id: 'MQTT-3.1.0-2', text: 'You MUST count.' }],
              },
            ]),
          ],
          { convention: CAPITALS },
        ),
      ),
      nist: {
        bodies: ['nist'],
        entries: [listed('nist', 'SP800-53r5', 'Security and Privacy Controls', { version: '5' })],
        texts: {
          'SP800-53r5': textOf('SP800-53r5', [
            section(
              'ac-1',
              'Policy',
              [
                {
                  text: 'Review the policy [Assignment: organization-defined frequency].',
                  ids: ['ac-1_smt.a'],
                  requirements: [
                    {
                      id: 'ac-1_smt.a',
                      text: 'Review the policy [Assignment: organization-defined frequency].',
                    },
                  ],
                },
              ],
              { profiles: ['low', 'high'] },
            ),
          ]),
        },
      },
      w3c: {
        bodies: ['w3c'],
        entries: [listed('w3c', 'WCAG22', 'WCAG 2.2')],
        texts: {
          WCAG22: textOf('WCAG22', [
            section('1.4.11', 'Non-text Contrast', ['A ratio of 3:1.', 'Except for logos.'], {
              conformanceLevel: 'AA',
              profiles: ['AA', 'AAA'],
            }),
          ]),
        },
      },
    };
    await startTools(lists);

    const facts = ({ s }: Got) =>
      s.statements.map(({ basis, keywords, level, requirement_id, strength, text }) => ({
        text,
        basis,
        strength,
        keywords,
        ...(level && { level }),
        ...(requirement_id && { requirement_id }),
      }));
    const must = { strength: 'must', keywords: ['MUST'] };
    expect(facts(await list({ document: 'RFC 1' }))).toEqual([
      { ...must, text: 'You MUST tag.', basis: 'marked' },
      { ...must, text: 'You MUST match.', basis: 'keyword' },
      { ...must, text: 'You MUST count.', basis: 'numbered', requirement_id: 'MQTT-3.1.0-2' },
    ]);
    const control = await list({ document: 'SP800-53r5' });
    expect(facts(control)).toEqual([
      {
        text: 'Review the policy [Assignment: organization-defined frequency].',
        basis: 'control',
        strength: 'must',
        keywords: [],
        requirement_id: 'ac-1_smt.a',
      },
    ]);
    const criterion = await list({ document: 'WCAG22' });
    expect(facts(criterion)).toEqual([
      {
        text: 'A ratio of 3:1.\nExcept for logos.',
        basis: 'success_criterion',
        strength: 'must',
        keywords: [],
        level: 'AA',
        requirement_id: '1.4.11',
      },
    ]);
    // Neither says what must means, and neither has to: their basis says why they count.
    for (const { notice, s } of [control, criterion]) {
      expect(s.convention).toEqual({ declared: false, lowercase_counts: true });
      expect(notice.join()).not.toContain('does not say what must');
    }
  });

  it('is said to use its words in ordinary prose where the document defines none', async () => {
    const prose = section('1', 'Rules', ['A host must listen.', 'It should answer.']);
    await start(textOf('RFC1', [prose]));
    const got = await list({ document: 'RFC 1' });
    expect(got.s.statements.map(({ basis }) => basis)).toEqual(['undeclared', 'undeclared']);
    expect(got.s.convention).toEqual({ declared: false, lowercase_counts: true });
    expect(got.notice).toEqual([
      'RFC1 does not say what must, shall, or should mean. These sentences use the words in ordinary prose.',
    ]);
  });

  it('is told from those that count for another reason, on whichever page they are', async () => {
    const tagged = { text: 'A host MUST listen.', keywords: ['MUST'] };
    await start(textOf('RFC1', [section('1', 'Rules', [tagged, 'It should answer.'])]));
    const notice = [
      'RFC1 does not say what must, shall, or should mean. Those whose basis is undeclared use the words in ordinary prose.',
    ];
    const first = await list({ document: 'RFC 1', limit: 1 });
    expect(first.s.statements.map(({ basis }) => basis)).toEqual(['marked']);
    expect(first.notice).toEqual(notice);
    // Nothing that fits this call is undeclared.
    expect((await list({ document: 'RFC 1', keywords: ['MUST'] })).notice).toEqual([]);
  });

  it('counts in lowercase too where the document says so', async () => {
    const quote = 'The words "must" and "may" are requirements in any case.';
    const convention: KeywordConvention = { ...CAPITALS, quote, caseRule: 'any' };
    const text = (rule: KeywordConvention) =>
      textOf('RFC1', [section('1', 'Rules', ['You must alpha.', 'You MAY bravo.'])], {
        convention: rule,
      });
    await start(text(convention));
    const both = await list({ document: 'RFC 1' });
    expect(marks(both)).toEqual(['alpha', 'bravo']);
    expect(both.s.convention).toMatchObject({ declared: true, quote, lowercase_counts: true });
  });

  it('has the link that lands closest to it', async () => {
    const url = 'https://nvlpubs.test/sp.pdf';
    const pdf = textOf(
      'RFC1',
      [
        section(
          '1',
          'All',
          [
            { text: 'You MUST alpha.', page: 7 },
            { text: 'You MUST bravo.', page: 9 },
            { text: 'You MUST charlie.', page: 9, anchor: 'p-3' },
          ],
          { url: `${url}#page=7` },
        ),
        section('2', 'More', [{ text: 'You MUST delta.', page: 12 }], { url }),
      ],
      { convention: CAPITALS },
    );
    await start(pdf);
    const { notice, s } = await list({ document: 'RFC 1' });
    expect(s.statements.map((row) => [row.page, row.url])).toEqual([
      [7, `${url}#page=7`],
      [9, `${url}#page=9`],
      [9, `${url}#p-3`],
      [12, url],
    ]);
    expect(s.documents[0]?.extracted_from).toBe('pdf');
    expect(notice).toEqual([
      'The text of RFC1 was extracted from a PDF. Check pages 7, 9, and 12 of the file before quoting a table, a formula, or a line break.',
    ]);
    // Only the pages of what this page of the result shows.
    expect((await list({ document: 'RFC 1', limit: 1 })).notice[0]).toContain('Check page 7 of');
  });

  it('is warned of when its words, or those that introduce it, could not all be read', async () => {
    const blocks = [
      { text: 'Clients with a \ufffd MUST:', page: 2 },
      { kind: 'list_item' as const, text: 'stop.', depth: 1, page: 3 },
      { text: 'Others MAY go on.', page: 4 },
    ];
    await start(textOf('RFC1', [section('1', 'All', blocks)], { convention: CAPITALS }));
    const { notice, s } = await list({ document: 'RFC 1', keywords: ['MUST'] });
    expect(s.statements).toMatchObject([
      { text: 'stop.', context: ['Clients with a \ufffd MUST:'], page: 3 },
    ]);
    expect(notice).toContain(
      'Some characters on page 3 of RFC1 could not be read. Open the link to see them.',
    );
    expect((await list({ document: 'RFC 1', keywords: ['MAY'] })).notice.join()).not.toContain(
      'Some characters',
    );
  });
});

describe('contains', () => {
  it('takes one word in quotes as it is written, and says what that leaves out', async () => {
    await start(
      textOf('RFC1', [
        section('1', 'Rules', [
          'Servers MUST validate the Origin header.',
          'An ORIGIN MUST be sent.',
          'The original request MUST be kept.',
          'Requests originating here MAY fail.',
        ]),
      ]),
    );
    const forms = await list({ document: 'RFC 1', contains: 'Origin' });
    expect(forms.s.total).toBe(4);
    expect(forms.notice.join(' ')).not.toContain('another form');
    const exact = await list({ document: 'RFC 1', contains: '"origin"' });
    expect(texts(exact)).toEqual([
      'Servers MUST validate the Origin header.',
      'An ORIGIN MUST be sent.',
    ]);
    expect(exact.notice).toContain(
      '2 more statements that fit this call have another form of "origin". Without the quotes they are listed too.',
    );
    const phrase = await list({ document: 'RFC 1', contains: '"original requests"' });
    expect(texts(phrase)).toEqual(['The original request MUST be kept.']);
    const none = await list({ document: 'RFC 1', contains: '"origins"' });
    expect(none.s.total).toBe(0);
    expect(none.notice).toContain(
      '4 more statements that fit this call have another form of "origins". Without the quotes they are listed too.',
    );
  });

  it.each([
    ['cache', ['alpha', 'bravo', 'foxtrot']],
    ['Caching', ['alpha', 'bravo', 'foxtrot']],
    // In the sentence that introduces the list.
    ['retry', ['delta', 'echo']],
    ['retrying delta', ['delta']],
    ['client cached', ['alpha', 'bravo']],
    ['client foxtrot', []],
    ['"cache alpha"', ['alpha']],
    ['"alpha cache"', []],
    // Words that stand in nearly every sentence are not looked for, except in a phrase.
    ['the cache of a client', ['alpha', 'bravo']],
    ['"a cache"', ['foxtrot']],
    // The heading of a section is no part of its requirements.
    ['quotas', []],
  ])('%j finds %j', async (contains, found) => {
    await start();
    const got = await list({ document: 'RFC 1', contains });
    expect(marks(got)).toEqual(found);
    expect([got.s.total, got.s.total_unfiltered]).toEqual([found.length, 8]);
  });

  it.each([
    ['quotation marks and an apostrophe', '“client’s cache”', '"client\'s cache"', ['Three']],
    ['an apostrophe', 'client’s cache', "client's cache", ['Three', 'Four']],
    ['an en dash', 'Zürich–Bern', 'Zürich-Bern', ['One']],
    ['a hyphen that does not break', 'Zürich\u2011Bern', 'Zürich-Bern', ['One']],
    ['accents of the other form', 'Zu\u0308rich', 'Zürich', ['One', 'Two']],
    ['no accents', 'zurich', 'Zürich', ['One', 'Two']],
    ['the white space of a page', '\u00a0Zürich\u00a0\n', 'Zürich', ['One', 'Two']],
  ])('finds with %s what it finds without', async (_what, pasted, plain, found) => {
    const rules = [
      'One MUST go by Zürich-Bern.',
      'Two MUST see Zu\u0308rich.',
      'Three MUST keep the client\u2019s cache.',
      'Four MUST let a client empty its cache.',
    ];
    await start(textOf('RFC1', [section('1', 'All', rules)], { convention: CAPITALS }));
    for (const contains of [plain, pasted]) {
      const got = await list({ document: 'RFC 1', contains });
      expect(texts(got).map((text) => text.split(' ')[0])).toEqual(found);
    }
  });

  it('says which signs and which words it did not look for', async () => {
    await start();
    const said = async (contains: string) => {
      const got = await list({ document: 'RFC 1', contains });
      return [marks(got), got.notice];
    };
    expect(await said('cache §')).toEqual([
      ['alpha', 'bravo', 'foxtrot'],
      ['"§" has no letter or digit to look for, so it was left out of contains.'],
    ]);
    expect(await said('§ alpha § — "…"')).toEqual([
      ['alpha'],
      ['"§", "—", and "…" have no letter or digit to look for, so they were left out of contains.'],
    ]);
    const words = Array.from({ length: 15 }, () => 'cache');
    // A repeated word counts once.
    expect(await said(['alpha', ...words, 'client'].join(' '))).toEqual([['alpha'], []]);
  });

  it('uses 16 words and names the others', async () => {
    const words = Array.from({ length: 18 }, (_, i) => `word${i + 1}`);
    const rule = `You MUST say ${words.slice(0, 16).join(' ')}.`;
    await start(textOf('RFC1', [section('1', 'All', [rule])], { convention: CAPITALS }));
    const said = async (count: number) => {
      const got = await list({ document: 'RFC 1', contains: words.slice(0, count).join(' ') });
      return [got.s.total, got.notice];
    };
    expect(await said(16)).toEqual([1, []]);
    expect(await said(18)).toEqual([
      1,
      ['Only the first 16 words of contains were used. Left out: word17 word18'],
    ]);
  });

  it('is refused when there is nothing in it to look for', async () => {
    const world = await start();
    expect(
      await refusal(standardsListRequirements, { document: 'RFC 1', contains: '— §' }),
    ).toEqual({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'invalid_input',
      message: 'contains has no word to look for: — §',
      hint: 'Give contains a word with letters or digits, or leave it out.',
    });
    expect(world.asked).toEqual([]);
  });
});

describe('keywords', () => {
  it.each([
    [['MUST'], ['alpha', 'golf']],
    [['MUST NOT'], ['charlie']],
    [['SHOULD'], ['delta', 'echo', 'hotel']],
    [['SHOULD NOT'], ['bravo']],
    // A sentence with MUST NOT and MAY is found by both.
    [['MAY'], ['charlie', 'foxtrot']],
    [
      ['MUST NOT', 'MAY'],
      ['charlie', 'foxtrot'],
    ],
    [['MUST', 'MUST NOT', 'SHOULD', 'SHOULD NOT', 'MAY'], ALL],
  ] satisfies [Input['keywords'], string[]][])('%j finds %j', async (keywords, found) => {
    await start();
    const got = await list({ document: 'RFC 1', keywords });
    expect(marks(got)).toEqual(found);
  });

  it.each([
    [['SHALL'], ['alpha', 'golf']],
    [['Required'], ['alpha', 'golf']],
    [['must_not'], ['charlie']],
    [['shall  not'], ['charlie']],
    [['RECOMMENDED'], ['delta', 'echo', 'hotel']],
    [['not recommended'], ['bravo']],
    [['optional'], ['charlie', 'foxtrot']],
    ['MAY', ['charlie', 'foxtrot']],
    ['shall, should not', ['alpha', 'bravo', 'golf']],
    ['["MUST NOT", "", "SHALL NOT"]', ['charlie']],
    [[], ALL],
    ['  ', ALL],
  ])('takes %j for the keywords it stands for', async (keywords, found) => {
    await start();
    const got = await list({ document: 'RFC 1', keywords: keywords as Input['keywords'] });
    expect(marks(got)).toEqual(found);
  });

  it('refuses a word that is none', async () => {
    const world = await start();
    const input = { document: 'RFC 1', keywords: ['MIGHT'] } as unknown as Input;
    const { code, message } = await refusal(standardsListRequirements, input);
    expect(code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(message).toContain('keywords');
    expect(world.asked).toEqual([]);
  });

  it('goes by what a sentence says as a whole when it has one keyword', async () => {
    const sentences = ['A name is not generally REQUIRED: alpha.', 'A name is REQUIRED: bravo.'];
    await start(textOf('RFC1', [section('1', 'All', sentences)], { convention: CAPITALS }));
    expect(marks(await list({ document: 'RFC 1', keywords: ['MUST'] }))).toEqual(['bravo']);
    expect(marks(await list({ document: 'RFC 1', keywords: ['MAY'] }))).toEqual(['alpha']);
  });

  it('finds what has no keyword by what it asks for', async () => {
    await startTools(wcag());
    const found = async (keywords: Input['keywords']) =>
      (await list({ document: 'WCAG 2.2', keywords })).s.total;
    expect([await found(['MUST']), await found(['SHOULD'])]).toEqual([3, 0]);
  });
});

/** Three criteria, one of each level, and what stands around them. */
const wcag = (): FakeLists => ({
  w3c: {
    bodies: ['w3c'],
    entries: [
      listed('w3c', 'WCAG22', 'Web Content Accessibility Guidelines (WCAG) 2.2', {
        aliases: ['WCAG 2.2'],
        series: 'WCAG',
        seriesDefault: true,
        version: '2.2',
      }),
    ],
    texts: {
      WCAG22: textOf('WCAG22', [
        section('1', 'Perceivable', []),
        section('1.1.1', 'Non-text Content', ['Alternatives: alpha.'], {
          parent: '1',
          conformanceLevel: 'A',
          profiles: ['A', 'AA', 'AAA'],
        }),
        section('1.4.3', 'Contrast (Minimum)', ['Contrast: bravo.'], {
          parent: '1',
          conformanceLevel: 'AA',
          profiles: ['AA', 'AAA'],
        }),
        section('1.4.6', 'Contrast (Enhanced)', ['Contrast: charlie.'], {
          parent: '1',
          conformanceLevel: 'AAA',
          profiles: ['AAA'],
        }),
        section('4', 'Robust', []),
        section('4.1.1', 'Parsing (Obsolete and removed)', ['This was removed.'], {
          parent: '4',
          withdrawn: true,
        }),
        section('5', 'Conformance', ['Conformance to a standard MUST be claimed.']),
      ]),
    },
  },
});

describe('profile', () => {
  it.each([
    ['A', ['alpha']],
    ['AA', ['alpha', 'bravo']],
    ['AAA', ['alpha', 'bravo', 'charlie']],
    [' aa ', ['alpha', 'bravo']],
    ['', ['alpha', 'bravo', 'charlie']],
  ])('%j finds %j', async (profile, found) => {
    await startTools(wcag());
    const got = await list({ document: 'WCAG 2.2', profile: profile as Input['profile'] });
    expect(marks(got)).toEqual(found);
    expect(got.s.total_unfiltered).toBe(3);
  });

  it('is refused when the document has none of that name, with those it has', async () => {
    await startTools({ ...wcag(), ...alone(RULES()) });
    const hint = 'Pass one of these as profile, or leave it out: A, AA, AAA.';
    expect(
      await refusal(standardsListRequirements, { document: 'WCAG 2.2', profile: 'low' }),
    ).toEqual({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'invalid_input',
      message: 'WCAG22 has no profile low. It has A, AA, and AAA.',
      hint,
    });
    expect(await refusal(standardsListRequirements, { document: 'RFC 1', profile: 'A' })).toEqual({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'invalid_input',
      message: 'RFC1 has no profiles, so profile A selects nothing in it.',
      hint: 'Leave profile out. keywords and contains narrow the list of any document.',
    });
  });
});

describe('sections', () => {
  it.each([
    ['2.1', ['alpha', 'bravo', 'charlie']],
    // A heading without text stands for what is under it.
    ['2', ['alpha', 'bravo', 'charlie', 'delta', 'echo']],
    ['3', ['foxtrot', 'golf', 'hotel']],
    ['§ 3.1', ['hotel']],
    ['retrying', ['delta', 'echo']],
    // A paragraph stands for the section it is in.
    ['section-2.1-1', ['alpha', 'bravo', 'charlie']],
    ['RFC 1 §2.2', ['delta', 'echo']],
    ['https://www.rfc-editor.org/rfc/rfc1#section-2.2', ['delta', 'echo']],
  ])('%j holds %j', async (address, found) => {
    await start();
    const got = await list({ document: 'RFC 1', sections: [address] });
    expect(marks(got)).toEqual(found);
    expect(got.s.not_found).toEqual([]);
  });

  it('are each listed once, in the order of the document, with the one in the reference', async () => {
    await start();
    const got = await list({ document: 'RFC 1 §3.1', sections: ['2.2', '2', '2.2', '3.1'] });
    expect(marks(got)).toEqual(['alpha', 'bravo', 'charlie', 'delta', 'echo', 'hotel']);
  });

  it('that are not there are named with close ones, and what they require is said to be missing', async () => {
    await start();
    const got = await list({ document: 'RFC 1', sections: ['2.2', '2.3', 'Zebras'] });
    expect(marks(got)).toEqual(['delta', 'echo']);
    expect(got.s.not_found.map(({ reason, section: given }) => [given, reason])).toEqual([
      ['2.3', 'not_in_document'],
      ['Zebras', 'not_in_document'],
    ]);
    expect(got.notice).toEqual([
      '2 of the sections were not found, so their requirements are missing here. not_found names them.',
    ]);
    const near = got.s.not_found[0]?.nearest.map((each) => each.section) ?? [];
    expect(near).toContain('2.1');
    // What is offered can be asked for.
    const again = await list({ document: 'RFC 1', sections: near });
    expect(again.s.not_found).toEqual([]);

    const none = await list({ document: 'RFC 1', sections: ['2.3'] });
    expect(none.s).toMatchObject({ total: 0, total_unfiltered: 8, statements: [], not_listed: [] });
    expect(none.notice).toEqual([
      '1 of the sections was not found, so its requirements are missing here. not_found names it.',
      'No requirement statement in RFC1 fits this call. It has 8 in all. For any mention at all, use standards_search_sections with documents set to RFC1.',
    ]);
  });

  it('that name nothing are not taken for the whole document', async () => {
    await start();
    const { s } = await list({ document: 'RFC 1', sections: ['“”'] });
    expect(s).toMatchObject({
      total: 0,
      total_unfiltered: 8,
      not_found: [{ section: '“”', reason: 'not_in_document' }],
    });
  });

  it('are 200 at most, repeats not counted', async () => {
    await start();
    const many = Array.from({ length: 200 }, (_, i) => `${i + 1}`);
    const got = await list({ document: 'RFC 1', sections: [...many, '1', ''] });
    expect(marks(got)).toEqual(ALL);
    expect(got.s.not_found).toHaveLength(196);
    const input = { document: 'RFC 1', sections: [...many, '201'] };
    expect((await refusal(standardsListRequirements, input)).code).toBe(
      JsonRpcErrorCode.InvalidParams,
    );
  });
});

/** A document that has something of each kind which the list leaves out, in two sections of each. */
const GAPS = () =>
  textOf(
    'RFC1',
    [
      section('toc', 'Contents', ['1. What You MUST Do'], { number: 'toc', role: 'toc' }),
      section('1', 'Rules', [
        KEY_WORDS,
        'You MUST alpha.',
        'You ~~MUST bravo~~ rest. It must do.',
        { kind: 'note', informative: true, text: 'You SHOULD charlie. You MAY rest.' },
        { kind: 'code', text: 'name  ; MUST be delta' },
      ]),
      section('1.1', 'Steps', [
        { kind: 'list_item', text: 'Let echo be 1.', depth: 1, algorithm: true, marker: '1.' },
        { kind: 'list_item', text: 'Return echo.', depth: 1, algorithm: true, marker: '2.' },
        { kind: 'list_item', text: 'It MUST be foxtrot.', depth: 1, algorithm: true, marker: '3.' },
      ]),
      section('2', 'Example', ['A server MUST golf.'], { informative: true }),
      section('2.1', 'More', ['They may rest.', { kind: 'code', text: 'x = OPTIONAL' }]),
      section('A', 'Statements', ['You MUST alpha.'], { role: 'back-index' }),
    ],
    { convention: CAPITALS },
  );

const NOTES = {
  algorithm_steps:
    'Steps of an algorithm, which state requirements without a keyword. Read them with standards_get_sections.',
  informative_text:
    'Keyword sentences in sections, notes, and examples the document marks informative.',
  code_blocks:
    'Keywords inside code, grammar, or tables drawn in text, such as a comment that says a field MUST be present. Read these sections to check them.',
  lowercase_keywords:
    'Lowercase words that this document gives no special meaning, or that only describe a noun, as in "an optional name".',
  conformance_rules:
    'What a claim of conformance has to meet, stated outside the success criteria.',
  withdrawn: 'The publisher withdrew these and left them in place.',
  repeated_in_appendix: 'The same statements appear again in this appendix.',
  surrounding_text:
    'Keyword sentences in the paragraph that defines the keywords, and in contents, references, acknowledgements, and legal notices.',
};
const gap = (reason: keyof typeof NOTES, count: number, ...sections: string[]) => ({
  reason,
  count,
  note: NOTES[reason],
  ...(sections.length > 0 && { sections }),
});
const byReason = ({ s }: Got) => [...s.not_listed].sort((a, b) => (a.reason < b.reason ? -1 : 1));

describe('not_listed', () => {
  it('counts what the list leaves out, by reason, and says where that is', async () => {
    await start(GAPS());
    const got = await list({ document: 'RFC 1' });
    expect(marks(got)).toEqual(['alpha', 'foxtrot']);
    expect(byReason(got)).toEqual([
      gap('algorithm_steps', 2, '1.1'),
      gap('code_blocks', 2, '1', '2.1'),
      gap('informative_text', 3, '1', '2'),
      gap('lowercase_keywords', 2, '1', '2.1'),
      gap('repeated_in_appendix', 1, 'A'),
      gap('surrounding_text', 2, 'toc', '1'),
      gap('withdrawn', 1, '1'),
    ]);
    expect(got.notice).toEqual([]);
    // Each address can be read, and what it was said to have is there.
    for (const { count, sections } of got.s.not_listed) {
      const there = await read({ document: 'RFC 1', sections });
      expect(sectionIds(there)).toEqual(sections);
      expect(count).toBeGreaterThan(0);
    }
  });

  it('names the sections on the first page only, and counts on every page', async () => {
    await start(GAPS());
    const first = await list({ document: 'RFC 1', limit: 1 });
    const second = await list({ document: 'RFC 1', limit: 1, cursor: first.s.next_cursor });
    expect(marks(second)).toEqual(['foxtrot']);
    expect(first.s.not_listed.every(({ sections }) => sections !== undefined)).toBe(true);
    expect(second.s.not_listed).toHaveLength(7);
    expect(second.s.not_listed).toEqual(first.s.not_listed.map(({ sections: _, ...row }) => row));
  });

  it('covers the sections the call names, and does not go by its other filters', async () => {
    await start(GAPS());
    const under2 = [
      gap('code_blocks', 1, '2.1'),
      gap('informative_text', 1, '2'),
      gap('lowercase_keywords', 1, '2.1'),
    ];
    for (const more of [{}, { keywords: ['SHOULD NOT'] }] as const) {
      const got = await list({ document: 'RFC 1', sections: ['2'], ...more });
      expect(byReason(got)).toEqual(under2);
      const whole = await list({ document: 'RFC 1', ...more });
      expect(whole.s.not_listed).toHaveLength(7);
    }
  });

  it('says how much of it has the words of contains, and where', async () => {
    await start(GAPS());
    const got = await list({ document: 'RFC 1', contains: 'echo' });
    expect(got.s.total).toBe(0);
    expect(byReason(got)).toEqual([
      { ...gap('algorithm_steps', 2), count_with_words: 2, sections: ['1.1'] },
      { ...gap('code_blocks', 2), count_with_words: 0 },
      { ...gap('informative_text', 3), count_with_words: 0 },
      { ...gap('lowercase_keywords', 2), count_with_words: 0 },
      { ...gap('repeated_in_appendix', 1), count_with_words: 0 },
      { ...gap('surrounding_text', 2), count_with_words: 0 },
      { ...gap('withdrawn', 1), count_with_words: 0 },
    ]);
    expect(got.notice[0]).toContain(
      'not_listed names what this list cannot show, and 2 of its algorithm_steps have these words: read the sections it names.',
    );
    expect(got.text).toContain('count_with_words: 2');

    const one = await list({ document: 'RFC 1', contains: 'delta', sections: ['1'] });
    expect(one.notice[0]).toContain('and 1 of its code_blocks has these words');
    const both = await list({ document: 'RFC 1', contains: 'alpha' });
    expect(byReason(both).find(({ reason }) => reason === 'repeated_in_appendix')).toEqual({
      ...gap('repeated_in_appendix', 1),
      count_with_words: 1,
      sections: ['A'],
    });
  });

  // `required` is a value of an enumeration here (WebAuthn #enum-residentKeyRequirement), and no keyword that the document defines.
  it('does not have the rule for a value that is called as a keyword is', async () => {
    const value = (term: string) => ({
      kind: 'definition' as const,
      terms: [term],
      text: `${term}\nThe client MUST return an error for ${term}.`,
    });
    const values = section('1', 'Values', [value('preferred'), value('required')]);
    await start(textOf('RFC1', [values], { convention: CAPITALS }));
    expect(texts(await list({ document: 'RFC 1' }))).toEqual([
      'The client MUST return an error for preferred.',
      'The client MUST return an error for required.',
    ]);
  });

  it('has what WCAG asks of a claim, and the criteria it withdrew', async () => {
    await startTools(wcag());
    const expected = [gap('conformance_rules', 1, '5'), gap('withdrawn', 1, '4.1.1')];
    expect(byReason(await list({ document: 'WCAG 2.2' }))).toEqual(expected);
    expect(byReason(await list({ document: 'WCAG 2.2', profile: 'A' }))).toEqual(expected);
    // Withdrawn, so that it requires nothing, and nobody is told that it never was there.
    const parsing = await list({ document: 'WCAG 2.2 §4.1.1' });
    expect(parsing.s).toMatchObject({ total: 0, not_found: [] });
    expect(parsing.s.not_listed).toEqual([gap('withdrawn', 1, '4.1.1')]);
    expect(parsing.notice).toEqual([
      'No requirement statement in WCAG22 fits this call. It has 3 in all. not_listed names what this list cannot show. For any mention at all, use standards_search_sections with documents set to WCAG22.',
    ]);
  });
});

describe('an empty list', () => {
  const GAPS_SILENT =
    'not_listed counts what this list cannot show, and nothing there has these words. ';
  const SEARCH =
    'For any mention at all, use standards_search_sections with documents set to RFC1.';

  it('says how many there are, and that a search finds any mention', async () => {
    await start();
    await stock('RFC1');
    const got = await list({ document: 'RFC 1', contains: 'rules' });
    expect(got.s).toMatchObject({ total: 0, total_unfiltered: 8, statements: [] });
    expect(got.s.counts).toEqual({ must: 0, must_not: 0, should: 0, should_not: 0, may: 0 });
    expect(got.notice).toEqual([
      `No requirement statement in RFC1 contains "rules". It has 8 in all. ${GAPS_SILENT}${SEARCH}`,
    ]);
    const documents = /documents set to (\S+)\.$/.exec(got.notice[0] ?? '')?.[1] ?? '';
    const found = await call(standardsSearchSections, { query: 'rules', documents: [documents] });
    expect(found.s.results.map((row) => row.section)).toEqual(['4']);
  });

  it('points to what it cannot show', async () => {
    await start(GAPS());
    const got = await list({ document: 'RFC 1', contains: 'delta' });
    expect(got.notice).toEqual([
      `No requirement statement in RFC1 contains "delta". It has 2 in all. not_listed names what this list cannot show, and 1 of its code_blocks has these words: read the sections it names. ${SEARCH}`,
    ]);
    expect(got.s.not_listed).toContainEqual({
      ...gap('code_blocks', 2, '1'),
      count_with_words: 1,
    });
  });

  it('says which of the words alone would find something', async () => {
    await start();
    const got = await list({ document: 'RFC 1', contains: 'cache golf zebra' });
    expect(got.notice).toEqual([
      `No requirement statement in RFC1 contains "cache golf zebra". It has 8 in all. ${GAPS_SILENT}${SEARCH}`,
      '3 contain "cache".',
      '1 contains "golf".',
    ]);
    expect((await list({ document: 'RFC 1', contains: 'cache' })).s.total).toBe(3);
    // Within what the other filters leave.
    const should = await list({ document: 'RFC 1', contains: 'cache golf', keywords: ['MAY'] });
    expect(should.notice.slice(1)).toEqual([
      '1 contains "cache".',
      'Without contains there are 2.',
    ]);
  });

  it('says which filter to leave out, and what there is without it', async () => {
    await start();
    const input: Input = {
      document: 'RFC 1',
      contains: 'cache',
      sections: ['3'],
      keywords: ['MUST'],
    };
    const got = await list(input);
    expect(got.notice).toEqual([
      `No requirement statement in RFC1 that fits the rest of this call contains "cache". It has 8 in all. ${SEARCH}`,
      'Without sections there is 1.',
      'Without contains there is 1.',
      'Without keywords there is 1.',
    ]);
    expect(marks(await list({ ...input, sections: undefined }))).toEqual(['alpha']);
    expect(marks(await list({ ...input, contains: undefined }))).toEqual(['golf']);
    expect(marks(await list({ ...input, keywords: undefined }))).toEqual(['foxtrot']);

    // The address stands in the reference, and nothing is called contains.
    const other = await list({ document: 'RFC 1 §3.1', keywords: ['SHOULD NOT', 'MUST'] });
    expect(other.notice).toEqual([
      `No requirement statement in RFC1 fits this call. It has 8 in all. ${SEARCH}`,
      'Without the section in document there are 3.',
      'Without keywords there is 1.',
    ]);
  });

  it('names a profile like any filter', async () => {
    await startTools(wcag());
    const { notice } = await list({ document: 'WCAG 2.2', profile: 'A', contains: 'contrast' });
    expect(notice.slice(1)).toEqual([
      'Without contains there is 1.',
      'Without profile there are 2.',
    ]);
  });

  it('says what each filter finds when leaving out one does not help', async () => {
    await start();
    const { notice } = await list({
      document: 'RFC 1',
      contains: 'zebra',
      sections: ['2.2'],
      keywords: ['MAY'],
    });
    expect(notice.slice(1)).toEqual([
      'Leaving out one filter does not help. By itself, sections finds 2, contains finds 0, and keywords finds 2.',
    ]);
  });

  it('says of a document without any that this method finds none', async () => {
    const plain = section('1', 'Story', ['Nothing is asked of you.']);
    await start(textOf('RFC1', [plain], { convention: CAPITALS }));
    for (const more of [
      {},
      { contains: 'asked' },
      { keywords: ['MUST'], sections: ['1'] },
    ] as const) {
      const { notice, s } = await list({ document: 'RFC 1', ...more });
      expect(s.total_unfiltered).toBe(0);
      expect(notice).toEqual([
        `No sentence of RFC1 is one that this method lists as a requirement. ${SEARCH}`,
      ]);
    }
  });
});

/** Seventeen requirements in two sections, and a line of prose between any two. */
const MANY = (count = 17) =>
  textOf(
    'RFC1',
    ['1', '2'].map((id) =>
      section(
        id,
        `Part ${id}`,
        Array.from({ length: count }, (_, i) => i + 1)
          .filter((n) => (n <= count / 2 ? '1' : '2') === id)
          .flatMap((n) => [`Rule ${n} MUST hold.`, 'It is so.']),
      ),
    ),
    { convention: CAPITALS },
  );

describe('a walk', () => {
  it.each([
    [1, 17],
    [7, 3],
    [16, 2],
    [17, 1],
  ])('with a limit of %d takes %d pages and gives each requirement once', async (limit, pages) => {
    await start(MANY());
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 1; page <= pages; page++) {
      const got = await list({ document: 'RFC 1', limit, cursor });
      expect(got.s.total).toBe(17);
      expect(got.s.counts?.must).toBe(17);
      seen.push(...texts(got));
      cursor = got.s.next_cursor;
      expect(cursor === undefined, `page ${page}`).toBe(page === pages);
    }
    expect(seen).toEqual(Array.from({ length: 17 }, (_, i) => `Rule ${i + 1} MUST hold.`));
  });

  it('goes on under the filters it began with, with another limit and blanks for the rest', async () => {
    await start(MANY());
    const input: Input = { document: 'RFC 1', contains: 'rule', sections: ['2'], limit: 2 };
    const first = await list(input);
    const cursor = ` ${first.s.next_cursor}\n`;
    const second = await list({
      ...input,
      cursor,
      limit: 3,
      version: ' ',
      keywords: [],
      profile: '' as 'A',
    });
    expect([...texts(first), ...texts(second)]).toEqual(
      [9, 10, 11, 12, 13].map((n) => `Rule ${n} MUST hold.`),
    );
  });

  it('is refused with a cursor that is not its own', async () => {
    await start(MANY());
    const input: Input = { document: 'RFC 1', limit: 5 };
    const cursor = (await list(input)).s.next_cursor ?? '';
    const sections = await call(standardsGetSections, { document: 'RFC 1', limit: 5 });
    const flipped = `${cursor.slice(0, 20)}${cursor[20] === 'A' ? 'B' : 'A'}${cursor.slice(21)}`;
    const damaged = 'The cursor is damaged: it is not as an earlier result gave it.';
    const other = 'The cursor was made with other arguments. Only limit can change between pages.';
    const cases: [Partial<Input>, string][] = [
      [{ cursor: 'abc' }, damaged],
      [{ cursor: flipped }, damaged],
      [{ cursor: cursor.slice(0, -4) }, damaged],
      [
        { cursor: sections.s.next_cursor },
        'The cursor was made by another tool, not by standards_list_requirements.',
      ],
      [{ cursor, document: 'RFC1' }, other],
      [{ cursor, contains: 'rule' }, other],
      [{ cursor, keywords: ['MUST'] }, other],
      [{ cursor, sections: ['1'] }, other],
      [{ cursor, version: '2020-01-01' }, other],
      [{ cursor, profile: 'A' }, other],
    ];
    for (const [change, message] of cases) {
      expect(await refusal(standardsListRequirements, { ...input, ...change })).toEqual({
        code: JsonRpcErrorCode.InvalidParams,
        reason: 'invalid_cursor',
        message,
        hint: GENERAL_HINTS.invalid_cursor,
      });
    }
    // The hint is right: without the cursor the call starts again.
    expect(texts(await list(input))[0]).toBe('Rule 1 MUST hold.');
  });
});

describe('limit', () => {
  const lowered = (asked: string) => [
    `limit ${asked} was lowered to 2000, the most one call returns.`,
  ];
  it.each<[unknown, number, string[]]>([
    [undefined, 50, []],
    ['', 50, []],
    ['7', 7, []],
    [2000, 2000, []],
    [2001, 2000, lowered('2001')],
    [1e20, 2000, lowered('100000000000000000000')],
  ])('of %j gives as many, 50 unless given, and 2000 at most', async (limit, rows, said) => {
    await start(MANY(2001));
    const { notice, s } = await list({ document: 'RFC 1', limit: limit as number });
    expect(s.total).toBe(2001);
    expect([s.statements.length, notice]).toEqual([rows, said]);
    expect(s.next_cursor).toBeDefined();
  });

  it.each([0, -3, 1.5, Number.NaN, 'many'])('cannot be %j', async (limit) => {
    const world = await start();
    const input = { document: 'RFC 1', limit } as unknown as Input;
    const { code, message } = await refusal(standardsListRequirements, input);
    expect(code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(message).toContain('limit');
    expect(world.asked).toEqual([]);
  });
});
