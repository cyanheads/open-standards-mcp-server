/**
 * @fileoverview Reads the control catalogs and baselines that NIST publishes as OSCAL data, and prints each control as its publication does.
 * @module src/services/sources/nist/oscal
 */

import { z } from '@cyanheads/mcp-ts-core';
import type { Block, ParsedSection, SourceStamp } from '../../../domain/model.js';
import { broken } from '../shared/broken.js';
import { oneLine } from '../shared/one-line.js';
import type { SourceIo } from '../source-adapter.js';

const DATA = 'https://raw.githubusercontent.com/usnistgov/oscal-content/main/nist.gov';

/** A publication whose controls NIST keeps as data. */
export interface ControlSource {
  /** The profiles that select controls, each with the address of its list. */
  baselines: readonly { profile: string; url: string }[];
  catalogUrl: string;
  /** The words that the publication prints before the documents a control cites. Absent when it prints none: the AI RMF's data has the reading list of its playbook. */
  cites?: 'References' | 'Supporting Publications';
  /** Set when the documents a control cites stand in brackets, as in the publication's list of references. */
  citesInBrackets?: true;
  /** Id of the publication whose controls this one adds to. It names them by their numbers alone. */
  enhances?: string;
  /** The publication itself, for the chapters around the controls. */
  pdfUrl: string;
}

const source = (data: string, pdf: string, extra?: Partial<ControlSource>): ControlSource => ({
  baselines: [],
  catalogUrl: `${DATA}/${data}_catalog.json`,
  pdfUrl: `https://nvlpubs.nist.gov/nistpubs/${pdf}.pdf`,
  ...extra,
});

const sp80053 = (revision: string, profiles: readonly string[]): ControlSource => {
  const data = `SP800-53/rev${revision}/json/NIST_SP-800-53_rev${revision}`;
  return source(data, `SpecialPublications/NIST.SP.800-53r${revision}`, {
    cites: 'References',
    ...(revision !== '4' && { citesInBrackets: true }),
    baselines: profiles.map((profile) => ({
      profile,
      url: `${DATA}/${data}_${profile.toUpperCase()}-baseline_profile.json`,
    })),
  });
};

/** By the id of the catalog entry. */
export const CONTROL_SOURCES: ReadonlyMap<string, ControlSource> = new Map([
  ['SP800-53r4', sp80053('4', ['low', 'moderate', 'high'])],
  ['SP800-53r5', sp80053('5', ['low', 'moderate', 'high', 'privacy'])],
  [
    'SP800-171r3',
    source('SP800-171/rev3/json/NIST_SP800-171_rev3', 'SpecialPublications/NIST.SP.800-171r3', {
      cites: 'Supporting Publications',
    }),
  ],
  [
    'SP800-172r3',
    source('SP800-172/rev3/json/NIST_SP800-172_rev3', 'SpecialPublications/NIST.SP.800-172r3', {
      cites: 'Supporting Publications',
      enhances: 'SP800-171r3',
    }),
  ],
  [
    'SP800-218',
    source('SP800-218/ver1/json/NIST_SP800-218_ver1', 'SpecialPublications/NIST.SP.800-218', {
      cites: 'References',
    }),
  ],
  ['CSF2.0', source('CSF/v2.0/json/NIST_CSF_v2.0', 'CSWP/NIST.CSWP.29')],
  ['AIRMF1.0', source('AI100-1/ver1/json/NIST_AI-RMF_v1', 'ai/NIST.AI.100-1')],
]);

const Property = z.object({ name: z.string(), value: z.string(), class: z.string().optional() });

const Parameter = z.object({
  id: z.string(),
  label: z.string().optional(),
  select: z
    .object({ 'how-many': z.string().optional(), choice: z.array(z.string()).min(1) })
    .optional(),
  /** The label as the publication prints it. */
  usage: z.string().optional(),
});
type Parameter = z.infer<typeof Parameter>;

const Link = z.object({
  href: z.string(),
  rel: z.string().optional(),
  /** The place in the document that it leads to: `PD.1-3`. */
  text: z.string().optional(),
});
type Link = z.infer<typeof Link>;

interface Part {
  class?: string | undefined;
  id?: string | undefined;
  links?: Link[] | undefined;
  name: string;
  parts?: Part[] | undefined;
  props?: z.infer<typeof Property>[] | undefined;
  prose?: string | undefined;
  title?: string | undefined;
}

const Part: z.ZodType<Part> = z.object({
  id: z.string().optional(),
  name: z.string(),
  class: z.string().optional(),
  title: z.string().optional(),
  prose: z.string().optional(),
  props: z.array(Property).optional(),
  links: z.array(Link).optional(),
  get parts() {
    return z.array(Part).optional();
  },
});

