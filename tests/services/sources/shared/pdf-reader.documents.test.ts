/**
 * @fileoverview Pages cut from NIST's publications and what the reader makes of them, compared with the pages as they are printed. A page is named by its place in the excerpt, which is never the number printed on it.
 * @module tests/services/sources/shared/pdf-reader.documents.test
 */

import { beforeAll, describe, expect, it } from 'vitest';
import type { ParsedSection } from '../../../../src/domain/model.js';
import {
  blockLines,
  headLine,
  plainPages,
  readPages,
  sectionAt,
  wordChanges,
} from '../../../helpers/pdf-pages.js';

/** An excerpt, read once for all of its tests. */
function excerpt(path: string) {
  let sections: ParsedSection[] = [];
  beforeAll(async () => {
    sections = await readPages(path);
  });
  return {
    heads: () => sections.map(headLine),
    section: (id: string) => sectionAt(sections, id),
    /** The whole text of the one block that begins with these words. */
    text(id: string, start: string): string {
      const found = sectionAt(sections, id).blocks.filter(({ text }) => text.startsWith(start));
      expect(found).toHaveLength(1);
      return found[0]?.text ?? '';
    },
    words: (furniture: RegExp[]) => wordChanges(path, sections, furniture),
  };
}

describe('SP 800-38D, pages vi, 1, and 2', () => {
  const pages = excerpt('nist/sp800-38d.pdf');

  it('takes a number tagged as the label of a list with the title behind it', () => {
    expect(pages.heads().slice(1)).toEqual([
      '# List of Figures (list-of-figures, toc) p1',
      '# 1 Purpose (1, body) p2',
      '# 2 Authority (2, body) p2',
      '# 3 Introduction (3, body) p2',
      '# 4 Definitions, Abbreviations, and Symbols (4, body) p3',
      '## 4.1 Definitions and Abbreviations (4.1 in 4, body) p3',
    ]);
  });

  it('links to the page of the file, not to the number printed on it', async () => {
    const lines = (await plainPages('nist/sp800-38d.pdf'))[1]?.split('\n');
    expect(lines?.at(-1)).toBe('1');
    expect(pages.section('1').url).toBe('https://nvlpubs.nist.gov/file.pdf#page=2');
  });

  it('puts the lines of a contents list in the section of the list', () => {
    const { blocks } = pages.section('list-of-figures');
    expect(blocks).toHaveLength(7);
    expect(blocks.map(({ depth, kind, text }) => [kind, depth, text.split(/ ?\.{4}/)[0]])).toEqual([
      ['list_item', 1, 'Figure 1: GHASHH (X1 || X2 || ... || Xm) = Ym'],
      ['list_item', 1, 'Figure 2: GCTRK (ICB, X1 || X2 || ... || Xn*) = Y1 || Y2 || ... || Yn*'],
      ['list_item', 1, 'Figure 3: GCM-AEK (IV, P, A) = (C, T).'],
      ['list_item', 1, 'Figure 4: GCM-ADK (IV, C, A, T) = P or FAIL'],
      ['paragraph', undefined, 'List of Tables'],
      ['list_item', 1, 'Table 1: Constraints with 32-bit Tags'],
      ['list_item', 1, 'Table 2: Constraints with 64-bit Tags'],
    ]);
  });

  it('joins a sentence over a page break under the page it begins on, and drops bullets', () => {
    expect(blockLines(pages.section('3'))).toEqual([
      'p2 text This Recommendation specifies an algorithm called … of the AES algorithm.',
      'p2 text GCM provides assurance of the confidentiality … that is not encrypted.',
      'p3 text If the GCM input is restricted … also apply to GMAC.',
      'p3 text GCM provides stronger authentication assurance than … 2) intentional, unauthorized modifications.',
      'p3 text The two functions of GCM are … characteristics, including the following:',
      'p3 item 1 The GCM functions are “online” in … arrives and is processed.',
      'p3 item 1 The GCM functions require only the … direction is not required).',
      'p3 item 1 The authenticity of the protected data … from its encrypted form.',
      'p3 item 1 If the unique initialization string is … mechanism can be pre-computed.',
      'p3 item 1 If some or all of the … mechanism can be pre-computed.',
      'p3 text An important caution to the use … Secs. 9.1 and 9.2.',
      'p3 text The designers of GCM are McGrew … performance in Ref. [7].',
    ]);
    expect(pages.text('3', 'GCM provides assurance')).toContain(
      'using a universal hash function that is defined over a binary Galois (i.e., finite) field.',
    );
  });

  it('leaves out the running head and the page number, and nothing else', async () => {
    expect(await pages.words([/^NIST Special Publication 800-38D$/gm, /^(?:vi|1|2)$/gm])).toEqual({
      added: [],
      lost: [],
    });
  });
});

