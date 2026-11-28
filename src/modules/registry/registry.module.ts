import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IdentityLinkEntity } from './entities/identity-link.entity';
import { IdentityOutboxEntity } from './entities/identity-outbox.entity';
import { IdentityRegistryService } from './services/identity-registry.service';
import { InternalIdentitiesController } from './controllers/internal-identities.controller';
import { InternalApiKeyGuard } from './guards/internal-api-key.guard';

/**
 * People/contact registry: per-organisation uniqueness for phone, email and
 * username across every module, plus the outbox that records claims.
 */
@Module({
  imports: [TypeOrmModule.forFeature([IdentityLinkEntity, IdentityOutboxEntity])],
  controllers: [InternalIdentitiesController],
  providers: [IdentityRegistryService, InternalApiKeyGuard],
  exports: [IdentityRegistryService],
})
export class RegistryModule {}
