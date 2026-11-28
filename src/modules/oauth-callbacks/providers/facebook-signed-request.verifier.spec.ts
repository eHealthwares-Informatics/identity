import { BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import { FacebookSignedRequestVerifier } from './facebook-signed-request.verifier';

const APP_SECRET = 'test-app-secret';

function configWith(secret: string | undefined, secrets?: string): ConfigService {
  return {
    get: (key: string) => {
      if (key === 'FACEBOOK_APP_SECRET') {
        return secret;
      }
      if (key === 'FACEBOOK_APP_SECRETS') {
        return secrets;
      }
      return undefined;
    },
  } as unknown as ConfigService;
}

function base64url(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url');
}

/** Builds a signed_request exactly the way Meta does. */
function sign(payload: Record<string, unknown>, secret = APP_SECRET): string {
  const encodedPayload = base64url(JSON.stringify(payload));
  const signature = createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');
  return `${signature}.${encodedPayload}`;
}

describe('FacebookSignedRequestVerifier', () => {
  let verifier: FacebookSignedRequestVerifier;

  beforeEach(() => {
    verifier = new FacebookSignedRequestVerifier(configWith(APP_SECRET));
  });

  it('is registered under the facebook provider key', () => {
    expect(verifier.provider).toBe('facebook');
  });

  it('accepts a signature produced with the app secret and exposes the subject', () => {
    const result = verifier.verify(
      sign({ user_id: 'fb-1', algorithm: 'HMAC-SHA256' }),
    );

    expect(result.valid).toBe(true);
    expect(result.subject).toBe('fb-1');
    expect(result.payload.algorithm).toBe('HMAC-SHA256');
  });

  it('leaves the subject null when the payload has no user_id', () => {
    const result = verifier.verify(sign({ issued_at: 1 }));

    expect(result.valid).toBe(true);
    expect(result.subject).toBeNull();
  });

  it('flags a payload that was altered after signing', () => {
    const [signature] = sign({ user_id: 'fb-3' }).split('.');
    const tampered = base64url(JSON.stringify({ user_id: 'someone-else' }));

    const result = verifier.verify(`${signature}.${tampered}`);

    expect(result.valid).toBe(false);
    expect(result.subject).toBe('someone-else');
  });

  it('flags a signature made with a different secret', () => {
    const result = verifier.verify(
      sign({ user_id: 'fb-4' }, 'not-the-app-secret'),
    );

    expect(result.valid).toBe(false);
  });

  it('rejects a value without both parts', () => {
    expect(() => verifier.verify('onlyonesegment')).toThrow(BadRequestException);
    expect(() => verifier.verify('')).toThrow(BadRequestException);
  });

  it('rejects a payload that is not JSON', () => {
    const encodedPayload = base64url('not json');
    const signature = createHmac('sha256', APP_SECRET)
      .update(encodedPayload)
      .digest('base64url');

    expect(() => verifier.verify(`${signature}.${encodedPayload}`)).toThrow(
      BadRequestException,
    );
  });

  it('fails closed when the app secret is missing', () => {
    const unconfigured = new FacebookSignedRequestVerifier(
      configWith(undefined),
    );

    expect(() => unconfigured.verify(sign({ user_id: 'fb-5' }))).toThrow(
      InternalServerErrorException,
    );
  });

  describe('multiple apps', () => {
    const CUSTOMER_APP = '3300404383492327';
    const BUSINESS_APP = '2570082400184120';
    const CUSTOMER_SECRET = 'customer-secret';
    const BUSINESS_SECRET = 'business-secret';
    const multi = () =>
      new FacebookSignedRequestVerifier(
        configWith(undefined, `${CUSTOMER_APP}=${CUSTOMER_SECRET},${BUSINESS_APP}=${BUSINESS_SECRET}`),
      );

    it('verifies with the secret of the app named in the payload', () => {
      const result = multi().verify(
        sign({ user_id: 'fb-6', app_id: CUSTOMER_APP }, CUSTOMER_SECRET),
      );

      expect(result.valid).toBe(true);
      expect(result.subject).toBe('fb-6');
    });

    it('rejects a request signed with another app’s secret', () => {
      const result = multi().verify(
        sign({ user_id: 'fb-7', app_id: CUSTOMER_APP }, BUSINESS_SECRET),
      );

      expect(result.valid).toBe(false);
    });

    it('still accepts newline-separated configuration', () => {
      const verifier = new FacebookSignedRequestVerifier(
        configWith(undefined, `${CUSTOMER_APP}=${CUSTOMER_SECRET}\n${BUSINESS_APP}=${BUSINESS_SECRET}`),
      );

      expect(
        verifier.verify(sign({ app_id: BUSINESS_APP }, BUSINESS_SECRET)).valid,
      ).toBe(true);
    });
  });
});
