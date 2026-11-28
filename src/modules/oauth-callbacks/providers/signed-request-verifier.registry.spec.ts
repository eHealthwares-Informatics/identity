import { BadRequestException } from '@nestjs/common';
import { SignedRequestVerifierRegistry } from './signed-request-verifier.registry';
import type { SignedRequestVerifier } from './signed-request-verifier.port';

const stub = (provider: string): SignedRequestVerifier => ({
  provider,
  verify: () => ({ valid: true, subject: 'subject-1', payload: {} }),
});

describe('SignedRequestVerifierRegistry', () => {
  it('resolves a registered provider', () => {
    const registry = new SignedRequestVerifierRegistry([
      stub('facebook'),
      stub('google'),
    ]);

    expect(registry.get('google').provider).toBe('google');
    expect(registry.supported).toEqual(['facebook', 'google']);
  });

  it('rejects an unregistered provider and lists what is supported', () => {
    const registry = new SignedRequestVerifierRegistry([stub('facebook')]);

    expect(() => registry.get('myspace')).toThrow(BadRequestException);
    expect(() => registry.get('myspace')).toThrow(/facebook/);
  });
});
