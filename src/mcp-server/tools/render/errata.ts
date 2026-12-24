/**
 * @fileoverview Errata in `content[]`.
 * @module src/mcp-server/tools/render/errata
 */

import type { z } from '@cyanheads/mcp-ts-core';
import type { errataCountsSchema, WireErratum } from '../wire/errata.js';
import { blocks, fact, line, link } from './lines.js';
import { quoteIfAny } from './quote.js';

/** One erratum. Its texts are a reporter's, so each says what became of the report. */
export function erratumLines(erratum: WireErratum): string {
  const { corrected, id, notes, original, section_text, status, type, url } = erratum;
  return blocks(
    line(
      link(`erratum ${id}`, url),
      fact('status', status),
      fact('type', type),
      fact('section_text', section_text),
    ),
    quoteIfAny(`original · erratum status: ${status}`, original),
    quoteIfAny(`corrected · erratum status: ${status}`, corrected),
    quoteIfAny(`notes · erratum status: ${status}`, notes),
  );
}

/** How many errata there are of each status, `name` being the field they are in. */
export const errataCountLine = (name: string, counts: z.infer<typeof errataCountsSchema>): string =>
  `${name}: ${Object.entries(counts)
    .map(([status, count]) => `${count} ${status}`)
    .join(', ')}`;
