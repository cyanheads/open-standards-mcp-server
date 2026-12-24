/**
 * @fileoverview What a document says of itself: how its keywords are to be read, its copyright line, and its terms. Every sentence that a case names a document for is that document's own, some of them cut short.
 * @module tests/services/sources/shared/document-notices
 */

import { describe, expect, it } from 'vitest';
import type { Block, ParsedDocument, ParsedSection } from '../../../../src/domain/model.js';
import { extractStatements } from '../../../../src/domain/statements.js';
import {
  documentNotices,
  keywordConvention,
} from '../../../../src/services/sources/shared/document-notices.js';

type Content = string | Block;

const blockOf = (content: Content): Block =>
  typeof content === 'string' ? { kind: 'paragraph', text: content } : content;

const section = (
  id: string,
  content: readonly Content[],
  rest: Partial<ParsedSection> = {},
): ParsedSection => ({
  id,
  heading: 'Conventions',
  informative: false,
  level: 1,
  role: 'body',
  url: `https://example.org/spec#${id}`,
  blocks: content.map(blockOf),
  ...rest,
});

const item = (text: string, marker?: string): Block => ({
  kind: 'list_item',
  depth: 1,
  text,
  ...(marker !== undefined && { marker }),
});
const code = (text: string): Block => ({ kind: 'code', text });
const definition = (term: string, text: string): Block => ({
  kind: 'definition',
  terms: [term],
  text: `${term}\n${text}`,
});

/** The convention of a document with one section, without its address. */
const readingOf = (content: readonly Content[], rest?: Partial<ParsedSection>) => {
  const convention = keywordConvention([section('1', content, rest)]);
  return convention && { caseRule: convention.caseRule, quote: convention.quote };
};

const textsOf = (content: readonly Content[]) => content.map((each) => blockOf(each).text);

/** RFC 2616 § 1.2. */
const RFC2119_PARAGRAPH =
  'The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in RFC 2119 [34].';
/** RFC 9110 § 2.2. */
const RFC8174_PARAGRAPH =
  'The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in BCP 14 [RFC2119] [RFC8174] when, and only when, they appear in all capitals, as shown here.';

/** RFC 1122 § 1.3.2. */
const RFC1122_SECTION: readonly Content[] = [
  'In this document, the words that are used to define the significance of each particular requirement are capitalized.',
  'These words are:',
  item('"MUST"'),
  'This word or the adjective "REQUIRED" means that the item is an absolute requirement of the specification.',
  item('"SHOULD"'),
  'This word or the adjective "RECOMMENDED" means that there may exist valid reasons in particular circumstances to ignore this item, but the full implications should be understood and the case carefully weighed before choosing a different course.',
  item('"MAY"'),
  'This word or the adjective "OPTIONAL" means that this item is truly optional. One vendor may choose to include the item because a particular marketplace requires it or because it enhances the product, for example; another vendor may omit the same item.',
];

/** SP 800-57 Part 1 Rev. 5 § 2.1. */
const SP80057_GLOSSARY: readonly Content[] = [
  definition(
    'Shall',
    'This term is used to indicate a requirement of a Federal Information Processing Standard (FIPS) or a requirement that must be fulfilled to claim conformance to this Recommendation. Note that shall may be coupled with not to become shall not.',
  ),
  definition(
    'Shared secret',
    'A secret value that has been computed using a key-agreement scheme and is used as input to a key-derivation method.',
  ),
  definition(
    'Should',
    'This term is used to indicate a very important recommendation. Ignoring the recommendation could result in undesirable results. Note that should may be coupled with not to become should not.',
  ),
];

