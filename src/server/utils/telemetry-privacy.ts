/// <reference types="node" />
import { createHmac } from 'crypto';

/**
 * Telemetry privacy helpers.
 *
 * Server telemetry must not carry raw user or session identifiers. Signed-in users are
 * represented by a keyed hash of their identity provider object ID, so usage can be
 * counted (users, activity over time) without storing the identifier itself.
 *
 * The key comes from ANALYTICS_HASH_KEY (a Key Vault reference in each environment).
 * When the key is missing, no user hash is produced, but raw identifiers are still removed.
 */

const RAW_IDENTIFIER_PROPERTIES = ['authenticatedUser', 'session', 'sessionId'] as const;
export const USER_HASH_PROPERTY = 'userHash';
export const AUTH_USER_ID_TAG = 'ai.user.authUserId';

export function pseudonymiseUserId(userId: unknown, key: string | undefined): string | undefined {
  if (!key || typeof userId !== 'string' || userId.length === 0) {
    return undefined;
  }
  return createHmac('sha256', key).update(userId.toLowerCase()).digest('hex').substring(0, 32);
}

/** Who made the request, for log messages, without exposing the user identifier. */
export function requesterLabel(req: { session?: object }): string {
  return (req?.session as { oid?: unknown } | undefined)?.oid ? 'a signed-in user' : 'anonymous';
}

/**
 * Replaces raw identifiers in a telemetry envelope with a keyed hash.
 * Returns true so it can be used directly as an Application Insights telemetry processor.
 */
export function scrubTelemetryIdentifiers(
  envelope: { tags?: Record<string, string>; data?: { baseData?: { properties?: Record<string, any> } } },
  sessionUserId: unknown,
  key: string | undefined
): boolean {
  const baseData = envelope?.data?.baseData;
  if (!baseData) {
    return true;
  }

  const properties: Record<string, any> = baseData.properties ?? {};
  const userId = typeof sessionUserId === 'string' && sessionUserId ? sessionUserId : properties['authenticatedUser'];
  const userHash = pseudonymiseUserId(userId, key);

  for (const name of RAW_IDENTIFIER_PROPERTIES) {
    delete properties[name];
  }

  if (userHash) {
    properties[USER_HASH_PROPERTY] = userHash;
    envelope.tags = { ...(envelope.tags ?? {}), [AUTH_USER_ID_TAG]: userHash };
  } else if (envelope.tags) {
    delete envelope.tags[AUTH_USER_ID_TAG];
  }

  baseData.properties = properties;
  return true;
}
