/**
 * @fileoverview The blocks of real pages without tags, or whose tags mislead, compared with the printed page. `pdftotext` gives the words a second time, by a method of its own.
 * @module tests/services/sources/shared/pdf/untagged-page.documents.test
 */

import { describe, expect, it } from 'vitest';
import { OASIS_LAYOUT } from '../../../../../src/services/sources/oasis/pdf.js';
import type { PageText } from '../../../../../src/services/sources/shared/pdf/furniture.js';
import type { PdfLayout } from '../../../../../src/services/sources/shared/pdf/untagged-page.js';
import {
  blockLine,
  printedWords,
  readUntagged,
  readWords,
  textOf,
} from '../../../../helpers/untagged-pages.js';

const read = (name: string, layout: PdfLayout = {}) =>
  readUntagged(`pdf/untagged/${name}.pdf`, layout);
const words = (name: string, leftOut: readonly RegExp[]) =>
  printedWords(`pdf/untagged/${name}.pdf`, leftOut);

/** The blocks of a page, with `…` for the leader dots of a contents list. */
const lines = (page: PageText | undefined) =>
  (page?.blocks ?? []).map((block) => blockLine(block).replace(/\s*(?:\.\s?){4,}\s*/, ' … '));

describe('WebCGM 2.0', async () => {
  const pages = await read('webcgm-2.0', OASIS_LAYOUT);
  const [contents, text, xcf, more] = pages;
  const footer = [/^ *webcgm-v2\.0\.pdf +1 January 2007$/gm, /^ *Copyright © 2007 OASIS.*$/gm];

  it('has bullets that are the letters l, m, and n, at three depths', () => {
    const items = contents?.blocks.slice(3).map((block) => {
      const start = block.kind === 'table' ? undefined : block.start;
      return `${Math.round(start ?? 0)} ${blockLine(block)}`;
    });
    expect(lines(contents).slice(0, 3)).toEqual([
      'paragraph 1 Up to cover page',
      'heading 2 WebCGM 2.0 — Expanded Table of Contents',
      'heading 1 Contents',
    ]);
    expect(items).toEqual([
      '36 list_item 1 Abstract',
      '36 list_item 1 Editors',
      '36 list_item 1 Contributors',
      '36 list_item 1 1. Introduction to WebCGM',
      '76 list_item 1 1.1 Terminology',
      '76 list_item 1 1.2 Normative references',
      '76 list_item 1 1.3 Non-normative references',
      '76 list_item 1 1.4 About WebCGM',
      '76 list_item 1 1.5 The WebCGM profile and profile rules',
      '76 list_item 1 1.6 WebCGM requirements',
      '76 list_item 1 1.7 WebCGM and other profiles',
      '76 list_item 1 1.8 Editions and releases of WebCGM',
      '76 list_item 1 1.9 Roadmap to this specification',
      '76 list_item 1 1.10 Document sources and registration authority',
      '36 list_item 1 2. WebCGM Concepts',
      '76 list_item 1 2.1 The structure of a WebCGM',
      '76 list_item 1 2.2 Picture content and usage',
      '76 list_item 1 2.3 Intelligence — Objects, Layers, Hyperlinks, Metadata',
      '76 list_item 1 2.4 Encodings',
      '76 list_item 1 2.5 Graphical Content of WebCGM',
      '76 list_item 1 2.6 WebCGM XML Companion File (XCF)',
      '76 list_item 1 2.7 WebCGM Document Object Model (DOM)',
      '36 list_item 1 3. WebCGM Intelligent Content',
      '76 list_item 1 3.1 Addressing objects',
      '76 list_item 1 3.2 Application Structure and APS Attribute Descriptions',
      '76 list_item 1 3.3 Content Model',
      '76 list_item 1 3.4 WebCGM and the object element',
      '36 list_item 1 4. WebCGM XML Companion File (XCF)',
      '76 list_item 1 4.1 Introduction & examples',
      '76 list_item 1 4.2 Content and structure of the XCF',
      '117 list_item 1 4.2.1 Structure overview',
      '117 list_item 1 4.2.2 Extending the XML Companion File',
    ]);
  });

  it('has items of several lines, and paragraphs between them', () => {
    expect(lines(text)).toEqual([
      'paragraph 1 precisely by the generator of the metafile.',
      'list_item 4 Fill attributes control the appearance of … two or more colors.',
      'list_item 2 The related Edge attributes control the … identical to Line attributes.',
      'list_item 7 The appearance of graphical text can … transformation on text elements.',
      "list_item 2 WebCGM 2.0 also supports the Generalized … Mode) limited to 'axis-tangential'.",
      'list_item 1 WebCGM clipping support includes:',
      'list_item 1 rectangular regions;',
      "list_item 2 arbitrary complex clip regions (Protection Region, … Indicator restricted to 'clip'.",
      'paragraph 1 The following attribute and control features … excluded from WebCGM 2.0.',
      'list_item 3 The use of the bundled attributes … elements of Version 2.',
      'list_item 2 The use of the CGM Version … in valid WebCGM metafiles.',
      'list_item 1 The Geometric Pattern fill capability is prohibited.',
      "list_item 2 Shielding functionality is excluded, i.e., Protection … (Protection Region Indicator) 'shield'.",
      'heading 2 2.5.3 Color and transparency',
      'paragraph 2 The normal behavior of CGM:1999 viewers … supported in WebCGM 2.0:',
      'list_item 2 First, a WebCGM picture can be … of the OBJECT tag.',
      'list_item 3 Second, per-element and per-pixel translucency (on … Register of Graphical Items.',
      'paragraph 3 The full range of standard CGM:1999 … Register of Graphical Items.',
    ]);
  });

  it('has programs between its paragraphs', () => {
    expect(lines(xcf).slice(0, 15)).toEqual([
      'code 12 <!ENTITY % webcgmEXT "" > <!ENTITY … #IMPLIED %styleProperties; %webcgmAttEXT; >',
      'paragraph 1 Attribute definitions:',
      'paragraph 1 id="xml:id"',
      'paragraph 2 Standard XML attribute for assigning a … 1.0, 3rd Edition [XML10].',
      'paragraph 1 version="CDATA"',
      'paragraph 5 Represents the version of the WebCGM … might look like this:',
      'code 1 <webcgm version="2.0" asd:s1000d-version="2.3" xmlns:asd="http://example.org/asd/" ...>',
      'paragraph 1 filename="CDATA"',
      'paragraph 1 Represents the filename of the corresponding … is a descriptive attribute.',
      'paragraph 1 xmlns[:prefix]="CDATA"',
      'paragraph 4 Standard XML attribute whose value defines … unprefixed, default WebCGM namespace.',
      'paragraph 1 EXAMPLES:',
      'code 2 <webcgm version="2.0" xmlns="http://www.cgmopen.org/schema/webcgm/" xmlns:asd="http://example.org/asd/" ...>',
      'code 2 <xcf:webcgm version="2.0" xmlns:asd="http://example.org/asd/" ...>',
      'paragraph 5 In the first example, the WebCGM … namespace always be included.',
    ]);
  });

  it('keeps every word of its pages in its place, and no footer', () => {
    const printed = words('webcgm-2.0', footer);
    expect(printed.map((page) => page.length)).toEqual([177, 473, 433, 323]);
    const [first, second, , fourth] = readWords(pages);
    expect([first, second, fourth]).toEqual([printed[0], printed[1], printed[3]]);
    expect(lines(more).some((line) => line.includes('OASIS'))).toBe(false);
  });

  // The footer is left out on every page, also where the text runs into it.
  it('keeps the footer out of the last line of page 73', () => {
    expect(readWords(pages)[2]).toEqual(words('webcgm-2.0', footer)[2]);
  });
});