describe('keywordConvention', () => {
  /** Documents whose whole passage is given, so that every block of it is quoted. */
  const CAPITALS_ONLY: readonly (readonly [string, readonly Content[]])[] = [
    ["RFC 2616, in RFC 2119's words", [RFC2119_PARAGRAPH]],
    ["RFC 9110, in RFC 8174's words", [RFC8174_PARAGRAPH]],
    [
      'SAML Core, with its reference in brackets',
      [
        'The keywords "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" in this specification are to be interpreted as described in IETF RFC 2119 [RFC 2119].',
      ],
    ],
    [
      'WCAG 2.2, without quotation marks',
      [
        'The key words MAY, MUST, MUST NOT, NOT RECOMMENDED, RECOMMENDED, SHOULD, and SHOULD NOT are to be interpreted as described in [RFC2119].',
      ],
    ],
    [
      'High Resolution Time 2, with two words and no comma',
      [
        'The key words MUST and SHOULD in this document are to be interpreted as described in BCP 14 [RFC2119] [RFC8174] when, and only when, they appear in all capitals, as shown here.',
      ],
    ],
    [
      'RFC 7515, whose rule on capitals is a sentence of its own',
      [
        'The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in "Key words for use in RFCs to Indicate Requirement Levels" [RFC2119]. The interpretation should only be applied when the terms appear in all capital letters.',
      ],
    ],
    [
      'RFC 7636, which says what other uses mean',
      [
        'The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in "Key words for use in RFCs to Indicate Requirement Levels" [RFC2119]. If these words are used without being spelled in uppercase, then they are to be interpreted with their natural language meanings.',
      ],
    ],
    [
      'OASIS DSS 1.0, in two paragraphs, which says the same of words "not capitalized"',
      [
        'The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD",',
        '"SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" in this specification are to be interpreted as described in IETF RFC 2119 [RFC 2119]. These keywords are capitalized when used to unambiguously specify requirements over protocol features and behavior that affect the interoperability and security of implementations. When these words are not capitalized, they are meant in their natural-language sense.',
      ],
    ],
    [
      'XSLT 3.0, which prints the words in lowercase and rules it out',
      [
        'In this specification the phrases must, must not, should, should not, may, required, and recommended, when used in normative text and rendered in capitals, are to be interpreted as described in [RFC2119].',
      ],
    ],
    [
      'RFC 2822, which interprets nothing',
      [
        'This document occasionally uses terms that appear in capital letters. When the terms "MUST", "SHOULD", "RECOMMENDED", "MUST NOT", "SHOULD NOT", and "MAY" appear capitalized, they are being used to indicate particular requirements of this specification. A discussion of the meanings of these terms appears in [RFC2119].',
      ],
    ],
    [
      'RFC 5321, which goes on about "these terms"',
      [
        'The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in RFC 2119 [5]. As each of these terms was intentionally and carefully chosen to improve the interoperability of email, each use of these terms is to be treated as a conformance requirement.',
      ],
    ],
    [
      'RFC 3748, which introduces "several words"',
      [
        'In this document, several words are used to signify the requirements of the specification. The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in [RFC2119].',
      ],
    ],
    [
      'RFC 8785, whose first paragraph names BCP 14 alone',
      [
        'Note that this document is not on the IETF standards track. However, a conformant implementation is supposed to adhere to the specified behavior for security and interoperability reasons. This text uses BCP 14 to describe that necessary behavior.',
        RFC8174_PARAGRAPH,
      ],
    ],
    [
      'RFC 4251, with keywords of another RFC, one of which ends in REQUIRED',
      [
        'All documents related to the SSH protocols shall use the keywords "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" to describe requirements. These keywords are to be interpreted as described in [RFC2119].',
        'The keywords "PRIVATE USE", "HIERARCHICAL ALLOCATION", "FIRST COME FIRST SERVED", "EXPERT REVIEW", "SPECIFICATION REQUIRED", "IESG APPROVAL", "IETF CONSENSUS", and "STANDARDS ACTION" that appear in this document when used to describe namespace allocation are to be interpreted as described in [RFC2434].',
      ],
    ],
    [
      'RFC 6265, with the steps of its algorithms',
      [
        'The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in [RFC2119].',
        'Requirements phrased in the imperative as part of algorithms (such as "strip any leading space characters" or "return false and abort these steps") are to be interpreted with the meaning of the key word ("MUST", "SHOULD", "MAY", etc.) used in introducing the algorithm.',
      ],
    ],
    ['RFC 1122, with each word in quotation marks above its meaning', RFC1122_SECTION],
    [
      'RFC 1812, which has words of its own',
      [
        'In this memo, the words that are used to define the significance of each particular requirement are capitalized. These words are:',
        definition(
          'MUST',
          'This word means that the item is an absolute requirement of the specification. Violation of such a requirement is a fundamental error; there is no case where it is justified.',
        ),
        definition(
          'MUST IMPLEMENT',
          'This phrase means that this specification requires that the item be implemented, but does not require that it be enabled by default.',
        ),
        definition(
          'MUST NOT',
          'This phrase means that the item is an absolute prohibition of the specification.',
        ),
        item(
          'SHOULD NOT This phrase means that there may exist valid reasons in particular circumstances when the described behavior is acceptable or even useful.',
        ),
      ],
    ],
    [
      'RFC 2821, with numbers',
      [
        'The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described below.',
        '1. MUST   This word, or the terms "REQUIRED" or "SHALL", mean that\n   the definition is an absolute requirement of the specification.',
        '2. MUST NOT   This phrase, or the phrase "SHALL NOT", mean that the\n   definition is an absolute prohibition of the specification.',
      ],
    ],
  ];

  it.each(CAPITALS_ONLY)('counts only capitals in %s', (_, content) => {
    expect(readingOf(content)).toEqual({
      caseRule: 'upper',
      quote: textsOf(content).join('\n'),
    });
  });

  const LOWERCASE_TOO: readonly (readonly [string, readonly Content[]])[] = [
    [
      'RFC 2865, "whether capitalized or not"',
      [
        'The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in BCP 14 [2]. These key words mean the same thing whether capitalized or not.',
      ],
    ],
    [
      'CSS Grid 2, "for readability"',
      [
        'Conformance requirements are expressed with a combination of descriptive assertions and RFC 2119 terminology. The key words “MUST”, “MUST NOT”, “REQUIRED”, “SHALL”, “SHALL NOT”, “SHOULD”, “SHOULD NOT”, “RECOMMENDED”, “MAY”, and “OPTIONAL” in the normative parts of this document are to be interpreted as described in RFC 2119. However, for readability, these words do not appear in all uppercase letters in this specification.',
        'All of the text of this specification is normative except sections explicitly marked as non-normative, examples, and notes. [RFC2119]',
      ],
    ],
    [
      'GraphQL, where they "retain their meaning"',
      [
        'The key words “MUST”, “MUST NOT”, “REQUIRED”, “SHALL”, “SHALL NOT”, “SHOULD”, “SHOULD NOT”, “RECOMMENDED”, “MAY”, and “OPTIONAL” in the normative portions of this document are to be interpreted as described in IETF RFC 2119. These key words may appear in lowercase and still retain their meaning unless explicitly declared as non-normative.',
      ],
    ],
    [
      'the Infra Standard, in four paragraphs',
      [
        'The keywords "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" are to be interpreted as described in RFC 2119. [RFC2119]',
        'These keywords have equivalent meaning when written in lowercase and cannot appear in non-normative content.',
        {
          kind: 'note',
          text: 'This is a willful violation of RFC 8174, motivated by legibility and a desire to preserve long-standing practice in many non-IETF-published pre-RFC 8174 documents. [RFC8174]',
        },
        'All of the above is applicable to both this standard and any document that uses this standard. Documents using this standard are encouraged to limit themselves to "must", "must not", "should", and "may", and to use these in their lowercase form as that is generally considered to be more readable.',
      ],
    ],
    [
      'DocBook 4.5, "for reasons of style"',
      [
        'The key words must, must not, required, shall, shall not, should, should not, recommended, may, and optional in this OASIS Standard are to be interpreted as described in [RFC 2119]. Note that for reasons of style, these words are not capitalized in this document.',
      ],
    ],
    [
      'FAPI 2.0, which names them in lowercase and says nothing of case',
      [
        'The keywords "shall", "shall not", "should", "should not", "may", and "can" in this document are to be interpreted as described in ISO Directive Part 2 [ISODIR2]. These keywords are not used as dictionary terms such that any occurrence of them shall be interpreted as keywords and are not to be interpreted with their natural language meanings.',
      ],
    ],
    [
      'TTML 2, which defines them in the text after it',
      [
        'Within normative prose in this specification, the words may, should, and must are defined as follows:',
      ],
    ],
    [
      'Progress Events, which uses one',
      [
        'The key word "must" in this document is to be interpreted as described in RFC 2119. [RFC2119]',
      ],
    ],
    [
      'FIPS 186-5, in its glossary',
      [
        definition('Shall', 'Used to indicate a requirement of this standard.'),
        definition(
          'Should',
          'Used to indicate a strong recommendation but not a requirement of this standard. Ignoring the recommendation could result in undesirable results.',
        ),
      ],
    ],
  ];

  it.each(LOWERCASE_TOO)('counts lowercase in %s', (_, content) => {
    expect(readingOf(content)).toEqual({ caseRule: 'any', quote: textsOf(content).join('\n') });
  });

  it('counts lowercase in SVG Tiny 1.2, "not necessarily" in capitals', () => {
    expect(
      readingOf([
        'Within this specification, the key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" are to be interpreted as described in RFC 2119 [RFC2119]. However, for readability, these words do not necessarily appear in all uppercase letters in this specification.',
      ])?.caseRule,
    ).toBe('any');
  });

  it.each<[string, readonly Content[], string]>([
    [
      'between two sentences of ARIA 1.2 that are not about the words',
      [
        'Normative sections provide requirements that user agents must follow for an implementation to conform to this specification. The keywords MUST, MUST NOT, REQUIRED, SHALL, SHALL NOT, SHOULD, RECOMMENDED, MAY, and OPTIONAL in this document are to be interpreted as described in Keywords for use in RFCs to indicate requirement levels [RFC2119]. RFC-2119 keywords are formatted in uppercase and contained in an element with class="rfc2119". When the keywords shown above are used, but do not share this format, they do not convey formal information in the RFC 2119 sense, and are merely explanatory, i.e., informative. As much as possible, such usages are avoided in this specification.',
      ],
      'The keywords MUST, MUST NOT, REQUIRED, SHALL, SHALL NOT, SHOULD, RECOMMENDED, MAY, and OPTIONAL in this document are to be interpreted as described in Keywords for use in RFCs to indicate requirement levels [RFC2119]. RFC-2119 keywords are formatted in uppercase and contained in an element with class="rfc2119". When the keywords shown above are used, but do not share this format, they do not convey formal information in the RFC 2119 sense, and are merely explanatory, i.e., informative.',
    ],
    [
      'before the first paragraph of RFC 9110 that is about something else',
      [
        RFC8174_PARAGRAPH,
        'This specification targets conformance criteria according to the role of a participant in HTTP communication.',
      ],
      RFC8174_PARAGRAPH,
    ],
    [
      'before the terms of RFC 3916',
      [RFC2119_PARAGRAPH, 'Some terms used throughout this document are listed below.'],
      RFC2119_PARAGRAPH,
    ],
    [
      'before "the use of these terms" in RFC 8439, which are others',
      [
        RFC8174_PARAGRAPH,
        'The description of the ChaCha algorithm will at various time refer to the ChaCha state as a "vector" or as a "matrix". This follows the use of these terms in [ChaCha]. The matrix notation is more visually convenient and gives a better notion as to why some rounds are called "column rounds" while others are called "diagonal rounds".',
      ],
      RFC8174_PARAGRAPH,
    ],
    [
      'after a paragraph of RFC 1122 that uses the words',
      [
        'UDP MUST pass any IP option that it receives from the IP layer transparently to the application layer.',
        RFC2119_PARAGRAPH,
      ],
      RFC2119_PARAGRAPH,
    ],
    [
      'around the terms of SP 800-57 Part 1 that stand between two of them',
      SP80057_GLOSSARY,
      'Shall\nThis term is used to indicate a requirement of a Federal Information Processing Standard (FIPS) or a requirement that must be fulfilled to claim conformance to this Recommendation. Note that shall may be coupled with not to become shall not.\nShould\nThis term is used to indicate a very important recommendation. Ignoring the recommendation could result in undesirable results. Note that should may be coupled with not to become should not.',
    ],
  ])('quotes what stands %s', (_, content, quote) => {
    expect(readingOf(content)?.quote).toBe(quote);
  });

  it('leaves a definition of XML 1.0 that uses the words out of the quote', () => {
    const convention = keywordConvention([
      section('1', [
        'The key words MUST, MUST NOT, REQUIRED, SHALL, SHALL NOT, SHOULD, SHOULD NOT, RECOMMENDED, MAY, and OPTIONAL, when EMPHASIZED, are to be interpreted as described in [IETF RFC 2119].',
        definition(
          'error',
          '[Definition: A violation of the rules of this specification; results are undefined. Unless otherwise specified, failure to observe a prescription of this specification indicated by one of the keywords MUST, REQUIRED, MUST NOT, SHALL and SHALL NOT is an error. Conforming software MAY detect and report an error and MAY recover from it.]',
        ),
      ]),
    ]);
    expect(convention?.quote).toMatch(/^The key words .* \[IETF RFC 2119\]\.$/);
  });

  describe('among the sections', () => {
    /** RFC 8174, whose two paragraphs with the words are apart. */
    const OLD =
      'The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in RFC 2119.';
    const BETWEEN =
      'Authors who follow these guidelines should incorporate this phrase near the beginning of their document:';

    it("takes RFC 8174's own paragraph and not the one that it replaces, above it", () => {
      expect(
        keywordConvention([
          section('1', [
            'RFC 2119 specifies common key words, such as "MUST", "SHOULD", and "MAY", that may be used in protocol specifications. It says that the key words "are often capitalized," which has caused confusion about how to interpret non-capitalized words such as "must" and "should".',
          ]),
          section('2', [
            'The following change is made to [RFC2119]:',
            OLD,
            BETWEEN,
            RFC8174_PARAGRAPH,
          ]),
        ]),
      ).toEqual({
        caseRule: 'upper',
        quote: RFC8174_PARAGRAPH,
        url: 'https://example.org/spec#2',
      });
    });

    it('prefers one that is to be "interpreted" to an earlier one that says what the words mean', () => {
      const sections = [
        section('1', RFC1122_SECTION),
        section('2', [RFC2119_PARAGRAPH]),
        section('3', [RFC8174_PARAGRAPH]),
      ];
      expect(keywordConvention(sections)).toEqual({
        caseRule: 'upper',
        quote: RFC2119_PARAGRAPH,
        url: 'https://example.org/spec#2',
      });
      expect(keywordConvention(sections.slice(0, 1))?.url).toBe('https://example.org/spec#1');
    });

    it('takes the first of the two in SP 800-57 Part 1, which say what the words mean', () => {
      const scope = [
        'Shall: This term is used to indicate a requirement of a FIPS or a requirement that must be fulfilled to claim conformance to this Recommendation. Note that shall may be coupled with not to become shall not.',
        'Should: This term is used to indicate an important recommendation. Ignoring the recommendation could result in undesirable results. Note that should may be coupled with not to become should not.',
      ];
      expect(
        keywordConvention([
          section('1', [
            'This Recommendation provides cryptographic key-management guidance. It consists of three parts.',
          ]),
          section(
            '1.3',
            scope.map((text) => item(text)),
          ),
          section('2.1', SP80057_GLOSSARY),
        ]),
      ).toEqual({
        caseRule: 'any',
        quote: scope.join('\n'),
        url: 'https://example.org/spec#1.3',
      });
    });

    it('adds what RFC 2119 says of each word under a heading of its own', () => {
      const force =
        'Note that the force of these words is modified by the requirement level of the document in which they are used.';
      const must =
        'This word, or the terms "REQUIRED" or "SHALL", mean that the definition is an absolute requirement of the specification.';
      const mustNot =
        'This phrase, or the phrase "SHALL NOT", mean that the definition is an absolute prohibition of the specification.';
      expect(
        keywordConvention([
          section(
            'abstract',
            [
              'In many standards track documents several words are used to signify the requirements in the specification. These words are often capitalized. This document defines these words as they should be interpreted in IETF documents. Authors who follow these guidelines should incorporate this phrase near the beginning of their document:',
              OLD,
              force,
            ],
            { heading: 'Abstract' },
          ),
          section('1', [must], { heading: 'MUST' }),
          section('2', [mustNot], { heading: 'MUST NOT' }),
          section(
            '6',
            [
              'Imperatives of the type defined in this memo must be used with care and sparingly. In particular, they MUST only be used where it is actually required for interoperation.',
            ],
            { heading: 'Guidance in the use of these Imperatives' },
          ),
        ]),
      ).toEqual({
        caseRule: 'upper',
        quote: [OLD, force, must, mustNot].join('\n'),
        url: 'https://example.org/spec#abstract',
      });
    });
  });

  describe('finds none', () => {
    it.each<[string, Content[]]>([
      [
        'AMQP 1.0, which only uses the words',
        [
          'Links are named so that they can be recovered when communication is interrupted. Link names MUST uniquely identify the link amongst all links of the same direction between the two participating containers.',
        ],
      ],
      [
        'SPARQL 1.1, which has keywords of another kind',
        [
          'Base IRIs declared with the BASE keyword must be absolute IRIs.',
          'The FROM and FROM NAMED keywords allow a query to specify an RDF dataset by reference; they indicate that the dataset should include graphs that are obtained from representations of the resources identified by the given IRIs.',
        ],
      ],
      [
        'RFC 749, whose words are 36 bits long',
        [
          'These words may or may not contain the optional line speed and graphics capabilities parameters described by RFC 747; the first six bytes specify the count of 36-bit words to follow as described by RFC 734.',
        ],
      ],
      [
        'the documented extensions of CloudEvents, which speak of the text of others',
        [
          'Support for any extension is OPTIONAL. When an extension definition uses RFC 2199 keywords (e.g. MUST, SHOULD, MAY), this usage only applies to events that use the extension.',
        ],
      ],
      [
        'RFC 2181, which does not use them',
        [
          'This memo does not use the oft used expressions MUST, SHOULD, MAY, or their negative forms. In some sections it may seem that a specification is worded mildly, and hence some may infer that the specification is optional. That is not correct.',
        ],
      ],
      [
        'UAAG 2.0, which does not use them and explains them',
        [
          item(
            'RFC 2119 language not used: UAAG 2.0 does not use RFC 2119 language (must, may, should) as it is not an interoperable specifications. Note, even if these terms appear from time to time they do not have any RFC 2119 implication.',
          ),
          definition(
            'RFC 2119',
            'A publication of the Internet Engineering Task Force (IETF) on Key words for use in Request for Comments (RFC) to Indicate Requirement Levels. The key words are "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" . This information is provided for explanation. UAAG 2.0 does not use these terms as defined in RFC 2119.',
          ),
        ],
      ],
      [
        'XSL 1.1, one section of which speaks for itself',
        [
          'In this section the key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" are to be interpreted as described in [RFC2119].',
        ],
      ],
      ['a table with the paragraph', [{ kind: 'table', headerRows: 0, text: RFC2119_PARAGRAPH }]],
      ['an empty section', []],
    ])('in %s', (_, content) => {
      expect(readingOf(content)).toBeUndefined();
    });

    it('in a program that holds the paragraph', () => {
      expect(
        readingOf([
          code(
            `description\n  "This module defines groupings.\n\n   ${RFC8174_PARAGRAPH.replaceAll('"', "'")}";`,
          ),
        ]),
      ).toBeUndefined();
    });

    it('in a list of changes, of references, or of contents that quotes the paragraph', () => {
      const roles = [
        'toc',
        'references',
        'acknowledgements',
        'back-index',
        'changes',
        'boilerplate',
        'front',
        'body',
      ] as const;
      expect(
        roles.filter((role) => readingOf([RFC2119_PARAGRAPH], { role }) !== undefined),
      ).toEqual(['boilerplate', 'front', 'body']);
    });
  });

  // Each of these says which words state its requirements and what they ask for.
  describe('finds the convention of', () => {
    it('FIPS 201-3', () => {
      expect(
        readingOf([
          item(
            'Specific terms in CAPITALS represent normative requirements. When these same terms are not in CAPITALS , the term does not represent a normative requirement.',
          ),
          item(
            'The terms “ SHALL ” and “ SHALL NOT ” indicate requirements to be followed strictly in order to conform to the publication and from which no deviation is permitted.',
          ),
          item(
            'The terms “ MAY ” and “ NEED NOT ” indicate a course of action permissible within the limits of the publication.',
          ),
        ])?.caseRule,
      ).toBe('upper');
    });

    it('SP 800-52 Rev. 2, without the words that it says are not normative', () => {
      const quote =
        'Throughout this document, key words are used to identify requirements. The key words “shall,” “shall not,” “should,” and “should not” are used. These words are a subset of the IETF Request for Comments (RFC) 2119 key words, and have been chosen based on convention in other normative documents [15].';
      expect(
        readingOf([
          `${quote} In addition to the key words, the words “need,” “can,” and “may” are used in this document but are not intended to be normative.`,
        ]),
      ).toEqual({ caseRule: 'any', quote });
    });

    it('RFC 1188, which has the words in quotation marks', () => {
      const items = [
        '"Must," "Shall," or "Mandatory"--the item is an absolute requirement of the specification.',
        '"Should" or "Recommended"--the item should generally be followed for all but exceptional circumstances.',
        '"May" or "Optional"--the item is truly optional and may be followed or ignored according to the needs of the implementor.',
      ];
      expect(readingOf(items)).toEqual({ caseRule: 'any', quote: items.join('\n') });
    });

    it('XHTML 1.0, in its definitions', () => {
      const passage = [
        'The following terms are used in this specification. These terms extend the definitions in [RFC2119] in ways based upon similar definitions in ISO/IEC 9945-1:1990 [POSIX.1]:',
        definition(
          'May',
          'With respect to implementations, the word "may" is to be interpreted as an optional feature that is not required in this specification but can be provided.',
        ),
        definition(
          'Must',
          'In this specification, the word "must" is to be interpreted as a mandatory requirement on the implementation or on Strictly Conforming XHTML Documents, depending upon the context. The term "shall" has the same definition as "must".',
        ),
      ];
      expect(readingOf(passage)).toEqual({ caseRule: 'any', quote: textsOf(passage).join('\n') });
    });

    it('RFC 1717', () => {
      expect(
        readingOf([
          'The following language conventions are used in the items of specification in this document:',
          item(
            'MUST, SHALL or MANDATORY -- the item is an absolute requirement of the specification.',
          ),
          item(
            'SHOULD or RECOMMENDED -- the item should generally be followed for all but exceptional circumstances.',
          ),
          item(
            'MAY or OPTIONAL -- the item is truly optional and may be followed or ignored according to the needs of the implementor.',
          ),
        ])?.caseRule,
      ).toBe('upper');
    });

    it('XPath and XQuery Functions 3.1', () => {
      expect(
        readingOf([
          'In this specification:',
          item(
            'The auxiliary verb must, when rendered in small capitals, indicates a precondition for conformance.',
          ),
          // Below it, the document says what follows for each kind of rule.
          item(
            'When the sentence relates to an implementation of a function then an implementation is not conformant unless it behaves as stated.',
          ),
          item(
            'The auxiliary verb may, when rendered in small capitals, indicates optional or discretionary behavior.',
          ),
          item(
            'The auxiliary verb should, when rendered in small capitals, indicates desirable or recommended behavior.',
          ),
        ]),
      ).toMatchObject({
        caseRule: 'upper',
        quote:
          'The auxiliary verb must, when rendered in small capitals, indicates a precondition for conformance.\nThe auxiliary verb may, when rendered in small capitals, indicates optional or discretionary behavior.\nThe auxiliary verb should, when rendered in small capitals, indicates desirable or recommended behavior.',
      });
    });
  });

  it('gives a quote that `extractStatements()` finds again, so that only the rules are listed', () => {
    const rules = [
      'UDP MUST pass any IP option that it receives from the IP layer transparently to the application layer.',
      'Base IRIs declared with the BASE keyword must be absolute IRIs.',
    ];
    const listed = [...CAPITALS_ONLY, ...LOWERCASE_TOO].map(([name, content]) => {
      const sections = [section('1', content), section('2', rules, { heading: 'Rules' })];
      const convention = keywordConvention(sections);
      const document: ParsedDocument = {
        entryId: 'X',
        version: '1',
        isLatest: true,
        partial: false,
        sections,
        stamp: { readAt: '2026-12-24T00:00:00Z' },
        ...(convention && { convention }),
      };
      const { statements } = extractStatements(document);
      return [name, statements.map(({ basis, text }) => `${basis}: ${text}`)];
    });
    expect(listed).toHaveLength(CAPITALS_ONLY.length + LOWERCASE_TOO.length);
    const [upper = '', lower = ''] = rules.map((rule) => `keyword: ${rule}`);
    // Neither names "must", so that it is an ordinary word in lowercase.
    const without = (name: string) => /^(?:FIPS|FAPI)/.test(name);
    expect(listed).toEqual([
      ...CAPITALS_ONLY.map(([name]) => [name, [upper]]),
      ...LOWERCASE_TOO.map(([name]) => [name, without(name) ? [upper] : [upper, lower]]),
    ]);
  });
});

