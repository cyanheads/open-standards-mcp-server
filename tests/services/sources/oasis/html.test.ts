/**
 * @fileoverview Pages of OASIS specifications: MQTT's numbered requirements and its asides, and the terms that each family of pages prints in a way of its own, against values written by hand from the pages.
 * @module tests/services/sources/oasis/html
 */

import { describe, expect, it } from 'vitest';
import type { Block, ParsedSection } from '../../../../src/domain/model.js';
import { readOasisHtml } from '../../../../src/services/sources/oasis/html.js';
import { decodeHtml } from '../../../../src/services/sources/shared/html-walk.js';
import { fixtureBytes } from '../../../helpers/fixtures.js';
import { documentWords, pageWords } from '../../../helpers/page-words.js';

const URL = 'https://docs.oasis-open.org/a/v1.0/os/a-v1.0-os.html';
const page = (name: string) => decodeHtml(fixtureBytes(`oasis/html/${name}.html`));
const read = (html: string) => readOasisHtml({ html, url: URL });

function sectionOf(html: string, id: string): ParsedSection {
  const { sections } = read(html);
  const found = sections.find((each) => each.id === id);
  if (found === undefined) throw new Error(`There is no ${id}, only ${sections.map((s) => s.id)}.`);
  return found;
}

const rowsOf = (html: string) =>
  read(html).sections.map(({ heading, id, informative, level, parent, role }) => [
    id,
    heading,
    level,
    parent,
    role,
    informative,
  ]);

/** The section, the kind of block, and the id and words of every numbered requirement. */
const requirementsOf = (html: string) =>
  read(html).sections.flatMap(({ blocks, id }) =>
    blocks.flatMap(({ kind, requirements = [] }) =>
      requirements.map((each) => [id, kind, each.id, each.text]),
    ),
  );

const kindsOf = (blocks: readonly Block[]) =>
  blocks.map(({ informative, kind, text }) => [kind, informative, text]);

const termsOf = (blocks: readonly Block[]) =>
  blocks.flatMap(({ terms = [], text }) => terms.map((term) => [term, text]));

const none = undefined;
/** Word hides the page numbers of its contents, and with them the dots before them. */
const HIDDEN = /<span[^<>]*display:\s*none[^<>]*>[^<]*<\/span>/g;
const TITLE = /<p class="?MsoTitle"?>[\s\S]*?<\/p>/g;
/** `Appendix B` is number B. */
const APPENDIX = /Appendix (?=B\.\s*(?:<|Mandatory normative\s+statement \(non-normative\)<\/p>))/g;

