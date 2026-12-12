import { InternalIdentitiesController } from './internal-identities.controller';

describe('InternalIdentitiesController.updatePhone', () => {
  it('delegates the user id, phone and organisation to the registry', async () => {
    const result = { userId: 'user-1', phone: '+2348030000000' };
    const registry = { updatePhone: jest.fn(async () => result) };
    const controller = new InternalIdentitiesController(registry as never);

    const response = await controller.updatePhone('user-1', {
      phone: '08030000000',
      organizationId: 'org-1',
    });

    expect(registry.updatePhone).toHaveBeenCalledWith({
      userId: 'user-1',
      phone: '08030000000',
      organizationId: 'org-1',
    });
    expect(response).toBe(result);
  });

  it('passes an omitted organisation through as undefined', async () => {
    const registry = { updatePhone: jest.fn(async () => ({})) };
    const controller = new InternalIdentitiesController(registry as never);

    await controller.updatePhone('user-1', { phone: '08030000000' });

    expect(registry.updatePhone).toHaveBeenCalledWith({
      userId: 'user-1',
      phone: '08030000000',
      organizationId: undefined,
    });
  });
});
