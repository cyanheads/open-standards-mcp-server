/**
 * @fileoverview That a document on OASIS's server has one id, whatever its file was called at each stage. The paths are those that OASIS's list of standards links.
 * @module tests/domain/reference/oasis-files
 */

import { describe, expect, it } from 'vitest';
import {
  compareStages,
  readOasisFile,
  stageStatus,
} from '../../../src/domain/reference/oasis-files.js';

describe('readOasisFile', () => {
  it.each([
    [
      'MQTT-5.0',
      [
        '/mqtt/mqtt/v5.0/cs01/mqtt-v5.0-cs01',
        '/mqtt/mqtt/v5.0/os/mqtt-v5.0-os',
        '/mqtt/mqtt/v5.0/mqtt-v5.0',
        '/mqtt/mqtt/v5.0/os/',
        '/mqtt/mqtt/v5.0',
      ],
    ],
    [
      'OSLC-CORE-3.0-DISCOVERY',
      [
        '/oslc-core/oslc-core/v3.0/cs01/part2-discovery/oslc-core-v3.0-cs01-part2-discovery',
        '/oslc-op/core/v3.0/ps01/discovery',
        '/oslc-op/core/v3.0/os/discovery',
        '/oslc-op/core/v3.0/discovery',
      ],
    ],
    ['DITA-1.0-ARCHSPEC', ['/dita/v1.0/archspec/ditaspec.toc']],
    ['DITA-1.1-ARCHSPEC', ['/dita/v1.1/OS/archspec/archspec']],
    [
      'DITA-1.1-LANGSPEC',
      ['/dita/v1.1/OS/langspec/ditaref-type', '/dita/v1.1/OS/langspec/langref/topic'],
    ],
    ['XLIFF-CORE-1.2', ['/xliff/v1.2/os/xliff-core']],
    [
      'XLIFF-CORE-2.1',
      ['/xliff/xliff-core/v2.1/os/xliff-core-v2.1-os', '/xliff/xliff-core/v2.1/xliff-core-v2.1'],
    ],
    ['SOA-RM-1.0', ['/soa-rm/v1.0/soa-rm']],
    ['SOA-RA-1.0', ['/soa-rm/soa-ra/v1.0/cs01/soa-ra-v1.0-cs01', '/soa-rm/soa-ra/v1.0/soa-ra']],
    [
      'GENERICODE-1.0',
      [
        '/codelist/cs-genericode-1.0/doc/oasis-code-list-representation-genericode',
        '/codelist/genericode/v1.0/cs02/genericode-v1.0-cs02',
        '/codelist/genericode/v1.0/os/genericode-v1.0-os',
      ],
    ],
    [
      'NIEM-NDR-6.0',
      ['/niemopen/ndr/v6.0/ps01/ndr-v6.0-ps01', '/niemopen/ndr/v6.0/os/niem-ndr-v6.0-os'],
    ],
    ['WSRM-1.1-SPEC', ['/ws-rx/wsrm/200702/wsrm-1.1-spec-os-01-e1']],
    ['WSRM-1.2-SPEC', ['/ws-rx/wsrm/200702/wsrm-1.2-spec-os']],
    // Three releases, and three ways to write the name of the same part.
    ['WSS-SOAPMESSAGESECURITY-1.0', ['/wss/2004/01/oasis-200401-wss-soap-message-security-1.0']],
    ['WSS-SOAPMESSAGESECURITY-1.1', ['/wss/v1.1/wss-v1.1-spec-errata-os-SOAPMessageSecurity']],
    ['WSS-SOAPMESSAGESECURITY-1.1.1', ['/wss-m/wss/v1.1.1/os/wss-SOAPMessageSecurity-v1.1.1-os']],
    ['WSS-SAMLTOKENPROFILE-1.0', ['/wss/oasis-wss-saml-token-profile-1.0']],
  ])('gives %s for each of its files', (id, paths) => {
    expect(paths.map((path) => readOasisFile(path).id)).toEqual(paths.map(() => id));
  });

  it('tells a list of corrections from the standard with its corrections merged in', () => {
    const errata = '/mqtt/mqtt/v3.1.1/errata01/os/mqtt-v3.1.1-errata01-os';
    expect(readOasisFile(errata)).toEqual({
      id: 'MQTT-3.1.1-ERRATA01',
      isErrata: true,
      folderStage: 'errata01',
      stage: 'os',
    });
    expect(readOasisFile(`${errata}-complete`)).toEqual({
      id: 'MQTT-3.1.1',
      isErrata: false,
      merged: 'errata01',
      folderStage: 'errata01',
      stage: 'os',
    });
    expect(readOasisFile('/ws-rx/wsrm/200702/wsrm-1.1-spec-os-01-e1')).toMatchObject({
      isErrata: false,
      merged: 'errata01',
    });
    expect(readOasisFile('/emergency/edxl-have/v1.0/errata/edxl-have-v1.0-os-errata-os')).toEqual({
      id: 'EDXL-HAVE-1.0',
      isErrata: false,
      merged: 'errata',
      stage: 'os',
    });
    expect(readOasisFile('/wss/v1.1/wss-v1.1-errata-os-SOAPMessageSecurity')).toMatchObject({
      id: 'WSS-1.1-ERRATA-SOAPMESSAGESECURITY',
      isErrata: true,
    });
  });

  it('reads the stage from the file’s name, or from its folder', () => {
    const stages = [
      '/mqtt/mqtt/v5.0/cs02/mqtt-v5.0-cs02',
      '/a/b/v1.0/b-1.0-cs-2',
      '/a/b/v1.0/b-1.0-CS2',
      '/mqtt/mqtt/v5.0/csprd01/mqtt-v5.0-csprd01',
    ].map((path) => readOasisFile(path).stage);
    expect(stages).toEqual(['cs02', 'cs02', 'cs02', 'csprd01']);
    expect(readOasisFile('/oslc-op/core/v3.0/ps01/discovery')).toEqual({
      id: 'OSLC-CORE-3.0-DISCOVERY',
      isErrata: false,
      folderStage: 'ps01',
    });
    // A word that only holds the letters of a stage is part of the name.
    expect(readOasisFile('/a/costs/v1.0/costs-v1.0').stage).toBeUndefined();
  });

  it('keeps versions and parts apart', () => {
    const ids = [
      '/mqtt/mqtt/v3.1.1/os/mqtt-v3.1.1-os',
      '/mqtt/mqtt/v5.0/os/mqtt-v5.0-os',
      '/xliff/xliff-core/v2.2/cs01/xliff-core-v2.2-cs01-part1',
      '/xliff/xliff-core/v2.2/cs01/xliff-extended-v2.2-cs01-part2',
      '/odata/odata/v4.01/os/part1-protocol/odata-v4.01-os-part1-protocol',
      '/odata/odata/v4.01/os/part2-url-conventions/odata-v4.01-os-part2-url-conventions',
    ].map((path) => readOasisFile(path).id);
    expect(ids).toEqual([
      'MQTT-3.1.1',
      'MQTT-5.0',
      'XLIFF-CORE-2.2-PART1',
      'XLIFF-EXTENDED-2.2-PART2',
      'ODATA-4.01-PART1-PROTOCOL',
      'ODATA-4.01-PART2-URL-CONVENTIONS',
    ]);
  });
});

describe('stageStatus', () => {
  it.each([
    ['os', 'OASIS Standard'],
    ['cs02', 'Committee Specification 02'],
    ['csprd01', 'Committee Specification Draft 01'],
    ['cos01', 'Candidate OASIS Standard 01'],
    ['errata01', 'OASIS Standard incorporating Approved Errata 01'],
    ['errata', 'OASIS Standard incorporating Approved Errata'],
    ['cs', 'Committee Specification'],
  ])('calls %s "%s"', (stage, status) => {
    expect(stageStatus(stage)).toBe(status);
  });

  it('has no name for a word that is no stage', () => {
    expect(['latest', '2.0', 'CS02', ''].map(stageStatus)).toEqual(Array.from({ length: 4 }));
  });
});

describe('compareStages', () => {
  it('goes from the first draft to the corrected standard, and by number within a stage', () => {
    const order = [
      'csprd01',
      'csd02',
      'cs01',
      'cs02',
      'cs10',
      'cos01',
      'os',
      'errata01',
      'errata02',
    ];
    expect(order.toReversed().toSorted(compareStages)).toEqual(order);
    expect(order.toSorted(compareStages)).toEqual(order);
  });
});