describe('MQTT 5.0', () => {
  const html = page('mqtt5');

  it('has these sections, and its last appendix repeats what the body states', () => {
    expect(read(html)).toMatchObject({ title: 'MQTT Version 5.0', complete: true });
    expect(rowsOf(html)).toEqual([
      ['front', 'MQTT Version 5.0', 1, none, 'front', false],
      ['notices', 'Notices', 1, none, 'boilerplate', false],
      ['table-of-contents', 'Table of Contents', 1, none, 'toc', false],
      ['1', 'Introduction', 1, none, 'body', false],
      ['1.0', 'Intellectual property rights policy', 2, '1', 'body', false],
      ['1.2', 'Terminology', 2, '1', 'body', false],
      ['3', 'MQTT Control Packets', 1, none, 'body', false],
      ['3.1', 'CONNECT – Connection Request', 2, '3', 'body', false],
      ['3.1.2', 'CONNECT Variable Header', 3, '3.1', 'body', false],
      ['3.1.2.5', 'Will Flag', 4, '3.1.2', 'body', false],
      ['3.1.2.6', 'Will QoS', 4, '3.1.2', 'body', false],
      ['3.1.3', 'CONNECT Payload', 3, '3.1', 'body', false],
      ['3.1.3.1', 'Client Identifier (ClientID)', 4, '3.1.3', 'body', false],
      ['4', 'Operational behavior', 1, none, 'body', false],
      ['4.2', 'Network Connections', 2, '4', 'body', false],
      ['4.11', 'Server redirection', 2, '4', 'body', false],
      ['B', 'Mandatory normative statement (non-normative)', 1, none, 'back-index', true],
    ]);
  });

  it('has the words of its requirements from the body, and only what the body lacks from the appendix', () => {
    const transport =
      'A Client or Server MUST support the use of one or more underlying transport protocols that provide an ordered, lossless, stream of bytes from the Client to Server and Server to Client';
    expect(requirementsOf(html)).toEqual([
      [
        '3.1',
        'paragraph',
        'MQTT-3.1.0-1',
        'After a Network Connection is established by a Client to a Server, the first packet sent from the Client to the Server MUST be a CONNECT packet',
      ],
      [
        '3.1.2.5',
        'paragraph',
        'MQTT-3.1.2-9',
        'If the Will Flag is set to 1, the Will Properties, Will Topic, and Will Payload fields MUST be present in the Payload',
      ],
      [
        '3.1.2.5',
        'paragraph',
        'MQTT-3.1.2-10',
        'The Will Message MUST be removed from the stored Session State in the Server once it has been published or the Server has received a DISCONNECT packet with a Reason Code of 0x00 (Normal disconnection) from the Client',
      ],
      // Highlighted, and without a keyword.
      [
        '3.1.2.6',
        'paragraph',
        'MQTT-3.1.2-12',
        'If the Will Flag is set to 1, the value of Will QoS can be 0 (0x00), 1 (0x01), or 2 (0x02)',
      ],
      // " as defined in section 1.5.4" stands between the highlight and the id.
      ['3.1.3.1', 'paragraph', 'MQTT-3.1.3-4', 'The ClientID MUST be a UTF-8 Encoded String'],
      // One statement in two paragraphs, with the id after the second.
      [
        '3.1.3.1',
        'paragraph',
        'MQTT-3.1.3-5',
        'The Server MUST allow ClientID’s which are between 1 and 23 UTF-8 encoded bytes in length, and that contain only the characters',
      ],
      [
        '3.1.3.1',
        'paragraph',
        'MQTT-3.1.3-5',
        '"0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"',
      ],
      ['4.2', 'paragraph', 'MQTT-4.2-1', transport],
      [
        'B',
        'table',
        'MQTT-3.2.2-8',
        'The Server sending the CONNACK packet MUST use one of the Connect Reason Code values.',
      ],
      ['B', 'table', 'MQTT-4.2.0-1', `${transport}.`],
    ]);
    // The appendix has another field for the first of them: "Will Message".
    const appendix = sectionOf(html, 'B').blocks[1]?.text ?? '';
    expect(appendix).toContain(
      '\n[MQTT-3.1.2-9]\tIf the Will Flag is set to 1, the Will QoS and Will Retain fields in the Connect Flags will be used by the Server, and the Will Properties, Will Topic and Will Message fields MUST be present in the Payload.\n',
    );
  });

  it('leaves the ids in the text, and no mark of the highlighting', () => {
    const { blocks } = sectionOf(html, '3.1.2.6');
    expect(blocks).toEqual([
      {
        kind: 'paragraph',
        text: 'If the Will Flag is set to 1, the value of Will QoS can be 0 (0x00), 1 (0x01), or 2 (0x02) [MQTT-3.1.2-12]. A value of 3 (0x03) is a Malformed Packet. Refer to section 4.13 for information about handling errors.',
        requirements: [
          {
            id: 'MQTT-3.1.2-12',
            text: 'If the Will Flag is set to 1, the value of Will QoS can be 0 (0x00), 1 (0x01), or 2 (0x02)',
          },
        ],
      },
    ]);
  });

  it('has a non-normative comment as notes, up to the next paragraph at the margin', () => {
    const { blocks } = sectionOf(html, '4.11');
    expect(kindsOf(blocks.slice(1))).toEqual([
      ['note', true, 'Non-normative comment'],
      ['note', true, 'Examples of the Server Reference are:'],
      [
        'code',
        true,
        'myserver.xyz.org\nmyserver.xyz.org:8883\n10.10.151.22:8883 [fe80::9610:3eff:fe1c]:1883',
      ],
      [
        'paragraph',
        none,
        'The Server is allowed to not ever send a Server Reference, and the Client is allowed to ignore a Server Reference. This feature can be used to allow for load balancing, Server relocation, and Client provisioning to a Server.',
      ],
    ]);
    expect(kindsOf(sectionOf(html, '4.2').blocks.slice(1))).toEqual([
      ['note', true, 'Non-normative comment'],
      [
        'note',
        true,
        'TCP/IP as defined in [RFC0793] can be used for MQTT v5.0. The following transport protocols are also suitable:',
      ],
      ['list_item', true, 'TLS [RFC5246]'],
      ['list_item', true, 'WebSocket [RFC6455]'],
    ]);
  });

  it('defines the terms that stand on a line of their own, and not a sentence in bold', () => {
    const { blocks } = sectionOf(html, '1.2');
    expect(blocks.map(({ anchor, ids, kind, terms }) => [kind, terms, anchor, ids])).toEqual([
      ['paragraph', none, '_Toc287332009', ['_Toc287332009', '_Toc85472895']],
      ['definition', ['Network Connection'], '_Toc473619927', ['_Toc473619927']],
      ['list_item', none, none, none],
      ['list_item', none, none, none],
      ['paragraph', none, none, none],
      ['definition', ['Application Message'], '_Toc473619928', ['_Toc473619928']],
      ['definition', ['Client'], '_Toc473619929', ['_Toc473619929', 'Client']],
      ['list_item', none, none, none],
    ]);
    expect(blocks[1]?.text).toBe(
      'Network Connection\nA construct provided by the underlying transport protocol that is being used by MQTT.',
    );
    expect(blocks[6]?.text).toBe('Client\nA program or device that uses MQTT. A Client:');
  });

  it('has every word of the page', () => {
    const { sections } = read(html);
    expect(documentWords(sections)).toEqual(pageWords(html, [HIDDEN, TITLE, APPENDIX]));
  });
});

