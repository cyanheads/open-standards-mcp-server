/**
 * @fileoverview What a section is for, from its heading, and whether a document marks a section as information only.
 * @module tests/services/sources/shared/section-roles
 */

import { describe, expect, it } from 'vitest';
import type { SectionRole } from '../../../../src/domain/model.js';
import {
  isConformance,
  markedInformative,
  sectionRole,
  statedInformative,
} from '../../../../src/services/sources/shared/section-roles.js';
import { expectCostRatio } from '../../../helpers/cpu-cost.js';

describe('sectionRole', () => {
  it.each<[SectionRole, string[]]>([
    [
      'toc',
      [
        'Table of Contents',
        'Contents',
        'Short Table of Contents',
        'Full Contents',
        'Detailed Contents',
        'Abbreviated Table of Contents',
        'Quick Table of Contents',
        'Expanded Table of Contents',
        'Appendices',
        'List of Figures',
        'List of Tables',
        'Table of Figures',
      ],
    ],
    [
      'references',
      [
        'References',
        'Reference',
        'Bibliography',
        'Citations',
        'Literature',
        'Normative References',
        'Informative References',
        'Non-Normative References',
        'Informational References',
        'Other References',
        'External References',
        'Additional References',
        'General References',
        'References Cited',
        'Selected Bibliography',
        'Normative and Informative References',
        'Non normative references',
        'Non Normative References',
      ],
    ],
    [
      'acknowledgements',
      [
        'Acknowledgements',
        'Acknowledgments',
        'Acknowledgement',
        'Acknowledgment',
        'Acknowledgements and Contributors',
        'Acknowledgement of Funders',
        'Contributors',
        'Contributors and Acknowledgements',
        'Credits',
        'Participants of the Working Group',
        'Enabling funders',
      ],
    ],
    [
      'boilerplate',
      [
        'Status of This Memo',
        'Status of This Document',
        'Status of the Memo',
        'Copyright Notice',
        'Copyright and License',
        'Copyright & Software License',
        'Full Copyright Statement',
        'Licensing',
        'Software License',
        'Intellectual Property',
        'Intellectual Property Rights',
        'Disclaimer of Validity',
        "Author's Address",
        "Authors' Addresses",
        'Authors’ Addresses',
        "Editors' Address",
        "Chair's Address",
        'Working Group Information',
        'Notices',
        'Note to Readers',
        'Foreword',
        'IESG Note',
        'Colophon',
        'Expiration Date',
      ],
    ],
    [
      'back-index',
      [
        'Index',
        'Index of Terms',
        'Terms defined by this specification',
        'Terms defined in this specification',
        'Property Index',
        'Term Index',
        'IDL Index',
      ],
    ],
    [
      'changes',
      [
        'Changes',
        'Changes since RFC 2616',
        'Changes from RFC 7230',
        'Differences between RFC 2821 and RFC 5321',
        'Modifications',
        'Additions to HTTP/1.0',
        'Corrections and Clarifications',
        'Change Log',
        'Changelog',
        'Revision History',
        'Summary of Changes from RFC 6020',
        'Errata',
        'Comparison with Previous Versions',
        'New Features in WCAG 2.2',
      ],
    ],
  ])('finds %s', (role, headings) => {
    expect(headings.map((heading) => [heading, sectionRole(heading)])).toEqual(
      headings.map((heading) => [heading, role]),
    );
  });

  // A match on the beginning of the heading is wrong on each of these.
  it.each([
    ['Reference Object', 'OpenAPI § 4.23'],
    ['Change on Request', 'WCAG 3.2.5'],
    ['Tables', 'HTML § 15.3.8'],
    ['References to Possible Non-Schemas', 'JSON Schema § 9.4.2'],
    ['Differences between EdDSA and HashEdDSA', 'FIPS 186-5'],
    ['Content', 'RFC 9110 § 6.4'],
    ['Index Server', 'made up'],
    ['Abstract', 'any RFC'],
    ['Security Considerations', 'any RFC'],
  ])('takes "%s" for a subject (%s)', (heading) => {
    expect(sectionRole(heading)).toBeUndefined();
  });

  it.each([
    ['CHANGE LOG', 'changes'],
    ['References:', 'references'],
    ['Acknowledgements.', 'acknowledgements'],
    ['Table  of\nContents', 'toc'],
    ['Acknowledgments (Non-Normative)', 'acknowledgements'],
    ['Revision history (non normative)', 'changes'],
    ['References (Normative)', 'references'],
    ['Appendix A: Revision History', 'changes'],
    ['Appendix A. (Informative) Acknowledgments', 'acknowledgements'],
    ['Appendix: Copyright and Licensing', 'boilerplate'],
    ['Appendix: Change Log (Informative)', 'changes'],
    ['Annex B – Bibliography', 'references'],
  ])('reads "%s" without what stands around its name', (heading, role) => {
    expect(sectionRole(heading)).toBe(role);
  });

  it('looks at headings of up to 120 characters', () => {
    const heading = (length: number) => `Changes since ${'x'.repeat(length - 14)}`;
    expect([heading(120).length, sectionRole(heading(120))]).toEqual([120, 'changes']);
    expect([heading(121).length, sectionRole(heading(121))]).toEqual([121, undefined]);
  });
});

