import { ConflictException } from '@nestjs/common';
import { RegisterUseCase } from './register.use-case';
import { User } from '../../users/domains/user.entity';

const ROLE = { id: 'role-1', code: 'website_user' };
const DEFAULT_ORG = 'df3b4afd-9955-4617-9a82-264cc73dd8b2';

function makeUseCase(options: {
  byEmail?: User | null;
  byPhone?: User | null;
  byUsername?: User | null;
  passwordMatches?: boolean;
} = {}) {
  const userRepository = {
    findByEmail: jest.fn().mockResolvedValue(options.byEmail ?? null),
    findByPhone: jest.fn().mockResolvedValue(options.byPhone ?? null),
    findByUsername: jest.fn().mockResolvedValue(options.byUsername ?? null),
    update: jest.fn(async (user: User) => user),
    create: jest.fn(async (user: User) => user),
  };
  const roleRepository = {
    listByCodes: jest.fn(async (codes: string[]) =>
      codes.map((code) => ({ ...ROLE, code })),
    ),
  };
  const passwordHasher = {
    hash: jest.fn().mockResolvedValue('hashed-password'),
    verify: jest.fn().mockResolvedValue(options.passwordMatches ?? false),
    needsRehash: jest.fn().mockReturnValue(false),
  };
  const loginUseCase = {
    execute: jest.fn().mockResolvedValue({ accessToken: 'token' }),
  };
  const signupVerificationService = {
    consume: jest.fn(),
  };
  const conversationClient = {
    createParticipant: jest.fn().mockResolvedValue(undefined),
  };
  const useCase = new RegisterUseCase(
    userRepository as never,
    roleRepository as never,
    passwordHasher as never,
    loginUseCase as never,
    signupVerificationService as never,
    conversationClient as never,
  );
  return {
    useCase,
    userRepository,
    passwordHasher,
    loginUseCase,
    conversationClient,
  };
}

function shadowUser(overrides: {
  username?: string;
  passwordHash?: string;
  isActive?: boolean;
  phone?: string;
  email?: string;
} = {}) {
  return new User(
    'shadow-1',
    DEFAULT_ORG,
    null,
    overrides.username ?? 'person_1798141958003',
    overrides.passwordHash ?? '',
    overrides.isActive ?? false,
    [],
    [],
    overrides.phone,
    overrides.email,
    null,
    { firstName: 'Old', lastName: 'Name' },
  );
}

const payload = {
  username: 'john.doe',
  email: 'john@example.com',
  phone: '08030000000',
  password: 'secret1',
  firstName: 'John',
  lastName: 'Doe',
};