describe('MQTT 3.1.1', () => {
  const html = page('mqtt311');
  const requirementsIn = (section: string) =>
    requirementsOf(html)
      .filter(([id]) => id === section)
      .map(([, ...rest]) => rest);

  it('has the usual form of an id that is misprinted', () => {
    // The input has them so.
    for (const id of ['[MQTT-3.1.2.7]', '[MQTT-3.3.1.-1]', '[MQTT-3-8.3-4]']) {
      expect(html).toContain(`>${id === '[MQTT-3.3.1.-1]' ? ' ' : ''}${id}<`);
    }
    expect(requirementsIn('3.1.2.4')).toEqual([
      [
        'paragraph',
        'MQTT-3.1.2-7',
        'Retained messages do not form part of the Session state in the Server, they MUST NOT be deleted when the Session ends',
      ],
    ]);
    expect(requirementsIn('3.3.1.1')).toEqual([
      [
        'paragraph',
        'MQTT-3.3.1-1',
        'The DUP flag MUST be set to 1 by the Client or Server when it attempts to re-deliver a PUBLISH Packet',
      ],
      ['paragraph', 'MQTT-3.3.1-2', 'The DUP flag MUST be set to 0 for all QoS 0 messages'],
    ]);
    expect(requirementsIn('3.8.3')).toEqual([
      [
        'paragraph',
        'MQTT-3.8.3-4',
        'The Server MUST treat a SUBSCRIBE packet as malformed and close the Network Connection if any of Reserved bits in the payload are non-zero, or QoS is not 0,1 or 2',
      ],
    ]);
  });

  it('has the four requirements of one paragraph, one of them with four sentences', () => {
    expect(requirementsIn('2.3.1')).toEqual([
      [
        'paragraph',
        'MQTT-2.3.1-1',
        'SUBSCRIBE, UNSUBSCRIBE, and PUBLISH (in cases where QoS > 0) Control Packets MUST contain a non-zero 16-bit Packet Identifier',
      ],
      [
        'paragraph',
        'MQTT-2.3.1-2',
        'Each time a Client sends a new packet of one of these types it MUST assign it a currently unused Packet Identifier',
      ],
      [
        'paragraph',
        'MQTT-2.3.1-3',
        'If a Client re-sends a particular Control Packet, then it MUST use the same Packet Identifier in subsequent re-sends of that packet. The Packet Identifier becomes available for reuse after the Client has processed the corresponding acknowledgement packet. In the case of a QoS 1 PUBLISH this is the corresponding PUBACK; in the case of QoS 2 it is PUBCOMP. For SUBSCRIBE or UNSUBSCRIBE it is the corresponding SUBACK or UNSUBACK',
      ],
      [
        'paragraph',
        'MQTT-2.3.1-4',
        'The same conditions apply to a Server when it sends a PUBLISH with QoS > 0',
      ],
    ]);
  });

  it('gives an id that stands alone to every item of the list above it, and to no more', () => {
    expect(requirementsIn('4.3.2')).toEqual([
      [
        'list_item',
        'MQTT-4.3.2-1',
        'MUST assign an unused Packet Identifier each time it has a new Application Message to publish.',
      ],
      [
        'list_item',
        'MQTT-4.3.2-1',
        'MUST send a PUBLISH Packet containing this Packet Identifier with QoS=1, DUP=0.',
      ],
      [
        'list_item',
        'MQTT-4.3.2-1',
        'MUST treat the PUBLISH Packet as “unacknowledged” until it has received the corresponding PUBACK packet from the receiver. See Section 4.4 for a discussion of unacknowledged messages.',
      ],
      [
        'list_item',
        'MQTT-4.3.2-2',
        'MUST respond with a PUBACK Packet containing the Packet Identifier from the incoming PUBLISH Packet, having accepted ownership of the Application Message',
      ],
      [
        'list_item',
        'MQTT-4.3.2-2',
        'After it has sent a PUBACK Packet the Receiver MUST treat any incoming PUBLISH packet that contains the same Packet Identifier as being a new publication, irrespective of the setting of its DUP flag.',
      ],
    ]);
  });

  // "…that meets the requirements of [MQTT-7.1.1-1]" cites the requirement of the sentence before it, and states none.
  it('takes an id that a sentence only cites for no requirement', () => {
    expect(requirementsIn('7.1.1')).toEqual([
      [
        'paragraph',
        'MQTT-7.1.1-1',
        'A conformant Server MUST support the use of one or more underlying transport protocols that provide an ordered, lossless, stream of bytes from the Client to Server and Server to Client',
      ],
    ]);
  });

  it('numbers nothing in its appendix, whose heading says "statements" and "(non normative)"', () => {
    const appendix = sectionOf(html, 'B');
    expect(appendix).toMatchObject({
      heading: 'Mandatory normative statements (non normative)',
      role: 'back-index',
      informative: true,
    });
    expect(appendix.blocks[1]?.text.split('\n').map((row) => row.split('\t')[0])).toEqual([
      'Normative Statement Number',
      '[MQTT-2.3.1-1]',
      '[MQTT-3.1.2.7]',
      '[MQTT-3-8.3-4]',
      '[MQTT-4.3.2-1]',
    ]);
    expect(requirementsIn('B')).toEqual([]);
  });

  it('has a caption that is set as a heading for a paragraph', () => {
    expect(html).toContain("<h5 style='margin-left:0in;text-indent:0in'>");
    expect(sectionOf(html, '2.1').blocks).toEqual([
      {
        kind: 'paragraph',
        text: 'Figure 2.1 – Structure of an MQTT Control Packet',
        anchor: '_Toc385349205',
        ids: ['_Toc385349205', '_Figure_2.1_-', '_Figure_2.1_–'],
      },
    ]);
  });

  it('defines the terms that a line break sets apart from their text', () => {
    const { blocks } = sectionOf(html, '1.2');
    expect(termsOf(blocks).map(([term]) => term)).toEqual([
      'Network Connection',
      'Application Message',
      'Client',
      'Subscription',
      'Topic Name',
      'Topic Filter',
      'Session',
    ]);
    // The break is in bold too, and so is the period after "Server".
    expect(blocks.at(-1)).toEqual({
      kind: 'definition',
      text: 'Session\nA stateful interaction between a Client and a Server. Some Sessions last only as long as the Network Connection, others can span multiple consecutive Network Connections between a Client and a Server.',
      terms: ['Session'],
    });
  });

  it('has every word of the page', () => {
    const { sections } = read(html);
    expect(documentWords(sections)).toEqual(pageWords(html, [TITLE, APPENDIX]));
  });
});

