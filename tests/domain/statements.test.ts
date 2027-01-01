/**
 * @fileoverview What a document requires and defines, over short passages of real standards: sentences, lists, tables, numbered requirements, controls, and success criteria, with a count of everything left out.
 * @module tests/domain/statements
 */

import { describe, expect, it } from 'vitest';
import type {
  Block,
  BlockKind,
  KeywordConvention,
  ParsedDocument,
  ParsedSection,
  Statement,
} from '../../src/domain/model.js';
import {
  countLeftOut,
  documentDefinitions,
  extractStatements,
} from '../../src/domain/statements.js';

const BCP14: KeywordConvention = {
  quote:
    'The key words "MUST", "MUST NOT", "SHOULD", "MAY", and "OPTIONAL" are to be interpreted as described in BCP 14.',
  url: 'https://www.example.org/spec#conventions',
  caseRule: 'upper',
};

const block =
  (kind: BlockKind) =>
  (text: string, more: Partial<Block> = {}): Block => ({ kind, text, ...more });
const paragraph = block('paragraph');
const note = block('note');
const code = block('code');
const item = (text: string, depth = 1, more: Partial<Block> = {}): Block => ({
  kind: 'list_item',
  text,
  depth,
  ...more,
});
const definition = (terms: string[], description: string, more: Partial<Block> = {}): Block => ({
  kind: 'definition',
  text: [...terms, description].join('\n'),
  terms,
  ...more,
});
const table = (headerRows: number, ...rows: string[][]): Block => ({
  kind: 'table',
  text: rows.map((cells) => cells.join('\t')).join('\n'),
  headerRows,
});
const section = (
  id: string,
  blocks: Block[],
  more: Partial<ParsedSection> = {},
): ParsedSection => ({
  id,
  heading: `Section ${id}`,
  level: 1,
  informative: false,
  role: 'body',
  url: `https://www.example.org/spec#section-${id}`,
  blocks,
  ...more,
});
const documentOf = (sections: ParsedSection[], convention?: KeywordConvention): ParsedDocument => ({
  entryId: 'SPEC',
  version: '1',
  isLatest: true,
  partial: false,
  stamp: { readAt: '2026-12-24T00:00:00Z' },
  sections,
  ...(convention && { convention }),
});

const extract = (document: ParsedDocument) => {
  const { leftOut, statements } = extractStatements(document);
  return { statements, notListed: countLeftOut(leftOut) };
};
/** Reads one section under BCP 14. */
const read = (...blocks: Block[]) => extract(documentOf([section('1', blocks)], BCP14));
const row = ({ strength, keywords, context, text }: Statement) => [
  strength,
  keywords,
  context,
  text,
];
const rows = (...blocks: Block[]) => read(...blocks).statements.map(row);

describe('a sentence', () => {
  it('is a statement when it holds a keyword, and says where it stands', () => {
    const blocks = [
      paragraph(
        'A cache is a store. A cache MUST NOT reuse a stale response. It is OPTIONAL to warn.',
        {
          anchor: 'section-1-1',
          page: 7,
        },
      ),
    ];
    expect(read(...blocks)).toEqual({
      statements: [
        {
          text: 'A cache MUST NOT reuse a stale response.',
          context: [],
          keywords: ['MUST NOT'],
          strength: 'must_not',
          basis: 'keyword',
          sectionId: '1',
          anchor: 'section-1-1',
          page: 7,
        },
        {
          text: 'It is OPTIONAL to warn.',
          context: [],
          keywords: ['OPTIONAL'],
          strength: 'may',
          basis: 'keyword',
          sectionId: '1',
          anchor: 'section-1-1',
          page: 7,
        },
      ],
      notListed: [],
    });
  });

  it('is one statement with all of its keywords, as strict as the strictest', () => {
    expect(rows(paragraph('A client MAY retry, but SHOULD wait, and MUST\nNOT flood.'))).toEqual([
      [
        'must_not',
        ['MAY', 'SHOULD', 'MUST NOT'],
        [],
        'A client MAY retry, but SHOULD wait, and MUST\nNOT flood.',
      ],
    ]);
  });

  it('counts in either case where the document declares nothing', () => {
    const { statements, notListed } = extract(
      documentOf([
        section('1', [
          paragraph('You must have a blank line. An optional title may follow. It is code.'),
        ]),
      ]),
    );
    expect(statements.map((s) => [s.basis, ...row(s)])).toEqual([
      ['undeclared', 'must', ['must'], [], 'You must have a blank line.'],
      ['undeclared', 'may', ['may'], [], 'An optional title may follow.'],
    ]);
    expect(notListed).toEqual([{ reason: 'lowercase_keywords', count: 1, sections: ['1'] }]);
  });

  it('counts lowercase words, not sentences, where the document reads capitals only', () => {
    const { statements, notListed } = read(
      paragraph('It must go or may stay. It MUST stop, and you should too.'),
    );
    expect(statements.map(row)).toEqual([
      ['must', ['MUST'], [], 'It MUST stop, and you should too.'],
    ]);
    expect(notListed).toEqual([{ reason: 'lowercase_keywords', count: 3, sections: ['1'] }]);
  });

  it('takes a word that a convention without a rule on case does not name for prose', () => {
    const quote =
      'The keywords "shall", "should", and "can" are to be interpreted as in ISO Directive Part 2.';
    const { statements, notListed } = extract(
      documentOf(
        [
          section('1', [
            paragraph('Servers shall reject it. It may be required. Clients should ask.'),
          ]),
        ],
        { quote, url: '', caseRule: 'any' },
      ),
    );
    expect(statements.map(row)).toEqual([
      ['must', ['shall'], [], 'Servers shall reject it.'],
      ['should', ['should'], [], 'Clients should ask.'],
    ]);
    expect(notListed).toEqual([{ reason: 'lowercase_keywords', count: 2, sections: ['1'] }]);
  });

  it('is `marked` when the author tagged a keyword of it, in any case, once for each tag', () => {
    const { statements, notListed } = read(
      paragraph('A server must not send it. It MUST stop. Then it must not start.', {
        keywords: ['must not'],
      }),
      // Some authors tag the first word only.
      paragraph('It should not vary.', { keywords: ['should'] }),
    );
    expect(statements.map(({ basis, text }) => [basis, text])).toEqual([
      ['marked', 'A server must not send it.'],
      ['keyword', 'It MUST stop.'],
      ['marked', 'It should not vary.'],
    ]);
    expect(notListed).toEqual([{ reason: 'lowercase_keywords', count: 1, sections: ['1'] }]);
  });
});