describe('WS-Security 1.0', async () => {
  const [page] = await read('wss-soap-1.0', OASIS_LAYOUT);
  const blocks = page?.blocks ?? [];

  it('begins a paragraph with the copyright line right below another one', () => {
    expect(lines(page).slice(0, 8)).toEqual([
      'heading 1 Appendix D: Notices',
      'paragraph 9 OASIS takes no position regarding the … the OASIS Executive Director.',
      'paragraph 3 OASIS invites any interested party to … the OASIS Executive Director.',
      'paragraph 1 Copyright © OASIS Open 2002-2004. All Rights Reserved.',
      'paragraph 9 This document and translations of it … languages other than English.',
      'paragraph 2 The limited permissions granted above are … its successors or assigns.',
      'paragraph 5 This document and the information contained … FOR A PARTICULAR PURPOSE.',
      'paragraph 1 This section is non-normative.',
    ]);
  });

  it('keeps every word, and no number of a line', () => {
    // On a page alone, the footer is no more than text without a number.
    expect(readWords([{ ...(page as PageText), blocks: blocks.slice(0, 8) }])).toEqual(
      words('wss-soap-1.0', [
        /^ *\d{4}(?= |$)/gm,
        /^ *WSS: .*$/gm,
        /^ *Copyright .*Page 56 of 56$/gm,
      ]),
    );
  });
});

