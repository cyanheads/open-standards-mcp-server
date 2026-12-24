/**
 * @fileoverview What a section is for, from its heading, and whether a document marks a section as information only.
 * @module tests/services/sources/shared/section-roles
 */

import { describe, expect, it } from 'vitest';
import type { SectionRole } from '../../../../src/domain/model.js';
import {
  markedInformative,
  sectionRole,
  statedInformative,
} from '../../../../src/services/sources/shared/section-roles.js';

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
        'Appendices',
        'List of Figures',
        'List of Tables',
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
    ['References (Normative)', 'references'],
    ['Appendix A: Revision History', 'changes'],
    ['Appendix A. (Informative) Acknowledgments', 'acknowledgements'],
    ['Appendix: Copyright and Licensing', 'boilerplate'],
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
    ['Informative References', undefined],
    ['Uses of (informative) text', undefined],
    ['Conformance', undefined],
  ])('"%s": %s', (heading, expected) => {
    expect(markedInformative(heading)).toBe(expected);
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
  ])('reads "%s"', (paragraph) => {
    expect(statedInformative(paragraph)).toBe(true);
  });

  it.each(['This section is normative.', 'This appendix is normative and binding.'])(
    'reads "%s"',
    (paragraph) => {
      expect(statedInformative(paragraph)).toBe(false);
    },
  );

  it.each([
    'This section defines informative response codes.',
    'All of this section is non-normative.',
    'The example is informative.',
    'As noted, this section is non-normative.',
  ])('finds nothing in "%s"', (paragraph) => {
    expect(statedInformative(paragraph)).toBeUndefined();
  });
});
