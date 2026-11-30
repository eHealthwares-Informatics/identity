import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SignedRequestVerifierRegistry } from '../../oauth-callbacks/providers/signed-request-verifier.registry';
import { CreateProviderConnectionDto } from '../dto/create-provider-connection.dto';
import {
  ProviderConnectionOrmEntity,
  ProviderConnectionStatus,
} from '../entities/provider-connection.orm-entity';

/** API view — never includes the access token. */
export type ProviderConnectionView = {
  id: string;
  provider: string;
  provider_user_id: string;
  organization_id: string | null;
  granted_scopes: string[];
  graph_domain: string | null;
  status: ProviderConnectionStatus;
  token_expires_at: string | null;
  last_connected_at: string;
};

/**
 * Stores business grants (Facebook Login for Business → WhatsApp assets).
 *
 * Deliberately separate from user sessions: these tokens identify a company's
 * assets, not a person, and must never be exchanged for a JWT. Reconnecting
 * upserts by (provider, provider user id) so a company has one live grant.
 */
@Injectable()
export class ProviderConnectionService {
  private readonly logger = new Logger(ProviderConnectionService.name);

  constructor(
    @InjectRepository(ProviderConnectionOrmEntity)
    private readonly repository: Repository<ProviderConnectionOrmEntity>,
    private readonly verifiers: SignedRequestVerifierRegistry,
  ) {}

  async upsert(
    provider: string,
    dto: CreateProviderConnectionDto,
  ): Promise<ProviderConnectionView> {
    const { valid, subject, payload } = this.verifiers
      .get(provider)
      .verify(dto.signedRequest);

    if (!valid || !subject) {
      throw new ForbiddenException('Invalid signed request signature');
    }

    const existing = await this.repository.findOne({
      where: { provider, providerUserId: subject },
    });

    const expiresAt = dto.expiresIn
      ? new Date(Date.now() + dto.expiresIn * 1000)
      : null;

    const row = existing ?? this.repository.create();
    row.provider = provider;
    row.providerUserId = subject;
    row.organizationId = dto.organizationId ?? existing?.organizationId ?? null;
    row.accessToken = dto.accessToken;
    row.grantedScopes = dto.grantedScopes?.trim() || null;
    row.graphDomain = dto.graphDomain ?? null;
    row.payload = payload;
    row.status = 'active';
    row.tokenExpiresAt = expiresAt;
    row.lastConnectedAt = new Date();

    const saved = await this.repository.save(row);
    this.logger.log(
      `Provider connection ${existing ? 'refreshed' : 'created'}: provider=${provider} subject=${subject} org=${saved.organizationId ?? 'none'} id=${saved.id}`,
    );

    return toView(saved);
  }

  async findById(id: string): Promise<ProviderConnectionView> {
    const row = await this.repository.findOne({ where: { id } });
    if (!row) {
      throw new NotFoundException('Unknown provider connection');
    }
    return toView(row);
  }

  /** Active connections for one organisation (used by the WhatsApp job). */
  async listForOrganization(
    organizationId: string,
    provider?: string,
  ): Promise<ProviderConnectionView[]> {
    const rows = await this.repository.find({
      where: {
        organizationId,
        status: 'active',
        ...(provider ? { provider } : {}),
      },
      order: { lastConnectedAt: 'DESC' },
    });
    return rows.map(toView);
  }

  /** Mark a grant unusable without deleting the audit trail. */
  async revoke(id: string): Promise<ProviderConnectionView> {
    const row = await this.repository.findOne({ where: { id } });
    if (!row) {
      throw new NotFoundException('Unknown provider connection');
    }
    row.status = 'revoked';
    return toView(await this.repository.save(row));
  }
}

function toView(row: ProviderConnectionOrmEntity): ProviderConnectionView {
  return {
    id: row.id,
    provider: row.provider,
    provider_user_id: row.providerUserId,
    organization_id: row.organizationId,
    granted_scopes: (row.grantedScopes ?? '')
      .split(',')
      .map((scope) => scope.trim())
      .filter(Boolean),
    graph_domain: row.graphDomain,
    status: row.status,
    token_expires_at: row.tokenExpiresAt
      ? row.tokenExpiresAt.toISOString()
      : null,
    last_connected_at: row.lastConnectedAt.toISOString(),
  };
}
