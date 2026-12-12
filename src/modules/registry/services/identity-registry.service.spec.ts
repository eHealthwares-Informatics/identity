import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { IdentityRegistryService } from './identity-registry.service';

const USER_ROW = {
  id: 'user-1',
  username: 'jane.doe',
  email: 'jane@example.test',
  phone: null,
  first_name: 'Jane',
  last_name: 'Doe',
  organization_id: 'org-1',
  is_active: true,
};

const LINKS = [
  {
    id: 'link-1',
    organizationId: 'org-1',
    userId: 'user-1',
    module: 'conversation',
    artifactType: 'participant',
    artifactId: 'participant-1',
  },
];

function makeService(options: {
  user?: typeof USER_ROW | null;
  roleRows?: Array<{ code: string }>;
}) {
  const dataSource = {
    query: jest.fn(async (sql: string, _params?: unknown[]) => {
      if (sql.includes('from users')) {
        return options.user === null ? [] : [options.user ?? USER_ROW];
      }
      if (sql.includes('user_roles')) return options.roleRows ?? [];
      return [];
    }),
  };
  const links = { find: jest.fn(async () => LINKS) };
  const outbox = { create: jest.fn(), save: jest.fn() };

  const service = new IdentityRegistryService(
    links as never,
    outbox as never,
    dataSource as never,
  );
  return { service, dataSource, links };
}

describe('IdentityRegistryService.person', () => {
  it('returns the person with their role codes and links', async () => {
    const { service, dataSource, links } = makeService({
      roleRows: [{ code: 'admin' }, { code: 'patient' }],
    });

    const person = await service.person('user-1');

    expect(person).toEqual({
      user: USER_ROW,
      roles: ['admin', 'patient'],
      links: LINKS,
    });
    expect(links.find).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      order: { createdAt: 'ASC' },
    });

    const roleQuery = dataSource.query.mock.calls.find(([sql]) =>
      String(sql).includes('user_roles'),
    );
    expect(roleQuery?.[0]).toContain('join roles r on r.id = ur.role_id');
    expect(roleQuery?.[1]).toEqual(['user-1']);
  });

  it('defaults roles to an empty array when the person has none', async () => {
    const { service } = makeService({ roleRows: [] });

    const person = await service.person('user-1');

    expect(person.roles).toEqual([]);
    expect(person.user).toEqual(USER_ROW);
    expect(person.links).toEqual(LINKS);
  });

  it('still throws when the person does not exist', async () => {
    const { service } = makeService({ user: null });

    await expect(service.person('missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('IdentityRegistryService.updatePhone', () => {
  const PERSON = {
    id: 'user-1',
    organization_id: 'org-1',
    phone: '+2348030000000',
  };

  function makeUpdatePhoneService(options: {
    user?: typeof PERSON | null;
    clash?: { id: string } | null;
  }) {
    const dataSource = {
      query: jest.fn(async (sql: string, _params?: unknown[]) => {
        if (sql.includes('update users')) return [];
        if (sql.includes('phone = $2')) {
          return options.clash ? [options.clash] : [];
        }
        if (sql.includes('from users')) {
          return options.user === null ? [] : [options.user ?? PERSON];
        }
        return [];
      }),
    };
    const links = { find: jest.fn(), findOne: jest.fn(), save: jest.fn() };
    const outbox = { create: jest.fn(), save: jest.fn() };

    const service = new IdentityRegistryService(
      links as never,
      outbox as never,
      dataSource as never,
    );
    return { service, dataSource };
  }

  it('normalises the phone and updates the person', async () => {
    const { service, dataSource } = makeUpdatePhoneService({});

    const result = await service.updatePhone({
      userId: 'user-1',
      phone: '0803 000 0000',
      organizationId: 'org-1',
    });

    expect(result).toEqual({ userId: 'user-1', phone: '+2348030000000' });
    const update = dataSource.query.mock.calls.find(([sql]) =>
      String(sql).includes('update users'),
    );
    expect(update?.[1]).toEqual(['user-1', '+2348030000000']);
  });

  it('rejects a phone already held by another person in the organisation', async () => {
    const { service, dataSource } = makeUpdatePhoneService({
      clash: { id: 'user-2' },
    });

    await expect(
      service.updatePhone({ userId: 'user-1', phone: '08030000000' }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(
      dataSource.query.mock.calls.some(([sql]) =>
        String(sql).includes('update users'),
      ),
    ).toBe(false);
  });

  it('returns not found when the person does not exist', async () => {
    const { service } = makeUpdatePhoneService({ user: null });

    await expect(
      service.updatePhone({ userId: 'missing', phone: '08030000000' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('hides a person from another organisation behind not found', async () => {
    const { service, dataSource } = makeUpdatePhoneService({});

    await expect(
      service.updatePhone({
        userId: 'user-1',
        phone: '08030000000',
        organizationId: 'org-2',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(
      dataSource.query.mock.calls.some(([sql]) => String(sql).includes('phone = $2')),
    ).toBe(false);
  });

  it('rejects an empty phone', async () => {
    const { service, dataSource } = makeUpdatePhoneService({});

    await expect(
      service.updatePhone({ userId: 'user-1', phone: '   ' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(dataSource.query).not.toHaveBeenCalled();
  });
});
