/**
 * @fileoverview Which words of a text are requirement keywords, what each asks for, and which of them a document's convention counts.
 * @module tests/domain/keywords
 */

import { describe, expect, it } from 'vitest';
import {
  findKeywords,
  keywordRule,
  keywordStrength,
  strictest,
} from '../../src/domain/keywords.js';
import type { KeywordConvention } from '../../src/domain/model.js';

const found = (text: string) =>
  findKeywords(text).map(({ text: word, strength }) => [word, strength]);
const describing = (text: string) => findKeywords(text).map(({ describes }) => describes);

describe('findKeywords', () => {
  it.each([
    ['MUST', 'must'],
    ['SHALL', 'must'],
    ['REQUIRED', 'must'],
    ['NOT OPTIONAL', 'must'],
    ['MUST NOT', 'must_not'],
    ['SHALL NOT', 'must_not'],
    ['SHOULD', 'should'],
    ['RECOMMENDED', 'should'],
    ['SHOULD NOT', 'should_not'],
    ['NOT RECOMMENDED', 'should_not'],
    ['MAY', 'may'],
    ['OPTIONAL', 'may'],
    ['MAY NOT', 'may'],
    ['NOT REQUIRED', 'may'],
    ['NEED NOT', 'may'],
  ])('reads %s as one keyword that asks for %s', (keyword, strength) => {
    expect(found(`A client ${keyword} it.`)).toEqual([[keyword, strength]]);
  });

  it('gives each one its place in the text and its spelling, in order', () => {
    expect(findKeywords('It MUST\n  NOT be sent, must be kept, and MUST not vary.')).toEqual([
      { start: 3, end: 13, text: 'MUST NOT', strength: 'must_not', upper: true, describes: false },
      { start: 23, end: 27, text: 'must', strength: 'must', upper: false, describes: false },
      { start: 41, end: 49, text: 'MUST not', strength: 'must_not', upper: true, describes: false },
    ]);
  });

  it('reads `need not` in capitals only', () => {
    expect(found('Verifiers NEED NOT ask. They need not ask. Need not. NEED not wait.')).toEqual([
      ['NEED NOT', 'may'],
      ['NEED not', 'may'],
    ]);
  });

  it.each([
    "It mustn't and mustn’t be sent.",
    'MUSTARD, SHALLOW, MAYBE, unrequired, OPTIONALLY',
    'Cache-Control: must-revalidate, see MUST-23 and non-REQUIRED',
    'the must_be, NOT_REQUIRED, and OPTIONAL2 fields',
  ])('finds none in words that only look like one: %s', (text) => {
    expect(found(text)).toEqual([]);
  });

  it('takes `May` for a month unless a word in lowercase follows', () => {
    expect(found('RFC 8174, May 2017. On 25 May, 2001. In May. Issued May')).toEqual([]);
    expect(found('May a client retry? It may 2 times. MAY 2017')).toEqual([
      ['May', 'may'],
      ['may', 'may'],
      ['MAY', 'may'],
    ]);
  });

  it('reads a negation that stands apart from its keyword', () => {
    expect(
      found('It is not generally recommended. It is not always REQUIRED. It is never optional.'),
    ).toEqual([
      ['recommended', 'should_not'],
      ['REQUIRED', 'may'],
      ['optional', 'must'],
    ]);
    expect(found('The header is no longer required. If not, it is required.')).toEqual([
      ['required', 'may'],
      ['required', 'must'],
    ]);
  });

  it('keeps a negated keyword after another negation', () => {
    expect(found('It is never not recommended.')).toEqual([['not recommended', 'should_not']]);
  });

  describe('in lowercase, "required", "recommended", and "optional"', () => {
    it.each([
      'The header is required.',
      'Clients are not required to ask.',
      'It may be strongly recommended.',
      'The field becomes optional.',
      'That makes it optional.',
      'Both are considered optional.',
      'It is now also required.',
      'The value is legal but not required here.',
    ])('say something of the subject when a verb says them of it: %s', (text) => {
      expect(describing(text).at(-1)).toBe(false);
    });

    it('are both said when they are said together', () => {
      expect(describing('Each is required or optional.')).toEqual([false, false]);
    });

    // `no longer` is a negation of what is said, not of the verb: "The header is no longer required" says it of the header.
    it('are said by a verb with `no longer` before them', () => {
      expect(describing('The header is no longer required.')).toEqual([false]);
    });

    // A verb says them here too, in STIX 2.1, RFC 1122, and RFC 5321: the adverb between doesn't make it a name.
    it.each([
      'If the contributing properties are all optional, omit it.',
      'IGMP is therefore optional for now.',
      'Forwarding support is often required.',
      'Forwarding support is most often required.',
      'The field has been made optional.',
      'The value is left optional for consistency.',
      'Nor are they required to send it.',
      'It is preferred but not necessarily required.',
      'It is appropriate or even required to list it.',
    ])('are said by a verb with another short adverb before them: %s', (text) => {
      expect(describing(text)).toEqual([false]);
    });

    it.each([
      'An optional name follows.',
      'It takes the required parameters.',
      'The fields required for it are below.',
      'Send it if required.',
      'They are listed with their recommended values.',
      'Name (an optional parameter)',
      'It is an optional field.',
      'optional header fields',
      'It is sent when required by law.',
    ])('only describe a noun otherwise: %s', (text) => {
      expect(describing(text)).toEqual([true]);
    });

    it('state it by themselves in a cell, in brackets, or at the head of a description', () => {
      expect(describing('type (required)\tstring\tThe type.\nname\toptional\t')).toEqual([
        false,
        false,
      ]);
      expect(describing('optional')).toEqual([false]);
      expect(describing('scope\nRequired. The scope of the request.')).toEqual([false]);
      expect(describing('<Condition> [Optional]')).toEqual([false]);
      expect(describing('Status: **Recommended**')).toEqual([false]);
      // AMQP's type of a field that can be repeated.
      expect(describing('states\tkinds of state\toptional *\tnone')).toEqual([true]);
    });

    it('state it in capitals wherever they stand', () => {
      expect(describing('An OPTIONAL name. The fields REQUIRED for it.')).toEqual([false, false]);
    });

    it('leave the other keywords as they are', () => {
      expect(describing('the must and the should')).toEqual([false, false]);
    });
  });
});

