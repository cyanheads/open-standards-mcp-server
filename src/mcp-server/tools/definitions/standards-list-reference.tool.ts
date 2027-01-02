/**
 * @fileoverview Lists what the server covers and the words the other tools use: publishers, forms of citation, statuses, requirement keywords, and licences. It reads tables of its own and the store, and sends no request.
 * @module src/mcp-server/tools/definitions/standards-list-reference.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { BODIES, BODY_IDS } from '../../../domain/bodies.js';
import { KEYWORD_USAGE } from '../../../domain/keyword-usage.js';
import type { BodyId } from '../../../domain/model.js';
import { CITATION_EXAMPLES } from '../../../domain/reference/citation-examples.js';
import { STATUS_ROWS } from '../../../domain/statuses.js';
import type { IndexState } from '../../../services/index/fill-service.js';
import { getServices } from '../../../services/services.js';
import { blocks, code, fact, field, line, link, list } from '../render/lines.js';
import { quote } from '../render/quote.js';
import { bodiesInput } from '../wire/inputs.js';
import { known } from '../wire/known.js';

const TOPICS = ['bodies', 'references', 'statuses', 'keywords', 'licences'] as const;

/** A topic in any case, and in the American spelling. */
function topicFor(sent: unknown): unknown {
  if (typeof sent !== 'string') return sent;
  const word = sent.trim().toLowerCase();
  return word === 'licenses' ? 'licences' : word;
}

const INDEX_STATES = [
  'waiting',
  'filling',
  'complete',
  'paused',
  'off',
] as const satisfies readonly IndexState[];

const bodyField = z.enum(BODY_IDS).describe('The publisher, as the bodies argument takes it.');

const bodySchema = z
  .object({
    body: bodyField,
    name: z.string().describe('Its name written out.'),
    documents: z
      .number()
      .optional()
      .describe(
        'How many documents its lists name, drafts and replaced ones included. Absent until its lists have been read.',
      ),
    indexable: z
      .number()
      .optional()
      .describe(
        'How many of its documents belong in the full-text index. Absent until its lists have been read.',
      ),
    indexed: z.number().describe('How many of those have their text in the index.'),
    unreadable: z.number().describe('How many of those have no text this server can read.'),
    list_read_at: z
      .string()
      .optional()
      .describe(
        'When its list of documents was last read, ISO 8601: the oldest time when it has several lists. Absent until all have been read.',
      ),
    index_state: z
      .enum(INDEX_STATES)
      .describe(
        'How the index is coming along. waiting: there is something to read, and it has not begun or has to wait for the publisher. filling: documents are being read. complete: nothing is left to read. paused: the disk is nearly full. off: nothing is read in the background, and a call still reads what it needs.',
      ),
    url: z.string().describe('Its home page.'),
  })
  .describe('A publisher, and how much of it is indexed.');

const referenceSchema = z
  .object({
    body: bodyField,
    form: z.string().describe('What this way of writing a citation names.'),
    example: z
      .string()
      .describe(
        'A citation in this form. A tool that reads one document refuses one that names several, and gives their ids.',
      ),
    resolves_to: z
      .string()
      .describe(
        'What it names: the id of a document, a series, or a group, or an address, then the version and the place when it gives them. A series without a version means its latest published one, and a group all its documents.',
      ),
  })
  .describe('A way to write a citation.');

const statusSchema = z
  .object({
    body: bodyField,
    status: z
      .string()
      .describe(
        "The publisher's own term, as statuses in standards_search_documents takes it. A part in braces varies: put what the publisher prints there in its place, such as 01 or 2nd.",
      ),
    is_current: z
      .boolean()
      .describe(
        'Whether a document with this status counts as current by the status alone. A replacement or a later edition in force makes it false all the same.',
      ),
    is_draft: z.boolean().describe('Whether the publisher has not finished such a document.'),
    meaning: z.string().describe('What the status means, in a sentence.'),
  })
  .describe('A status that a publisher gives.');

const keywordSchema = z
  .object({
    body: bodyField,
    convention: z
      .string()
      .describe('What its documents cite for the meaning of MUST, SHALL, SHOULD, and MAY.'),
    lowercase_counts: z
      .enum(['yes', 'no', 'varies'])
      .describe(
        'Whether a lowercase must or shall states a requirement. varies: it depends on the document. In a document that declares no meaning for these words, both cases count. standards_list_requirements says in convention what a document declares.',
      ),
    note: z.string().describe('What to know when reading requirements of this publisher.'),
  })
  .describe('How a publisher states requirements.');

const licenceSchema = z
  .object({
    body: bodyField,
    licence: z.string().describe('The terms its documents are given under.'),
    url: z
      .string()
      .describe(
        'Where the terms can be read. Where each document prints its own, that of one of them.',
      ),
    notice: z.string().describe("The publisher's statement of its terms, word for word and whole."),
    notice_url: z
      .string()
      .describe(
        'The page the notice was copied from. A year or a title in it belongs to that page.',
      ),
  })
  .describe('The terms of a publisher.');

