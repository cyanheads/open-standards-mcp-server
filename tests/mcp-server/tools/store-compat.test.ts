/**
 * @fileoverview Cross-version forward compatibility and unreadable-row recovery across the MCP tool surface, verifying both structuredContent and content[].
 * @module tests/mcp-server/tools/store-compat
 */

import './tool-env.js';

import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, onTestFinished } from 'vitest';
import { standardsCompareVersions } from '../../../src/mcp-server/tools/definitions/standards-compare-versions.tool.js';
import { standardsFindDefinitions } from '../../../src/mcp-server/tools/definitions/standards-find-definitions.tool.js';
import { standardsGetDocuments } from '../../../src/mcp-server/tools/definitions/standards-get-documents.tool.js';
import { standardsGetSections } from '../../../src/mcp-server/tools/definitions/standards-get-sections.tool.js';
import { standardsListRequirements } from '../../../src/mcp-server/tools/definitions/standards-list-requirements.tool.js';
import { standardsSearchSections } from '../../../src/mcp-server/tools/definitions/standards-search-sections.tool.js';
import { DATABASE_FILE_NAME } from '../../../src/services/store/schema.js';
import { watchLog } from '../../services/index/fill-world.js';
import { call, refusal } from './read-back.js';
import { FOLDER } from './tool-env.js';
import {
  type FakeLists,
  listed,
  section,
  silence,
  startTools,
  stock,
  textOf,
} from './tool-world.js';

function otelLists(options: { offline?: () => boolean } = {}): FakeLists {
  const glossary = listed('opentelemetry', 'OTEL-GLOSSARY', 'OpenTelemetry Glossary', {
    status: 'Stable',
    version: '1.64.0',
    published: '2026-12-01',
  });
  const old = listed('opentelemetry', 'OTEL-OLD', 'Old OTel', {
    status: 'Deprecated',
    version: '1.0.0',
    published: '2025-01-01',
    supersededBy: ['OTEL-GLOSSARY'],
  });
  const docFor = (id: string, version: string, phrase: string) =>
    textOf(
      id,
      [
        section(
          '1',
          'Terms',
          [
            {
              kind: 'definition',
              text: `Span\nA span MUST represent a ${phrase}.`,
              terms: ['Span'],
              defines: [{ term: 'Span', id: 'span' }],
              anchor: 'span',
            },
          ],
          { terminology: true },
        ),
        section('N', 'Licence', ['Apache 2.0 notice.'], { role: 'boilerplate' }),
      ],
      {
        version,
        status: id === 'OTEL-GLOSSARY' ? 'Stable' : 'Deprecated',
        convention: {
          caseRule: 'upper',
          quote: 'MUST means required.',
          url: 'https://opentelemetry.test/conventions',
          words: ['MUST'],
        },
        licence: { name: 'Apache-2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' },
      },
    );

  return {
    opentelemetry: {
      bodies: ['opentelemetry'],
      entries: [glossary, old],
      errata: {
        list: [
          {
            id: 'E1',
            entryId: 'OTEL-GLOSSARY',
            sections: ['1'],
            status: 'verified',
            url: 'https://opentelemetry.test/errata/E1',
          },
        ],
      },
      texts: {
        'OTEL-GLOSSARY': ({ have }) => {
          if (options.offline?.()) throw silence('raw.githubusercontent.com');
          if (have) return { state: 'unchanged' };
          return docFor('OTEL-GLOSSARY', '1.64.0', 'single operation');
        },
        'OTEL-OLD': ({ have }) => {
          if (options.offline?.()) throw silence('raw.githubusercontent.com');
          if (have) return { state: 'unchanged' };
          return docFor('OTEL-OLD', '1.0.0', 'legacy operation');
        },
      },
    },
  };
}

function openRawDb(): DatabaseSync {
  const raw = new DatabaseSync(join(FOLDER, DATABASE_FILE_NAME));
  onTestFinished(() => raw.close());
  return raw;
}