describe('what a list leaves out', () => {
  it('counts every keyword that gives no statement, by reason and with its sections', () => {
    const sections = [
      section('front', [paragraph('Members SHOULD send comments.')], { role: 'front' }),
      section('toc', [item('MUST and MAY'), item('Scope')], { role: 'toc' }),
      section('1', [paragraph(`${BCP14.quote} A client MUST obey.`)]),
      section('2', [
        paragraph('In a note, it MUST. And it MAY.', { informative: true }),
        paragraph('A client MUST send "x".', { label: 'counter-example' }),
        paragraph('A client MUST ask.', { label: 'issue' }),
        code('x = 1 # MUST be 1\ny = 2 # MUST be 2'),
        code('x MUST y', { informative: true }),
        code('z = 3'),
        item('Let x be 1.', 1, { algorithm: true }),
        item('You must stop. Return x.', 1, { algorithm: true }),
        item('The caller MUST wait.', 1, { algorithm: true }),
      ]),
      section('3', [paragraph('Tools MAY differ. They do. They SHOULD.')], { informative: true }),
      section('4', [paragraph('All of it MUST go.')], { withdrawn: true }),
      section('5', [
        item('~~MUST throw when it is missing~~'),
        paragraph('Servers ~~MUST~~ SHOULD throw, and a client MAY.'),
      ]),
      section('6', [paragraph('A client MUST ask.')], { role: 'back-index' }),
      section('7', [paragraph('A client MUST ask.')], { role: 'changes' }),
      section('8', [paragraph('Bradner, "Words that MUST be read".')], { role: 'references' }),
      section('9', [paragraph('Copies MUST keep this notice.')], { role: 'boilerplate' }),
      section('10', [paragraph('We SHOULD thank all.')], { role: 'acknowledgements' }),
    ];
    const { statements, notListed } = extract(documentOf(sections, BCP14));
    expect(statements.map((s) => [s.sectionId, s.keywords, s.text])).toEqual([
      ['1', ['MUST'], 'A client MUST obey.'],
      ['2', ['MUST'], 'A client MUST ask.'],
      ['2', ['MUST'], 'The caller MUST wait.'],
      ['5', ['SHOULD', 'MAY'], 'Servers ~~MUST~~ SHOULD throw, and a client MAY.'],
      ['7', ['MUST'], 'A client MUST ask.'],
    ]);
    expect(notListed).toEqual([
      { reason: 'surrounding_text', count: 6, sections: ['front', 'toc', '1', '8', '9', '10'] },
      { reason: 'informative_text', count: 6, sections: ['2', '3'] },
      { reason: 'code_blocks', count: 1, sections: ['2'] },
      { reason: 'algorithm_steps', count: 2, sections: ['2'] },
      { reason: 'lowercase_keywords', count: 1, sections: ['2'] },
      { reason: 'withdrawn', count: 3, sections: ['4', '5'] },
      { reason: 'repeated_in_appendix', count: 1, sections: ['6'] },
    ]);
  });

  it('lists what stands before the first heading of a document without contents', () => {
    const front = section('front', [paragraph('The sender MUST name itself.')], { role: 'front' });
    expect(extract(documentOf([front], BCP14)).statements).toHaveLength(1);
    const withContents = documentOf([front, section('toc', [], { role: 'toc' })], BCP14);
    expect(extract(withContents)).toEqual({
      statements: [],
      notListed: [{ reason: 'surrounding_text', count: 1, sections: ['front'] }],
    });
  });

  it('counts the text that defines the keywords, wherever it stands', () => {
    // RFC 1122 § 1.3.2 gives each word a block, and its meaning the next.
    const blocks = [
      paragraph('In this document, the words that define each requirement are capitalized:'),
      item('"MUST"'),
      paragraph(
        'This word or the adjective "REQUIRED" means that the item is an absolute requirement.',
        {
          depth: 1,
        },
      ),
    ];
    const convention = { ...BCP14, quote: blocks.map(({ text }) => text).join('\n') };
    const rest = [
      // Two words of the quote by chance, in a cell of its own.
      item('"MUST'),
      definition(['MAY'], 'This word means that an item is truly OPTIONAL. One MAY leave it out.'),
      definition(['max-age'], 'The value MUST be a number.'),
    ];
    const { statements, notListed } = extract(
      documentOf([section('1', blocks), section('2', rest)], convention),
    );
    expect(statements.map((s) => [s.sectionId, s.text])).toEqual([
      ['2', '"MUST'],
      ['2', 'The value MUST be a number.'],
    ]);
    expect(notListed).toEqual([{ reason: 'surrounding_text', count: 5, sections: ['1', '2'] }]);
  });

  it('reads the struck part of a sentence as withdrawn, and only that', () => {
    const { statements, notListed } = read(
      paragraph('A ~~client MUST ask~~. A server MUST answer, and ~~MAY wait~~ close.'),
      // An operator, and an opening that nothing closes.
      paragraph('Write ~~ or ~~~ and it MUST stay. The ~~ MAY too.'),
      // White space inside: neither opens and closes a struck part.
      paragraph('Write a ~~ b, it MUST go c~~ d.'),
      paragraph('Write a ~~b, it MUST go c ~~ d.'),
    );
    expect(statements.map(({ keywords, text }) => [keywords, text])).toEqual([
      [['MUST'], 'A server MUST answer, and ~~MAY wait~~ close.'],
      [['MUST'], 'Write ~~ or ~~~ and it MUST stay.'],
      [['MAY'], 'The ~~ MAY too.'],
      [['MUST'], 'Write a ~~ b, it MUST go c~~ d.'],
      [['MUST'], 'Write a ~~b, it MUST go c ~~ d.'],
    ]);
    expect(notListed).toEqual([{ reason: 'withdrawn', count: 2, sections: ['1'] }]);
  });
});