describe('EDXL-DE 1.0', async () => {
  const pages = await read('edxl-de-1.0', OASIS_LAYOUT);
  const [contents, , requirements, scenarios] = pages;

  it('has a contents page whose lines have no numbers', () => {
    const listed = lines(contents);
    expect(listed).toHaveLength(37);
    expect(listed.slice(0, 8)).toEqual([
      'heading 1 Table of Contents',
      'contents 1. INTRODUCTION … 5',
      'contents 1.1 PURPOSE … 5',
      'contents 1.2 HISTORY … 5',
      'contents 1.3 STRUCTURE OF THE EDXL DISTRIBUTION ELEMENT … 6',
      'contents 1.3.1 <EDXLDistribution> … 6',
      'contents 1.3.2 <targetArea> … 6',
      'contents 1.3.3 <contentObject> … 6',
    ]);
    expect(listed.slice(-6)).toEqual([
      'contents APPENDIX B. EDXL-DE EXAMPLES … 35',
      'contents B.1 EDXL-DE WITH CAP PAYLOAD … 35',
      'contents B.2 EDXL-DE WITH MULTIPLE ENCRYPTED PAYLOADS … 36',
      'contents APPENDIX C. ACKNOWLEDGMENTS … 41',
      'contents C.1 OASIS EMERGENCY MANAGEMENT TECHNICAL COMMITTEE: … 41',
      'contents APPENDIX D. REVISION HISTORY … 42',
    ]);
  });

  // § 2.3.1 is a line of the list, too, though its title leaves room for one dot only.
  it('has a line in its contents list with a single dot', () => {
    expect(contents?.blocks.slice(1).filter(({ kind }) => kind !== 'contents')).toEqual([]);
  });

  it('has lists in a list, and no addresses, since its numbers begin again on every page', () => {
    expect(lines(requirements)).toEqual([
      'heading 1 2. Design Principles and Concepts (non-normative)',
      'heading 2 2.1 Design Philosophy',
      'paragraph 1 Below are some of the guiding principles of the Distribution Element:',
      'list_item 1 Provide an Open Container Model to … or more emergency messages',
      'list_item 1 Provide flexible mechanisms to inform message routing and/or processing decisions',
      'list_item 1 Enable dissemination of messages based on geographic delivery area',
      'list_item 1 Use and re-use of data content and models developed by other initiatives',
      'list_item 1 Business process-driven specific messaging needs across emergency professions',
      'list_item 1 Supporting everyday events and incident preparedness, as well as disasters',
      'list_item 3 Facilitate emergency information sharing and data … response and management services',
      'list_item 3 Multi-use format - One message schema … test / system message.)',
      'heading 2 2.2 Requirements for Design',
      'paragraph 1 The Distribution Element specification should:',
      'list_item [1.] 2 Define a single compound XML structure … optional elements defined below.',
      'list_item [2.] 2 Specify a desired geographic delivery area, … or using political/administrative codes',
      'list_item [3.] 1 Allow the ability to encapsulate a payload or set of payloads',
      'list_item [4.] 2 Take a modular approach to the … schema for those enumerations.',
      'list_item [5.] 1 Specify unique distribution and sender identifiers',
      'list_item [6.] 1 Specify the date and time the distribution was sent',
      'list_item [7.] 1 Specify the actionability of the distribution message (e.g., real-world, test, exercise)',
      'list_item [8.] 2 Specify the functional type of the … request, update, cancellation, etc.)',
      'list_item [9.] 1 Specify that the following elements may be present in a valid payload:',
      'list_item [a.] 2 A specification of the format of … Schema for the message)',
      'list_item [b.] 1 The functional role and/or type of the sender of the distribution message',
      'list_item [c.] 1 One or more functional role and/or … of the distribution message',
      'list_item [d.] 1 A reference to one or more previous distribution messages',
      'list_item [e.] 1 One or more types of response activity involved',
      'list_item [f.] 1 A reference to the type of incident',
      'list_item [g.] 2 One or more characterization of the … natural, under investigation, etc.)',
      'list_item [h.] 1 The incident name or other identifier … more event or incident',
      'list_item [i.] 1 A reference to one or more response types.',
      'list_item [j.] 1 One or more specific recipient addresses (as a URI)',
      'list_item [k.] 1 Specify an assertion of the confidentiality level of the combined payloads.',
      'list_item [10.] 1 In addition, the Content Object element contained within the Distribution Element SHOULD:',
      'list_item [a.] 1 Allow the encapsulation of one or … the Content Object elements.',
      'list_item [b.] 1 Specify the functional role and/or type of the sender of each payload',
      'list_item [c.] 1 Specify one or more functional roles … recipients of each payload',
    ]);
    expect(pages.flatMap(({ blocks }) => blocks.flatMap(({ ids }) => ids ?? []))).toEqual([]);
  });

  it('has headings of two lines, and paragraphs that follow each other without a gap', () => {
    expect(lines(scenarios).slice(-10)).toEqual([
      'heading 2 2.3 Example Usage Scenarios',
      'paragraph 3 Note: The following examples of use … to reflect actual practices.',
      'heading 3 2.3.1 Distribution of Emergency Message/s or … Area and Incident Type',
      'paragraph 4 The terror alert level has been … in the specified area.',
      'heading 3 2.3.2 Encapsulation and Distribution of One … or Alerts or Notifications',
      'paragraph 6 A Radiological sensor triggered at a … to be on alert.',
      'heading 3 2.3.3 Distribution of Resource Messages or Reports',
      'paragraph 5 The Local EOC has a need … a single Distribution Element.',
      'heading 3 2.3.4 Distribution of Well-Formed XML Messages',
      'paragraph 6 A huge crash, involving a car … the EDXL Distribution Element.',
    ]);
  });

  // "a. Types of incidents" is an item in item 11, as "b. Types of hazards" is.
  it('begins a list right below a line that fills the page', () => {
    expect(lines(scenarios).slice(1, 4)).toEqual([
      'list_item [11.] 1 Provide or refer to specific lists … and their definitions for:',
      'list_item [a.] 1 Types of incidents',
      'list_item [b.] 1 Types of hazards and/or events',
    ]);
  });

  it('keeps every word in its place, and no number of a line', () => {
    const leftOut = [
      /^ ?\d{1,2}(?= {2})/gm,
      /^ *EDXL-DE 1\.0 OASIS .*$/gm,
      /^ *Copyright © OASIS.*$/gm,
    ];
    expect(readWords(pages)).toEqual(words('edxl-de-1.0', leftOut));
  });
});