describe('what an MQTT id numbers', () => {
  const yellow = (text: string) => `<span style='background:yellow'>${text}</span>`;
  const numbered = (...paragraphs: string[]) =>
    requirementsOf(
      `<html><head><meta name=Generator content="Microsoft Word 15 (filtered)"><style></style></head><body><h1>1 Rules</h1>${paragraphs.map((text) => `<p class=MsoNormal>${text}</p>`).join('')}</body></html>`,
    ).map(([, , id, text]) => [id, text]);

  it('is the whole of a statement that is highlighted in pieces, and not the sentence before it', () => {
    const pieces = `${yellow('A Server MUST')} always ${yellow('reply')} [MQTT-1.1.1-1].`;
    expect(numbered(pieces)).toEqual([['MQTT-1.1.1-1', 'A Server MUST always reply']]);
    expect(numbered(`${yellow('A Client MAY wait.')} It is slow. ${pieces}`)).toEqual([
      ['MQTT-1.1.1-1', 'A Server MUST always reply'],
    ]);
  });

  it('is highlighted as a whole or in its last words, which can stand on the page twice', () => {
    const asked = `${yellow('If asked,')} a Server ${yellow('MUST reply')}`;
    expect(numbered(`${asked} [MQTT-1.1.1-1].`)).toEqual([
      ['MQTT-1.1.1-1', 'If asked, a Server MUST reply'],
    ]);
    expect(
      numbered(
        `A Client ${yellow('MUST wait')} [MQTT-1.1.1-1]. A Server ${yellow('MUST wait')} [MQTT-1.1.1-2].`,
      ),
    ).toEqual([
      ['MQTT-1.1.1-1', 'MUST wait'],
      ['MQTT-1.1.1-2', 'MUST wait'],
    ]);
    // What is highlighted is no rule.
    expect(numbered(`A Server MUST send ${yellow('Table 3')} [MQTT-1.1.1-1].`)).toEqual([
      ['MQTT-1.1.1-1', 'A Server MUST send Table 3'],
    ]);
  });

  it('begins in the paragraph above only where that one stops within a sentence, and this one has no rule', () => {
    const letters = '"abc" [MQTT-1.1.1-1].';
    expect(numbered('A Server MUST allow', letters)).toEqual([
      ['MQTT-1.1.1-1', 'A Server MUST allow'],
      ['MQTT-1.1.1-1', '"abc"'],
    ]);
    expect(numbered('A Server MUST allow letters.', letters)).toEqual([['MQTT-1.1.1-1', '"abc"']]);
    expect(numbered('A Client MAY say', 'A Server MUST reply [MQTT-1.1.1-1].')).toEqual([
      ['MQTT-1.1.1-1', 'A Server MUST reply'],
    ]);
  });

  it('is the sentence before the id where nothing is highlighted', () => {
    expect(
      numbered(
        'A Client waits. A Server MUST reply [MQTT-1.1.1-1]. It MUST be fast [MQTT-1.1.1-2].',
      ),
    ).toEqual([
      ['MQTT-1.1.1-1', 'A Server MUST reply'],
      ['MQTT-1.1.1-2', 'It MUST be fast'],
    ]);
    // A highlight before the first id says nothing of the second.
    expect(
      numbered(`${yellow('A Server MUST reply')} [MQTT-1.1.1-1]. It is fast [MQTT-1.1.1-2].`),
    ).toEqual([
      ['MQTT-1.1.1-1', 'A Server MUST reply'],
      ['MQTT-1.1.1-2', 'It is fast'],
    ]);
  });
});

