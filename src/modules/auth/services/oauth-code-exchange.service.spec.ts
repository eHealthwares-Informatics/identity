import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OAuthCodeExchangeService } from './oauth-code-exchange.service';

const DTO = {
  code: 'auth-code-123',
  codeVerifier: 'v'.repeat(64),
  redirectUri: 'https://app.ehealthwares.com/auth/callback/google',
  channel: 'website' as const,
};

function config(values: Record<string, string>): ConfigService {
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService;
}

function websiteAuth() {
  return {
    oauthGoogleSignInForChannel: jest.fn(async () => ({ accessToken: 'jwt' })),
    oauthFacebookSignInForChannel: jest.fn(async () => ({ accessToken: 'jwt' })),
  };
}

describe('OAuthCodeExchangeService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('rejects Google without a PKCE verifier', async () => {
    const service = new OAuthCodeExchangeService(
      config({ GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret' }),
      websiteAuth() as never,
    );

    await expect(
      service.exchange('google', { ...DTO, codeVerifier: undefined }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('exchanges a Google code with the verifier and never returns provider tokens', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'google-access' }), { status: 200 }),
    );
    const auth = websiteAuth();
    const service = new OAuthCodeExchangeService(
      config({ GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret' }),
      auth as never,
    );

    const result = await service.exchange('google', DTO);

    const [, init] = fetchSpy.mock.calls[0];
    const body = new URLSearchParams(String(init?.body));
    expect(body.get('code_verifier')).toBe(DTO.codeVerifier);
    expect(body.get('client_secret')).toBe('gsecret');
    expect(body.get('redirect_uri')).toBe(DTO.redirectUri);
    expect(auth.oauthGoogleSignInForChannel).toHaveBeenCalledWith(
      { accessToken: 'google-access' },
      'website',
    );
    expect(result).toEqual({ accessToken: 'jwt' });
  });

  it('uses the per-app Facebook secret (FACEBOOK_APP_SECRETS) over the default', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'fb-access' }), { status: 200 }),
    );
    const auth = websiteAuth();
    const service = new OAuthCodeExchangeService(
      config({
        FACEBOOK_APP_ID: '3300',
        FACEBOOK_APP_SECRET: 'fallback',
        FACEBOOK_APP_SECRETS: '3300=app-secret,2570=other-secret',
      }),
      auth as never,
    );

    await service.exchange('facebook', { ...DTO, redirectUri: 'https://app.ehealthwares.com/auth/callback/facebook' });

    const [url] = fetchSpy.mock.calls[0];
    expect(String(url)).toContain('client_secret=app-secret');
    expect(String(url)).toContain('client_id=3300');
    expect(auth.oauthFacebookSignInForChannel).toHaveBeenCalledWith('fb-access', 'website');
  });

  it('maps a provider error response to 401 rather than leaking details', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }),
    );
    const service = new OAuthCodeExchangeService(
      config({ GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret' }),
      websiteAuth() as never,
    );

    await expect(service.exchange('google', DTO)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects an unsupported provider', async () => {
    const service = new OAuthCodeExchangeService(config({}), websiteAuth() as never);

    await expect(service.exchange('apple', DTO)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
