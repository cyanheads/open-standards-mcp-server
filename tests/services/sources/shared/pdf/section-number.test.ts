/**
 * @fileoverview Headings as NIST's files print them, split into number and words.
 * @module tests/services/sources/shared/pdf/section-number.test
 */

import { describe, expect, it } from 'vitest';
import { readHeading } from '../../../../../src/services/sources/shared/pdf/section-number.js';

describe('readHeading', () => {
  it.each([
    ['1. INTRODUCTION', '1', 'INTRODUCTION'],
    [
      '3.1.1 ZTA Using Enhanced Identity Governance',
      '3.1.1',
      'ZTA Using Enhanced Identity Governance',
    ],
    ['03.01.04 Separation of Duties', '03.01.04', 'Separation of Duties'],
    // A space that is missing, or stands inside the number: FIPS 140-2.
    ['1.1Security Level 1', '1.1', 'Security Level 1'],
    ['4. 11 Mitigation of Other Attacks', '4.11', 'Mitigation of Other Attacks'],
    ['Section 3 Requirements', '3', 'Requirements'],
    ['CHAPTER 2: THE FUNDAMENTALS', '2', 'THE FUNDAMENTALS'],
    ['2.3.  Glossary', '2.3', 'Glossary'],
    ['Appendix A: Glossary', 'A', 'Glossary'],
    ['APPENDIX B REFERENCES', 'B', 'REFERENCES'],
    ['Appendix c—Acronyms', 'C', 'Acronyms'],
    ['Annex 2 Test Vectors', '2', 'Test Vectors'],
    ['B.2.1 Conversion of a Bit String', 'B.2.1', 'Conversion of a Bit String'],
    ['A.1.Overview', 'A.1', 'Overview'],
    // Nothing but a number.
    ['4.2', '4.2', '4.2'],
    ['Appendix D', 'D', 'Appendix D'],
  ])('reads "%s"', (text, number, heading) => {
    expect(readHeading(`  ${text} `)).toEqual({ heading, number });
  });

  it.each([
    '01 January 2007',
    'Purpose',
    'A Statistical Test Suite',
    '800-53 Controls',
    '3DES Key Sizes',
    'Appendices',
    'Appendix Aspects',
    'Section Headings',
    '2024 Update',
    'AC-1 POLICY AND PROCEDURES',
  ])('finds no number in "%s"', (text) => {
    expect(readHeading(text)).toEqual({ heading: text });
  });
});