describe('keywordRule', () => {
  const counted = (convention: KeywordConvention | undefined, text: string) =>
    findKeywords(text)
      .filter(keywordRule(convention))
      .map(({ text: word }) => word);
  const text =
    'It MUST go, must stay, should NOT turn, may wait, is required, shall not stop, and is an optional or OPTIONAL step.';

  it('counts both cases in a document without a convention, but no word about a noun', () => {
    expect(counted(undefined, text)).toEqual([
      'MUST',
      'must',
      'should NOT',
      'may',
      'required',
      'shall not',
      'OPTIONAL',
    ]);
  });

  it('counts capitals only under BCP 14', () => {
    const quote =
      'The key words "MUST", "SHOULD", "MAY", and "OPTIONAL" are to be interpreted as described in BCP 14 when, and only when, they appear in all capitals.';
    expect(counted({ quote, url: '', caseRule: 'upper' }, text)).toEqual(['MUST', 'OPTIONAL']);
  });

  it('counts in lowercase the words that the convention names, with their negations', () => {
    const quote =
      'The keywords "shall", "shall not", "should", and "can" are to be interpreted as described in ISO Directive Part 2.';
    expect(counted({ quote, url: '', caseRule: 'any' }, text)).toEqual([
      'MUST',
      'should NOT',
      'shall not',
      'OPTIONAL',
    ]);
    // Naming the negation alone names the word.
    const negations = 'The words "MUST NOT" and "NOT RECOMMENDED" are read as in RFC 2119.';
    expect(
      counted(
        { quote: negations, url: '', caseRule: 'any' },
        'It must be so. It is recommended. It may be.',
      ),
    ).toEqual(['must', 'recommended']);
  });

  it('counts declared terms without incidental verbs from their meanings', () => {
    const quote = 'Shall\nA requirement that must be fulfilled. Shall may be coupled with not.';
    expect(counted({ quote, words: ['Shall'], url: '', caseRule: 'any' }, text)).toEqual([
      'MUST',
      'shall not',
      'OPTIONAL',
    ]);
  });

  it('never counts a word about a noun, even one that the convention names', () => {
    const quote = 'The key words "REQUIRED" and "OPTIONAL" are to be read as in RFC 2119.';
    expect(
      counted(
        { quote, url: '', caseRule: 'any' },
        'An optional name. The name is optional. The required one.',
      ),
    ).toEqual(['optional']);
  });
});

describe('keywordStrength', () => {
  it('reads any case and any space between two words', () => {
    expect(keywordStrength('must\n  Not')).toBe('must_not');
    expect(keywordStrength('Optional')).toBe('may');
  });

  it('gives nothing for a word that is no keyword', () => {
    expect(keywordStrength('CAN')).toBeUndefined();
    expect(keywordStrength('constructor')).toBeUndefined();
  });
});

describe('strictest', () => {
  it('takes the strictest, and the first of two that are as strict', () => {
    expect(strictest(['may', 'should_not', 'must_not', 'must'])).toBe('must_not');
    expect(strictest(['may', 'must', 'must_not'])).toBe('must');
    expect(strictest(['should', 'may', 'should_not'])).toBe('should');
    expect(strictest(['may'])).toBe('may');
    expect(strictest([])).toBeUndefined();
  });
});
