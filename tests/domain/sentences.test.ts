/**
 * @fileoverview Where the sentences of standards prose begin and end: abbreviations, numbers, labels, brackets, quotations, and operators.
 * @module tests/domain/sentences
 */

import { describe, expect, it } from 'vitest';
import { splitSentences } from '../../src/domain/sentences.js';

const sentences = (text: string) =>
  splitSentences(text).map(([start, end]) => text.slice(start, end));

describe('splitSentences', () => {
  it('gives offsets into the text, without the white space between and around sentences', () => {
    expect(splitSentences('  Ab cd.\n\t Ef?  Gh ')).toEqual([
      [2, 8],
      [11, 14],
      [16, 18],
    ]);
  });

  it('gives a text without a sentence mark whole, and white space alone nothing', () => {
    expect(splitSentences('header is OPTIONAL')).toEqual([[0, 18]]);
    expect(splitSentences('')).toEqual([]);
    expect(splitSentences(' \n\u00A0\t')).toEqual([]);
  });

  it.each([
    ['a no-break space', '\u00A0'],
    ['a line separator', '\u2028'],
    ['an ideographic space', '\u3000'],
    ['a line end', '\r\n'],
  ])('ends a sentence before %s', (_, space) => {
    expect(sentences(`A MUST b.${space}C MAY d.`)).toEqual(['A MUST b.', 'C MAY d.']);
  });

  it.each([
    'It returns one, e.g. Scalars and Object types.',
    'If a record exists, i.e. HostLoadImportedModule completed, stop.',
    'Others can read the request, cf. Attacker (A4) in Section 3.',
    'Test for local vs. Remote sources.',
    'Response splitting, a.k.a. CRLF injection, is a common technique.',
    'On most U.S. English keyboards, press Shift+5.',
    'Records of non-U.S. Federal agencies are out of scope.',
    'The method of Lee et al. is used.',
  ])('keeps an abbreviation inside its sentence: %s', (sentence) => {
    expect(sentences(`${sentence} The next MUST follow.`)).toEqual([
      sentence,
      'The next MUST follow.',
    ]);
  });

  it('reads an abbreviation as a word when nothing it can refer to follows', () => {
    expect(
      sentences('Offer an option, see Sec. 3.2.5. The answer is no. The server closes.'),
    ).toEqual(['Offer an option, see Sec. 3.2.5.', 'The answer is no.', 'The server closes.']);
    expect(
      sentences('Published as Vol. 17, no. 5. See ref. (a), sec. § 4, and fig. below.'),
    ).toEqual(['Published as Vol. 17, no. 5.', 'See ref. (a), sec. § 4, and fig. below.']);
  });

  it('ends at `etc.` and `Inc.` only before a capital', () => {
    expect(
      sentences(
        'It lists methods, extensions, etc. without ringing. Set level, etc. These are hints.',
      ),
    ).toEqual([
      'It lists methods, extensions, etc. without ringing.',
      'Set level, etc.',
      'These are hints.',
    ]);
    expect(sentences('Sun Microsystems, Inc. 1996, and Apple, Inc. URL below')).toEqual([
      'Sun Microsystems, Inc. 1996, and Apple, Inc.',
      'URL below',
    ]);
  });

  it('tells an initial from a variable or the letter of an appendix', () => {
    expect(
      sentences('It was written by K. Harrenstien, M. Stahl, and J. Postel in 1982. Use it.'),
    ).toEqual(['It was written by K. Harrenstien, M. Stahl, and J. Postel in 1982.', 'Use it.']);
    expect(
      sentences('Let r be a member of R. Client code reads it, as in Appendix B. Servers do not.'),
    ).toEqual([
      'Let r be a member of R.',
      'Client code reads it, as in Appendix B.',
      'Servers do not.',
    ]);
    // After a comma the letter could be an initial, and the word that follows decides.
    expect(sentences('It takes K, R. Otherwise it ends. It takes K, R. Wilson wrote it.')).toEqual([
      'It takes K, R.',
      'Otherwise it ends.',
      'It takes K, R. Wilson wrote it.',
    ]);
    expect(sentences('Add one to f. is the step.')).toEqual(['Add one to f. is the step.']);
  });

  it('takes a number or a letter that opens the block for its label, and no other', () => {
    expect(sentences('1. If the ClientID is in use, stop. 2 is next.')).toEqual([
      '1. If the ClientID is in use, stop.',
      '2 is next.',
    ]);
    expect(sentences('4.2. Clients MUST stop.')).toEqual(['4.2. Clients MUST stop.']);
    expect(sentences('b. Clients MUST stop.')).toEqual(['b. Clients MUST stop.']);
    expect(
      sentences('The format is in section 3.1. Clients MUST use TLS 1.2. Others exist.'),
    ).toEqual(['The format is in section 3.1.', 'Clients MUST use TLS 1.2.', 'Others exist.']);
  });

  // `A.1.` that opens a block is its label, as `3.` and `4.2.` are, and stays with the sentence after it.
  it('takes the number of an appendix for a label too', () => {
    expect(sentences('A.1. IP Security Compartment')).toEqual(['A.1. IP Security Compartment']);
  });

  it('leaves versions, host names, and paths whole', () => {
    const text =
      'The atlanta.com proxy speaks HTTP/1.1 or HTTP/2 and serves /.well-known/x.json?a=1 and file.txt';
    expect(sentences(text)).toEqual([text]);
  });

  it('starts a sentence at a lowercase name', () => {
    expect(sentences('The value is OPTIONAL. id_token_hint is REQUIRED.')).toEqual([
      'The value is OPTIONAL.',
      'id_token_hint is REQUIRED.',
    ]);
  });

  describe('in brackets', () => {
    it('keeps what is in them with the sentence around', () => {
      const text =
        'Usability considerations also apply (see Section 8.1.2. Biometrics are in [8.1.4. It is long]) to pads. Next.';
      expect(sentences(text)).toEqual([text.slice(0, -6), 'Next.']);
    });

    it('ends a sentence at the mark inside a closing bracket, unless its sentence goes on', () => {
      expect(
        sentences(
          'It is OPEN (cf. Sections 4.1 and 4.2.2.) If the state changes, abort. It is (see 4.2.2.) not final.',
        ),
      ).toEqual([
        'It is OPEN (cf. Sections 4.1 and 4.2.2.)',
        'If the state changes, abort.',
        'It is (see 4.2.2.) not final.',
      ]);
    });

    it('gives a sentence in brackets of its own to neither neighbour', () => {
      expect(
        sentences(
          'It names two users. (Each is labeled. All are fictional.) In this example, Alice calls.',
        ),
      ).toEqual([
        'It names two users.',
        '(Each is labeled. All are fictional.)',
        'In this example, Alice calls.',
      ]);
    });

    it('reads on past one that nothing closes, and one that nothing opens', () => {
      expect(sentences('A client (see below MUST stop. A server MAY go on.')).toEqual([
        'A client (see below MUST stop.',
        'A server MAY go on.',
      ]);
      expect(sentences('1) It ends. So (it does). Done.')).toEqual([
        '1) It ends.',
        'So (it does).',
        'Done.',
      ]);
      expect(sentences('Use [the first. Use (the second). Done.')).toEqual([
        'Use [the first.',
        'Use (the second).',
        'Done.',
      ]);
    });

    it('lets a round one close a square one, as intervals are written', () => {
      expect(sentences('It is in [0, 1). It MUST be finite.')).toEqual([
        'It is in [0, 1).',
        'It MUST be finite.',
      ]);
    });
  });

  describe('in quotation marks', () => {
    it.each([
      ['straight', '"', '"'],
      ['curly', '“', '”'],
      ['single', '‘', '’'],
    ])('ends a sentence after %s ones that close behind the mark', (_, open, close) => {
      const quoted = `In English it is ${open}labeledby.${close}`;
      expect(sentences(`${quoted} However, it stays.`)).toEqual([quoted, 'However, it stays.']);
      expect(sentences(`${quoted} in all others.`)).toEqual([`${quoted} in all others.`]);
    });

    it('starts a sentence at ones that open after white space', () => {
      expect(sentences('It is short. "This" is quoted. (So is this.)')).toEqual([
        'It is short.',
        '"This" is quoted.',
        '(So is this.)',
      ]);
    });

    it('keeps a mark that is all they hold', () => {
      expect(
        sentences('A name that ends in "." MUST be absolute. The \'?\' MUST be encoded.'),
      ).toEqual(['A name that ends in "." MUST be absolute.', "The '?' MUST be encoded."]);
    });
  });

  describe('marks that are no period', () => {
    it('ends at a question and at an exclamation before a capital only', () => {
      expect(
        sentences(
          'How important is cost? Higher values prefer cheap ones. Use Boolean! to avoid null. Stop! It MUST end.',
        ),
      ).toEqual([
        'How important is cost?',
        'Higher values prefer cheap ones.',
        'Use Boolean! to avoid null.',
        'Stop!',
        'It MUST end.',
      ]);
    });

    it('keeps one that stands alone, as an operator or an ellipsis between words', () => {
      expect(sentences('Return ? Call(x). Let y be ! ToNumber(x).')).toEqual([
        'Return ? Call(x).',
        'Let y be ! ToNumber(x).',
      ]);
      expect(sentences('It goes via G1, G2, ... Gn. There was an ambiguity.')).toEqual([
        'It goes via G1, G2, ... Gn.',
        'There was an ambiguity.',
      ]);
    });

    it('reads an ellipsis at the end of a word like a question', () => {
      expect(sentences('Send a, b, c... Then stop. Send a... or not.')).toEqual([
        'Send a, b, c...',
        'Then stop.',
        'Send a... or not.',
      ]);
    });
  });
});