describe('a list', () => {
  const clients = 'Clients MUST:';

  it('gives each item the keyword of the sentence that introduces it, which is then not listed', () => {
    expect(rows(paragraph(`It is short. ${clients}`), item('send A.'), item('send B.'))).toEqual([
      ['must', ['MUST'], [clients], 'send A.'],
      ['must', ['MUST'], [clients], 'send B.'],
    ]);
  });

  it('keeps an item that has a keyword as its own statement, with the introduction as context', () => {
    const introduction = 'A server closes when any of these is true:';
    expect(
      rows(paragraph(introduction), item('The client MUST NOT retry.'), item('It ended.')),
    ).toEqual([['must_not', ['MUST NOT'], [introduction], 'The client MUST NOT retry.']]);
  });

  it('takes both apart where the introduction and the item have one (OpenID Connect Core § 3.1.3.7)', () => {
    const introduction =
      'Clients MUST validate the ID Token in the Token Response in the following manner:';
    const decrypt = 'If the ID Token is encrypted, decrypt it. Use the registered keys.';
    const reject = 'If it is not encrypted, the RP SHOULD reject it.';
    expect(rows(paragraph(introduction), item(`${decrypt} ${reject}`), item(reject))).toEqual([
      ['must', ['MUST'], [introduction], decrypt],
      ['should', ['SHOULD'], [introduction], reject],
      ['should', ['SHOULD'], [introduction], reject],
    ]);
  });

  it('lists the introduction itself when no item takes its keyword', () => {
    const introduction = 'Servers MUST obey these:';
    expect(
      rows(paragraph(introduction), item('A client MAY ask.'), item('It SHOULD wait.')),
    ).toEqual([
      ['must', ['MUST'], [], introduction],
      ['may', ['MAY'], [introduction], 'A client MAY ask.'],
      ['should', ['SHOULD'], [introduction], 'It SHOULD wait.'],
    ]);
  });

  it('gives the items the last of its keywords, and lists it with the others (JSON-LD 1.1 § 9.15)', () => {
    const introduction =
      'The @context keyword MUST NOT be aliased, and MAY be used as a key in the following objects:';
    expect(rows(paragraph(introduction), item('Node objects'))).toEqual([
      ['must_not', ['MUST NOT'], [], introduction],
      ['may', ['MAY'], [introduction], 'Node objects'],
    ]);
  });

  it('keeps the keyword that describes a word of it, and passes on one that describes the items', () => {
    const given = 'To split a string, given an OPTIONAL separator:';
    expect(rows(paragraph(given), item('Let list be empty.'))).toEqual([
      ['may', ['OPTIONAL'], [], given],
    ]);
    const features = 'Servers have the following OPTIONAL features:';
    expect(rows(paragraph(features), item('Logging'))).toEqual([
      ['may', ['OPTIONAL'], [features], 'Logging'],
    ]);
  });

  it('gives nothing to the steps of an algorithm', () => {
    const introduction = 'To parse it, a client MUST run these steps:';
    const { statements, notListed } = read(
      paragraph(introduction),
      item('Let x be 1.', 1, { algorithm: true }),
      item('Return x.', 1, { algorithm: true }),
    );
    expect(statements.map(row)).toEqual([['must', ['MUST'], [], introduction]]);
    expect(notListed).toEqual([{ reason: 'algorithm_steps', count: 2, sections: ['1'] }]);
  });

  it('carries the keyword down three levels, with one sentence of context for each', () => {
    const top = 'An array SHOULD NOT have more than:';
    const inner = '10 000 items for';
    expect(
      rows(
        paragraph(top),
        item(inner),
        item('/document/acknowledgments', 2),
        item('in either of', 2),
        item('names', 3),
        item('urls. They MUST be valid.', 3),
        item('/document/tracking', 2),
        item('100 000 items. This is a lot.'),
      ),
    ).toEqual([
      ['should_not', ['SHOULD NOT'], [top, inner], '/document/acknowledgments'],
      ['should_not', ['SHOULD NOT'], [top, inner, 'in either of'], 'names'],
      ['should_not', ['SHOULD NOT'], [top, inner, 'in either of'], 'urls.'],
      ['must', ['MUST'], [top, inner, 'in either of'], 'They MUST be valid.'],
      ['should_not', ['SHOULD NOT'], [top, inner], '/document/tracking'],
      ['should_not', ['SHOULD NOT'], [top], '100 000 items. This is a lot.'],
    ]);
  });

  it('leaves an item the sentences before the one that introduces a list of its own', () => {
    expect(
      rows(
        paragraph(clients),
        item('ask first. Then do one of:'),
        item('wait', 2),
        item('leave', 2),
      ),
    ).toEqual([
      ['must', ['MUST'], [clients], 'ask first.'],
      ['must', ['MUST'], [clients, 'Then do one of:'], 'wait'],
      ['must', ['MUST'], [clients, 'Then do one of:'], 'leave'],
    ]);
  });

  it('lets an inner introduction replace the keyword for its own items', () => {
    expect(
      rows(
        paragraph('Clients MUST:'),
        item('ask first. Then they MAY do one of:'),
        item('wait', 2),
        item('leave', 2),
        item('send A.'),
      ),
    ).toEqual([
      ['must', ['MUST'], ['Clients MUST:'], 'ask first.'],
      ['may', ['MAY'], ['Clients MUST:', 'Then they MAY do one of:'], 'wait'],
      ['may', ['MAY'], ['Clients MUST:', 'Then they MAY do one of:'], 'leave'],
      ['must', ['MUST'], ['Clients MUST:'], 'send A.'],
    ]);
  });

  it('is introduced by a sentence that runs into it, never by one that ended', () => {
    expect(rows(paragraph('A client MUST send'), item('A,'), item('B.'))).toEqual([
      ['must', ['MUST'], ['A client MUST send'], 'A,'],
      ['must', ['MUST'], ['A client MUST send'], 'B.'],
    ]);
    expect(rows(paragraph('A client MUST ask (or “wait.”)'), item('A'), item('B MAY.'))).toEqual([
      ['must', ['MUST'], [], 'A client MUST ask (or “wait.”)'],
      ['may', ['MAY'], [], 'B MAY.'],
    ]);
  });

  it('is found past a note between it and its introduction', () => {
    const { statements, notListed } = read(
      paragraph(clients),
      note('Note: Servers MAY differ.', { informative: true }),
      item('send A.'),
    );
    expect(statements.map(row)).toEqual([['must', ['MUST'], [clients], 'send A.']]);
    expect(notListed).toEqual([{ reason: 'informative_text', count: 1, sections: ['1'] }]);
  });

  it('ends at the next paragraph outside it', () => {
    expect(
      rows(
        paragraph(clients),
        item('send A.'),
        paragraph('It is short.'),
        item('A server MAY close.'),
      ),
    ).toEqual([
      ['must', ['MUST'], [clients], 'send A.'],
      ['may', ['MAY'], [], 'A server MAY close.'],
    ]);
  });

  it('gives a second paragraph of an item that item (OCI Image § Image Manifest)', () => {
    expect(
      rows(
        paragraph('A manifest MUST have:'),
        item('schemaVersion int'),
        paragraph('This REQUIRED property specifies the version.', { depth: 1 }),
        paragraph('This MUST be one of:', { depth: 1 }),
        item('2', 2),
        item('layers array'),
        paragraph('Each one is a descriptor.', { depth: 1 }),
      ),
    ).toEqual([
      ['must', ['MUST'], ['A manifest MUST have:'], 'schemaVersion int'],
      [
        'must',
        ['REQUIRED'],
        ['A manifest MUST have:', 'schemaVersion int'],
        'This REQUIRED property specifies the version.',
      ],
      [
        'must',
        ['MUST'],
        ['A manifest MUST have:', 'schemaVersion int', 'This MUST be one of:'],
        '2',
      ],
      ['must', ['MUST'], ['A manifest MUST have:'], 'layers array'],
    ]);
  });
});