describe('SP 800-207, pages 9 to 11', () => {
  const pages = excerpt('nist/sp800-207.pdf');

  it('takes the headings by their tags when the outline has fewer than five entries', () => {
    expect(pages.heads()).toEqual([
      '# 3 Logical Components of Zero Trust Architecture (3, body) p1',
      '## 3.1 Variations of Zero Trust Architecture Approaches (3.1 in 3, body) p3',
      '### 3.1.1 ZTA Using Enhanced Identity Governance (3.1.1 in 3.1, body) p3',
    ]);
  });

  it('keeps text that is in no tag with the text before it', () => {
    expect(pages.text('3', 'Policy enforcement point (PEP)')).toMatch(
      /Beyond the PEP is the trust zone \(see Section 2\) hosting the enterprise resource\.$/,
    );
  });

  it('puts a footnote behind the item that has its mark', () => {
    const { blocks } = pages.section('3');
    const at = blocks.findIndex(({ kind }) => kind === 'note');
    expect(blocks[at - 1]?.text).toMatch(/^Enterprise public key infrastructure \(PKI\): /);
    expect(blocks[at - 1]?.text).toContain('the Federal PKI, which may or may not be');
    expect(blocks[at]).toEqual({
      informative: true,
      kind: 'note',
      marker: '4',
      page: 3,
      text: 'https://www.idmanagement.gov/topics/fpki/',
    });
    expect(blocks[at + 1]?.text).toMatch(/^ID management system: /);
  });

  // The file has one tag for the items "Policy administrator (PA)" and "Policy enforcement point (PEP)", each with its bullet.
  it('makes an item of each bullet, also when one tag holds several', () => {
    const items = pages.section('3').blocks.filter(({ text }) => text.startsWith('Policy '));
    expect(items).toHaveLength(3);
  });

  it('leaves out the running head, the line up the margin, and the page number, and nothing else', async () => {
    const furniture = [
      /^NIST SP 800-207\s+ZERO TRUST ARCHITECTURE$/gm,
      /This publication is available free of charge from: \S+/g,
      /^(?:9|10|11)$/gm,
    ];
    // The mark of the footnote, which its note has as `marker`.
    expect(await pages.words(furniture)).toEqual({ added: [], lost: ['4'] });
  });
});