/** A family, function, or category, or a control. All of them nest. */
interface Node {
  controls?: Node[] | undefined;
  groups?: Node[] | undefined;
  id: string;
  links?: Link[] | undefined;
  params?: Parameter[] | undefined;
  parts?: Part[] | undefined;
  props?: z.infer<typeof Property>[] | undefined;
  title: string;
}

/** Parts that belong to the assessment procedures, a publication of their own: SP 800-53A for SP 800-53. */
const ASSESSES = /^(?:assessment|objective|objects)/;

const isAssessment = (part: unknown) =>
  typeof part === 'object' && part !== null && 'name' in part && ASSESSES.test(String(part.name));

const Node: z.ZodType<Node> = z.object({
  id: z.string().regex(/\S/),
  title: z.string(),
  params: z.array(Parameter).optional(),
  props: z.array(Property).optional(),
  links: z.array(Link).optional(),
  // Most of a catalog is assessment parts, so they are left out before anything looks at them.
  parts: z
    .preprocess(
      (parts) => (Array.isArray(parts) ? parts.filter((part) => !isAssessment(part)) : parts),
      z.array(Part),
    )
    .optional(),
  get groups() {
    return z.array(Node).optional();
  },
  get controls() {
    return z.array(Node).optional();
  },
});

const CatalogFile = z.object({
  catalog: z.object({
    metadata: z.object({ version: z.string().regex(/\S/) }),
    groups: z.array(Node).min(1),
    'back-matter': z
      .object({
        resources: z.array(z.object({ uuid: z.string(), title: z.string().optional() })).optional(),
      })
      .optional(),
  }),
});
type Catalog = z.infer<typeof CatalogFile>['catalog'];

const ProfileFile = z.object({
  profile: z.object({
    imports: z
      .array(
        z.object({
          'include-controls': z.array(z.object({ 'with-ids': z.array(z.string()).min(1) })).min(1),
        }),
      )
      .min(1),
  }),
});

const NUL = String.fromCodePoint(0);

/** The data has a space between some parameters or links and the comma or bracket after them. It is not printed. */
const INSERTION = /\{\{\s*insert:\s*param,\s*([^\s{}]+)\s*\}\}(?: (?=[.,;:)]))?/g;
/** Rev. 3 of SP 800-171 has links without words, each beside the number it leads to. */
const LINK = /\[([^[\]]*)\]\(([^()\s]*)\)(?: (?=[.,;:)]))?/g;

/** Prints the parameters of one catalog. */
class ParameterPrinter {
  readonly #parameters: ReadonlyMap<string, Parameter>;
  /** The parameters being printed, outermost first. */
  readonly #open: string[] = [];
  readonly #url: string;

  constructor(parameters: ReadonlyMap<string, Parameter>, url: string) {
    this.#parameters = parameters;
    this.#url = url;
  }