describe('XACML 2.0’s hierarchical profile', async () => {
  const pages = await read('xacml-2.0-hier', OASIS_LAYOUT);
  const [contents, , attributes, identifiers] = pages;

  it('has leader dots with a gap in them', () => {
    const listed = lines(contents);
    expect(listed.every((line, i) => line.startsWith(i === 0 ? 'heading 1' : 'contents'))).toBe(
      true,
    );
    expect(listed).toHaveLength(25);
    expect(
      contents?.blocks.slice(1).map((block) => textOf(block).replace(/[ .]*(\d+)$/, ' $1')),
    ).toEqual(
      expect.arrayContaining([
        '2.1 Nodes in XML documents 6',
        '6.3 resource-ancestor 14',
        'B. Notices 18',
      ]),
    );
  });

  it('has a name in typewriter letters that ends a paragraph, and others that stand alone', () => {
    expect(lines(attributes)).toEqual([
      'heading 1 6 New attribute identifiers',
      'paragraph 1 {Normative, but optional}',
      'heading 2 6.1 document-id',
      'paragraph 6 The following identifier indicates the identity … attributes SHALL be “urn:oasis:names:tc:xacml:1.0:data-type:anyURI”.',
      'code 1 urn:oasis:names:tc:xacml:2.0:resource:document-id',
      'heading 2 6.2 resource-parent',
      'paragraph 5 The following identifier indicates one normative … of the requested node.',
      'code 1 urn:oasis:names:tc:xacml:2.0:resource:resource-parent',
      'heading 2 6.3 resource-ancestor',
      'paragraph 5 The following identifier indicates one normative … of the requested node.',
      'code 1 urn:oasis:names:tc:xacml:2.0:resource:resource-ancestor',
      'heading 2 6.4 resource-ancestor-or-self',
      'paragraph 6 The following identifier indicates one normative … the requested node itself.',
      'code 1 urn:oasis:names:tc:xacml:2.0:resource:resource-ancestor-or-self',
    ]);
  });

  it('has lines that repeat the heading of another section, and are none', () => {
    const urn = 'urn:oasis:names:tc:xacml:2.0:profile:hierarchical';
    const support =
      'Support for the “resource-parent”, “resource-ancestor”, and … these have separate identifiers:';
    expect(lines(identifiers)).toEqual([
      'heading 1 7 New profile identifiers',
      'paragraph 1 {normative}',
      'paragraph 2 The following URI values SHALL be … Sections of this Profile:',
      'paragraph 1 Section 2.1: Nodes in XML documents',
      `code 1 ${urn}:xml-node-id`,
      'paragraph 1 Section 2.2: Nodes in resources that are not XML documents',
      `code 1 ${urn}:non-xml-node-id`,
      'paragraph 1 Section 3.1: Nodes in an XML document',
      `code 1 ${urn}:xml-node-req`,
      `paragraph 2 ${support}`,
      `code 2 ${urn}:xml-node- req:resource-parent`,
      `code 2 ${urn}:xml-node- req:resource-ancestor`,
      `code 2 ${urn}:xml-node- req:resource-ancestor-or-self`,
      'paragraph 1 Section 3.2: Nodes in a resource that is not an XML document',
      `code 1 ${urn}:non-xml-node-req`,
      `paragraph 2 ${support}`,
      `code 2 ${urn}:non-xml-node- req:resource-parent`,
      `code 2 ${urn}:non-xml-node- req:resource-ancestor`,
      `code 2 ${urn}:non-xml-node- req:resource-ancestor-or-self`,
    ]);
  });

  it('keeps every word in its place, and no number of a line', () => {
    const leftOut = [
      /^ *\d{2,3}(?= |$)/gm,
      /^ *access_control-xacml.*$/gm,
      /^ *Copyright © OASIS.*$/gm,
    ];
    expect(readWords(pages)).toEqual(words('xacml-2.0-hier', leftOut));
  });
});