describe('a definition', () => {
  it('has its terms as context, and each is read as a sentence of its own', () => {
    expect(
      rows(definition(['scope', 'state'], 'REQUIRED. Values are opaque. They MAY be long.')),
    ).toEqual([
      ['must', ['REQUIRED'], ['scope\nstate'], 'REQUIRED.'],
      ['may', ['MAY'], ['scope\nstate'], 'They MAY be long.'],
    ]);
    expect(rows(definition(['nonce (OPTIONAL)'], 'A string.'))).toEqual([
      ['may', ['OPTIONAL'], [], 'nonce (OPTIONAL)'],
    ]);
  });

  // XML 1.0 defines "may" and "must" so. WebAuthn has a value `required` beside `preferred`.
  it('is about a verb that is its term, and not about an adjective, which can be a value', () => {
    const described = 'A processor MUST report this.';
    expect(rows(definition(['may'], described))).toEqual([]);
    expect(rows(definition(['optional'], described))).toEqual([
      ['must', ['MUST'], ['optional'], described],
    ]);
  });

  it('stands under a sentence before it only when that ends in a colon', () => {
    const description = definition(['iss'], 'It MUST be a URL.');
    expect(rows(paragraph('The Claims are:'), description)).toEqual([
      ['must', ['MUST'], ['The Claims are:', 'iss'], 'It MUST be a URL.'],
    ]);
    expect(rows(paragraph('Registered Claims'), description)).toEqual([
      ['must', ['MUST'], ['iss'], 'It MUST be a URL.'],
    ]);
  });

  it('takes no keyword from that sentence, and introduces the list in its description', () => {
    const introduction = 'Clients MUST send these:';
    expect(
      rows(
        paragraph(introduction),
        definition(['code'], 'The code. It MAY hold:'),
        item('letters'),
        definition(['state'], 'Any string.'),
      ),
    ).toEqual([
      ['must', ['MUST'], [], introduction],
      ['may', ['MAY'], [introduction, 'It MAY hold:'], 'letters'],
    ]);
  });
});