describe('FIPS 186-5, pages 44 to 46', () => {
  const pages = excerpt('nist/fips186-5.pdf');

  it('makes items of the steps that are set as paragraphs', () => {
    expect(blockLines(pages.section('A.2.1'))).toEqual([
      'p1 text In this method, more bits are … step 6 is negligible.',
      'p1 text The following process or its equivalent … an ECDSA key pair.',
      'p1 text Input:',
      // One number alone is no proof of a list.
      'p1 text 1. (q, FR, a, b {, domain_parameter_seed}, G, n, h)',
      'p1 text The domain parameters that are used … on the elliptic curve.',
      'p1 text Output:',
      'p1 item 1 [1.] status The status returned from the … SUCCESS or an ERROR.',
      'p1 item 1 [2.] (d, Q) The generated private and … the interval [1, n–1].',
      'p1 text Process:',
      'p1 item 1 [1.] N = len(n). Comment: Check that … Table 1 (Section 6.1.1).',
      'p1 item 1 [2.] If N is invalid, then return an ERROR indication, Invalid_d, and Invalid_Q.',
      'p1 item 1 [3.] Obtain a string returned_bits of size … indication, Invalid_d, and Invalid_Q.',
      'p1 item 1 [4.] Convert returned_bits to the (non-negative) integer … indication, Invalid_d, and Invalid_Q.',
      'p2 item 1 [5.] Q = [d]G.',
      'p2 item 1 [6.] Return SUCCESS, d, and Q.',
      'p2 text Table A.2: Minimum recommended and required … over prime fields GF(p).',
      'p2 table 7 Prime p\tMinimum output-size l (Required)\tMinimum output-size l (Recommended)\np224\t224\t224\np256\t288\t352\np384\t384\t384\np521\t521\t521\np255\t252\t252\np448\t446\t446',
      'p2 note [15] The primes in this column correspond … specified in SP 800-186.',
    ]);
  });

  it('joins a step over a page break before a capital, after a word that ends no sentence', () => {
    // The file writes the exponent of 2 as "−t".
    expect(pages.text('A.2.1', 'Convert returned_bits')).toBe(
      'Convert returned_bits to the (non-negative) integer d using the procedure in Appendix A.4.1 or an equivalent process with the value of ε set to 2^(−t), where t is an integer at least 64. If the procedure outputs INVALID, return an ERROR indication, Invalid_d, and Invalid_Q.',
    );
  });

  it('keeps the hyphen of a number that a line end divides', () => {
    expect(pages.text('A.2.1', 'Obtain a string')).toContain(
      '(i.e., the security strength associated with N; see SP 800-57, Part 1) or more.',
    );
  });

  it('goes on with a paragraph on the next page as a block of its own when it was finished', () => {
    expect(blockLines(pages.section('A.2.2')).slice(-9)).toEqual([
      'p2 item 1 [2.] (d, Q) The generated private and … the interval [1, n–1].',
      'p3 text Process:',
      'p3 item 1 [1.] N = len(n).',
      'p3 text Comment: Check that N ≥ 224; see Table 1 (Section 6.1.1).',
      'p3 item 1 [2.] If N is invalid, then return an ERROR indication, Invalid_d, and Invalid_Q.',
      'p3 item 1 [3.] Obtain a string of N returned_bits … indication, Invalid_d, and Invalid_Q.',
      'p3 item 1 [4.] Convert returned_bits to the (non-negative) integer … indication, Invalid_d, and Invalid_Q.',
      'p3 item 1 [5.] Q = [d]G.',
      'p3 item 1 [6.] Return SUCCESS, d, and Q.',
    ]);
  });

  it('leaves out the running head, the page number, and the mark of the footnote, and nothing else', async () => {
    const furniture = [/^FIPS 186-5\s+DIGITAL SIGNATURE STANDARD \(DSS\)$/gm, /^4[456]$/gm];
    // "Prime" with a raised 15, which PDF.js writes as one word.
    expect(await pages.words(furniture)).toEqual({ added: ['Prime'], lost: ['Prime15'] });
  });
});

