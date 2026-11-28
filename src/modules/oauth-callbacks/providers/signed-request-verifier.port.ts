/**
 * A provider-scoped, signed request from an OAuth provider's app-level
 * webhooks. The shape is normalized across providers so callers never need to
 * know which provider produced it:
 *
 *   subject  — the provider's own user id (e.g. Facebook's `user_id`). This is
 *              the only stable handle when the local account is gone.
 *   payload  — the decoded body, kept verbatim for auditing.
 *
 * Implementations own their provider's crypto (HMAC vs JWT vs JWS) and its
 * secret/config. Everything downstream is generic.
 */
export type SignedRequestVerification = {
  valid: boolean;
  subject: string | null;
  payload: Record<string, unknown>;
};

export interface SignedRequestVerifier {
  /** Registry key — the `:provider` path segment. */
  readonly provider: string;
  /** Throws BadRequest on a malformed request. */
  verify(raw: string): SignedRequestVerification;
}

/**
 * DI token for the list of registered verifiers. Add a verifier to the
 * module's `providers` and to this multi-provider array to support a new
 * provider — no controller, service or table change required.
 */
export const SIGNED_REQUEST_VERIFIERS = 'SIGNED_REQUEST_VERIFIERS';
