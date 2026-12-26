/**
 * @fileoverview The control catalogs and baselines of NIST: each control as its publication prints it, with its parameters, its nested items, where a withdrawn one went, and the baselines that have it. The expected texts are those of NIST's PDFs.
 * @module tests/services/sources/nist/oscal
 */

import { describe, expect, it } from 'vitest';
import type { ParsedSection } from '../../../../src/domain/model.js';
import {
  CONTROL_SOURCES,
  type ControlSource,
  readControls,
} from '../../../../src/services/sources/nist/oscal.js';
import { type FakePage, fakeHosts, READ_AT } from '../../../helpers/fake-hosts.js';
import { fixtureJson, fixtureText } from '../../../helpers/fixtures.js';
import { oscalFiles, replaced } from '../../../helpers/nist-site.js';

const UNAVAILABLE = { code: -32000, data: { reason: 'source_unavailable' } };
const PAGE = 'https://csrc.nist.gov/pubs/the/page/of/the/publication';

const FIXTURES = {
  'SP800-53r4': 'sp800-53r4',
  'SP800-53r5': 'sp800-53r5',
  'SP800-171r3': 'sp800-171r3',
  'SP800-172r3': 'sp800-172r3',
  'SP800-218': 'sp800-218',
  'CSF2.0': 'csf2.0',
  'AIRMF1.0': 'airmf1.0',
};
type Publication = keyof typeof FIXTURES;
const textOf = (id: Publication) => fixtureText(`nist/controls/${FIXTURES[id]}.json`);

function sourceOf(id: string): ControlSource {
  const source = CONTROL_SOURCES.get(id);
  if (!source) throw new Error(`${id} has no controls.`);
  return source;
}

/** Reads a publication's controls, from its excerpt or from `text` in its place. */
async function read(id: Publication, text?: string) {
  const source = sourceOf(id);
  const { io, requests } = fakeHosts({
    ...oscalFiles(),
    ...(text !== undefined && { [source.catalogUrl]: { body: text } }),
  });
  const controls = await readControls({ id, url: PAGE }, source, undefined, io);
  if (controls.state !== 'read') throw new Error(`${id} is ${controls.state}.`);
  const byId = new Map(controls.sections.map((section) => [section.id, section]));
  const at = (control: string): ParsedSection => {
    const section = byId.get(control);
    if (!section) throw new Error(`${id} has no ${control}.`);
    return section;
  };
  return { ...controls, at, requests };
}

/** A block as `list_item 2 | 1. | text`, with ` (informative)` after its kind when it is that. */
const rows = ({ blocks }: ParsedSection) =>
  blocks.map(({ depth, informative, kind, marker, text }) => [
    `${kind}${depth === undefined ? '' : ` ${depth}`}${informative ? ' (informative)' : ''}`,
    marker ?? '',
    text,
  ]);
/** The blocks that ask for something. */
const asked = (section: ParsedSection) =>
  rows(section).filter(([kind]) => !kind?.endsWith('(informative)'));
const texts = ({ blocks }: ParsedSection) => blocks.map(({ text }) => text);
/** A section without its blocks. */
const headOf = ({ blocks: _, ...head }: ParsedSection) => head;

