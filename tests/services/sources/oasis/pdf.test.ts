/**
 * @fileoverview The standards that OASIS has only as PDF: the numbers beside their lines, their terms and title pages, and the files that can't be read. The reader of pages without tags has tests of its own.
 * @module tests/services/sources/oasis/pdf
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import type { ParsedSection } from '../../../../src/domain/model.js';
import {
  isPdf,
  OASIS_LAYOUT,
  type OasisPdf,
  readOasisPdf,
} from '../../../../src/services/sources/oasis/pdf.js';
import { type PageRow, toRow } from '../../../../src/services/sources/shared/pdf/page-rows.js';
import { MOST_BYTES } from '../../../../src/services/sources/shared/pdf-reader.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../../helpers/fake-hosts.js';
import { fixtureBytes } from '../../../helpers/fixtures.js';
import { run } from '../../../helpers/pdf-blocks.js';
import { brief, sectionAt } from '../../../helpers/pdf-pages.js';
import { pageOf, row, STYLES } from '../../../helpers/pdf-rows.js';
import { type PlainText, plainPdf } from '../../../helpers/plain-pdf.js';

const URL = 'https://docs.oasis-open.org/emergency/edxl-de/v1.0/EDXL-DE_Spec_v1.0.pdf';
const MODIFIED = 'Sun, 05 Apr 2026 14:01:40 GMT';

const pdf = (body: Uint8Array): FakePage => ({
  body,
  contentType: 'application/pdf',
  lastModified: MODIFIED,
});
const excerpt = (name: string) => pdf(fixtureBytes(`oasis/pdf/${name}.pdf`));
const read = (page: FakePage, signal?: AbortSignal) =>
  readOasisPdf({ have: undefined, url: URL }, fakeHosts({ [URL]: page }, signal).io);

async function textOf(page: FakePage): Promise<OasisPdf> {
  const result = await read(page);
  if (result.state !== 'text') throw new Error(`Not read: ${JSON.stringify(result)}`);
  return result;
}

const numbersIn = (sections: readonly ParsedSection[]) =>
  sections.flatMap(({ blocks, ids = [] }) => [...ids, ...blocks.flatMap((b) => b.ids ?? [])]);

const unavailable = (message?: string) => ({
  code: JsonRpcErrorCode.ServiceUnavailable,
  data: { reason: 'source_unavailable', url: URL },
  ...(message !== undefined && { message }),
});

it('an address is that of a PDF by its ending', () => {
  expect(isPdf(URL)).toBe(true);
  expect(isPdf('https://docs.oasis-open.org/a/SPEC.PDF')).toBe(true);
  expect(isPdf('https://docs.oasis-open.org/pdf/a.html')).toBe(false);
  expect(isPdf('https://docs.oasis-open.org/a.pdf.zip')).toBe(false);
});

describe('EDXL-DE, whose numbers begin again on every page', () => {
  it('has its text without them, and no addresses', async () => {
    const { sections } = await textOf(excerpt('edxl-de-1.0'));
    expect(numbersIn(sections)).toStrictEqual([]);
    expect(sectionAt(sections, '3.2').blocks.map(({ kind, text }) => [kind, text])).toStrictEqual([
      [
        'paragraph',
        'Note: Unless explicitly constrained within this Data Dictionary, EDXL-DE elements MAY have null values. Implementers MUST check for this condition wherever it might affect application performance.',
      ],
    ]);
    const [intro, ...tables] = sectionAt(sections, '3.2.1').blocks;
    expect(intro?.text).toBe(
      'The Distribution Message element, <EDXLDistribution> is the container element for all data necessary to the originator’s intent as to the dissemination of the contained message or set of messages.',
    );
    expect(tables.map(({ kind, page, text }) => [kind, page, text.split('\n')[0]])).toStrictEqual([
      ['table', 3, 'Element\tEDXLDistribution'],
      ['table', 4, 'Element\tcombindedConfidentiality'],
      ['table', 4, 'Element\tlanguage'],
    ]);
  });

  it('has the contents list of a page without numbers', async () => {
    const { sections } = await textOf(excerpt('edxl-de-1.0'));
    const { blocks, role } = sectionAt(sections, 'table-of-contents');
    expect(role).toBe('toc');
    const lines = blocks.map(({ text }) => text.replace(/\s*\.{3,}\s*/, ' p'));
    expect(lines[0]).toBe('1. INTRODUCTION p5');
    expect(lines.at(-1)).toBe('APPENDIX D. REVISION HISTORY p42');
  });
});

