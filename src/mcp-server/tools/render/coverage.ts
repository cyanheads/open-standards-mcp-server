/**
 * @fileoverview What a search went through, in `content[]`.
 * @module src/mcp-server/tools/render/coverage
 */

import type { z } from '@cyanheads/mcp-ts-core';
import type { coverageSchema, notSearchedSchema } from '../wire/coverage.js';
import { candidateLines } from './card.js';
import { code, fact, line, link, type Part, plain } from './lines.js';

/** One item for each publisher. */
export const coverageLines = (rows: readonly z.infer<typeof coverageSchema>[] = []): Part[] =>
  rows.map((row) =>
    line(
      fact('coverage', row.body),
      fact('documents', row.documents ?? 'unknown'),
      fact('indexed', row.indexed),
      fact('read_now', row.read_now),
      fact('unreadable', row.unreadable),
      fact('complete', row.complete),
    ),
  );

/** One item for each document that was left out, followed by those its reference may mean. */
export const notSearchedLines = (rows: readonly z.infer<typeof notSearchedSchema>[] = []): Part[] =>
  rows.flatMap(({ candidates, guidance, reason, reference, url }) => [
    line(
      `not_searched: ${code(reference)}`,
      fact('reason', reason),
      plain(guidance),
      url !== undefined && link('', url),
    ),
    ...candidateLines(candidates),
  ]);