describe('SP 800-53 Rev. 5', () => {
  it('has a section for each family and each control, in the order of the publication', async () => {
    const { sections, stamp, version } = await read('SP800-53r5');
    expect(version).toBe('5.2.0');
    expect(stamp).toEqual({ readAt: READ_AT, etag: 'W/"r5"' });
    expect(
      sections.map(({ heading, id, level, number, parent }) => [
        id,
        level,
        parent,
        number,
        heading,
      ]),
    ).toEqual([
      ['ac', 1, undefined, 'AC', 'Access Control'],
      ['ac-1', 2, 'ac', 'AC-1', 'Policy and Procedures'],
      ['ac-2', 2, 'ac', 'AC-2', 'Account Management'],
      ['ac-2.3', 3, 'ac-2', 'AC-2(3)', 'Disable Accounts'],
      ['ac-2.10', 3, 'ac-2', 'AC-2(10)', 'Shared and Group Account Credential Change'],
      ['ac-7', 2, 'ac', 'AC-7', 'Unsuccessful Logon Attempts'],
      ['ac-13', 2, 'ac', 'AC-13', 'Supervision and Review — Access Control'],
      ['pm', 1, undefined, 'PM', 'Program Management'],
      ['sc', 1, undefined, 'SC', 'System and Communications Protection'],
      ['sc-19', 2, 'sc', 'SC-19', 'Voice Over Internet Protocol'],
    ]);
    for (const { anchor, informative, role, url } of sections) {
      expect({ anchor, informative, role, url }).toEqual({
        anchor: undefined,
        informative: false,
        role: 'body',
        url: PAGE,
      });
    }
  });

  it('prints an enhancement with its parameters, its items, and its discussion', async () => {
    const { at } = await read('SP800-53r5');
    expect(at('ac-2.3')).toEqual({
      id: 'ac-2.3',
      number: 'AC-2(3)',
      heading: 'Disable Accounts',
      level: 3,
      parent: 'ac-2',
      role: 'body',
      informative: false,
      url: PAGE,
      ids: ['AC-2(3)'],
      profiles: ['moderate', 'high'],
      blocks: [
        {
          kind: 'paragraph',
          text: 'Disable accounts within [Assignment: organization-defined time period] when the accounts:',
          ids: ['ac-2.3_smt'],
          requirements: [
            {
              id: 'ac-2.3_smt',
              text: 'Disable accounts within [Assignment: organization-defined time period] when the accounts:',
            },
          ],
        },
        ...[
          ['a', 'Have expired;'],
          ['b', 'Are no longer associated with a user or individual;'],
          ['c', 'Are in violation of organizational policy; or'],
          ['d', 'Have been inactive for [Assignment: organization-defined time period].'],
        ].map(([letter, text]) => ({
          kind: 'list_item',
          text,
          depth: 1,
          marker: `(${letter})`,
          ids: [`ac-2.3_smt.${letter}`],
          requirements: [{ id: `ac-2.3_smt.${letter}`, text }],
        })),
        {
          kind: 'paragraph',
          text: 'Disabling expired, inactive, or otherwise anomalous accounts supports the concepts of least privilege and least functionality which reduce the attack surface of the system.',
          ids: ['ac-2.3_gdn'],
          informative: true,
        },
      ],
    });
  });

  it('nests three lists, and gives the id of a statement without words to its control', async () => {
    const { at } = await read('SP800-53r5');
    expect(at('ac-1').ids).toEqual(['AC-1', 'ac-1_smt']);
    expect(asked(at('ac-1'))).toEqual([
      [
        'list_item 1',
        'a.',
        'Develop, document, and disseminate to [Assignment: organization-defined personnel or roles]:',
      ],
      [
        'list_item 2',
        '1.',
        '[Selection (one or more): organization-level; mission/business process-level; system-level] access control policy that:',
      ],
      [
        'list_item 3',
        '(a)',
        'Addresses purpose, scope, roles, responsibilities, management commitment, coordination among organizational entities, and compliance; and',
      ],
      [
        'list_item 3',
        '(b)',
        'Is consistent with applicable laws, executive orders, directives, regulations, policies, standards, and guidelines; and',
      ],
      [
        'list_item 2',
        '2.',
        'Procedures to facilitate the implementation of the access control policy and the associated access controls;',
      ],
    ]);
  });

  it('prints parameters inside the choices of a selection', async () => {
    const { at } = await read('SP800-53r5');
    // The PDF has "for an" before the time period, and NIST's data has "for".
    expect(asked(at('ac-7'))).toEqual([
      [
        'list_item 1',
        'a.',
        'Enforce a limit of [Assignment: organization-defined number] consecutive invalid logon attempts by a user during a [Assignment: organization-defined time period]; and',
      ],
      [
        'list_item 1',
        'b.',
        'Automatically [Selection (one or more): lock the account or node for [Assignment: organization-defined time period]; lock the account or node until released by an administrator; delay next logon prompt per [Assignment: organization-defined delay algorithm]; notify system administrator; take other [Assignment: organization-defined action]] when the maximum number of unsuccessful attempts is exceeded.',
      ],
    ]);
  });

  it('splits a discussion at its blank lines, and gives the id to the first paragraph', async () => {
    const { at } = await read('SP800-53r5');
    const discussion = at('ac-2').blocks.filter(({ requirements }) => !requirements);
    expect(discussion.map(({ ids, text }) => [ids, text.split(' ', 4).join(' ')])).toEqual([
      [['ac-2_gdn'], 'Examples of system account'],
      [undefined, 'Where access involves personally'],
      [undefined, 'Temporary and emergency accounts'],
      [undefined, 'References: [SP 800-162], [SP'],
    ]);
    expect(discussion.every(({ informative }) => informative)).toBe(true);
  });

  it('ends with the related controls and the references as they are printed', async () => {
    const { at } = await read('SP800-53r5');
    expect(rows(at('ac-7')).slice(-2)).toEqual([
      ['paragraph (informative)', '', 'Related Controls: AC-2.'],
      ['paragraph (informative)', '', 'References: [SP 800-63-3].'],
    ]);
    expect(texts(at('ac-1')).at(-1)).toBe('References: [OMB A-130], [SP 800-12].');
    // It has neither, and `required` names the control it enhances.
    expect(texts(at('ac-2.3')).at(-1)).toMatch(/^Disabling expired/);
  });

  it('prints a link to a control as words and one to the list of references in brackets', async () => {
    const { at } = await read('SP800-53r5');
    const { blocks } = at('pm');
    expect(blocks).toHaveLength(3);
    expect(blocks[0]).toEqual({
      kind: 'paragraph',
      text: 'Program Management Controls',
      ids: ['pm_ovw'],
    });
    expect(blocks[1]?.text).toMatch(
      /^\[FISMA\], \[PRIVACT\], and \[OMB A-130\] require federal agencies to develop, /,
    );
    expect(blocks[1]?.text).toMatch(
      / The controls are independent of \[FIPS 200\] impact levels and, therefore, are not associated with the control baselines described in \[SP 800-53B\]\.$/,
    );
    expect(blocks[2]?.text).toContain(
      ' (see PM-1) and privacy program plan (see PM-18) supplement system security and privacy plans (see PL-2) developed ',
    );
  });

  it('keeps a withdrawn control with the control or the item that took its place', async () => {
    const { at } = await read('SP800-53r5');
    // [Withdrawn: Incorporated into AC-2k.]
    expect(at('ac-2.10')).toEqual({
      id: 'ac-2.10',
      number: 'AC-2(10)',
      heading: 'Shared and Group Account Credential Change',
      level: 3,
      parent: 'ac-2',
      role: 'body',
      informative: false,
      url: PAGE,
      ids: ['AC-2(10)'],
      blocks: [],
      withdrawn: true,
      replacedBy: [{ document: 'SP800-53r5', section: 'ac-2_smt.k' }],
    });
    expect(at('ac-2').blocks.flatMap(({ ids = [] }) => ids)).toContain('ac-2_smt.k');
    // [Withdrawn: Incorporated into AC-2 and AU-6.]
    expect(at('ac-13')).toMatchObject({
      withdrawn: true,
      replacedBy: [
        { document: 'SP800-53r5', section: 'ac-2' },
        { document: 'SP800-53r5', section: 'au-6' },
      ],
    });
    expect(at('sc-19')).toMatchObject({ withdrawn: true });
    expect(at('sc-19')).not.toHaveProperty('replacedBy');
    expect(texts(at('sc-19'))).toEqual([
      'Technology-specific; addressed as any other technology or protocol.',
    ]);
    expect(at('ac-2')).not.toHaveProperty('withdrawn');
  });

  it('names the baselines of each control, the lowest first, and asks for all four after the catalog', async () => {
    const { requests, sections } = await read('SP800-53r5');
    expect(
      sections.flatMap(({ id, profiles }) => (profiles ? [[id, profiles.join(' ')]] : [])),
    ).toEqual([
      ['ac-1', 'low moderate high privacy'],
      ['ac-2', 'low moderate high'],
      ['ac-2.3', 'moderate high'],
      ['ac-7', 'low moderate high'],
    ]);
    const { baselines, catalogUrl } = sourceOf('SP800-53r5');
    expect(requests[0]).toEqual({ url: catalogUrl });
    expect(
      requests
        .slice(1)
        .map(({ url }) => url)
        .sort(),
    ).toEqual(baselines.map(({ url }) => url).sort());
    expect(requests).toHaveLength(5);
  });
});