describe('a table', () => {
  it('gives each keyword sentence of a cell, with the first cell of its row and the header', () => {
    expect(
      rows(
        table(
          1,
          ['Name', 'Type', 'Description'],
          ['type', 'string', 'It MUST be “indicator”. It is short. It MAY repeat.'],
          ['', 'integer', 'It SHOULD be 2.'],
          ['MUST match', 'string', 'Any.'],
        ),
      ),
    ).toEqual([
      ['must', ['MUST'], ['type', 'Description'], 'It MUST be “indicator”.'],
      ['may', ['MAY'], ['type', 'Description'], 'It MAY repeat.'],
      // A first cell that a row above covers.
      ['should', ['SHOULD'], ['type', 'Description'], 'It SHOULD be 2.'],
      ['must', ['MUST'], ['Name'], 'MUST match'],
    ]);
  });

  it('gives the header alone to a row whose first cell is empty from the start', () => {
    expect(rows(table(1, ['Name', 'Type', 'Rule'], ['', 'string', 'It MUST be 2.']))).toEqual([
      ['must', ['MUST'], ['Rule'], 'It MUST be 2.'],
    ]);
  });

  it('reads a cell that is one keyword, and a table without headers', () => {
    expect(
      rows(
        table(1, ['Option name', 'Requirement'], ['async', 'MUST'], ['mand', 'MAY']),
        table(0, ['atime', 'SHOULD'], ['', 'MUST NOT']),
      ),
    ).toEqual([
      ['must', ['MUST'], ['async', 'Requirement'], 'MUST'],
      ['may', ['MAY'], ['mand', 'Requirement'], 'MAY'],
      ['should', ['SHOULD'], ['atime'], 'SHOULD'],
      ['must_not', ['MUST NOT'], ['atime'], 'MUST NOT'],
    ]);
  });

  it('gives the first cell of a row for a mark under a header that is a keyword (RFC 9293 appendix B)', () => {
    expect(
      rows(
        table(
          1,
          ['Feature', 'ReqID', 'MUST', 'MAY', 'MUST NOT', 'SHOULD'],
          ['Aggregate or queue un-pushed data', 'MAY-16', '', 'X', '', ''],
          ['If cannot: sender buffer indefinitely', 'MUST-60', '', '', 'X', ''],
          ['If cannot: PSH last segment', 'MUST-61', 'X', 'It MAY wait.', '', ''],
        ),
      ),
    ).toEqual([
      // Nothing marks this column, so its header is still a keyword that the text holds.
      ['should', ['SHOULD'], [], 'SHOULD'],
      ['may', ['MAY'], ['MAY'], 'Aggregate or queue un-pushed data'],
      ['must_not', ['MUST NOT'], ['MUST NOT'], 'If cannot: sender buffer indefinitely'],
      ['must', ['MUST'], ['MUST'], 'If cannot: PSH last segment'],
      ['may', ['MAY'], ['If cannot: PSH last segment', 'MAY'], 'It MAY wait.'],
    ]);
  });

  it('reads marks by the last of two header rows', () => {
    // The keyword of the first is only a word that the table holds.
    expect(rows(table(2, ['Feature', 'MUST'], ['Name', 'Notes'], ['Push', 'X']))).toEqual([
      ['must', ['MUST'], [], 'MUST'],
    ]);
  });

  it('is counted by sentence and by mark when it is informative', () => {
    const { statements, notListed } = read({
      ...table(1, ['Feature', 'MUST'], ['Push', 'X'], ['Pull', 'It MAY. It SHOULD.'], ['Wait', '']),
      informative: true,
    });
    expect(statements).toEqual([]);
    expect(notListed).toEqual([{ reason: 'informative_text', count: 3, sections: ['1'] }]);
  });
});

