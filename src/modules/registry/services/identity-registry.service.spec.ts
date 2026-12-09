import { NotFoundException } from '@nestjs/common';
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