describe('FIPS 203, page 36', () => {
  const pages = excerpt('nist/fips203.pdf');

  it('puts a footnote that stands inside a paragraph behind it, and nests a list in its step', () => {
    expect(blockLines(pages.section('front')).slice(1)).toEqual([
      'p1 text checks on the key pair. While … pair was properly generated.',
      'p1 text Key pair check. To check a … perform the following checks:',
      'p1 note [1] In discussions of input checking, the … has passed the check).',
      'p1 item 1 [1.] (Seed consistency) If a seed (𝑑, … equal to (ek, dk).',
      'p1 item 1 [2.] (Encapsulation key check) Check ek as specified in Section 7.2.',
      'p1 item 1 [3.] (Decapsulation key check) Check dk as specified in Section 7.3.',
      'p1 item 1 [4.] (Pair-wise consistency) Perform the following steps:',
      'p1 text $',
      'p1 item 2 [i.] Generate an array of 32 random … 𝑚 ←− 𝔹^32 .',
      'p1 item 2 [ii.] Perform (𝐾, 𝑐) ← ML-KEM.Encaps_internal(ek, 𝑚).',
      'p1 item 2 [iii.] Perform 𝐾′ ← ML-KEM.Decaps_internal(dk, 𝑐).',
      'p1 item 2 [iv.] Reject unless 𝐾 == 𝐾′ .',
      'p1 text It is important to note that … produced output of ML-KEM.KeyGen.',
    ]);
  });

  // The page has one sentence: "To check a candidate key pair (ek, dk), perform the following checks:".
  it('joins the two halves of a line that a footnote stands between', () => {
    expect(blockLines(pages.section('front'))[2]).toBe(
      'p1 text Key pair check. To check a … perform the following checks:',
    );
  });

  it('drops a hyphen that the file calls a soft one, and keeps the others', () => {
    const text = pages.text('7.2', 'The encapsulation algorithm');
    expect(text).toContain('(Algorithm 20) accepts an encapsulation key as input');
    expect(pages.text('front', '(Pair-wise')).toBe(
      '(Pair-wise consistency) Perform the following steps:',
    );
  });

  it('leaves out the running head, the page number, and the mark, and nothing else', async () => {
    const furniture = [/^FIPS 203\s+MODULE-LATTICE-BASED KEY-ENCAPSULATION MECHANISM$/gm, /^36$/gm];
    expect(await pages.words(furniture)).toEqual({
      added: ['1', '32', 'In', 'encapsulation', 'pair', '𝔹'],
      // The mark twice, a soft hyphen at a line's end, and an exponent.
      lost: ['1In', 'encapsula', 'pair1', 'tion', '𝔹32'],
    });
  });
});

describe('FIPS 140-3, pages iii to vi, the contents, and pages 1 and 2', () => {
  const pages = excerpt('nist/fips140-3.pdf');

  it('gives a number to the body before the announcement, and the role `front` to what stands before the contents', () => {
    expect(pages.heads()).toEqual([
      '# Announcement Section (announcement-section, front) p1',
      '# 1 Name of Standard (1~2, front) p1',
      '# 2 Category of Standard (2~2, front) p1',
      '# 3 Explanation (3~2, front) p1',
      '# 4 Approving Authority (4, front) p1',
      '# 5 Maintenance Agency (5, front) p2',
      '# 6 Applicability (6, front) p2',
      '# 7 Applications (7, front) p2',
      '# 8 Specifications (8, front) p2',
      '# 9 Implementations (9, front) p2',
      '# 10 Approved Security Functions (10, front) p2',
      '# 11 Interpretation (11, front) p3',
      '# 12 Implementation Schedule (12, front) p3',
      '# 13 Qualifications (13, front) p3',
      '# 14 Where to obtain copies of this Standard (14, front) p4',
      '# Security Requirements for Cryptographic Modules (security-requirements-for-cryptographic-modules, front) p5',
      '# Table of Contents (table-of-contents, toc) p5',
      '# 1 INTRODUCTION (1, body) p6',
      '# 2 DOCUMENT BASIS (2, body) p6',
      '# 3 APPLICABLE STANDARDS (3, body) p7',
      '## 3.1 Normative References (3.1 in 3, references) p7',
      '## 3.2 International standards (3.2 in 3, body) p7',
      '## 3.3 Documents Modifying ISO/IEC 19790:2012(E) (3.3 in 3, body) p7',
    ]);
  });

  it('begins a section at a paragraph that begins with its title, and leaves the title in the text', () => {
    expect(blockLines(pages.section('2~2'))).toEqual([
      'p1 item 1 [2.] Category of Standard. Computer Security Standard, Cryptography.',
    ]);
    expect(blockLines(pages.section('8'))).toEqual([
      'p2 text 8. Specifications. Federal Information Processing Standard … for Cryptographic Modules (affixed).',
    ]);
  });

  // On that page the file has one tag for the items b, c, and d, each of which begins a line of its own.
  it('nests a list that goes on on the next page, where one tag holds several items', () => {
    const { blocks } = pages.section('10');
    expect(blocks.map(({ depth, marker, page }) => [page, depth, marker])).toEqual([
      [2, 1, '10.'],
      [2, 2, 'a.'],
      [3, 2, 'b.'],
      [3, 2, 'c.'],
      [3, 2, 'd.'],
    ]);
    expect(blocks[1]?.text).toBe('specified in a Federal Information Processing Standard (FIPS),');
    expect(blocks[2]?.text).toMatch(/^adopted in a FIPS and specified either in an appendix /);
  });

  it('reads a table that has only a header row by its tags', () => {
    const table = pages.section('3.3').blocks.at(-1);
    expect(table?.headerRows).toBe(1);
    const rows = table?.text.split('\n').map((row) => row.split('\t'));
    expect(rows).toHaveLength(6);
    expect(rows?.[0]).toEqual([
      'NIST SP 800-140A CMVP Documentation Requirements',
      'modifies:',
      'ISO/IEC 19790:2012(E) Annex A',
    ]);
    expect(rows?.[5]).toEqual([
      'NIST SP 800-140F CMVP Approved Non-Invasive Attack Mitigation Test Metrics',
      'modifies:',
      'ISO/IEC 19790:2012(E) Annex F',
    ]);
  });
});