describe('AMQP, which numbers its programs alone', () => {
  it('has a drawing in typewriter letters as it is laid out', async () => {
    const { sections } = await textOf(excerpt('amqp-1.0'));
    const drawing = sectionAt(sections, '2.1.1').blocks.find(({ kind }) => kind === 'code');
    expect(drawing?.text.split('\n').slice(0, 9)).toStrictEqual([
      '  +------------+                             +------------+',
      ' /    Node A    \\                           /    Node B    \\',
      '+----------------+    +--filter            +----------------+',
      '|                |   /                     |                |',
      '|  MSG_3 <MSG_1> | _/                    _ |         MSG_1  |',
      '|                |(_)------------------>(_)|                |',
      '| <MSG_2> MSG_4  | |                     | |  MSG_2         |',
      '|                | |    Link(Src,Tgt)    | |                |',
      '+----------------+ |                     | +----------------+',
    ]);
  });

  it('has its DTD without the numbers beside whole lines', async () => {
    const { sections } = await textOf(excerpt('amqp-1.0'));
    const dtd = sections.flatMap(({ blocks }) => blocks.filter(({ page }) => page === 4));
    const text = dtd.map((block) => block.text).join('\n');
    expect(numbersIn(sections)).toStrictEqual([]);
    expect(text).toContain('<!ELEMENT xref (#PCDATA)>');
    expect(text).not.toMatch(/\b(?:296|304|310|313) *</);
  });

  it('has no number beside a line with one character, or a blank one', async () => {
    // Lines 301 and 302 of the DTD are ">" and nothing.
    const { sections } = await textOf(excerpt('amqp-1.0'));
    const dtd = sections.flatMap(({ blocks }) => blocks.filter(({ page }) => page === 4));
    expect(dtd.filter(({ text }) => /^\s*(?:294|30\d|3[1-5]\d)\b/m.test(text))).toStrictEqual([]);
  });
});

describe('the numbers beside a program', () => {
  /** A row with a number that ends at a place, and the line behind it. */
  const numberedRow = (number: string, code: string, size = 5, end = 60): PageRow =>
    toRow(
      [
        run(number, end - (number.length * size) / 2, 400, { size }),
        ...(code === '' ? [] : [run(code, 72, 400, { size: 10 })]),
      ],
      STYLES,
    );
  const program = [numberedRow('301', '>'), numberedRow('303', '<!ELEMENT xref (#PCDATA)>')];
  const prose = Array.from({ length: 20 }, () => row('Some words of the text', 300));
  const read = OASIS_LAYOUT.readMargins?.([pageOf([...program, ...prose])]);
  const textBeside = (given: PageRow) =>
    read?.(given)
      ?.runs.map(({ text }) => text.trim())
      .join('');

  it('are known by their size and their place, also beside a blank line', () => {
    expect(program.map(textBeside)).toStrictEqual(['>', '<!ELEMENT xref (#PCDATA)>']);
    expect(textBeside(numberedRow('302', ''))).toBe('');
    // The number of a page, and one in a drawing.
    expect(textBeside(numberedRow('302', '', 10))).toBe('302');
    expect(textBeside(numberedRow('302', '', 5, 300))).toBe('302');
  });
});

/** A line: the number beside it, and its text. */
type Line = readonly [number: string, text: string, given?: Partial<PlainText> & { gap?: number }];
/** A page with its numbers right-aligned at 64 points, as OASIS's template has them. */
const numbered = (lines: readonly Line[]): PlainText[] => {
  let y = 720;
  return lines.flatMap(([number, text, { gap = 12, ...given } = {}]) => {
    y -= gap;
    const x = 64 - 5.56 * number.length;
    return [...(number === '' ? [] : [{ text: number, x, y }]), { text, y, ...given }];
  });
};
const heading = (number: string, text: string): Line => [
  number,
  text,
  { font: 'bold', gap: 30, size: 14 },
];
const paragraph = (number: string, text: string): Line => [number, text, { gap: 30 }];
const rowsOf = (sections: readonly ParsedSection[], id: string) =>
  sectionAt(sections, id).blocks.map(({ ids = [], kind, terms, text }) => [
    kind,
    ids.map((each) => each.replace('line-', '')).join(' '),
    ...(terms ? [terms.join(' | ')] : []),
    brief(text),
  ]);