describe('the terms that a specification prints in bold', () => {
  it('has the dash or the colon after a term in neither the term nor its text', () => {
    expect(termsOf(sectionOf(page('stix21'), '1.4').blocks)).toEqual([
      ['AV', 'AV\nAnti-Virus / Anti-Malware solution'],
      ['CAPEC', 'CAPEC\nCommon Attack Pattern Enumeration and Classification'],
      [
        'Embedded Relationship',
        'Embedded Relationship\nA link (an "edge" in a graph) between one STIX Object and another represented as a property on one object containing the ID of another object',
      ],
      // "**SDO - **STIX Domain Object": the dash is in bold.
      ['SDO', 'SDO\nSTIX Domain Object (a "node" in a graph)'],
    ]);
    expect(termsOf(sectionOf(page('ws-trust13'), '1.5').blocks)).toEqual([
      [
        'Claim',
        'Claim\nA claim is a statement made about a client, service or other resource (e.g. name, identity, key, group, privilege, capability, etc.).',
      ],
      // The dash touches the term, and stands outside its bold text in the first and inside in the second.
      [
        'Trust Engine',
        'Trust Engine\nThe trust engine of a Web service is a conceptual component that evaluates the security-related aspects of a message as described in section 2 below.',
      ],
      [
        'Message Freshness',
        'Message Freshness\nMessage freshness is the process of verifying that the message has not been replayed and is currently valid.',
      ],
    ]);
  });

  it('needs no mark after a term where most paragraphs open with one', () => {
    expect(sectionOf(page('pkcs11'), '1.1').blocks).toEqual([
      {
        kind: 'paragraph',
        text: 'For the purposes of this standard, the following definitions apply:',
      },
      {
        kind: 'definition',
        text: 'AES\nAdvanced Encryption Standard, as defined in FIPS PUB 197.',
        terms: ['AES'],
      },
      {
        kind: 'definition',
        text: 'API\nApplication programming interface.',
        terms: ['API'],
      },
      {
        kind: 'definition',
        text: 'Application\nAny computer program that calls the Cryptoki interface.',
        terms: ['Application'],
      },
      {
        kind: 'definition',
        text: 'ASN.1\nAbstract Syntax Notation One, as defined in X.680.',
        terms: ['ASN.1'],
      },
      {
        kind: 'definition',
        text: 'Attribute\nA characteristic of an object.',
        terms: ['Attribute'],
      },
    ]);
  });

  it('reads them in a generated page too, one of which has lost its colon', () => {
    const { blocks } = sectionOf(page('csaf'), '1.2');
    expect(blocks.map(({ defines, kind, terms }) => [kind, terms, defines])).toEqual([
      ['paragraph', none, none],
      ['paragraph', none, none],
      ['definition', ['advisory'], none],
      ['definition', ['advisory document'], none],
      ['definition', ['repository'], none],
    ]);
    expect(blocks.at(-1)?.text).toBe(
      'repository\ncontainer for a related set of files in a version control system',
    );
  });

  const under = (heading: string, blocks: string) =>
    sectionOf(`<html><body><h1>1 ${heading}</h1>${blocks}</body></html>`, '1').blocks;
  const kinds = (blocks: readonly Block[]) =>
    blocks.map(({ depth, kind, text }) => [kind, depth, text]);
  const twoTerms =
    '<p><strong>artifact</strong>: sequence of bytes</p><p><strong>tag</strong>: string</p>';

  it('reads none of them outside a section of terms, and all below one', () => {
    const paragraphs = [
      ['paragraph', none, 'artifact: sequence of bytes'],
      ['paragraph', none, 'tag: string'],
    ];
    expect(kinds(under('Overview', twoTerms))).toEqual(paragraphs);
    expect(under('Overview', twoTerms)[0]).not.toHaveProperty('defines');
    const { sections } = read(
      `<html><body><h1>1 Glossary</h1><h2>1.1 Words</h2><h3>1.1.1 More words</h3>${twoTerms}<h1>2 Scope</h1>${twoTerms}</body></html>`,
    );
    expect(sections.map(({ blocks, id }) => [id, blocks.map(({ kind }) => kind)])).toEqual([
      ['1', []],
      ['1.1', []],
      ['1.1.1', ['definition', 'definition']],
      ['2', ['paragraph', 'paragraph']],
    ]);
  });

  it('takes one bold word for no list of terms, nor a caption, nor bold words in a text', () => {
    expect(
      kinds(under('Terminology', '<p><strong>Note</strong>: read on.</p><p>Text.</p>')),
    ).toEqual([
      ['paragraph', none, 'Note: read on.'],
      ['paragraph', none, 'Text.'],
    ]);
    expect(
      kinds(
        under('Terminology', `${twoTerms}<p><strong>Table 1</strong>: Terms</p><p>Text.</p>`),
      ).slice(2),
    ).toEqual([
      ['paragraph', none, 'Table 1: Terms'],
      ['paragraph', none, 'Text.'],
    ]);
    // Two of four paragraphs open in bold: not most of them.
    const prose =
      '<p><strong>All text</strong> is normative.</p><p>One.</p><p><strong>Examples</strong> are not.</p><p>Two.</p>';
    expect(under('Terminology', prose).map(({ kind }) => kind)).toEqual(
      Array.from({ length: 4 }, () => 'paragraph'),
    );
    expect(under('Terminology', prose.replace('<p>One.</p>', '')).map(({ kind }) => kind)).toEqual([
      'definition',
      'definition',
      'paragraph',
    ]);
  });

  it('knows a term by the mark after it where few paragraphs open with one', () => {
    const page = (first: string) =>
      under(
        'Terminology',
        `<p>One.</p><p>${first}</p><p>Two.</p><p><strong>tag</strong>: string</p>`,
      ).map(({ kind, text }) => [kind, text]);
    expect(page('<strong>SDO - </strong>STIX Domain Object')).toEqual([
      ['paragraph', 'One.'],
      ['definition', 'SDO\nSTIX Domain Object'],
      ['paragraph', 'Two.'],
      ['definition', 'tag\nstring'],
    ]);
    expect(page('<strong>Pre</strong>-shared keys are secret.')[1]).toEqual([
      'paragraph',
      'Pre-shared keys are secret.',
    ]);
  });

  it('joins a term to the paragraph below it, with the ids of both, unless that one has a term', () => {
    expect(
      under(
        'Terminology',
        `<p><strong>Words</strong></p>${twoTerms}<p><strong>Client</strong><a id="b"></a></p><p id="c">A program.</p>`,
      ),
    ).toEqual([
      { kind: 'paragraph', text: 'Words' },
      { kind: 'definition', text: 'artifact\nsequence of bytes', terms: ['artifact'] },
      { kind: 'definition', text: 'tag\nstring', terms: ['tag'] },
      {
        kind: 'definition',
        text: 'Client\nA program.',
        terms: ['Client'],
        anchor: 'b',
        ids: ['b', 'c'],
      },
    ]);
  });

  it('makes no definitions of an index of terms', () => {
    expect(under('Index of terms', twoTerms).map(({ kind }) => kind)).toEqual([
      'paragraph',
      'paragraph',
    ]);
  });

  it('has the items of a list of terms as no list any more', () => {
    expect(
      kinds(
        under(
          'Terminology',
          '<ul><li><strong>Fault</strong>: a SOAP Fault.<ul><li><strong>Error</strong>: another one.</li><li>Its cause</li></ul></li></ul>',
        ),
      ),
    ).toEqual([
      ['definition', none, 'Fault\na SOAP Fault.'],
      ['definition', 1, 'Error\nanother one.'],
      ['list_item', 2, 'Its cause'],
    ]);
  });
});

