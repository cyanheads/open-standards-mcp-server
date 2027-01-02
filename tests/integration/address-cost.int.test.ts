/**
 * @fileoverview What it costs to look up many addresses in a large document: its text is taken out of the store once, and the work grows with the size of the document and the number of addresses, not with a power of either.
 * @module tests/integration/address-cost.int.test
 */

import '../mcp-server/tools/tool-env.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { REFERENCE_PATTERNS } from '../../src/domain/reference/patterns.js';
import { canonicalUrl, readUrl, urlGuesses } from '../../src/domain/reference/urls.js';
import { checkCitations } from '../../src/services/library/citation-check.js';
import { openOneDocument } from '../../src/services/library/one-document.js';
import { getServices } from '../../src/services/services.js';
import {
  listed,
  section,
  startTools,
  stock,
  stopTools,
  textOf,
} from '../mcp-server/tools/tool-world.js';

/** RFC 1250 has 1250 sections, and so on. ECMA-262, the largest document of all, has about 2,900. */
const SIZES = [1250, 2500, 5000];
const count = (length: number) => Array.from({ length }, (_, i) => i + 1);

const scope = () => ({
  signal: new AbortController().signal,
  deadlineAt: Date.now() + 45_000,
  priority: 'call' as const,
});

beforeAll(async () => {
  await startTools(
    {
      'ietf-rfc': {
        bodies: ['ietf'],
        entries: SIZES.map((size) => listed('ietf', `RFC${size}`, `Of ${size} sections`)),
        texts: Object.fromEntries(
          SIZES.map((size) => [
            `RFC${size}`,
            textOf(
              `RFC${size}`,
              count(size).map((n) =>
                section(String(n), `The ${n}th rule of clients`, [`Words of ${n}.`]),
              ),
            ),
          ]),
        ),
      },
    },
    { isShared: true },
  );
  await stock(...SIZES.map((size) => `RFC${size}`));
}, 60_000);

afterAll(stopTools);

/** The least CPU time of several runs, in milliseconds. A run on a busy machine takes more, and never less. */
async function costOf(run: () => Promise<void>): Promise<number> {
  let least = Number.POSITIVE_INFINITY;
  for (const _ of count(6)) {
    const before = process.cpuUsage();
    await run();
    const { system, user } = process.cpuUsage(before);
    least = Math.min(least, (system + user) / 1000);
  }
  return least;
}

/** Four times the size costs four times as much, and sixteen times as much when it grows with the square. */
const expectLinear = ([small = 0, , large = 0]: readonly number[]) => {
  expect(small).toBeGreaterThan(0);
  expect(large / small).toBeLessThan(9);
};

/** Each hundredth is a number, the others by turns a heading, one in other letters, and one that isn't there, for which every heading is compared. */
const addressesIn = (size: number, wanted: number) =>
  count(wanted).map((i) => {
    const n = Math.floor((i * size) / wanted);
    return [
      `The ${n}th rule of clients`,
      `the ${n}TH RULE of clients`,
      String(n),
      `The rule ${n} of no clients`,
    ][i % 4] as string;
  });

describe('100 citations of one document', () => {
  const check = async (size: number, wanted = 100) => {
    const references = addressesIn(size, wanted).map((address) => `RFC ${size} §${address}`);
    const { results } = await checkCitations(references, { texts: 0 }, getServices(), scope());
    const outcomes = results.map(({ outcome }) => outcome);
    expect(outcomes.filter((outcome) => outcome === 'found')).toHaveLength((wanted * 3) / 4);
    expect(outcomes.filter((outcome) => outcome === 'section_not_found')).toHaveLength(wanted / 4);
  };

  it('take its text out of the store once', async () => {
    const load = vi.spyOn(getServices().documents, 'load');
    await check(5000);
    expect(load).toHaveBeenCalledTimes(1);
    load.mockRestore();
  });

  it('cost in proportion to its size', async () => {
    const costs: number[] = [];
    for (const size of SIZES) costs.push(await costOf(() => check(size)));
    expectLinear(costs);
  });

  it('cost in proportion to their number', async () => {
    const costs: number[] = [];
    for (const wanted of [100, 200, 400]) costs.push(await costOf(() => check(2500, wanted)));
    expectLinear(costs);
  });
});

