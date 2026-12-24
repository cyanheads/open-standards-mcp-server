import { describe, expect, it } from 'vitest';
import type { ParsedDocument, ParsedSection } from '../../src/domain/model.js';
import { settleReferences } from '../../src/domain/reference-sections.js';

/** A section of one paragraph, headed so that its reader took it for a list of references. */
const section = (
  id: string,
  text: string,
  more: Partial<ParsedSection> = { role: 'references' },
): ParsedSection => ({
  blocks: [{ kind: 'paragraph', text }],
  heading: `Heading of ${id}`,
  id,
  informative: false,
  level: 1,
  role: 'body',
  url: `https://text.test/#${id}`,
  ...more,
});
const roles = (...sections: ParsedSection[]) => {
  const document: ParsedDocument = {
    entryId: 'X',
    isLatest: true,
    partial: false,
    sections,
    stamp: { readAt: '2026-12-24T00:00:00.000Z' },
    version: '1',
  };
  return settleReferences(document).sections.map(({ id, role }) => [id, role]);
};
const under = (parent: string) => ({ parent, role: 'references' as const });

describe('settleReferences', () => {
  it('keeps a bibliography, whatever its titles say in lowercase', () => {
    const list = section('8', '[RFC2119] Key words for use in RFCs. A reader must see [1].');
    expect(roles(list)).toEqual([['8', 'references']]);
  });

  it('takes a section that states a rule for text', () => {
    const rule = 'Signatures MUST contain a single <ds:Reference>.';
    expect(roles(section('5.4.2', rule), section('9', '[1] A title.'))).toEqual([
      ['5.4.2', 'body'],
      ['9', 'references'],
    ]);
  });

  it('takes the whole of it, up to the heading that gave the role', () => {
    expect(
      roles(
        section('2', 'About types.', { role: 'body' }),
        section('2.5', 'External references point elsewhere.', under('2')),
        section('2.5.1', 'The source name is a string.', under('2.5')),
        section('2.5.2', 'A list of fields.', under('2.5')),
        section('2.5.2.1', 'It MUST be present.', under('2.5.2')),
        section('2.5.3', 'Thanks.', { parent: '2.5', role: 'acknowledgements' }),
        section('3', '[1] A title.', under('2')),
      ),
    ).toEqual([
      ['2', 'body'],
      ['2.5', 'body'],
      ['2.5.1', 'body'],
      ['2.5.2', 'body'],
      ['2.5.2.1', 'body'],
      ['2.5.3', 'acknowledgements'],
      ['3', 'references'],
    ]);
  });
});
