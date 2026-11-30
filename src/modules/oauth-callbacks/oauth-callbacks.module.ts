import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OAuthCallbackController } from './controllers/oauth-callback.controller';
import { ProviderDataRequestOrmEntity } from './entities/provider-data-request.orm-entity';
import { FacebookSignedRequestVerifier } from './providers/facebook-signed-request.verifier';
import { SignedRequestVerifierRegistry } from './providers/signed-request-verifier.registry';
import { SIGNED_REQUEST_VERIFIERS } from './providers/signed-request-verifier.port';
import { OAuthCallbackService } from './services/oauth-callback.service';

/**
 * App-level OAuth provider callbacks (deauthorize / data deletion) for every
 * provider. Self-contained: requests are authenticated by the provider's
 * signed payload, so no JWT/auth module is involved.
 *
 * To support a new provider:
 *   1. implement `SignedRequestVerifier` (its own crypto + secret config),
 *   2. add it to `providers` below,
 *   3. append it to the `SIGNED_REQUEST_VERIFIERS` useFactory array.
 * Routes, table and service are already generic.
 */
@Module({
  imports: [TypeOrmModule.forFeature([ProviderDataRequestOrmEntity])],
  controllers: [OAuthCallbackController],
  providers: [
    OAuthCallbackService,
    SignedRequestVerifierRegistry,
    FacebookSignedRequestVerifier,
    {
      provide: SIGNED_REQUEST_VERIFIERS,
      inject: [FacebookSignedRequestVerifier],
      useFactory: (facebook: FacebookSignedRequestVerifier) => [facebook],
    },
  ],
  exports: [OAuthCallbackService, SignedRequestVerifierRegistry],
})
export class OAuthCallbacksModule {}