describe('SP 800-53 Rev. 4', () => {
  it('knows a withdrawn control by "Withdrawn", and none that took its place when the link is to the publication', async () => {
    const { at, version } = await read('SP800-53r4');
    expect(version).toBe('2015-01-22');
    // [Withdrawn: Incorporated into PM-15].
    expect(headOf(at('at-5'))).toMatchObject({
      number: 'AT-5',
      withdrawn: true,
      replacedBy: [{ document: 'SP800-53r4', section: 'pm-15' }],
    });
    expect(at('cp-10.3')).toMatchObject({ withdrawn: true, blocks: [] });
    expect(at('cp-10.3')).not.toHaveProperty('replacedBy');
  });

  it('prints a label that says for itself who defines it as it is', async () => {
    const { at } = await read('SP800-53r4');
    expect(asked(at('ca-3.3'))).toEqual([
      [
        'paragraph',
        '',
        'The organization prohibits the direct connection of an [Assignment: organization-defined unclassified, non-national security system] to an external network without the use of [Assignment; organization-defined boundary protection device].',
      ],
    ]);
    expect(asked(at('ra-5.5'))).toEqual([
      [
        'paragraph',
        '',
        'The information system implements privileged access authorization to [Assignment: organization-identified information system components] for selected [Assignment: organization-defined vulnerability scanning activities].',
      ],
    ]);
  });

  it('has a family without a number, and three baselines', async () => {
    const { at, requests, sections } = await read('SP800-53r4');
    expect(headOf(at('ca'))).toEqual({
      id: 'ca',
      heading: 'Security Assessment and Authorization',
      level: 1,
      role: 'body',
      informative: false,
      url: PAGE,
    });
    expect(
      sections.flatMap(({ id, profiles }) => (profiles ? [[id, profiles.join(' ')]] : [])),
    ).toEqual([
      ['ca-3', 'low moderate high'],
      ['cp-10', 'low moderate high'],
      ['ra-5', 'low moderate high'],
      ['ra-5.5', 'moderate high'],
    ]);
    expect(requests).toHaveLength(4);
  });

  it('prints the related controls that its data has in the guidance', async () => {
    const { at } = await read('SP800-53r4');
    expect(rows(at('sc-27')).at(-1)).toEqual([
      'paragraph (informative)',
      '',
      'Related control: SC-29.',
    ]);
    // A second one, one that the catalog lacks, and a link of another kind.
    const more = textOf('SP800-53r4').replace(
      /\{\s*"href": "#sc-29",\s*"rel": "related"\s*\}/,
      (link) =>
        `${link}, {"href": "#ra-5.5", "rel": "related"}, {"href": "#sc-99", "rel": "related"}, {"href": "#ca-3"}`,
    );
    const changed = await read('SP800-53r4', more);
    expect(texts(changed.at('sc-27')).at(-1)).toBe('Related controls: SC-29, RA-5(5).');
  });

  it('prints the documents a control cites by their names, and not in brackets', async () => {
    const { at } = await read('SP800-53r4');
    expect(texts(at('ca-3')).at(-1)).toBe(
      'References: FIPS Publication 199; NIST Special Publication 800-47.',
    );
    expect(texts(at('cp-10')).filter((text) => /^References/.test(text))).toEqual([
      'References: Federal Continuity Directive 1; NIST Special Publication 800-34.',
    ]);
  });
});

