import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { OAuthCallbacksModule } from '../oauth-callbacks/oauth-callbacks.module';
import { ProviderConnectionController } from './controllers/provider-connection.controller';
import { ProviderConnectionOrmEntity } from './entities/provider-connection.orm-entity';
import { ProviderConnectionService } from './services/provider-connection.service';

/**
 * Business grants captured through a provider's business login (Facebook
 * Login for Business / WhatsApp). Shares the signed-request verifiers with
 * the oauth-callbacks module — one place decides what a genuine provider
 * payload looks like.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([ProviderConnectionOrmEntity]),
    OAuthCallbacksModule,
    AuthModule,
  ],
  controllers: [ProviderConnectionController],
  providers: [ProviderConnectionService],
  exports: [ProviderConnectionService],
})
export class ProviderConnectionsModule {}