describe('markedInformative', () => {
  it.each([
    ['Acknowledgements (Non-Normative)', true],
    ['Examples (informative)', true],
    ['Examples (Nonnormative):', true],
    ['Appendix A. (Informative) Acknowledgments', true],
    ['(Non-Normative) Examples', true],
    ['Conformance (Normative)', false],
    ['Appendix B (Normative) Grammar', false],
    ['Zip File Structure (Non normative)', true],
    ['Non normative example', true],
    ['Non-Normative RELAX NG Schema in XML Syntax', true],
    ['Nonnormative References', true],
    ['1.5.3.1 Non normative example', true],
    ['B Non-normative information', true],
    ['A.2 Non-Normative References', true],
    ['Appendix B Non-normative information', true],
    ['Informative References', undefined],
    ['Uses of (informative) text', undefined],
    // GraphQL's says which parts of the document are not normative.
    ['Non-Normative Portions', undefined],
    // MQTT 3.1.1 and 5.0.
    ['Payload non normative example', true],
    ['Session State non-normative examples', true],
    ['B Non-normative text', true],
    ['Some non-normative text', undefined],
    ['Non-normative and normative content', undefined],
    ['Corrections to Non-Normative Content', undefined],
    ['Example: Adding a non-normative custom workflow', undefined],
    ['Conformance', undefined],
  ])('"%s": %s', (heading, expected) => {
    expect(markedInformative(heading)).toBe(expected);
  });
});

describe('sectionRole for a numbered section inside another', () => {
  const inBody = (number: string, heading: string) =>
    sectionRole(heading, { number, parent: 'body' });

  it.each([
    ['RFC 1459, a command', '4.4.2', 'Notice'],
    ['RFC 822, a header field', '4.6.3', 'REFERENCES'],
    ['RFC 733, a header field, with a Roman number', 'IV.B.3', 'References'],
    ['RFC 9116, a field', '2.5.1', 'Acknowledgments'],
    ['OpenID User Questioning, a response', '4.3.4', 'Acknowledgement'],
    ['RFC 3018, an operation', '7.5', 'Acknowledgement of chains'],
    ['IndexedDB, an object', '2.6', 'Index'],
    ['WebAssembly, a part of a module', '2.5.1', 'Indices'],
    ['RDF Canonicalization, its terminology', '3.1', 'Terms defined by this specification'],
    ['JSON Schema, an introduction', '7.1', 'Foreword'],
    ['JSON Schema, a rule', '9.2.2', 'External references'],
  ])('is a subject in %s: %s %s', (_, number, heading) => {
    expect(inBody(number, heading)).toBeUndefined();
  });

  it.each<[string, string, string, SectionRole]>([
    ['RFC 1122', '1.4', 'Acknowledgments', 'acknowledgements'],
    ['OASIS standards', '1.2', 'References', 'references'],
    ['AMQP 1.0', '0.1.2', 'Normative References', 'references'],
    ['HTML 4.01', '1.4', 'Copyright Notice', 'boilerplate'],
    ['RFC 9110, an appendix', 'B.1.2', 'References', 'references'],
    ['a document that numbers all its sections', '12', 'Index', 'back-index'],
  ])('is what it says in %s: %s %s', (_, number, heading, role) => {
    expect(inBody(number, heading)).toBe(role);
  });

  it('is what it says under a heading of its kind, and in no section', () => {
    expect(sectionRole('References', { number: '9.1.2', parent: 'references' })).toBe('references');
    expect(sectionRole('Notices', { number: '5.5', parent: 'boilerplate' })).toBe('boilerplate');
    expect(sectionRole('Index', { number: '2.6' })).toBe('back-index');
  });

  it('is an element or a kind of topic in DITA 1.0', () => {
    expect([sectionRole('reference'), sectionRole('copyright')]).toEqual([undefined, undefined]);
    expect(sectionRole('Reference', { parent: 'body' })).toBeUndefined();
    expect([sectionRole('Reference'), sectionRole('Copyright')]).toEqual([
      'references',
      'boilerplate',
    ]);
  });
});