describe('SP 800-171 Rev. 3 and SP 800-172 Rev. 3', () => {
  it('drops the prefix of the ids, and marks an item as it is printed', async () => {
    const { at, sections } = await read('SP800-171r3');
    expect(sections.map(({ id, number }) => [id, number])).toEqual(
      ['03.01', '03.01.01', '03.01.08', '03.01.13', '03.01.14', '03.05', '03.05.06'].map((id) => [
        id,
        id,
      ]),
    );
    expect(headOf(at('03.01.01'))).toMatchObject({
      heading: 'Account Management',
      ids: ['statement_03.01.01'],
    });
    expect(asked(at('03.01.01'))).toHaveLength(21);
    expect(asked(at('03.01.01')).slice(2, 10)).toEqual([
      ['list_item 1', 'c.', 'Specify:'],
      ['list_item 2', '1.', 'Authorized users of the system,'],
      ['list_item 2', '2.', 'Group and role membership, and'],
      ['list_item 2', '3.', 'Access authorizations (i.e., privileges) for each account.'],
      ['list_item 1', 'd.', 'Authorize access to the system based on:'],
      ['list_item 2', '1.', 'A valid access authorization and'],
      ['list_item 2', '2.', 'Intended system usage.'],
      ['list_item 1', 'e.', 'Monitor the use of system accounts.'],
    ]);
    expect(at('03.01.01').blocks[3]?.requirements).toEqual([
      { id: 'SR-03.01.01.c.01', text: 'Authorized users of the system,' },
    ]);
  });

  it('takes the wording of a parameter that is printed before its label', async () => {
    const { at } = await read('SP800-171r3');
    expect(asked(at('03.01.08'))).toEqual([
      [
        'list_item 1',
        'a.',
        'Enforce a limit of [Assignment: organization-defined number] consecutive invalid logon attempts by a user during a [Assignment: organization-defined time period].',
      ],
      [
        'list_item 1',
        'b.',
        'Automatically [Selection (one or more): lock the account or node for an [Assignment: organization-defined time period]; lock the account or node until released by an administrator; delay next logon prompt; notify system administrator; take other action] when the maximum number of unsuccessful attempts is exceeded.',
      ],
    ]);
  });

  it('names the controls a requirement comes from, and the publications that support it', async () => {
    const { at } = await read('SP800-171r3');
    expect(rows(at('03.01.08')).slice(-2)).toEqual([
      ['paragraph (informative)', '', 'Source Control: AC-07'],
      ['paragraph (informative)', '', 'Supporting Publications: SP 800-124, SP 800-63-3'],
    ]);
    expect(texts(at('03.01.01')).at(-2)).toBe(
      'Source Controls: AC-02, AC-02(03), AC-02(05), AC-02(13)',
    );
  });

  it('leaves out a link without words beside the number it leads to', async () => {
    expect(textOf('SP800-171r3').includes('are addressed in [](#/cprt/')).toBe(true);
    const { at } = await read('SP800-171r3');
    const discussion = at('03.01.01').blocks.find(({ ids }) => ids?.[0] === 'guidance_D-03.01.01');
    expect(discussion?.text).toContain(' are addressed in 03.01.02. ');
  });

  it('follows the withdrawn ones of SP 800-171 by their bare numbers', async () => {
    const { at } = await read('SP800-171r3');
    // "Withdrawn. Addressed by 03.13.08." "Incorporated into 03.01.12." "Consistency with SP 800-53."
    expect(headOf(at('03.01.13'))).toMatchObject({
      heading: '',
      withdrawn: true,
      replacedBy: [{ document: 'SP800-171r3', section: '03.13.08' }],
    });
    expect(at('03.01.14').replacedBy).toEqual([{ document: 'SP800-171r3', section: '03.01.12' }]);
    expect(at('03.05.06')).toMatchObject({ withdrawn: true });
    expect(at('03.05.06')).not.toHaveProperty('replacedBy');
  });

  it('follows the withdrawn ones of SP 800-172 into SP 800-171 as well', async () => {
    const { at } = await read('SP800-172r3');
    // "Addressed by 03.01.09E, 03.01.10E, and 03.01.03 (SP 800-171)."
    expect(at('03.01.03E')).toMatchObject({ withdrawn: true, blocks: [] });
    expect(at('03.01.03E').replacedBy).toEqual([
      { document: 'SP800-172r3', section: '03.01.09E' },
      { document: 'SP800-172r3', section: '03.01.10E' },
      { document: 'SP800-171r3', section: '03.01.03' },
    ]);
    // "Addressed by 03.01.01 (SP 800-171) and 03.09.01 (SP 800-171)."
    expect(at('03.09.02E').replacedBy).toEqual([
      { document: 'SP800-171r3', section: '03.01.01' },
      { document: 'SP800-171r3', section: '03.09.01' },
    ]);
  });

  it('asks for nothing with the effects on an adversary', async () => {
    const { at } = await read('SP800-172r3');
    const section = at('03.01.06E');
    expect(asked(section)).toEqual([
      [
        'paragraph',
        '',
        'Protect information about remote access mechanisms from unauthorized use and disclosure.',
      ],
    ]);
    expect(rows(section).slice(2)).toEqual([
      ['list_item 1 (informative)', 'Preclude', '(includes preempt)'],
      ['list_item 1 (informative)', '', 'Ensure that the threat event does not have an impact.'],
      [
        'list_item 2 (informative)',
        '',
        'Reduce likelihood of occurrence and/or reduce likelihood of impact.',
      ],
      [
        'list_item 2 (informative)',
        '',
        'The adversary’s efforts or resources cannot be applied or are wasted.',
      ],
      ['list_item 1 (informative)', 'Impede', '(includes exert)'],
      [
        'list_item 1 (informative)',
        '',
        'Make it more difficult for threat events to cause adverse impacts or consequences.',
      ],
      ['list_item 2 (informative)', '', 'Reduce likelihood of impact and reduce level of impact.'],
      [
        'list_item 2 (informative)',
        '',
        'Adversary activities are restricted in scope, fail to achieve full effect, do not take place in accordance with adversary timeline, or require greater resources than adversary had planned.',
      ],
      ['paragraph (informative)', '', 'Protection Strategy: PRA'],
      ['paragraph (informative)', '', 'Source Control: AC-17(06)'],
    ]);
    expect(section.blocks.slice(1).filter(({ requirements }) => requirements)).toEqual([]);
  });

  it('names the protection strategies that a requirement serves', async () => {
    const { sections } = await read('SP800-172r3');
    const strategies = sections.flatMap(({ blocks, number }) =>
      blocks.flatMap(({ text }) => (text.startsWith('Protection') ? [[number, text]] : [])),
    );
    expect(strategies).toEqual([
      ['03.01.06E', 'Protection Strategy: PRA'],
      ['03.01.14E', 'Protection Strategy: PRA'],
      // One of two requirements of 103 for which the PDF has the names the other way around.
      ['03.13.05E', 'Protection Strategy: DLO, CRS'],
    ]);
  });

  it('prints a choice of one, and a label that begins with a full stop', async () => {
    const { at } = await read('SP800-172r3');
    // NIST's data has the two parameters of this sentence the wrong way round.
    expect(asked(at('03.13.05E'))).toEqual([
      [
        'paragraph',
        '',
        'Change the location of [Selection (one): [Assignment: organization-defined time frequency]; at random time intervals] [Assignment: organization-defined processing and/or storage].',
      ],
    ]);
    expect(asked(at('03.01.14E')).map(([kind, marker]) => [kind, marker])).toEqual([
      ['list_item 1', 'a.'],
      ['list_item 1', 'b.'],
    ]);
  });
});