describe('FIPS 140-2, pages 20, 39, and 49', () => {
  const pages = excerpt('nist/fips140-2.pdf');

  it('takes a number that the page has and the outline lacks, and one with a space inside it', () => {
    // The outline says "Physical Security" and "4. 11 Mitigation of Other Attacks".
    expect(pages.heads().slice(1)).toEqual([
      '## 4.5 Physical Security (4.5 in front, body) p1',
      '## 4.11 Mitigation of Other Attacks (4.11 in front, body) p2',
    ]);
  });

  it('makes no section of an entry whose title stands only in a table', () => {
    // Its outline leads to "Role", "Authentication", "Authentication Data", and "Authorized Services" on this page.
    const onPage = pages.section('4.11').blocks.filter(({ page }) => page === 3);
    expect(onPage.map(({ headerRows, kind, text }) => [kind, headerRows, text])).toEqual([
      ['table', 0, 'Role\tType of Authentication\tAuthentication Data\n…\t…\t… …\n…\t…\t… …'],
      ['paragraph', undefined, 'Table C1. Roles and Required Identification and Authentication'],
      ['table', 0, 'Authentication Mechanism\tStrength of Mechanism\n…\t…\n…\t…'],
      ['paragraph', undefined, 'Table C2. Strengths of Authentication Mechanisms'],
      ['table', 0, 'Role\tAuthorized Services\n…\t… …\n…\t… …'],
      ['paragraph', undefined, 'Table C3. Services Authorized for Roles'],
      [
        'table',
        0,
        'Service\tCryptographic Keys and CSPs\tType(s) of Access (e.g., RWE)\n…\t… …\t… …\n…\t… …\t… …',
      ],
      ['paragraph', undefined, 'Table C4. Access Rights within Services'],
    ]);
  });

  // Three bullets of one list, all printed at one place. The file marks the second one as an artifact.
  it('gives the items of one list one depth when a bullet is not in the tags', () => {
    const items = pages
      .section('4.5')
      .blocks.filter(({ text }) => /^(?:Single|Multiple)-chip/.test(text));
    expect(items.map(({ depth }) => depth)).toEqual([1, 1, 1]);
  });

  it('leaves out the page numbers, and nothing else', async () => {
    expect(await pages.words([/^(?:20|39|49)$/gm])).toEqual({ added: [], lost: [] });
  });
});

