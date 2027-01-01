/**
 * @fileoverview Read Markdown from a tagged GitHub ZIP without extracting it to disk.
 * @module src/services/sources/shared/github-archive
 */

import { crc32, inflateRawSync } from 'node:zlib';
import type { SourceIo } from '../source-adapter.js';
import { broken } from './broken.js';
import { MAX_FILE_BYTES } from './github.js';

const MAX_MARKDOWN_BYTES = 32_000_000;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** GitHub serves single-disk ZIPs with a commit id as the archive comment. */
function directory(data: DataView): number {
  for (let end = data.byteLength - 22; end >= Math.max(0, data.byteLength - 22 - 65535); end--) {
    if (
      data.getUint32(end, true) === 0x06054b50 &&
      end + 22 + data.getUint16(end + 20, true) === data.byteLength
    )
      return end;
  }
  throw new Error('Missing ZIP directory.');
}

/** Check the directory against the local records, including the boundaries of skipped files. */
function unpack(bytes: Uint8Array, root: string, folder: string): Map<string, string> {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const short = (at: number) => data.getUint16(at, true);
  const word = (at: number) => data.getUint32(at, true);
  const end = directory(data);
  const count = short(end + 10);
  const start = word(end + 16);
  if (word(end + 4) !== 0 || short(end + 8) !== count || start + word(end + 12) !== end)
    throw new Error('Invalid ZIP directory.');
  const files = new Map<string, string>();
  const seen = new Set<string>();
  let total = 0;
  let at = start;
  let local = 0;
  for (let index = 0; index < count; index++) {
    const size = word(at + 24);
    const compressed = word(at + 20);
    const method = short(at + 10);
    const flags = short(at + 8);
    const length = short(at + 28);
    const checksum = word(at + 16);
    if (
      word(at) !== 0x02014b50 ||
      word(at + 42) !== local ||
      word(local) !== 0x04034b50 ||
      (flags & ~0x800) !== 0 ||
      (method !== 0 && method !== 8) ||
      short(local + 6) !== flags ||
      short(local + 8) !== method ||
      word(local + 14) !== checksum ||
      word(local + 18) !== compressed ||
      word(local + 22) !== size ||
      short(local + 26) !== length
    )
      throw new Error('Invalid ZIP member.');
    const name = utf8.decode(bytes.subarray(at + 46, at + 46 + length));
    const body = local + 30 + length + short(local + 28);
    if (
      utf8.decode(bytes.subarray(local + 30, local + 30 + length)) !== name ||
      !name.startsWith(root) ||
      seen.has(name) ||
      /[\\?#%]/.test(name) ||
      name.includes('\0') ||
      name.includes('//') ||
      name.split('/').some((part) => part === '.' || part === '..')
    )
      throw new Error('Invalid ZIP path.');
    seen.add(name);
    local = body + compressed;
    at += 46 + length + short(at + 30) + short(at + 32);
    if (local > start || at > end) throw new Error('Incomplete ZIP member.');
    const path = name.slice(root.length);
    if (!path.startsWith(`${folder}/`) || !path.toLowerCase().endsWith('.md')) continue;
    total += size;
    if (size > MAX_FILE_BYTES || total > MAX_MARKDOWN_BYTES)
      throw new Error('Markdown exceeds the archive limit.');
    const packed = bytes.subarray(body, local);
    const text =
      method === 0 ? packed : inflateRawSync(packed, { maxOutputLength: Math.max(1, size) });
    if (text.length !== size || crc32(text) !== checksum) throw new Error('Damaged Markdown file.');
    files.set(path, utf8.decode(text));
  }
  if (at !== end || local !== start) throw new Error('Incomplete ZIP directory.');
  return files;
}

/** Read only the requested directory at a numeric release tag. A bad archive invalidates the entire list. */
export async function githubArchive(
  repo: string,
  tag: string,
  folder: string,
  io: SourceIo,
): Promise<Map<string, string>> {
  const url = `https://codeload.github.com/${repo}/zip/refs/tags/${tag}`;
  const answer = await io.http.bytes({ url }, io);
  if (answer.url !== url) throw broken(url, 'GitHub redirected the release archive.');
  const root = `${repo.split('/')[1]}-${tag.replace(/^v/, '')}/`;
  try {
    return unpack(answer.body, root, folder);
  } catch (cause) {
    throw broken(url, `The release archive of ${repo} at ${tag} could not be read.`, cause);
  }
}