describe('SP 800-218, the CSF, and the AI RMF', () => {
  it('gives a task its examples and the places in other documents', async () => {
    const { at, sections } = await read('SP800-218');
    expect(sections.map(({ heading, id, level }) => [id, level, heading])).toEqual([
      ['PS', 1, 'Protect Software'],
      ['PS.3', 2, 'Archive and Protect Each Software Release'],
      ['PS.3.1', 3, ''],
    ]);
    const { blocks, ...head } = at('PS.3.1');
    expect(head).toMatchObject({ number: 'PS.3.1', parent: 'PS.3' });
    expect(
      blocks.map(({ ids, informative, label, requirements }) => ({
        ids,
        informative,
        label,
        asks: requirements?.[0]?.id,
      })),
    ).toEqual([
      {
        ids: ['statement_PS.3.1'],
        informative: undefined,
        label: undefined,
        asks: 'statement_PS.3.1',
      },
      { ids: ['PS.3.1.1'], informative: true, label: 'example', asks: undefined },
      { ids: ['PS.3.1.2'], informative: true, label: 'example', asks: undefined },
      { ids: undefined, informative: true, label: undefined, asks: undefined },
    ]);
    expect(blocks[1]?.text).toBe(
      'Example 1: Store the release files, associated images, etc. in repositories following the organization’s established policy. Allow read-only access to them by necessary personnel and no access by anyone else.',
    );
    expect(blocks[3]?.text).toBe(
      'References: BSAFSS: PD.1-5, DE.1-2, IA.2; CNCFSSCP: Securing Artefacts—Automation, Controlled Environments, Encryption; Securing Deployments—Verification; EO14028: 4e(iii), 4e(vi), 4e(ix), 4e(x); IDASOAR: 25; IEC62443: SM-6, SM-7; NISTCSF: PR.IP-4; OWASPSCVS: 1, 3.18, 3.19, 6.3; PCISSLC: 5.2, 6.1, 6.2; SCSIC: Vendor Software Delivery Integrity Controls; SP800161: SA-8, SA-10, SA-15(11), SR-4; SP80053: SA-10, SA-15, SA-15(11), SR-4',
    );
  });

  it('takes the overview of a function of the CSF for an introduction', async () => {
    const { at } = await read('CSF2.0');
    expect(at('GV').blocks).toEqual([
      {
        kind: 'paragraph',
        text: "The organization's cybersecurity risk management strategy, expectations, and policy are established, communicated, and monitored",
        ids: ['GV_overview'],
      },
    ]);
    expect(at('GV.OC-01').blocks).toEqual([
      {
        kind: 'paragraph',
        text: 'The organizational mission is understood and informs cybersecurity risk management',
        ids: ['GV.OC-01_statement'],
        requirements: [
          {
            id: 'GV.OC-01_statement',
            text: 'The organizational mission is understood and informs cybersecurity risk management',
          },
        ],
      },
      {
        kind: 'paragraph',
        text: "Share the organization's mission (e.g., through vision and mission statements, marketing, and service strategies) to provide a basis for identifying risks that may impede that mission",
        ids: ['GV.OC-01.001'],
        informative: true,
        label: 'example',
      },
    ]);
  });

  it('says where a category of CSF 1.1 went, by incorporated_into and moved_to', async () => {
    const { at } = await read('CSF2.0');
    const to = (section: string) => ({ document: 'CSF2.0', section });
    expect(at('ID.BE')).toMatchObject({ withdrawn: true, replacedBy: [to('GV.OC')], blocks: [] });
    expect(at('ID.BE-04').replacedBy).toEqual([to('GV.OC-04'), to('GV.OC-05')]);
    expect(at('RS.AN-04').replacedBy).toEqual([to('RS.MA-03')]);
    expect(at('PR.IP')).toMatchObject({ withdrawn: true });
    expect(at('PR.IP')).not.toHaveProperty('replacedBy');
  });

  it('takes the overview of a subcategory of the AI RMF for its statement, and no more', async () => {
    const { at } = await read('AIRMF1.0');
    expect(headOf(at('GOVERN'))).toMatchObject({ heading: 'GOVERN', level: 1 });
    expect(headOf(at('GOVERN'))).not.toHaveProperty('number');
    expect(at('GOVERN').blocks[0]).not.toHaveProperty('requirements');
    expect(headOf(at('GOVERN_1.1'))).toMatchObject({
      number: 'GOVERN 1.1',
      heading: '',
      ids: ['GOVERN 1.1', 'SA-GOVERN_1.1'],
      parent: 'GOVERN_1',
    });
    expect(asked(at('GOVERN_1.1'))).toEqual([
      [
        'paragraph',
        '',
        'Legal and regulatory requirements involving AI are understood, managed, and documented.',
      ],
    ]);
    expect(at('GOVERN_1.1').blocks[0]?.requirements?.map(({ id }) => id)).toEqual([
      'GOVERN_1.1_ovw',
    ]);
    // Three actions the playbook suggests, what it says about them, and four questions.
    expect(
      rows(at('GOVERN_1.1'))
        .slice(1)
        .map(([kind]) => kind),
    ).toEqual([
      ...Array(3).fill('list_item 1 (informative)'),
      ...Array(5).fill('paragraph (informative)'),
    ]);
    // The reading list of the playbook is left out.
    expect(textOf('AIRMF1.0')).toContain('"rel": "reference"');
    expect(texts(at('GOVERN_1.1')).filter((text) => /^References/.test(text))).toEqual([]);
  });
});

