/**
 * @fileoverview Whatever a publisher's titles and texts are made of, a Markdown parser reads each value back from `content[]` as it was, and none of it becomes syntax.
 * @module tests/fuzz/render.fuzz
 */

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { card } from '../../src/mcp-server/tools/render/card.js';
import { notSearchedLines } from '../../src/mcp-server/tools/render/coverage.js';
import { erratumLines } from '../../src/mcp-server/tools/render/errata.js';
import {
  blocks,
  currentSections,
  list,
  more,
  pathPart,
  sectionLine,
  sectionMisses,
} from '../../src/mcp-server/tools/render/lines.js';
import { quotedBlock } from '../../src/mcp-server/tools/render/quote.js';
import { readBack } from '../mcp-server/tools/read-back.js';

/** Words and all that Markdown and HTML give a meaning to. */
const PIECES = [
  ...['a', 'word', 'Zürich', 'e\u0301', '9', '§', '–', '“', '\u00a0', ' ', '  ', '\t'],
  ...[
    '`',
    '``',
    '```',
    '~~~',
    '*',
    '**',
    '_',
    '__',
    '~~',
    '#',
    '## ',
    '- ',
    '+ ',
    '1. ',
    '> ',
    '|',
    '---',
    '===',
  ],
  ...[
    '[',
    ']',
    '(',
    ')',
    '![',
    ']: http://x.test',
    '<',
    '>',
    '<b>',
    '</b>',
    '<!--',
    '-->',
    '<script>',
  ],
  ...[
    '&',
    '&amp;',
    '&#42;',
    '\\',
    '\\\\',
    '"',
    "'",
    ':',
    '/',
    'http://x.test/a',
    '<https://x.test>',
    'www.x.test',
    'a@x.test',
  ],
];

/** A value on one line, such as a title or a heading. */
const words = fc
  .array(fc.constantFrom(...PIECES), { minLength: 1, maxLength: 8 })
  .map((pieces) => pieces.join(''));
/** A text of several lines, blank ones among them. */
const text = fc
  .array(fc.constantFrom(...PIECES, '\n', '\n\n', '\n    '), { minLength: 1, maxLength: 16 })
  .map((pieces) => pieces.join(''));
const url = fc
  .constantFrom('', '#a', '#a(b)', '?q=[1]&r=<2>', '/a b', '/`c`')
  .map((end) => `https://x.test/p${end}`);
const href = (address: string) => new URL(address).href;

const RUNS = { numRuns: 300 };

