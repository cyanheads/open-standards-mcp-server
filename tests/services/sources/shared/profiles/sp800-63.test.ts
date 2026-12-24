/**
 * @fileoverview NIST's Digital Identity Guidelines, SP 800-63-4 and its volumes A and B: excerpts of the pages, against values written by hand from them. The numbers are the ones that NIST's own references give ("Sec. 3.2.5" leads to "Phishing Resistance"), since the pages don't print them.
 * @module tests/services/sources/shared/profiles/sp800-63
 */

import { describe, expect, it } from 'vitest';
import type { ParsedSection } from '../../../../../src/domain/model.js';
import { documentNotices } from '../../../../../src/services/sources/shared/document-notices.js';
import { readHtml } from '../../../../../src/services/sources/shared/html-reader.js';
import { sp80063 } from '../../../../../src/services/sources/shared/profiles/sp800-63.js';
import { fixtureText } from '../../../../helpers/fixtures.js';
import { replaced } from '../../../../helpers/nist-site.js';
import {
  documentIds,
  documentWords,
  firstWords,
  pageIds,
  pageWords,
  wordsAt,
} from '../../../../helpers/page-words.js';

const VOLUMES = ['sp800-63', 'sp800-63a', 'sp800-63b'] as const;
type Volume = (typeof VOLUMES)[number];

const pageOf = (volume: Volume) => fixtureText(`nist/pages/${volume}.html`);
const readPage = (volume: Volume, html = pageOf(volume)) =>
  readHtml([{ html, url: `https://pages.nist.gov/800-63-4/${volume}.html` }], sp80063());
const sectionsOf = (volume: Volume) => readPage(volume).sections;

function section(volume: Volume, id: string): ParsedSection {
  const found = sectionsOf(volume).find((each) => each.id === id);
  if (found === undefined) throw new Error(`${volume} has no section ${id}.`);
  return found;
}

/** Id, heading, enclosing section, and anchor. */
const outline = (volume: Volume) =>
  sectionsOf(volume).map(({ anchor, heading, id, parent }) => [id, heading, parent, anchor]);

const none = undefined;