/** A part of a control in NIST's data. */
interface RawPart {
  id?: string;
  name: string;
  parts?: RawPart[];
  prose?: string;
  title?: string;
}
interface RawNode {
  controls?: RawNode[];
  groups?: RawNode[];
  parts?: RawPart[];
}

/** Every part of the publication itself, in order. Assessments are another publication's. */
function partsOf(node: RawNode): RawPart[] {
  const inside = (part: RawPart): RawPart[] => [part, ...(part.parts ?? []).flatMap(inside)];
  const own = (node.parts ?? []).filter(({ name }) => !/^(?:assessment|objective)/.test(name));
  return [
    ...own.flatMap(inside),
    ...[...(node.groups ?? []), ...(node.controls ?? [])].flatMap(partsOf),
  ];
}
const wordsIn = (text: string) => text.match(/[\p{L}\p{N}]+/gu) ?? [];

describe.each(Object.keys(FIXTURES) as Publication[])('the whole excerpt of %s', (id) => {
  const { catalog } = fixtureJson(`nist/controls/${FIXTURES[id]}.json`) as { catalog: RawNode };
  const parts = partsOf(catalog);

  it('loses no word, and keeps their order', async () => {
    const { sections } = await read(id);
    const written = parts.flatMap(({ prose = '', title = '' }) =>
      wordsIn(`${title} ${prose}`.replace(/\{\{.*?\}\}/g, ' ').replace(/\]\([^)]*\)/g, ' ')),
    );
    expect(written.length).toBeGreaterThan(50);
    // What the parameters add stands between them.
    const shown = sections.flatMap((section) => texts(section).flatMap(wordsIn));
    let at = 0;
    const lost = written.filter((word) => {
      const found = shown.indexOf(word, at);
      if (found === -1) return true;
      at = found + 1;
      return false;
    });
    expect(lost).toEqual([]);
  });

  it('finds every part by its id, once, and none of an assessment', async () => {
    const { sections } = await read(id);
    const names = new Set(sections.flatMap(({ number }) => number ?? []));
    const found = sections.flatMap(({ blocks, ids = [] }) => [
      ...ids.filter((name) => !names.has(name)),
      ...blocks.flatMap((block) => block.ids ?? []),
    ]);
    expect(found.toSorted()).toEqual(parts.flatMap((part) => part.id ?? []).sort());
  });

  it('leaves no trace of the markup of the data', async () => {
    const { sections } = await read(id);
    const all = sections.flatMap(texts);
    expect(all.length).toBeGreaterThan(4);
    expect(all.filter((text) => /\{\{|\}\}|\]\(|\n| {2}|^\s|\s$| [,;.)]/.test(text))).toEqual([]);
  });
});

