import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OAuthCodeExchangeDto } from '../dto/oauth-code-exchange.dto';
import type { WebsiteAuthResult } from './website-auth.service';
import { WebsiteAuthService } from './website-auth.service';

/** Providers supported by the authorization-code + PKCE flow. */
export type CodeExchangeProvider = 'google' | 'facebook';

const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const FACEBOOK_TOKEN_ENDPOINT = 'https://graph.facebook.com/v23.0/oauth/access_token';

/**
 * Authorization-code + PKCE exchange (confidential client).
 *
 * The browser only ever holds a one-time `code` and the PKCE verifier it
 * generated. Identity performs the token request with the app secret and the
 * verifier, then verifies the resulting identity exactly like the popup flows
 * (`/auth/website/google|facebook`) and mints our own JWT pair.
 *
 * PKCE support differs per provider:
 *  - Google: supported — `code_verifier` is mandatory here.
 *  - Facebook: Meta's web OAuth does not accept `code_verifier`; PKCE there is
 *    a mobile-SDK feature. The exchange is still code-based and server-side,
 *    so the browser never receives a provider token.
 */
@Injectable()
export class OAuthCodeExchangeService {
  private readonly logger = new Logger(OAuthCodeExchangeService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly websiteAuthService: WebsiteAuthService,
  ) {}

  async exchange(
    provider: string,
    dto: OAuthCodeExchangeDto,
  ): Promise<WebsiteAuthResult> {
    switch (provider) {
      case 'google':
        return this.exchangeGoogle(dto);
      case 'facebook':
        return this.exchangeFacebook(dto);
      default:
        throw new BadRequestException(
          `Unsupported provider "${provider}". Supported: google, facebook`,
        );
    }
  }

  private async exchangeGoogle(
    dto: OAuthCodeExchangeDto,
  ): Promise<WebsiteAuthResult> {
    if (!dto.codeVerifier) {
      throw new BadRequestException(
        'codeVerifier is required for Google (PKCE).',
      );
    }

    const [clientId, clientSecret] = this.requiredPair(
      'GOOGLE_CLIENT_ID',
      'GOOGLE_CLIENT_SECRET',
    );

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code: dto.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: dto.redirectUri,
      code_verifier: dto.codeVerifier,
    });

    const token = await this.postForm(GOOGLE_TOKEN_ENDPOINT, body, 'Google');
    return this.websiteAuthService.oauthGoogleSignInForChannel(
      { accessToken: token.access_token },
      dto.channel ?? 'website',
    );
  }

  private async exchangeFacebook(
    dto: OAuthCodeExchangeDto,
  ): Promise<WebsiteAuthResult> {
    const appId = this.configService.get<string>('FACEBOOK_APP_ID')?.trim();
    if (!appId) {
      throw new InternalServerErrorException(
        'FACEBOOK_APP_ID is not configured',
      );
    }

    const params = new URLSearchParams({
      client_id: appId,
      client_secret: this.facebookSecret(appId),
      redirect_uri: dto.redirectUri,
      code: dto.code,
    });

    const token = await this.postForm(
      `${FACEBOOK_TOKEN_ENDPOINT}?${params.toString()}`,
      undefined,
      'Facebook',
    );
    return this.websiteAuthService.oauthFacebookSignInForChannel(
      token.access_token,
      dto.channel ?? 'website',
    );
  }

  /**
   * Facebook app secret for the app whose id we are exchanging with.
   * `FACEBOOK_APP_SECRETS` wins (per-app, `appId=secret`), else the default.
   */
  private facebookSecret(appId: string): string {
    const map = this.configService.get<string>('FACEBOOK_APP_SECRETS')?.trim();
    if (map) {
      for (const entry of map.split(/[\n,]+/)) {
        const [id, ...rest] = entry.split('=');
        const secret = rest.join('=').trim();
        if (id?.trim() === appId && secret) {
          return secret;
        }
      }
    }

    const fallback = this.configService
      .get<string>('FACEBOOK_APP_SECRET')
      ?.trim();
    if (fallback) {
      return fallback;
    }

    throw new InternalServerErrorException(
      `No Facebook app secret configured for app ${appId}`,
    );
  }

  private requiredPair(
    idKey: string,
    secretKey: string,
  ): [string, string] {
    const id = this.configService.get<string>(idKey)?.trim();
    const secret = this.configService.get<string>(secretKey)?.trim();
    if (!id || !secret) {
      throw new InternalServerErrorException(
        `${idKey}/${secretKey} are not configured`,
      );
    }
    return [id, secret];
  }

  /** Token request. Never logs the code, verifier or secret. */
  private async postForm(
    url: string,
    body: URLSearchParams | undefined,
    providerLabel: string,
  ): Promise<{ access_token: string }> {
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: body
          ? { 'content-type': 'application/x-www-form-urlencoded' }
          : undefined,
        body: body?.toString(),
      });
    } catch (error) {
      this.logger.warn(`${providerLabel} token exchange failed: ${String(error)}`);
      throw new UnauthorizedException(`${providerLabel} token exchange failed`);
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      this.logger.warn(
        `${providerLabel} token exchange rejected (${response.status}): ${detail.slice(0, 200)}`,
      );
      throw new UnauthorizedException(`Invalid ${providerLabel} authorization code`);
    }

    const data = (await response.json().catch(() => null)) as
      | { access_token?: unknown }
      | null;
    const accessToken = typeof data?.access_token === 'string' ? data.access_token : '';
    if (!accessToken) {
      throw new UnauthorizedException(`${providerLabel} returned no access token`);
    }

    return { access_token: accessToken };
  }
}