describe('content[]', () => {
  it('reads back as the card of a document', async () => {
    const facts = fc.record({
      id: words,
      title: words,
      attribution: words,
      licence: words,
      note: text,
      status: words,
      statusText: text,
      url,
    });
    await fc.assert(
      fc.property(facts, facts, (a, b) => {
        const markdown = card({
          id: a.id,
          title: a.title,
          body: 'ietf',
          version: b.status,
          url: a.url,
          text: 'live',
          currency: {
            status: a.status,
            is_draft: true,
            superseded_by: [
              { document: b.id, title: b.title, url: b.url, status: b.status, via: [a.id, b.id] },
            ],
            updated_by: [],
            newer_in_series: [
              { title: b.title, url: b.url, version: a.status, is_draft: true, in_force: true },
            ],
            checked_at: '2026-12-24T12:00:00.000Z',
          },
          publisher_note: a.note,
          attribution: a.attribution,
          licence: a.licence,
          licence_url: b.url,
          status_text: a.statusText,
        });
        const { parts } = readBack(markdown);
        expect(parts).toEqual([
          {
            head: `document ‹${a.id}›: [${a.title}](${href(a.url)})`,
            items: [
              `status: ${a.status} · is_current: unknown · is_draft: true · checked_at: 2026-12-24T12:00:00.000Z`,
              `superseded_by: ‹${b.id}› [${b.title}](${href(b.url)}) · status: ${b.status} · via: ‹${a.id}›, ‹${b.id}›`,
              `newer_in_series: [${b.title}](${href(b.url)}) · version: ${a.status} · is_draft: true · in_force: true`,
              `body: ietf · version: ${b.status} · text: live`,
              `attribution: ${a.attribution}`,
              `licence: [${a.licence}](${href(b.url)})`,
              `status_text: ${a.statusText}`,
            ],
            fences: [{ label: "publisher_note: the publisher's own warning", text: a.note }],
          },
        ]);
      }),
      RUNS,
    );
  });

  it('reads back as sections, with their blocks, their paths, and what is near them', async () => {
    await fc.assert(
      fc.property(words, words, words, text, text, url, (id, heading, term, one, two, address) => {
        const row = { document: id, section: term, heading, url: address };
        const markdown = blocks(
          sectionLine(row),
          list([
            pathPart([heading, term]),
            ...currentSections([{ ...row, matched_by: 'heading' }]),
            ...sectionMisses([
              { section: id, reason: 'not_read', nearest: [{ section: term, heading }] },
            ]),
          ]),
          quotedBlock({
            kind: 'list_item',
            text: one,
            anchor: id,
            page: 3,
            marker: '4.',
            label: 'counter-example',
            depth: 2,
            terms: [term, id],
            defines: [{ term, id }, { term: id }],
            requirements: [{ id: term, text: two }],
            informative: true,
            algorithm: true,
            header_rows: 0,
            language: term,
          }),
          more(id),
        );
        const place = `‹${id}› § ‹${term}›: [${heading}](${href(address)})`;
        expect(readBack(markdown).parts).toEqual([
          {
            head: place,
            items: [
              `path: ${heading} › ${term}`,
              `current_sections: ${place} · matched_by: heading`,
              `not_found: ‹${id}› · reason: not_read`,
              `nearest to ‹${id}›: § ‹${term}›: ${heading}`,
            ],
            fences: [
              {
                label: `list_item · counter-example: this is invalid · informative: not normative · marker: ‹4.› · anchor: ‹${id}› · page: 3 · depth: 2 · algorithm step · header_rows: 0 · language: ${term} · terms: ‹${term}›, ‹${id}› · defines: ‹${term}› at ‹${id}›, ‹${id}›`,
                text: one,
              },
              { label: `requirement ‹${term}› · part of the text above`, text: two },
            ],
          },
          {
            head: `next_cursor: ‹${id}› · There is more: pass this as cursor, with the same other arguments.`,
            items: [],
            fences: [],
          },
        ]);
      }),
      RUNS,
    );
  });

  it('reads back as errata and as what was not searched', async () => {
    await fc.assert(
      fc.property(words, words, text, text, text, url, (id, title, one, two, three, address) => {
        const markdown = blocks(
          list(
            notSearchedLines([
              {
                reference: title,
                reason: 'ambiguous',
                guidance: one,
                candidates: [{ id, title, status: id, url: address }],
                url: address,
              },
            ]),
          ),
          erratumLines({
            id,
            status: 'held',
            type: title,
            section_text: one,
            original: one,
            corrected: two,
            notes: three,
            url: address,
          }),
        );
        const link = (label: string) => `[${label}](${href(address)})`;
        const { parts } = readBack(markdown);
        expect(parts.flatMap(({ items }) => items)).toEqual([
          `not_searched: ‹${title}› · reason: ambiguous · ${one} · ${link(href(address))}`,
          `candidate: ‹${id}› ${link(title)} · status: ${id}`,
        ]);
        expect(parts.at(-1)?.head).toBe(
          `${link(`erratum ${id}`)} · status: held · type: ${title} · section_text: ${one}`,
        );
        expect(parts.at(-1)?.fences).toEqual([
          { label: 'original · erratum status: held', text: one },
          { label: 'corrected · erratum status: held', text: two },
          { label: 'notes · erratum status: held', text: three },
        ]);
      }),
      RUNS,
    );
  });
});