describe('the parts of an assessment', () => {
  it.each<[Publication, string]>([
    ['SP800-53r5', 'ac-2.3_obj.a'],
    ['SP800-53r4', 'ca-3.3_obj'],
  ])('are in the data of %s and not in what is read', async (id, part) => {
    expect(textOf(id)).toContain(`"id": "${part}"`);
    expect(JSON.stringify((await read(id)).sections)).not.toContain(part);
  });
});

describe('a catalog that has not changed, or is gone', () => {
  it('sends the stamp of the stored copy, and asks for no baseline', async () => {
    const source = sourceOf('SP800-53r5');
    const { io, requests } = fakeHosts(oscalFiles());
    const have = { etag: 'W/"r5"', readAt: '2026-12-01T00:00:00.000Z' };
    const entry = { id: 'SP800-53r5', url: PAGE };
    expect(await readControls(entry, source, have, io)).toEqual({ state: 'unchanged' });
    expect(requests).toEqual([{ url: source.catalogUrl, ifNoneMatch: 'W/"r5"' }]);
  });

  it('is missing when NIST has no such file', async () => {
    const source = sourceOf('SP800-53r5');
    const { io, requests } = fakeHosts({ [source.catalogUrl]: { status: 404 } });
    expect(await readControls({ id: 'SP800-53r5', url: PAGE }, source, undefined, io)).toEqual({
      state: 'missing',
    });
    expect(requests).toHaveLength(1);
  });
});