describe('numbered requirements', () => {
  const first =
    'The character data MUST be well-formed UTF-8. In particular, it MUST NOT include surrogates';
  const second = 'It MUST NOT include U+0000.';

  it('are listed once when they open with their keyword', () => {
    const text = 'MUST be sent. MAY be stored.';
    const requirements = [{ id: 'A-1', text: 'MUST be sent.' }];
    const { statements } = read(paragraph(text, { requirements }));
    expect(statements.map((s) => [s.basis, s.text])).toEqual([
      ['numbered', 'MUST be sent.'],
      ['keyword', 'MAY be stored.'],
    ]);
  });

  it('are listed whole under their ids, beside the other sentences of their block (MQTT 5.0 § 1.5.4)', () => {
    const text = `Strings are common. ${first} [MQTT-1.5.4-1]. A receiver MAY close. ${second} [MQTT-1.5.4-2].`;
    const requirements = [
      { id: 'MQTT-1.5.4-1', text: first },
      { id: 'MQTT-1.5.4-2', text: second },
    ];
    const { statements } = read(paragraph(text, { requirements }));
    expect(
      statements.map((s) => [s.basis, s.requirementId, s.strength, s.keywords, s.text]),
    ).toEqual([
      ['numbered', 'MQTT-1.5.4-1', 'must', ['MUST', 'MUST NOT'], first],
      ['keyword', undefined, 'may', ['MAY'], 'A receiver MAY close.'],
      ['numbered', 'MQTT-1.5.4-2', 'must_not', ['MUST NOT'], second],
    ]);
  });

  it('keep two alike apart, and one without a keyword', () => {
    const text = `${second} [A-1] ${second} [A-2] The bits are reserved [A-3]`;
    const requirements = [
      { id: 'A-1', text: second },
      { id: 'A-2', text: second },
      { id: 'A-3', text: 'The bits are reserved' },
    ];
    expect(
      read(paragraph(text, { requirements })).statements.map((s) => [
        s.requirementId,
        s.strength,
        s.keywords,
      ]),
    ).toEqual([
      ['A-1', 'must_not', ['MUST NOT']],
      ['A-2', 'must_not', ['MUST NOT']],
      ['A-3', 'must', []],
    ]);
  });
});

describe('a control', () => {
  const part = (id: string, text: string, depth?: number): Block => ({
    ...(depth === undefined ? paragraph(text) : item(text, depth)),
    anchor: id,
    ids: [id],
    requirements: [{ id, text }],
  });

  it('is one statement for each item, and its lead-in only their context (SP 800-53 AC-1)', () => {
    const roles = 'Disseminates to [Assignment: organization-defined personnel or roles]:';
    const { statements, notListed } = extract(
      documentOf([
        section('ac-1', [
          part('ac-1_smt', 'The organization:'),
          part('ac-1_smt.a', roles, 1),
          part('ac-1_smt.a.1', 'An access control policy; and', 2),
          part('ac-1_smt.b', 'Reviews what must be current.', 1),
          paragraph('Policies should be short.', { informative: true }),
        ]),
        section('ac-2', [part('ac-2_smt', 'Define the accounts.')]),
      ]),
    );
    expect(statements.map((s) => [s.basis, s.requirementId, ...row(s)])).toEqual([
      ['control', 'ac-1_smt.a', 'must', [], ['The organization:'], roles],
      [
        'control',
        'ac-1_smt.a.1',
        'must',
        [],
        ['The organization:', roles],
        'An access control policy; and',
      ],
      ['control', 'ac-1_smt.b', 'must', [], ['The organization:'], 'Reviews what must be current.'],
      ['control', 'ac-2_smt', 'must', [], [], 'Define the accounts.'],
    ]);
    expect(notListed).toEqual([{ reason: 'informative_text', count: 1, sections: ['ac-1'] }]);
  });
});