describe('XACML 2.0’s RBAC profile', async () => {
  const [, page] = await read('xacml-2.0-rbac', OASIS_LAYOUT);

  // A program without line numbers is one all the same, by its font, and its caption is a paragraph.
  it('has a program in a box, whose lines have no numbers', () => {
    const [heading, text, program, caption] = page?.blocks ?? [];
    expect([heading?.kind, text?.kind, program?.kind, caption?.kind]).toEqual([
      'heading',
      'paragraph',
      'code',
      'paragraph',
    ]);
    expect(program && textOf(program)).toMatch(/^<PolicySet xmlns=.*<\/PolicySet>$/);
    expect(caption && textOf(caption)).toBe('Table 1 Permission <PolicySet> for managers');
  });
});

describe('WS-Reliability 1.1', async () => {
  const [page] = await read('ws-reliability-1.1', OASIS_LAYOUT);
  const labels =
    'Sending RMP Receiving RMP Producer Consumer (Reliable Message) ( RM-Reply) (Respond Payload) Submit Notify Deliver Respond';

  it('has a drawing between its paragraphs, whose labels are one block', () => {
    const at = page?.blocks.findIndex(({ kind }) => kind === 'figure') ?? -1;
    const drawing = page?.blocks[at];
    expect(drawing && textOf(drawing)).toContain(labels);
    expect(lines(page).toSpliced(at, 1).slice(0, 9)).toEqual([
      'heading 1 2 Messaging Model',
      'heading 2 2.1 Messaging Context',
      'paragraph 2 The Reliable Messaging Model described in … to the RMP behavior:',
      'list_item 5 Intermediary transparency. SOAP Intermediaries do not … 2 illustrates this model.',
      'list_item 4 Message integrity. For the reliability mechanisms … Message Security 1.0 [WSS].',
      'paragraph 1 Figure 2 Messaging Model',
      'heading 2 2.2 RMP Operations and Their Invocation',
      'paragraph 2 Four operations (Submit, Deliver, Respond and … (Producer and Consumer components).',
      'paragraph 6 These operations and executable components are … external components (Producer, Consumer).',
    ]);
  });

  // The caption below the drawing is a paragraph of its own.
  it('has a caption below its drawing', () => {
    expect(page?.blocks.slice(5, 7).map(textOf)).toEqual([labels, 'Figure 2 Messaging Model']);
  });
});