describe('the numbers in the margin', () => {
  const page = (first: number) =>
    numbered([
      heading(String(first), `${first} Boxes`),
      paragraph(String(first + 1), 'One box.'),
      paragraph(String(first + 2), 'Two boxes.'),
    ]);

  it('are addresses while they go on, after up to three that are missing', async () => {
    const { sections } = await textOf(
      pdf(
        plainPdf([
          numbered([
            heading('1', '1 Boxes'),
            paragraph('2', 'Two.'),
            paragraph('6', 'Six.'),
            paragraph('11', 'Eleven.'),
            paragraph('6', 'Six again.'),
            paragraph('7', 'Seven.'),
          ]),
        ]),
      ),
    );
    expect(rowsOf(sections, '1')).toStrictEqual([
      ['paragraph', '2', 'Two.'],
      ['paragraph', '6', 'Six.'],
      ['paragraph', '', 'Eleven.'],
      ['paragraph', '', 'Six again.'],
      ['paragraph', '7', 'Seven.'],
    ]);
  });

  it('stand in one column, and another number is text', async () => {
    const lines = numbered([
      heading('1', '1 Boxes'),
      paragraph('2', 'Two.'),
      paragraph('3', 'Three.'),
      paragraph('4', 'Four.'),
    ]);
    const { sections } = await textOf(
      pdf(plainPdf([[...lines, { text: '5', x: 72, y: 500 }, { text: 'boxes', x: 84, y: 500 }]])),
    );
    expect(rowsOf(sections, '1').at(-1)).toStrictEqual(['paragraph', '', '5 boxes']);
  });

  it('can begin twice, and not three times', async () => {
    const twice = await textOf(pdf(plainPdf([page(1), page(1)])));
    expect(numbersIn(twice.sections)).toStrictEqual(['line-1', 'line-2', 'line-3']);
    const often = await textOf(pdf(plainPdf([page(1), page(1), page(1)])));
    expect(numbersIn(often.sections)).toStrictEqual([]);
    expect(JSON.stringify(often.sections)).not.toMatch(/\d (?:One|Two) box/);
  });
});

describe('the terms under a terminology heading', () => {
  const terms = (title: string, lines: readonly Line[]) =>
    textOf(pdf(plainPdf([numbered([heading('1', `1 ${title}`), ...lines])])));
  const beside = [
    paragraph('2', 'Claim - A claim is a declaration.'),
    paragraph('3', 'Digest - A digest is a checksum.'),
    paragraph('4', 'Integrity - Nothing was modified.'),
  ];

  it('are definitions when three are set apart by a dash', async () => {
    expect(rowsOf((await terms('Terminology', beside)).sections, '1')).toStrictEqual([
      ['definition', '2', 'Claim', 'Claim\nA claim is a declaration.'],
      ['definition', '3', 'Digest', 'Digest\nA digest is a checksum.'],
      ['definition', '4', 'Integrity', 'Integrity\nNothing was modified.'],
    ]);
    const kinds = async (title: string, lines: readonly Line[]) =>
      sectionAt((await terms(title, lines)).sections, '1').blocks.map(({ kind }) => kind);
    expect(await kinds('Terminology', beside.slice(1))).toStrictEqual(['paragraph', 'paragraph']);
    expect(await kinds('Boxes', beside)).toStrictEqual(['paragraph', 'paragraph', 'paragraph']);
  });

  it('are definitions in a section below it, too', async () => {
    const { sections } = await terms('Terminology', [
      heading('2', '1.1 Messages'),
      ...beside.map(([number, text]) => paragraph(String(Number(number) + 1), text)),
    ]);
    expect(rowsOf(sections, '1.1').map(([kind, , term]) => [kind, term])).toStrictEqual([
      ['definition', 'Claim'],
      ['definition', 'Digest'],
      ['definition', 'Integrity'],
    ]);
  });

  it('are definitions when three stand above their text, with the numbers of both', async () => {
    const { sections } = await terms('Terminology', [
      paragraph('2', 'Payload:'),
      paragraph('3', 'A part of the message.'),
      paragraph('4', 'Producer:'),
      paragraph('5', 'It makes the payload.'),
      paragraph('6', 'Consumer:'),
      paragraph('7', 'It takes the payload.'),
    ]);
    expect(rowsOf(sections, '1')).toStrictEqual([
      ['definition', '2 3', 'Payload', 'Payload\nA part of the message.'],
      ['definition', '4 5', 'Producer', 'Producer\nIt makes the payload.'],
      ['definition', '6 7', 'Consumer', 'Consumer\nIt takes the payload.'],
    ]);
  });
});

