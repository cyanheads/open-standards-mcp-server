/**
 * @fileoverview Distinguish a supplemental OpenTelemetry list from the core list.
 * @module tests/services/catalog/otel-lists.test
 */
import { expect, it } from 'vitest';
import { caller, listed, openWorld, publisher, silence } from './catalog-world.js';

it('identifies which OpenTelemetry list was unread', async () => {
  const world = await openWorld([
    publisher('opentelemetry', 'opentelemetry', [
      listed('opentelemetry', 'OTEL', { title: 'Core guide' }),
    ]),
    publisher('opentelemetry-semconv', 'opentelemetry', [], {
      load: () => Promise.reject(silence()),
    }),
  ]);
  const got = await world.catalog.resolve('Core guide', caller(world.clock).scope);
  expect(got.outcome).toBe('found');
  expect(got.unread).toMatchObject([
    { what: 'list', body: 'opentelemetry', list: 'opentelemetry-semconv' },
  ]);
});