describe('RegisterUseCase', () => {
  it('claims an inactive shadow user matched by phone and updates all details', async () => {
    const shadow = shadowUser({ phone: '+2348030000000' });
    const { useCase, userRepository } = makeUseCase({ byPhone: shadow });

    await useCase.execute(payload as never);

    expect(userRepository.update).toHaveBeenCalledTimes(1);
    const saved = userRepository.update.mock.calls[0][0] as User;
    expect(saved.id).toBe('shadow-1');
    expect(saved.username).toBe('john.doe');
    expect(saved.email).toBe('john@example.com');
    expect(saved.phone).toBe('08030000000');
    expect(saved.passwordHash).toBe('hashed-password');
    expect(saved.isActive).toBe(true);
    expect(saved.profile).toMatchObject({ firstName: 'John', lastName: 'Doe' });
    expect(userRepository.create).not.toHaveBeenCalled();
  });

  it('claims an inactive shadow user matched by email and fills missing phone/name', async () => {
    const shadow = shadowUser({ email: 'john@example.com' });
    const { useCase, userRepository } = makeUseCase({ byEmail: shadow });

    await useCase.execute(payload as never);

    const saved = userRepository.update.mock.calls[0][0] as User;
    expect(saved.id).toBe('shadow-1');
    expect(saved.username).toBe('john.doe');
    expect(saved.phone).toBe('08030000000');
    expect(saved.profile).toMatchObject({ firstName: 'John', lastName: 'Doe' });
  });

  it('rejects an active duplicate email with 409', async () => {
    const active = shadowUser({
      username: 'johnny',
      passwordHash: 'hashed',
      isActive: true,
      email: 'john@example.com',
    });
    const { useCase } = makeUseCase({ byEmail: active });

    await expect(useCase.execute(payload as never)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('rejects an active duplicate phone with 409', async () => {
    const active = shadowUser({
      username: 'johnny',
      passwordHash: 'hashed',
      isActive: true,
      phone: '+2348030000000',
    });
    const { useCase } = makeUseCase({ byPhone: active });

    await expect(useCase.execute(payload as never)).rejects.toThrow(
      'Phone number already registered. Please sign in instead.',
    );
  });

  it('upserts an existing active account when the password matches', async () => {
    const active = shadowUser({
      username: 'old.username',
      passwordHash: 'existing-hash',
      isActive: true,
      phone: '+2348099999999',
      email: 'john@example.com',
    });
    const { useCase, userRepository } = makeUseCase({
      byEmail: active,
      passwordMatches: true,
    });

    await useCase.execute(payload as never);

    expect(userRepository.create).not.toHaveBeenCalled();
    const saved = userRepository.update.mock.calls[0][0] as User;
    expect(saved.id).toBe('shadow-1');
    expect(saved.username).toBe('john.doe');
    expect(saved.phone).toBe('08030000000');
    expect(saved.profile).toMatchObject({ firstName: 'John', lastName: 'Doe' });
  });

  it.each([
    ['Nigeria — MBBS', 'doctor', 'doctor'],
    ['Nigeria — RN', 'nurse', 'nurse'],
    ['Nigeria — PharmD', 'pharmacist', 'agent'],
    ['BMLS', 'lis_technician', 'agent'],
  ])(
    'assigns the profession role from certification %s',
    async (qualification, expectedRole, participantRole) => {
      const { useCase, userRepository, conversationClient } = makeUseCase();

      await useCase.execute({
        ...payload,
        qualification,
        certifications: [{ qualification, type: 'other' }],
        pictureUrl: 'https://cdn.example.com/avatar.png',
      } as never);

      const created = userRepository.create.mock.calls[0][0] as User;
      expect(created.roleCodes).toEqual([expectedRole]);
      expect(conversationClient.createParticipant).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: {
            role: participantRole,
            pictureUrl: 'https://cdn.example.com/avatar.png',
          },
        }),
      );
    },
  );

  it('derives the profession from the EMR clinicalProfession field', async () => {
    const { useCase, userRepository } = makeUseCase();

    await useCase.execute({
      ...payload,
      clinicalProfession: 'Laboratory Technician',
    } as never);

    const created = userRepository.create.mock.calls[0][0] as User;
    expect(created.roleCodes).toEqual(['lis_technician']);
  });

  it('falls back to website_user when no profession can be determined', async () => {
    const { useCase, userRepository } = makeUseCase();

    await useCase.execute({
      ...payload,
      certifications: [{ qualification: 'BSc' }],
    } as never);

    const created = userRepository.create.mock.calls[0][0] as User;
    expect(created.roleCodes).toEqual(['website_user']);
  });

  it('persists a supplied display picture pictureUrl and keeps it on later upserts', async () => {
    const { useCase, userRepository } = makeUseCase();

    await useCase.execute({
      ...payload,
      pictureUrl: 'https://cdn.example.com/avatar.png',
    } as never);

    const created = userRepository.create.mock.calls[0][0] as User;
    expect(created.profile.pictureUrl).toBe('https://cdn.example.com/avatar.png');
  });

  it('clears the display picture when pictureUrl is sent as an empty string', async () => {
    const active = shadowUser({
      username: 'john.doe',
      passwordHash: 'existing-hash',
      isActive: true,
      email: 'john@example.com',
    });
    active.profile = { ...active.profile, pictureUrl: 'https://cdn.example.com/old.png' };
    const { useCase, userRepository } = makeUseCase({
      byEmail: active,
      passwordMatches: true,
    });

    await useCase.execute({ ...payload, pictureUrl: '   ' } as never);

    const saved = userRepository.update.mock.calls[0][0] as User;
    expect(saved.profile.pictureUrl).toBeNull();
  });

  it('creates a new user when neither email nor phone exists', async () => {
    const { useCase, userRepository, conversationClient } = makeUseCase();

    await useCase.execute(payload as never);

    expect(userRepository.update).not.toHaveBeenCalled();
    expect(userRepository.create).toHaveBeenCalledTimes(1);
    const created = userRepository.create.mock.calls[0][0] as User;
    expect(created.username).toBe('john.doe');
    expect(created.email).toBe('john@example.com');
    expect(conversationClient.createParticipant).toHaveBeenCalledWith(
      expect.objectContaining({
        firstName: 'John',
        lastName: 'Doe',
        email: 'john@example.com',
      }),
    );
  });

  describe('checkIdentity', () => {
    it('reports per-field matches and allows an existing shadow account', async () => {
      const shadow = shadowUser({ phone: '+2348030000000' });
      const { useCase } = makeUseCase({ byPhone: shadow });

      const result = await useCase.checkIdentity({
        email: 'john@example.com',
        phone: '08030000000',
        username: 'john.doe',
      });

      expect(result.canProceed).toBe(true);
      expect(result.conflict).toBe(false);
      expect(result.account).toMatchObject({
        phone: '+2348030000000',
        isShadow: true,
      });
      expect(result.fields.phone).toMatchObject({ exists: true });
      expect(result.fields.email.exists).toBe(false);
      expect(result.fields.username.exists).toBe(false);
    });

    it('flags a conflict when email and phone belong to different accounts', async () => {
      const byEmail = shadowUser({ email: 'john@example.com' });
      const byPhone = new User(
        'other-1',
        DEFAULT_ORG,
        null,
        'jane.doe',
        '',
        false,
        [],
        [],
        '+2348030000000',
        'jane@example.com',
        null,
        { firstName: 'Jane', lastName: 'Doe' },
      );
      const { useCase } = makeUseCase({ byEmail, byPhone });

      const result = await useCase.checkIdentity({
        email: 'john@example.com',
        phone: '08030000000',
        username: 'john.doe',
      });

      expect(result.canProceed).toBe(false);
      expect(result.conflict).toBe(true);
      expect(result.fields.email.exists).toBe(true);
      expect(result.fields.phone.exists).toBe(true);
      expect(result.fields.email.account?.email).toBe('john@example.com');
      expect(result.fields.phone.account?.email).toBe('jane@example.com');
    });
  });
});