describe('data that can not be printed', () => {
  const r5 = textOf('SP800-53r5');
  const swap = (from: string, to: string) => replaced(r5, from, to);

  it.each<[string, string]>([
    ['is an error page', '<!DOCTYPE html><html><body>404</body></html>'],
    ['is empty', ''],
    ['was cut off', r5.slice(0, -400)],
    ['is a baseline', fixtureText('nist/controls/sp800-53r5-low.json')],
    ['has no groups', '{"catalog":{"metadata":{"version":"5.2.0"},"groups":[]}}'],
    ['has no version', swap('"version": "5.2.0"', '"version": " "')],
    ['inserts a parameter that it lacks', swap('param, ac-02.03_odp.01', 'param, ac-02.03_odp.09')],
    [
      'inserts something other than a parameter',
      swap('insert: param, ac-02.03_odp.02', 'insert: control, ac-2'),
    ],
    ['has a parameter without a label', swap('"label": "delay algorithm"', '"label": " . "')],
    ['has two controls with one id', swap('"id": "ac-13"', '"id": "ac-7"')],
    ['has a control without an id', swap('"id": "ac-13"', '"id": " "')],
  ])('fails when the catalog %s', async (_, text) => {
    expect(text).not.toBe(r5);
    await expect(read('SP800-53r5', text)).rejects.toMatchObject(UNAVAILABLE);
  });

  it.each<[string, FakePage]>([
    ['is missing', { status: 404 }],
    ['is a catalog', { body: r5 }],
    [
      'has no controls',
      { body: '{"profile":{"imports":[{"include-controls":[{"with-ids":[]}]}]}}' },
    ],
    [
      'names no control of the catalog',
      { body: '{"profile":{"imports":[{"include-controls":[{"with-ids":["AC-01"]}]}]}}' },
    ],
  ])('fails when a baseline %s', async (_, page) => {
    const source = sourceOf('SP800-53r5');
    const url = source.baselines[1]?.url ?? '';
    const { io } = fakeHosts({ ...oscalFiles(), [url]: page });
    await expect(
      readControls({ id: 'SP800-53r5', url: PAGE }, source, undefined, io),
    ).rejects.toMatchObject(UNAVAILABLE);
  });

  it('prints a parameter inside itself as its id', async () => {
    const text = swap(
      '"label": "delay algorithm"',
      '"label": "way of {{ insert: param, ac-07_odp.05 }}"',
    );
    const { at } = await read('SP800-53r5', text);
    expect(asked(at('ac-7'))[1]?.[2]).toContain(
      '; delay next logon prompt per [Assignment: organization-defined way of [ac-07_odp.05]]; ',
    );
  });

  it('ends with the error of the caller who gave up', async () => {
    const gone = new Error('The caller gave up.');
    const { io } = fakeHosts(oscalFiles(), AbortSignal.abort(gone));
    await expect(
      readControls({ id: 'SP800-53r5', url: PAGE }, sourceOf('SP800-53r5'), undefined, io),
    ).rejects.toBe(gone);
  });
});
