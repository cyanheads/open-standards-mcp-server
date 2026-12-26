/**
 * @fileoverview A publisher's words in `content[]`: in a fence, exactly, under a line in which the server says what they are.
 * @module src/mcp-server/tools/render/quote
 */

import { markdown } from '@cyanheads/mcp-ts-core/utils';
import type { WireBlock } from '../wire/section-ref.js';
import { blocks, code, codes, fact, field, line, type Part } from './lines.js';

/** `text` as it is, under `label`: Markdown in the server's words. A parser gives the text back with one line feed after it. */
export const quote = (label: string, text: string): string =>
  `${label}\n${markdown().codeBlock(text).build()}`;

/** `quote()` for a text that may be absent. */
export const quoteIfAny = (label: string, text: string | undefined): Part =>
  text !== undefined && quote(label, text);

/** A block, or as much of one as a row has. */
type BlockFacts = Pick<WireBlock, 'kind'> & {
  [K in Exclude<keyof WireBlock, 'kind' | 'text' | 'requirements'>]?: WireBlock[K] | undefined;
};

const LABELS: Readonly<Record<NonNullable<WireBlock['label']>, string>> = {
  example: 'example',
  'counter-example': 'counter-example: this is invalid',
  issue: 'issue: an open question of the authors',
  warning: 'warning',
};

function mergedCellText({
  column,
  columns,
  row,
  rows,
}: NonNullable<WireBlock['merged_cells']>[number]): string {
  const span = [
    rows > 1 ? `${rows} rows` : undefined,
    columns > 1 ? `${columns} columns` : undefined,
  ]
    .filter(Boolean)
    .join(' and ');
  return `row ${row} column ${column} covers ${span}`;
}

/** What the text of a block is, for the line above it. */
export const blockLabel = (block: BlockFacts): string => {
  const head = line(
    block.kind,
    block.label && LABELS[block.label],
    block.informative && 'informative: not normative',
    field('marker', block.marker && code(block.marker)),
    field('anchor', block.anchor && code(block.anchor)),
    fact('page', block.page),
    fact('depth', block.depth),
    block.algorithm && 'algorithm step',
    fact('header_rows', block.header_rows),
    fact('language', block.language),
    codes('terms', block.terms),
    field('defines', (block.defines ?? []).map(definedTerm).join(', ')),
  );
  const merged = (block.merged_cells ?? []).map(mergedCellText);
  return merged.length === 0 ? head : `${head}\nmerged_cells: ${merged.join('; ')}`;
};

const definedTerm = ({ id, term }: NonNullable<WireBlock['defines']>[number]) =>
  id === undefined ? code(term) : `${code(term)} at ${code(id)}`;

/** A whole block, and the requirements its publisher numbered in it. */
export const quotedBlock = (block: WireBlock): string =>
  blocks(
    quote(blockLabel(block), block.text),
    ...(block.requirements ?? []).map(({ id, text }) =>
      text === undefined
        ? line(`requirement ${code(id)}`, 'the whole text above')
        : quote(line(`requirement ${code(id)}`, 'part of the text above'), text),
    ),
  );
