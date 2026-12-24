/**
 * @fileoverview Writes small PDFs with tags and an outline, for what no publisher's file shows on a page or two: limits, damage, and places an outline can lead to.
 * @module tests/helpers/small-pdf
 */

/** A piece of text on a page of 612 by 792 points. */
export interface SmallText {
  /** The place of a table on its page and of a row in the table, for text in a cell. The cells of a row stand one after another, and `tag` is `TD` or `TH`. */
  cell?: readonly [table: number, row: number];
  /** The role of its element in the tag tree. Absent: it is in no tag. */
  tag?: string;
  text: string;
  x?: number;
  y: number;
}

export interface SmallEntry {
  /** The place it leads to, in the PDF's own syntax. `{2}` stands for a reference to page 2. */
  dest?: string;
  items?: readonly SmallEntry[];
  title: string;
}

export interface SmallPdf {
  /** Named places, in the PDF's own syntax. */
  names?: Readonly<Record<string, string>>;
  outline?: readonly SmallEntry[];
  /** `undefined` is a page that the file lists and doesn't have. */
  pages: readonly (readonly SmallText[] | undefined)[];
}

const hex = (text: string) =>
  `<FEFF${[...text].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('')}>`;
const literal = (text: string) => `(${text.replace(/[\\()]/g, '\\$&')})`;

/** The bytes of a file. Text is in Helvetica at 12 points. */
export function smallPdf({ names = {}, outline = [], pages }: SmallPdf): Uint8Array {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body);
  const [root, tree, font, structure, parents, outlines] = [1, 2, 3, 4, 5, 6];
  for (let i = 0; i < 6; i++) add('');

  const refs: string[] = [];
  const elements: string[] = [];
  const parentTree: string[] = [];
  for (const [at, texts] of pages.entries()) {
    if (texts === undefined) {
      refs.push('999999 0 R');
      continue;
    }
    const page = add('');
    refs.push(`${page} 0 R`);
    const tagged: number[] = [];
    /** The rows of the page's tables, and the tables, by their places. */
    const groups = new Map<string, { id: number; children: number[] }>();
    const inGroup = (key: string, role: string, child: number): number => {
      const group = groups.get(key) ?? { id: add(''), children: [] };
      if (!groups.has(key)) {
        groups.set(key, group);
        if (role === 'Table') elements.push(`${group.id} 0 R`);
      }
      if (!group.children.includes(child)) group.children.push(child);
      const parent =
        role === 'TR' ? inGroup(key.split(' ')[0] ?? '', 'Table', group.id) : structure;
      objects[group.id - 1] =
        `<< /Type /StructElem /S /${role} /P ${parent} 0 R /K [${group.children.map((id) => `${id} 0 R`).join(' ')}] >>`;
      return group.id;
    };
    const drawn = texts.map(({ cell, tag, text, x = 72, y }) => {
      const show = `BT /F1 12 Tf ${x} ${y} Td ${literal(text)} Tj ET`;
      if (tag === undefined) return show;
      const id = tagged.length;
      const element = add('');
      tagged.push(element);
      const parent = cell ? inGroup(cell.join(' '), 'TR', element) : structure;
      if (!cell) elements.push(`${element} 0 R`);
      objects[element - 1] =
        `<< /Type /StructElem /S /${tag} /P ${parent} 0 R /Pg ${page} 0 R /K ${id} >>`;
      return `/${tag} << /MCID ${id} >> BDC ${show} EMC`;
    });
    const stream = drawn.join('\n');
    const contents = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const marked = tagged.length > 0 ? ` /StructParents ${at}` : '';
    objects[page - 1] =
      `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 612 792] /Contents ${contents} 0 R /Resources << /Font << /F1 ${font} 0 R >> >>${marked} >>`;
    if (tagged.length > 0) parentTree.push(`${at} [${tagged.map((id) => `${id} 0 R`).join(' ')}]`);
  }

  const inPages = (place: string) =>
    place.replace(/\{(\d+)\}/g, (_, page) => refs[Number(page) - 1] ?? 'null');
  const link = (entries: readonly SmallEntry[], parent: number): string => {
    const ids = entries.map(() => add(''));
    for (const [i, { dest, items = [], title }] of entries.entries()) {
      const id = ids[i] ?? 0;
      objects[id - 1] = [
        `<< /Title ${hex(title)} /Parent ${parent} 0 R`,
        i > 0 ? `/Prev ${ids[i - 1]} 0 R` : '',
        i < ids.length - 1 ? `/Next ${ids[i + 1]} 0 R` : '',
        dest === undefined ? '' : `/Dest ${inPages(dest)}`,
        items.length > 0 ? link(items, id) : '',
        '>>',
      ].join(' ');
    }
    return `/First ${ids[0]} 0 R /Last ${ids.at(-1)} 0 R /Count ${ids.length}`;
  };

  const places = Object.entries(names).sort(([a], [b]) => (a < b ? -1 : 1));
  objects[root - 1] = [
    `<< /Type /Catalog /Pages ${tree} 0 R`,
    elements.length > 0 ? `/MarkInfo << /Marked true >> /StructTreeRoot ${structure} 0 R` : '',
    outline.length > 0 ? `/Outlines ${outlines} 0 R` : '',
    places.length > 0
      ? `/Names << /Dests << /Names [${places.map(([name, place]) => `${literal(name)} ${inPages(place)}`).join(' ')}] >> >>`
      : '',
    '>>',
  ].join(' ');
  objects[tree - 1] = `<< /Type /Pages /Kids [${refs.join(' ')}] /Count ${refs.length} >>`;
  objects[font - 1] =
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[structure - 1] =
    `<< /Type /StructTreeRoot /K [${elements.join(' ')}] /ParentTree ${parents} 0 R >>`;
  objects[parents - 1] = `<< /Nums [${parentTree.join(' ')}] >>`;
  objects[outlines - 1] =
    outline.length > 0 ? `<< /Type /Outlines ${link(outline, outlines)} >>` : 'null';

  let file = '%PDF-1.7\n';
  const offsets: number[] = [];
  for (const [i, body] of objects.entries()) {
    offsets.push(file.length);
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
  }
  const start = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) file += `${String(offset).padStart(10, '0')} 00000 n \n`;
  file += `trailer\n<< /Size ${objects.length + 1} /Root ${root} 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return new TextEncoder().encode(file);
}