describe('AMQP 1.0', async () => {
  const pages = await read('amqp-1.0', OASIS_LAYOUT);
  const [types, transport, , , dtd] = pages;

  it('has definitions in XML below their headings, and exponents', () => {
    expect(lines(types).slice(2, 8)).toEqual([
      'heading 3 1.6.8 short',
      // The excerpt has no font for the minus sign that the page prints before the bracket.
      'paragraph 1 Integer in the range (2^15) to 2^15 - 1 inclusive.',
      'code 4 <type name="short" class="primitive"> <encoding code="0x61" category="fixed" … network byte order"/> </type>',
      'heading 3 1.6.9 int',
      'paragraph 1 Integer in the range (2^31) to 2^31 - 1 inclusive.',
      'code 6 <type name="int" class="primitive"> <encoding code="0x71" category="fixed" … label="8-bit two\'s-complement integer"/> </type>',
    ]);
  });

  it('has drawings in typewriter letters, which keep their columns', () => {
    expect(lines(transport).filter((line) => !line.startsWith('code'))).toEqual([
      'paragraph 1 PART 2. TRANSPORT',
      'heading 1 Part 2: Transport',
      'heading 2 2.1 Transport',
      'heading 3 2.1.1 Conceptual Model',
      'paragraph 2 An AMQP network consists of nodes … be relayed by nodes.',
      'paragraph 4 A link is a unidirectional route … criteria at the source.',
      'paragraph 3 As a message travels through an … the source and target.',
      'paragraph 1 Figure 2.1: Message Transfer between Nodes',
      'paragraph 4 Nodes exist within a container. Examples … store and forward messages.',
      'paragraph 1 Figure 2.2: Class Diagram of Concrete Containers and Nodes',
    ]);
    const drawing = transport?.blocks.findLast(({ kind }) => kind === 'code');
    const rows = drawing?.kind === 'code' ? drawing.lines.map(({ text }) => text) : [];
    expect(rows.slice(0, 5)).toEqual([
      '+---------------+                       +----------+',
      '| <<Container>> | 1..1             0..n | <<Node>> |',
      '|---------------|<>-------------------->|----------|',
      '| container-id  |                       | name     |',
      '+---------------+                       +----------+',
    ]);
    expect(rows.at(-4)).toBe('| Broker |  | Client |        | Producer |  | Consumer |  | Queue |');
  });

  const footer = [/^ *amqp-core-complete-v1\.0-os.*$/gm, /^ *Standards Track Work Product.*$/gm];

  it('keeps every word in its place', () => {
    const [, second, third, fourth] = words('amqp-1.0', footer);
    expect(readWords(pages).slice(1, 4)).toEqual([second, third, fourth]);
  });

  // The numbers beside the lines of the DTD are no part of it, also beside a blank line and a short one.
  it('has a program whose lines alone are numbered', () => {
    const leftOut = [...footer, /^ *1[1-7]\d(?= |$)/gm];
    expect(readWords(pages)[4]).toEqual(words('amqp-1.0', leftOut)[4]);
  });

  it('has a program in one piece, also over a line of one letter', () => {
    const code = dtd?.blocks.filter(({ kind }) => kind === 'code').map(textOf) ?? [];
    expect(code.find((text) => text.includes('<!ELEMENT definition'))).toContain(
      '--> <!ELEMENT definition (doc)*> <!ATTLIST definition name CDATA #REQUIRED value CDATA #REQUIRED label CDATA #IMPLIED > <!-- The type element',
    );
    expect(code.find((text) => text.includes('<!ELEMENT type'))).toContain(
      'The "union" class of types is currently reserved. --> <!ELEMENT type ',
    );
  });
});