describe('addresses of one call', () => {
  it('cost in proportion to the size of the document, headings among 5,000 included', async () => {
    const open = async (size: number) => {
      const sections = addressesIn(size, 200);
      const outcome = await openOneDocument(
        { reference: `RFC ${size}`, sections },
        getServices(),
        scope(),
      );
      if (outcome.state !== 'open') throw new Error(`RFC ${size} is ${outcome.state}.`);
      expect(outcome.lookups).toHaveLength(200);
      expect(outcome.lookups.filter(({ places }) => places.length === 1)).toHaveLength(150);
    };
    const costs: number[] = [];
    for (const size of SIZES) costs.push(await costOf(() => open(size)));
    expectLinear(costs);
  });
});

/** Thread CPU time of one call, in microseconds, looping until the batch reaches 1 ms of CPU time. */
function threadCpuUs(job: () => unknown): number {
  let calls = 1;
  for (;;) {
    const before = process.threadCpuUsage();
    for (let i = 0; i < calls; i++) job();
    const { system, user } = process.threadCpuUsage(before);
    const total = system + user;
    if (total >= 1000 || calls >= 100_000) return total / calls;
    calls *= total === 0 ? 10 : Math.max(2, Math.ceil(1500 / total));
  }
}

describe('NIST regex and legacy CSRC URL scaling', () => {
  const nistPatterns = REFERENCE_PATTERNS.filter(
    ({ body, form }) =>
      body === 'nist' && (form.startsWith('Special Publication') || form === 'FIPS by number'),
  ).map(({ pattern }) => pattern);
  const sizes = [5_000, 10_000, 20_000, 40_000, 80_000, 160_000, 320_000] as const;

  const shapes: readonly [string, (size: number) => string][] = [
    ['section line-break', (n) => `${'§1 x'.repeat(Math.ceil(n / 4)).slice(0, n)}\ny`],
    ['crlf whitespace', (n) => '  \r\n'.repeat(Math.ceil(n / 4)).slice(0, n)],
    ['SP repeated e/digits', (n) => `NIST SP 800-21${'e2'.repeat(Math.ceil(n / 2)).slice(0, n)}x`],
    [
      'SP repeated addendum/rev',
      (n) =>
        `SP 800-38A ${'rev-5 addendum second-edition '.repeat(Math.ceil(n / 30)).slice(0, n)}x`,
    ],
    [
      'FIPS repeated digits/stages',
      (n) => `NIST FIPS 186-5 ${'ipd 2pd '.repeat(Math.ceil(n / 8)).slice(0, n)}x`,
    ],
  ];

  it.each(shapes)(
    'stays sub-quadratic across 5k..320k for %s on modified NIST regexes',
    (_, make) => {
      expect(nistPatterns).toHaveLength(2);
      const costs = sizes.map((size) => {
        const sample = make(size);
        return threadCpuUs(() => {
          for (const pattern of nistPatterns) pattern.exec(sample);
        });
      });
      const first = costs[0] ?? 0;
      const last = costs.at(-1) ?? 0;
      expect(last / Math.max(first, 0.01)).toBeLessThan(256);
    },
  );

  it('stays sub-quadratic across 5k..320k for legacy CSRC URL parsing and candidate guesses', () => {
    const makeUrl = (size: number) => {
      const slug = 'rev-5-part-1-vol-2-addendum-second-edition-';
      const body = slug.repeat(Math.ceil(size / slug.length)).slice(0, size);
      return `https://csrc.nist.gov/publications/detail/sp/800-53/${body}/draft/extra`;
    };
    const costs = sizes.map((size) => {
      const url = makeUrl(size);
      const canonical = canonicalUrl(url) ?? '';
      return threadCpuUs(() => {
        readUrl(url);
        urlGuesses({ kind: 'url', url: canonical });
      });
    });
    const first = costs[0] ?? 0;
    const last = costs.at(-1) ?? 0;
    expect(last / Math.max(first, 0.01)).toBeLessThan(256);
  });
});