describe('the numbers, which are not on the page', () => {
  it('count each heading within the one around it, from the chapter that the page names', () => {
    expect(outline('sp800-63b')).toEqual([
      ['front', 'NIST Special Publication 800-63B', none, none],
      ['abstract', 'ABSTRACT', none, 'abstract'],
      ['keywords', 'Keywords', none, 'keywords'],
      ['1', 'Introduction', none, 'introduction'],
      ['1.1', 'Notations', '1', 'notations'],
      ['1.2', 'Document Structure', '1', 'document-structure'],
      ['2', 'Authentication Assurance Levels', none, 'AAL_SEC4'],
      ['2.1', 'Authentication Assurance Level 1', '2', 'authentication-assurance-level-1'],
      ['2.1.1', 'Permitted Authenticator Types', '2.1', 'permitted-authenticator-types'],
      ['2.1.2', 'Authenticator and Verifier Requirements', '2.1', 'aal1req'],
      ['2.2', 'Authentication Assurance Level 2', '2', 'authentication-assurance-level-2'],
      ['2.3', 'Authentication Assurance Level 3', '2', 'aal3'],
      ['2.4', 'General Requirements', '2', 'general-requirements'],
      ['2.4.1', 'Security Controls', '2.4', 'security-controls'],
      ['2.4.2', 'Records Retention Policy', '2.4', 'records-retention-policy'],
      ['2.4.3', 'Privacy Requirements', '2.4', 'aal_privacy'],
      ['2.4.4', 'Redress Requirements', '2.4', 'redress-requirements'],
      ['2.5', 'Summary of Requirements', '2', 'summary-of-requirements'],
      ['3', 'Authenticator and Verifier Requirements', none, 'AAL_SEC5'],
      ['3.1', 'Requirements by Authenticator Type', '3', 'reqauthtype'],
      ['3.1.1', 'Passwords', '3.1', 'password'],
      ['3.1.1.1', 'Password Authenticators', '3.1.1', 'password-authenticators'],
      ['3.1.1.2', 'Password Verifiers', '3.1.1', 'passwordver'],
      ['3.2', 'General Authenticator Requirements', '3', 'general-authenticator-requirements'],
      ['3.2.1', 'Physical Authenticators', '3.2', 'physical-authenticators'],
      ['3.2.2', 'Rate Limiting (Throttling)', '3.2', 'throttle'],
      ['3.2.3', 'Use of Biometrics', '3.2', 'biometric_use'],
      ['3.2.4', 'Attestation', '3.2', 'attestation'],
      ['3.2.5', 'Phishing Resistance', '3.2', 'verifimpers'],
      ['3.2.6', 'Verifier-CSP or IdP Communications', '3.2', 'csp-verifier'],
      ['3.2.7', 'Replay Resistance', '3.2', 'replay'],
      ['3.2.8', 'Authentication Intent', '3.2', 'intent'],
      ['3.2.9', 'Restricted Authenticators', '3.2', 'restricted'],
      ['3.2.10', 'Activation Secrets', '3.2', 's-5-2-10'],
      ['3.2.11', 'Connected Authenticators', '3.2', 's-5-2-11'],
      ['3.2.11.1', 'Wired Connections', '3.2.11', 'wired-connections'],
      ['3.2.11.2', 'Wireless Connections', '3.2.11', 'wireless-connections'],
      ['3.2.12', 'Random Values', '3.2', 'randomness'],
      ['3.2.13', 'Exportability', '3.2', 'export'],
      ['4', 'Authenticator Event Management', none, 'sec6'],
      ['4.1', 'Authenticator Binding', '4', 'binding'],
      ['4.2', 'Account Recovery', '4', 'recovery'],
      ['4.3', 'Loss, Theft, Damage, and Compromise', '4', 'loss-theft-damage-and-compromise'],
      ['4.4', 'Expiration', '4', 'expiration'],
      // The excerpt has no chapter 5.
      ['6', 'Threats and Security Considerations', none, 'sec8'],
      ['6.1', 'Authenticator Threats', '6', 'authenticator-threats'],
      ['references', 'References', none, 'references'],
      ['A', 'Strength of Passwords', none, 'appA'],
      // The page has the id "introduction" here too, and a link to it opens chapter 1.
      ['A.1', 'Introduction', 'A', none],
      ['B', 'Syncable Authenticators', none, 'appB'],
      ['B.1', 'Introduction', 'B', none],
      ['B.2', 'Cloning Authentication Keys', 'B', 'cloning'],
      ['C', 'List of Symbols, Abbreviations, and Acronyms', none, 'abbr'],
      ['D', 'Glossary', none, 'def-and-acr'],
      ['E', 'Change Log', none, 's-d'],
    ]);
  });

  it('are the ids, and a heading without a chapter has none', () => {
    const sections = sectionsOf('sp800-63b');
    const unnumbered = sections.filter(({ number }) => number === undefined);
    expect(unnumbered.map(({ id }) => id)).toEqual(['front', 'abstract', 'keywords', 'references']);
    const numbered = sections.filter(({ number }) => number !== undefined);
    expect(numbered.map(({ number }) => number)).toEqual(numbered.map(({ id }) => id));
    // As deep as its number has parts.
    expect(numbered.map(({ level }) => level)).toEqual(
      numbered.map(({ id }) => id.split('.').length),
    );
  });

  it('link a heading whose id an earlier one has to the appendix around it', () => {
    const page = 'https://pages.nist.gov/800-63-4/sp800-63b.html';
    expect(
      sectionsOf('sp800-63b')
        .filter(({ heading }) => heading === 'Introduction')
        .map(({ id, ids, url }) => [id, ids, url]),
    ).toEqual([
      ['1', ['introduction'], `${page}#introduction`],
      ['A.1', none, `${page}#appA`],
      ['B.1', none, `${page}#appB`],
    ]);
  });

  it('tell two appendices B apart', () => {
    expect(
      sectionsOf('sp800-63a')
        .filter(({ number }) => number === 'B')
        .map(({ anchor, heading, id }) => [id, heading, anchor]),
    ).toEqual([
      ['B', 'Training Requirements', 'TrainingReqs'],
      ['B~2', 'List of Symbols, Abbreviations, and Acronyms', 'abbr'],
    ]);
  });

  it('are not taken from a heading that has a number in its words', () => {
    expect(outline('sp800-63').slice(-3)).toEqual([
      ['C', 'Change Log', none, 'changelog'],
      ['C.1', 'SP 800-63-1', 'C', 'sp-800-63-1'],
      ['C.2', 'SP 800-63-2', 'C', 'sp-800-63-2'],
    ]);
    // No heading of the four volumes begins with a number yet.
    const html = replaced(pageOf('sp800-63b'), '    Attestation <a', '    240 Meters <a');
    expect(readPage('sp800-63b', html).sections.find(({ id }) => id === '3.2.4')).toMatchObject({
      heading: '240 Meters',
      number: '3.2.4',
    });
  });
});

