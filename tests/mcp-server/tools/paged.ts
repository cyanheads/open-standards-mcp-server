/**
 * @fileoverview A made-up document that its publisher keeps as several pages, for tests of what happens while some of them are missing.
 * @module tests/mcp-server/tools/paged
 */

import type { ParsedDocument, ParsedSection } from '../../../src/domain/model.js';
import type { ReadRequest, SourceIo } from '../../../src/services/sources/source-adapter.js';
import { type BlockLike, listed, section, textOf } from './tool-world.js';

/** The first section of a page, or one further down it at `{page}#{anchor}`. */
export const onPage = (
  id: string,
  heading: string,
  blocks: readonly BlockLike[],
  more: Partial<ParsedSection> = {},
): ParsedSection => {
  const [page = '', anchor] = id.split('#');
  const { number: _, ...plain } = section(id, heading, blocks, {
    level: anchor === undefined ? 1 : 2,
    url: `https://mcp.test/${id}`,
    ...(anchor !== undefined && { anchor, parent: page }),
    ...more,
  });
  return plain;
};

const pageOf = ({ id }: ParsedSection) => id.replace(/#.*$/, '');

/**
 * An edition of MCP with these sections, and what a read of it gives: the pages that its addresses name, and otherwise what `rest` gives, the whole when it is left out. `asked` notes each read by its pages.
 */
export function edition(
  version: string,
  sections: ParsedSection[],
  rest: (io: SourceIo) => Promise<ParsedDocument> | ParsedDocument = () => textOf('', sections),
) {
  const pages = [...new Set(sections.map(pageOf))];
  const asked: string[] = [];
  const text = ({ addresses = [] }: ReadRequest, io: SourceIo) => {
    const wanted = pages.filter((page) =>
      addresses.some(({ value }) => value.split('#')[0] === page),
    );
    asked.push(wanted.length > 0 ? wanted.join(' ') : 'everything');
    if (wanted.length === 0) return rest(io);
    const there = sections.filter((each) => wanted.includes(pageOf(each)));
    return textOf('', there, { partial: true });
  };
  const entry = listed('mcp', `MCP-${version}`, 'Model Context Protocol', {
    aliases: [`MCP ${version}`],
    pages: pages.map((id) => ({ id, path: `/${id}` })),
    published: version,
    series: 'MCP',
    status: 'Current',
    version,
  });
  return { asked, entry, text };
}
