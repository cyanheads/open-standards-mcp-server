/**
 * @fileoverview A requirement statement as the tools return it.
 * @module tests/mcp-server/tools/wire/statement
 */

import { z } from '@cyanheads/mcp-ts-core';
import { expect, it } from 'vitest';
import type { Statement } from '../../../../src/domain/model.js';
import { statementShape, wireStatement } from '../../../../src/mcp-server/tools/wire/statement.js';

const schema = z.strictObject(statementShape);

it('has every field of a statement under its own name, and nothing that only the server uses', () => {
  const row = wireStatement({
    anchor: '_Toc3901023',
    basis: 'numbered',
    context: ['The Server:', 'After a Network Connection is established:'],
    keywords: ['MUST', 'MAY'],
    page: 24,
    requirementId: 'MQTT-3.1.0-1',
    sectionId: '3.1',
    strength: 'must',
    text: 'the first packet MUST be a CONNECT packet',
  });
  expect(row).toEqual({
    text: 'the first packet MUST be a CONNECT packet',
    context: ['The Server:', 'After a Network Connection is established:'],
    strength: 'must',
    keywords: ['MUST', 'MAY'],
    requirement_id: 'MQTT-3.1.0-1',
    page: 24,
  });
  expect(schema.parse(row)).toEqual(row);
});

it('keeps empty lists, and leaves out the number and the page that it does not have', () => {
  const control: Statement = {
    basis: 'control',
    context: [],
    keywords: [],
    sectionId: 'ac-2',
    strength: 'must',
    text: 'Define and document the types of accounts allowed.',
  };
  const row = wireStatement(control);
  expect(Object.entries(row)).toEqual([
    ['text', 'Define and document the types of accounts allowed.'],
    ['context', []],
    ['strength', 'must'],
    ['keywords', []],
  ]);
  expect(schema.parse(row)).toEqual(row);
});