describe('cross-version unknown JSON fields across all tools', () => {
  it('reads stored rows with extra future keys across every tool without refetching', async () => {
    const world = await startTools(otelLists());
    await stock('OTEL-GLOSSARY', 'OTEL-OLD');
    const raw = openRawDb();

    const docRow = raw.prepare('SELECT json FROM documents WHERE rowid = 1').get();
    const docObj = JSON.parse(String(docRow?.json)) as Record<string, unknown>;
    docObj.future_field = 123;
    (docObj.convention as Record<string, unknown>).future_conv = true;
    (docObj.licence as Record<string, unknown>).future_licence = 'v2';
    raw.prepare('UPDATE documents SET json = ? WHERE rowid = 1').run(JSON.stringify(docObj));

    const secRow = raw
      .prepare("SELECT rowid, json FROM sections WHERE document = 1 AND id = '1'")
      .get();
    const secObj = JSON.parse(String(secRow?.json)) as {
      blocks: [string, number, Record<string, unknown>?][];
      [k: string]: unknown;
    };
    secObj.future_sec = 'x';
    const firstBlock = secObj.blocks[0];
    if (firstBlock) {
      secObj.blocks[0] = [firstBlock[0], firstBlock[1], { ...firstBlock[2], future_blk: 1 }];
    }
    raw
      .prepare('UPDATE sections SET json = ? WHERE rowid = ?')
      .run(JSON.stringify(secObj), Number(secRow?.rowid));

    const entryRow = raw.prepare("SELECT json FROM entries WHERE id = 'OTEL-GLOSSARY'").get();
    const entryObj = {
      ...(JSON.parse(String(entryRow?.json)) as Record<string, unknown>),
      future_entry: true,
    };
    raw
      .prepare("UPDATE entries SET json = ? WHERE id = 'OTEL-GLOSSARY'")
      .run(JSON.stringify(entryObj));

    world.asked.length = 0;

    const sections = await call(standardsGetSections, { document: 'OTEL-GLOSSARY' });
    expect(sections.s.sections[0]?.blocks[0]?.text).toContain('single operation');
    expect(sections.text).toContain('single operation');

    const card = await call(standardsGetDocuments, {
      references: ['OTEL-GLOSSARY'],
      include: ['outline', 'errata'],
    });
    expect(card.s.documents[0]?.id).toBe('OTEL-GLOSSARY');
    expect(card.s.documents[0]?.outline).toHaveLength(2);
    expect(card.s.documents[0]?.errata).toHaveLength(1);

    const bySection = await call(standardsGetDocuments, { references: ['OTEL-GLOSSARY §1'] });
    expect(bySection.s.documents[0]?.id).toBe('OTEL-GLOSSARY');

    const searched = await call(standardsSearchSections, { query: 'single operation' });
    expect(searched.s.results.map(({ document }) => document)).toEqual(['OTEL-GLOSSARY']);

    const defs = await call(standardsFindDefinitions, { term: 'Span' });
    expect(defs.s.definitions.some(({ document }) => document === 'OTEL-GLOSSARY')).toBe(true);

    const reqs = await call(standardsListRequirements, { document: 'OTEL-GLOSSARY' });
    expect(reqs.s.statements.length).toBeGreaterThan(0);

    const compared = await call(standardsCompareVersions, {
      old: 'OTEL-OLD',
      new: 'OTEL-GLOSSARY',
    });
    expect(compared.s.rows.length).toBeGreaterThan(0);

    // Zero document refetches occurred (only the errata list was loaded for include: ['errata']).
    expect(world.asked.filter((what) => what.startsWith('read '))).toEqual([]);
  });
});