describe('the title page', () => {
  it('is front matter when its lines are set as headings', async () => {
    const page = pdf(fixtureBytes('oasis/pages/webcgm-2.1-cs02-unfinished.pdf'));
    const { sections } = await textOf(page);
    const first = sections.slice(
      0,
      sections.findIndex(({ role }) => role === 'toc'),
    );
    expect(first.map(({ heading }) => heading)).toContain('WebCGM Version 2.1');
    expect(first.filter(({ role }) => role !== 'front')).toStrictEqual([]);
  });

  it('gives its first lines as the title, also those set as headings', async () => {
    // The page begins with "WebCGM Version 2.1", which is the heading of a section made front matter.
    const page = pdf(fixtureBytes('oasis/pages/webcgm-2.1-cs02-unfinished.pdf'));
    expect((await textOf(page)).title).toMatch(/^WebCGM Version 2\.1/);
  });

  it('gives its first four lines as the title', async () => {
    const lines = ['Boxes 1.0', 'OASIS Standard', '1 May 2006', 'Document', 'Location'];
    const page = numbered([
      ...lines.map((text, i) => paragraph(String(i + 1), text)),
      heading('6', '1 Boxes'),
      paragraph('7', 'One box.'),
    ]);
    expect((await textOf(pdf(plainPdf([page])))).title).toBe(
      'Boxes 1.0 OASIS Standard 1 May 2006 Document',
    );
  });
});

describe('a file that can’t be read', () => {
  it('has fonts that don’t say which letters they show', async () => {
    expect(await read(excerpt('wss-saml-token-1.0'))).toStrictEqual({
      state: 'unreadable',
      why: 'no_text',
    });
  });

  it('is not there, or is larger than 25 MB', async () => {
    expect(await read({ status: 404 })).toStrictEqual({ state: 'unreadable', why: 'broken_link' });
    expect(await read(pdf(new Uint8Array(MOST_BYTES + 1)))).toStrictEqual({
      state: 'unreadable',
      why: 'too_large',
    });
  });

  it('is damaged, is a web page, or comes from a host that fails', async () => {
    const whole = fixtureBytes('oasis/pdf/edxl-de-1.0.pdf');
    for (const body of [
      new Uint8Array(),
      whole.slice(0, whole.length / 2),
      fixtureBytes('oasis/pages/not-found.html'),
    ]) {
      await expect(read(pdf(body))).rejects.toMatchObject(
        unavailable("The publisher's file could not be read as a PDF."),
      );
    }
    for (const page of [{ status: 403 }, { status: 500 }, { fails: unreachable(URL) }]) {
      await expect(read(page)).rejects.toMatchObject(unavailable());
    }
  });

  it('is no longer wanted, before the request or after it', async () => {
    const reason = new DOMException('The caller left.', 'AbortError');
    await expect(read(excerpt('edxl-de-1.0'), AbortSignal.abort(reason))).rejects.toBe(reason);
    const controller = new AbortController();
    const { io } = fakeHosts({ [URL]: excerpt('edxl-de-1.0') }, controller.signal);
    const { bytes } = io.http;
    io.http.bytes = async (request, scope) => {
      const answer = await bytes(request, scope);
      controller.abort(reason);
      return answer;
    };
    await expect(readOasisPdf({ have: undefined, url: URL }, io)).rejects.toBe(reason);
  });
});

it('a file is asked for once, with the stamp of the stored copy, and has the address it came from', async () => {
  const have = { lastModified: MODIFIED, readAt: '2026-12-17T06:00:00.000Z' };
  const moved = { ...excerpt('edxl-de-1.0'), finalUrl: `${URL}?moved` };
  const stored = fakeHosts({ [URL]: moved });
  expect(await readOasisPdf({ have, url: URL }, stored.io)).toStrictEqual({ state: 'unchanged' });
  expect(stored.requests).toStrictEqual([{ url: URL, ifModifiedSince: MODIFIED }]);
  expect(await textOf(moved)).toMatchObject({
    url: `${URL}?moved`,
    stamp: { lastModified: MODIFIED, readAt: READ_AT },
  });
});