describe('success criteria', () => {
  it('are whole statements, and the rules of conformance a count (WCAG 2.2)', () => {
    const { statements, notListed } = extract(
      documentOf([
        section('conformance', [paragraph('Authors must read this. They may skip that.')]),
        section(
          '1.4.11',
          [
            paragraph('The parts have a contrast ratio of at least 3:1:'),
            item('Components: what is required to identify them;'),
            note('Note: Logos may differ.', { informative: true }),
          ],
          { number: '1.4.11', conformanceLevel: 'AA' },
        ),
        section('4.1.1', [], { number: '4.1.1', conformanceLevel: 'A', withdrawn: true }),
        section('5.2', [paragraph('All must be satisfied.')], {
          heading: 'Conformance Requirements',
        }),
        section('5.2.1', [paragraph('One level is met in full. It must be.')], { parent: '5.2' }),
        section('5.2.2', [paragraph('It is for full pages only.')], { parent: '5.2' }),
      ]),
    );
    expect(statements).toEqual([
      {
        text: 'The parts have a contrast ratio of at least 3:1:\nComponents: what is required to identify them;',
        context: [],
        keywords: [],
        strength: 'must',
        basis: 'success_criterion',
        sectionId: '1.4.11',
        requirementId: '1.4.11',
      },
    ]);
    expect(notListed).toEqual([
      { reason: 'conformance_rules', count: 4, sections: ['conformance', '5.2.1', '5.2.2'] },
      { reason: 'informative_text', count: 1, sections: ['1.4.11'] },
      { reason: 'withdrawn', count: 1, sections: ['4.1.1'] },
    ]);
  });

  it('count the five rules that WCAG 2.0 numbers in one section', () => {
    const rules = section(
      'conformance-reqs',
      [
        paragraph('All of the following conformance requirements must be satisfied:'),
        paragraph('1. Conformance Level: One of the levels is met in full.'),
        item('1. Level A: The page satisfies all of them.'),
        note('2. Note: It is not recommended.', { informative: true }),
        paragraph('2. Full pages: It is for full pages only.'),
      ],
      { heading: 'Conformance Requirements' },
    );
    const criterion = section('1.1.1', [paragraph('All text.')], { conformanceLevel: 'A' });
    const about = section('about', [], { heading: 'Conformance Requirements', informative: true });
    const below = section('below', [paragraph('It is met.')], { parent: 'about' });
    expect(extract(documentOf([criterion, rules, about, below])).notListed).toEqual([
      { reason: 'informative_text', count: 1, sections: ['conformance-reqs'] },
      { reason: 'conformance_rules', count: 2, sections: ['conformance-reqs'] },
    ]);
  });
});