describe('SP 800-92', async () => {
  const pages = await read('sp800-92');
  const [first, second, third] = pages;

  it('has footnotes of several lines below its text', () => {
    expect(lines(first)).toEqual([
      'heading 1 2. Introduction to Computer Security Log Management',
      'paragraph 10 A log is a record of … contain computer security-related information.1',
      'paragraph 9 Because of the widespread deployment of … recommendations for meeting them.',
      'heading 2 2.1 The Basics of Computer Security Logs',
      'paragraph 2 Logs can contain a wide variety … logs of particular interest:',
      'list_item 2 Security software logs primarily contain computer security-related information. Section 2.1.1 describes them.',
      'list_item 2 Operating system logs (described in Section … including computer security-related data.',
      'paragraph 9 Under different sets of circumstances, many … a log management infrastructure.',
      'paragraph 2 Most of the sources of the … often at regular intervals.',
      'note [1] 2 For the remainder of this document, … except where otherwise noted.',
      'note [2] 3 If the logs contain personally identifiable … of log management planning.',
    ]);
  });

  it('has footnotes that follow each other, with items above them', () => {
    expect(lines(second).slice(2)).toEqual([
      'heading 2 2.2 The Need for Log Management',
      'paragraph 7 Log management can benefit an organization … and long- term problems.',
      'paragraph 3 Besides the inherent benefits of log … needs for log management:',
      'list_item 8 Federal Information Security Management Act of … because of audit failure.',
      'list_item 3 Gramm-Leach-Bliley Act (GLBA).12 GLBA requires financial … and resolving them effectively.',
      'list_item 5 Health Insurance Portability and Accountability Act … and access reports. Also,',
      'note [11] 1 Copies of FISMA and NIST SP … at http://csrc nist.gov/sec-cert/ca-library html.',
      'note [12] 2 More information on GLBA is available … ftc.gov/privacy/privacyinitiatives/financial rule lr html.',
      'note [13] 2 HIPAA is available for download from … located at http://csrc nist.gov/publications/nistpubs/.',
    ]);
    expect(
      lines(third)
        .slice(-3)
        .map((line) => line.slice(0, 13)),
    ).toEqual(['note [14] 1 M', 'note [15] 2 T', 'note [16] 3 T']);
  });

  // The text of each item begins at 108 points, where its other lines do.
  it('has items whose text begins behind the bullet', () => {
    const starts = pages.flatMap(({ blocks }) =>
      blocks.flatMap((block) =>
        block.kind === 'list_item' ? [Math.round(block.lines[0]?.start ?? 0)] : [],
      ),
    );
    expect(starts).toEqual([108, 108, 108, 108, 108, 108, 108, 108, 108]);
  });

  it('keeps every word in its place, and no header', () => {
    const leftOut = [/^ *GUIDE TO COMPUTER SECURITY LOG MANAGEMENT$/gm, /^ +2-\d$/gm];
    expect(readWords(pages)).toEqual(words('sp800-92', leftOut));
  });
});