const outputSchema = z.object({
  topic: z.enum(TOPICS).describe('The topic that was asked for.'),
  bodies: z.array(bodySchema).optional().describe('For topic bodies only: the publishers.'),
  references: z
    .array(referenceSchema)
    .optional()
    .describe('For topic references only: ways to write a citation, each with an example.'),
  statuses: z
    .array(statusSchema)
    .optional()
    .describe('For topic statuses only: the statuses each publisher gives.'),
  keywords: z
    .array(keywordSchema)
    .optional()
    .describe('For topic keywords only: how each publisher states requirements.'),
  licences: z
    .array(licenceSchema)
    .optional()
    .describe('For topic licences only: the terms of each publisher.'),
});

type Output = z.infer<typeof outputSchema>;

/** What the store has of each publisher. */
function bodyRows(bodies: readonly BodyId[]): NonNullable<Output['bodies']> {
  const { catalog, documents, fill } = getServices();
  const counts = new Map(documents.coverage().map((row) => [row.body, row]));
  const listed = catalog.documentCounts();
  const lists = catalog
    .lists()
    .filter(({ deferred, gives }) => !deferred && gives.includes('entries'));
  return bodies.map((body) => {
    const { fullName, url } = BODIES[body];
    const { documents: indexable = 0, indexed = 0, unreadable = 0 } = counts.get(body) ?? {};
    const own = lists.filter((each) => each.bodies.includes(body));
    const times = own.flatMap(({ readAt }) => readAt ?? []);
    const isListed = times.length === own.length;
    return known({
      body,
      name: fullName,
      documents: isListed ? (listed.get(body) ?? 0) : undefined,
      indexable: isListed ? indexable : undefined,
      indexed,
      unreadable,
      list_read_at: isListed ? times.sort()[0] : undefined,
      index_state: fill.state(body),
      url,
    });
  });
}

function rowsOf(topic: Output['topic'], bodies: readonly BodyId[]): Omit<Output, 'topic'> {
  const isAsked = ({ body }: { body: BodyId }) => bodies.includes(body);
  switch (topic) {
    case 'bodies':
      return { bodies: bodyRows(bodies) };
    case 'references':
      return {
        references: CITATION_EXAMPLES.filter(isAsked).map(
          ({ body, example, form, resolvesTo }) => ({
            body,
            form,
            example,
            resolves_to: resolvesTo,
          }),
        ),
      };
    case 'statuses':
      return {
        statuses: STATUS_ROWS.filter(isAsked).map(
          ({ body, isCurrent, isDraft, meaning, status }) => ({
            body,
            status,
            is_current: isCurrent,
            is_draft: isDraft,
            meaning,
          }),
        ),
      };
    case 'keywords':
      return {
        keywords: bodies.map((body) => {
          const { convention, lowercaseCounts, note } = KEYWORD_USAGE[body];
          return { body, convention, lowercase_counts: lowercaseCounts, note };
        }),
      };
    case 'licences':
      return {
        licences: bodies.map((body) => {
          const { licence, licenceUrl, notice, noticeUrl } = BODIES[body];
          return { body, licence, url: licenceUrl, notice, notice_url: noticeUrl };
        }),
      };
    default:
      return topic satisfies never;
  }
}

export const standardsListReference = tool('standards_list_reference', {
  title: 'List what is covered',
  description:
    "Look up what this server covers and how to address it. Topics: bodies (publishers, document counts, index state, dates), references (accepted ways to write a citation), statuses (each publisher's terms and whether they count as current), keywords (what MUST, SHALL, and lowercase forms mean per publisher), licences (terms and full notice text).",
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  input: z.object({
    topic: z.preprocess(topicFor, z.enum(TOPICS)).describe('What to list.'),
    bodies: bodiesInput('Only these publishers. All of them unless given.'),
  }),
  output: outputSchema,

  handler({ bodies = BODY_IDS, topic }) {
    return { topic, ...rowsOf(topic, bodies) };
  },

  format: ({
    bodies = [],
    keywords = [],
    licences = [],
    references = [],
    statuses = [],
    topic,
  }) => [
    {
      type: 'text',
      text: blocks(
        fact('topic', topic),
        list([
          ...bodies.map((row) =>
            line(
              `${code(row.body)} ${link(row.name, row.url)}`,
              fact('documents', row.documents),
              fact('indexable', row.indexable),
              fact('indexed', row.indexed),
              fact('unreadable', row.unreadable),
              fact('list_read_at', row.list_read_at),
              fact('index_state', row.index_state),
            ),
          ),
          ...references.map((row) =>
            line(
              code(row.body),
              fact('form', row.form),
              field('example', code(row.example)),
              fact('resolves_to', row.resolves_to),
            ),
          ),
          ...statuses.map((row) =>
            line(
              code(row.body),
              field('status', code(row.status)),
              fact('is_current', row.is_current),
              fact('is_draft', row.is_draft),
              fact('meaning', row.meaning),
            ),
          ),
          ...keywords.map((row) =>
            line(
              code(row.body),
              fact('convention', row.convention),
              fact('lowercase_counts', row.lowercase_counts),
              fact('note', row.note),
            ),
          ),
        ]),
        ...licences.map((row) =>
          quote(
            line(
              code(row.body),
              field('licence', link(row.licence, row.url)),
              field('notice_url', link('', row.notice_url)),
            ),
            row.notice,
          ),
        ),
      ),
    },
  ],
});
