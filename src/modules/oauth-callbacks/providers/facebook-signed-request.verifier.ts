import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type {
  SignedRequestVerification,
  SignedRequestVerifier,
} from './signed-request-verifier.port';

/**
 * Facebook / Meta `signed_request`:
 *
 *   base64url(HMAC-SHA256(payload, app_secret)) "." base64url(payload)
 *
 * Multiple apps share this provider (the customer app and the business app),
 * each with its own secret. The payload's `app_id` selects the secret; the
 * signature is still the gate — a forged `app_id` only picks the wrong key and
 * fails verification. Comparison is constant-time.
 */
@Injectable()
export class FacebookSignedRequestVerifier implements SignedRequestVerifier {
  readonly provider = 'facebook';

  private readonly logger = new Logger(FacebookSignedRequestVerifier.name);

  constructor(private readonly configService: ConfigService) {}

  verify(raw: string): SignedRequestVerification {
    if (!raw) {
      throw new BadRequestException('signed_request is required');
    }

    const parts = raw.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new BadRequestException(
        'signed_request must be "<signature>.<payload>"',
      );
    }

    const [encodedSignature, encodedPayload] = parts;

    let provided: Buffer;
    try {
      provided = Buffer.from(encodedSignature, 'base64url');
    } catch {
      throw new BadRequestException('signed_request signature is not base64url');
    }

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(
        Buffer.from(encodedPayload, 'base64url').toString('utf8'),
      ) as Record<string, unknown>;
    } catch {
      throw new BadRequestException('signed_request payload is not JSON');
    }

    // Decoding before verifying is safe: nothing is trusted until the HMAC
    // matches, and `app_id` only selects which configured key to use.
    const expected = createHmac('sha256', this.secretFor(payload.app_id))
      .update(encodedPayload)
      .digest();

    const valid =
      provided.length === expected.length && timingSafeEqual(provided, expected);

    return { valid, subject: subjectOf(payload), payload };
  }

  /**
   * Secret for the app that signed the request.
   *
   * `FACEBOOK_APP_SECRETS` holds per-app secrets (`appId=secret`, comma or
   * newline separated); `FACEBOOK_APP_SECRET` remains the fallback/default.
   * Fails closed — an unset secret is a misconfiguration, never a reason to
   * accept a request.
   */
  private secretFor(appId: unknown): string {
    const byApp = this.secretsByAppId();
    if (typeof appId === 'string') {
      const secret = byApp.get(appId);
      if (secret) {
        return secret;
      }
    }

    const fallback = this.configService
      .get<string>('FACEBOOK_APP_SECRET')
      ?.trim();
    if (fallback) {
      return fallback;
    }

    this.logger.error(
      `No Facebook app secret configured for app_id=${String(appId)} — refusing callback`,
    );
    throw new InternalServerErrorException(
      'Facebook app secret is not configured',
    );
  }

  private secretsByAppId(): Map<string, string> {
    const raw = this.configService
      .get<string>('FACEBOOK_APP_SECRETS')
      ?.trim();
    const map = new Map<string, string>();
    if (!raw) {
      return map;
    }

    for (const entry of raw.split(/[\n,]+/)) {
      const [appId, ...rest] = entry.split('=');
      const secret = rest.join('=').trim();
      if (appId?.trim() && secret) {
        map.set(appId.trim(), secret);
      }
    }
    return map;
  }
}

function subjectOf(payload: Record<string, unknown>): string | null {
  return typeof payload.user_id === 'string' ? payload.user_id : null;
}
