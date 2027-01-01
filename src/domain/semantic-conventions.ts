/**
 * @fileoverview Collections outside the Semantic Conventions specification, by first directory below docs/.
 * @module src/domain/semantic-conventions
 */

/** Earlier releases published the registry under attributes-registry/. */
export const outsideConventions = (directory: string | undefined): boolean =>
  directory === 'registry' ||
  directory === 'attributes-registry' ||
  directory === 'non-normative' ||
  directory === 'how-to-write-conventions';