describe('statedInformative', () => {
  it.each([
    'This section is non-normative.',
    'This section is nonnormative.',
    'This section is informative.',
    'This section is not normative.',
    'This section is not a normative part of this specification.',
    'This appendix is informative.',
    'This annex is not normative.',
    'This guideline is non-normative.',
    'The following section is non-normative.',
    'This section gives background. It is informative.',
    "This section describes uses. It's non-normative.",
    'The examples in this section are non-normative.',
    'Non-normative.',
    'This section and its subsections are informative only.',
    'This section and all its subsections are non-normative.',
    'This section is non normative.',
    'This subsection is informative (non-normative).',
    'This sub-section is non-normative.',
    'This chapter is informative (non-normative).',
    'This clause is informative.',
    'This section describes uses. It’s non-normative.',
    '(Non-normative) Many individuals participated in the creation of this document.',
    '(Informative) Many individuals participated in the creation of this document.',
  ])('reads "%s"', (paragraph) => {
    expect(statedInformative(paragraph)).toBe(true);
  });

  it.each([
    'This section is normative.',
    'This appendix is normative and binding.',
    'This annex is normative.',
    '(This appendix is normative)',
    'The content in this section is normative unless otherwise labeled except:',
    'The contents of this section are normative.',
    'This section is a normative portion of this specification, imposing requirements upon implementations.',
    'This normative section describes RIF-BLD by specializing RIF-FLD.',
    'This subsection is normative.',
    'This chapter is normative.',
    'This section and its subsections are normative, unless otherwise indicated.',
  ])('reads "%s"', (paragraph) => {
    expect(statedInformative(paragraph)).toBe(false);
  });

  it.each([
    ['RFC 6455 § 1.2', '_This section is non-normative._'],
    [
      'RFC 7950 § 4',
      'This non-normative section is intended to give a high-level overview of YANG to first-time readers.',
    ],
    ['RFC 8628 § 6', 'This section is a non-normative discussion of usability considerations.'],
    ['ECMA-262 § 4', 'This section contains a non-normative overview of the ECMAScript language.'],
    [
      'WS-Security 1.1.1, Appendix D',
      'This appendix provides a non-normative overview of the usage and processing models for the <wsse:SecurityTokenReference> element.',
    ],
    ['SMIL 1.0 and OpenID Authentication 2.0 § 14.1', '(non-normative)'],
    ['FIPS 186-5, Appendix C', '(Informative)'],
    ['CSS 1, Appendix A', '(This appendix is informative, not normative)'],
    ['CSS 1 § 1.1', 'This section is therefore informative, but not normative:'],
    ['DOM Level 3 Core § B.1.1', 'Note: This section is informative.'],
    ['TOSCA 2.0 § 1', 'The content in this section is non-normative.'],
    [
      'TOSCA 1.3 § 9.1',
      'This section contains are non-normative Artifact Types used in use cases.',
    ],
    ['TOSCA 1.3 § 9.3', 'This section contains non-normative node types referenced in use cases.'],
    ['WGSL § 8.20', 'This entire subsection is non-normative.'],
    [
      'TTML 2 § 1',
      'Unless specified otherwise, this section and its sub-sections are non-normative.',
    ],
    ['WebCGM 2.0 § 1', "This section's subsections are informative, unless otherwise indicated."],
    ['WebCGM 2.1 § 1', 'This chapter’s sections are informative, unless otherwise indicated.'],
    ['Flexbox § 10.1', 'This informative section presents a possible fragmentation algorithm.'],
    ['ITS 2.0, Appendix F', 'This section provides an informative algorithm to convert documents.'],
    [
      'RFC 8288, Appendix B',
      'This appendix outlines a set of non-normative algorithms: for parsing the Link header(s) out of a header set.',
    ],
    [
      'WS-Reliable Messaging 1.2, Appendix D',
      'This appendix specifies the non-normative state transition tables for RM Source and RM Destination.',
    ],
    ['MQTT 3.1.1 § 5.1', 'This Chapter is provided for guidance only and is Non Normative.'],
    [
      'MQTT 5.0 § 5.1',
      'This Chapter provides general implementation guidance so as not to restrict choices available and is therefore non-normative.',
    ],
  ])('reads the mark of %s', (_, paragraph) => {
    expect(statedInformative(paragraph)).toBe(true);
  });

  it.each([
    'This section defines informative response codes.',
    'All of this section is non-normative.',
    'The example is informative.',
    'As noted, this section is non-normative.',
    'This appendix contains the normative and informative references that are used in this document.',
    'This section, containing introductory and overview material, which is mostly informative, but does contain two normative subsections.',
    'The state machines shown in this section are largely informative.',
    // CSS 2.2 § 2.3: the subsections would take it over.
    'This section up to but not including its subsections is non-normative.',
  ])('finds nothing in "%s"', (paragraph) => {
    expect(statedInformative(paragraph)).toBeUndefined();
  });
});

describe('isConformance', () => {
  it.each([
    ['Conformance', true],
    ['CONFORMANCE', true],
    ['Conformance Criteria', false],
    ['Conformance and Error Handling', false],
    ['Document Conformance', false],
  ])('"%s": %s', (heading, expected) => {
    expect(isConformance(heading)).toBe(expected);
  });
});

it('looks for the mark of a heading in time proportional to its length', () => {
  const [small, large] = [1000, 8000].map((length) => '1'.repeat(length));
  expect(markedInformative(`${large} Non-normative text`)).toBe(true);
  expectCostRatio(
    28,
    () => markedInformative(small ?? ''),
    () => markedInformative(large ?? ''),
  );
});