describe('FIPS 200, the contents and pages 4 and 6, a file without an outline', () => {
  const pages = excerpt('nist/fips200.pdf');

  it('finds the sections that the contents name, also those tagged as paragraphs', () => {
    expect(pages.heads()).toEqual([
      '# Front matter (front, front) p1',
      '# TABLE OF CONTENTS (table-of-contents, toc) p1',
      '# 4 SECURITY CONTROL SELECTION (4, body) p2',
      '# A TERMS AND DEFINITIONS (A, body) p3',
    ]);
  });

  it('puts all the footnotes of a paragraph behind it, in their order', () => {
    expect(blockLines(pages.section('4')).slice(1, 8)).toEqual([
      'p2 note [5] Organizations must use the most current … security control selection process.',
      'p2 note [6] The Office of Management and Budget … or modification of information.',
      'p2 note [7] Security categorization must be accomplished as … owners, and information owners.',
      'p2 note [8] Tailoring guidance for security control baselines … NIST Special Publication 800-53.',
      'p2 item 1 For low-impact information systems, organizations must, … low baseline are satisfied.',
      'p2 item 1 For moderate-impact information systems, organizations must, … moderate baseline are satisfied.',
      'p2 item 1 For high-impact information systems, organizations must, … high baseline are satisfied.',
    ]);
  });

  it('leaves out the running head, the page number, and the marks, and nothing else', async () => {
    const furniture = [
      /^FIPS Publication 200\s+Minimum Security Requirements for Federal Information and Information Systems$/gm,
      /^(?:vi|4|6)$/gm,
    ];
    expect(await pages.words(furniture)).toEqual({
      // Two marks that PDF.js writes as part of the word before them, and "Appendix", which became the number A.
      added: ['security', 'tailored'],
      lost: ['5', '7', 'APPENDIX', 'security6', 'tailored8'],
    });
  });
});

describe('FIPS 180-4, pages v, 5, and 10, with formulas in Symbol', () => {
  const pages = excerpt('nist/fips180-4.pdf');

  it('writes the characters of the font Symbol, and exponents with their sign', () => {
    expect(pages.text('2.2.2', 'ROTR')).toBe(
      'ROTR^n(x) The rotate right (circular right shift) operation, where x is a w-bit word and n is an integer with 0 ≤ n < w, is defined by ROTR^n(x)=(x >> n) ∨ (x << w - n).',
    );
    expect(pages.text('2.2.2', '+')).toBe('+ Addition modulo 2^w.');
    expect(
      pages
        .section('4.1.1')
        .blocks.slice(1)
        .map(({ text }) => text),
    ).toEqual([
      'Ch(x, y, z)=(x ∧y) ⊕ ( ¬x ∧z) 0 ≤ t ≤ 19',
      'Parity(x, y, z)=x ⊕ y ⊕ z 20 ≤ t ≤ 39 ft (x, y, z) = (4.1)',
      'Maj(x, y, z)=(x ∧y) ⊕ (x ∧z) ⊕ (y ∧z) 40 ≤ t ≤ 59',
      'Parity(x, y, z)=x ⊕ y ⊕ z 60 ≤ t ≤ 79.',
    ]);
  });

  // The page has "0 ≤ n < w", "∧ Bitwise AND operation.", and "Ch(x, y, z) = (x ∧ y) ⊕ (¬x ∧ z) (4.2)".
  it('puts the pieces of a line in their order on the page when the file draws them in another', () => {
    expect(pages.text('2.2.2', 'ROTL')).toContain('an integer with 0 ≤ n < w, is defined by');
  });
  it('puts a sign that is drawn after its line at the beginning of the line', () => {
    expect(blockLines(pages.section('2.2.2'))[1]).toBe('p2 text ∧ Bitwise AND operation.');
  });
  it('puts the letters of a formula in their order on the page', () => {
    const formula = pages.section('4.1.2').blocks[1]?.text.replaceAll(' ', '');
    expect(formula).toBe('Ch(x,y,z)=(x∧y)⊕(¬x∧z)(4.2)');
  });
});

