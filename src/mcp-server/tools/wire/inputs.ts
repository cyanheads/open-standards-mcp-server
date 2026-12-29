/**
 * @fileoverview The arguments that more than one tool takes. Each is read the way people and clients write it before its schema checks it, and a blank one counts as not given.
 * @module src/mcp-server/tools/wire/inputs
 */

import { z } from '@cyanheads/mcp-ts-core';
import { BODY_IDS, bodyForInput } from '../../../domain/bodies.js';

const isBlank = (value: unknown) => typeof value === 'string' && value.trim() === '';

const trimmed = (value: unknown) => (typeof value === 'string' ? value.trim() : value);

/**
 * An argument that may be left out. `read` puts what was sent into the form that `schema` checks, and is not asked about a blank.
 *
 * The framework repairs a number, a boolean, or a list that was sent as text, but not in a field that is read first. So `read` has to.
 */
function optional<T extends z.ZodType>(
  schema: T,
  description: string,
  read: (value: unknown) => unknown = trimmed,
) {
  return z
    .preprocess((value) => (isBlank(value) ? undefined : read(value)), schema.optional())
    .optional()
    .describe(description);
}

/** The items of a list that was sent as such, as its JSON, or as a lone item. A lone text with a comma or a line break can be several items or one, so it stays as it is and is refused. */
function items(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (text.startsWith('[')) {
    try {
      const list: unknown = JSON.parse(text);
      if (Array.isArray(list)) return list;
    } catch (error) {
      // `[RFC9110]` is how a bibliography cites it.
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  return /[,\r\n]/.test(text) ? value : [text];
}

/** A list without blanks and repeats, in the order it was sent. */
function cleaned(value: unknown): unknown {
  const list = items(value);
  if (!Array.isArray(list)) return list;
  return [...new Set(list.map(trimmed))].filter((item) => item !== '');
}

/** `undefined` for a list with nothing in it. */
const unlessEmpty = (list: unknown) =>
  Array.isArray(list) && list.length === 0 ? undefined : list;

/** Text that may be left out. It comes trimmed. */
export const optionalText = (description: string) => optional(z.string(), description);

/** One of a few words, in any case, that may be left out. The words must differ by more than case. */
export const optionalChoice = <const T extends readonly [string, ...string[]]>(
  words: T,
  description: string,
) => optional(z.enum(words), description, (value) => spelled(words, value));

/** One of a few words, in any case, with one that stands when none is given. */
export const choice = <const T extends readonly [string, ...string[]]>(
  words: T,
  standard: T[number],
  description: string,
) =>
  z
    .preprocess((value) => (isBlank(value) ? standard : spelled(words, value)), z.enum(words))
    .prefault(standard)
    .describe(description);

/** The word as `words` has it. What is none of them stays as it was sent, for the schema to refuse. */
function spelled(words: readonly string[], value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const sent = value.trim().toLowerCase();
  return words.find((word) => word.toLowerCase() === sent) ?? value;
}

/**
 * Any of a few words, without repeats, that may be left out. `read` gives the word that another spelling stands for, and undefined for one it doesn't know.
 *
 * Words can't hold a comma, so a text with several of them is a list.
 */
export const optionalChoices = <const T extends readonly string[]>(
  words: T,
  description: string,
  read: (word: string) => string | undefined = () => undefined,
) =>
  optional(z.array(z.enum(words)), description, (value) => {
    const list =
      typeof value === 'string' && !value.trim().startsWith('[')
        ? value.split(/[,\r\n]/)
        : items(value);
    if (!Array.isArray(list)) return list;
    const known = list.map((item: unknown) =>
      typeof item === 'string' ? (read(item) ?? spelled(words, item)) : item,
    );
    return unlessEmpty(cleaned(known));
  });

/** The publishers a call is limited to, by id or by another name people have for them: `rfc` for `ietf`. */
export const bodiesInput = (description: string) =>
  optionalChoices(BODY_IDS, description, bodyForInput);

/** Yes or no, with the answer that stands when none is given. */
export const flag = (standard: boolean, description: string) =>
  z
    .preprocess((value) => {
      if (isBlank(value)) return standard;
      const sent = typeof value === 'string' ? value.trim().toLowerCase() : value;
      return sent === 'true' ? true : sent === 'false' ? false : sent;
    }, z.boolean())
    .prefault(standard)
    .describe(description);

/** A blank is a number that wasn't given. Digits sent as text are the number they spell, as they would be if the framework read the field. */
export function readWholeNumber(value: unknown, standard: number): unknown {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (text === '') return standard;
  return String(Number(text)) === text ? Number(text) : value;
}

/** A whole number from `minimum` up, however large. JSON Schema calls it a `number`, so the field that uses it says `type: 'integer'` in its `meta()`: `z.int()` would refuse and advertise a maximum. */
export const wholeNumber = (minimum = 1) =>
  z
    .number()
    .min(minimum)
    .check(({ issues, value }) => {
      if (Number.isInteger(value)) return;
      issues.push({ code: 'custom', input: value, message: 'Send a whole number.' });
    });

/** Citations or addresses, at most `max` of them, trimmed and without blanks and repeats. Order and spelling are the caller's. A list with nothing in it counts as not given. */
export const optionalReferences = (max: number, description: string) =>
  optional(z.array(z.string()).max(max), description, (value) => unlessEmpty(cleaned(value)));

/** As `optionalReferences()`, for a list that has to be there. It comes empty when every item is blank: the handler refuses that, with the reason the tool declares. */
export const references = (max: number, description: string) =>
  z
    .preprocess((value) => (isBlank(value) ? [] : cleaned(value)), z.array(z.string()).max(max))
    .meta({ description, minItems: 1 });

/** The `version` of the tools that read one document. */
export const versionInput = () =>
  optionalText(
    'A date, edition, revision, or commit. A date means the version in force on that day. Leave it out to read the version the citation names, or else the latest published one.',
  );

/** The `cursor` of every tool that pages. */
export const cursorInput = () =>
  optionalText(
    'next_cursor of the page before, exactly as given, with the same other arguments. limit may change. Leave it out for the first page.',
  );