describe('what a page shows', () => {
  const NAVIGATION = [
    // The menu of the site.
    /<nav[\s\S]*?<\/nav>/g,
    // The switch between one page and several.
    /<div class="page-switch">[\s\S]*?<\/div>/g,
    // The numbers of the footnotes, which the document has by their place.
    /<a href="#fn:[^>]*>\d+<\/a>/g,
  ];
  // A command for the typesetting of the PDF.
  const LEFT_OUT = {
    'sp800-63': NAVIGATION,
    'sp800-63a': NAVIGATION,
    'sp800-63b': [...NAVIGATION, /\\clearpage/g],
  };

  it.each(VOLUMES)('is all in the document, in the order of the page: %s', (volume) => {
    const unnumbered = sectionsOf(volume).map(({ number: _, ...rest }) => rest);
    const words = pageWords(pageOf(volume), LEFT_OUT[volume]);
    expect(words.length).toBeGreaterThan(500);
    expect(documentWords(unnumbered)).toEqual(words);
  });

  it.each(VOLUMES)('can be cited by every id and every named anchor: %s', (volume) => {
    const html = pageOf(volume);
    const sections = sectionsOf(volume);
    const names = [...html.matchAll(/<a [^>]*\sname="([^"]+)"/g)].map(([, name]) => name);
    expect(names.length).toBeGreaterThanOrEqual(volume === 'sp800-63' ? 0 : 3);
    const ids = new Set([...pageIds(html, [/<nav[\s\S]*?<\/nav>/g]), ...names]);
    expect(documentIds(sections)).toEqual([...ids].sort());
    for (const { ids = [], text } of sections.flatMap(({ blocks }) => blocks)) {
      for (const id of ids) {
        // The mark of a footnote stands inside its block.
        if (id.startsWith('fnref:')) continue;
        expect(firstWords(text, 4)).toEqual(wordsAt(html, id, 4));
      }
    }
  });

  it('has no arrow back from a footnote, and no icon after a heading', () => {
    const texts = sectionsOf('sp800-63b').flatMap(({ blocks, heading }) => [
      heading,
      ...blocks.map(({ text }) => text),
    ]);
    expect(pageOf('sp800-63b')).toContain('&#8617;');
    expect(texts.filter((text) => /↩|\\clearpage|single page/.test(text))).toEqual([]);
    expect(texts.filter((text) => text !== text.trim())).toEqual([]);
  });
});