describe('the terms of a table', () => {
  it('leaves out its header, and gives an id in it to the row that it names', () => {
    const { blocks } = sectionOf(page('tosca-yaml13'), '1.9');
    expect(
      blocks.map(({ anchor, headerRows, ids, kind, terms }) => [
        kind,
        terms,
        anchor,
        ids,
        headerRows,
      ]),
    ).toEqual([
      ['paragraph', none, none, none, none],
      ['definition', ['Instance Model'], none, none, none],
      [
        'definition',
        ['Service Template'],
        'TERM_SERVICE_TEMPLATE',
        ['TERM_SERVICE_TEMPLATE'],
        none,
      ],
      ['definition', ['Topology Model'], 'TERM_TOPOLOGY_MODEL', ['TERM_TOPOLOGY_MODEL'], none],
    ]);
    expect(blocks[1]?.text).toBe(
      'Instance Model\nA deployed service is a running instance of a Service Template. More precisely, the instance is derived by instantiating the Topology Template of its Service Template, most often by running a declarative workflow that is automatically generated based on the node templates and relationship templates defined in the Topology Template.',
    );
  });

  it('needs a header, except in a section that is itself named for terms', () => {
    expect(sectionOf(page('kmip10'), '1.1').blocks.slice(2)).toEqual([
      {
        kind: 'definition',
        text: 'Archive\nTo place information not accessed frequently into long-term storage.',
        terms: ['Archive'],
      },
      {
        kind: 'definition',
        text: 'Asymmetric key pair (key pair)\nA public key and its corresponding private key; a key pair is used with a public key algorithm.',
        terms: ['Asymmetric key pair (key pair)'],
      },
      {
        kind: 'paragraph',
        text: 'Table 1: Terminology',
        anchor: '_Toc262581858',
        ids: ['_Toc262581858'],
      },
    ]);
    // Both are below "Notations and Terminology".
    const html = page('wss111');
    expect(sectionOf(html, '2').heading).toBe('Notations and Terminology');
    expect(kindsOf(sectionOf(html, '2.2').blocks.slice(1))).toEqual([
      [
        'table',
        none,
        'Prefix\tNamespace\nds\thttp://www.w3.org/2000/09/xmldsig#\nS11\thttp://schemas.xmlsoap.org/soap/envelope/',
      ],
    ]);
    expect(termsOf(sectionOf(html, '2.3').blocks)).toEqual([
      ['HMAC', 'HMAC\nKeyed-Hashing for Message Authentication'],
      ['SHA-1', 'SHA-1\nSecure Hash Algorithm 1'],
    ]);
  });

  const glossary = (rows: string[][], cell = 'td') =>
    sectionOf(
      `<html><body><h1>1 Glossary</h1><table>${rows
        .map((row) => `<tr>${row.map((text) => `<${cell}>${text}</${cell}>`).join('')}</tr>`)
        .join('')}</table></body></html>`,
      '1',
    ).blocks.map(({ kind, terms }) => [kind, terms]);

  it('takes no other table for one of terms', () => {
    // It has the header, and three columns.
    expect(sectionOf(page('stix21'), '9.1').blocks[1]).toEqual({
      kind: 'table',
      text: 'Terms\tDefinitions\tExample\nwhitespace\tAny Unicode code point that has WSpace set as a property, for example, line feeds, carriage returns, tabs, and spaces.\tn/a',
      headerRows: 1,
    });
    const pair = ['AHA', 'American Hospital Association'];
    const other = ['CIQ', 'Customer Information Quality'];
    expect(glossary([pair, other])).toEqual([
      ['definition', ['AHA']],
      ['definition', ['CIQ']],
    ]);
    const table = [['table', none]];
    expect(glossary([pair])).toEqual(table);
    expect(glossary([pair, ['ds', 'http://www.w3.org/2000/09/xmldsig#']])).toEqual(table);
    expect(glossary([pair, ['CIQ', '']])).toEqual(table);
    expect(glossary([pair, ['', 'Customer Information Quality']])).toEqual(table);
    expect(glossary([pair, [...other, 'more']])).toEqual(table);
    // A header with other words than these.
    expect(glossary([['Prefix', 'Meaning'], pair, other], 'th')).toEqual(table);
    expect(glossary([['Terms', 'Descriptions'], pair, other])).toEqual([
      ['definition', ['AHA']],
      ['definition', ['CIQ']],
    ]);
  });
});