  /** Text with every parameter in it as the publication prints it. */
  print(prose: string): string {
    const text = prose.replace(INSERTION, (_, id: string) => this.#parameter(id));
    if (/\{\{\s*insert\b/.test(text)) {
      throw broken(this.#url, 'A NIST catalog refers to something other than a parameter.');
    }
    return text;
  }

  /** `[Assignment: organization-defined time period]`, or `[Selection (one or more): organization-level; system-level]`. A parameter inside itself is its id in brackets. */
  #parameter(id: string): string {
    const parameter = this.#parameters.get(id);
    if (!parameter) throw broken(this.#url, `A NIST catalog has no parameter "${id}".`);
    if (this.#open.includes(id)) return `[${id}]`;
    this.#open.push(id);
    const printed = this.#printed(parameter);
    this.#open.pop();
    return printed;
  }

  #printed({ id, label, select, usage }: Parameter): string {
    if (select) {
      const howMany = select['how-many'];
      const count = howMany === undefined ? '' : ` (${howMany.replaceAll('-', ' ')})`;
      const choices = select.choice.map((choice) => this.print(choice).trim());
      return `[Selection${count}: ${choices.join('; ')}]`;
    }
    const words = this.print(usage ?? label ?? '')
      .replace(/^[\s.]+/, '')
      .trim();
    if (words === '') throw broken(this.#url, `The parameter "${id}" of a NIST catalog is blank.`);
    // Rev. 4 has "Assignment; organization-defined …" in two labels, and "organization-identified" in others.
    if (/^assignment\b/i.test(words)) return `[${words}]`;
    const isWhole = /^organi[sz](?:ation|ed)-(?:defined|identified)\b/i.test(words);
    return `[Assignment: ${isWhole ? '' : 'organization-defined '}${words}]`;
  }
}

/** A link to a control is printed as its text, and one to the list of references in brackets: `AC-16a`, `[SP 800-63-3]`. */
const printLinks = (text: string) =>
  text.replace(LINK, (_, words: string, target: string) =>
    /^#[\da-f]{8}-[\da-f-]{27}$/i.test(target) ? `[${words}]` : words,
  );

/** The paragraphs of a part, which blank lines separate. */
function paragraphsOf(text: string): string[] {
  const paragraphs: string[][] = [[]];
  for (const line of text.replaceAll(NUL, '').split('\n')) {
    const words = oneLine(line);
    if (words === '') paragraphs.push([]);
    else paragraphs.at(-1)?.push(words);
  }
  return paragraphs.map((lines) => lines.join(' ')).filter(Boolean);
}

/** The `label` that isn't of a class, which are spellings for sorting and for assessments. */
const labelOf = (props: Part['props']) =>
  props?.find((prop) => prop.name === 'label' && prop.class === undefined)?.value;

/** The mark of an item as printed: `a.` or `(1)` in SP 800-53, and `1.` for `SR-03.01.01.c.01` and `ES-03.01.14E-a-1`. */
function markerOf({ class: kind = '', props }: Part): string | undefined {
  // The name of an effect on an adversary is nowhere else: "Preclude (includes preempt)".
  const effect = /^([A-Z][a-z]+)-AE-/.exec(kind)?.[1];
  const label = labelOf(props);
  const last = /^[A-Z]{2}-.*[.-]0*([a-z]|\d+)$/.exec(label ?? '')?.[1];
  return effect ?? (last === undefined ? label : `${last}.`);
}

/** What stands beside a control and asks for nothing: discussions, examples, the effects on an adversary, and the actions the AI RMF's playbook suggests. */
const isExplanation = ({ class: kind, name }: Part) =>
  name === 'guidance' ||
  name === 'example' ||
  kind === 'adversary_effect' ||
  kind === 'suggested_action';

/** `AC-02(03)`: SP 800-171 and 172 cite the controls of SP 800-53 that a requirement comes from. */
const SOURCE_CONTROL = /^[A-Z]{2}-\d\d(?:\(\d\d\))?$/;

/** One catalog on its way to sections. */
class CatalogReader {
  readonly #cites: ControlSource['cites'];
  readonly #citesInBrackets: boolean;
  readonly #document: string;
  readonly #enhances: string | undefined;
  /** What other controls and the documents cited are called in print, by id. */
  readonly #names = new Map<string, string>();
  readonly #page: string;
  readonly #printer: ParameterPrinter;
  readonly sections: ParsedSection[] = [];

  constructor(catalog: Catalog, context: CatalogContext) {
    const { cites, citesInBrackets = false, document, enhances, page, url } = context;
    const { groups } = catalog;
    const parameters = new Map<string, Parameter>();
    for (const { title, uuid } of catalog['back-matter']?.resources ?? []) {
      if (title !== undefined) this.#names.set(uuid, title.trim());
    }
    const nodes = [...groups];
    for (let node = nodes.pop(); node; node = nodes.pop()) {
      for (const parameter of node.params ?? []) parameters.set(parameter.id, parameter);
      const label = labelOf(node.props);
      if (label !== undefined) this.#names.set(node.id, label);
      nodes.push(...(node.groups ?? []), ...(node.controls ?? []));
    }
    this.#cites = cites;
    this.#citesInBrackets = citesInBrackets;
    this.#document = document;
    this.#enhances = enhances;
    this.#page = page;
    this.#printer = new ParameterPrinter(parameters, url);
    for (const group of groups) this.#read(group, 1, undefined);
  }

  #read(node: Node, level: number, parent: string | undefined): void {
    const id = node.id.replace(/^SP_800_\d+_/, '');
    const title = node.title.trim();
    const number = numberOf(node, id, title);
    const ids = number === undefined || number === id ? [] : [number];
    const withdrawn = node.props?.some(
      ({ name, value }) => name === 'status' && value.toLowerCase() === 'withdrawn',
    );
    const replacedBy = withdrawn ? this.#replacements(node) : [];
    const blocks: Block[] = [];
    for (const part of node.parts ?? []) {
      // The AI RMF's subcategories have their text in a part that is an introduction elsewhere.
      const asks = part.name === 'statement' || (part.name === 'overview' && level > 1);
      this.#add(blocks, ids, part, { depth: 0, asks: asks && !isExplanation(part) });
    }
    const lines = withdrawn ? [] : [...protectionStrategy(node), ...this.#citations(node)];
    for (const text of lines) blocks.push({ kind: 'paragraph', text, informative: true });
    this.sections.push({
      id,
      heading: title === number ? '' : title,
      level,
      role: 'body',
      informative: false,
      url: this.#page,
      blocks,
      ...(ids.length > 0 && { ids }),
      ...(number !== undefined && { number }),
      ...(parent !== undefined && { parent }),
      ...(replacedBy.length > 0 && { replacedBy }),
      ...(withdrawn && { withdrawn }),
    });
    for (const child of [...(node.groups ?? []), ...(node.controls ?? [])]) {
      this.#read(child, level + 1, id);
    }
  }

  /** Adds the blocks of a part and of the parts in it. The id of a part without text of its own goes to `sectionIds`. */
  #add(
    blocks: Block[],
    sectionIds: string[],
    part: Part,
    { asks, depth }: { asks: boolean; depth: number },
  ): void {
    const { id, links = [], parts = [], prose = '', title = '' } = part;
    const marker = depth > 0 ? markerOf(part) : undefined;
    // "Example 1:" is the start of its paragraph, and any other title has a line for itself.
    const text = title === '' ? prose : `${title}${title.endsWith(':') ? ' ' : '\n\n'}${prose}`;
    const paragraphs = paragraphsOf(printLinks(this.#printer.print(text)));
    if (id !== undefined && paragraphs.length === 0) sectionIds.push(id);
    for (const [i, paragraph] of paragraphs.entries()) {
      const isFirst = i === 0 && id !== undefined;
      blocks.push({
        kind: depth > 0 ? 'list_item' : 'paragraph',
        text: paragraph,
        ...(depth > 0 && { depth }),
        ...(isFirst && { ids: [id] }),
        ...(i === 0 && marker !== undefined && { marker }),
        ...(isFirst && asks && { requirements: [{ id, text: paragraph }] }),
        ...(!asks && part.name !== 'overview' && { informative: true }),
        ...((part.name === 'example' || part.class === 'example') && { label: 'example' }),
      });
    }
    for (const inner of parts) this.#add(blocks, sectionIds, inner, { asks, depth: depth + 1 });
    const related = this.#related(links);
    // Rev. 4 of SP 800-53 has them at the end of a control's guidance.
    if (related.length > 0) {
      const text = `Related control${related.length > 1 ? 's' : ''}: ${related.join(', ')}.`;
      blocks.push({ kind: 'paragraph', text, informative: true });
    }
  }

  /** The names of the controls that these links call related. */
  #related(links: readonly Link[]): string[] {
    return links.flatMap(({ href, rel }) => {
      const name = rel === 'related' ? this.#names.get(href.replace(/^#/, '')) : undefined;
      return name ?? [];
    });
  }

  /** The lines that a publication prints below a control: `Related Controls: AC-3, AC-5.`, `Source Control: AC-03`, and `References: [SP 800-162].`, `References: FIPS Publication 199; NIST Special Publication 800-47.` or `References: BSAFSS: PD.1-3; ISO30111: 7.1.7`. */
  #citations({ links = [] }: Node): string[] {
    const related = this.#related(links);
    const controls: string[] = [];
    const documents: string[] = [];
    let isPlaced = false;
    for (const { href, rel = '', text } of links) {
      const name = this.#names.get(href.replace(/^#/, ''));
      if (name === undefined || this.#cites === undefined) continue;
      if (!/^(?:external_)?reference$/.test(rel)) continue;
      if (SOURCE_CONTROL.test(name)) controls.push(name);
      else {
        isPlaced ||= text !== undefined;
        documents.push(text === undefined ? name : `${name}: ${text}`);
      }
    }
    const isSentence = this.#cites === 'References' && !isPlaced;
    const cited = this.#citesInBrackets
      ? documents.map((name) => `[${name}]`).join(', ')
      : documents.join(this.#cites === 'References' ? '; ' : ', ');
    return [
      ...(related.length > 0 ? [`Related Controls: ${related.join(', ')}.`] : []),
      ...(controls.length > 0
        ? [`Source Control${controls.length > 1 ? 's' : ''}: ${controls.join(', ')}`]
        : []),
      ...(documents.length > 0 ? [`${this.#cites}: ${cited}${isSentence ? '.' : ''}`] : []),
    ];
  }

  /** Where a withdrawn control went: another control, or an item of one. */
  #replacements({ links = [] }: Node): { document: string; section: string }[] {
    return links.flatMap(({ href, rel = '' }) => {
      const section = href.replace(/^#/, '');
      if (/^(?:incorporated|moved|addressed)[-_]/.test(rel)) {
        // Rev. 4 links three of them to the whole publication, which says nothing of where they went.
        return /^https?:/.test(href) ? [] : [{ document: this.#document, section }];
      }
      const isOther = rel === 'external_reference' && /^\d\d(?:\.\d\d)+$/.test(href);
      return isOther && this.#enhances ? [{ document: this.#enhances, section }] : [];
    });
  }
}

/** `Protection Strategy: PRA, DLO`, which SP 800-172 prints below a requirement. The data has them the other way around. */
function protectionStrategy({ props = [] }: Node): string[] {
  const names = props
    .filter((prop) => prop.name === 'marking' && prop.class === 'protection_strategy')
    .map(({ value }) => value.replace(/^PS-/, ''));
  return names.length > 0 ? [`Protection Strategy: ${names.toReversed().join(', ')}`] : [];
}

/** `AC-2(3)`, `03.01.01`, `GV.OC-01`, or `GOVERN 1.1`. Some labels print it after the title: `Account Management (03.01.01)`. */
function numberOf({ props }: Node, id: string, title: string): string | undefined {
  const label = labelOf(props);
  if (label?.startsWith(`${title} (`) && label.endsWith(')')) {
    return label.slice(title.length + 2, -1);
  }
  // Without a label, the title of an entry that has no name is its number.
  const isNumber = /\d/.test(title) && title.replaceAll(' ', '_') === id;
  return label ?? (isNumber ? title : undefined);
}

interface CatalogContext extends Pick<ControlSource, 'cites' | 'citesInBrackets' | 'enhances'> {
  /** Id of the catalog entry. */
  document: string;
  /** The publication's page, to which every section links: the data has no page for a control. */
  page: string;
  /** Address of the data. */
  url: string;
}

/** The controls of a publication. */
export interface Controls {
  sections: ParsedSection[];
  stamp: SourceStamp;
  /** Of the data, which NIST changes between printings: `5.2.0`. */
  version: string;
}

/** The ids of the controls in a baseline. */
async function readBaseline(url: string, io: SourceIo): Promise<string[]> {
  const { body } = await io.http.json({ url }, io);
  const file = ProfileFile.safeParse(body);
  if (!file.success) throw broken(url, "A baseline of NIST's controls can't be read.", file.error);
  return file.data.profile.imports.flatMap((imported) =>
    imported['include-controls'].flatMap((controls) => controls['with-ids']),
  );
}

/**
 * Reads a publication's controls, each family and each control as a section, with the baselines that include it.
 *
 * Each item of a control's statement is a block with a requirement, whose id is the item's own: `ac-2_smt.a`. A withdrawn control keeps its section and names what took its place.
 *
 * @param entry `url` is the publication's page.
 * @throws McpError with `data.reason: 'source_unavailable'` when a file can't be read, or has a parameter that can't be printed.
 */
export async function readControls(
  entry: { id: string; url: string },
  { baselines, catalogUrl: url, cites, citesInBrackets, enhances }: ControlSource,
  have: SourceStamp | undefined,
  io: SourceIo,
): Promise<({ state: 'read' } & Controls) | { state: 'unchanged' | 'missing' }> {
  const answer = await io.http.json({ url, have, expect: [404] }, io);
  if (answer.state === 'unchanged') return { state: 'unchanged' };
  if (answer.state === 'status') return { state: 'missing' };
  const file = CatalogFile.safeParse(answer.body);
  if (!file.success) throw broken(url, `The controls of ${entry.id} can't be read.`, file.error);
  const { catalog } = file.data;
  const { sections } = new CatalogReader(catalog, {
    document: entry.id,
    ...(cites && { cites }),
    ...(citesInBrackets && { citesInBrackets }),
    ...(enhances && { enhances }),
    page: entry.url,
    url,
  });
  const byId = new Map(sections.map((section) => [section.id, section]));
  if (byId.size < sections.length) {
    throw broken(url, `Two controls of ${entry.id} have the same id.`);
  }
  const lists = await Promise.all(
    baselines.map(async ({ profile, url: address }) => {
      const ids = await readBaseline(address, io);
      // Without this every control would read as one that no baseline asks for.
      if (!ids.some((id) => byId.has(id))) {
        throw broken(address, `A baseline of ${entry.id} names none of its controls.`);
      }
      return { ids, profile };
    }),
  );
  for (const { ids, profile } of lists) {
    for (const id of ids) {
      const section = byId.get(id);
      if (section) section.profiles = [...(section.profiles ?? []), profile];
    }
  }
  return { state: 'read', sections, stamp: answer.stamp, version: catalog.metadata.version };
}