describe('unreadable stored rows across all tools', () => {
  type Mutator = (raw: DatabaseSync) => void;
  const cases: [string, Mutator][] = [
    [
      'incompatible partial type (B1)',
      (raw) => {
        const obj = JSON.parse(
          String(raw.prepare('SELECT json FROM documents WHERE rowid = 1').get()?.json),
        ) as Record<string, unknown>;
        obj.partial = 'yes';
        raw.prepare('UPDATE documents SET json = ? WHERE rowid = 1').run(JSON.stringify(obj));
      },
    ],
    [
      'unknown lacksChapters enum (B2)',
      (raw) => {
        const obj = JSON.parse(
          String(raw.prepare('SELECT json FROM documents WHERE rowid = 1').get()?.json),
        ) as Record<string, unknown>;
        obj.lacksChapters = 'future_why';
        raw.prepare('UPDATE documents SET json = ? WHERE rowid = 1').run(JSON.stringify(obj));
      },
    ],
    [
      'unknown section role enum (B3)',
      (raw) => {
        const row = raw
          .prepare("SELECT rowid, json FROM sections WHERE document = 1 AND id = '1'")
          .get();
        const obj = JSON.parse(String(row?.json)) as Record<string, unknown>;
        obj.role = 'future_role';
        raw
          .prepare('UPDATE sections SET json = ? WHERE rowid = ?')
          .run(JSON.stringify(obj), Number(row?.rowid));
      },
    ],
    [
      'malformed documents.json (B4)',
      (raw) => {
        raw.prepare("UPDATE documents SET json = '{bad' WHERE rowid = 1").run();
      },
    ],
    [
      'malformed sections.json (B5)',
      (raw) => {
        raw.prepare("UPDATE sections SET json = '{bad' WHERE document = 1 AND id = '1'").run();
      },
    ],
  ];

  it.each(cases)(
    'recovers cleanly across tools for %s without store_damaged or recursion',
    async (label, mutate) => {
      const world = await startTools(otelLists());
      await stock('OTEL-GLOSSARY', 'OTEL-OLD');
      const raw = openRawDb();
      watchLog();

      // Synchronous read paths degrade cleanly before any refetch repairs the row.
      mutate(raw);
      const card = await call(standardsGetDocuments, { references: ['OTEL-GLOSSARY'] });
      expect(card.s.documents[0]?.id).toBe('OTEL-GLOSSARY');

      mutate(raw);
      const searchedOld = await call(standardsSearchSections, {
        query: 'legacy operation',
        include_superseded: true,
      });
      expect(searchedOld.s.results.map(({ document }) => document)).toEqual(['OTEL-OLD']);
      expect(searchedOld.s.total).toBe(1);

      mutate(raw);
      // Searching a term in the mutated doc itself never throws store_damaged or malformed JSON.
      const searchedBad = await call(standardsSearchSections, { query: 'single operation' });
      if (label.includes('(B1)') || label.includes('(B2)') || label.includes('(B4)')) {
        // Unreadable documents.json rows are excluded from both total and results.
        expect(searchedBad.s.total).toBe(0);
        expect(searchedBad.s.results).toEqual([]);
      } else {
        expect(searchedBad.s.results).toEqual([]);
      }

      mutate(raw);
      const defs = await call(standardsFindDefinitions, { term: 'Span' });
      expect(defs.s.definitions.length).toBeGreaterThan(0);

      // Text-reading tools force unconditional refetch (have: undefined) and repair SQLite.
      mutate(raw);
      world.asked.length = 0;
      const sections = await call(standardsGetSections, { document: 'OTEL-GLOSSARY' });
      expect(sections.s.sections[0]?.blocks[0]?.text).toContain('single operation');
      expect(world.asked.filter((what) => what === 'read OTEL-GLOSSARY')).toHaveLength(1);

      mutate(raw);
      const reqs = await call(standardsListRequirements, { document: 'OTEL-GLOSSARY' });
      expect(reqs.s.statements.length).toBeGreaterThan(0);

      mutate(raw);
      const compared = await call(standardsCompareVersions, {
        old: 'OTEL-OLD',
        new: 'OTEL-GLOSSARY',
      });
      expect(compared.s.rows.length).toBeGreaterThan(0);

      mutate(raw);
      const withSection = await call(standardsGetDocuments, {
        references: ['OTEL-GLOSSARY §1'],
        include: ['outline'],
      });
      expect(withSection.s.documents[0]?.outline?.length).toBeGreaterThan(0);
    },
  );

  it('returns source_unavailable (never store_damaged) when publisher is unreachable over an unreadable row', async () => {
    let offline = false;
    await startTools(otelLists({ offline: () => offline }));
    await stock('OTEL-GLOSSARY');
    const raw = openRawDb();
    raw.prepare("UPDATE sections SET json = '{bad' WHERE document = 1 AND id = '1'").run();
    offline = true;
    watchLog();

    const error = await refusal(standardsGetSections, { document: 'OTEL-GLOSSARY' });
    expect(error.code).toBe(JsonRpcErrorCode.ServiceUnavailable);
    expect(error.reason).toBe('source_unavailable');
  });
});