describe('a table without a header', () => {
  const table = (cell: string) =>
    `<table><tr><td>AHA</td><td>American Hospital Association</td></tr><tr><td>${cell}</td><td>Customer Information Quality</td></tr></table>`;

  it('is one of terms only in the section that is named for them, not in those below it', () => {
    const { sections } = read(
      `<html><body><h1>1 Terminology</h1>${table('CIQ')}<h2>1.1 Notation</h2>${table('CIQ')}</body></html>`,
    );
    expect(sections.map(({ blocks }) => blocks.map(({ kind }) => kind))).toEqual([
      ['definition', 'definition'],
      ['table'],
    ]);
  });

  it('has an id that names no term on its first row', () => {
    const [first, second] = sectionOf(
      `<html><body><h1>1 Terminology</h1>${table('<a id="t2"></a><a id="ciq"></a>CIQ')}</body></html>`,
      '1',
    ).blocks;
    expect([first?.ids, first?.anchor]).toEqual([['t2'], 't2']);
    expect([second?.ids, second?.anchor]).toEqual([['ciq'], 'ciq']);
  });
});

describe('other pages', () => {
  it('links a section without an anchor at the one around it', () => {
    const { sections } = read(page('xacml3'));
    expect(
      sections.slice(-3).map(({ anchor, id, parent, url }) => [id, parent, anchor, url]),
    ).toEqual([
      ['3.3', '3', '_Toc325047091', `${URL}#_Toc325047091`],
      ['3.3.1', '3.3', '_Toc325047092', `${URL}#_Toc325047092`],
      ['3.3.1.1', '3.3.1', none, `${URL}#_Toc325047092`],
    ]);
  });

  it('has the sections before the first number as the title page, with the contents as such', () => {
    expect(rowsOf(page('csaf')).slice(0, 4)).toEqual([
      ['oasis-standard', 'OASIS Standard', 1, none, 'front', false],
      ['this-stage', 'This stage:', 2, 'oasis-standard', 'front', false],
      ['table-of-contents', 'Table of Contents', 1, none, 'toc', false],
      ['1', 'Introduction', 1, none, 'body', false],
    ]);
  });

  it('addresses the sections of an open project by number, and "Notices" is one without', () => {
    const { sections, title } = read(page('oslc-core30'));
    expect(title).toBe('OSLC Core Version 3.0. Part 1: Overview');
    expect(
      sections.map(({ anchor, heading, id, informative, number, role }) => [
        id,
        number,
        heading,
        role,
        informative,
        anchor,
      ]),
    ).toEqual([
      ['notices', none, 'Notices', 'boilerplate', false, 'notices'],
      ['1', '1', 'Introduction', 'body', true, 'intro'],
      ['1.1', '1.1', 'Terminology', 'body', true, 'terms'],
      ['1.1.1', '1.1.1', 'Deprecated terms', 'body', true, 'deprecatedterms'],
    ]);
    expect(sections[0]?.blocks).toEqual([
      { kind: 'paragraph', text: 'Copyright © OASIS Open 2021. All Rights Reserved.' },
    ]);
  });

  it('has two letters where TeX has joined them in one', () => {
    const html = page('cmis11');
    expect(html).toContain('de\ufb01nes a');
    const { sections } = read(html);
    expect(sections.map(({ heading, id }) => [id, heading])).toEqual([
      ['1', 'Introduction'],
      ['1.1', 'Terminology'],
    ]);
    expect(sections[0]?.blocks[0]?.text).toBe(
      'The Content Management Interoperability Services (CMIS) standard defines a domain model and Web Services, Restful AtomPub and browser (JSON) bindings that can be used by applications to work with one or more Content Management repositories/systems.',
    );
  });

  /** The number of an appendix, and a heading's in the page's own words. */
  const LEFT_OUT: Readonly<Record<string, readonly RegExp[]>> = {
    csaf: [/<h1big[\s\S]*?<\/h1big>/g],
    kmip10: [TITLE],
    'oslc-core30': [/<h1 class="title"[\s\S]*?<\/h1>/g],
    // A letter in Wingdings that shows a check mark.
    pkcs11: [TITLE, /ü/g],
    stix21: [TITLE, /Appendix (?=C\.)/g],
    'tosca-yaml13': [TITLE, /<p class=TableText-Heading>(?:Term|Definition)<\/p>/g],
    'ws-trust13': [TITLE],
    wss111: [TITLE, HIDDEN, /<strong><span[^<>]*>(?:Term|Definition)<\/span><\/strong>/g],
    xacml3: [TITLE],
  };

  it.each(Object.entries(LEFT_OUT))('has every word of %s but these', (name, leftOut) => {
    const html = page(name);
    expect(documentWords(read(html).sections)).toEqual(pageWords(html, leftOut));
  });

  it('names a page of which no heading is left', () => {
    expect(() => read('<html><body><p>Moved.</p></body></html>')).toThrow(
      expect.objectContaining({
        data: expect.objectContaining({ reason: 'source_unavailable' }),
      }),
    );
  });
});
