import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  SIGNED_REQUEST_VERIFIERS,
  SignedRequestVerifier,
} from './signed-request-verifier.port';

/**
 * Resolves the verifier for a `:provider` path segment. Adding a provider is
 * a module wiring change only — this registry, the service, the table and the
 * routes stay untouched.
 */
@Injectable()
export class SignedRequestVerifierRegistry {
  private readonly byProvider: Map<string, SignedRequestVerifier>;

  constructor(
    @Inject(SIGNED_REQUEST_VERIFIERS)
    verifiers: SignedRequestVerifier[],
  ) {
    this.byProvider = new Map(
      verifiers.map((verifier) => [verifier.provider, verifier]),
    );
  }

  /** Supported providers, for error messages and docs. */
  get supported(): string[] {
    return [...this.byProvider.keys()];
  }

  get(provider: string): SignedRequestVerifier {
    const verifier = this.byProvider.get(provider);
    if (!verifier) {
      throw new BadRequestException(
        `Unsupported provider "${provider}". Supported: ${this.supported.join(', ')}`,
      );
    }
    return verifier;
  }
}
