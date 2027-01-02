/**
 * @fileoverview New committee editions in OASIS's publication directories, between updates of its approvals page.
 * @module src/services/sources/oasis/committee-list
 */

import {
  compareStages,
  readOasisFile,
  stageStatus,
} from '../../../domain/reference/oasis-files.js';
import { isLaterVersion } from '../../../domain/reference/versions.js';
import { broken } from '../shared/broken.js';
import { requirePage } from '../shared/fetch-page.js';
import { walkHtml } from '../shared/html-walk.js';
import { oneLine } from '../shared/one-line.js';
import type {
  ListedEntry,
  ListLoad,
  ListScanControl,
  ScannedRoot,
  SourceIo,
} from '../source-adapter.js';

/** Flush checkpointed scan progress after this many newly scanned roots. */
const CHECKPOINT_EVERY = 5;

/** Only follow a child of a directory derived from an approval. */
async function directory(url: string, io: SourceIo): Promise<string[]> {
  const { html } = await requirePage(url, io);
  const names = new Set<string>();
  const complete = walkHtml(html, {
    open({ tag, attributes }) {
      const name = tag === 'a' ? attributes.get('href') : undefined;
      if (name && /^[a-z0-9_-][a-z0-9._-]*\/?$/i.test(name)) names.add(name);
      return;
    },
    close: () => undefined,
    text: () => undefined,
  });
  if (!complete || !/<h1>Index of /i.test(html) || !names.size)
    throw broken(url, 'OASIS returned no complete directory listing.');
  return [...names];
}

/** A stage can hold the text directly, or each numbered part in a directory of its own. */
async function texts(url: string, io: SourceIo): Promise<string[]> {
  const files: string[] = [];
  const collect = (folder: string, name: string) => {
    if (
      /\.html?$/i.test(name) &&
      !/-(?:diff|redline|public-review-metadata|namespace|index)(?:[-.])/i.test(name)
    )
      files.push(folder + name);
  };
  for (const name of await directory(url, io)) {
    if (/^part\d+[\w.-]*\/$/i.test(name)) {
      for (const file of await directory(url + name, io)) collect(url + name, file);
    } else collect(url, name);
  }
  if (files.length === 0) throw broken(url, 'The committee stage has no specification page.');
  return files;
}

/** Read only the title through the HTML tokenizer. Some specification bodies are several megabytes. */
function titleOf(url: string, html: string): string {
  const end = html.search(/<\/title\s*>/i);
  if (end < 0) throw broken(url, 'The OASIS publication has no title.');
  let inTitle = false;
  const parts: string[] = [];
  walkHtml(html.slice(0, end), {
    open({ tag }) {
      if (tag === 'title') inTitle = true;
      return;
    },
    close: () => undefined,
    text(value) {
      if (inTitle) parts.push(value);
    },
  });
  const title = oneLine(parts.join(''));
  if (!title) throw broken(url, 'The OASIS publication has an empty title.');
  return title;
}

/** Highest version per directory, shared across the parts of a specification. */
function versionRoots(base: readonly ListedEntry[]) {
  const roots = new Map<string, string>();
  for (const entry of base) {
    const [, root, version] =
      /^(https:\/\/docs\.oasis-open(?:-projects)?\.org\/.+?\/)v?(\d+(?:\.\d+)+)\//i.exec(
        entry.textUrl ?? entry.url,
      ) ?? [];
    if (!root || !version) continue;
    const latest = roots.get(root);
    if (!latest || isLaterVersion(version, latest)) roots.set(root, version);
  }
  return roots;
}

/** Scan one specification directory root for committee editions newer than `latest`. */
async function scanRoot(
  root: string,
  latest: string,
  approved: ReadonlySet<string>,
  io: SourceIo,
): Promise<ListedEntry[]> {
  const entries: ListedEntry[] = [];
  const folders = await directory(root, io);
  if (!folders.some((name) => name.toLowerCase() === `v${latest}/` || name === `${latest}/`))
    throw broken(root, 'The folder of the approved edition is missing.');
  for (const folder of folders) {
    const version = /^v?(\d+(?:\.\d+)+)\/$/i.exec(folder)?.[1];
    if (!version || !isLaterVersion(version, latest)) continue;
    const stages = (await directory(root + folder, io)).filter((name) =>
      /^cs(?:d|prd)?\d\d\/$/i.test(name),
    );
    const code = (name: string) => name.slice(0, -1).toLowerCase();
    const chosen = stages.sort((a, b) => compareStages(code(a), code(b))).at(-1);
    if (!chosen) continue;
    const stage = code(chosen);
    for (const url of await texts(root + folder + chosen, io)) {
      const path = new URL(url).pathname.replace(/\.html?$/i, '');
      const { id, isErrata, stage: printed, folderStage } = readOasisFile(path);
      if (isErrata || approved.has(id)) continue;
      const status = stageStatus(printed ?? folderStage ?? stage);
      if (!status || (printed && printed !== stage))
        throw broken(url, 'The publication does not match its committee stage.');
      const { html } = await requirePage(url, io);
      const series = id.replace(`-${version}-SPEC`, '').replace(`-${version}`, '');
      entries.push({
        id,
        body: 'oasis',
        title: titleOf(url, html),
        version,
        series,
        status,
        url,
        textUrl: url,
        aliases: [path.slice(path.lastIndexOf('/') + 1)],
        indexable: false,
      });
    }
  }
  return entries;
}

/** Build a complete replacement off the request path, checkpointing finished roots so interrupted scans resume. On any failed read the stored list stays intact. */
export async function loadCommitteeEditions(
  base: readonly ListedEntry[],
  io: SourceIo,
  scan?: ListScanControl,
): Promise<ListLoad> {
  const roots = versionRoots(base);
  const approved = new Set(base.map(({ id }) => id));
  const done = new Map<string, ScannedRoot>();
  for (const saved of scan?.roots ?? []) {
    if (roots.get(saved.root) === saved.latest) done.set(saved.root, saved);
  }

  let dirty = 0;
  const flush = async () => {
    if (!scan || dirty === 0) return;
    dirty = 0;
    await scan.save([...done.values()]);
  };

  try {
    for (const [root, latest] of roots) {
      if (done.has(root)) continue;
      io.signal.throwIfAborted();
      const found = await scanRoot(root, latest, approved, io);
      done.set(root, { root, latest, entries: found });
      dirty += 1;
      if (dirty >= CHECKPOINT_EVERY) await flush();
    }
  } catch (error) {
    await flush();
    throw error;
  }

  const entries: ListedEntry[] = [];
  for (const root of roots.keys()) {
    for (const entry of done.get(root)?.entries ?? []) {
      if (!approved.has(entry.id)) entries.push(entry);
    }
  }
  return {
    state: 'loaded',
    stamp: { readAt: scan?.now?.() ?? new Date().toISOString() },
    entries,
  };
}
