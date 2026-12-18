/// <reference types="node" />
import { createHmac } from 'crypto';

import {
  AUTH_USER_ID_TAG,
  pseudonymiseUserId,
  requesterLabel,
  scrubTelemetryIdentifiers,
  USER_HASH_PROPERTY
} from './telemetry-privacy';

describe('requesterLabel', () => {
  it('never includes the user identifier', () => {
    expect(requesterLabel({ session: { oid: 'some-oid' } })).toBe('a signed-in user');
    expect(requesterLabel({ session: {} })).toBe('anonymous');
    expect(requesterLabel({})).toBe('anonymous');
  });
});

const KEY = 'unit-test-key';
const OID = '6F1B2C3D-0000-4A5B-8C9D-ABCDEF012345';
const expectedHash = createHmac('sha256', KEY).update(OID.toLowerCase()).digest('hex').substring(0, 32);

describe('pseudonymiseUserId', () => {
  it('returns a stable 32-character keyed hash, case-insensitive on the input', () => {
    expect(pseudonymiseUserId(OID, KEY)).toBe(expectedHash);
    expect(pseudonymiseUserId(OID.toLowerCase(), KEY)).toBe(expectedHash);
    expect(expectedHash).toHaveLength(32);
  });

  it('returns undefined without a key or a user id', () => {
    expect(pseudonymiseUserId(OID, undefined)).toBeUndefined();
    expect(pseudonymiseUserId(OID, '')).toBeUndefined();
    expect(pseudonymiseUserId(undefined, KEY)).toBeUndefined();
    expect(pseudonymiseUserId('', KEY)).toBeUndefined();
  });
});

describe('scrubTelemetryIdentifiers', () => {
  it('replaces the session user with a hash and removes raw identifiers', () => {
    const envelope: any = {
      tags: {},
      data: {
        baseData: { properties: { authenticatedUser: OID, session: { oid: OID }, sessionId: 'abc', path: '/x' } }
      }
    };

    expect(scrubTelemetryIdentifiers(envelope, OID, KEY)).toBe(true);

    const props = envelope.data.baseData.properties;
    expect(props.authenticatedUser).toBeUndefined();
    expect(props.session).toBeUndefined();
    expect(props.sessionId).toBeUndefined();
    expect(props.path).toBe('/x');
    expect(props[USER_HASH_PROPERTY]).toBe(expectedHash);
    expect(envelope.tags[AUTH_USER_ID_TAG]).toBe(expectedHash);
    expect(JSON.stringify(envelope)).not.toContain(OID);
    expect(JSON.stringify(envelope).toLowerCase()).not.toContain(OID.toLowerCase());
  });

  it('uses the authenticatedUser property when there is no request session', () => {
    const envelope: any = { data: { baseData: { properties: { authenticatedUser: OID } } } };

    scrubTelemetryIdentifiers(envelope, undefined, KEY);

    expect(envelope.data.baseData.properties[USER_HASH_PROPERTY]).toBe(expectedHash);
    expect(envelope.tags[AUTH_USER_ID_TAG]).toBe(expectedHash);
  });

  it('still removes raw identifiers when no key is configured', () => {
    const envelope: any = {
      tags: { [AUTH_USER_ID_TAG]: 'stale' },
      data: { baseData: { properties: { authenticatedUser: OID, sessionId: 'abc' } } }
    };

    scrubTelemetryIdentifiers(envelope, OID, undefined);

    expect(JSON.stringify(envelope)).not.toContain(OID);
    expect(envelope.data.baseData.properties[USER_HASH_PROPERTY]).toBeUndefined();
    expect(envelope.tags[AUTH_USER_ID_TAG]).toBeUndefined();
  });

  it('leaves anonymous telemetry without any user identifier', () => {
    const envelope: any = { data: { baseData: { properties: { path: '/x' } } } };

    scrubTelemetryIdentifiers(envelope, undefined, KEY);

    expect(envelope.data.baseData.properties).toEqual({ path: '/x' });
    expect(envelope.tags).toBeUndefined();
  });

  it('ignores envelopes without base data', () => {
    expect(scrubTelemetryIdentifiers({} as any, OID, KEY)).toBe(true);
  });
});