/** RFC 9110. */
const TRUST_LINE =
  'Copyright (c) 2022 IETF Trust and the persons identified as the document authors. All rights reserved.';

const title = (content: readonly Content[]) =>
  section('front', content, { heading: 'The title', role: 'front' });
const notice = (
  heading: string,
  content: readonly Content[],
  rest: Partial<ParsedSection> = {},
): ParsedSection => section(heading, content, { heading, role: 'boilerplate', ...rest });

describe('documentNotices', () => {
  it('gives the three together, and none that the document lacks', () => {
    const conventions = section('2.2', [RFC8174_PARAGRAPH]);
    expect(documentNotices([notice('Copyright Notice', [TRUST_LINE]), conventions])).toStrictEqual({
      convention: { caseRule: 'upper', quote: RFC8174_PARAGRAPH, url: conventions.url },
      copyright: TRUST_LINE,
      legal: TRUST_LINE,
    });
    expect(documentNotices([section('1', ['Hello.'])])).toStrictEqual({});
    expect(documentNotices([])).toStrictEqual({});
  });

  describe('copyright', () => {
    it.each([
      ['RFC 9110', TRUST_LINE, TRUST_LINE],
      [
        'RFC 2246, in capitals, with its year in brackets',
        'Copyright (C) The Internet Society (1999). All Rights Reserved.',
        'Copyright (C) The Internet Society (1999). All Rights Reserved.',
      ],
      [
        'WCAG 2.2, without the rules after it',
        'Copyright © 2020-2024 World Wide Web Consortium. W3C® liability, trademark and document use rules apply.',
        'Copyright © 2020-2024 World Wide Web Consortium.',
      ],
      ['ECMAScript 2026, from the sign', '© 2026 Ecma International', '© 2026 Ecma International'],
      [
        'the Infra Standard, without a year',
        'Copyright © WHATWG (Apple, Google, Mozilla, Microsoft). This work is licensed under a Creative Commons Attribution 4.0 International License.',
        'Copyright © WHATWG (Apple, Google, Mozilla, Microsoft).',
      ],
      [
        'DocBook 4.5, with six years',
        'Copyright © 2001, 2002, 2003, 2004, 2005, 2006 The Organization for the Advancement of Structured Information Standards [OASIS]. All Rights Reserved.',
        'Copyright © 2001, 2002, 2003, 2004, 2005, 2006 The Organization for the Advancement of Structured Information Standards [OASIS]. All Rights Reserved.',
      ],
      [
        'UBL 2.0, on the second line of its paragraph',
        'Notices:\nCopyright © OASIS Open 2006. All Rights Reserved.',
        'Copyright © OASIS Open 2006. All Rights Reserved.',
      ],
    ])('is the first sentence of the line in %s', (_, text, copyright) => {
      expect(documentNotices([title(['14 September 2026', text])]).copyright).toBe(copyright);
      expect(documentNotices([notice('Notices', [text])]).copyright).toBe(copyright);
    });

    it('has both holders of WebRTC 1.0, whose lines are in one paragraph', () => {
      const paragraph =
        'Initial Author of this Specification was Ian Hickson, Google Inc., with the following copyright statement:\n© Copyright 2004-2011 Apple Computer, Inc., Mozilla Foundation, and Opera Software ASA. You are granted a license to use, reproduce and create derivative works of this document.\nAll subsequent changes since 26 July 2011 done by the W3C WebRTC Working Group are under the following Copyright:\nCopyright © 2011-2025 World Wide Web Consortium. W3C® liability, trademark and permissive document license rules apply.';
      expect(documentNotices([title([paragraph])])).toStrictEqual({
        copyright:
          '© Copyright 2004-2011 Apple Computer, Inc., Mozilla Foundation, and Opera Software ASA. Copyright © 2011-2025 World Wide Web Consortium.',
        legal: paragraph,
      });
    });

    it.each([
      [
        'a sentence of ECMAScript 2026 about its holders',
        'COPYRIGHT HOLDERS WILL NOT BE LIABLE FOR ANY DIRECT, INDIRECT, SPECIAL OR CONSEQUENTIAL DAMAGES ARISING OUT OF ANY USE OF THE DOCUMENT.',
      ],
      ['a line of SP 800-88 Rev. 2', 'Copyright, Use, and Licensing Statements'],
      [
        'a paragraph of SP 800-53 Rev. 5 that only speaks of it',
        'Nothing in this publication should be taken to contradict the standards and guidelines made mandatory and binding on federal agencies by the Secretary of Commerce under statutory authority. Nor should these guidelines be interpreted as altering or superseding the existing authorities of the Secretary of Commerce, OMB Director, or any other federal official. This publication may be used by nongovernmental organizations on a voluntary basis and is not subject to copyright in the United States. Attribution would, however, be appreciated by NIST.',
      ],
    ])('is not %s', (_, text) => {
      expect(documentNotices([title([text])])).toStrictEqual({});
    });

    it("has the lines of both of GraphQL's holders, up to the first paragraph without one", () => {
      const lines = [
        'Copyright © 2015-2018, Facebook, Inc.',
        'Copyright © 2019-present, GraphQL contributors',
      ];
      const [first] = lines;
      expect(
        documentNotices([
          notice('Copyright Notice', [
            ...lines,
            'THESE MATERIALS ARE PROVIDED “AS IS”. The parties expressly disclaim any warranties (express, implied, or otherwise).',
            // In the terms of ECMAScript 2026, as the text that a copy has to carry.
            'Notice of any changes or modifications, through a copyright statement on the document such as “This document includes material copied from or derived from ECMAScript® 2026 Language Specification https://tc39.es/ecma262/.\nCopyright © Ecma International.”',
          ]),
        ]).copyright,
      ).toBe(lines.join(' '));
      expect(documentNotices([notice('Copyright Notice', [first ?? ''])]).copyright).toBe(first);
    });

    it('is that of the document, and not of a program in it', () => {
      // RFC 9468 has both, with two texts.
      const program = code(
        'module ietf-bfd-unsolicited {\n  description\n    "This module contains the YANG definition for unsolicited BFD.\n\nCopyright (c) 2023 IETF Trust and the persons identified as authors of the code.  All rights reserved.";',
      );
      const line =
        'Copyright (c) 2023 IETF Trust and the persons identified as the document authors. All rights reserved.';
      const module = section('5.2', [program], { heading: 'Unsolicited BFD Module' });
      expect(documentNotices([module])).toStrictEqual({});
      expect(documentNotices([module, notice('Copyright Notice', [line])])).toStrictEqual({
        copyright: line,
        legal: line,
      });
      // The program would do, where a notice can stand.
      expect(documentNotices([{ ...module, role: 'front' }]).copyright).toMatch(/^Copyright \(c\)/);
    });

    it("is the first in XACML 2.0, whose title page and notices don't print the same", () => {
      const { copyright, legal } = documentNotices([
        title(['Copyright © OASIS Open 2004-2005 All Rights Reserved.']),
        notice('Notices', ['Copyright © OASIS Open 2004-2005. All Rights Reserved.']),
      ]);
      expect(copyright).toBe('Copyright © OASIS Open 2004-2005 All Rights Reserved.');
      expect(legal).toBe('Copyright © OASIS Open 2004-2005. All Rights Reserved.');
    });
  });

  describe('legal', () => {
    const TERMS =
      "This document is subject to BCP 78 and the IETF Trust's Legal Provisions Relating to IETF Documents (https://trustee.ietf.org/license-info) in effect on the date of publication of this document.";

    it('is every section given to the notice, whole, and nothing of the others', () => {
      const society = 'Copyright (C) The Internet Society (2003). All Rights Reserved.';
      const copies =
        'This document and translations of it may be copied and furnished to others, and derivative works that comment on or otherwise explain it or assist in its implementation may be prepared, copied, published and distributed, in whole or in part.';
      const perpetual =
        'The limited permissions granted above are perpetual and will not be revoked by the Internet Society or its successors or assigns.';
      // RFC 3550, in its order.
      const sections = [
        title(['RTP: A Transport Protocol for Real-Time Applications']),
        notice('Status of this Memo', ['Distribution of this memo is unlimited.']),
        notice('Copyright Notice', [society]),
        section('1', ['This memorandum describes RTP, the real-time transport protocol.']),
        notice('Intellectual Property Rights Statement', [
          'The IETF takes no position regarding the validity or scope of any intellectual property or other rights that might be claimed to pertain to the implementation or use of the technology described in this document.',
        ]),
        notice("Authors' Addresses", ['Columbia University']),
        notice('Full Copyright Statement', [society, copies, perpetual]),
      ];
      expect(documentNotices(sections).legal).toBe(
        [society, society, copies, perpetual].join('\n\n'),
      );
    });

    it.each([
      ['Notices', TRUST_LINE],
      ['Intellectual property rights', 'Copyright © WHATWG (Apple, Google, Mozilla, Microsoft).'],
      ['Software License', 'Copyright (c) 2015, Facebook, Inc. All rights reserved.'],
    ])('is a section "%s" only with a copyright line in it', (heading, line) => {
      expect(documentNotices([notice(heading, [TERMS, line])]).legal).toBe(`${TERMS}\n\n${line}`);
      expect(documentNotices([notice(heading, [TERMS])])).toStrictEqual({});
    });

    it('is a section on copyright without a line too, as in HTML 4.01', () => {
      const text =
        'For information about copyrights, please refer to the W3C Intellectual Property Notice, the W3C Document Notice, and the W3C IPR Software Notice.';
      // The contents of the page "About" name that section, and no notice follows there.
      const about = title([
        item('Acknowledgments for the current revision', '1.'),
        item('Copyright Notice', '4.'),
      ]);
      expect(documentNotices([about, notice('Copyright Notice', [text])])).toStrictEqual({
        legal: text,
      });
      expect(documentNotices([about])).toStrictEqual({});
    });

    it('has what stands under its heading, as in GraphQL', () => {
      const about =
        'The GraphQL Specification Project is made available by the Joint Development Foundation Projects, LLC, GraphQL Series.';
      const line = 'Copyright © 2015-2018, Facebook, Inc.';
      const licences = 'The licenses for the GraphQL Specification Project are:';
      // The last level is made up.
      const sections = [
        notice('Appendix: Copyright and Licensing', [about], { id: 'A' }),
        notice('Copyright Notice', [line], { id: 'A.1', level: 2, parent: 'A' }),
        notice('Licensing', [licences], { id: 'A.2', level: 2, parent: 'A' }),
        notice('Data sets', ['CC0 1.0'], { id: 'A.2.1', level: 3, parent: 'A.2' }),
        notice(
          'Colophon',
          [
            'This specification is authored on GitHub in a plaintext source format called Ecmarkup.',
          ],
          { id: 'B' },
        ),
      ];
      expect(documentNotices(sections)).toStrictEqual({
        copyright: line,
        legal: [about, line, licences, 'CC0 1.0'].join('\n\n'),
      });
    });

    it('numbers the conditions of a licence as printed, as in ECMAScript 2026', () => {
      expect(
        documentNotices([
          notice('Copyright & Software License', [
            '© 2026 Ecma International',
            'Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:',
            item(
              'Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.',
              '1.',
            ),
            item(
              'Neither the name of the authors nor Ecma International may be used to endorse or promote products derived from this software without specific prior written permission.',
              '3.',
            ),
          ]),
        ]).legal?.split('\n\n'),
      ).toEqual([
        '© 2026 Ecma International',
        'Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:',
        '1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.',
        '3. Neither the name of the authors nor Ecma International may be used to endorse or promote products derived from this software without specific prior written permission.',
      ]);
    });

    const ECMA_TERMS = [
      'This document may be copied, published and distributed to others, and certain derivative works of it may be prepared, copied, published, and distributed, in whole or in part, provided that the above copyright notice and this Copyright License and Disclaimer are included on all such copies and derivative works.',
      'The limited permissions granted above are perpetual and will not be revoked by Ecma International or its successors or assigns.',
    ];

    it('is all that the title page of ECMAScript 2015 prints from "COPYRIGHT NOTICE" on', () => {
      expect(
        documentNotices([
          title([
            'Ecma International',
            'COPYRIGHT NOTICE',
            '© 2015 Ecma International',
            ...ECMA_TERMS,
          ]),
          section('1', [
            'This Standard defines the ECMAScript 2015 general purpose programming language.',
          ]),
        ]),
      ).toStrictEqual({
        copyright: '© 2015 Ecma International',
        legal: ['COPYRIGHT NOTICE', '© 2015 Ecma International', ...ECMA_TERMS].join('\n\n'),
      });
    });

    it.each([
      ['is not that line', ['Ecma International']],
      ['comes between that line and it', ['COPYRIGHT NOTICE', 'Rue du Rhone 114']],
    ])('is the paragraph with the copyright line when what stands above it %s', (_, above) => {
      const { legal } = documentNotices([
        title([...above, '© 2015 Ecma International', ...ECMA_TERMS]),
      ]);
      expect(legal).toBe('© 2015 Ecma International');
    });

    it('is the paragraph with the line on the title page of WCAG 2.2, and not a later one', () => {
      const line =
        'Copyright © 2020-2024 World Wide Web Consortium. W3C® liability, trademark and document use rules apply.';
      const status = 'Copyright © 2008 W3C® (MIT, ERCIM, Keio), All Rights Reserved.';
      expect(
        documentNotices([
          title(['W3C Recommendation 12 December 2024', line, 'Abstract']),
          notice('Status of This Document', [status]),
        ]).legal,
      ).toBe(line);
    });

    it('is all that the title page of AMQP 1.0 prints from "Notices" on', () => {
      const printed = [
        'Notices',
        'Copyright © OASIS Open 2012. All Rights Reserved.',
        'All capitalized terms in the following text have the meanings assigned to them in the OASIS Intellectual Property Rights Policy (the "OASIS IPR Policy").',
        'This document and translations of it may be copied and furnished to others, and derivative works that comment on or otherwise explain it or assist in its implementation may be prepared, copied, published, and distributed, in whole or in part, without restriction of any kind, provided that the above copyright notice and this section are included on all such copies and derivative works.',
      ];
      expect(documentNotices([title(['OASIS Standard', ...printed])]).legal).toBe(
        printed.join('\n\n'),
      );
    });

    it('starts at "Notices:" in the paragraph of UBL 2.0 that has both', () => {
      const printed = [
        'Notices:\nCopyright © OASIS Open 2006. All Rights Reserved.',
        'All capitalized terms in the following text have the meanings assigned to them in the OASIS Intellectual Property Rights Policy (the “OASIS IPR Policy”).',
      ];
      expect(documentNotices([title(['12 December 2006', ...printed])])).toStrictEqual({
        copyright: 'Copyright © OASIS Open 2006. All Rights Reserved.',
        legal: printed.join('\n\n'),
      });
    });

    it('has none of the footnotes that follow it in PKCS #11 3.1', () => {
      const line = 'Copyright © OASIS Open 2023. All Rights Reserved.';
      const footnote: Block = {
        anchor: 'ftn4',
        kind: 'paragraph',
        text: '[4] “*” indicates 0 or more calls may be made as required',
      };
      expect(documentNotices([notice('Notices', [line, footnote])]).legal).toBe(line);
    });

    it('is both notices on the title page of Identity for WebRTC 1.0', () => {
      const printed = [
        'Initial Author of this Specification was Ian Hickson, Google Inc., with the following copyright statement:\n© Copyright 2004-2011 Apple Computer, Inc., Mozilla Foundation, and Opera Software ASA. You are granted a license to use, reproduce and create derivative works of this document.',
        'All subsequent changes since 26 July 2011 done by the W3C WebRTC Working Group are under the following Copyright:\n© 2011-2017 W3C® (MIT, ERCIM, Keio, Beihang). Document use rules apply.',
      ];
      const { copyright, legal } = documentNotices([title(printed)]);
      expect([copyright, legal]).toEqual([
        '© Copyright 2004-2011 Apple Computer, Inc., Mozilla Foundation, and Opera Software ASA. © 2011-2017 W3C® (MIT, ERCIM, Keio, Beihang).',
        printed.join('\n\n'),
      ]);
    });
  });

  it.each([
    [
      '"MUST", ',
      'The key words ',
      'and "MAY" are to be interpreted as described in RFC 2119.',
      'convention',
    ],
    ['this word ', '', 'means what "MUST" and "MAY" do.', 'convention'],
    [
      'These terms. ',
      'The key words "MUST" and "MAY" are to be interpreted as described in RFC 2119. ',
      'These terms.',
      'convention',
    ],
    [
      '"MUST", this word these terms copyright ',
      'The key words ',
      'and "MAY" are to be interpreted as described in RFC 2119.',
      'convention',
    ],
    ['copyright\n', '', '© 2026 Ecma International', 'copyright'],
  ] as const)(
    'takes twice the time for twice the text, made of %j',
    (piece, before, after, found) => {
      /** The least CPU time of five runs in milliseconds. A run on a busy machine takes more, and never less. */
      const timed = (length: number) => {
        const text = `${before}${piece.repeat(Math.ceil(length / piece.length))}${after}`;
        const sections = [title([text])];
        const costs = Array.from({ length: 5 }, () => {
          const start = process.cpuUsage();
          const { convention, copyright } = documentNotices(sections);
          const { system, user } = process.cpuUsage(start);
          expect(convention?.quote === text).toBe(found === 'convention');
          expect(copyright).toBe(found === 'copyright' ? after : undefined);
          return (system + user) / 1000;
        });
        return Math.min(...costs);
      };
      timed(1000);
      const [half, whole] = [timed(100_000), timed(200_000)];
      expect(whole).toBeLessThan(half * 3 + 10);
    },
  );
});