describe('SAML 2.0’s glossary', async () => {
  /** A number at the left edge counts the lines, and says nothing of a table. */
  const layout: PdfLayout = {
    hasDefinitions: true,
    readMargins: () => (row) => {
      const at = row.runs.findIndex(({ text }) => /\S/.test(text));
      const number = row.runs[at];
      if (number === undefined || number.start > 62 || !/^\s*\d+\s*$/.test(number.text)) return;
      return { ids: [`line-${number.text.trim()}`], runs: row.runs.slice(at + 1) };
    },
  };
  const pages = await read('saml-glossary-2.0', layout);

  it('has its terms beside their descriptions, below the text of the section', () => {
    expect(lines(pages[0])).toEqual([
      'heading 1 1 Glossary',
      'paragraph 2 This normative document defines terms used … specifications and related documents.',
      'paragraph 4 Some definitions are derived directly from … not explicitly defined here.',
      'paragraph 2 Some definitions have multiple senses provided. … this glossary are italicized.',
      'paragraph 1 Following are the defined terms used … specifications and related documents.',
      'paragraph 1 Term Definition',
      'definition <Access> 3 To interact with a system entity … system entity’s resources. [RFC2828]',
      'definition <Access Control> 4 Protection of resources against unauthorized access; … to that policy. [RFC2828]',
      'definition <Access Control Information> 8 Any information used for access control … may be "environmental". [RFC2829]',
      'definition <Access Rights> 3 A description of the type of … modify, and delete. [Taxonomy]',
      'definition <Account> 3 Typically a formal business agreement for … and business service providers.',
      'definition <Account Linkage> 5 A method of relating accounts at … or through identity federation.',
      'definition <Active Role> 2 A role that a system entity … example accessing a resource.',
    ]);
    expect(pages[0]?.blocks.at(-1)?.ids).toEqual(['line-102', 'line-103']);
  });

  it('has a term with two senses, whose lines have no numbers', () => {
    expect(lines(pages[2]).slice(-5)).toEqual([
      'definition <Federate> 1 To link or bind two or more entities together [Merriam].',
      'definition <Federation> 1 This term is used in two senses in SAML:',
      'list_item [a)] 2 The act of establishing a relationship between two entities [Merriam].',
      'list_item [b)] 2 An association comprising any number of service providers and identity providers.',
      'definition <Front Channel> 5 Front channel refers to the “communications … See also back channel.',
    ]);
  });

  it('keeps every word in its place, and no number of a line', () => {
    const leftOut = [
      /^ *\d{2,3}(?= |$)/gm,
      /^ *saml-glossary-2\.0-os.*$/gm,
      /^ *Copyright © OASIS Open 2005.*$/gm,
    ];
    expect(readWords(pages)).toEqual(words('saml-glossary-2.0', leftOut));
  });
});

describe('the AI RMF 1.0', async () => {
  const pages = await read('ai-rmf-1.0');
  const [contents, figures] = pages;

  it('has a contents list without dots, whose page numbers stand in one column', () => {
    const listed = lines(contents);
    expect(listed.slice(0, 6)).toEqual([
      'heading 1 Table of Contents',
      'contents Executive Summary 1',
      'contents Part 1: Foundational Information 4',
      'contents 1 Framing Risk 4',
      'contents 1.1 Understanding and Addressing Risks, Impacts, and Harms 4',
      'contents 1.2 Challenges for AI Risk Management 5',
    ]);
    expect(listed.slice(-7)).toEqual([
      'contents Appendix D: Attributes of the AI RMF 42',
      'heading 1 List of Tables',
      'contents Table 1 Categories and subcategories for the GOVERN function. 22',
      'contents Table 2 Categories and subcategories for the MAP function. 26',
      'contents Table 3 Categories and subcategories for the MEASURE function. 29',
      'contents Table 4 Categories and subcategories for the MANAGE function. 32',
      'paragraph 1 i',
    ]);
    expect(listed).toHaveLength(37);
  });

  it('has titles of several lines in its list of figures', () => {
    expect(lines(figures).slice(1, 3)).toEqual([
      'heading 1 List of Figures',
      'contents Fig. 1 Examples of potential harms … organizations, and ecosystems. 5',
    ]);
    expect(lines(figures).slice(-4, -1)).toEqual([
      'contents Fig. 3 AI actors across AI … validating the models. 11',
      'contents Fig. 4 Characteristics of trustworthy AI … all other characteristics. 12',
      'contents Fig. 5 Functions organize AI risk … other three functions. 20',
    ]);
  });

  // The title of Fig. 2 is one line of the list, though it takes seven on the page.
  it('has a title of seven lines', () => {
    expect(lines(figures)[3]).toBe(
      'contents Fig. 2 Lifecycle and Key Dimensions … representative AI actors. 10',
    );
  });

  it('keeps every word in its place', () => {
    expect(readWords(pages)).toEqual(words('ai-rmf-1.0', []));
  });
});
