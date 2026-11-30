import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ProviderConnectionService } from './provider-connection.service';
import type { ProviderConnectionOrmEntity } from '../entities/provider-connection.orm-entity';

const SIGNED = 'sig.payload';

function makeRepo(seed: Partial<ProviderConnectionOrmEntity> = {}) {
  const store: ProviderConnectionOrmEntity[] = [];
  if (seed.providerUserId) {
    store.push({
      id: 'conn-1',
      provider: 'facebook',
      providerUserId: seed.providerUserId,
      organizationId: null,
      accessToken: 'old-token',
      grantedScopes: null,
      graphDomain: null,
      payload: null,
      status: 'active',
      tokenExpiresAt: null,
      lastConnectedAt: new Date('2026-01-01T00:00:00Z'),
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
      ...seed,
    } as ProviderConnectionOrmEntity);
  }

  return {
    findOne: jest.fn(async ({ where }: { where: Partial<ProviderConnectionOrmEntity> }) =>
      store.find(
        (row) =>
          (where.id === undefined || row.id === where.id) &&
          (where.provider === undefined || row.provider === where.provider) &&
          (where.providerUserId === undefined ||
            row.providerUserId === where.providerUserId),
      ) ?? null,
    ),
    find: jest.fn(async () => store),
    create: jest.fn((input: Partial<ProviderConnectionOrmEntity>) => ({
      ...input,
    }) as ProviderConnectionOrmEntity),
    save: jest.fn(async (row: ProviderConnectionOrmEntity) => {
      if (!row.id) {
        row.id = 'conn-new';
        store.push(row);
      }
      return row;
    }),
  };
}

function makeVerifiers(result: {
  valid: boolean;
  subject: string | null;
  payload?: Record<string, unknown>;
}) {
  return {
    get: jest.fn(() => ({
      provider: 'facebook',
      verify: jest.fn(() => ({
        valid: result.valid,
        subject: result.subject,
        payload: result.payload ?? {},
      })),
    })),
  } as never;
}

describe('ProviderConnectionService', () => {
  const dto = {
    accessToken: 'new-token',
    signedRequest: SIGNED,
    grantedScopes: 'whatsapp_business_management, whatsapp_business_messaging',
    expiresIn: 3600,
    organizationId: 'org-1',
  };

  it('stores the grant and never exposes the access token', async () => {
    const repo = makeRepo();
    const service = new ProviderConnectionService(
      repo as never,
      makeVerifiers({ valid: true, subject: 'fb-1' }),
    );

    const view = await service.upsert('facebook', dto);

    expect(view.provider_user_id).toBe('fb-1');
    expect(view.granted_scopes).toHaveLength(2);
    expect(view.token_expires_at).not.toBeNull();
    expect(JSON.stringify(view)).not.toContain('new-token');
    expect(repo.save).toHaveBeenCalled();
  });

  it('rejects a signed request that fails verification', async () => {
    const repo = makeRepo();
    const service = new ProviderConnectionService(
      repo as never,
      makeVerifiers({ valid: false, subject: 'fb-1' }),
    );

    await expect(service.upsert('facebook', dto)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('rejects a verified payload with no provider user id', async () => {
    const repo = makeRepo();
    const service = new ProviderConnectionService(
      repo as never,
      makeVerifiers({ valid: true, subject: null }),
    );

    await expect(service.upsert('facebook', dto)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('upserts on reconnect instead of creating a second grant', async () => {
    const repo = makeRepo({ providerUserId: 'fb-1' });
    const service = new ProviderConnectionService(
      repo as never,
      makeVerifiers({ valid: true, subject: 'fb-1' }),
    );

    const view = await service.upsert('facebook', dto);

    expect(view.id).toBe('conn-1');
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('404s for an unknown connection', async () => {
    const service = new ProviderConnectionService(
      makeRepo() as never,
      makeVerifiers({ valid: true, subject: 'fb-1' }),
    );

    await expect(service.findById('nope')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('revokes without deleting the row', async () => {
    const repo = makeRepo({ providerUserId: 'fb-1' });
    const service = new ProviderConnectionService(
      repo as never,
      makeVerifiers({ valid: true, subject: 'fb-1' }),
    );

    const view = await service.revoke('conn-1');

    expect(view.status).toBe('revoked');
    expect(repo.save).toHaveBeenCalled();
  });
});
