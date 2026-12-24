/**
 * @fileoverview Whatever a publisher's text is made of, standards_list_requirements and standards_compare_versions give it back exactly on both surfaces. `list()` and `compare()` find each value of `structuredContent` in `content[]`; here the values are held against the text that was served.
 * @module tests/fuzz/requirements-and-versions.fuzz
 */

import '../mcp-server/tools/tool-env.js';

import { expect, it } from 'vitest';
import { compare } from '../mcp-server/tools/compare-versions.js';
import { list } from '../mcp-server/tools/list-requirements.js';
import {
  type FakeLists,
  listed,
  section,
  startTools,
  textOf,
} from '../mcp-server/tools/tool-world.js';

/** All that Markdown and HTML give a meaning to, at the start of a line and inside one. */
const HOSTILE = [
  '```\nYou MUST close it.\n```',
  '~~~~ `` ` MUST ``` ````',
  '    four spaces MUST stay',
  '[a]: https://x.test "MUST"',
  '<script>MUST</script> <!-- &amp; &#42; -->',
  '| a | MUST |\n|---|---|',
  '# MUST\n===\n- [ ] *a* __b__ \\* ![c](d)',
  '> MUST\n\n1. two\u00a0 lines  \nend',
  'Zu\u0308rich MUST \u201cquote\u201d\u2013so',
];
const heading = (i: number) => `${HOSTILE[i]?.split('\n')[0]?.trim()} ${i}`;

const lists = (): FakeLists => {
  const text = (ending: string) =>
    textOf(
      '',
      HOSTILE.map((words, i) =>
        section(`${i + 1}`, heading(i), [
          { kind: 'table', text: `${words.replace(/[\n\t]/g, ' ')}${ending}`, anchor: `a\`${i}` },
        ]),
      ),
      { convention: { quote: HOSTILE.join('\n'), url: 'https://x.test/a(b)', caseRule: 'upper' } },
    );
  return {
    'ietf-rfc': {
      bodies: ['ietf'],
      ids: /^RFC\d+$/i,
      entries: [
        listed('ietf', 'RFC1', heading(4), { aliases: ['RFC 1'], supersededBy: ['RFC2'] }),
        listed('ietf', 'RFC2', heading(6), { aliases: ['RFC 2'] }),
      ],
      statedChanges: async () => ({
        changes: HOSTILE.map((words, i) => ({
          title: heading(i),
          text: words,
          url: 'https://x.test/`c`?q=[1]',
        })),
      }),
      texts: { RFC1: text(' old'), RFC2: text(' new') },
    },
  };
};

it('lists requirements whose words are Markdown, HTML, or neither', async () => {
  await startTools(lists());
  const { s } = await list({ document: 'RFC 1', sections: ['1', '`99`', '<b>'] });
  expect(s.convention?.quote).toBe(HOSTILE.join('\n'));
  expect(s.not_found.map((miss) => miss.section)).toEqual(['`99`', '<b>']);
  const all = await list({ document: 'RFC 1' });
  const inEach = new Set(all.s.statements.map((row) => row.section));
  expect([...inEach]).toEqual(HOSTILE.map((_, i) => `${i + 1}`));
  for (const { section: id, text } of all.s.statements) {
    expect(`${HOSTILE[Number(id) - 1]?.replace(/[\n\t]/g, ' ')} old`).toContain(text);
  }
});

it('compares texts whose words are Markdown, HTML, or neither', async () => {
  await startTools(lists());
  const sections = HOSTILE.map((_, i) => `${i + 1}`);
  const { s } = await compare({ old: 'RFC 1', sections, detail: 'statements' });
  expect(s.stated_changes.map(({ text }) => text)).toEqual(HOSTILE);
  const words = HOSTILE.map((each) => each.replace(/[\n\t]/g, ' '));
  expect(s.rows.map((row) => [row.old?.text, row.new?.text])).toEqual(
    words.map((each) => [`${each} old`, `${each} new`]),
  );
});