describe('FIPS 198-1, pages 4 and 5', () => {
  const pages = excerpt('nist/fips198-1.pdf');

  it('keeps the labels of a drawing that is tagged as an artifact inside the tree', () => {
    const drawing = pages.section('table-1-the-hmac-algorithm').blocks.at(-1);
    expect(drawing).toMatchObject({ kind: 'paragraph', page: 2 });
    for (const label of ['Steps 1-3:', 'Determine K0', 'Step 9:', 'H((K0 ⊕ ipad) || text)']) {
      expect(drawing?.text).toContain(label);
    }
  });

  it('reads the rows of a table with its header row', () => {
    const table = pages.section('table-1-the-hmac-algorithm').blocks[0];
    expect(table).toMatchObject({ headerRows: 1, kind: 'table', page: 1 });
    expect(table?.text.split('\n')).toEqual([
      'STEPS\tSTEP-BY-STEP DESCRIPTION',
      'Step 1\tIf the length of K = B: set K0 = K. Go to step 4.',
      'Step 2\tIf the length of K > B: hash K to obtain an L byte string, then append (B-L) zeros to create a B-byte string K0 (i.e., K0 = H(K) || 00...00). Go to step 4.',
      'Step 3\tIf the length of K < B: append zeros to the end of K to create a B-byte string K0 (e.g., if K is 20 bytes in length and B = 64, then K will be appended with 44 zero bytes x’00’).',
      'Step 4\tExclusive-Or K0 with ipad to produce a B-byte string: K0 ⊕ ipad.',
      "Step 5\tAppend the stream of data 'text' to the string resulting from step 4: (K0 ⊕ ipad) || text.",
      'Step 6\tApply H to the stream generated in step 5: H((K0 ⊕ ipad) || text).',
      'Step 7\tExclusive-Or K0 with opad: K0 ⊕ opad.',
      'Step 8\tAppend the result from step 6 to step 7: (K0 ⊕ opad) || H((K0 ⊕ ipad) || text).',
      'Step 9\tApply H to the result from step 8: H((K0 ⊕ opad )|| H((K0 ⊕ ipad) || text)).',
    ]);
  });

  it('leaves out the page numbers, and nothing else', async () => {
    expect(await pages.words([/^[45]$/gm])).toEqual({ added: [], lost: [] });
  });
});

describe('SP 800-88 Rev. 2, pages 12 and 37', () => {
  const pages = excerpt('nist/sp800-88r2.pdf');

  it('puts the footnotes of a table behind the table, and takes their marks out of its cells', () => {
    const { blocks } = pages.section('3.2.1');
    const at = blocks.findIndex(({ kind }) => kind === 'table');
    expect(blocks[at]?.text.split('\n').at(-1)).toBe(
      'ISM Encryption\tThe security strength and validity of the implementation of the encryption algorithm/mode used to protect the target data.\tFIPS 140-3 [1] FIPS 197 [30] SP 800-38A [4] SP 800-38E [27]',
    );
    expect(blockLines(pages.section('3.2.1')).slice(at + 1, at + 3)).toEqual([
      'p1 note [8] Conformance testing for FIPS 140-3 is … Algorithm Validation Program (CAVP).',
      'p1 note [9] Electronic codebook (ECB) mode is not allowed.',
    ]);
  });

  it('keeps a form that the file marks as an artifact', () => {
    const form = pages.section('3.2.1').blocks.filter(({ page }) => page === 2);
    const text = form.map((block) => block.text).join(' ');
    for (const label of ['PERSON PERFORMING SANITIZATION', 'Serial Number:', 'Concurrence']) {
      expect(text).toContain(label);
    }
  });

  it('leaves out the running head, the page number, and the marks, and nothing else', async () => {
    const furniture = [
      /^NIST SP 800-88r2\s+Guidelines for Media Sanitization$/gm,
      /^September 2025$/gm,
      /^(?:12|37)$/gm,
    ];
    expect(await pages.words(furniture)).toEqual({
      added: ['3', '38A', 'modules'],
      lost: ['38', '38A9', 'modules7'],
    });
  });
});