describe('documentDefinitions', () => {
  it('links PDF definitions to the page of the term, keeping explicit anchors', () => {
    const url = 'https://example.org/spec.pdf';
    const terms = section(
      '2.1',
      [
        definition(['shall'], 'A requirement.', { page: 13 }),
        definition(['should'], 'A recommendation.', { page: 13, anchor: 'recommendation' }),
      ],
      { heading: 'Glossary', url: `${url}#page=11` },
    );
    const document = { ...documentOf([terms]), entryId: 'FIPS203' };
    expect(documentDefinitions(document).map((row) => row.url)).toEqual([
      `${url}#page=13`,
      `${url}#recommendation`,
    ]);
  });

  const summary = (sections: ParsedSection[]) =>
    documentDefinitions(documentOf(sections)).map((d) => [d.sectionId, d.term, d.basis, d.url]);

  it('gives each marked term, in any section, with its place and the whole block', () => {
    const text = 'A module map is a map. A cache mode is a mode.';
    const blocks = [
      paragraph(text, {
        anchor: 'p1',
        defines: [{ term: 'module map', id: 'concept-map' }, { term: 'cache mode' }],
      }),
    ];
    expect(documentDefinitions(documentOf([section('2', blocks)]))).toEqual([
      {
        term: 'module map',
        basis: 'marked',
        text,
        entryId: 'SPEC',
        sectionId: '2',
        heading: 'Section 2',
        url: 'https://www.example.org/spec#concept-map',
        anchor: 'concept-map',
      },
      {
        term: 'cache mode',
        basis: 'marked',
        text,
        entryId: 'SPEC',
        sectionId: '2',
        heading: 'Section 2',
        url: 'https://www.example.org/spec#p1',
        anchor: 'p1',
      },
    ]);
  });

  it('gives the terms described under a terminology heading and in the sections below it', () => {
    const terms = (...list: string[]) => [definition(list, 'It is a thing.')];
    expect(
      summary([
        section('1', terms('a', 'b'), { heading: 'Conventions and Terminology' }),
        section('1.1', terms('c'), { heading: 'Roles', parent: '1' }),
        section('1.1.1', terms('d'), { heading: 'Clients', parent: '1.1' }),
        section('2', terms('Accept'), { heading: 'Request Fields' }),
      ]),
    ).toEqual([
      ['1', 'a', 'terminology_section', 'https://www.example.org/spec#section-1'],
      ['1', 'b', 'terminology_section', 'https://www.example.org/spec#section-1'],
      ['1.1', 'c', 'terminology_section', 'https://www.example.org/spec#section-1.1'],
      ['1.1.1', 'd', 'terminology_section', 'https://www.example.org/spec#section-1.1.1'],
    ]);
  });

  it.each([
    ['Glossary', true],
    ['Terms and Definitions', true],
    ['Definitions', true],
    ['Basic Definitions', true],
    ['Acronyms, and Definitions', true],
    ['Definitions for Tokens', true],
    ['Header Field Definitions', false],
    ['RR Definitions', false],
    ['Definitional Matters', false],
    ['Terminal Types', false],
  ])('takes the heading %s for one over terms: %s', (heading, isTerminology) => {
    const sections = [section('1', [definition(['TTL'], 'A number.')], { heading })];
    expect(summary(sections)).toHaveLength(isTerminology ? 1 : 0);
  });

  it('leaves a separate PDF note outside the definition on other publishers', () => {
    const sections = [
      section(
        '1',
        [
          definition(['TTL'], 'A number.', { page: 1 }),
          { kind: 'note', text: 'Note: See also DNS.', page: 1 },
        ],
        { heading: 'Glossary' },
      ),
    ];
    expect(documentDefinitions(documentOf(sections))[0]?.text).toBe('TTL\nA number.');
  });

  it('gives a term that is both marked and listed once, as marked', () => {
    const blocks = [
      definition(['Protected Resources', 'client'], 'It is a thing.', {
        defines: [{ term: 'protected resource', id: 'dfn-pr' }],
      }),
    ];
    expect(summary([section('1', blocks, { heading: 'Terminology' })])).toEqual([
      ['1', 'protected resource', 'marked', 'https://www.example.org/spec#dfn-pr'],
      ['1', 'client', 'terminology_section', 'https://www.example.org/spec#section-1'],
    ]);
  });

  it('takes none from contents, references, notices, and indexes', () => {
    const blocks = [definition(['RFC 2119'], 'Bradner.', { defines: [{ term: 'key words' }] })];
    const roles = ['toc', 'references', 'boilerplate', 'acknowledgements', 'back-index'] as const;
    expect(
      summary(roles.map((role) => section(role, blocks, { role, heading: 'Glossary' }))),
    ).toEqual([]);
    expect(summary([section('1', blocks, { role: 'changes', heading: 'Glossary' })])).toHaveLength(
      2,
    );
  });

  it('extracts terms an RFC defines in running text as in_text, excluding keywords, examples, quotations, and notation', () => {
    const rfcDoc = {
      ...documentOf([
        section('9.2.1', [
          paragraph(
            'Request methods are considered "safe" if their defined semantics are essentially read-only.',
          ),
        ]),
        section('9.2.2', [
          paragraph(
            'A request method is considered "idempotent" if the intended effect on the server of multiple identical requests with that method is the same as the effect for a single such request.',
          ),
        ]),
        section('3.5', [
          paragraph(
            'The term "user agent" refers to any of the various client programs that initiate a request.',
          ),
          paragraph(
            'For example, "widget" means an example device. "MUST" means that the definition is an absolute requirement. The notation "K_{send,recv} = foo" means "set the key". "Quoted sentence means nothing." As defined in [RFC2119], "SHOULD" refers to a recommendation.',
          ),
        ]),
      ]),
      entryId: 'RFC9110',
    };
    const found = documentDefinitions(rfcDoc).map(({ basis, sectionId, term }) => [
      sectionId,
      term,
      basis,
    ]);
    expect(found).toEqual([
      ['9.2.1', 'safe', 'in_text'],
      ['9.2.2', 'idempotent', 'in_text'],
      ['3.5', 'user agent', 'in_text'],
    ]);
    // Non-RFC documents do not run running-text extraction.
    expect(documentDefinitions({ ...rfcDoc, entryId: 'WCAG22' })).toEqual([]);
  });
});
