/**
 * The version of the recording consent text shown in the preflight (KAN-297). Change it together with the
 * text in the `consent` messages (en and vi); the API stores the version the Candidate accepted.
 */
export const CONSENT_VERSION = "2026-11-v1";

const keyFor = (userId: string) => `rolecue:recording-consent:${userId}`;

// In-memory fallback so blocked or cleared localStorage does not lose consent within the same tab.
const memoryConsent = new Map<string, string>();

/**
 * The tick happens in the preflight, the recording is uploaded after the interview, so the accepted
 * version is kept in this browser, per account, until the upload asks the API for its grant.
 */
export function rememberRecordingConsent(userId: string) {
  memoryConsent.set(userId, CONSENT_VERSION);
  try {
    window.localStorage.setItem(keyFor(userId), CONSENT_VERSION);
  } catch {
    // Storage blocked: in-memory fallback preserves consent for this session.
  }
}

export function forgetRecordingConsent(userId: string) {
  memoryConsent.delete(userId);
  try {
    window.localStorage.removeItem(keyFor(userId));
  } catch {
    // Nothing to forget.
  }
}

/** The version this account accepted in this browser, or undefined when none was. */
export function acceptedConsentVersion(userId: string): string | undefined {
  try {
    return (
      window.localStorage.getItem(keyFor(userId)) ?? memoryConsent.get(userId)
    );
  } catch {
    return memoryConsent.get(userId);
  }
}