describe('the blocks', () => {
  it('have a footnote’s mark taken out without a trace', () => {
    const { blocks } = section('sp800-63b', '3.2.11.2');
    expect(blocks.at(1)).toEqual({
      kind: 'paragraph',
      anchor: 'fnref:range',
      ids: ['fnref:range'],
      text: 'The potential for such attacks on wireless connections depends on the technology’s effective range. To minimize the attack surface for threats to the authenticator-endpoint connection, the authentication process SHALL require physical proximity between the authenticator and endpoint by establishing a wireless connection with a range of no more than 240 meters.',
    });
    // In the middle of a sentence.
    expect(section('sp800-63b', '3.2.1').blocks.at(0)?.text).toContain(
      'SHALL provide a mechanism to invalidate the authenticator immediately',
    );
  });

  it('are notes in a quotation and at the end of a chapter, where no number belongs to them', () => {
    const quoted = section('sp800-63b', '3.2.11.2').blocks.at(-1);
    expect(quoted).toMatchObject({ kind: 'note', informative: true });
    expect(quoted?.text).toMatch(/^Encrypting only the activation secret and not the entire/);
    const notes = section('sp800-63b', '3.2.13').blocks.slice(1);
    expect(
      notes.map(({ anchor, depth, informative, kind, marker }) => [
        anchor,
        kind,
        informative,
        depth,
        marker,
      ]),
    ).toEqual(
      ['fn:inval', 'fn:ent', 'fn:range', 'fn:pcode', 'fn:random', 'fn:FIPS'].map((anchor) => [
        anchor,
        'note',
        true,
        none,
        none,
      ]),
    );
    expect(notes.at(2)?.text).toBe(
      'The limit of 240 meters was chosen based on the maximum expected range of a Bluetooth connection.',
    );
  });

  it('keep the depth and the number of a list item', () => {
    const items = section('sp800-63a', '3.13').blocks.filter(({ kind }) => kind === 'list_item');
    expect(items.map(({ depth, marker, text }) => [depth, marker, text])).toEqual([
      [
        1,
        '1.',
        'Automated evidence validation technology SHALL meet the following performance measures:',
      ],
      [2, none, 'Document false acceptance rate (DFAR) of 0.1 or less'],
      [2, none, 'Document false rejection rate (DFRR) of 0.1 or less'],
      [
        1,
        '2.',
        'If a Machine Readable Zone (MRZ) or barcode is present on the evidence, the optical capture and inspection SHALL compare the MRZ data to the printed data on the evidence for consistency.',
      ],
    ]);
  });

  it('keep a table’s cells apart when a cell has several lines', () => {
    const rows = (volume: Volume, id: string) => {
      const table = section(volume, id).blocks.find(({ kind }) => kind === 'table');
      return {
        headerRows: table?.headerRows,
        rows: table?.text.split('\n').map((row) => row.split('\t')),
      };
    };
    expect(rows('sp800-63a', 'A.1')).toEqual({
      headerRows: 1,
      rows: [
        ['Evidence', 'Proofing', 'Validation', 'Verification'],
        [
          'Financial Account',
          'KYC/CIP requirements',
          '• Confirm signature on assertion is from intended origin',
          '• Demonstrated possession via an AAL2 authentication event and an FAL2 federated assertion • User input of a microtransaction event of sufficient entropy',
        ],
      ],
    });
    const summary = rows('sp800-63b', '2.5');
    expect(summary.headerRows).toBe(1);
    expect(summary.rows).toHaveLength(8);
    expect(summary.rows?.at(3)).toEqual([
      'Reauthentication (recommended)',
      '30 days overall',
      '24 hours overall 1 hour inactivity Single factor required',
      '12 hours overall 15 minutes inactivity',
    ]);
    // "Table 1" is what other sections link to.
    expect(section('sp800-63b', '2.5').blocks.at(1)).toEqual({
      kind: 'paragraph',
      anchor: 'table-1',
      ids: ['table-1'],
      text: 'Table 1. Summary of requirements by AAL',
    });
  });

  it('have a term with each of its descriptions', () => {
    expect(section('sp800-63a', 'B~2').blocks.at(0)).toEqual({
      kind: 'definition',
      terms: ['1:1 Comparison'],
      text: '1:1 Comparison\nOne-to-One Comparison',
    });
    expect(section('sp800-63b', 'D').blocks.flatMap(({ terms = [] }) => terms)).toEqual([
      'account recovery',
      'activation',
      'activation factor',
      'activation secret',
    ]);
  });
});

describe('the sections', () => {
  it('are body text but for the references and the change log', () => {
    expect(
      sectionsOf('sp800-63b')
        .filter(({ role }) => role !== 'body')
        .map(({ id, role }) => [id, role]),
    ).toEqual([
      ['front', 'front'],
      ['references', 'references'],
      ['E', 'changes'],
    ]);
  });

  it('say that keywords count in capitals, and which', () => {
    const { convention } = documentNotices(sectionsOf('sp800-63b'));
    expect(convention).toMatchObject({
      caseRule: 'upper',
      url: 'https://pages.nist.gov/800-63-4/sp800-63b.html#notations',
    });
    expect(convention?.quote).toContain('“MAY” and “NEED NOT”');
    expect(convention?.quote).not.toContain('CANNOT');
  });
});
